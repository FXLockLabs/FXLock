import "reflect-metadata";
import { Keypair } from "@stellar/stellar-sdk";
import { SimulationFailed } from "@fxlock/sdk";
import { describe, expect, it, vi } from "vitest";
import type { AppConfig } from "../src/config/app-config";
import type { PositionsRepo } from "../src/db/positions.repo";
import { KeeperService } from "../src/keeper/keeper.service";
import { selectDue } from "../src/keeper/select";
import { StellarTxService } from "../src/stellar/stellar-tx.service";
import { row } from "./fixtures";

const DELAY = 120;
const M = 1_000_000;

describe("selectDue", () => {
  it("skips hold positions", () => {
    const due = selectDue([row({ id: 1 }), row({ id: 2, hold: true })], M + DELAY, DELAY);
    expect(due.map((p) => p.id)).toEqual([1]);
  });

  it("waits KEEPER_DELAY after maturity", () => {
    expect(selectDue([row({})], M + DELAY - 1, DELAY)).toEqual([]);
    expect(selectDue([row({})], M + DELAY, DELAY)).toHaveLength(1);
  });

  it("ignores closed positions and orders by maturity", () => {
    const rows = [
      row({ id: 3, maturity: M + 300 }),
      row({ id: 4, status: "SETTLED" }),
      row({ id: 5, status: "REFUNDED" }),
      row({ id: 6, maturity: M }),
    ];
    expect(selectDue(rows, M + 10_000, DELAY).map((p) => p.id)).toEqual([6, 3]);
  });
});

function keeperWith(open: ReturnType<typeof row>[], invoke: (...a: unknown[]) => Promise<unknown>) {
  const config = { keeperDelaySec: DELAY, keeperEnabled: true } as AppConfig;
  const repo = { listOpen: vi.fn(async () => open) } as unknown as PositionsRepo;
  const stellar = {
    keeper: Keypair.random(),
    forwardCall: (method: string, args: unknown[]) => ({ contract: "C", method, args }),
    invoke: vi.fn(invoke),
  } as unknown as StellarTxService;
  return { keeper: new KeeperService(config, repo, stellar), stellar };
}

describe("KeeperService.round", () => {
  it("settles due positions and skips hold ones", async () => {
    const { keeper, stellar } = keeperWith([row({ id: 1 }), row({ id: 0, hold: true })], async () => ({
      hash: "h1",
      status: "SUCCESS",
    }));
    const out = await keeper.round(M + DELAY);
    expect(out).toEqual([{ id: 1, outcome: "settled", tx: "h1" }]);
    expect(stellar.invoke).toHaveBeenCalledTimes(1);
  });

  it("retries on InsufficientTicks in the next round", async () => {
    let calls = 0;
    const { keeper } = keeperWith([row({ id: 1 })], async () => {
      calls++;
      if (calls === 1) {
        throw new SimulationFailed({ type: "Contract", code: 18, name: "InsufficientTicks" }, "Error(Contract, #18)");
      }
      return { hash: "h2", status: "SUCCESS" };
    });
    expect(await keeper.round(M + DELAY)).toEqual([{ id: 1, outcome: "retry", reason: "InsufficientTicks" }]);
    expect(await keeper.round(M + DELAY + 60)).toEqual([{ id: 1, outcome: "settled", tx: "h2" }]);
  });

  it("treats InvalidStatus as already closed", async () => {
    const { keeper } = keeperWith([row({ id: 1 })], async () => {
      throw new SimulationFailed({ type: "Contract", code: 16, name: "InvalidStatus" }, "");
    });
    expect(await keeper.round(M + DELAY)).toEqual([{ id: 1, outcome: "closed", reason: "InvalidStatus" }]);
  });

  it("builds the settle call with the position id", async () => {
    const { keeper, stellar } = keeperWith([row({ id: 7 })], async () => ({ hash: "h", status: "SUCCESS" }));
    await keeper.round(M + DELAY);
    const call = (stellar.invoke as ReturnType<typeof vi.fn>).mock.calls[0][1] as { method: string; args: unknown[] };
    expect(call.method).toBe("settle");
    expect(call.args[0]).toEqual(StellarTxService.u64(7));
  });
});
