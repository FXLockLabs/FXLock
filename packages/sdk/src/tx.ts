// Soroban transaction helper: simulate, sign, send, poll, decode errors.
// Shared by apps/service (StellarTxService) and the demo scripts.

import {
  Account,
  Address,
  Asset,
  BASE_FEE,
  Contract,
  Keypair,
  Operation,
  SorobanDataBuilder,
  TransactionBuilder,
  rpc,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";
import { decodeErrorText, fromParts, type DecodedError } from "./errors.js";

export interface Call {
  contract: string;
  method: string;
  args: xdr.ScVal[];
}

export interface TxResult {
  hash: string;
  status: "SUCCESS" | "FAILED";
  ledger?: number;
  /** Native return value on success. */
  value?: unknown;
  error?: DecodedError;
}

export class SimulationFailed extends Error {
  constructor(
    public readonly decoded: DecodedError | undefined,
    public readonly raw: string,
  ) {
    super(`simulation failed: ${decoded?.name ?? raw.split("\n")[0]}`);
    this.name = "SimulationFailed";
  }
}

export interface EvidenceOptions {
  /** A succeeding call whose footprint covers everything the failing call reads. */
  footprintFrom: Call;
  /** Extra read-only keys the failing call touches (e.g. `UsedQuote(hash)`). */
  extraReadOnly?: xdr.LedgerKey[];
  /** Add a source-account auth entry for the root call (when the contract calls `require_auth` on the source). */
  sourceAuth?: boolean;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class SorobanTx {
  readonly server: rpc.Server;

  constructor(
    rpcUrl: string,
    readonly networkPassphrase: string,
  ) {
    this.server = new rpc.Server(rpcUrl, { allowHttp: rpcUrl.startsWith("http://") });
  }

  private async build(source: string, op: xdr.Operation, fee = BASE_FEE) {
    const account = await this.server.getAccount(source);
    return new TransactionBuilder(account, { fee, networkPassphrase: this.networkPassphrase })
      .addOperation(op)
      .setTimeout(60)
      .build();
  }

  private op(call: Call): xdr.Operation {
    return new Contract(call.contract).call(call.method, ...call.args);
  }

  /** Read-only call; returns the native return value or throws SimulationFailed. */
  async simulate(source: string, call: Call): Promise<unknown> {
    // Read-only: simulation ignores the sequence number, so skip getAccount.
    const tx = new TransactionBuilder(new Account(source, "0"), { fee: BASE_FEE, networkPassphrase: this.networkPassphrase })
      .addOperation(this.op(call))
      .setTimeout(60)
      .build();
    const sim = await this.server.simulateTransaction(tx);
    if (rpc.Api.isSimulationError(sim)) throw new SimulationFailed(decodeErrorText(sim.error), sim.error);
    const ret = (sim as rpc.Api.SimulateTransactionSuccessResponse).result?.retval;
    return ret ? scValToNative(ret) : undefined;
  }

  /**
   * Simulate and assemble a contract call for `source`, returning the unsigned
   * transaction XDR (base64) for an external wallet (e.g. Freighter) to sign.
   * Throws SimulationFailed if the call would fail.
   */
  async prepare(source: string, call: Call): Promise<string> {
    const tx = await this.build(source, this.op(call), String(Number(BASE_FEE) * 10));
    const sim = await this.server.simulateTransaction(tx);
    if (rpc.Api.isSimulationError(sim)) throw new SimulationFailed(decodeErrorText(sim.error), sim.error);
    return rpc.assembleTransaction(tx, sim).build().toXDR();
  }

  /** Unsigned classic `changeTrust` transaction for `code:issuer`. */
  async prepareTrustline(source: string, code: string, issuer: string): Promise<string> {
    const tx = await this.build(source, Operation.changeTrust({ asset: new Asset(code, issuer) }));
    return tx.toXDR();
  }

  /** Submit a transaction signed elsewhere and wait for the result. */
  async submitXdr(signedXdr: string): Promise<TxResult> {
    const tx = TransactionBuilder.fromXDR(signedXdr, this.networkPassphrase);
    if (!("operations" in tx)) throw new Error("fee-bump transactions are not supported");
    return this.sendAndWait(tx as ReturnType<TransactionBuilder["build"]>);
  }

  /** Simulate, assemble, sign, send and wait. Throws SimulationFailed if it would fail. */
  async invoke(signer: Keypair, call: Call): Promise<TxResult> {
    const tx = await this.build(signer.publicKey(), this.op(call));
    const sim = await this.server.simulateTransaction(tx);
    if (rpc.Api.isSimulationError(sim)) throw new SimulationFailed(decodeErrorText(sim.error), sim.error);
    const prepared = rpc.assembleTransaction(tx, sim).build();
    prepared.sign(signer);
    return this.sendAndWait(prepared);
  }

  /**
   * Submit a call that is expected to be rejected, so the rejection is
   * recorded on-chain with a transaction hash. Simulation of a failing call
   * returns no footprint, so it is borrowed from a succeeding sibling call.
   */
  async invokeExpectingFailure(signer: Keypair, call: Call, opts: EvidenceOptions): Promise<TxResult> {
    const source = signer.publicKey();
    const sibling = await this.build(source, this.op(opts.footprintFrom));
    const sim = await this.server.simulateTransaction(sibling);
    if (rpc.Api.isSimulationError(sim)) {
      throw new SimulationFailed(decodeErrorText(sim.error), `footprint sibling failed: ${sim.error}`);
    }
    const fp = (sim as rpc.Api.SimulateTransactionSuccessResponse).transactionData.build().resources.footprint;
    const seen = new Set<string>();
    const readOnly: xdr.LedgerKey[] = [];
    for (const k of [...fp.readOnly, ...fp.readWrite, ...(opts.extraReadOnly ?? [])]) {
      const id = k.toXDR("base64");
      if (!seen.has(id)) {
        seen.add(id);
        readOnly.push(k);
      }
    }
    const resourceFee = 5_000_000; // 0.5 XLM cap; unused part is refunded
    const data = new SorobanDataBuilder()
      .setReadOnly(readOnly)
      .setResources(50_000_000, 150_000, 0)
      .setResourceFee(resourceFee)
      .build();

    const auth = opts.sourceAuth ? [sourceAccountAuth(call)] : [];
    const op = Operation.invokeContractFunction({
      contract: call.contract,
      function: call.method,
      args: call.args,
      auth,
    });
    const account = await this.server.getAccount(source);
    const tx = new TransactionBuilder(account, {
      fee: String(Number(BASE_FEE) + resourceFee),
      networkPassphrase: this.networkPassphrase,
    })
      .addOperation(op)
      .setSorobanData(data)
      .setTimeout(60)
      .build();
    tx.sign(signer);
    return this.sendAndWait(tx);
  }

  async sendAndWait(tx: ReturnType<TransactionBuilder["build"]>): Promise<TxResult> {
    const sent = await this.server.sendTransaction(tx);
    if (sent.status === "ERROR") {
      throw new Error(`sendTransaction rejected: ${sent.errorResult?.toXDR("base64")}`);
    }
    const hash = sent.hash;
    for (let i = 0; i < 60; i++) {
      const r = await this.server.getTransaction(hash);
      if (r.status === rpc.Api.GetTransactionStatus.SUCCESS) {
        return {
          hash,
          status: "SUCCESS",
          ledger: r.ledger,
          value: r.returnValue ? scValToNative(r.returnValue) : undefined,
        };
      }
      if (r.status === rpc.Api.GetTransactionStatus.FAILED) {
        return { hash, status: "FAILED", ledger: r.ledger, error: decodeDiagnostics(r.diagnosticEventsXdr) };
      }
      await sleep(1_000);
    }
    throw new Error(`transaction ${hash} not confirmed after 60s`);
  }
}

/** Root-invocation auth entry satisfied by the transaction source account. */
export function sourceAccountAuth(call: Call): xdr.SorobanAuthorizationEntry {
  return new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsSourceAccount(),
    rootInvocation: new xdr.SorobanAuthorizedInvocation({
      function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
        new xdr.InvokeContractArgs({
          contractAddress: new Address(call.contract).toScAddress(),
          functionName: call.method,
          args: call.args,
        }),
      ),
      subInvocations: [],
    }),
  });
}

/** Ledger key of a contract data entry. */
export function contractDataKey(
  contract: string,
  key: xdr.ScVal,
  durability: "persistent" | "temporary" = "persistent",
): xdr.LedgerKey {
  return xdr.LedgerKey.contractData(
    new xdr.LedgerKeyContractData({
      contract: new Address(contract).toScAddress(),
      key,
      durability:
        durability === "persistent"
          ? xdr.ContractDataDurability.persistent
          : xdr.ContractDataDurability.temporary,
    }),
  );
}

/** Ledger key of the forward contract's `UsedQuote(hash)` replay marker. */
export function usedQuoteKey(contract: string, quoteHash: Buffer): xdr.LedgerKey {
  const key = xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("UsedQuote"), xdr.ScVal.scvBytes(quoteHash)]);
  return contractDataKey(contract, key, "temporary");
}

/** Finds the first error carried in diagnostic event topics. */
export function decodeDiagnostics(events: xdr.DiagnosticEvent[] | undefined): DecodedError | undefined {
  for (const e of events ?? []) {
    const body = e.event.body;
    if (body.type !== "v0") continue;
    for (const t of body.v0.topics) {
      if (t.type !== "scvError") continue;
      const err = t.error;
      const type = err.type.replace(/^sce/, "");
      if (err.type === "sceContract") return fromParts("Contract", err.contractCode);
      return fromParts(type, err.code.name.replace(/^scec/, ""));
    }
  }
  return undefined;
}
