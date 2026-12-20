---
name: go
description: "Tack: run the next phase — write a short PLAN.md (goal, acceptance criteria, out of scope), build with a fast verify per step, full suite once, bug-only review, one stop at Gate 2 (diff review), then commit. Plan approval only for risky phases."
user-invocable: true
disable-model-invocation: true
---

# Tack Go — plan, build, review, commit one phase

Stops: **Gate 2** (the diff review); **Gate 1** (plan approval) only for risky phases; a blocker after 3 failed fix attempts; the context-safety stop. No other confirmations.

## Dispatch

1. Read `.tack/ROADMAP.md`. Missing, or no `##` milestone section → stop: "Run /tack:milestone first."
2. Phase = the first unchecked `- [ ]` item in the milestone, or the one the user names. None left → "Run /tack:ship."
3. Be on the milestone branch, `milestone/X.Y` (`git branch --list 'milestone/*'`; the version is in its name). Not on it → check it out if it exists (stop and ask if the tree has uncommitted non-Tack changes); missing → stop: "Milestone branch missing — create it per /tack:milestone §4."
4. On `.tack/phases/NNN-slug/PLAN.md` status: none or `draft` → **Plan**. `build` → **Build**, resuming from PLAN `## Notes` (drop a `blocked:` line: the user resolved it), `git status` and `git diff --stat` against the ACs. `review` → **Gate 2**.

## Plan

1. Read the phase's ROADMAP line, any research doc it names, and the code it will change, enough to write honest ACs.
2. Ask only questions whose answer changes the goal, an AC or the scope, recommendation first. None → don't stop. "grill me" → **/tack:grill**.
3. Write PLAN.md per [references/plan-template.md](references/plan-template.md). `risky: true` when the ROADMAP item says `[risky]`, the phase will change a path that matches ROADMAP's `Risky:` globs, or it changes auth or tenancy, payments, data migrations, or an API other software consumes.
4. **Not risky:** show the plan, go straight to Build.
   **Risky (Gate 1):** present the plan and why it is risky: "Risky phase. Reply **go** to run it, **grill** to be interviewed first, or give feedback." Feedback → revise and present again. **go** → Build.

## Build

1. PLAN `status: build`. Under `## Notes`: `baseline: clean` or `baseline dirty: <paths>`. Those paths are never staged by this phase.
2. **Risky phase: tests first** (skip if Notes already has `red:` lines). Before any code, write a test for each AC a test can prove, run them, and see each fail for the reason the AC names, not a typo or a missing import. An AC the current code already meets keeps its test as a guard; say so. Under `## Notes`: `red: <test file> <git hash-object of it>` per file. Change a red test later only to fix the test itself, never to make it pass. Until an AC is built, its red test failing doesn't count against the fast verify; any other failure does, and the full verify needs them all passing.
3. Work toward the ACs in small steps. After each, check the **risky paths** if the phase isn't risky, then run the **fast verify**: ROADMAP's `Fast:`, or lint, types and the touched unit tests. Fail → fix, max 3 attempts; still failing → Notes `blocked: <one line>`, present the failure, what you tried, and options. Stop.
4. Stay inside the goal. Anything else worth doing → a Notes line `out: <item>`, raised at Gate 2. Not code.
5. **Risky paths:** from the project root, each glob of ROADMAP's `Risky:` line as `:(glob)<glob>`, in `git diff --name-only HEAD -- <globs>` and `git ls-files --others --exclude-standard -- <globs>`, minus the baseline-dirty paths. A hit → PLAN `risky: true`, a Notes line `risky: touched <paths>`, and stop as at Gate 1: "This phase now changes <paths>, which ROADMAP calls risky." On **go**, write the red tests (step 2) for the ACs not yet built, then carry on.
6. Then the **full verify** once: `node "${CLAUDE_PLUGIN_ROOT}/hooks/verify.mjs"`. It runs ROADMAP's `Verify:` and records the files it passed on; the guard hook refuses the phase commit if one changes afterwards, so never run the command directly instead. Same 3-attempt rule; never call a failure pre-existing without checking it on the trunk. Green before Gate 2, always.
7. Tick each proven AC; `[manual]` ACs stay unticked. PLAN `status: review`.

**Context safety:** if context gets heavy, finish the step, add two Notes lines (done so far, next step), and say: run `/clear`, then `/tack:go`.

## Gate 2 — diff review

Spawn **`tack:reviewer`**. Brief: project dir, "working tree vs HEAD, untracked included", plan path, project CLAUDE.md path, and the `red:` test files of a risky phase. Pass `model: opus` for ~400+ changed lines or a risky plan. Never substitute a generic subagent or the `code-review` skill.

Check each finding against the code. Fix confirmed `B` and `S` findings (3-attempt rule, then fast verify; full verify again after any fix). Then, if the project has a `verify` skill (in its `.claude/skills/`), run each `[manual]` AC through it; its evidence goes with the AC. An AC it can't check stays a step for the user.

Present, briefly:

1. `git diff --stat`, one line per file, and the **commit set**: changed and untracked paths minus the baseline, plus the `.tack/` files Close updates. Name what is left out.
2. Full verify result; each AC ✅/❌ with evidence. `[manual]` ACs with the verify skill's evidence, or as a numbered checklist the user can run now (how to get there, the check, the expected result); the user decides either way. A risky phase: each `red:` test file whose hash changed, with why. A phase that became risky: the paths that made it.
3. Review: bugs fixed, findings refuted.
4. **Out of goal:** the reviewer's `O` findings and the `out:` Notes lines, numbered `O-1…`. None are kept unless the user names them.
5. Deviations from the plan, or "none".
6. Draft commit: `feat(NNN): <description>` (or `fix`/`refactor`/`chore`), body 2–5 user-visible lines (they become the release notes) plus any deviation.

> Reply **approve** to commit, or list issues to fix. Manual results and backlog picks go in the same reply (e.g. `approve — 1 passes, 2 later, backlog O-2`).

Issues or a failing manual check → append to PLAN `## Fixes`, back to Build for those only.

## Close (on approve, no further questions)

1. PLAN: tick passing manual ACs (`manual: user-confirmed YYYY-MM-DD`), clear `## Notes`. ROADMAP item → `- [x]`. BACKLOG: one `- [NNN] <item>` line per picked `O`; one `- [owed NNN AC-n] <check>: <steps> → <expected>` line per unreported manual check; delete lines this phase resolved.
2. Stage the commit set **by explicit path** (`git add -- <paths>`). `git status --porcelain`: anything unstaged must be baseline or excluded, else stop and ask. Commit with the approved message. Push the milestone branch.
3. Report the commit hash and the next command: `/tack:go`, or `/tack:ship` after the last phase. Propose (don't write) a CLAUDE.md line if the phase established a rule for future work.

## Owed checks

The user can report one any time. Pass → delete its BACKLOG line (and tick the AC if its PLAN still exists), commit `chore(tack): confirm NNN AC-n`. Fail → a bug: `/tack:quick`, or the current phase's `## Fixes`.
