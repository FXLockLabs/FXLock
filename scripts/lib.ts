// Shared helpers for Testnet scripts. Signing keys stay in the Stellar CLI
// keystore (`stellar keys`); transactions are sent through the CLI.

import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const envDeployments = process.env.DEPLOYMENTS;
export const DEPLOYMENTS = envDeployments
  ? envDeployments.startsWith("/")
    ? envDeployments
    : join(ROOT, envDeployments)
  : join(ROOT, "deployments", "testnet.json");
export const NETWORK = "testnet";
export const EXPLORER = "https://stellar.expert/explorer/testnet";

export type Deployments = Record<string, unknown> & {
  forward_contract: string;
  usdc_sac: string;
  reflector_fx: string;
  hedger: string;
};

export function loadDeployments(): Deployments {
  return JSON.parse(readFileSync(DEPLOYMENTS, "utf8"));
}

export function saveDeployments(d: Deployments): void {
  writeFileSync(DEPLOYMENTS, JSON.stringify(d, null, 2) + "\n");
}

export function keyAddress(name: string): string {
  return execFileSync("stellar", ["keys", "address", name], { encoding: "utf8" }).trim();
}

export function keySecret(name: string): string {
  return execFileSync("stellar", ["keys", "show", name], { encoding: "utf8" }).trim();
}

export interface InvokeResult {
  ok: boolean;
  /** Parsed JSON return value (or raw string). */
  value: unknown;
  txHash?: string;
  stderr: string;
}

/** `stellar contract invoke`; `send = false` only simulates. */
export function invoke(contract: string, source: string, fn: string, args: string[], send = true): InvokeResult {
  const argv = ["contract", "invoke", "--id", contract, "--source", source, "--network", NETWORK];
  if (!send) argv.push("--send=no");
  argv.push("--", fn, ...args);
  const r = spawnSync("stellar", argv, { encoding: "utf8" });
  const out = r.stdout.trim();
  const txHash = /tx\/([0-9a-f]{64})/.exec(r.stderr)?.[1];
  let value: unknown = out;
  try {
    value = out ? JSON.parse(out) : undefined;
  } catch {
    /* keep raw */
  }
  return { ok: r.status === 0, value, txHash, stderr: r.stderr };
}
