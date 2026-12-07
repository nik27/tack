---
name: ship
description: "Tack: release a completed milestone in one run — bump version, PR milestone/X.Y → trunk, watch CI, merge on in-chat approval, then an optional tag and GitHub release. `/tack:ship patch` releases what is on the trunk since the last tag."
user-invocable: true
disable-model-invocation: true
argument-hint: "[patch [X.Y.Z]]"
---

# Tack Ship

Bump and close out on the branch → PR to the trunk (ROADMAP `Trunk:`, default `main`) → watch CI → **merge** (the one stop) → tag and release if the project tags. Re-running `/tack:ship` resumes: the stage comes from GitHub, and every step skips what already exists.

## Where am I

`gh auth status` must pass; `git fetch origin`. Release branch = `milestone/X.Y`, which gives the version `vX.Y.0` (or `release/vX.Y.Z` in patch mode). `gh pr list --head <branch> --state all --json number,state,url --limit 1`:

- no PR → Stage 1
- `OPEN` → Stage 2
- `MERGED` → Stage 3 (also on the trunk after a merge: the latest merged `Release v…` PR whose tag is missing, unless `Release: none`)

## Stage 1 — Bump, notes, close-out, PR

1. **Preconditions:** every phase item is checked (else ask whether to ship without the rest); on the branch, tree clean, not behind upstream; unless ROADMAP says `Release: none`, tag `vX.Y.Z` doesn't exist locally or on origin.
2. **Version:** bump what ROADMAP's `Version:` line names. No line → find the version file(s), confirm once, write the line. No version anywhere → skip.
3. **Notes:** the milestone Goal paragraph, then the phase commits (`git log <trunk>..HEAD --no-merges --format='%s%n%b'`, `chore(tack)` and `chore(release)` dropped) grouped under `## Added`, `## Changed`, `## Fixed`; omit empty groups.
4. **Close-out:** ROADMAP drops the milestone section; `git rm -r` the milestone's `.tack/phases/NNN-slug/` directories (git history keeps them).
5. Commit the bump and close-out by path as `chore(release): vX.Y.Z`; push. `gh pr create --base <trunk> --head <branch> --title "Release vX.Y.Z: <name>" --body-file -` with the notes on stdin.

## Stage 2 — Watch and merge

1. `gh pr checks <n> --watch`. No checks → say "no CI ran on this PR"; never call it green. A failure → report names and URLs, stop; fix, push, re-run `/tack:ship`.
2. Present: the PR URL, the bump, the notes (the PR body), the CI result, unresolved review comments (`gh pr view <n> --comments`), and every owed manual check for this milestone as a checklist. Then:

   > Reply **merge** to merge vX.Y.Z (edit the PR body first if the notes need changing).

   With owed checks, say that merging ships over them.
3. `gh pr merge <n> --merge` (merge commit, never squash). Blocked by protection → the user merges on GitHub; continue on their word. `git checkout <trunk> && git pull --ff-only`. Promoting the trunk to another branch (e.g. `develop` → `main`) is the user's step, not Tack's.

## Stage 3 — Tag and finish

1. Unless ROADMAP says `Release: none` → `git tag vX.Y.Z && git push origin vX.Y.Z`, then `gh pr view <n> --json body -q .body | gh release create vX.Y.Z --title "vX.Y.Z — <name>" --notes-file -`. Then watch release-triggered runs (`gh run list --branch vX.Y.Z`, `gh run watch <id> --exit-status`, in the background if slow). A failure → show the failed step; the release stands (never move the tag); add `- [blocker] vX.Y.Z <workflow> failed` to BACKLOG, uncommitted, for the next milestone's planning commit.
2. Offer to delete the release branch (local and remote).
3. Report: PR and release URLs, release CI result, owed checks. Next: `/tack:milestone`.

## Patch mode — `/tack:ship patch [X.Y.Z]`

Releases what landed on the trunk since the last tag. Preconditions: on the trunk, clean, `git log <last tag>..HEAD` non-empty. Version: the argument, or a patch bump. Create `release/vX.Y.Z` from the trunk, bump, notes from `git log <last tag>..HEAD` as in Stage 1, then commit, PR and Stages 2–3 as above.

## Rules

- Never amend, force-push, or push to `main` or the trunk. Undo with `git revert` and by closing the PR.
- Merges are merge commits, always approved in chat.
