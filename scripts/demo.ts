// FXLock end-to-end demo on Stellar Testnet (CLAUDE.md section 7).
//
//   1. LP deposit
//   2. GET /quote, hedger opens a forward maturing in ~10 minutes
//   3. Transactions rejected on-chain (each one gets a hash):
//        settle early (TooEarly), LP withdraws locked collateral
//        (InsufficientFreeLiquidity), open above the exposure limit
//        (ExposureLimit), maturity beyond the oracle feed (FeedExpiresBeforeMaturity)
//   4. Wait for maturity; the service keeper settles; print its log + tx
//   5. Vault state after settlement
//
// Run through scripts/demo.sh (it starts the service when needed).
// Env: SERVICE_URL (default http://localhost:3917), SERVICE_LOG (keeper log
// file to tail), DEPLOYMENTS, LP_DEPOSIT_USDC (50000, enough for a fresh vault), NOTIONAL_EUR (100000),
// TENOR_SEC (600), SKIP_WAIT=1 (stop after step 3).

import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import {
  Address,
  Keypair,
  nativeToScVal,
  xdr,
  SimulationFailed,
  SorobanTx,
  quoteHash,
  quoteToScVal,
  usedQuoteKey,
  type Call,
  type Quote,
  type TxResult,
} from "@fxlock/sdk";
import { EXPLORER, ROOT, keySecret, loadDeployments } from "./lib.ts";

const UNIT = 10_000_000n;
const SERVICE = process.env.SERVICE_URL ?? "http://localhost:3917";
const SERVICE_LOG = process.env.SERVICE_LOG;
const LP_DEPOSIT = BigInt(process.env.LP_DEPOSIT_USDC ?? "50000") * UNIT;
const NOTIONAL = process.env.NOTIONAL_EUR ?? "100000";
const TENOR = Number(process.env.TENOR_SEC ?? "600");

// ------------------------------------------------------------------ output

const c = {
  bold: (s: string) => `\x1b[1m${s}\x1b[0m`,
  cyan: (s: string) => `\x1b[36m${s}\x1b[0m`,
  green: (s: string) => `\x1b[32m${s}\x1b[0m`,
  red: (s: string) => `\x1b[31m${s}\x1b[0m`,
  yellow: (s: string) => `\x1b[33m${s}\x1b[0m`,
  dim: (s: string) => `\x1b[2m${s}\x1b[0m`,
};
const step = (n: string, title: string) => console.log(`\n${c.bold(c.cyan(`[${n}] ${title}`))}`);
const info = (s: string) => console.log(`    ${s}`);
const link = (hash: string) => `${EXPLORER}/tx/${hash}`;
const usdc = (v: bigint | string) => {
  const n = BigInt(v);
  const sign = n < 0n ? "-" : "";
  const a = n < 0n ? -n : n;
  return `${sign}${(a / UNIT).toLocaleString("en-US")}.${(a % UNIT).toString().padStart(7, "0").slice(0, 2)} USDC`;
};
const price = (v: bigint | string) => (Number(BigInt(v)) / 1e14).toFixed(6);

// ------------------------------------------------------------------ setup

const d = loadDeployments();
const tx = new SorobanTx(
  process.env.STELLAR_RPC_URL ?? "https://soroban-testnet.stellar.org",
  process.env.STELLAR_NETWORK_PASSPHRASE ?? "Test SDF Network ; September 2015",
);
const lp = Keypair.fromSecret(keySecret("fxlock-lp"));
const hedger = Keypair.fromSecret(keySecret("fxlock-hedger"));
const FWD = d.forward_contract;

const addr = (a: string) => new Address(a).toScVal();
const i128 = (v: bigint) => nativeToScVal(v, { type: "i128" });
const u64 = (v: number | bigint) => nativeToScVal(BigInt(v), { type: "u64" });
const fwd = (method: string, args: xdr.ScVal[]): Call => ({ contract: FWD, method, args });
const view = (method: string, args: xdr.ScVal[] = []) => tx.simulate(lp.publicKey(), fwd(method, args));

interface QuoteResponse {
  quote: {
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
  };
  quote_hash: string;
  sig: string;
  collateral: string;
  fee: string;
  spot: { price: string; timestamp: number };
}

async function getQuote(params: Record<string, string>): Promise<QuoteResponse> {
  const qs = new URLSearchParams({ hedger: hedger.publicKey(), side: "BuyEUR", cap_bps: "1000", ...params });
  const r = await fetch(`${SERVICE}/quote?${qs}`);
  if (!r.ok) throw new Error(`GET /quote ${r.status}: ${await r.text()}`);
  return (await r.json()) as QuoteResponse;
}

function toQuote(r: QuoteResponse): Quote {
  const q = r.quote;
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

function openCall(r: QuoteResponse): Call {
  return fwd("open", [quoteToScVal(toQuote(r)), xdr.ScVal.scvBytes(Buffer.from(r.sig, "hex"))]);
}

const evidence: Record<string, unknown> = { started_at: new Date().toISOString(), forward_contract: FWD };

async function expectRejected(
  label: string,
  key: string,
  expected: string,
  run: () => Promise<TxResult>,
): Promise<void> {
  const r = await run();
  const got = r.error?.name ?? "unknown";
  const okMark = r.status === "FAILED" && got === expected;
  info(`${label}`);
  info(
    `  ${okMark ? c.green("REJECTED on-chain") : c.red(`UNEXPECTED (${r.status})`)} with ${c.bold(got)}` +
      (okMark ? "" : c.red(` (expected ${expected})`)),
  );
  info(`  ${link(r.hash)}`);
  evidence[key] = { tx: r.hash, status: r.status, error: got };
}

// ------------------------------------------------------------------ main

async function main() {
  console.log(c.bold(`FXLock demo — forward ${FWD}`));
  console.log(c.dim(`service ${SERVICE}   explorer ${EXPLORER}/contract/${FWD}`));

  // ---- 1. LP deposit
  step("1", `LP deposits ${usdc(LP_DEPOSIT)}`);
  const dep = await tx.invoke(lp, fwd("lp_deposit", [addr(lp.publicKey()), i128(LP_DEPOSIT)]));
  info(`minted ${dep.value} shares`);
  info(link(dep.hash));
  evidence.lp_deposit = { tx: dep.hash, amount: LP_DEPOSIT.toString() };

  // ---- 2. Quote + open
  step("2", `GET /quote (BuyEUR ${NOTIONAL} EUR, cap 10%, tenor ${TENOR}s) and open`);
  const q = await getQuote({ notional: NOTIONAL, tenor: String(TENOR) });
  info(`spot ${price(q.spot.price)}  strike ${price(q.quote.strike)}  maturity ${new Date(q.quote.maturity * 1000).toISOString()}`);
  info(`collateral ${usdc(q.collateral)} per side, fee ${usdc(q.fee)}, quote hash ${q.quote_hash.slice(0, 16)}…`);
  const opened = await tx.invoke(hedger, openCall(q));
  const id = Number(opened.value);
  info(`${c.green(`position #${id} opened`)}  ${link(opened.hash)}`);
  evidence.open = { id, tx: opened.hash, maturity: q.quote.maturity, strike: q.quote.strike, notional: q.quote.notional };

  // ---- 3. Rejected transactions
  step("3", "Transactions rejected on-chain");

  // 3a. settle before maturity
  await expectRejected(`3a. settle(#${id}) before maturity`, "rejected_too_early", "TooEarly", () =>
    tx.invokeExpectingFailure(hedger, fwd("settle", [u64(id)]), {
      footprintFrom: fwd("get_position", [u64(id)]),
    }),
  );

  // 3b. LP tries to withdraw everything while collateral is locked
  const shares = BigInt((await view("get_shares", [addr(lp.publicKey())])) as bigint);
  const vault = (await view("get_vault")) as { total_assets: bigint; locked: bigint };
  info(c.dim(`    vault total ${usdc(vault.total_assets)}, locked ${usdc(vault.locked)}; LP owns ${shares} shares`));
  await expectRejected(
    "3b. LP withdraws all shares (includes locked collateral)",
    "rejected_lp_withdraw_locked",
    "InsufficientFreeLiquidity",
    () =>
      tx.invokeExpectingFailure(lp, fwd("lp_withdraw", [addr(lp.publicKey()), i128(shares)]), {
        footprintFrom: fwd("lp_withdraw", [addr(lp.publicKey()), i128(shares / 1000n)]),
        sourceAuth: true,
      }),
  );

  // Valid small quote used as the footprint sibling for the failing opens.
  const sibling = async () => openCall(await getQuote({ notional: "1000", tenor: String(TENOR) }));

  // 3c. exposure limit
  const big = await getQuote({ notional: "600000", tenor: String(TENOR) });
  await expectRejected("3c. open 600,000 EUR (max net exposure 500,000 EUR)", "rejected_exposure_limit", "ExposureLimit", async () =>
    tx.invokeExpectingFailure(hedger, openCall(big), {
      footprintFrom: await sibling(),
      extraReadOnly: [usedQuoteKey(FWD, quoteHash(toQuote(big)))],
      sourceAuth: true,
    }),
  );

  // 3d. maturity beyond the oracle feed expiry
  const feedExpiry = Number(
    await tx.simulate(lp.publicKey(), {
      contract: d.reflector_fx,
      method: "expires",
      args: [xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("Other"), xdr.ScVal.scvSymbol("EUR")])],
    }),
  );
  const late = await getQuote({ notional: "1000", maturity: String(feedExpiry) });
  info(c.dim(`    oracle EUR feed expires ${new Date(feedExpiry * 1000).toISOString()}`));
  await expectRejected(
    `3d. open with maturity ${new Date(late.quote.maturity * 1000).toISOString()} (feed must outlive maturity + 12h)`,
    "rejected_feed_expiry",
    "FeedExpiresBeforeMaturity",
    async () =>
      tx.invokeExpectingFailure(hedger, openCall(late), {
        footprintFrom: await sibling(),
        extraReadOnly: [usedQuoteKey(FWD, quoteHash(toQuote(late)))],
        sourceAuth: true,
      }),
  );
  save();

  if (process.env.SKIP_WAIT === "1") return;

  // ---- 4. Wait for the keeper
  step("4", `Waiting for maturity + keeper delay (position #${id})`);
  let logOffset = SERVICE_LOG && existsSync(SERVICE_LOG) ? readFileSync(SERVICE_LOG).length : 0;
  for (;;) {
    if (SERVICE_LOG && existsSync(SERVICE_LOG)) {
      const buf = readFileSync(SERVICE_LOG);
      const fresh = buf.subarray(logOffset).toString("utf8");
      logOffset = buf.length;
      for (const line of fresh.split("\n")) {
        const clean = line.replace(/\x1b\[[0-9;]*m/g, "");
        if (/\[(Keeper|Indexer)\]/.test(clean)) info(c.dim(clean.replace(/^.*?(LOG|WARN|ERROR)\s+/, "$1 ")));
      }
    }
    const p = (await (await fetch(`${SERVICE}/positions/${id}`)).json().catch(() => ({}))) as Record<string, string>;
    if (p.status === "SETTLED") {
      info(c.green(`position #${id} SETTLED by the keeper`));
      info(`settlement price ${price(p.settle_price)} (strike ${price(p.strike)})`);
      info(`hedger P&L ${usdc(p.pnl)} → hedger receives ${usdc(p.hedger_out)}, vault keeps ${usdc(p.vault_out)}`);
      info(link(p.settle_tx));
      evidence.keeper_settle = { id, tx: p.settle_tx, settle_price: p.settle_price, pnl: p.pnl };
      break;
    }
    const left = q.quote.maturity - Math.floor(Date.now() / 1000);
    if (left > 0) process.stdout.write(c.dim(`    … ${left}s to maturity\r`));
    await new Promise((r) => setTimeout(r, 15_000));
  }

  // ---- 5. Vault after settlement
  step("5", "Vault after settlement");
  const after = (await view("get_vault")) as { total_assets: bigint; total_shares: bigint; locked: bigint };
  const exposure = (await view("get_exposure")) as bigint;
  const lpValue = (await view("preview_redeem", [i128(shares)])) as bigint;
  info(`total assets ${usdc(after.total_assets)}   locked ${usdc(after.locked)}   net exposure ${Number(exposure) / 1e7} EUR`);
  info(`LP position: ${shares} shares worth ${usdc(lpValue)}`);
  save();
}

function save() {
  const file = join(ROOT, "deployments", `demo-${String(evidence.started_at).replace(/[:.]/g, "-")}.json`);
  writeFileSync(file, JSON.stringify(evidence, null, 2) + "\n");
  console.log(c.dim(`\n    evidence saved to ${file.replace(ROOT + "/", "")}`));
}

main().catch((e) => {
  if (e instanceof SimulationFailed) console.error(c.red(`\nfailed: ${e.decoded?.name ?? e.message}\n${e.raw}`));
  else console.error(c.red(`\nfailed: ${(e as Error).stack ?? e}`));
  process.exit(1);
});
