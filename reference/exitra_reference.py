#!/usr/bin/env python3
"""
EXITRA reference engine + validation (float64).

Re-implements, from the formulas in sparkfun-labs/pm-amm (anchor/programs/pm_amm/src/
pm_math.rs, instructions/swap.rs, instructions/deposit_liquidity.rs):
  - sell quote (YES->USDC, NO->USDC), buy quote (USDC->YES), 2% fee on the USDC leg
  - exit haircut and exit clock
  - liquidity planner (minimum seed / top-up for an exit target)

Usage:
  pip install scipy
  python3 exitra_reference.py                       # reference tables only
  python3 exitra_reference.py path/to/test_vectors.json
      # also checks this engine against PREDICT's own oracle vectors
      # (sparkfun-labs/pm-amm/oracle/test_vectors.json)

Exit code 0 = every check passed.
"""
import json
import sys
from math import sqrt

from scipy.optimize import brentq
from scipy.stats import norm

FEE_BPS = 200          # swap.rs SWAP_FEE_BPS: 2% on the USDC leg
Z_CLAMP = 5.9          # pm_math.rs Z_CLAMP_LO/HI


# ---------- curve ----------
def g(u):
    """y/L_eff on the curve: u*Phi(u) + phi(u). dg/du = Phi(u)."""
    return u * norm.cdf(u) + norm.pdf(u)


def reserves(P, l_eff):
    """Paper eq. (5)/(6): x = L(g(u) - u), y = L g(u), u = Phi_inv(P)."""
    u = norm.ppf(P)
    return l_eff * (g(u) - u), l_eff * g(u)


def l_eff(l_zero, secs_left):
    if secs_left <= 0:
        raise ValueError("market expired: swaps are refused after end_ts")
    return l_zero * sqrt(secs_left)


def z_of(x, y, l_eff_at_last_accrual):
    """Use L_eff at market.last_accrual_ts: that is when stored reserves were last updated."""
    return (y - x) / l_eff_at_last_accrual


# ---------- swaps (gross = curve output before fee) ----------
def sell_gross(delta, z, L, side="yes"):
    if side == "yes":   # new_z = ((y-x) - delta)/L ; output = y_old - y_new
        z1 = max(-Z_CLAMP, min(Z_CLAMP, z - delta / L))
        return L * (g(z) - g(z1))
    else:               # new_z = ((y-x) + delta)/L ; output = x_old - x_new
        z1 = max(-Z_CLAMP, min(Z_CLAMP, z + delta / L))
        return L * ((g(z) - z) - (g(z1) - z1))


def sell_net(delta, z, L, side="yes"):
    gross = sell_gross(delta, z, L, side)
    return gross - gross * FEE_BPS / 10_000   # on-chain: integer floor on raw units


def buy_yes_gross(usdc, x, y, L):
    """USDC->YES (fee excluded, as in the oracle vectors): y_new = y + d; x_new on curve; out = d + x - x_new."""
    y1 = y + usdc
    z1 = brentq(lambda z: L * g(z) - y1, -12, 12)
    x1 = L * (g(z1) - z1)
    return usdc + (x - x1), norm.cdf(z1)


# ---------- exit risk ----------
def haircut(delta, P, L, side="yes"):
    """Loss vs marking the position at the current price, fee included."""
    z = norm.ppf(P)
    mark = delta * (P if side == "yes" else 1 - P)
    return 1 - sell_net(delta, z, L, side) / mark


def exit_clock(delta, P, l_zero, secs_left_now, limit, side="yes"):
    """Seconds-before-close at which the haircut first exceeds `limit` (None if never within the market)."""
    f = lambda s: haircut(delta, P, l_eff(l_zero, s), side) - limit
    if f(secs_left_now) > 0:
        return secs_left_now          # already unsafe now
    if f(1.0) <= 0:
        return None                   # safe until the last second
    return brentq(f, 1.0, secs_left_now)


# ---------- liquidity planner ----------
def c_max(P):
    """deposit_liquidity.rs / suggest_l_zero_for_max_reserve: dL0 = D / (c_max * sqrt(tau))."""
    u = norm.ppf(P)
    cy = u * P + norm.pdf(u)
    return max(cy, cy - u)


def k_star(P, limit, side="yes"):
    """delta/L_eff at which the haircut equals the limit (depends only on P and the limit)."""
    if limit <= FEE_BPS / 10_000:
        raise ValueError("limit must exceed the 2% fee")
    return brentq(lambda k: haircut(k, P, 1.0, side) - limit, 1e-12, 50)


def required_l_zero(position_usd, P, limit, window_secs, side="yes"):
    price = P if side == "yes" else 1 - P
    delta = position_usd / price
    return (delta / k_star(P, limit, side)) / sqrt(window_secs)


def required_deposit(position_usd, P, limit, window_secs, secs_left_now, existing_l_zero=0.0, side="both"):
    """Minimum USDC to deposit now (top-up if the market already has liquidity). Price held at P."""
    sides = ["yes", "no"] if side == "both" else [side]
    need = max(required_l_zero(position_usd, P, limit, window_secs, s) for s in sides)
    return max(0.0, need - existing_l_zero) * c_max(P) * sqrt(secs_left_now)


def required_deposit_band(position_usd, prices, limit, window_secs, secs_left_now):
    """Worst case across an expected price range (seeded at prices[0])."""
    P0 = prices[0]
    need = max(required_l_zero(position_usd, P, limit, window_secs, s) for P in prices for s in ("yes", "no"))
    return need * c_max(P0) * sqrt(secs_left_now)


# ---------- validation against PREDICT oracle vectors ----------
def validate(path):
    v = json.load(open(path))
    fails = 0

    def chk(name, got, exp, tol):
        nonlocal fails
        ok = abs(got - exp) <= tol * max(1.0, abs(exp))
        fails += not ok
        print(f"  {'PASS' if ok else 'FAIL'} {name}: got {got:.10g} expected {exp:.10g}")

    print("Validation vs sparkfun-labs/pm-amm oracle/test_vectors.json")
    for r in v["reserves"]["l_eff_1000"]:
        x, y = reserves(r["price"], r["l_eff"])
        chk(f"reserves x P={r['price']}", x, r["x"], 1e-9)
        chk(f"reserves y P={r['price']}", y, r["y"], 1e-9)
    s = v["suggest_l_zero"]["budget_1000_7d"]
    chk("L0 for $1000 / 7d at P=0.5", s["budget"] / (c_max(0.5) * sqrt(s["duration_secs"])), s["l_zero"], 1e-12)
    chk("L_eff at start", l_eff(s["l_zero"], s["duration_secs"]), s["l_eff_0"], 1e-12)
    a = v["accrual"]["1day_at_p_0.5"]
    x0, _ = reserves(0.5, l_eff(a["l_zero"], a["end_ts"]))
    x1, _ = reserves(0.5, l_eff(a["l_zero"], a["end_ts"] - 86400))
    chk("accrual: YES released after 1 day", x0 - x1, a["delta_x"], 1e-9)
    for r in v["swap"]["at_p_0.5"]:
        out, p_new = buy_yes_gross(r["delta_in"], r["x"], r["y"], r["l_eff"])
        chk(f"buy USDC->YES {r['delta_in']}", out, r["output"], 1e-8)
        chk(f"price after buy {r['delta_in']}", p_new, r["price_new"], 1e-8)
    # The program's own Rust test asserts USDC->YES->USDC round-trip loss < 0.001 (gross).
    # The vectors contain no sell case, so we check the sell path the same way.
    x, y = reserves(0.5, 1000.0)
    for d in [1.0, 10.0, 100.0]:
        out, p1 = buy_yes_gross(d, x, y, 1000.0)
        back = sell_gross(out, norm.ppf(p1), 1000.0, "yes")
        chk(f"round trip USDC->YES->USDC {d}", back, d, 1e-9)
    print(f"  {fails} failure(s)")
    return fails


# ---------- reference tables ----------
def tables():
    T = 7 * 86400
    L0 = 1000 / (c_max(0.5) * sqrt(T))
    print(f"\nA. Exit value of 200 YES ($100 at P=0.5), $1,000 seeded, 7-day market (L0={L0:.6f})")
    print("   time left |  L_eff  | exit value (net) | haircut")
    for h in [168, 72, 24, 6, 1, 0.25]:
        L = l_eff(L0, h * 3600)
        print(f"   {h:>8}h | {L:7.1f} | {sell_net(200, 0.0, L):16.2f} | {haircut(200, 0.5, L):6.1%}")
    s = exit_clock(200, 0.5, L0, T, 0.10)
    print(f"   exit clock at 10% limit: {s / 3600:.2f} h before close")

    print("\nB. Planner: seed for a $100 position exitable at <=10% loss until W before close (P=0.5)")
    for tau in [24, 72, 168]:
        cells = []
        for W in [1, 6, 24]:
            cells.append("n/a" if W >= tau else f"${required_deposit(100, 0.5, 0.10, W * 3600, tau * 3600):,.0f}")
        print(f"   {tau:>3}h market | W=1h {cells[0]:>8} | W=6h {cells[1]:>8} | W=24h {cells[2]:>8}")

    print("\nC. Planner: price sensitivity (7-day market, $100, 10% limit, W=6h)")
    for P in [0.1, 0.3, 0.5, 0.7, 0.9]:
        dy = required_deposit(100, P, 0.10, 6 * 3600, T, side="yes")
        dn = required_deposit(100, P, 0.10, 6 * 3600, T, side="no")
        print(f"   P={P}: YES ${dy:>9,.0f} | NO ${dn:>9,.0f}")
    band = required_deposit_band(100, [0.5, 0.3, 0.7], 0.10, 6 * 3600, T)
    print(f"   seeded at 0.5, expecting 0.3-0.7: ${band:,.0f}")

    # Forward check: the planned seed must give exactly the limit at T-W.
    d = required_deposit(100, 0.5, 0.10, 6 * 3600, T)
    L0p = d / (c_max(0.5) * sqrt(T))
    h = haircut(200, 0.5, l_eff(L0p, 6 * 3600))
    print(f"\nD. Forward check: seed ${d:,.2f} -> haircut at 6h before close = {h:.6%} (target 10%)")
    return abs(h - 0.10) < 1e-9


if __name__ == "__main__":
    failures = 0
    if len(sys.argv) > 1:
        failures += validate(sys.argv[1])
    failures += 0 if tables() else 1
    sys.exit(1 if failures else 0)
