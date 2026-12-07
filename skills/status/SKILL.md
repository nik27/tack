---
name: status
description: "Tack: report current position and the single next command."
user-invocable: true
disable-model-invocation: true
---

# Tack Status

Read-only. The resume entry point after `/clear` or in a fresh session.

1. No `.tack/ROADMAP.md` → "Tack is not initialized here. Run /tack:milestone to bootstrap .tack/ and plan the first milestone." Stop.
2. No `##` milestone section → between milestones; next: `/tack:milestone`.
3. Otherwise the phase is the first unchecked `- [ ]` item. Its PLAN.md status: none, `draft` or `build` → building (`blocked:` in Notes → say what blocks it); `review` → awaiting your diff review. Every item checked → ready to ship.
4. Print at most 8 lines: milestone, phase n of N, the state in plain words, unticked ACs while building, `[blocker]` BACKLOG lines, the count of BACKLOG lines and `[owed …]` checks, and last, the single next command (`/tack:go`, `/tack:ship` or `/tack:milestone`) and what it does.

Name commands with the plugin prefix: `/tack:go`, `/tack:ship`, `/tack:milestone`.
