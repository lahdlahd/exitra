#!/usr/bin/env python3
"""Regenerate packages/engine/src/lut-tables.ts from PREDICT's lut.rs.

Usage: python3 -I reference/gen_lut.py path/to/pm-amm/anchor/programs/pm_amm/src/lut.rs
Run from the repo root.
"""
import re
import sys

src = open(sys.argv[1]).read()


def tab(name):
    m = re.search(r"pub const %s: \[f64; 2049\] = \[(.*?)\];" % name, src, re.S)
    vals = [v.strip() for v in m.group(1).split(",") if v.strip()]
    assert len(vals) == 2049, (name, len(vals))
    return vals


for k, want in [("LUT_N", "2048"), ("LUT_Z_MIN", "-6.0"), ("LUT_STEP", "5.859375000000000e-03"),
                ("LUT_INV_STEP", "1.706666666666667e+02")]:
    got = re.search(r"pub const %s: \w+ = ([^;]+);" % k, src).group(1)
    assert got == want, (k, got)

out = [
    "// GENERATED from sparkfun-labs/pm-amm anchor/programs/pm_amm/src/lut.rs (commit d5b407b6, MIT).",
    "// Do not edit. Regenerate with reference/gen_lut.py.",
    "export const LUT_N = 2048;",
    "export const LUT_Z_MIN = -6.0;",
    "export const LUT_STEP = 5.859375000000000e-03;",
    "export const LUT_INV_STEP = 1.706666666666667e+02;",
    "export const PHI_LUT: readonly number[] = [" + ",".join(tab("PHI_LUT")) + "];",
    "export const CDF_LUT: readonly number[] = [" + ",".join(tab("CDF_LUT")) + "];",
    "",
]
open("packages/engine/src/lut-tables.ts", "w").write("\n".join(out))
print("wrote packages/engine/src/lut-tables.ts")
