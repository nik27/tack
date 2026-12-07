# Changelog

All notable changes to Tack. Versions follow [semantic versioning](https://semver.org); while Tack is 0.x, minor versions may change behavior.

## 0.1.0 (unreleased)

First public release.

- Six commands: `/tack:milestone`, `/tack:go`, `/tack:quick`, `/tack:ship`, `/tack:status` and `/tack:grill`.
- Two agents. `tack:auditor` checks each milestone plan against the codebase, once. `tack:reviewer` hunts bugs in each phase's diff before you review it.
- One stop per phase, the diff review, plus plan approval for risky phases.
- State in `.tack/`: a ROADMAP with the current milestone as a checklist, a short PLAN per phase, and a BACKLOG. Git holds versions and history.
- `/tack:ship` releases through a PR with CI watching, merges on your approval, then tags and publishes a GitHub release.
- A guard hook that blocks broad staging, amends, force pushes, pushes to `main`, hard resets and destructive cleans.
