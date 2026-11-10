// Evidence for the hold position (CLAUDE.md 6.3), > 24h after its maturity:
//   1. settle(id) is submitted on-chain and rejected with InsufficientTicks
//      (the oracle no longer has the maturity ticks)
//   2. refund(id) succeeds and returns the collateral
//
// Usage: node scripts/hold-evidence.ts [id]   (default: first hold position)

import { SorobanTx, nativeToScVal, Keypair, type Call } from "@fxlock/sdk";
import { EXPLORER, keySecret, loadDeployments, saveDeployments } from "./lib.ts";

const d = loadDeployments();
const holds = (d.hold_positions as Array<{ id: number }> | undefined) ?? [];
const id = Number(process.argv[2] ?? holds[0]?.id ?? 0);
const tx = new SorobanTx("https://soroban-testnet.stellar.org", "Test SDF Network ; September 2015");
// Anyone may call settle / refund: the keeper account pays the fees.
const caller = Keypair.fromSecret(keySecret("fxlock-keeper"));
const call = (method: string): Call => ({
  contract: d.forward_contract,
  method,
  args: [nativeToScVal(BigInt(id), { type: "u64" })],
});

const pos = (await tx.simulate(caller.publicKey(), call("get_position"))) as { status: unknown[]; maturity: bigint };
const status = String(pos.status[0]);
const hoursPast = (Date.now() / 1000 - Number(pos.maturity)) / 3600;
console.log(`position #${id}: ${status}, maturity ${new Date(Number(pos.maturity) * 1000).toISOString()} (${hoursPast.toFixed(1)}h ago)`);
if (status !== "Open") throw new Error(`position #${id} is ${status}, nothing to do`);
if (hoursPast < 24) throw new Error("wait until the oracle history (~22h) no longer covers the maturity");

// 1. settle -> InsufficientTicks. Footprint borrowed from refund(id), which
//    reads the same config, position and oracle tick entries and succeeds.
const settle = await tx.invokeExpectingFailure(caller, call("settle"), { footprintFrom: call("refund") });
console.log(`settle(#${id}) -> ${settle.status} ${settle.error?.name ?? ""}`);
console.log(`  ${EXPLORER}/tx/${settle.hash}`);
if (settle.status !== "FAILED" || settle.error?.name !== "InsufficientTicks") {
  throw new Error("expected settle to be rejected with InsufficientTicks");
}

// 2. refund -> success
const refund = await tx.invoke(caller, call("refund"));
console.log(`refund(#${id}) -> ${refund.status}`);
console.log(`  ${EXPLORER}/tx/${refund.hash}`);

const ev = (d.evidence as Record<string, unknown>) ?? {};
ev.hold_settle_insufficient_ticks = { id, tx: settle.hash, error: settle.error?.name };
ev.hold_refund = { id, tx: refund.hash };
d.evidence = ev;
saveDeployments(d);
console.log("saved to deployments/testnet.json");
