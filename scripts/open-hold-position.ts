// Opens a small position that the keeper must NOT settle (`hold`), used for the
// Testnet evidence of InsufficientTicks and refund (CLAUDE.md 6.3):
//   1. open now with a near maturity
//   2. > 24h after maturity the oracle history no longer has the maturity ticks
//   3. settle(id) -> rejected with InsufficientTicks (save hash)
//   4. refund(id) -> succeeds (save hash)
//
// Usage: node scripts/open-hold-position.ts
// Env (optional): NOTIONAL_EUR=1000 CAP_BPS=1000 SPREAD_BPS=20 FEE_BPS=10 MATURITY_MIN=10

import { collateral, fee, quoteToCliJson, signQuote, type Quote } from "@fxlock/sdk";
import { EXPLORER, invoke, keyAddress, keySecret, loadDeployments, saveDeployments } from "./lib.ts";

const UNIT = 10_000_000n;
const TICK = 300n;

const d = loadDeployments();
const notional = BigInt(process.env.NOTIONAL_EUR ?? "1000") * UNIT;
const capBps = Number(process.env.CAP_BPS ?? "1000");
const spreadBps = BigInt(process.env.SPREAD_BPS ?? "20");
const feeBps = Number(process.env.FEE_BPS ?? "10");
const maturityMin = BigInt(process.env.MATURITY_MIN ?? "10");

const spot = invoke(d.reflector_fx, "fxlock-hedger", "lastprice", ['--asset', '{"Other":"EUR"}'], false);
if (!spot.ok) throw new Error(`lastprice failed: ${spot.stderr}`);
const spotPrice = BigInt((spot.value as { price: string }).price);
const strike = (spotPrice * (10_000n + spreadBps)) / 10_000n;

const now = BigInt(Math.floor(Date.now() / 1000));
const maturity = ((now + maturityMin * 60n + TICK - 1n) / TICK) * TICK;

const quote: Quote = {
  contract: d.forward_contract,
  hedger: keyAddress("fxlock-hedger"),
  side: "BuyEUR",
  notional,
  strike,
  capBps,
  maturity,
  fee: fee(notional, strike, feeBps),
  quoteExpiry: now + 300n,
  nonce: BigInt(Date.now()),
};
const sig = signQuote(quote, keySecret("fxlock-quoter")).toString("hex");

console.log(`spot ${spotPrice}  strike ${strike}  maturity ${maturity} (${new Date(Number(maturity) * 1000).toISOString()})`);
console.log(`collateral ${collateral(notional, strike, capBps)}  fee ${quote.fee}`);

const r = invoke(d.forward_contract, "fxlock-hedger", "open", ["--quote", quoteToCliJson(quote), "--sig", sig]);
if (!r.ok) throw new Error(`open failed: ${r.stderr}`);
const id = Number(r.value);

const holds = (d.hold_positions as unknown[] | undefined) ?? [];
holds.push({
  id,
  open_tx: r.txHash,
  maturity: Number(maturity),
  maturity_iso: new Date(Number(maturity) * 1000).toISOString(),
  settle_rejected_after_iso: new Date((Number(maturity) + 24 * 3600 + 600) * 1000).toISOString(),
  note: "keeper must skip (hold = true); settle -> InsufficientTicks, then refund, > 24h after maturity",
});
d.hold_positions = holds;
saveDeployments(d);

console.log(`hold position #${id} opened`);
console.log(`${EXPLORER}/tx/${r.txHash}`);
