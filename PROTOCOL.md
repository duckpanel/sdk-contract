# Adapter protocol (binding; every adapter and the runner use exactly this)

The suite spawns the adapter command with these environment variables:
- `DUCKPANEL_CONFORMANCE_STATE_DIR`: an empty directory per scenario, where the SDK's storage must live;
- `DUCKPANEL_CONFORMANCE_ENDPOINT`: the fake server's base URL.

**Startup.** The adapter's first stdout line is
`{"hello":{"sdk":"<name>","version":"<x.y.z>","contract":"<1.0|1.1|1.2|1.3>","capabilities":["<cap>",…],"skips":{"<rule id>":"<reason>"}}}`.

The contract may be `1.0`, `1.1`, `1.2` or `1.3`. The `server` capability selects the server
profile. Without it the runner uses the device profile and the original commands.
The server profile also recognises these capabilities.

- `per_request` supports delivery after the response at request shutdown.
- `signals` supports flushing on termination signals and normal exit.
- `context` supports scoped handles for request identity and properties.

The suite always passes the fake server's URL to `init` through the environment and, for 1.2 and later, in `options.endpoint`, except in these 1.2 scenarios:
- C-END-2 appends `/prefix/` to the fake URL.
- C-END-3 first supplies `ftp://x`, then the fake URL.

**Commands.** The suite then writes one command per line, `{"id":<n>,"cmd":"<name>",…args}`, and the adapter answers each with `{"id":<n>,"ok":true,"value":<any>}` or `{"id":<n>,"ok":false,"error":"<text>"}`.

| cmd | args |
|---|---|
| `init` | `key`, `options` (`options.endpoint` may be absent; from 1.3, pass through `release`, `environment` and, where supported, `update_id`) |
| `endpoint` | `endpoint?` (1.2 and later, pure resolution without network access. Omission means not given. Pass JSON null and non-strings through unchanged. Return the resolved base URL or null on refusal.) |
| `track` | `event`, `props?`, `options?` (e.g. `{"ttl":{…}}`) |
| `identify` | `user_id` |
| `set` / `set_once` / `add` | `props` |
| `register` | `props` |
| `reset` | — |
| `opt_out` / `opt_in` | — |
| `has_opted_out` | — (value: boolean) |
| `capture_error` | `message`, `context?` |
| `shutdown` | — (server only, the adapter stays alive for later commands) |
| `context` | `distinct_id?`, `props?` (server with `context`, returns a handle string) |
| `request_end` | — (server with `per_request`, reply when the response has been sent) |
| `flush` | — |
| `background` | — |
| `close` | — (the graceful shutdown; the adapter exits after answering) |
| `ttl_days` | `ttl`, `time_ms` (value: number or null; the pure conversion, used for the fixed cases) |

For server clients, `track`, `set`, `set_once`, `add` and `capture_error` take
a top-level `distinct_id` and may carry `context: <handle>`. A call can omit
the ID to use the handle’s ID. An explicit ID takes precedence. The suite
defaults to `"user-1"` unless the scenario overrides or omits it.
For `capture_error`, an object in `context` is error data and a string is a handle.

**Warnings.** An SDK warning is forwarded at any time as `{"warning":"<text>"}`.

**Runner actions.** "restart" is `close` followed by a fresh spawn with the same state dir; "kill" is SIGKILL followed by a fresh spawn.
`terminate()` sends SIGTERM, waits up to five seconds for exit, records the exit code and signal and launches a fresh adapter with the same state directory.

`options` keys are snake_case in the protocol. The adapter maps them to the SDK's own spelling.

- The hello contract may be `1.3`. **1.3 only**: the suite sends the commands, arguments and init options below only to an adapter that declares 1.3.
- New `init` options: `frustration`, `performance`, `performance_sample_rate`, `hang_threshold_ms`, `hang_error_ms`, `network_name` (`"test"` only), `attach_screenshot`, `attach_logs`, `attach_on`, `no_screenshot_on`, `mask`, `before_attachment` (`"test"` only).
  - **`network_name: "test"` installs this callback:**
    - a URL containing `/drop/` → null;
    - a URL containing `/rename/` → `"renamed"`;
    - otherwise the default name.
  - **`before_attachment: "test"` installs this callback:**
    - a screenshot is dropped;
    - a log is kept, with its lines replaced by one line, `JSON.stringify({kind, screen_name, error_type, handled, fatal, count})`, where `count` is the number of lines it was given.
- `capture_error` may carry `unhandled: true`. The adapter routes the error through the SDK's automatic-capture path, as its uncaught-error hook would, or, where the runtime has no such hook, through C-PLAT-11's catch-all (Go: a deferred recover helper).
- **The SDK clock.** The adapter replaces the SDK's monotonic clock with a manual clock that only `clock` moves. It is used for timings, summary windows and the hang, screen-load and screenshot limits. Event `time`, batching, retries and error rate limits stay on real time.
- **Runner action.** `crash()` sends `crash`, waits up to five seconds for the adapter to exit and launches a fresh adapter with the same state directory.
- **Fake server.** A batch answer is `{}` unless a scenario asks the fake server to want attachments; it is then `{"ok":true,"attachments":[{"id":…,"token":"t-<id>"}]}`. `PUT …/v1/attachments/<id>` is recorded separately from batches.

| cmd | args |
|---|---|
| `clock` | `advance_ms` (advance the SDK clock and run whatever became due) |
| `group` | `type`, `group_id` (the account id, text or null), `props?`; server clients also take `distinct_id`. The command id stays in `id`. |
| `track` (server) | `options.groups` maps account types to ids (C-GRP-4). |
| `page` | `url`, `referrer?` — sent before `init`; the page's address and `document.referrer` (browser adapters only; others answer `unsupported`). |
| `click` | `x`, `y` (pixels in a simulated 2000 × 1000 viewport), `target` (`{kind, id?, test_id?, text?, label?, value?}`, `kind` one of `button`, `link`, `text_field`, `canvas`; `text`, `label` and `value` are content the SDK must never send), `no_frustration?`, `then?` (`nothing` (default) or `change`: the page changes right after the click). The click happens at the current SDK clock; the runner moves time with `clock`. |
| `screen` | `name` (the public screen call) |
| `route` | `path` (feed the SDK's automatic screen source, as a route change would; an SDK with no navigation to hook calls screen with its public route-naming function's result, the function `route_name` uses) |
| `route_name` | `route` (value: the normalised name; pure) |
| `endpoint_name` | `url` (value: the `$endpoint` name; pure) |
| `time` | `name`; server: `distinct_id?`, `context?` (value: a timer handle string; device: null) |
| `time_end` | device: `name`, `props?`; server: `timer`, `props?` |
| `perf_start` | `duration_ms`, `kind` (`cold` or `warm`): the first frame was drawn after `duration_ms` |
| `perf_screen` | `duration_ms`: the current screen drew its first frame after `duration_ms` |
| `perf_vitals` | `lcp_ms?`, `inp_ms?`, `cls?`, `fcp_ms?`, `ttfb_ms?` for the current page |
| `perf_frames` | `durations_ms` (frame times drawn in the current scene) |
| `perf_calls` | `calls`: `[{url, method, duration_ms, status?}]` (no status = no answer) |
| `perf_hang` | `duration_ms`, `recovers?` (default true; false: the watchdog saved the stack and the runner kills the adapter next; sent only to an adapter with `hang_errors`) |
| `last_exit` | `reason` (`anr`, `oom`, `oom_probable` or `exit`): stored so that the next launch reads it as the system's exit record. The stored record carries the time `last_exit` was received as the exit's time. |
| `crash` | — (reply, then run the SDK's crash path on a synthetic fault and die) |
| `attachment_source` | `screenshot?` (`{format, bytes, reencoded_bytes?}` or null), `masking?` (`ok` or `unavailable`), `log?` (lines) |
| `mark_no_capture` | `on` (a view marked no-capture is or is not on screen) |
