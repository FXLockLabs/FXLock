// Sanity checks on the shared vectors so a broken regeneration fails fast.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const math = JSON.parse(readFileSync(new URL("./vectors/math.json", import.meta.url), "utf8"));

test("math.json has the expected shape", () => {
  assert.equal(math.version, 1);
  assert.ok(math.payoff.length >= 50);
  assert.ok(math.fee.length > 0);
  assert.ok(math.mean_price.length > 0);
});

test("every payoff vector conserves 2 * collateral", () => {
  for (const v of math.payoff) {
    const c = BigInt(v.collateral);
    assert.equal(BigInt(v.hedger_out) + BigInt(v.vault_out), 2n * c, v.name);
  }
});

test("vector names are unique", () => {
  const names = math.payoff.map((v) => v.name);
  assert.equal(new Set(names).size, names.length);
});

test("quote.json has hex hashes", () => {
  const q = JSON.parse(readFileSync(new URL("./vectors/quote.json", import.meta.url), "utf8"));
  assert.ok(q.vectors.length > 0);
  for (const v of q.vectors) assert.match(v.hash, /^[0-9a-f]{64}$/);
});
