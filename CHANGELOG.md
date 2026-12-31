# Changelog

## 1.3.0

Contract 1.3. SDKs built for 1.2 still pass this suite unchanged.

- Performance: custom timings (`time` and `timeEnd`), screen names on events, app start, screen load, web vitals, frame and network summaries, with switches and a sample rate.
- Errors: frame kinds, modules and debug ids for symbolication, native crashes, hangs, exit records, and reports about an earlier run that carry that run's release, session, screen and breadcrumbs.
- Attachments: screenshots and logs with masking, a veto callback, size caps and upload only when the server asks.
- Releases: `$release`, `$update_id` and `$environment` on every event, and rules for build steps that register and stamp a release.
- Groups: `group` for accounts on devices, and per-call accounts on servers.
- Sessions: a session start mark, browser session sources and referrer privacy.
- Frustration signals and click commands for browsers, and new reserved event and property names.
- Interrupts and requested exits are never reported as errors.

## 1.2.0

First public release.
