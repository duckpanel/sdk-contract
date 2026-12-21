# Duckpanel SDK contract

**Before doing anything else, read `PREFERENCES.md` in the repo root if it exists.** It holds the local working rules and where plans and specs live. It is gitignored and never committed.

This repo defines [contract 1.2](SPEC.md) and tests SDKs against it.
See the [adapter protocol table](PROTOCOL.md).

Use a separate worktree on `planN-<slug>` from `main` for each approved plan.
Write a failing test first, make it pass and commit once per task.
Run `./scripts/check.sh` locally. There is no CI.
Open a PR into `main`. The owner merges after a demo.
