# Plan template

Write to `.tack/phases/NNN-slug/PLAN.md`: goal, acceptance criteria, out of scope. No title (the directory names the phase), no task list; execution reads the code itself.

```markdown
---
status: draft    # draft → build → review; the ROADMAP checkbox marks done
risky: false     # true → Gate 1 (plan approval) before Build, and tests first
---

**Goal:** <1–2 sentences: what exists after this phase, and why.>

## Acceptance criteria

- [ ] AC-1: <testable — a test or an observable behavior proves it>
- [ ] AC-2 [manual]: <only a human can observe it> — check: <steps> → <expected>

## Out of scope

- <what this phase will not do, so execution and review don't drift>
```

`/tack:go` adds `## Notes` while building (baseline, `out:` items, where it stopped, a blocker; cleared at close) and `## Fixes` when Gate 2 sends issues back. `/tack:ship` deletes the milestone's phase directories; git history keeps them.

## Quality bar

- Every AC is falsifiable. An AC nothing can prove is a planning bug.
- `[manual]` is for what automation genuinely can't observe (a device, hardware, rendering, an external dashboard).
- 3–5 ACs. More than 6 means the phase is too big: split it in ROADMAP.
