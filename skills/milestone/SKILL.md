---
name: milestone
description: "Tack: plan a new milestone as small phases, stress-tested once by the audit agent; bootstraps .tack/ on first use."
user-invocable: true
disable-model-invocation: true
---

# Tack Milestone

Plan the next release as 2–5 small phases, audited once. The first run in a project also creates `.tack/`.

## 0. Bootstrap (only if `.tack/` is missing)

1. **Verify commands**, from the project CLAUDE.md, confirmed with the user once: `Verify:` is the full suite (integration included), run once per phase; `Fast:` (optional) is lint, types and unit tests, under a minute, run after each step.
2. **Risky paths** (optional): globs for the code where a mistake is costly (auth, tenancy, payments, migrations, an API others consume), from the project layout, confirmed with the user once. They go in a `Risky:` line.
3. **Trunk:** the branch milestones start from and return to: `main`, or `develop` if the team integrates there. Not `main` → write `Trunk: <branch>` in the header. `git ls-remote --heads origin <trunk>`; missing → propose creating it from the default branch tip; ask once.
4. Write the ROADMAP header below and an empty `.tack/BACKLOG.md` (`# Backlog`).

## 1. Gather

Read `.tack/research/*.md`, any paths the user names, recent releases (`gh release list --limit 5`, or tags), and `.tack/BACKLOG.md`: propose which lines this milestone pulls in, flag `[blocker]` lines, and propose deleting idea lines added before the last two milestone plans (`git blame .tack/BACKLOG.md`). Never prune `[owed …]` or `[blocker]` lines.

## 2. Scope

Agree the theme, what is explicitly out, which research docs are authoritative, and which backlog lines come in. Each question carries your recommendation. No phases until scope is agreed. "grill me", or scope still fuzzy → **/tack:grill**.

## 3. Propose and audit

1. Draft: milestone name and version (minor bump unless told otherwise); 2–5 phases, each independently committable, ordered by dependency, riskiest assumption first. Per phase: number (continuing the highest `type(NNN)` commit scope in `git log`, else 001), slug, one-line focus. Mark `[risky]` the phases that change auth or tenancy, payments, data migrations, or an API other software consumes, or a path matching `Risky:`.
2. Spawn **`tack:auditor`**. Brief: the draft text, project dir, CLAUDE.md paths.
3. Dispositions: **MUST-FIX** → change the phase list, noted `(audit F-n)`; a MUST-FIX that adds a phase is shown to the user. **DEFER** → one BACKLOG line each. **ACCEPT** → an `Accepted:` line. Nothing else enters scope.
4. Verdict `rethink` → present the reason and go back to §2.
5. Present the proposal and the findings with their dispositions. Wait for approval.

## 4. On approval

1. Add the milestone section to ROADMAP.md, below the header. It is the only section; `/tack:ship` removes it. The version lives in the branch name, not here.

   ```markdown
   ## <name>
   <Goal: 1–3 sentences. It opens the release notes.>

   - [ ] NNN-slug — <one-line focus; research doc pointer if any>
   - [ ] NNN-slug [risky] — <one-line focus>

   Accepted: <one risk per line, or omit>
   ```

2. **Create the branch** (approving the milestone approves it). Uncommitted changes outside `.tack/` → stop and ask. Otherwise: `git stash push -u -- <changed Tack paths>`, `git checkout <trunk> && git pull --ff-only && git checkout -b milestone/X.Y`, `git stash pop`. Branch exists → check it out.
3. Commit by explicit path as `chore(tack): plan milestone vX.Y` (`chore(tack): bootstrap Tack, plan milestone vX.Y` on first use). `git push -u origin milestone/X.Y`.
4. Next: `/tack:go`.

## ROADMAP header

The first lines of ROADMAP.md are the project's Tack configuration, the only place project specifics live.

```markdown
# Roadmap — <project>
Verify: `<full suite>`
Fast: `<lint, types, unit tests>`
Version: <file> <field>[ + <file> <field>…]
Trunk: <branch, when it is not main>
Risky: <git globs, space-separated: src/auth/** db/migrations/**>
```

Only `Verify:` is required. A skill that needs a missing line confirms it once and writes it in. `Trunk:` defaults to `main`; `Release: none` opts out of tags and GitHub releases. Unknown lines are kept.

## BACKLOG.md

One line per item, no dates: `- [<source>] <item>`. Sources: `NNN` (a phase's Gate 2), `audit`, `quick`. Owed manual checks carry their own steps: `- [owed NNN AC-n] <check>: <steps> → <expected>`. Blockers: `- [blocker] <item>`. Delete a line when it is done or dropped.
