# Duckpanel SDK contract 1.3

MUST marks required behaviour, SHOULD a recommendation and MAY an option.
R numbers refer to the SDK consistency inventory. “Agreed” denotes shared behaviour.
The [requests](fixtures/requests) store the request target in `_url` outside the transmitted body. Every top-level key of a request fixture that starts with `_` is a note about the fixture and is never transmitted: `_url`, and on the error fixtures `_source` (where the report was captured, or that it was constructed) and `_position` (the runtime's own line and column for the first frame, before this contract's bases are applied). A test that replays a fixture removes every such key first.

*Rules apply to device clients unless marked
server. A server client meets the server rules and the shared rules listed in
[Server clients](#server-clients).*

## API

| ID | Level | Behaviour | Source |
|---|---|---|---|
| C-API-1 | MUST | State the supported contract version. Provide `init(project_key, options)`, where `options.endpoint` is optional. Where an API takes the endpoint by position, that argument may be omitted or empty. Provide track, identify, set_user_properties, set_once, increment, register, flush, reset, opt_out, opt_in, an opt-out query and capture_error where supported, and from contract 1.3 screen, time, timeEnd and group. Use idiomatic names, including hasOptedOut or is_opted_out. | R19, SDK design §2, contract 1.3 |
| C-API-2 | MUST | Ignore a second init on the same client with a warning. Keep the first settings. | R20 |
| C-API-3 | MUST | Ignore calls before init without throwing. | R21 |
| C-API-4 | SHOULD | Warn on calls before init. | R21 |
| C-API-5 | MUST | Flush starts sending all pending work. | R22 |

## Events and transport

| ID | Level | Behaviour | Source |
|---|---|---|---|
| C-WIRE-1 | MUST | POST JSON to `/v1/batch?key=…`. Put the project key only in the query. Content-Type text/plain is accepted. The server detects gzip from the bytes without requiring Content-Encoding. Send a UUID batch_id, sdk with string name and version and optional nonnegative integer dropped, and an events array of 1–500 items. From contract 1.3 a 2xx answer may carry `attachments` (C-ATT-7). Only the answer's `attachments` says what to upload; its `ok` field says nothing about attachments. A server sends `attachments` only in a 2xx answer that has `"ok": true`. | R17, R3, v1 §8 |
| C-WIRE-2 | MUST | Each event carries event (string), time (device clock in integer Unix milliseconds), distinct_id (nonempty string), props (object) and optionally ttl_days. Send valid JSON only, never non-finite numeric literals. | agreed, R37 |
| C-WIRE-3 | MUST | Before queueing, track rejects any server-invalid event with a warning and keeps sending the rest. Names contain 1–255 Unicode characters. Allow up to 255 properties, each value up to 8192 serialized UTF-8 bytes and depth 3. Scalars have depth zero and each array or object adds one. | R1, R2 |
| C-WIRE-4 | MUST | Reject track("$error") with a warning. Only error capture creates this event. From contract 1.3 also reject `$timing`, `$app_start`, `$screen_load`, `$web_vitals`, `$hang`, `$frame_stats` and `$network_stats` with a warning. Only the SDK's timing and measuring code creates them. From contract 1.3 an SDK that provides group also rejects `$group_set`, and one that sends `$frustration` (C-FRU) also rejects that name. An SDK that never sends `$frustration` need not reject it: a server drops an event of that name that lacks its fields and keeps the rest of the batch. From contract 1.3 a caller or super property named `$session_start`, `$groups`, `$referrer_host`, `$utm_source`, `$utm_medium`, `$utm_campaign`, `$utm_term` or `$utm_content` is dropped with a warning and the event is sent without it. Only the SDK sets them. | R12, contract 1.3 |

### Endpoint

| ID | Level | Behaviour | Source |
|---|---|---|---|
| C-END-1 | MUST | Treat a missing, null, empty or whitespace-only endpoint as unset and use `https://ingest.duckpanel.io`. Export that value as a public constant. Never read the endpoint from the environment implicitly. | contract 1.2 |
| C-END-2 | MUST | Accept an explicit endpoint only as an absolute `http` or `https` URL without a query or fragment. Remove trailing slashes and keep any path. Send to `<endpoint>/v1/batch?key=…` and source maps to `<endpoint>/v1/sourcemaps`. | contract 1.2 |
| C-END-3 | MUST | For any other value, warn with the exact text `duckpanel: invalid endpoint; expected an http(s) base URL without query or fragment` and leave the client uninitialised. A later init with a valid endpoint initialises it. Never fall back to the default. | contract 1.2 |

## Delivery

| ID | Level | Behaviour | Source |
|---|---|---|---|
| C-BATCH-1 | MUST | Send when flush_at events accumulate or flush_interval elapses, whichever comes first. No event waits beyond the interval except for minor timer scheduling tolerance or blocked delivery. | v1 §8, R33 |
| C-BATCH-2 | MUST | Default flush_at to 50 (1–500), flush_interval to 10 s (1 s–10 min), max_queued_events to 10,000 (100–100,000). Clamp out-of-range settings with a warning. | R3, R4 |
| C-BATCH-3 | MUST | Persist unsent work offline. At the event cap evict oldest built batches first, then oldest queued events. Count every evicted event. | agreed |
| C-BATCH-4 | MUST | Attach accumulated drops as sdk.dropped to the next batch built and reset the count at build time. Report each drop in at most one batch. | R6, R7 |
| C-RETRY-1 | MUST | Complete on 2xx. Retry 429, 5xx and network failures indefinitely with delay min(300 s, 1 s × 2^attempts) and ±20% jitter. Drop on any other status. | agreed |
| C-RETRY-2 | MUST | Keep one request in flight. Freeze the body at build time and retry byte for byte with the same batch_id. | agreed |
| C-RETRY-3 | MUST | Time out requests (default 30 s) and retry timed-out batches. The conformance scenario allows 40 s (default plus 10 s). | R5 |
| C-RETRY-4 | MUST | Make all saved batches due immediately on restart, subject to opt-out. | R16 |

## Properties and identity

| ID | Level | Behaviour | Source |
|---|---|---|---|
| C-AUTO-1 | MUST | Set $platform to the lower-case build target web, ios, android, windows, macos or linux, otherwise the lower-case engine name. Browser pages always use web. | R8 |
| C-AUTO-2 | MUST | Use the same lower-case names for $os, separating $os_version. Format available $locale as BCP 47 with hyphens, e.g. en-US. | R9, R10 |
| C-AUTO-3 | MUST | Merge registered super properties into every event, then automatic properties, then $session_id, then caller properties. Later values win. Apply the error budget below. Performance events follow C-PERF-2 instead. | agreed |
| C-AUTO-4 | MUST | From contract 1.3 every event carries `$release` and `$update_id` when the SDK has them, performance events included, and `$environment` when the environment is not `production`. `$error` still always carries `$environment` (C-ERR-2). Every SDK accepts a `release` init option, and an `update_id` init option where the platform has updates; a value passed there always wins over any default or stamped release, and is the fallback where a build step registers none. Without a `release` option, `$release` is `<app version> (<build>)` where the platform gives a build number (Android's version code, Apple's bundle version, or the build number Unity, Godot, MAUI or Flutter exposes). A browser, Electron, React Native or bundled server build without a `release` option uses the release its build step stamped as the global `__DUCKPANEL_RELEASE__`, when that is nonempty text. Otherwise no `$release` is sent. An app running the bundle built into its binary (a store build that has applied no downloaded update) sends no `$update_id`, even when the update library reports an id for that built-in bundle: `$update_id` is sent only for a downloaded update or when the app passes one itself. | C5, contract 1.3 |
| C-ID-1 | MUST | Create and persist a random UUIDv4 anonymous ID on first use. On identify switch to the user ID and send $identify with $anon_distinct_id linking the original ID. Ignore a repeated ID and warn on an empty ID. | agreed |
| C-ID-2 | MUST | Send set, set-once and increment as $set, $set_once and $add respectively, nesting the values under the matching property name. Increment defaults to one. | agreed, R28 |
| C-ID-3 | MUST | On reset create a fresh anonymous ID and session, clear super properties and all error trails and retain queued work. From contract 1.3 reset keeps running timers, an open summary window and the current screen. | R13, agreed |
| C-ID-4 | MUST | Start a fresh session on each launch and after more than 30 idle minutes. Keep the session at exactly 30 minutes. Never persist session state across launches. | R38 |
| C-ID-5 | MUST | From contract 1.3 the first event the SDK queues in a session carries `$session_start: true`, and no other event carries the property. An event is queued once it has passed validation, opt-out, sampling and before_send; an event dropped before that leaves the mark to the next event queued. Any event that carries `$session_id` can carry the mark, performance events included; summary events never do. Each new session (C-ID-4, or reset under C-ID-3) is marked on its own first queued event. The mark is kept in memory only. A report about an earlier run (C-ERR-6) never carries it. | C5, contract 1.3 |

## Device opt-out

| ID | Level | Behaviour | Source |
|---|---|---|---|
| C-OPT-1 | MUST | Save explicit in and out choices across restarts. Only when never chosen use opt_out_by_default (default false). Query returns the effective state. On an opted-out start wipe saved work before any startup send. | 10b |
| C-OPT-2 | MUST | On opt_out immediately clear queue, outbox, drop count, pending reports and all breadcrumb trails in memory and storage. Never request server deletion. From contract 1.3 it also discards running timers and an open summary window, sending neither. | 10b |
| C-OPT-3 | MUST | While out silently ignore track, identify, register, user updates, internal events and all errors before hooks or rate limiting. Keep reset and local ID access working. From contract 1.3 opt_out keeps the current screen, and screen while opted out sets the current screen but adds no crumb and measures no `$screen_load`. | 10b |
| C-OPT-4 | MUST | Stop all sends including timers, flush and beacons. An already started request may finish but cannot retry. Recheck pending work before each send even across rapid out/in transitions. | 10b |
| C-OPT-5 | MUST | On opt_in keep the current ID, clear trails again and restore no discarded work. React Native re-registers device properties. | 10b |

## Lifetime

| ID | Level | Behaviour | Source |
|---|---|---|---|
| C-TTL-1 | MUST | Omit ttl_days without a lifetime. Otherwise send an integer 1–3650 beside event, time, distinct_id and props, never inside props. Expiry is event time plus that many days, independent of project retention and only able to shorten it. | SDK design §2 |
| C-TTL-2 | MUST | Accept only a ttl object in init options or track's third argument with one or more of months, weeks, days. Allow mixtures of nonnegative whole numbers and no shorthand. | SDK design §2 |
| C-TTL-3 | MUST | From the event's UTC date add calendar months in one step, clamping to the last day of the target month. Add weeks × 7 and days. Return the whole-day difference, including all eight cases below. | SDK design §2 |
| C-TTL-4 | MUST | Validate totals against now at init and per call. For wrong types, unknown keys, empty objects, fractions, negatives, NaN or totals outside 1–3650 warn once with the exact text below. Ignore the invalid lifetime, never throw or discard the event. Without a valid default send it without a lifetime. | SDK design §2 |
| C-TTL-5 | MUST | Recompute the accepted init lifetime for every event from its own time, capped at 3650 days. Use the shorter of init and valid per-call lifetimes. | SDK design §2 |
| C-TTL-6 | MUST | Use only the init lifetime for every event beginning with $, including $identify and $error. Ignore per-call ttl on these events. | SDK design §2 |
| C-TTL-7 | MUST | Preserve queued ttl_days across reload and restart. | SDK design §2 |

```text
duckpanel: ttl must be { months, weeks, days } in whole numbers, adding up to 1 to 3650 days; ignored
```

[Fixed conversions](fixtures/ttl-cases.json) use UTC midnight. The last column gives the raw result before validation.

| Date | Months | Weeks | Days | Total days |
|---|---:|---:|---:|---:|
| 2026-01-15 | 1 | 0 | 0 | 31 |
| 2026-02-15 | 1 | 0 | 0 | 28 |
| 2026-01-31 | 1 | 0 | 0 | 28 |
| 2028-01-31 | 1 | 0 | 0 | 29 |
| 2027-06-01 | 12 | 0 | 0 | 366 |
| 2026-11-30 | 14 | 0 | 0 | 426 |
| 2026-03-10 | 2 | 1 | 2 | 70 |
| 2026-03-10 | 120 | 0 | 0 | 3653 (refused at init, capped to 3650 on event conversion) |

## Error capture

| ID | Level | Behaviour | Source |
|---|---|---|---|
| C-ERR-1 | MUST | Support capture_errors, environment, before_send and release. Let before_send edit or discard a report before rate limiting. | R25, observability §7 |
| C-ERR-2 | MUST | Send $error with $error_type, $error_message, $handled, $fatal, $frames, $trail, $environment and automatic properties. Include available release, debug and update IDs. Frames describe function, file, line, column and in_app. From contract 1.3 also send $mechanism (C-NAT-3), $screen_name when a current screen is known (C-PERF-5), and $modules (C-NAT-2) and $attachments (C-ATT-1) where they apply. Frames take the kinds of C-NAT-1. A frame's line is 1-based and its column 0-based: move a runtime's 1-based column down by one, and send a Hermes bytecode offset as it is. Omit a line or column the runtime does not give; never invent one. A column is in the runtime's own unit and is never converted: a JavaScript engine's column counts UTF-16 code units, as a source map does, and CPython's counts UTF-8 bytes. From contract 1.3, on an end user's device a text frame's file never carries an absolute on-disk path or a `file:` URL. The SDK sends `/` followed by the last path segment, where both `/` and `\` separate segments and a query or fragment is dropped (`file:///Users/x/app/dist/main.js` and `C:\Users\x\app\main.js` → `/main.js`). When no last segment remains (the path ends in `/` or `\`), the frame has no file. It MAY instead send a longer trailing part relative to the app or package root that cannot reach above it, such as `pkg/module.py`, `Assets/…` or `Module/File.swift`, or a URI scoped to that root, such as `res://…` or a `package:` URI. An `http:` or `https:` script URL is sent as it is. `in_app`, and anything else the SDK derives from the full path, is decided before the path is shortened. Paths written into a build on the developer's machine, such as Rust panic locations, Go file names and .NET PDB file names, are not covered by this rule. | observability §7 |
| C-ERR-3 | MUST | Limit serialized report props including super properties to 64 KiB. Omit super properties if needed. In place of normal value limits allow an object $context within this budget, $error_message up to 8 KiB of text, 100 frames with 1 KiB text fields and 100 crumbs of 2 KiB each. Truncate as valid UTF-8 within every cap. From contract 1.3 the same exceptions allow $modules of up to 50 entries, 512 bytes each and 16 KiB in all, and $attachments of up to four entries and 1 KiB in all. | R14, R15, agreed |
| C-ERR-4 | MUST | Send at most five reports per sliding 60 seconds per type, message and top in-app frame, tracking up to 1,000 keys. Count suppressed repeats in $repeats on the next report. | agreed, observability §7 |
| C-ERR-5 | MUST | Record tracked events in the trail. Crumbs carry `t` (the time, integer Unix milliseconds), kind (event, screen, log, network or custom), message and small data. Exclude network bodies, headers and query strings. Keep console capture off by default. From contract 1.3 a screen crumb taken from a route carries the normalised name of C-PERF-5. From contract 1.3 a network crumb for a `file:` URL carries `/` followed by its last path segment (`file:///Users/x/app/data.json` → `/data.json`), and `/` when the URL ends in `/`, in place of the URL. | observability §7 |
| C-ERR-6 | MUST | With sync_storage persist captured errors before returning. Otherwise recover pending fatal reports on next launch where possible. A recovered report describes the run it came from. Any report sent on a later launch about an earlier run (a fatal error saved for the next launch, a native crash record, a saved hang, the system's exit or crash record) carries that run's $release, $app_version, $environment, $session_id and $screen_name and that run's breadcrumbs in $trail, never the new run's. A value the SDK did not save is left out, $environment included, and a trail it did not save is sent empty. Its `time` is when the crash, hang, error or exit happened in that run: a time the SDK saved with it, or the time the system's record gives (Android's exit records and tombstones give one). When there is neither, as for an out-of-memory kill the SDK deduced, `time` is the latest time the SDK saved while that run was alive (when it started, last went to the background or last wrote its state), and only when it saved none, the time the report is built. Its lifetime counts from that `time` (C-TTL-5). | R31, observability §7 |

## Groups

| ID | Level | Behaviour | Source |
|---|---|---|---|
| C-GRP-1 | MUST | From contract 1.3 `group(type, id, properties?)` makes `id` the current account of `type` and remembers it across launches, as the identity is saved (C-ID-1). Every event built under C-AUTO-3, `$error` included, then carries `$groups`, an object of each remembered type to its id; while none is remembered it carries no `$groups`. With properties the call also queues `$group_set` (C-GRP-2). `group(type, null)`, or the idiomatic absent id, forgets that type. Performance events, summary events and `$frustration` never carry `$groups`. | D1, contract 1.3 |
| C-GRP-2 | MUST | A type is 1 to 40 characters of `a`–`z`, `0`–`9` and `_`. An id is nonempty text of at most 255 Unicode characters. At most five types are remembered or sent on one event. `$group_set` carries `$group_type`, `$group_id` and `$set`, an object of the properties under C-WIRE-3's limits. A call with an invalid type, id or properties, or one that would add a sixth type, warns and changes and sends nothing. | D1, contract 1.3 |
| C-GRP-3 | MUST | reset forgets every account (C-ID-3). opt_out keeps them, and group while opted out is ignored (C-OPT-3). A report about an earlier run (C-ERR-6) carries the accounts saved with that run, and no `$groups` when none were saved. | D1, contract 1.3 |
| C-GRP-4 | MUST | Server. A server client remembers no account. track accepts `groups` in its options, an object of type to id checked as C-GRP-2, and sends it as `$groups`; an invalid `groups` option warns and the event is sent without it. `group(distinct_id, type, id, properties)` queues `$group_set` for that distinct_id (C-SRV-3); without properties it sends nothing. | D1, contract 1.3 |

## Custom timings

| ID | Level | Behaviour | Source |
|---|---|---|---|
| C-TIME-1 | MUST | time(name) starts a timer. timeEnd(name, props) stops it and sends `$timing` with `$name`, `$duration_ms` (the elapsed whole milliseconds) and the caller's properties. Names follow C-WIRE-3. | contract 1.3 |
| C-TIME-2 | MUST | timeEnd for a name that is not running warns and sends nothing. If props are supplied and are not an object, timeEnd drops the timing with a warning. That call SHOULD remove the timer. time for a running name restarts it with a warning. At most 100 timers run at once; time for another name warns and starts nothing. | contract 1.3 |
| C-TIME-3 | MUST | Measure on a monotonic clock that changes to the wall clock cannot move. Drop a timing over 86,400,000 ms (24 hours) with a warning. Where an engine gives scripts no monotonic clock, only a per-frame delta and a wall clock, the sum of the frame deltas is such a clock. On the first frame, or a frame whose delta is at or above the engine's cap, the SDK MAY add the wall-clock time since the previous frame (on the first frame, since the clock started) instead of the delta, but only when it is larger than the delta and at most 60,000 ms. Otherwise, also when the wall clock went back or jumped further, it adds the delta. Such a clock never goes back, a wall-clock change reaches it only within a frame that already stalled, and its resolution is one frame. See the note before the performance events table on the first frame after a return from the background. | contract 1.3 |

## Performance

Performance events are `$timing` and the six automatic events below. Summary events are `$frame_stats` and `$network_stats`. Durations are whole milliseconds, rounded to the nearest. A half rounds up, for every value this contract rounds. The summary window is 60,000 ms. It is a contract constant: changing it is a new contract version.

On return from the background, the SDK MAY omit the first frame from frame samples (`$frame_stats`) and hang detection (`$hang` and C-HANG-1) even if its delta advances the SDK's clock under C-TIME-3.

| Event | Capability | Sent | Fields | Limits |
|---|---|---|---|---|
| `$timing` | — | C-TIME-1, C-SRV-11 | `$name` text, `$duration_ms` integer | over 24 hours dropped |
| `$app_start` | `app_start` | once per launch when the first frame is drawn, and on each return from the background where applicable (see below) | `$duration_ms` integer, `$start_kind` `cold` (process started) or `warm` (resumed) | over 60,000 ms dropped |
| `$screen_load` | `screen_load` | when a screen draws its first frame after screen(name) | `$screen_name` text, `$duration_ms` integer | over 60,000 ms dropped; at most 60 in any 60,000 ms |
| `$web_vitals` | `web_vitals` | once per page load, when the page is hidden or left | `$page` text (C-PERF-5's route rule), `$lcp_ms`, `$inp_ms`, `$fcp_ms`, `$ttfb_ms` integers, `$cls_milli` integer (layout shift × 1,000, rounded); a value the browser did not give is omitted | one per page load |
| `$hang` | `hangs` | the main thread did not respond for at least `hang_threshold_ms` (default 500, clamped to at least 250 with a warning), sent when it recovers. See the note above this table on the first frame after a return from the background. | `$duration_ms` integer, `$screen_name` text when known | at most one in any 10,000 ms |
| `$frame_stats` | `frames` | C-PERF-3 | `$scene` text, `$buckets` (frame ladder) | 10 scenes per window |
| `$network_stats` | `network` | C-PERF-3 | `$endpoint` text, `$method` text, `$buckets` (call ladder), `$failed` integer | 50 endpoint and method pairs per window |

On phones, tablets, TVs, headsets and watches, the SDK sends a `warm` start on each return from the background. On desktop and in a browser, there is no background in this sense. The SDK may omit `warm` starts or send one for a resume it describes in its README, such as restoring a minimised window.

`$buckets` holds 16 nonnegative integers. Entry *i* counts values above bound *i*−1 and at most bound *i*. The last entry counts values above the fifteenth bound.

- Frame ladder (ms): 4, 8, 12, 17, 25, 33, 50, 75, 100, 150, 250, 400, 700, 1000, 2000.
- Call ladder (ms): 10, 25, 50, 100, 150, 250, 400, 600, 1000, 1500, 2500, 4000, 6000, 10000, 30000.

| ID | Level | Behaviour | Source |
|---|---|---|---|
| C-PERF-1 | MUST | Except where the table's notes make an event optional, send each event of the table whose capability is declared, with exactly its fields and types, within its limits. Before queueing, drop an invalid performance event or measurement with a warning and keep everything else. A value or event past the table's Limits column is dropped or folded as the column and C-PERF-3 say; a warning for it is optional. C-TIME-3's warning for a `$timing` over 24 hours stays. | contract 1.3 |
| C-PERF-2 | MUST | Performance events carry no super properties. Their only automatic properties are $platform, $os, $os_version, $app_version, $device_model and $session_id, each where available, and from contract 1.3 $release, $update_id, $environment (C-AUTO-4) and $session_start (C-ID-5). Summary events omit $session_id and $session_start. Only `$timing` carries caller properties. | contract 1.3 |
| C-PERF-3 | MUST | A summary window opens at the first value recorded while none is open. It ends 60,000 ms later on the SDK's monotonic clock, or earlier on background or close. At its end queue one `$frame_stats` per scene and one `$network_stats` per endpoint and method that recorded values. See the note before the performance events table on the first frame after a return from the background. Fold scenes after the first 10 into `other`, and pairs after the first 50 into endpoint `other` with method `OTHER`. Count every call in `$buckets` by its time to an answer or failure; `$failed` counts those with no answer or a 5xx status. | contract 1.3 |
| C-PERF-4 | MUST | `$endpoint` is the URL's lower-case host, its port unless it is the scheme's default, and its path with each id-like segment replaced by `*`. It has no scheme, user info, query or fragment, and an empty path is `/`. A segment is id-like when it matches `^\d+$`, `^[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}$`, `^(?=.*\d)[0-9A-Fa-f]{12,}$` or `^(?=.*\d)[A-Za-z0-9_-]{16,}$`. In these patterns `\d` means only the ASCII digits 0–9. `$method` is the upper-case HTTP method. Never count calls to the Duckpanel endpoint. An optional `network_name(url, method, name)` receives the default name and returns the name to use, or null to leave the call out. See the [naming cases](fixtures/naming-cases.json). | contract 1.3 |
| C-PERF-5 | MUST | screen(name) sets the current screen and adds a `screen` crumb. A name passed to screen is sent as given. A name the SDK takes from a route or path drops its query and fragment and replaces id-like segments as in C-PERF-4. From contract 1.3 a page, route or path the SDK takes from a `file:` URL is named `/` followed by its last path segment (`file:///Users/x/app/index.html` → `/index.html`) before any other normalisation. Cut a name over 200 Unicode characters to 200 with a warning. Ignore an empty name with a warning. Send the current screen as $screen_name on `$screen_load`, `$hang`, `$error` and, from contract 1.3, the events of C-PERF-7 and `$frustration`. It is also `$scene` for frames, or `unknown` while no screen is set. An SDK with no automatic route source makes its route-naming function public, so an app can name a path the same way. From contract 1.3 a route or path that is empty once its query and fragment are dropped is named `/`. | contract 1.3 |
| C-PERF-6 | MUST | Accept the init options `performance`, an object of the booleans app_start, screen_load, web_vitals, hangs, frames and network (each true unless set false), and `performance_sample_rate` from 0 to 1 (default 1). Replace a non-numeric rate with 1 and clamp an out-of-range one, each with a warning. A kind that is off is neither measured nor sent; `hangs: false` also stops hang errors. Draw the sample once per install and keep it. An install outside the rate measures and sends no `$screen_load`, `$frame_stats` or `$network_stats`. | contract 1.3 |
| C-PERF-7 | MUST | From contract 1.3 every event the SDK builds under C-AUTO-3 (tracked events, `$identify`, `$set`, `$set_once`, `$add` and `$group_set`) carries `$screen_name`, the current screen as C-PERF-5 names it, when one is known, and none while no screen has been set. It is the screen when the event is queued, not when it is sent. `$error` carries it under C-ERR-2; performance events follow C-PERF-2 and the table. | D3, contract 1.3 |

**Servers and performance events.** A 1.3 server drops a malformed performance event on its own and keeps the rest of its batch. Any other invalid event still refuses the batch, so C-RETRY-1 is unchanged and SDKs still validate before queueing. It checks every event with one of these seven names, also one that an app tracks through an SDK older than 1.3, which does not refuse them, so such an SDK needs no change. From contract 1.3 a server cuts a text field over its limit to that limit on a character boundary and keeps the event. The limits, in Unicode characters, are 255 for `$name`, 200 for `$screen_name`, `$page` and `$scene`, 1,000 for `$endpoint` and 16 for `$method`. An SDK SHOULD cut `$page` to 200 as it cuts a screen name. The server still drops the event alone when such a field is empty or not text, `$start_kind` is neither `cold` nor `warm`, a number has the wrong type or range, `$buckets` is malformed, `$failed` exceeds the calls counted in `$buckets`, or a required field is missing. It strips unexpected properties from the six automatic events and keeps the event. From contract 1.3 `$release`, `$update_id`, `$environment` and, except on summary events, `$session_start` are expected on all seven; `$timing` keeps the caller's properties, which still follow C-WIRE-3. From contract 1.3 a server checks `$frustration` as it checks performance events: a malformed one is dropped alone and the rest of the batch kept. A malformed `$groups` is removed from its event, and a malformed `$group_set` is dropped alone; neither refuses the batch. A `$groups` with a type beyond the project's limit keeps the event without that account.

Performance events begin with `$`, so C-TTL-6 applies: only an init lifetime reaches them. The hosted server also removes performance events after 30 days unless the project sets its own rule for the event name. That is server behaviour, not a contract rule, and an SDK does nothing for it. The 30 days and an init lifetime combine as the shorter.

## Native errors

| ID | Level | Behaviour | Source |
|---|---|---|---|
| C-NAT-1 | MUST | Each $frames entry has one of three kinds, named by `kind`. `text`, also when `kind` is absent, has function, file, line and column. `native` has `addr`, the instruction address as lower-case hex text with `0x`, and `module`, an index into $modules. The address is the instruction address itself: on arm64 with pointer authentication (arm64e on Apple platforms, and Android on hardware with PAC), remove the authentication bits from every address before sending it, including return addresses read from the stack. A signed address is a wrong address. Every frame after the first is a caller, and its `addr` is the return address the stack holds. A server looks a caller's line up at `addr` minus one, so an `addr` after the call instruction's first byte, up to the return address, resolves to the call's line, and the call's first byte or anything before it resolves to an earlier instruction. A caller's `addr` is therefore never the call's first byte or earlier: an SDK whose unwinder moved return addresses back that far (Android's tombstones do on arm64 and arm) moves them forward again before sending. An address moved back by less, still inside the call (a Dart stack trace prints the return address minus one), may be sent as it is. `dotnet` has `module`, `token`, the method's metadata token as an integer, and `il`, the IL offset as an integer. Every kind may carry function and in_app. A stack may mix kinds. Send only the crashing thread, or the main thread for a hang. Where the device can name a system function, send that name. See the [frame fixtures](fixtures/requests). | contract 1.3 |
| C-NAT-2 | MUST | $modules lists each module that a native or dotnet frame points into, and no other. Each entry has `name`, `base` (the load address, as in C-NAT-1) for a native module, and `debug_id` and `arch` where the platform records them. A Mach-O UUID and a PDB or portable PDB GUID are UUID text; a PDB age or portable PDB stamp follows after `-` in lower-case hex. A PDB age has no leading zeros (`1`, `a`, `1f`). Any module whose symbol file is Mach-O sends UUID text, also when the runtime prints the id as bare hex: on Apple platforms a Dart snapshot's build id is its symbol file's UUID, written with dashes. When looking up a symbol file, a server MUST treat a `debug_id` with a zero-padded PDB age as the same id as the unpadded form. An ELF build id is lower-case hex of all its bytes, whatever their number (an 8-byte id is 16 digits), never padded, cut or written as a UUID. An SDK never invents a `debug_id` or `arch` the platform did not record. A module without a `debug_id` can be grouped by module and offset but not symbolicated. | contract 1.3 |
| C-NAT-3 | MUST | Send $mechanism on every report: `exception` for a thrown or captured error, `signal` for a native crash, and `hang`, `anr`, `oom` or `exit` as C-HANG says. Add `$probable: true` to an `oom` that was deduced rather than recorded. | contract 1.3 |
| C-NAT-4 | MUST | `native_frames` catches native crashes. The handler does only what is safe during a crash: it writes to a file opened beforehand, allocates no memory and takes no locks. It then calls the previous handler, so the system's crash report and other tools still work. Send the report on the next launch with $handled false, $fatal true and $mechanism `signal`. Where the system keeps its own record of the same crash (same process, thread and signal) with a fuller stack, the SDK may take frames and $modules from it and keep its own record's other properties. | contract 1.3 |

## Hangs and exit records

| ID | Level | Behaviour | Source |
|---|---|---|---|
| C-HANG-1 | MUST | With `hang_errors`, also report a hang of at least `hang_error_ms` (default 2,000, never below `hang_threshold_ms`) as $error. It carries $error_type `Hang`, $mechanism `hang`, $handled false, $fatal false and the main thread's stack. That stack may hold native frames only (C-NAT-1, with $modules as C-NAT-2 says), for example while an engine's main loop runs native code. A hang that ends in a kill is reported on the next launch with $fatal true if its stack was saved. Hang errors follow C-ERR-1 to C-ERR-4. Of the performance options, only `performance.hangs: false` affects them. | contract 1.3 |
| C-HANG-2 | MUST | With `exit_reasons`, read the system's record of the previous exit at launch. Report an ANR, a recorded or deduced out-of-memory kill, or another abnormal exit once, as $error. It carries $handled false, $fatal true, $mechanism `anr`, `oom` or `exit`, and $error_type `ANR`, `OutOfMemory` or the reason the system gives. When a record exists, send it in place of a saved hang report from the same run. These reports follow C-ERR-1 to C-ERR-4 and ignore the performance options. With `capture_errors: false` (or its SDK spelling), do not read or send an exit record. From contract 1.3 one death gives one report: never send the system's exit record for a run whose own crash report the SDK already saved or sent, whether a native crash (C-NAT-4) or a fatal error saved for the next launch (C-ERR-6). The SDK knows this because it marks the run when it saves such a report. When the mark cannot be read, it sends the exit record. When the system's record of a native crash carries the crashing thread's stack (Android 12 and later keep one), the SDK may send that death as a native crash report instead: $mechanism `signal`, $handled false, $fatal true, with frames and $modules as C-NAT-1 and C-NAT-2 say. This form is preferred to an `exit` report without a stack. It is still the death's one report, and no exit report is sent for it. A saved hang report is not a crash report: the record still replaces it, as above. macOS, and desktop systems generally, give an app no record of its previous exit and nothing from which an out-of-memory kill can be deduced. On them an SDK reads nothing and sends no report under this rule, and an SDK that runs only on such systems does not declare `exit_reasons`. A platform never sends an `oom` report it can neither read from a record nor deduce. | contract 1.3 |

## Attachments

A screenshot or a device log can be attached to an error report. The device lists what it holds; the server's answer names what it wants; only those are uploaded. The server scrubs secrets from log attachments on upload, as it does for `$context`; an SDK does nothing beyond C-ATT-4.

| ID | Level | Behaviour | Source |
|---|---|---|---|
| C-ATT-1 | MUST | Take no screenshot or log unless init sets `attach_screenshot: true` or `attach_logs: true`. List what the device holds for a report as `$attachments: [{id, kind, bytes}]`, with a UUIDv4, `screenshot` or `log`, and the number of bytes to upload. | contract 1.3 |
| C-ATT-2 | MUST | Attach only to a report that passed before_send and C-ERR-4, has $mechanism `exception`, and is unhandled or fatal. `attach_on: "all"` also admits handled reports. Take at most one screenshot in any 2,000 ms of the SDK's monotonic clock. | contract 1.3 |
| C-ATT-3 | MUST | Take no screenshot when the current screen matches an entry of `no_screenshot_on`, where `*` matches any run of characters and the match is case-sensitive over the whole name. Take none when that list is not empty and no screen is known, or while a view marked no-capture is shown. These rules do not apply to logs. See the [cases](fixtures/no-screenshot-cases.json). | contract 1.3 |
| C-ATT-4 | MUST | Before capturing, call `before_attachment(info)` in the idiomatic spelling. `info` has kind and the report's screen_name, error_type, handled and fatal and, for a log, its lines, which the callback may edit. The callback returns keep or drop. A drop, or a callback that throws, captures nothing. | contract 1.3 |
| C-ATT-5 | MUST | With `mask` (default true), cover every text, text field, image and web view with a solid block before encoding, where the UI toolkit reports them. On game engines black out the regions the developer marked. When masking is on and cannot be done, take no screenshot. An SDK with `masking` keeps a native test that draws a text, a text field, an image and one view marked safe, captures them, and checks that each hidden rectangle is one colour and the safe one is not. | contract 1.3 |
| C-ATT-6 | MUST | A screenshot is JPEG, PNG or WebP, at most 1,280 pixels on its longest side and 300 KiB. Above that, re-encode it once at lower quality, then drop it. A log is the app's own most recent output: the last 500 lines, each cut to 2 KiB as valid UTF-8, joined by newlines, 256 KiB in all, sent gzip-compressed. | contract 1.3 |
| C-ATT-7 | MUST | Hold attachments until the answer to the batch carrying their report. For each `{id, token}` in that answer's `attachments`, send `PUT <endpoint>/v1/attachments/<id>?key=…` with `Authorization: Bearer <token>`. The token is opaque ASCII text, valid for at least 24 hours after the answer and for that id only. A retried batch may be answered with a new token for the same id; the new one replaces the old. The Content-Type is `image/jpeg`, `image/png` or `image/webp` for a screenshot and `text/plain` for a log. A log's body is its gzip bytes; `Content-Encoding` is absent or `gzip`. Delete every attachment the answer does not name, and all of a batch's attachments when the answer lacks the field or the batch is dropped. Send uploads one at a time. Complete on 2xx or 409. A 2xx answer is final and tells the SDK nothing about whether the attachment was stored. Retry 429, 5xx and network failures with C-RETRY-1's delays, for at most five attempts and 24 hours after capture, then delete. Delete the attachment on any other status: it is final. Hold at most ten attachments and 5 MiB, and capture nothing beyond that. Held attachments need not survive a restart. opt_out and reset delete them. | contract 1.3 |

**Servers and attachments.** A server answers `PUT /v1/attachments/<id>` with 201 and `{"ok":true}` when the upload is done, whether stored or deliberately not kept; 409 when it is already stored; 400 when the body's length is not the listed `bytes`; 401 when the token is missing, wrong or expired or the id was never named, with one answer for all of these; 403 when the project or the kind is switched off or the project is closed; 413 over a size cap; 415 when the type or encoding is not accepted, including a Content-Type that does not match the kind and any `Content-Encoding` other than `gzip`; 422 when the content is outside C-ATT-6's caps (dimensions, lines, UTF-8); 503 when storage is unavailable. Every 4xx other than 409 and 429 is final. The server decides a picture's type from its bytes. A malformed `$attachments` (not an array, more than four entries, over 1 KiB, a missing field or an unknown `kind`) refuses the report and so the batch, as C-ERR-3 does; an entry whose `id` is not a UUID or whose `bytes` is 0 or over the kind's cap is simply not named. Ids are echoed exactly as sent. The hosted server's tokens are valid for 48 hours; that is server behaviour, not a contract rule.

## Frustration signals

`$frustration` is sent by the SDK itself, like the performance events. Its automatic properties are those of C-PERF-2 with $session_id; it carries no super, caller or `$groups` properties.

| Field | Type | Notes |
|---|---|---|
| `$kind` | `rage_click` or `dead_click` | a tap on a touch screen is a click |
| `$target` | text, 1 to 120 characters | structure only (C-FRU-2) |
| `$x`, `$y` | integers 0 to 1,000 | the position in thousandths of the viewport's width and height, rounded |
| `$count` | integer 3 to 50 | `rage_click` only: clicks in the burst, 50 for a longer one |
| `$screen_name` | text | the current screen (C-PERF-5), left out when none |

| ID | Level | Behaviour | Source |
|---|---|---|---|
| C-FRU-1 | MUST | With `rage_click`, three or more clicks or taps, each within 1,000 ms of the one before on the SDK's monotonic clock and all within 30 px of the first (CSS pixels, dp, points or logical pixels), send one `$frustration` with `$kind` `rage_click` once 1,000 ms pass without another. With `dead_click` (browser pages and Electron renderers), one click on something that looks clickable (a `button`, `role=button` or `role=link`, a click handler attribute, or a computed `pointer` cursor) after which nothing happens for 1,000 ms (no change to the page's structure or attributes, no navigation or history change, no request started, no focus, scroll or selection change) sends `$kind` `dead_click`. Links with an `href`, form controls and labels, cross-origin frames, canvases and clicks with a modifier key are never dead clicks. The clicks of a rage click send no dead click. Nothing is sent for multi-touch gestures, clicks on an editable field or inside selected text, or anything under an element marked no-frustration (`data-dp-no-frustration` on the web, the platform's equivalent elsewhere). | D6, contract 1.3 |
| C-FRU-2 | MUST | `$target` describes structure only. Web: the tag, `role`, `id` and the nearest `data-dp-name` or `data-testid`, with id-like parts replaced as in C-PERF-4 (`button#pay[data-testid=checkout-pay]`). Android: the view's class name and resource entry name. Apple platforms: the view's class name and `accessibilityIdentifier`. Flutter: the widget's runtime type and its `Key` when it is a `ValueKey<String>`. Never text content, labels, titles, values, addresses or class lists. Cut it to 120 characters. | D6, contract 1.3 |
| C-FRU-3 | MUST | The init option `frustration` (default true) set to false sends none. Send at most 10 `$frustration` events per session and at most one per `$target` in any 5,000 ms of the monotonic clock; drop the rest on the device. `performance` and `performance_sample_rate` do not apply. Opt-out stops them (C-OPT-3). | D6, contract 1.3 |

## Server clients

| ID | Level | Behaviour | Source |
|---|---|---|---|
| C-SRV-1 | MUST | Provide a server client as a separate type beside any device client, never as an init option. Its adapter declares capability `server`. Ship it in the same package as the device client where the family has one. | contract 1.1 |
| C-SRV-2 | MUST | Provide init(project_key, options), track(distinct_id, event, props, options), set_user_properties, set_once and increment (each taking distinct_id first), capture_error(error, options with optional distinct_id and context), flush, shutdown and from contract 1.3 time (C-SRV-11) and group (C-GRP-4). Use idiomatic names. Do not provide identify, reset, register, opt_out or opt_in. | contract 1.1, contract 1.3 |
| C-SRV-3 | MUST | Require distinct_id on every call. Warn and drop a call whose distinct_id is missing, empty or not a string. Never throw. Never generate, store or reuse an ID between calls. | contract 1.1 |
| C-SRV-4 | MUST | Keep all state in memory. Never write events, IDs or settings to disk, except the per-request spool in C-SRV-8. At max_queued_events evict the oldest work and count it as C-BATCH-3 and C-BATCH-4 describe. | contract 1.1 |
| C-SRV-5 | MUST | Set $platform to `server`, $runtime to the lower-case runtime name and $runtime_version where available. Never send $session_id, $session_start, $screen_name, $os, $locale, $screen or device metadata. Merge init `default_props`, then automatic properties, then context properties, then caller properties. Later values win. | contract 1.1 |
| C-SRV-6 | MAY | `context` binds a distinct_id and properties to a scoped handle for one request. Events from the handle use its ID unless the call supplies one. Concurrent handles never share IDs or properties. From contract 1.3 a context created without a valid distinct_id keeps its properties; each call through it supplies its own distinct_id (C-SRV-3). | contract 1.1 |
| C-SRV-7 | MUST | shutdown flushes all pending work, stops timers and waits up to shutdown_timeout_ms (default 5 s, 0–60 s, clamped with a warning) for delivery. It then warns with the number of undelivered events. Ignore calls after shutdown with a warning. With `signals`, also flush on the runtime's termination signals and normal exit, then keep the process's default exit behaviour. | contract 1.1 |
| C-SRV-8 | MUST | With `per_request`, send pending work at the end of each request without delaying the response: on Workers via `ctx.waitUntil`, in PHP after the response has been sent. Work still unsent stays queued, in memory or in a locked spool file where memory does not outlive the request, and is sent at a later request's end once its retry delay has passed. | contract 1.1 |
| C-SRV-9 | MUST | Apply C-ERR-1 to C-ERR-4 to captured errors. Send $trail as an empty array. Default environment to production unless set. Keep automatic error hooks off unless `capture_errors` is true. When on, chain existing handlers and keep the runtime's crash behaviour. From contract 1.3 the hooks leave interrupts and requested exits alone, as C-PLAT-11 says. Where the runtime has no global hook (Go), `capture_errors` is served by C-PLAT-11's catch-all, but its $fatal follows this rule, not C-PLAT-11's device value. From contract 1.3 an automatic report on a server has $fatal true only when the runtime ends the process because of the error, and false when the process lives on. Where the SDK cannot know which, it sends false: Go's catch-all, because the panic may still be recovered further up, as net/http does for a handler's panic; a Rust panic hook, unless the build aborts on panic; and a Deno `error` or `unhandledrejection` listener, which another listener may cancel. Server SDKs keep a frame's full file path. | contract 1.1 |
| C-SRV-10 | MAY | track accepts an explicit time in Unix milliseconds in its options for imports. Without it use the server clock. | contract 1.1 |
| C-SRV-11 | MUST | time(name, distinct_id) returns a timer handle, and the handle's end(props) sends `$timing` for that distinct_id, with `$name`, `$duration_ms` (the elapsed whole milliseconds) and the caller's properties. C-SRV-3 applies to the distinct_id and C-TIME-3 to the clock. The event carries the automatic properties of C-SRV-5 but no default_props or context properties. Ending a handle a second time warns and sends nothing. The argument order is idiomatic to the language. | contract 1.3 |

**Shared rules a server client must also meet, unchanged:** C-API-2, C-API-3, C-API-4,
C-API-5; all C-WIRE; C-END-1 to C-END-3; C-BATCH-1, C-BATCH-2, C-BATCH-4 and C-BATCH-3 for the in-memory
queue; C-RETRY-1, C-RETRY-2, C-RETRY-3; C-ID-2 (with the call's distinct_id); C-AUTO-4; C-GRP-2;
C-TTL-1 to C-TTL-6; C-ERR-1 to C-ERR-4; C-PLAT-2, C-PLAT-3, C-PLAT-4, C-PLAT-10, C-PLAT-14; C-TIME-3; C-NAT-1, C-NAT-2, C-NAT-3.

**Not applicable to server clients:** C-API-1 (replaced by C-SRV-2), C-AUTO-1 and
C-AUTO-2 (replaced by C-SRV-5), C-AUTO-3 (replaced by C-SRV-5's merge order), C-ID-1,
C-ID-3, C-ID-4, C-ID-5, all C-OPT, C-RETRY-4, C-TTL-7, C-ERR-5, C-ERR-6, C-PLAT-1, C-PLAT-5 to
C-PLAT-9, C-PLAT-11 to C-PLAT-13, C-PLAT-15, C-TIME-1, C-TIME-2, all C-PERF, C-NAT-4, all C-HANG, all C-ATT,
C-GRP-1, C-GRP-3, all C-FRU.

## Build steps

A build step is a tool that runs when an app is built or deployed: a bundler plugin, an upload
command, a Gradle plugin, an Xcode script, an engine's build or export hook, or the command line.
It may register the build's release with the server and, where the SDK cannot know the release at
run time, stamp it into the build. These rules are not tested through an adapter. Each tool's own
tests use the [release cases](fixtures/release-cases.json).

| ID | Level | Behaviour | Source |
|---|---|---|---|
| C-BUILD-1 | MUST | Register a release with `PUT <address>/v1/releases/<name>`. In the path, the name is UTF-8 with every byte other than `A–Z a–z 0–9 - . _ ~` percent-encoded in upper-case hex. Send `Authorization: Bearer <upload token>` and `Content-Type: application/json`. The body is one JSON object holding only `commit`, `repository`, `branch` and `update_id`, each a nonempty string of at most 500 characters. Leave out a value that is unknown, empty or longer, never send it empty, and send `{}` when none is known. Send no other field. Send `update_id` only when the caller gives one. Any 2xx answer means registered. Never follow a redirect. | C5 |
| C-BUILD-2 | MUST | The registered name is exactly the `$release` the build's SDK will send (C-AUTO-4). In order: a release given to the tool as an option or argument; else a nonempty `DUCKPANEL_RELEASE` from the environment; else `<app version> (<build>)` where the SDK defaults to that; else the release the tool stamps (C-BUILD-3); else the app version, where the SDK sends `$app_version` and no `$release`. With none of these, register nothing. A name of more than 200 characters is neither registered nor stamped, with one warning. The override does not change what an SDK sends: a build that sets it passes the same release to init, unless the tool stamps it. | C5 |
| C-BUILD-3 | MUST | A browser, React Native or bundled server build, or the bundle of an Electron main process, is stamped by setting the global `__DUCKPANEL_RELEASE__` to the name, as nonempty text, before the SDK initialises. An Electron SDK reads the global in the main process only. An Electron packaging step stamps nothing and registers the name C-BUILD-2 gives; when the main-process bundle is stamped, the project gives the packaging step the same release. A release given to the tool or by `DUCKPANEL_RELEASE` is always stamped. Without one, the tool works a name out and stamps it only when an upload token is present: `<package version>+<first 7 characters of the commit>` when the package has a nonempty version, else the first 12 characters of the commit. With no commit it stamps and registers nothing and says so in one line. A development server or debug build is never stamped, even when a release is given. Where an engine's SDK cannot read the build number at run time, its build step writes `<app version> (<build>)` into the build for that SDK to read, on targets that have a build number, with or without a token. | C5 |
| C-BUILD-4 | MUST | Take the commit, branch and repository each from the tool's own option or argument first, then from `git` in the project folder, then from the environment, and leave out what none of them gives. Use what `git` reports only when the project folder is tracked in that repository at `HEAD`, which is when `git rev-parse HEAD:./` succeeds there: a subfolder of a larger repository is used, and a project that sits untracked inside another repository takes nothing from `git` and still reads the environment. Commit: `git rev-parse HEAD`, else the first nonempty of `GITHUB_SHA`, `CI_COMMIT_SHA`, `VERCEL_GIT_COMMIT_SHA`, `CF_PAGES_COMMIT_SHA`, `BITBUCKET_COMMIT`, `CIRCLE_SHA1`, `BUILDKITE_COMMIT`, `BITRISE_GIT_COMMIT`, `EAS_BUILD_GIT_COMMIT_HASH`; a value from `git` or the environment counts only when it is 40 or 64 hexadecimal characters, and is sent in lower case. Branch: `git branch --show-current`, else the first nonempty of `GITHUB_HEAD_REF`, `CI_MERGE_REQUEST_SOURCE_BRANCH_NAME`, `CI_COMMIT_BRANCH`, `VERCEL_GIT_COMMIT_REF`, `CF_PAGES_BRANCH`, `BITBUCKET_BRANCH`, `CIRCLE_BRANCH`, `BITRISE_GIT_BRANCH`. Repository: the `origin` remote's URL, else `<GITHUB_SERVER_URL>/<GITHUB_REPOSITORY>` when both are set, else `CI_PROJECT_URL`. Send the repository as an address a browser opens: `user@host:path`, `ssh://` and `git://` remotes become `https://host/path` without a port; an `http` or `https` remote keeps its scheme, host and port; user names, passwords and tokens, a query, a fragment, trailing slashes and one trailing `.git` are removed. Leave out a remote that is a local path or any other form. | C5 |
| C-BUILD-5 | MUST | The upload token comes from `DUCKPANEL_UPLOAD_TOKEN`. Without one, send nothing, print one line and succeed. The address is the one the tool's other uploads use: its own option, else `DUCKPANEL_URL`, else `https://ingest.duckpanel.io`, with trailing slashes removed and any path kept. An address that is not an absolute `http` or `https` URL, or that has a query or a fragment, is one warning and nothing is sent. A build step may read `DUCKPANEL_URL` from the environment: C-END-1 binds SDKs, not build steps. Register only a build meant to ship, never a debug build or a development server, and also when there is nothing else to upload. `DUCKPANEL_UPLOAD_SYMBOLS=false` does not stop registration. Make one attempt of at most 10 seconds and never retry. A failed registration is one warning line naming the status, and the build or upload it is part of ends as it would have without it; a command whose only job is to register exits nonzero. Never print the token: remove it from any text the tool echoes. | C5 |

## Capabilities

The capability column lists the names used in adapter hello. PLATFORM differences are limited to the reasons below. Native tests cover shell notifications, automatic error hooks and device storage when a headless runner lacks those facilities.

| ID | Level | Capability and behaviour | Source |
|---|---|---|---|
| C-PLAT-1 | MAY | `device_info` supplies optional properties according to exposed APIs. Fixed names are $app_version, $browser, $screen (width x height without spaces), $device_model, $release, $update_id and $debug_id. Browser and phone metadata differ. | R11 |
| C-PLAT-2 | MAY | `await_flush` allows waiting for the send attempt on async clients. A single-request engine can return immediately. | R22 |
| C-PLAT-3 | MAY | `instances` allows separate clients in runtimes with independent client objects. Godot uses one autoload. | R23 |
| C-PLAT-4 | MAY | `exceptions` accepts thrown values and optional context. GDScript lacks exception objects and accepts a message and context with type Error. | R24 |
| C-PLAT-5 | SHOULD | `app_version` reads the project or package version when available and no explicit app version was supplied. A browser page lacks package metadata. | R26 |
| C-PLAT-6 | MUST | `storage` persists state using the platform stores below. Blocked browser storage permits memory fallback for that page load. | R29 |
| C-PLAT-7 | MUST | `storage` preserves queued work through normal close and background. Hard kills may lose at most the stated save window. | R30 |
| C-PLAT-8 | MUST | `lifecycle` flushes and saves on close and background notifications as listed below. Shell callbacks need native tests. | R32 |
| C-PLAT-9 | MUST | `beacon` on web targets sends on visibilitychange to hidden and on pagehide. Skip bodies above 60 KiB. Native apps have no page lifecycle. | R18 |
| C-PLAT-10 | MUST | `gzip` compresses regular requests where supported. Use plain JSON without a compressor and for browser beacons, which lack custom encoding headers. | R34 |
| C-PLAT-11 | MUST | `auto_errors` captures available uncaught errors when enabled. Use the platform sources below. Runtime hooks vary by engine version. From contract 1.3 a hook never reports an interrupt or a requested exit: Ctrl-C or SIGINT, a normal or requested process exit, or a cancellation the runtime raises as an exception (Python's KeyboardInterrupt, SystemExit, GeneratorExit and asyncio.CancelledError, Ruby's Interrupt and SystemExit, Kotlin coroutines' CancellationException, Swift's CancellationError, .NET's OperationCanceledException). It passes them to the previous handler and sends nothing. Where the runtime has no global hook for uncaught errors (Go), provide its idiomatic catch-all instead: a deferred recover helper that reports the panic with $handled false and $fatal true, then panics again. | R35 |
| C-PLAT-12 | MAY | `console` enables explicit opt-in capture of console warnings and errors where a console hook exists. | R25, R35 |
| C-PLAT-13 | MUST | `dev_environment` defaults to development on local browser pages or in the engine editor. Production builds outside development default to production. Detection depends on runtime signals. | R36 |
| C-PLAT-14 | MUST | Declare each skip by rule ID and reason. Skip only for a documented platform limitation below or a missing applicable capability above, including sync_storage for C-ERR-6 when synchronous writes are unavailable. From contract 1.3 a rule of C-PERF, C-HANG, C-ATT, C-FRU or C-GRP, or C-NAT-2, C-NAT-4, C-ID-5, C-AUTO-4 or C-PLAT-15, may also be skipped for a missing capability or a cell that the health telemetry table marks n/a or cannot, and C-HANG-1 where its hang cell says number. | SDK design §3 |
| C-PLAT-15 | MUST | `web_source`: from contract 1.3 a browser client adds to the event that carries `$session_start` (C-ID-5) `$referrer_host`, the lower-case host name of `document.referrer` when there is one and its host name differs from the page's, and each of `$utm_source`, `$utm_medium`, `$utm_campaign`, `$utm_term` and `$utm_content` that the page address's query carries with a nonempty value, cut to 100 Unicode characters. No other event carries them. The full referrer, its path and query, and any other part of the address are never sent. | D5, contract 1.3 |

Native-only tests cover C-PLAT-11. The adapter can request manual capture only.

Declare a 1.3 capability, or send a frame kind, only once the SDK's own tests show it produces it.

| Capability | Meaning |
|---|---|
| `server` | The adapter drives a server client. The suite runs the server scenarios and omits the not-applicable rules from the report. |
| `per_request` | The runtime may freeze or end work after a response (Workers, PHP). C-SRV-8 applies. |
| `signals` | A long-lived process with termination signals (Node, Deno, Bun, Python, Go, Ruby, Elixir, Rust). C-SRV-7's signal clause applies. |
| `context` | C-SRV-6 is implemented. |
| `app_start` | `$app_start` is measured. |
| `screen_load` | `$screen_load` is measured. |
| `web_vitals` | `$web_vitals` is measured (browsers and web views). |
| `hangs` | `$hang` is measured. |
| `hang_errors` | A main-thread watchdog that saves the main thread's stack: C-HANG-1. Declared with `hangs`. |
| `frames` | `$frame_stats` is measured. |
| `network` | `$network_stats` is measured. |
| `native_frames` | Native crashes are caught (C-NAT-4); `$modules` is sent (C-NAT-2). |
| `exit_reasons` | The system's record of the previous exit is read (C-HANG-2). |
| `session_start` | The first event queued in each session is marked (C-ID-5), and C-WIRE-4's reserved properties are dropped. |
| `release_on_events` | `$release`, `$update_id` and a non-production `$environment` go on every event (C-AUTO-4). Server clients too. |
| `groups` | `group()` and `$groups` (C-GRP). Device clients remember accounts; server clients take them per call. |
| `web_source` | Referrer host and campaign tags on a session's first event (C-PLAT-15). Browser clients only. |
| `rage_click` | Rage clicks are sent (C-FRU). |
| `dead_click` | Dead clicks are sent (C-FRU); browser pages and Electron renderers. |
| `screen_on_events` | Ordinary events carry the current screen (C-PERF-7). |
| `previous_run` | Reports about an earlier run carry that run's values and `time` (C-ERR-6). Declared once every next-launch path the SDK has does so. |
| `screenshot` | Screenshots can be attached (C-ATT-2, -3, -5, -6). |
| `masking` | The UI toolkit lets the SDK mask automatically, and C-ATT-5's pixel test applies. |
| `logs` | Device logs can be attached. |

## Per-platform behaviour

| Target | Background and storage | Capture and skip reasons |
|---|---|---|
| Browser | Hidden tab and page hide. IndexedDB or localStorage, saved per event with no batching window. Blocked storage loses persistence including consent on reload. Already open tabs can retain their choice until reload. | Errors, unhandled rejections, route changes and failed fetches (method, query-free URL and status). Compression needs CompressionStream. Asynchronous stores may lack sync_storage. |
| Godot desktop and mobile | Window close, pause and focus loss. Files under `user://duckpanel`, up to 1 s loss on hard kill. Legacy opted_out true means out, false means never chosen without an explicit choice. | Scene changes and script errors via Logger on 4.5+. On 4.3–4.4 warn once and support manual capture only. No browser, console or network hooks. Release backtraces depend on export settings. |
| Godot web export | Godot notifications plus both browser beacon triggers. Browser-backed `user://`, same 1 s window when available. | Same engine limits. Browser storage restrictions also apply. |
| React Native | App background and close where signalled. Device SQLite storage. | Chain the global JS handler and capture unhandled rejections. No page lifecycle. Device tests exercise fatal persistence. |
| Native mobile and Unity cores | App background, pause and close where signalled. Persistent app storage. | Headless cores lack activity, app or player-loop callbacks. Native tests cover C-PLAT-8 and platform capture hooks. |
| Node, Bun | Flush on `beforeExit`, SIGTERM and SIGINT. A SIGTERM or SIGINT listener exits afterwards with the default signal status if it was the only listener. Memory only. | `capture_errors` chains `uncaughtException` and `unhandledRejection` and keeps the default crash. |
| Deno | Flush on `unload` and SIGTERM/SIGINT via `Deno.addSignalListener` where permitted. Memory only. | As Node, via `error` and `unhandledrejection` events. |
| Cloudflare Workers | No process exit. Flush at request end via `waitUntil`. The isolate's memory carries unsent work between requests until evicted. | No global hooks. Manual capture only. |
| PHP | Send in a shutdown function after `fastcgi_finish_request` or the SAPI equivalent. Spool unsent work to one locked file in the system temp directory, keyed by project. | `capture_errors` chains `set_exception_handler` and fatal errors in the shutdown function. |
| Python, Go, Ruby, Elixir, Rust | Flush on normal exit (`atexit`, `at_exit`, application stop, `Drop` or an explicit shutdown) and SIGTERM where the runtime allows a handler without replacing the application's. Memory only. | Opt-in hooks per runtime, installed by `capture_errors: true` on the server and the device client alike. Go has no global hook: an app opts in by deferring C-PLAT-11's catch-all, and needs no `capture_errors` option. |

INTERNAL choices include extension points (R27), integer versus floating representation of one (R28) and timer implementation (R33).

## Health telemetry by SDK

**What "ships on every platform" means here:** every feature, on every SDK **that exists today**, where the thing it measures exists and the platform lets an app
measure it. A cell is one of:

- **yes** — owed by that SDK in this release;
- **n/a** — the thing does not exist there (a server draws no frames);
- **cannot** — the thing exists but the platform gives an app no way to do it;
- **number** — `$hang` is measured, but the platform gives no main-thread stack, so there is no hang error: declare `hangs` without `hang_errors`.

`T` custom timings · `AS` app start · `SL` screen load · `WV` web vitals · `HG` hang · `FR` frame
stats · `NW` network stats · `NC` native crash caught · `SY` symbol kind · `ANR` · `OOM` · `SH`
screenshot (M = automatic masking, R = marked regions) · `LG` device log

| SDK | T | AS | SL | WV | HG | FR | NW | NC | SY | ANR | OOM | SH | LG |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| JS web (+ react, vue, angular, svelte, script tag) | yes | n/a ¹ | yes | yes | number ² | cannot ³ | yes | n/a | source map | n/a | cannot | cannot ⁴ | console |
| JS React Native (+ Expo) | yes | yes | yes | n/a | yes | yes | yes | yes ⁵ | source map, dSYM, R8, ELF | yes | yes | yes M | yes |
| JS Electron | yes | yes | yes | yes | yes | cannot ³ | yes | cannot ⁶ | source map | n/a | yes | yes M ⁷ | yes |
| JS server, node (Workers, Deno, Bun) | yes | n/a | n/a | n/a | n/a | n/a | n/a ⁸ | n/a | source map | n/a | cannot | n/a | n/a |
| Kotlin Android | yes | yes | yes | n/a | yes | yes | yes | yes | R8, ELF | yes | yes ⁹ | yes M | yes |
| Kotlin core (plain JVM) | yes | n/a | n/a | n/a | n/a | n/a | n/a ⁸ | n/a | R8 if obfuscated | n/a | cannot | n/a | n/a |
| Swift iOS, macOS, tvOS, visionOS | yes | yes | yes | n/a | yes | yes | yes | yes | dSYM | n/a | probable ¹⁸ | yes M | yes |
| Swift watchOS | yes | yes | yes | n/a | number ¹⁰ | cannot ¹⁰ | yes | cannot ¹⁰ | dSYM | n/a | cannot | cannot ¹⁰ | yes |
| .NET core | yes | n/a | n/a | n/a | n/a | n/a | n/a ⁸ | n/a | portable PDB | n/a | cannot | n/a | n/a |
| Unity | yes | yes | yes (scene) | n/a | yes | yes | yes | yes ⁵ | IL2CPP, ELF, dSYM, PDB | yes | yes ⁵ | yes R | yes |
| Dart core | yes | n/a | n/a | n/a | n/a | n/a | n/a ⁸ | n/a | Dart map | n/a | cannot | n/a | n/a |
| Flutter | yes | yes | yes | n/a | yes | yes | yes | yes ⁵ | Dart symbols and map, dSYM, R8, ELF | yes | yes | yes M | yes |
| Rust core | yes | n/a | n/a | n/a | n/a | n/a | n/a ⁸ | n/a | ELF, PDB, dSYM | n/a | cannot | n/a | n/a |
| Rust Bevy | yes | yes | yes (state) | n/a | yes | yes | yes ¹² | yes | ELF, PDB, dSYM | n/a | cannot | yes R | yes |
| Rust Tauri | yes | yes | yes | yes ¹³ | yes | cannot ³ | yes | yes (Rust side) | ELF, PDB, dSYM, source map | n/a | cannot | cannot ¹⁴ | yes |
| Python, Go, Ruby, Elixir (server and device clients), PHP (server) | yes | n/a | n/a | n/a | n/a | n/a | n/a ⁸ | n/a | n/a ¹⁵ | n/a | cannot | n/a | n/a |
| Godot GDScript | yes | yes | yes (scene) | n/a | number | yes | yes ¹² | cannot ¹¹ | n/a ¹¹ | cannot ¹¹ | cannot | yes R | yes |
| Lua: Defold (and plain Lua: custom timings only) | yes | yes | yes | n/a | number | yes | yes ¹² | yes ¹⁶ | none ¹⁶ | cannot | cannot | cannot ¹⁷ | yes |

1. A page's start is what `$web_vitals` measures (TTFB, FCP, LCP).
2. Long tasks, in Chromium browsers only; Safari and Firefox give a page no such report.
3. Browsers and web views give a page no frame timings that work across engines. INP in
   `$web_vitals` is the web's measure of the same thing.
4. A page cannot photograph itself without asking the user for screen-sharing permission.
5. Through the platform's own native SDK pieces (the Swift and Kotlin crash and exit code),
   packaged inside this SDK.
6. Electron's own native crashes are written as minidumps, a non-goal. The SDK reports "the
   renderer or a child process is gone" with the reason Electron gives, and no stack.
7. Attempted by element rectangles; shipped only if the masking pixel test passes, otherwise cannot.
8. Server clients and headless cores have custom timings only; requests and outgoing calls are not timed automatically.
9. Android 11 and later; before that the system keeps no record.
10. watchOS gives an app no crash hook, no frame timings and no way to capture its screen. Its main
    thread can be watched for `$hang`, but no main-thread stack has been shown to be readable, so
    there is no hang error. Unconfirmed on watch hardware.
11. The add-on is script only, with no native layer, so it cannot catch the engine itself dying,
    nor read Android's exit record. Script errors already arrive with file and line. Symbols can be
    uploaded for engine builds made with them; Godot's stock export templates have none.
12. No HTTP hook exists in the engine; the SDK ships a one-line wrapper for the engine's HTTP call.
13. In the web view, by the web SDK.
14. Tauri has no cross-platform way to capture its web view. Unconfirmed.
15. Stacks are readable as they are; Go programs carry their own symbols.
16. Defold keeps a record of the last crash with addresses and modules; the SDK reads it on the next
    launch. Reports are grouped by module and offset, not symbolicated: the engine's crash record
    carries no debug id.
17. Defold has no built-in screen capture without a native extension.
18. On iOS, tvOS and visionOS. macOS keeps no exit record and gives nothing to deduce an out-of-memory kill from, so no `oom` report is sent there.

## Contract 1.3 event additions by SDK

Same cell meanings, plus `later`: not owed in this release. Columns: SS `session_start` · RL `release_on_events` · SC `screen_on_events` ·
GR `groups` · WS `web_source` · RC `rage_click` · DC `dead_click`.

| SDK | SS | RL | SC | GR | WS | RC | DC |
|---|---|---|---|---|---|---|---|
| JS web (+ frameworks, script tag) | yes | yes | yes | yes | yes | yes | yes |
| JS React Native (+ Expo) | yes | yes | yes | yes | n/a | yes | cannot ¹ |
| JS Electron | yes | yes | yes | yes | n/a | yes | yes |
| JS server, node (Workers, Deno, Bun) | n/a | yes | n/a | yes | n/a | n/a | n/a |
| Kotlin Android | yes | yes | yes | yes | n/a | yes | cannot ¹ |
| Kotlin core (plain JVM) | yes | yes | yes | yes | n/a | n/a | n/a |
| Swift iOS | yes | yes | yes | yes | n/a | yes | cannot ¹ |
| Swift macOS, tvOS, watchOS, visionOS | yes | yes | yes | yes | n/a | later ² | later ² |
| .NET core | yes | yes | yes | yes | n/a | n/a | n/a |
| Unity | yes | yes | yes | yes | n/a | n/a ³ | n/a ³ |
| Dart core | yes | yes | yes | yes | n/a | n/a | n/a |
| Flutter | yes | yes | yes | yes | n/a | yes | cannot ¹ |
| Rust core | yes | yes | yes | yes | n/a | n/a | n/a |
| Rust Bevy | yes | yes | yes | yes | n/a | n/a ³ | n/a ³ |
| Rust Tauri | yes | yes | yes | yes | n/a | later | later |
| Python, Go, Ruby, Elixir device clients | yes | yes | yes | yes | n/a | n/a | n/a |
| Python, Go, Ruby, Elixir, PHP server clients | n/a | yes | n/a | yes | n/a | n/a | n/a |
| Godot GDScript | yes | yes | yes | yes | n/a | n/a ³ | n/a ³ |
| Lua: Defold and plain Lua | yes | yes | yes | yes | n/a | n/a ³ | n/a ³ |

1. No mobile toolkit gives an honest "nothing happened" signal after a tap.
2. Pointer and remote input differ.
3. Fast repeated input is ordinary play in a game; a rule that fires on it would be noise.
