#!/usr/bin/env python3
"""Generate vectors/math.json.

This is an independent reference implementation (arbitrary-precision Python
ints) of the formulas in contracts/forward/src/math.rs. Both the Rust and TS
implementations must reproduce every vector exactly.

Usage: python3 packages/test-vectors/generate.py
Output is deterministic (fixed seed), so re-running must produce no diff.
"""

import json
import random
from pathlib import Path

PRICE_SCALE = 10**14
BPS_SCALE = 10**4
UNIT = 10**7
MAX_NOTIONAL = 10**17
MAX_PRICE = 10**17
MAX_BPS = 10_000


def ceil_div(a: int, b: int) -> int:
    assert a >= 0 and b > 0
    return -(-a // b)


def trunc_div(a: int, b: int) -> int:
    """Integer division rounding toward zero (Python's // floors)."""
    q = abs(a) // abs(b)
    return q if (a >= 0) == (b > 0) else -q


def px(s: str) -> int:
    """Decimal string -> 14-decimal fixed-point price."""
    whole, _, frac = s.partition(".")
    return int(whole) * PRICE_SCALE + int((frac + "0" * 14)[:14])


def collateral(notional: int, strike: int, cap_bps: int) -> int:
    return ceil_div(notional * strike * cap_bps, PRICE_SCALE * BPS_SCALE)


def fee(notional: int, strike: int, fee_bps: int) -> int:
    return ceil_div(notional * strike * fee_bps, PRICE_SCALE * BPS_SCALE)


def payoff(name, side, notional, strike, cap_bps, settle):
    assert 0 < notional <= MAX_NOTIONAL
    assert 0 < strike <= MAX_PRICE and 0 < settle <= MAX_PRICE
    assert 0 < cap_bps <= MAX_BPS
    c = collateral(notional, strike, cap_bps)
    diff = settle - strike if side == "BuyEUR" else strike - settle
    raw = trunc_div(diff * notional, PRICE_SCALE)
    pnl = max(-c, min(c, raw))
    hedger_out = c + pnl
    vault_out = 2 * c - hedger_out
    assert hedger_out >= 0 and vault_out >= 0
    return {
        "name": name,
        "side": side,
        "notional": str(notional),
        "strike": str(strike),
        "cap_bps": cap_bps,
        "settle_price": str(settle),
        "collateral": str(c),
        "raw_pnl": str(raw),
        "pnl": str(pnl),
        "hedger_out": str(hedger_out),
        "vault_out": str(vault_out),
    }


def main() -> None:
    rng = random.Random(20261105)
    payoffs = []

    # Hand-picked cases: An Phat example (CLAUDE.md 1.1) and cap boundaries.
    n, k = 100_000 * UNIT, px("1.10")
    for side in ("BuyEUR", "SellEUR"):
        for label, s in [
            ("s_eq_k", "1.10"),
            ("inside_up", "1.15"),
            ("inside_down", "1.05"),
            ("at_cap_up", "1.21"),
            ("at_cap_down", "0.99"),
            ("beyond_cap_up", "1.30"),
            ("beyond_cap_down", "0.50"),
            ("one_tick_below_cap", "1.20999999999999"),
        ]:
            payoffs.append(payoff(f"an_phat_{side}_{label}", side, n, k, 1_000, px(s)))

    # Rounding edges.
    for side in ("BuyEUR", "SellEUR"):
        payoffs.append(payoff(f"tiny_{side}", side, 1, PRICE_SCALE, 1, PRICE_SCALE + 1))
        payoffs.append(payoff(f"half_unit_{side}", side, 3, PRICE_SCALE, MAX_BPS, PRICE_SCALE + PRICE_SCALE // 2))
        payoffs.append(payoff(f"odd_strike_{side}", side, 1_234_567, px("1.08765432109876"), 777, px("1.09")))

    # Hard caps (overflow bounds).
    for side in ("BuyEUR", "SellEUR"):
        payoffs.append(payoff(f"max_up_{side}", side, MAX_NOTIONAL, 1, MAX_BPS, MAX_PRICE))
        payoffs.append(payoff(f"max_down_{side}", side, MAX_NOTIONAL, MAX_PRICE, MAX_BPS, 1))
        payoffs.append(payoff(f"max_flat_{side}", side, MAX_NOTIONAL, MAX_PRICE, MAX_BPS, MAX_PRICE))

    # Realistic random cases around EUR/USD.
    for i in range(60):
        side = rng.choice(["BuyEUR", "SellEUR"])
        notional = rng.randint(1, 5_000_000) * UNIT + rng.randint(0, UNIT - 1)
        strike = rng.randint(px("0.90"), px("1.40"))
        cap_bps = rng.choice([100, 250, 500, 1_000, 1_500, 2_000, rng.randint(1, MAX_BPS)])
        move = rng.uniform(-0.3, 0.3)
        settle = max(1, int(strike * (1 + move)) + rng.randint(-10**9, 10**9))
        payoffs.append(payoff(f"random_eurusd_{i:02d}", side, notional, strike, cap_bps, settle))

    # Full-range random cases.
    for i in range(40):
        side = rng.choice(["BuyEUR", "SellEUR"])
        payoffs.append(
            payoff(
                f"random_full_{i:02d}",
                side,
                rng.randint(1, MAX_NOTIONAL),
                rng.randint(1, MAX_PRICE),
                rng.randint(1, MAX_BPS),
                rng.randint(1, MAX_PRICE),
            )
        )

    fees = []
    for notional, strike, bps in [
        (100_000 * UNIT, px("1.10"), 0),
        (100_000 * UNIT, px("1.10"), 10),
        (1, PRICE_SCALE, 1),
        (MAX_NOTIONAL, MAX_PRICE, MAX_BPS),
    ] + [
        (rng.randint(1, 5_000_000 * UNIT), rng.randint(px("0.9"), px("1.4")), rng.randint(0, 100))
        for _ in range(20)
    ]:
        fees.append({"notional": str(notional), "strike": str(strike), "fee_bps": bps, "fee": str(fee(notional, strike, bps))})

    means = []
    for count in [1, 2, 3, 4, 5, 6, 6, 6]:
        prices = [rng.randint(px("1.05"), px("1.15")) for _ in range(count)]
        means.append({"prices": [str(p) for p in prices], "mean": str(sum(prices) // count)})
    means.append({"prices": [str(MAX_PRICE)] * 6, "mean": str(MAX_PRICE)})

    out = {
        "version": 1,
        "description": (
            "Generated by generate.py. Integers are decimal strings. "
            "USDC/notional: 7 decimals; prices: 14 decimals; bps: 10000 = 100%."
        ),
        "payoff": payoffs,
        "fee": fees,
        "mean_price": means,
    }
    path = Path(__file__).parent / "vectors" / "math.json"
    path.write_text(json.dumps(out, indent=2) + "\n")
    print(f"wrote {path} ({len(payoffs)} payoff, {len(fees)} fee, {len(means)} mean vectors)")


if __name__ == "__main__":
    main()
