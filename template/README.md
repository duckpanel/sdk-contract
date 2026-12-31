# Duckpanel <platform> SDK

The official <platform> SDK for [duckpanel](https://duckpanel.io), simple and affordable product analytics.

## Install

<!-- List supported versions and the install command. -->

## Init

<!-- Initialise the SDK with a project key and endpoint. -->

## Track

<!-- Send an event with properties. -->

## Identify

<!-- Identify a signed-in user and reset on sign-out. -->

## Opt-out

<!-- Show how to opt out, check the saved choice and opt back in. -->

## Lifetime

<!-- Show ttl at init and on track. The shorter lifetime wins. -->

Performance events keep only the init lifetime (C-TTL-6). The hosted server also removes them after 30 days unless the project sets a rule; nothing to do in the SDK.

## Performance

Call `screen(name)` when the current screen changes. To measure an operation, call
`time(name)` before it starts and `timeEnd(name, props)` when it finishes.

At init, set any of `app_start`, `screen_load`, `web_vitals`, `hangs`, `frames` or
`network` to false in `performance` to disable that measurement. All default to true
where supported. Set `performance_sample_rate` from 0 to 1 (default 1) to sample
screen loads, frame stats and network stats once per install.

## Screenshots and logs

At init, enable screenshots with `attach_screenshot: true` and device logs with
`attach_logs: true`. Both default to off. Only unhandled or fatal exceptions qualify
unless you set `attach_on: "all"` to include handled exceptions. The SDK uploads
only attachments the server requests.

List screen names or patterns with `*` in `no_screenshot_on` or use the no-capture
marker on a view to block screenshots. These controls leave logs enabled if selected.
Use `before_attachment(info)` to edit log lines or return `keep` or `drop` before
capture. With `mask` on by default, the SDK hides text, text fields, images and web
views, or marked regions in games. If masking fails, it skips the screenshot.
