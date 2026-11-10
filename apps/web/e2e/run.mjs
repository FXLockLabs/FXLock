// End-to-end UI test on Stellar Testnet with a fresh account.
//
// Starts: the service (port 3917, keeper off), a local signer holding a new
// throwaway key (port 3921, stands in for Freighter), and the Vite dev server
// with FXLOCK_MOCK_WALLET=1 (port 5173). Then drives Chrome through:
// connect, fund XLM, USDC trustline, faucet, quote + open, LP deposit +
// withdraw, and an insufficient-balance check. Screenshots go to $E2E_OUT.
//
//   node apps/web/e2e/run.mjs
//
// Needs: Postgres reachable via DATABASE_URL (or the service's own env file),
// the fxlock-* keys in `stellar keys`, and Google Chrome.

import { execFileSync, spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";
import { Keypair, Networks, TransactionBuilder } from "@stellar/stellar-sdk";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "../../..");
const OUT = process.env.E2E_OUT ?? join(ROOT, "apps/web/e2e/out");
const CHROME = process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const API = "http://localhost:3917";
const WEB = "http://localhost:5173";
mkdirSync(OUT, { recursive: true });

const key = (name) => execFileSync("stellar", ["keys", "show", name], { encoding: "utf8" }).trim();
const children = [];
const log = (...a) => console.log("[e2e]", ...a);

// ---------------------------------------------------------------- processes

function start(name, cmd, args, opts) {
  const p = spawn(cmd, args, { ...opts, stdio: ["ignore", "pipe", "pipe"] });
  p.stdout.on("data", (d) => process.env.E2E_VERBOSE && process.stdout.write(`[${name}] ${d}`));
  p.stderr.on("data", (d) => process.env.E2E_VERBOSE && process.stderr.write(`[${name}] ${d}`));
  children.push(p);
  return p;
}

async function waitHttp(url, ms = 60_000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`timeout waiting for ${url}`);
}

const user = Keypair.random();
const signer = createServer(async (req, res) => {
  res.setHeader("access-control-allow-origin", "*");
  res.setHeader("access-control-allow-headers", "content-type");
  if (req.method === "OPTIONS") return res.end();
  if (req.url === "/address") return res.end(JSON.stringify({ address: user.publicKey() }));
  if (req.url === "/sign") {
    let body = "";
    for await (const c of req) body += c;
    const tx = TransactionBuilder.fromXDR(JSON.parse(body).xdr, Networks.TESTNET);
    tx.sign(user);
    return res.end(JSON.stringify({ signedTxXdr: tx.toXDR(), signerAddress: user.publicKey() }));
  }
  res.statusCode = 404;
  res.end();
});

// ---------------------------------------------------------------- page helpers

let page;
let shot = 0;
const snap = async (name) => {
  const f = join(OUT, `${String(++shot).padStart(2, "0")}-${name}.png`);
  await page.screenshot({ path: f, fullPage: true });
  log("screenshot", f);
};

async function waitText(text, timeout = 90_000) {
  await page.waitForFunction((t) => document.body.innerText.includes(t), { timeout }, text);
}

async function click(text, { exact = false, last = false } = {}) {
  const ok = await page.evaluate(
    (t, exact, last) => {
      const btns = [...document.querySelectorAll("button")].filter((b) => !b.disabled);
      const match = (x) => (exact ? x.innerText.trim() === t : x.innerText.trim().includes(t));
      const b = last ? btns.filter(match).pop() : btns.find(match);
      b?.click();
      return !!b;
    },
    text,
    exact,
    last,
  );
  if (!ok) throw new Error(`no enabled button "${text}"`);
}

/** Clears a React-controlled input, then types like a user. */
async function fill(selector, value) {
  await page.$eval(selector, (el) => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
    setter.call(el, "");
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await page.type(selector, value);
}

async function toast(contains) {
  await page.waitForFunction(
    (t) => [...document.querySelectorAll(".toast")].some((e) => e.innerText.includes(t)),
    { timeout: 120_000 },
    contains,
  );
  const txt = await page.$eval(".toast", (e) => e.innerText.replace(/\s+/g, " "));
  const bad = await page.$(".toast-error");
  if (bad) throw new Error(`error toast: ${txt}`);
  log("toast:", txt);
}

// ---------------------------------------------------------------- run

async function main() {
  log("user", user.publicKey());
  await new Promise((r) => signer.listen(3921, r));

  start("api", "node", ["dist/main.js"], {
    cwd: join(ROOT, "apps/service"),
    env: {
      ...process.env,
      PORT: "3917",
      FORWARD_CONTRACT_ID: "CDMBJM7SVVQXGYHBI6TDJ2FTH6VY3XHA6RU4YICCBEEA2THFMFIAU5SS",
      USDC_SAC_ID: "CAYCZJWT3KFC7V3W6RD77SIWLODNEI3AV3MVP7TI655HSDJNBIJCYCMI",
      QUOTER_SECRET: key("fxlock-quoter"),
      KEEPER_SECRET: key("fxlock-keeper"),
      ISSUER_SECRET: key("fxlock-usdc-issuer"),
      HOLD_POSITION_IDS: "0",
      KEEPER_ENABLED: "false",
    },
  });
  start("vite", "npx", ["vite", "--port", "5173", "--strictPort"], {
    cwd: join(ROOT, "apps/web"),
    env: { ...process.env, FXLOCK_MOCK_WALLET: "1" },
  });
  await waitHttp(`${API}/health`);
  await waitHttp(WEB);

  const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, defaultViewport: { width: 1280, height: 900 } });
  page = await browser.newPage();
  const consoleErrors = [];
  page.on("console", (m) => m.type() === "error" && consoleErrors.push(m.text()));
  page.on("pageerror", (e) => consoleErrors.push(String(e)));

  try {
    await page.goto(`${WEB}/#hedge`, { waitUntil: "domcontentloaded" });

    const current = (t) =>
      page.waitForFunction((x) => document.querySelector(".step.current")?.innerText.includes(x), { timeout: 90_000 }, t);

    log("1. connect");
    await click("Connect Freighter", { exact: true });
    await current("Fund with testnet XLM");
    await snap("connected-unfunded");

    log("2. fund XLM");
    await click("Go", { exact: true });
    await toast("Account funded");
    await current("Add USDC trustline");

    log("3. USDC trustline (signed)");
    await click("Sign", { exact: true });
    await toast("USDC trustline added");
    await current("Get 10,000 test USDC");

    log("4. faucet");
    await click("Go", { exact: true });
    await toast("Received 10,000");
    await waitText("10,000.00");
    await snap("onboarded");

    log("5. quote");
    await fill("#notional", "20000");
    await click("Get quote", { exact: true });
    await page.waitForSelector(".quote-head", { timeout: 90_000 });
    await snap("quote");

    log("6. open (signed)");
    await click("Lock rate");
    await toast("opened");
    await page.waitForFunction(() => document.querySelectorAll(".pos-card").length > 0, { timeout: 60_000 });
    await snap("opened");

    log("7. LP deposit (signed)");
    await page.goto(`${WEB}/#lp`, { waitUntil: "domcontentloaded" });
    await waitText("USDC owned by LPs");
    await fill("#dep", "2000");
    await click("Deposit", { exact: true, last: true });
    await toast("Deposited 2,000.00 USDC");
    await snap("deposited");

    log("8. LP withdraw half (signed)");
    await click("Withdraw", { exact: true }); // segmented toggle
    await page.waitForSelector("#wd");
    await fill("#wd", "1000");
    // The account (LP shares) refreshes after the deposit; wait for the submit button.
    await page.waitForFunction(
      () => [...document.querySelectorAll(".form button")].some((b) => b.innerText.trim() === "Withdraw" && !b.disabled),
      { timeout: 60_000 },
    );
    await click("Withdraw", { exact: true, last: true });
    await toast("Withdrew");
    await snap("withdrawn");

    log("9. insufficient balance is blocked in the UI");
    await page.goto(`${WEB}/#hedge`, { waitUntil: "domcontentloaded" });
    await waitText("10,");
    await fill("#notional", "900000");
    await click("Get quote", { exact: true });
    await waitText("Not enough USDC");
    await snap("not-enough-usdc");

    log("10. activity tab");
    await page.goto(`${WEB}/#activity`, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => document.querySelectorAll("table.positions tbody tr").length > 0, { timeout: 60_000 });
    await snap("activity");

    if (consoleErrors.length) {
      log("console errors:", consoleErrors);
      process.exitCode = 1;
    } else {
      log("PASS: no console errors");
    }
  } catch (e) {
    await snap("failure").catch(() => {});
    log("console errors:", consoleErrors);
    throw e;
  } finally {
    await browser.close();
  }
}

main()
  .catch((e) => {
    console.error("[e2e] FAILED:", e.message);
    process.exitCode = 1;
  })
  .finally(() => {
    for (const c of children) c.kill();
    signer.close();
  });
