---
name: quick
description: "Tack: lightweight loop for small fixes and chores — short inline plan → execute → verify → bug-only review → one stop to approve the diff → commit."
user-invocable: true
disable-model-invocation: true
---

# Tack Quick

For work too small for a phase: a bug fix, a chore, a tiny improvement. One stop (the diff), no plan file.

## Scope guard

One sitting, a handful of files. Exploration shows more → stop and recommend a phase (`/tack:go`, if it fits the milestone) or a note in `.tack/research/` (next milestone). Touches auth or tenancy, payments, data migrations, or a consumed API → say so and recommend a phase, where it is marked risky.

## Steps

1. **Mini-plan** in chat: goal in one sentence, out of scope if anything nearby is tempting. Note `git status --porcelain` first; those paths are not yours to commit. On the trunk (ROADMAP `Trunk:`, default `main`) → create `quick/<slug>` first (Tack never pushes to the trunk).
2. **Execute** with the fast verify after each step (ROADMAP `Fast:`, or targeted tests). 3 failed attempts → stop and present what was tried.
3. **Full verify** (ROADMAP `Verify:`, or the project CLAUDE.md commands), green. Then the **`tack:reviewer`** agent on the working diff (brief: project dir, "working tree vs HEAD", the goal, project CLAUDE.md). Fix confirmed `B`/`S` findings.
4. **Approve:** `git diff --stat` with one line per file, the commit set (and what is excluded), the branch, verify result, `O` findings numbered (kept only if the user names them), a manual check if only a person can observe the fix: run it through the project's `verify` skill (in its `.claude/skills/`) if there is one and show its evidence, else give the steps, and a draft commit (`fix: …` / `chore: …` / `feat: …`). Say: "Reply **approve** to commit, or list issues to fix."
5. **Commit:** if `.tack/` exists, add BACKLOG lines for picked `O` findings (`- [quick] <item>`) and an unreported manual check (`- [owed quick] <check>: <steps> → <expected>`). Stage the commit set and any BACKLOG change by explicit path; commit. On a `quick/*` branch, push it and offer a PR to the trunk.

Quick work never touches ROADMAP phase items or `.tack/phases/`. Otherwise it rides the checked-out branch.
