#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
npm ci
npm exec -- tsc --noEmit
npm run build
npm test
npm audit --audit-level=critical
