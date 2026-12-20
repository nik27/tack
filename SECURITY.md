# Security policy

## Supported versions

Security fixes go into the latest release. Tack is 0.x, so update to the newest version before you report.

## Reporting a vulnerability

Please report privately and don't open a public issue. Go to the repository's **Security** tab and choose **Report a vulnerability**, or use [this link](https://github.com/nik27/tack/security/advisories/new).

Include the Tack version, your Claude Code version (`claude --version`), and the steps or command that reproduce the problem. You can expect a first reply within a week.

## What counts

In scope:

- The guard hook allowing a command it's documented to block, written in a form the hook claims to parse: chained commands, `$(…)`, `sh -c` or `eval`.
- Skill or agent instructions that lead Claude to expose secrets, push to a protected branch, or run a destructive git command without asking you.
- A release step that publishes content you didn't approve.

Out of scope:

- Getting past the guard hook through a script file, an alias, a variable, or a gap the README lists under Guardrails. The README documents these: the hook is a guardrail, not a sandbox.
- Vulnerabilities in Claude Code itself. Report those to Anthropic.
