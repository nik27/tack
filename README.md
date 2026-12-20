<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/wordmark-dark.svg">
    <img src="assets/wordmark.svg" alt="Tack" width="300">
  </picture>
</h1>

Plan a milestone, build it in small phases, and review each diff before it lands.

Tack is a workflow plugin for [Claude Code](https://claude.com/claude-code). Claude plans each phase, builds it, runs your tests, and hunts for its own bugs. Then it stops and shows you the diff. You reply `approve`, and it commits.

```bash
claude plugin marketplace add nik27/tack
```

```bash
claude plugin install tack@tack
```

## Why Tack

Give Claude a big task and you get a big diff: two thousand lines, a refactor you didn't ask for, and a failing suite you discover at the end. Reviewing all of it takes longer than writing it did.

Tack keeps each review small and each failure early:

- **Short phases.** A phase is a ten-line plan with 3 to 5 acceptance criteria and an explicit "out of scope" list. Claude builds against it and keeps unrelated ideas out of the code.
- **Checks during the build.** Your fast command (lint, types, unit tests) runs after every step. The full suite runs once, and it must pass before you see anything. If a file changes after that, the phase can't be committed until the suite passes again.
- **A bug hunt before your review.** A reviewer agent reads the diff against the phase goal and reports bugs and stray changes. Claude fixes them first. Ideas outside the goal go on a list, and you pick which ones to keep.
- **One stop per phase.** You review the diff and the test evidence, then approve. Phases that touch auth, payments, data migrations or an API other software depends on also stop for plan approval, and get failing tests for their acceptance criteria before any code. List those paths in a `Risky:` line and a phase that strays into them stops when it does, then writes its failing tests.
- **One audit per milestone.** Before any code, an agent checks the milestone plan against your codebase and works backward from an imagined production failure.
- **One review per release.** Each phase is reviewed alone, so before the release a reviewer reads the whole milestone for what breaks between phases.
- **Releases through a PR.** `/tack:ship` bumps the version, opens the PR, watches CI, and merges when you say so.

## How it works

A milestone holds 2 to 5 phases. `/tack:milestone` plans and audits it. `/tack:go` runs one phase from plan to commit, and you run it again for the next phase. `/tack:ship` releases the finished milestone.

```mermaid
flowchart TD
    accTitle: How Tack runs a milestone
    accDescr: /tack:milestone plans and audits the milestone. You then run /tack:go once per phase. It writes a short plan, waits for your approval only if the phase is risky, builds with fast checks after each step, runs the full suite and the reviewer agent, then waits for you to review the diff. Approving commits and pushes the phase; asking for changes sends it back to the build. You run /tack:go again for the next phase, and after the last one /tack:ship reviews the whole milestone and releases it.

    M(["/tack:milestone<br/>plan and audit"])
    G(["/tack:go<br/>once per phase"])
    P("Write the plan")
    G1[["Gate 1 (risky)<br/>you approve<br/>the plan"]]
    B("Build in steps<br/>fast checks<br/>after each")
    V("Full suite")
    R("Reviewer agent<br/>finds bugs,<br/>Claude fixes")
    G2[["Gate 2<br/>you review<br/>the diff"]]
    C("Commit, push")
    S(["/tack:ship<br/>review, PR, merge, tag"])

    M --> G --> P --> G1 --> B --> V --> R --> G2
    G2 -- approve --> C
    G2 -. changes .-> B
    C -- last phase --> S

    classDef cmd fill:#e0e7ff,stroke:#4338ca,color:#1e1b4b
    classDef step fill:#f8fafc,stroke:#94a3b8,color:#0f172a
    classDef you fill:#fef3c7,stroke:#b45309,color:#451a03,stroke-width:2px
    class M,G,S cmd
    class P,B,V,R,C step
    class G1,G2 you
```

Tack waits for you at the two amber gates. Gate 1 only appears for risky phases.

## What the review looks like

An abridged Gate 2 from an example project:

```text
008-replay: ready for review

 src/sync/replay.ts                | 84 ++++++++
 src/sync/replay.test.ts           | 61 ++++++
 .tack/ROADMAP.md                  |  2 +-
 .tack/phases/008-replay/PLAN.md   | 18 +++
Commit set: the 4 files above. Left out: notes.md (changed before the phase started).

Full suite: pnpm check && pnpm test, passing
AC-1 ✅ queued writes replay in order (replay.test.ts "replays FIFO")
AC-2 ✅ the server wins a conflict (replay.test.ts "drops stale local write")
AC-3 manual: go offline, edit a note, reconnect; the edit shows on a second device

Review: fixed 1 bug (the retry loop never cleared its timer), refuted 1 finding
Out of goal: O-1 batch replays over 100 writes · O-2 show replay progress

Commit: feat(008): replay queued writes on reconnect

Reply approve to commit, or list issues to fix.
```

You might answer `approve, manual check passes, backlog O-2`. Tack ticks the manual check, adds O-2 to the backlog, commits, and pushes.

## Quickstart

1. **Install** the plugin with the two commands at the top. It brings the skills, both agents and the guard hook.
2. **Plan a milestone.** Run `/tack:milestone`. The first run creates `.tack/` and confirms your test commands. Agree the scope, read the audit, approve, and Tack creates the `milestone/X.Y` branch.
3. **Build a phase.** Run `/tack:go`. Claude writes the plan and builds until Gate 2. Review the diff and reply `approve`.
4. **Repeat** `/tack:go` for each phase, then run `/tack:ship`.

Lost your place after `/clear` or a new session? `/tack:status` prints the position and the next command.

## Commands

| Command | What it does |
|---|---|
| `/tack:milestone` | Plan the next release as 2 to 5 phases and audit the plan. Sets up `.tack/` on first use. |
| `/tack:go` | Plan, build and review the next phase, stop at Gate 2, commit on approval. |
| `/tack:quick` | The same loop for a small fix or chore, without a plan file. |
| `/tack:ship` | Review the whole milestone, bump the version, open the release PR, watch CI, merge on approval, tag and publish. `/tack:ship patch` releases what landed on your trunk since the last tag. |
| `/tack:status` | Show where you are and the one command to run next. |
| `/tack:grill` | Interview you about a plan or design, one decision at a time. Say "grill me" at any gate. |

## What Tack keeps in your repo

```
.tack/
├── ROADMAP.md       # your test commands + the current milestone as a checklist
├── phases/NNN-slug/ # PLAN.md for each phase, removed when the milestone ships
├── BACKLOG.md       # ideas you kept, manual checks you still owe, blockers
└── research/*.md    # your notes for the next milestone
```

`.tack/` holds the current milestone and nothing older. Git keeps the rest: the version lives in the branch name, each phase is one commit, and the commit bodies become the release notes.

```markdown
# Roadmap — app
Verify: `pnpm check && pnpm test`
Fast: `pnpm lint && pnpm test:unit`
Version: package.json version
Risky: src/sync/** migrations/**

## Offline sync
Queue writes locally and replay them on reconnect.

- [x] 007-queue — local write queue in IndexedDB
- [ ] 008-replay [risky] — replay on reconnect; conflict rule: server wins
- [ ] 009-ui — pending badge, retry button

Accepted: clock skew between devices (audit F-3)
```

`Verify:` is the only required line. Tack asks for any other line the first time it needs it. Add `Release: none` if you don't want tags and GitHub releases, `Trunk: develop` if you integrate on a `develop` branch, and `Risky:` with git globs for the code where a mistake is costly.

## Using a develop branch

Tack works off one trunk branch, `main` by default. If your team merges into `develop` and promotes to `main` for production, add this line to the ROADMAP header:

```markdown
Trunk: develop
```

Milestones then branch off `develop`, `/tack:ship` opens its release PR into `develop`, and the tag and GitHub release point at the merge on `develop`. Tack stops there. Moving `main` forward is your step, and you have four ways to take it:

- **Fast-forward `main` to the tag.** `main` then equals the latest release, commit for commit:

  ```bash
  git fetch origin --tags && git push origin vX.Y.Z^{commit}:refs/heads/main
  ```

  This needs `main` to hold nothing that `develop` lacks, so hotfixes go through `develop` and `/tack:ship patch`. On a protected `main`, a person or bot with bypass rights runs the push. GitHub's merge buttons can't do it: merge and squash add a commit, and rebase rewrites them.
- **Open a promotion PR from `develop` to `main`** and merge it with a merge commit. Use this when `main` requires reviews. `main` gets one extra merge commit on top of the tagged one, with identical contents. If you ever commit a fix to `main` itself, merge `main` back into `develop` before the next milestone.
- **Let CI promote.** A GitHub Actions workflow on the `release: published` event runs either of the above, so nobody has to remember the step. For the fast-forward, its token needs push rights on `main`.
- **Deploy from tags.** If your deploys trigger on `v*` tags or GitHub releases, the tag is the promotion, and `main` can follow along through CI or retire in favor of `develop` as the default branch.

For most projects, deploying from tags and letting CI fast-forward `main` keeps the release to the one merge you approve in `/tack:ship`.

## Guardrails

The plugin installs a `PreToolUse` hook that blocks these git commands:

- **Broad staging:** `git add -A`, `-u` or `.`, and `git commit -a`.
- **Rewriting or skipping:** `git commit --amend`, force pushes, and `--no-verify`.
- **Pushes to `main`, `master` or your trunk**, also when the push names no branch and you have one of them checked out, and `git push --all` or `--mirror`.
- **Untested phase commits:** a `type(NNN):` commit when no full verify has passed, or when a file going into it changed since.
- **Losing work:** `git reset --hard`, `git clean -f`, `git stash drop` or `clear`, a forced checkout or switch, and discarding all changes.

It acts only in repos that have `.tack/ROADMAP.md`. Promoting `develop` to `main` stays a human or CI step for the same reason. If you do want one of these, run it yourself in a terminal.

The hook reads chained commands, `$(…)`, `sh -c` and `eval`, and follows `cd` and branch switches. A script file, an alias or a value held in a variable gets past it, and it doesn't cover `gh`, so treat it as a seatbelt, protect your branches on GitHub, and keep your own review.

The check on untested phase commits has gaps of its own. It lets the commit through when git can't work out within a few seconds what it contains, and it doesn't recognize a phase commit whose message isn't in the command (`git commit -C`, or one typed in an editor). It can't see a file edited in the same command as the commit, and it trusts the record of the last verify, which is a plain file in the git directory.

## Requirements

- Claude Code, git, and the [GitHub CLI](https://cli.github.com) (`gh`), signed in. Your project lives on GitHub.
- A trunk branch, `main` unless you set `Trunk:`. Each milestone branches off it as `milestone/X.Y` and returns by PR with a merge commit. Quick fixes on the trunk get a `quick/<slug>` branch.
- A command that runs your full test suite. A fast command (under a minute) is optional and runs after each step.
- Node 18 or later, for the guard hook, and `bash`, which runs your `Verify:` command.

## Customizing

The agents and the plan template are Markdown files you can edit:

- `agents/auditor.md`: what the milestone audit looks for. Runs on `opus`, once per milestone.
- `agents/reviewer.md`: the bug hunt. Runs on `sonnet` every phase, on `opus` for large or risky diffs and once per milestone before the release.
- `REVIEW.md` at your project root: rules the reviewer checks besides your CLAUDE.md, such as "every query filters by tenant". Optional.
- A `verify` skill in your project's `.claude/skills/`: `/tack:go` and `/tack:quick` run manual checks through it before you review, and shows you what it saw. You still decide whether they pass. Optional.
- `skills/go/references/plan-template.md`: the shape of a phase plan.

## Contributing

Issues and pull requests are welcome. Before you open a PR, run:

```bash
scripts/check.sh
```

It validates the plugin with `claude plugin validate --strict`, runs the hook tests, and checks that every skill and agent the docs mention exists and every relative link resolves. See [CHANGELOG.md](CHANGELOG.md) for release history.

[CONTRIBUTING.md](CONTRIBUTING.md) covers branches, testing and commit messages. By taking part in this project you agree to the [Code of Conduct](CODE_OF_CONDUCT.md).

## License

[MIT](LICENSE)
