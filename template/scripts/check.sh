#!/bin/sh
set -eu
cd "$(dirname "$0")/.."

# Replace these commands with the SDK toolchain's checks.
./scripts/format-check.sh
./scripts/lint.sh
./scripts/test.sh
./scripts/audit.sh
./scripts/conformance.sh
