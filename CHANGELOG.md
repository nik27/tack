# Changelog

All notable changes to Tack. Versions follow [semantic versioning](https://semver.org); while Tack is 0.x, minor versions may change behavior.

## 0.3.0 — 2026-12-20

The guard hook now refuses to commit a phase whose files changed after its last full verify. If a phase is in progress when you upgrade, its full verify has to run once more. The README lists what the check can't see.

- The guard hook refuses a phase commit (`type(NNN): …`) when no full verify has passed, or when a file going into it changed since. `/tack:go` now runs `Verify:` through `hooks/verify.mjs`, which records the files it passed on inside the git directory. Edits under `.tack/`, other commits, and changed files the commit leaves out are not affected.

## 0.2.0 — 2026-12-20

A stricter guard hook. Some commands that 0.1.0 let through are now blocked.

- The guard hook also blocks `git commit -a`, `--no-verify`, `git stash drop` and `clear`, forced checkouts and switches, `git push --all` and `--mirror`, and a push that names no branch while `main` or the trunk is checked out.
- A branch switch that may have failed doesn't clear the push after it: `git checkout x; git push` is judged by both branches, `git checkout x && git push` by `x`.
- It reads commands inside quoted `$(…)`, `bash -lc`, `if` and loop bodies, and shell heredocs, and follows `cd` and `git -C` into a Tack project. Text that only mentions a command, such as a commit message in a heredoc, no longer trips it. Neither do dry runs (`git add -An`, `git clean -fdn`).
- It runs when the plugin directory is reached through a symlink. Before, it silently allowed everything.

## 0.1.0 — 2026-12-07

First public release.

- Six commands: `/tack:milestone`, `/tack:go`, `/tack:quick`, `/tack:ship`, `/tack:status` and `/tack:grill`.
- Two agents. `tack:auditor` checks each milestone plan against the codebase, once. `tack:reviewer` hunts bugs in each phase's diff before you review it.
- One stop per phase, the diff review, plus plan approval for risky phases.
- State in `.tack/`: a ROADMAP with the current milestone as a checklist, a short PLAN per phase, and a BACKLOG. Git holds versions and history.
- `/tack:ship` releases through a PR with CI watching, merges on your approval, then tags and publishes a GitHub release.
- A guard hook that blocks broad staging, amends, force pushes, pushes to `main` or the trunk, hard resets and destructive cleans.
- A `Trunk:` ROADMAP line for teams that integrate on `develop`. Milestones branch off the trunk, `/tack:ship` releases into it, and the guard hook protects it. The README explains how to promote `develop` to `main` afterward.
