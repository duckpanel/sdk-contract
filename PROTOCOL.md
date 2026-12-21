# Adapter protocol (binding; every adapter and the runner use exactly this)

The suite spawns the adapter command with these environment variables:
- `DUCKPANEL_CONFORMANCE_STATE_DIR`: an empty directory per scenario, where the SDK's storage must live;
- `DUCKPANEL_CONFORMANCE_ENDPOINT`: the fake server's base URL.

**Startup.** The adapter's first stdout line is
`{"hello":{"sdk":"<name>","version":"<x.y.z>","contract":"<1.0|1.1|1.2>","capabilities":["<cap>",…],"skips":{"<rule id>":"<reason>"}}}`.

The contract may be `1.0`, `1.1` or `1.2`. The `server` capability selects the server
profile. Without it the runner uses the device profile and the original commands.
The server profile also recognises these capabilities.

- `per_request` supports delivery after the response at request shutdown.
- `signals` supports flushing on termination signals and normal exit.
- `context` supports scoped handles for request identity and properties.

The suite always passes the fake server's URL to `init` through the environment and, for 1.2, in `options.endpoint`, except in these 1.2 scenarios:
- C-END-2 appends `/prefix/` to the fake URL.
- C-END-3 first supplies `ftp://x`, then the fake URL.

**Commands.** The suite then writes one command per line, `{"id":<n>,"cmd":"<name>",…args}`, and the adapter answers each with `{"id":<n>,"ok":true,"value":<any>}` or `{"id":<n>,"ok":false,"error":"<text>"}`.

| cmd | args |
|---|---|
| `init` | `key`, `options` (`options.endpoint` may be absent) |
| `endpoint` | `endpoint?` (1.2 only, pure resolution without network access. Omission means not given. Pass JSON null and non-strings through unchanged. Return the resolved base URL or null on refusal.) |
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
