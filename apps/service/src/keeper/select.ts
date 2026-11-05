import type { PositionRow } from "../db/positions.repo";

/**
 * Positions the keeper should try to settle now: still OPEN, not on hold
 * (evidence positions), and at least `delaySec` past maturity (Reflector
 * publishes the maturity tick a little after the tick time).
 */
export function selectDue(rows: PositionRow[], nowSec: number, delaySec: number): PositionRow[] {
  return rows
    .filter((p) => p.status === "OPEN" && !p.hold && nowSec >= Number(p.maturity) + delaySec)
    .sort((a, b) => Number(a.maturity) - Number(b.maturity) || Number(a.id) - Number(b.id));
}
