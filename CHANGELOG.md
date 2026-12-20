# Changelog

All notable changes to Tack. Versions follow [semantic versioning](https://semver.org); while Tack is 0.x, minor versions may change behavior.

## 0.4.0 — 2026-12-20

Risky phases now write failing tests before any code, and a phase that touches a `Risky:` path becomes risky and stops for approval. `/tack:ship` can now stop before the release when its milestone review finds bugs. Projects without a `Risky:` line, `REVIEW.md` or `verify` skill see only the milestone review.

- `/tack:ship` reviews the whole milestone before the release, for what breaks between phases. Bugs it finds stop the release until you fix them or say to ship anyway. Other findings are shown at the merge, never in the release notes, and you pick which go to the backlog.
- A ROADMAP `Risky:` line lists git globs for the code where a mistake is costly. A phase that changes a matching path is risky, even when its ROADMAP item isn't marked; one that only finds out while building stops at that point.
- A risky phase writes failing tests for its acceptance criteria before any code, and Gate 2 shows any of those tests that changed afterwards.
- The reviewer follows a `REVIEW.md` at the project root when there is one.
- If the project has a `verify` skill, `/tack:go` and `/tack:quick` run manual checks through it and show what it saw.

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
