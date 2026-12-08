// Seed a deployment with demo activity through the hosted service, the same way the web app
// does it: faucet onboarding, GET /quote, POST /tx/open (unsigned XDR), sign locally,
// POST /tx/submit. Positions use a mix of sides, caps and tenors so the Activity tab shows
// both settled (15 min tenors, settled by the service keeper) and open positions.
//
//   SERVICE_URL=https://<api> DEPLOYMENTS=deployments/testnet-v2.json node scripts/seed-demo.ts
//
// Demo wallets (fxlock-demo-1..3, fxlock-demo-lp) are created in `stellar keys` when missing
// and funded through the service faucet. fxlock-hedger (from deploy.sh) takes the larger trades.
// Secrets never leave the Stellar CLI keystore: transactions are signed with `stellar tx sign`.

import { spawnSync } from "node:child_process";
import { EXPLORER, keyAddress, loadDeployments } from "./lib.ts";

const SERVICE = (process.env.SERVICE_URL ?? "http://localhost:3917").replace(/\/$/, "");
const d = loadDeployments();
const FWD = d.forward_contract;

const c = {
  bold: (s: string) => `\x1b[1m${s}\x1b[0m`,
  dim: (s: string) => `\x1b[2m${s}\x1b[0m`,
  green: (s: string) => `\x1b[32m${s}\x1b[0m`,
  red: (s: string) => `\x1b[31m${s}\x1b[0m`,
  cyan: (s: string) => `\x1b[36m${s}\x1b[0m`,
};
const step = (s: string) => console.log(`\n${c.bold(c.cyan(`== ${s}`))}`);
const info = (s: string) => console.log(`  ${s}`);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ------------------------------------------------------------------ HTTP

async function http<T>(method: "GET" | "POST", path: string, body?: unknown, attempts = 3): Promise<T> {
  let last: unknown;
  for (let i = 1; i <= attempts; i++) {
    try {
      const r = await fetch(`${SERVICE}${path}`, {
        method,
        headers: body ? { "content-type": "application/json" } : undefined,
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(90_000),
      });
      const text = await r.text();
      const json = text ? JSON.parse(text) : {};
      if (r.ok) return json as T;
      // 4xx are answers (e.g. faucet limit), not outages: do not retry.
      if (r.status < 500) throw Object.assign(new Error(`${method} ${path} ${r.status}: ${json.message ?? text}`), { final: true });
      last = new Error(`${method} ${path} ${r.status}: ${text.slice(0, 200)}`);
    } catch (e) {
      if ((e as { final?: boolean }).final) throw e;
      last = e;
    }
    if (i < attempts) {
      info(c.dim(`  retry ${method} ${path} (${(last as Error).message})`));
      await sleep(3_000 * i);
    }
  }
  throw last;
}

interface Account {
  funded: boolean;
  trustline: boolean;
  usdc: string;
  shares: string;
}
interface QuoteResponse {
  quote: Record<string, unknown> & { maturity: number; strike: string };
  sig: string;
  collateral: string;
  fee: string;
}
interface TxResult {
  hash: string;
  status: "SUCCESS" | "FAILED";
  value?: unknown;
  error?: { name: string };
}

// ------------------------------------------------------------------ keys + signing

function ensureKey(name: string): string {
  const has = spawnSync("stellar", ["keys", "address", name], { encoding: "utf8" });
  if (has.status !== 0) {
    const g = spawnSync("stellar", ["keys", "generate", name, "--network", "testnet"], { encoding: "utf8" });
    if (g.status !== 0) throw new Error(`stellar keys generate ${name}: ${g.stderr}`);
  }
  return keyAddress(name);
}

/** Sign an unsigned XDR with a key from the Stellar CLI keystore (the secret stays there). */
function sign(xdr: string, key: string): string {
  const r = spawnSync("stellar", ["tx", "sign", "--sign-with-key", key, "--network", "testnet"], {
    input: xdr,
    encoding: "utf8",
  });
  if (r.status !== 0) throw new Error(`stellar tx sign: ${r.stderr}`);
  return r.stdout.replace(/\s+/g, "");
}

async function signAndSubmit(xdr: string, key: string): Promise<TxResult> {
  // One attempt only: resubmitting after a timeout could hide what happened.
  const r = await http<TxResult>("POST", "/tx/submit", { xdr: sign(xdr, key) }, 1);
  if (r.status !== "SUCCESS") throw new Error(`transaction failed: ${r.error?.name ?? "unknown"} (${r.hash})`);
  return r;
}

const usdc = (v: string | bigint) => (Number(BigInt(v)) / 1e7).toLocaleString("en-US", { maximumFractionDigits: 2 });
const link = (h: string) => `${EXPLORER}/tx/${h}`;

// ------------------------------------------------------------------ onboarding

async function onboard(key: string, usdcWanted: number): Promise<string> {
  const addr = ensureKey(key);
  let acc = await http<Account>("GET", `/account/${addr}`);
  if (!acc.funded) {
    await http("POST", "/faucet/xlm", { address: addr });
    info(`${key} funded with testnet XLM`);
    acc = await http<Account>("GET", `/account/${addr}`);
  }
  if (!acc.trustline) {
    const { xdr } = await http<{ xdr: string }>("POST", "/tx/trustline", { account: addr });
    const r = await signAndSubmit(xdr, key);
    info(`${key} USDC trustline ${c.dim(link(r.hash))}`);
  }
  let have = BigInt(acc.usdc);
  while (have < BigInt(usdcWanted) * 10_000_000n) {
    const r = await http<{ tx: string; amount: string }>("POST", "/faucet/usdc", { address: addr });
    have += BigInt(r.amount);
    info(`${key} +${usdc(r.amount)} USDC from the faucet ${c.dim(link(r.tx))}`);
  }
  info(`${c.green("ready")} ${key} ${addr.slice(0, 6)}…${addr.slice(-4)}: ${usdc(have)} USDC`);
  return addr;
}

// ------------------------------------------------------------------ plan

interface Trade {
  key: string;
  side: "BuyEUR" | "SellEUR";
  notional: string; // EUR
  tenor: number; // seconds
  cap: number; // bps
}

const TRADES: Trade[] = [
  { key: "fxlock-demo-1", side: "BuyEUR", notional: "50000", tenor: 900, cap: 1000 },
  { key: "fxlock-demo-2", side: "SellEUR", notional: "30000", tenor: 900, cap: 500 },
  { key: "fxlock-hedger", side: "BuyEUR", notional: "120000", tenor: 3_600, cap: 1500 },
  { key: "fxlock-demo-3", side: "SellEUR", notional: "40000", tenor: 3_600, cap: 1000 },
  { key: "fxlock-hedger", side: "SellEUR", notional: "80000", tenor: 86_400, cap: 2000 },
  { key: "fxlock-demo-1", side: "BuyEUR", notional: "25000", tenor: 7 * 86_400, cap: 1000 },
  { key: "fxlock-hedger", side: "BuyEUR", notional: "200000", tenor: 30 * 86_400, cap: 1000 },
];

async function main() {
  console.log(c.bold(`FXLock demo seed: forward ${FWD} via ${SERVICE}`));
  const vault = await http<{ contract: string }>("GET", "/vault");
  if (vault.contract !== FWD) throw new Error(`service is on ${vault.contract}, deployments file says ${FWD}`);

  step("1. Demo wallets (faucet onboarding, as in the web app)");
  for (const k of ["fxlock-demo-1", "fxlock-demo-2", "fxlock-demo-3"]) await onboard(k, 20_000);
  await onboard("fxlock-demo-lp", 30_000);

  step("2. Second LP deposits 25,000 USDC");
  const lpAddr = keyAddress("fxlock-demo-lp");
  const lpAcc = await http<Account>("GET", `/account/${lpAddr}`);
  if (BigInt(lpAcc.shares) === 0n) {
    const { xdr } = await http<{ xdr: string }>("POST", "/tx/lp-deposit", { lp: lpAddr, amount: "25000" });
    const r = await signAndSubmit(xdr, "fxlock-demo-lp");
    info(`deposit ${c.dim(link(r.hash))}`);
  } else info(c.dim("already an LP, skipped"));

  step(`3. Open ${TRADES.length} positions (quote -> unsigned tx -> sign -> submit)`);
  const opened: Array<{ id: unknown; trade: Trade; hash: string; maturity: number; strike: string }> = [];
  for (const t of TRADES) {
    const hedger = keyAddress(t.key);
    try {
      const q = await http<QuoteResponse>(
        "GET",
        `/quote?${new URLSearchParams({ hedger, side: t.side, notional: t.notional, tenor: String(t.tenor), cap_bps: String(t.cap) })}`,
      );
      const { xdr } = await http<{ xdr: string }>("POST", "/tx/open", { quote: q.quote, sig: q.sig });
      const r = await signAndSubmit(xdr, t.key);
      opened.push({ id: r.value, trade: t, hash: r.hash, maturity: q.quote.maturity, strike: q.quote.strike });
      info(
        `${c.green(`#${String(r.value)}`)} ${t.side === "BuyEUR" ? "Pay EUR" : "Receive EUR"} €${Number(t.notional).toLocaleString("en-US")}` +
          ` cap ${t.cap / 100}% at ${(Number(q.quote.strike) / 1e14).toFixed(5)}, collateral ${usdc(q.collateral)}` +
          `, matures ${new Date(q.quote.maturity * 1000).toISOString().slice(0, 16).replace("T", " ")} UTC` +
          `\n     ${c.dim(link(r.hash))}`,
      );
    } catch (e) {
      info(c.red(`failed: ${t.key} ${t.side} ${t.notional}: ${(e as Error).message}`));
    }
  }

  step("4. State seen by the service");
  await sleep(15_000); // let the indexer pick up the events
  const v = await http<{ vault: { total_assets: string; locked: string }; exposure: string }>("GET", "/vault");
  const positions = await http<Array<{ id: number; status: string }>>("GET", "/positions");
  info(`vault ${usdc(v.vault.total_assets)} USDC, locked ${usdc(v.vault.locked)}, net exposure €${usdc(v.exposure)}`);
  info(`indexed positions: ${positions.length} (${positions.map((p) => `#${p.id} ${p.status}`).join(", ")})`);
  info(c.dim("15-minute positions are settled by the keeper about 2 minutes after maturity."));
  if (opened.length < TRADES.length) process.exitCode = 1;
}

main().catch((e) => {
  console.error(c.red(String(e?.stack ?? e)));
  process.exit(1);
});
