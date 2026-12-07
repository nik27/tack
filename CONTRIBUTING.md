# Contributing to Tack

Thanks for helping. Bug reports, fixes and documentation changes are all welcome. For a larger change, open an issue first so we can agree on the approach before you write it.

Everyone in issues, pull requests and discussions follows the [Code of Conduct](CODE_OF_CONDUCT.md). Report problems to contact@nik27.io.

## Branches

- `develop` is where work lands. Open your pull request against `develop`.
- `main` always matches the latest release. It's the branch people install from, so it only moves when a release ships.
- Name your branch after the change: `fix/guard-eval-quotes`, `feat/status-json`, `docs/readme-typo`.

## Try your change

Load your working copy as a plugin:

```bash
claude --plugin-dir /path/to/your/tack
```

If you also have Tack installed from the marketplace, disable that copy first so each command doesn't appear twice. Then run the commands you touched in a scratch repo, for example `/tack:status` in an empty project, or `/tack:milestone` followed by `/tack:go`.

## Before you open a pull request

```bash
bash scripts/check.sh
```

It validates the plugin with `claude plugin validate --strict` (when the Claude CLI is on your path), runs the guard hook tests, and checks that every command, agent and relative link the docs mention exists. CI runs the same script on every pull request.

Also:

- **Changing the guard hook?** Add a case to `hooks/guard.test.mjs` for every command you now allow or deny.
- **User-visible change?** Add a line to the top entry in `CHANGELOG.md`.
- **Editing a skill or agent?** Keep it short. Claude reads every word on every run, so each sentence should change what it does. Name commands as `/tack:<skill>` and agents as `tack:<agent>`, and keep names from your own projects out of examples.

## Commit messages

Use `type: summary`, with types `feat`, `fix`, `docs`, `chore`, `refactor` and `test`. Add `!` after the type for a breaking change (`feat!: …`). Keep the summary under about 70 characters and explain the why in the body.

## License

By contributing, you agree that your contributions are licensed under the [MIT License](LICENSE).
