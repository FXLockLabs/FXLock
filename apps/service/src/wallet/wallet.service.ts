import { BadRequestException, Inject, Injectable, Logger, ServiceUnavailableException } from "@nestjs/common";
import { Pool } from "pg";
import { Address, Asset, Keypair, StrKey, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import { SimulationFailed, quoteToScVal, type Quote, type TxResult } from "@fxlock/sdk";
import { AppConfig } from "../config/app-config";
import { PG_POOL } from "../db/db.module";
import { StellarTxService } from "../stellar/stellar-tx.service";

const UNIT = 10_000_000n;

export interface QuoteJson {
  contract: string;
  hedger: string;
  side: "BuyEUR" | "SellEUR";
  notional: string;
  strike: string;
  cap_bps: number;
  maturity: number;
  fee: string;
  quote_expiry: number;
  nonce: number;
}

export function requireAccount(address: unknown): string {
  if (typeof address !== "string" || !StrKey.isValidEd25519PublicKey(address)) {
    throw new BadRequestException("address must be a G... account");
  }
  return address;
}

export function parseUnits(v: unknown, field: string): bigint {
  if (typeof v !== "string" || !/^\d+(\.\d{1,7})?$/.test(v)) {
    throw new BadRequestException(`${field} must be a positive decimal string with at most 7 decimals`);
  }
  const [w, f = ""] = v.split(".");
  const n = BigInt(w) * UNIT + BigInt(f.padEnd(7, "0"));
  if (n <= 0n) throw new BadRequestException(`${field} must be positive`);
  return n;
}

export function quoteFromJson(q: QuoteJson): Quote {
  return {
    contract: q.contract,
    hedger: q.hedger,
    side: q.side,
    notional: BigInt(q.notional),
    strike: BigInt(q.strike),
    capBps: q.cap_bps,
    maturity: BigInt(q.maturity),
    fee: BigInt(q.fee),
    quoteExpiry: BigInt(q.quote_expiry),
    nonce: BigInt(q.nonce),
  };
}

/**
 * Wallet-facing helpers for the web app: balances, unsigned transactions for
 * Freighter to sign, submission of signed transactions, and a rate-limited
 * test USDC faucet. The service never sees user keys.
 */
@Injectable()
export class WalletService {
  private readonly log = new Logger("Wallet");
  private usdcAsset?: { code: string; issuer: string };

  constructor(
    private readonly config: AppConfig,
    private readonly stellar: StellarTxService,
    @Inject(PG_POOL) private readonly pool: Pool,
  ) {}

  private get tx() {
    return this.stellar.tx;
  }

  /** `CODE:ISSUER` of the collateral token, read from the SAC `name()`. */
  async usdc(): Promise<{ code: string; issuer: string; sac: string }> {
    if (!this.usdcAsset) {
      const name = (await this.stellar.view({ contract: this.config.usdcSacId, method: "name", args: [] })) as string;
      const [code, issuer] = name.split(":");
      this.usdcAsset = { code, issuer };
    }
    return { ...this.usdcAsset, sac: this.config.usdcSacId };
  }

  private async balanceOf(sac: string, address: string): Promise<bigint | null> {
    try {
      return BigInt(
        (await this.stellar.view({ contract: sac, method: "balance", args: [new Address(address).toScVal()] })) as bigint,
      );
    } catch (e) {
      // A classic account without a trustline (or a missing account) has no balance entry.
      if (e instanceof SimulationFailed) return null;
      throw e;
    }
  }

  /**
   * Balances in one parallel round trip: XLM and USDC are read straight from
   * the account / trustline ledger entries (no simulation), LP shares and the
   * vault state by simulation; the share value uses the contract's formula.
   */
  async account(address: string) {
    const { code, issuer } = await this.usdc();
    const server = this.tx.server;
    const [acc, trust, shares, vault] = await Promise.all([
      server.getAccountEntry(address).catch(() => null),
      server.getTrustline(address, new Asset(code, issuer)).catch(() => null),
      this.stellar.view(this.stellar.forwardCall("get_shares", [new Address(address).toScVal()])) as Promise<bigint>,
      this.stellar.view(this.stellar.forwardCall("get_vault", [])) as Promise<{
        total_assets: bigint;
        total_shares: bigint;
      }>,
    ]);
    const s = BigInt(shares ?? 0n);
    // Same as math::assets_for_shares (VIRTUAL_SHARES = 1000), rounded down.
    const shareValue =
      s > 0n ? (s * (BigInt(vault.total_assets) + 1n)) / (BigInt(vault.total_shares) + 1_000n) : 0n;
    return {
      address,
      funded: acc !== null,
      xlm: acc ? BigInt(acc.balance).toString() : "0",
      usdc: trust ? BigInt(trust.balance).toString() : "0",
      trustline: trust !== null,
      shares: s.toString(),
      share_value: shareValue.toString(),
    };
  }

  // ---------------------------------------------------------------- unsigned txs

  async prepareOpen(quote: QuoteJson, sig: string): Promise<string> {
    if (!quote || typeof sig !== "string" || !/^[0-9a-f]{128}$/.test(sig)) {
      throw new BadRequestException("quote and a 64-byte hex sig are required");
    }
    if (quote.contract !== this.config.forwardContractId) throw new BadRequestException("quote is for another contract");
    const args = [quoteToScVal(quoteFromJson(quote)), xdr.ScVal.scvBytes(Buffer.from(sig, "hex"))];
    return this.tx.prepare(requireAccount(quote.hedger), this.stellar.forwardCall("open", args));
  }

  async prepareDeposit(lp: string, amount: bigint): Promise<string> {
    const args = [new Address(lp).toScVal(), nativeToScVal(amount, { type: "i128" })];
    return this.tx.prepare(lp, this.stellar.forwardCall("lp_deposit", args));
  }

  async prepareWithdraw(lp: string, shares: bigint): Promise<string> {
    const args = [new Address(lp).toScVal(), nativeToScVal(shares, { type: "i128" })];
    return this.tx.prepare(lp, this.stellar.forwardCall("lp_withdraw", args));
  }

  async prepareTrustline(account: string): Promise<string> {
    const { code, issuer } = await this.usdc();
    return this.tx.prepareTrustline(account, code, issuer);
  }

  async submit(signedXdr: string): Promise<TxResult> {
    if (typeof signedXdr !== "string" || signedXdr.length < 20) throw new BadRequestException("xdr is required");
    let r: TxResult;
    try {
      r = await this.tx.submitXdr(signedXdr);
    } catch (e) {
      throw new BadRequestException((e as Error).message);
    }
    this.log.log(`submitted ${r.hash}: ${r.status}${r.error ? ` ${r.error.name}` : ""}`);
    return r;
  }

  // ---------------------------------------------------------------- faucet

  /** Funds a new account with testnet XLM through friendbot. */
  async faucetXlm(address: string): Promise<{ funded: boolean }> {
    const exists = await this.tx.server.getAccount(address).then(
      () => true,
      () => false,
    );
    if (exists) return { funded: true };
    const r = await fetch(`https://friendbot.stellar.org/?addr=${encodeURIComponent(address)}`);
    if (!r.ok) throw new ServiceUnavailableException(`friendbot failed: ${r.status}`);
    return { funded: true };
  }

  /** Mints test USDC, at most `faucetDailyCapUsdc` per address per 24 hours. */
  async faucetUsdc(address: string): Promise<{ tx: string; amount: string }> {
    const secret = this.config.issuerSecret;
    if (!secret) throw new ServiceUnavailableException("faucet disabled (ISSUER_SECRET not set)");
    const amount = BigInt(this.config.faucetAmountUsdc) * UNIT;
    const cap = BigInt(this.config.faucetDailyCapUsdc) * UNIT;
    const { rows } = await this.pool.query(
      `SELECT COALESCE(SUM(amount), 0)::text AS total FROM faucet_grants
       WHERE address = $1 AND granted_at > now() - interval '24 hours'`,
      [address],
    );
    if (BigInt(rows[0].total) + amount > cap) {
      throw new BadRequestException(`faucet limit reached: ${this.config.faucetDailyCapUsdc} USDC per 24h`);
    }
    if ((await this.balanceOf(this.config.usdcSacId, address)) === null) {
      throw new BadRequestException("add the USDC trustline first");
    }
    const issuer = Keypair.fromSecret(secret);
    const r = await this.tx.invoke(issuer, {
      contract: this.config.usdcSacId,
      method: "mint",
      args: [new Address(address).toScVal(), nativeToScVal(amount, { type: "i128" })],
    });
    if (r.status !== "SUCCESS") throw new ServiceUnavailableException(`mint failed: ${r.error?.name}`);
    await this.pool.query(`INSERT INTO faucet_grants (address, amount, tx) VALUES ($1, $2, $3)`, [
      address,
      amount.toString(),
      r.hash,
    ]);
    this.log.log(`faucet ${amount / UNIT} USDC -> ${address} tx=${r.hash}`);
    return { tx: r.hash, amount: amount.toString() };
  }
}
