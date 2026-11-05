// Sanity check that every vector file is valid JSON with the expected shape.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

const dir = new URL("./vectors/", import.meta.url);

for (const file of readdirSync(dir).filter((f) => f.endsWith(".json"))) {
  test(`${file} is well-formed`, () => {
    const data = JSON.parse(readFileSync(new URL(file, dir), "utf8"));
    assert.equal(typeof data.version, "number");
    assert.ok(Array.isArray(data.vectors));
  });
}
