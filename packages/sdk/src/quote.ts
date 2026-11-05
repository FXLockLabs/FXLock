// Quote encoding, hashing and signing. Must match contracts/forward/src/quote.rs
// byte for byte: quote_hash = sha256(XDR(ScVal::Map(quote))), signed with
// the quoter's ed25519 key. Checked against packages/test-vectors/vectors/quote.json
// and against the on-chain `quote_hash` view.

import { Address, Keypair, hash, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import type { Side } from "./math.js";

export interface Quote {
  contract: string;
  hedger: string;
  side: Side;
  notional: bigint;
  strike: bigint;
  capBps: number;
  maturity: bigint;
  fee: bigint;
  quoteExpiry: bigint;
  nonce: bigint;
}

/** Soroban `#[contracttype]` struct encoding: a map keyed by field-name symbols, sorted. */
export function quoteToScVal(q: Quote): xdr.ScVal {
  const fields: Array<[string, xdr.ScVal]> = [
    ["contract", new Address(q.contract).toScVal()],
    ["hedger", new Address(q.hedger).toScVal()],
    ["side", xdr.ScVal.scvVec([xdr.ScVal.scvSymbol(q.side)])],
    ["notional", nativeToScVal(q.notional, { type: "i128" })],
    ["strike", nativeToScVal(q.strike, { type: "i128" })],
    ["cap_bps", xdr.ScVal.scvU32(q.capBps)],
    ["maturity", nativeToScVal(q.maturity, { type: "u64" })],
    ["fee", nativeToScVal(q.fee, { type: "i128" })],
    ["quote_expiry", nativeToScVal(q.quoteExpiry, { type: "u64" })],
    ["nonce", nativeToScVal(q.nonce, { type: "u64" })],
  ];
  fields.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return xdr.ScVal.scvMap(
    fields.map(([key, val]) => new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(key), val })),
  );
}

/** sha256 of the quote's ScVal XDR: the message the quoter signs. */
export function quoteHash(q: Quote): Buffer {
  return Buffer.from(hash(quoteToScVal(q).toXDR()));
}

/** ed25519 signature (64 bytes) of `quoteHash(q)` by the quoter. */
export function signQuote(q: Quote, quoterSecret: string): Buffer {
  return Buffer.from(Keypair.fromSecret(quoterSecret).sign(quoteHash(q)));
}

/** JSON shape accepted by `stellar contract invoke -- open --quote '<json>'`. */
export function quoteToCliJson(q: Quote): string {
  return JSON.stringify({
    contract: q.contract,
    hedger: q.hedger,
    side: q.side,
    notional: q.notional.toString(),
    strike: q.strike.toString(),
    cap_bps: q.capBps,
    maturity: Number(q.maturity),
    fee: q.fee.toString(),
    quote_expiry: Number(q.quoteExpiry),
    nonce: Number(q.nonce),
  });
}
