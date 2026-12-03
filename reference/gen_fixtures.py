#!/usr/bin/env python3
"""Write packages/engine/test/fixtures/reference.json from exitra_reference.py (the engine's oracle).

Usage (repo root): python3 -I reference/gen_fixtures.py
"""
import importlib.util
import json
import os
from math import sqrt

from scipy.stats import norm

here = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location("ref", os.path.join(here, "exitra_reference.py"))
ref = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ref)

T = 7 * 86400
out = {"normal": [], "sell": [], "haircut": [], "kstar": [], "planner": [], "appendixA": {}}

for z in [-7.5, -5.9, -4, -2.5, -1, -0.3, 0, 0.2, 1, 2.2, 3.7, 5.9, 7.5]:
    out["normal"].append({"z": z, "cdf": float(norm.cdf(z)), "pdf": float(norm.pdf(z))})
for p in [1e-6, 1e-4, 0.01, 0.02425, 0.1, 0.3, 0.5, 0.77, 0.97575, 0.999, 0.9999]:
    out["normal"].append({"p": p, "ppf": float(norm.ppf(p))})

for P in [0.05, 0.2, 0.5, 0.65, 0.93]:
    z = float(norm.ppf(P))
    for L in [50.0, 947.4, 2506.6]:
        for d in [1.0, 37.0, 400.0, 5000.0]:
            for s in ["yes", "no"]:
                out["sell"].append({"delta": d, "z": z, "L": L, "side": s,
                                    "gross": ref.sell_gross(d, z, L, s), "net": ref.sell_net(d, z, L, s)})
                out["haircut"].append({"delta": d, "P": P, "L": L, "side": s, "h": ref.haircut(d, P, L, s)})

for P in [0.1, 0.3, 0.5, 0.7, 0.9]:
    for lim in [0.05, 0.1, 0.2]:
        for s in ["yes", "no"]:
            out["kstar"].append({"P": P, "limit": lim, "side": s, "k": ref.k_star(P, lim, s)})

for (pos, P, lim, W, tau, L0e, side) in [
    (100, 0.5, 0.10, 6 * 3600, T, 0.0, "both"),
    (250, 0.35, 0.05, 3600, 3 * 86400, 0.0, "yes"),
    (250, 0.35, 0.05, 3600, 3 * 86400, 0.0, "no"),
    (100, 0.6, 0.15, 12 * 3600, 2 * 86400, 0.5, "both"),
    (100, 0.6, 0.15, 12 * 3600, 2 * 86400, 1e9, "both"),
]:
    out["planner"].append({"position": pos, "P": P, "limit": lim, "window": W, "tau": tau,
                           "existingL0": L0e, "side": side,
                           "deposit": ref.required_deposit(pos, P, lim, W, tau, L0e, side)})

# Appendix A, full precision
L0 = 1000 / (ref.c_max(0.5) * sqrt(T))
A = []
for h in [168, 72, 24, 6, 1, 0.25]:
    L = ref.l_eff(L0, h * 3600)
    A.append({"hours": h, "L": L, "net": ref.sell_net(200, 0.0, L), "haircut": ref.haircut(200, 0.5, L)})
B = []
for tau in [24, 72, 168]:
    for W in [1, 6, 24]:
        if W < tau:
            B.append({"tau_h": tau, "W_h": W, "deposit": ref.required_deposit(100, 0.5, 0.10, W * 3600, tau * 3600)})
C = []
for P in [0.1, 0.3, 0.5, 0.7, 0.9]:
    C.append({"P": P, "yes": ref.required_deposit(100, P, 0.10, 6 * 3600, T, side="yes"),
              "no": ref.required_deposit(100, P, 0.10, 6 * 3600, T, side="no")})
d = ref.required_deposit(100, 0.5, 0.10, 6 * 3600, T)
L0p = d / (ref.c_max(0.5) * sqrt(T))
out["appendixA"] = {
    "L0": L0, "A": A, "clock10_secs": ref.exit_clock(200, 0.5, L0, T, 0.10), "B": B, "C": C,
    "band": ref.required_deposit_band(100, [0.5, 0.3, 0.7], 0.10, 6 * 3600, T),
    "D": {"seed": d, "haircut": ref.haircut(200, 0.5, ref.l_eff(L0p, 6 * 3600))},
}

path = os.path.join(here, "..", "packages", "engine", "test", "fixtures", "reference.json")
with open(path, "w") as f:
    json.dump(out, f, indent=1)
print("wrote", os.path.normpath(path))
