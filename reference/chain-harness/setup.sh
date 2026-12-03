#!/usr/bin/env bash
# Usage: reference/chain-harness/setup.sh /path/to/pm-amm
# Copies PREDICT's pm_math.rs and lut.rs (MIT) and swaps the anchor imports for a tiny shim.
set -euo pipefail
SRC="$1/anchor/programs/pm_amm/src"
DST="$(cd "$(dirname "$0")" && pwd)/src"
sed -e 's/^use anchor_lang::prelude::\*;/use crate::shim::*;/' \
    -e 's/^use crate::errors::PmAmmError;/use crate::shim::PmAmmError;/' \
    "$SRC/pm_math.rs" | awk '/^#\[cfg\(test\)\]/{exit} {print}' > "$DST/pm_math.rs"
cp "$SRC/lut.rs" "$DST/lut.rs"
echo "copied pm_math.rs and lut.rs from $SRC"
