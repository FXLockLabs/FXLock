import { Global, Injectable, Logger, Module } from "@nestjs/common";
import { Keypair, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import { SimulationFailed, SorobanTx, type Call, type DecodedError, type TxResult } from "@fxlock/sdk";
import { AppConfig } from "../config/app-config";

export { SimulationFailed };

/**
 * Simulate / sign / send / poll / decode `contracterror`, on top of the shared
 * `SorobanTx` helper from @fxlock/sdk.
 */
@Injectable()
export class StellarTxService {
  private readonly log = new Logger("StellarTx");
  readonly tx: SorobanTx;
  readonly keeper: Keypair;

  constructor(readonly config: AppConfig) {
    this.tx = new SorobanTx(config.rpcUrl, config.networkPassphrase);
    this.keeper = Keypair.fromSecret(config.keeperSecret);
  }

  forwardCall(method: string, args: xdr.ScVal[]): Call {
    return { contract: this.config.forwardContractId, method, args };
  }

  /** Read-only simulation from the keeper account. */
  async view(call: Call): Promise<unknown> {
    return this.tx.simulate(this.keeper.publicKey(), call);
  }

  async invoke(signer: Keypair, call: Call): Promise<TxResult> {
    const r = await this.tx.invoke(signer, call);
    this.log.debug(`${call.method} -> ${r.status} ${r.hash}`);
    return r;
  }

  /** Spot EUR price (14 decimals) from Reflector `lastprice`. */
  async spotEur(): Promise<{ price: bigint; timestamp: number }> {
    const arg = xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("Other"), xdr.ScVal.scvSymbol("EUR")]);
    const v = (await this.view({ contract: this.config.reflectorFxId, method: "lastprice", args: [arg] })) as
      | { price: bigint; timestamp: bigint }
      | undefined;
    if (!v) throw new Error("oracle returned no EUR price");
    return { price: BigInt(v.price), timestamp: Number(v.timestamp) };
  }

  static u64(n: number | bigint): xdr.ScVal {
    return nativeToScVal(BigInt(n), { type: "u64" });
  }
}

export function errorName(e: unknown): string | undefined {
  return e instanceof SimulationFailed ? e.decoded?.name : undefined;
}

export type { DecodedError };

@Global()
@Module({ providers: [StellarTxService], exports: [StellarTxService] })
export class StellarModule {}
