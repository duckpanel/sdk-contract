# Contract 1.0 baseline · December 2026

Plan 2b covers 14 rules. Three fail in both SDKs, four only on web and seven only in Godot.
Paths below are relative to each SDK repository.

- Web (`duckpanel-js/docs/conformance/2026-12-web-baseline.txt`) recorded 44 passes, 7 failures and 1 skip.
- Godot (`duckpanel-godot/docs/conformance/2026-12-godot-baseline.txt`) recorded 40 passes, 10 failures and 2 skips.

Each CLI report covers 52 of the 56 [contract rules](../../SPEC.md).
SKIP records a platform limitation. **Not reported** means the CLI emitted no result.
Three such rules are optional (MAY) and one requires native tests.

## Plan 2b worklist and results

| Rule | Web | Godot | SDK changes or coverage notes |
|---|---|---|---|
| C-API-1 | PASS | PASS |  |
| C-API-2 | FAIL | PASS | `packages/web/src/index.ts` Ignore repeated init with a warning and keep the first settings. |
| C-API-3 | PASS | PASS |  |
| C-API-4 | FAIL | PASS | `packages/web/src/index.ts` Warn on calls before init (SHOULD). |
| C-API-5 | PASS | PASS |  |
| C-WIRE-1 | FAIL | PASS | `packages/web/src/client.ts` Remove the project key from the body. |
| C-WIRE-2 | PASS | PASS |  |
| C-WIRE-3 | FAIL | FAIL | `packages/web/src/client.ts` Validate names and properties before queueing. `addons/duckpanel/wire.gd` Allow property values at depth 3. |
| C-WIRE-4 | PASS | FAIL | `addons/duckpanel/client.gd` Reject `track("$error")` with a warning. |
| C-BATCH-1 | PASS | PASS |  |
| C-BATCH-2 | FAIL | FAIL | `packages/web/src/client.ts` and `addons/duckpanel/client.gd` Clamp batch size, interval and queue capacity with warnings. Web missed the threshold warning. Godot flushed below the minimum interval. |
| C-BATCH-3 | PASS | PASS |  |
| C-BATCH-4 | FAIL | FAIL | `packages/web/src/client.ts` and `addons/duckpanel/client.gd` Reset the drop count when building each batch instead of waiting for delivery. |
| C-RETRY-1 | PASS | PASS |  |
| C-RETRY-2 | PASS | PASS |  |
| C-RETRY-3 | FAIL | PASS | `packages/web/src/transport.ts` Abort stalled requests after 30 s by default and retry. |
| C-RETRY-4 | PASS | FAIL | `addons/duckpanel/client.gd` Make saved batches due immediately on reload. |
| C-AUTO-1 | PASS | PASS |  |
| C-AUTO-2 | PASS | FAIL | `addons/duckpanel/client.gd` Lowercase the OS name, separate the version and hyphenate the locale. |
| C-AUTO-3 | PASS | PASS |  |
| C-ID-1 | PASS | PASS |  |
| C-ID-2 | PASS | PASS |  |
| C-ID-3 | PASS | FAIL | `addons/duckpanel/client.gd` Clear the error trail on reset. |
| C-ID-4 | PASS | PASS |  |
| C-OPT-1 | PASS | PASS |  |
| C-OPT-2 | PASS | PASS |  |
| C-OPT-3 | PASS | PASS |  |
| C-OPT-4 | PASS | PASS |  |
| C-OPT-5 | PASS | PASS |  |
| C-TTL-1 | PASS | PASS |  |
| C-TTL-2 | PASS | PASS |  |
| C-TTL-3 | PASS | PASS |  |
| C-TTL-4 | PASS | PASS |  |
| C-TTL-5 | PASS | PASS |  |
| C-TTL-6 | PASS | PASS |  |
| C-TTL-7 | PASS | PASS |  |
| C-ERR-1 | PASS | FAIL | `addons/duckpanel/errors.gd` Honour the release override before falling back to the project version. |
| C-ERR-2 | PASS | PASS |  |
| C-ERR-3 | PASS | FAIL | `addons/duckpanel/client.gd` Omit super properties if the merged report exceeds 64 KiB. `addons/duckpanel/errors.gd` Cut text at UTF-8 boundaries. |
| C-ERR-4 | PASS | PASS |  |
| C-ERR-5 | PASS | PASS |  |
| C-ERR-6 | PASS | FAIL | `addons/duckpanel/duckpanel.gd` Call `save_now()` after flushing captured reports and before returning. |
| C-PLAT-1 | PASS | PASS |  |
| C-PLAT-2 | Not reported | Not reported | MAY · Awaiting flush |
| C-PLAT-3 | Not reported | Not reported | MAY · Independent clients |
| C-PLAT-4 | PASS | SKIP | GDScript lacks exception objects. |
| C-PLAT-5 | SKIP | PASS | Browser pages lack package versions. |
| C-PLAT-6 | PASS | PASS |  |
| C-PLAT-7 | PASS | PASS |  |
| C-PLAT-8 | PASS | PASS |  |
| C-PLAT-9 | PASS | SKIP | Native Godot lacks browser beacons. |
| C-PLAT-10 | PASS | PASS |  |
| C-PLAT-11 | Not reported | Not reported | Native tests only · Automatic error capture (MUST) |
| C-PLAT-12 | Not reported | Not reported | MAY · Console capture |
| C-PLAT-13 | PASS | PASS |  |
| C-PLAT-14 | PASS | PASS |  |

Godot passed C-BATCH-1 on real timers in all three runs. The first two measured
1,204 ms and 1,209 ms for a 1 s interval (allowed range 900–1,600 ms).
For C-BATCH-2, an unrelated storage warning can satisfy a check for any warning.
Verify the specific clamp warning when testing the fix.

## Device compatibility with suite 1.1.0

On 2026-12-19, suite 1.1.0 produced reports identical byte for byte to each
SDK's committed `docs/conformance/contract-1.0.txt` for both
`duckpanel-python` (`e13f408`, 859 bytes) and `duckpanel-go` (`ab26558`, 925 bytes).

## Contract 1.1 compatibility with suite 1.2.0

On 2026-12-21, suites 1.1.1 and 1.2.0 produced byte-identical reports for
both contract 1.1 adapters from `duckpanel-go` (`51efa10`). The device report
was 925 bytes and the `ServerClient` report was 561 bytes.

## Contract 1.2 compatibility with suite 1.3.0

On 2026-12-23, suites 1.2.0 and 1.3.0 produced byte-identical reports for
both contract 1.2 adapters from `duckpanel-go` (`c3dc810`). The device report
was 964 bytes and the `ServerClient` report was 600 bytes.
