import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { commands, checkBash, check, readTrunk } from './guard.mjs';

function tackProject(header = '') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tack-guard-'));
  fs.mkdirSync(path.join(dir, '.tack'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.tack', 'ROADMAP.md'), `# Roadmap — test\nVerify: \`true\`\n${header}`);
  return dir;
}

test('commands splits chains, pipes, and subshells, and unwraps sh -c and env prefixes', () => {
  assert.deepEqual(commands('npm test && git add -A; echo "a && b" | cat'), [
    ['npm', 'test'], ['git', 'add', '-A'], ['echo', 'a && b'], ['cat'],
  ]);
  assert.deepEqual(commands("FOO=1 sudo git push"), [['git', 'push']]);
  assert.deepEqual(commands("bash -c 'git commit --amend'").slice(1), [['git', 'commit', '--amend']]);
  assert.deepEqual(commands('echo $(git add .)').at(-1), ['git', 'add', '.']);
});

test('denies broad staging, amend, force-push, pushes to main, and destructive resets', () => {
  const denied = [
    'git add -A', 'git add --all', 'git add .', 'git add -u', 'git -C sub add -A',
    'git commit --amend -m x', 'git commit -m x && git commit --amend --no-edit',
    'git push --force', 'git push -f origin x', 'git push --force-with-lease', 'git push origin +x',
    'git push origin main', 'git push origin HEAD:main', 'git push origin refs/heads/master',
    'git reset --hard HEAD~1', 'git clean -fd', 'git clean -xdf', 'git checkout -- .', 'git restore .',
    "sh -c 'git add -A'", 'eval git push -f',
  ];
  for (const c of denied) assert.ok(checkBash(c), `should deny: ${c}`);
});

test('allows what Tack does', () => {
  const allowed = [
    'git add -- src/a.ts .tack/ROADMAP.md', 'git add src/', 'git commit -m "feat(007): x"',
    'git push -u origin milestone/1.2', 'git push -u origin quick/fix-x', 'git push origin v1.2.0',
    'git reset HEAD src/a.ts', 'git clean -n', 'git restore --staged .', 'git checkout main',
    'gh pr create --draft --base main', 'gh pr merge 3 --merge', 'gh release create v1.2.0',
    'echo "git add -A is banned"', 'pnpm test',
  ];
  for (const c of allowed) assert.equal(checkBash(c), null, `should allow: ${c}`);
});

// A repo with main, develop and milestone/1.2, on `branch`.
function repo(branch, header = '') {
  const dir = tackProject(header);
  const git = (...args) => {
    const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd: dir, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
  };
  git('init', '-q', '-b', 'main');
  git('commit', '-q', '--allow-empty', '-m', 'base');
  git('branch', 'develop');
  git('branch', 'milestone/1.2');
  git('checkout', '-q', branch);
  return dir;
}
const run = (cwd, command) => check({ tool_name: 'Bash', cwd, tool_input: { command } });

test('commands reads substitutions in quotes, redirections, keywords, functions, comments and wrappers', () => {
  const push = ['git', 'push', '-f'];
  for (const c of [
    'echo "$(git push -f)"', 'echo "`git push -f`"', 'x=$(git push -f)', 'cat <(git push -f)',
    'if true; then git push -f; fi', 'for b in a; do git push -f; done', '! git push -f', '{ git push -f; }',
    'f() { git push -f; }; f', "# don't\ngit push -f", 'git push -f >/dev/null 2>&1', 'git push -f &>log',
    'bash -lc "git push -f"', 'bash -euo pipefail -c "git push -f"', 'bash -l -c "git push -f"',
    'timeout 30 git push -f', 'sudo -u x git push -f', 'env -i A=1 git push -f', 'git \\\n push -f',
    "bash <<'E'\ngit push -f\nE", 'cat <<E\n$(git push -f)\nE', "git $'push' -f", 'function f { git push -f; }', "bash --rcfile x -c 'git push -f'", "cat <<'E'\nit's\nE\ngit push -f",
  ]) assert.ok(commands(c).some((argv) => argv.join(' ') === push.join(' ')), `should find the push in: ${c}`);
});

test('text that only mentions a command is not one', () => {
  for (const c of [
    "git commit -F - <<'E'\ngit push --force\ngit add -A\nE",
    "git commit -m \"$(cat <<'E'\nit's (not) a\ngit push --force\nE\n)\"",
    'gh pr create --body-file - <<E\nsay \\"git push\\" then\ngit reset --hard\nE',
    'cat <<E"O"F\n$(git push -f)\nEOF', 'git status # git push -f', "echo 'git push -f; git add -A'", 'git commit -m "-a"', 'git commit -m --amend',
    'git commit -m "x\ngit stash drop"', 'echo git push -f', 'grep -rn "git clean -f" .',
  ]) assert.equal(checkBash(c), null, `should allow: ${c}`);
});

test('denies commits that sweep files in or skip hooks', () => {
  for (const c of [
    'git commit -a -m x', 'git commit -am x', 'git commit --all -m x', 'git commit -m x .', 'git stage -A', 'git add :/', 'git add ./*',
    'git commit --no-verify -m x', 'git commit -nm x', 'git push --no-verify origin x', 'git -c core.hooksPath=/dev/null commit -m x', 'git commit --amen', 'git commit --am', 'git commit --al -m x', 'git push --no-v origin x', 'git rebase --no-verify x', 'git add .//',
  ]) assert.ok(checkBash(c), `should deny: ${c}`);
  for (const c of ['git commit -Skey -m x', 'git commit -mall', 'git commit --allow-empty -m x', 'git merge -n x', 'git add -An', 'git clean -fdn', 'git clean --dry-run -f', 'git add .tack/ROADMAP.md .github']) {
    assert.equal(checkBash(c), null, `should allow: ${c}`);
  }
});

test('denies throwing away uncommitted or stashed work', () => {
  for (const c of [
    'git stash drop', 'git stash drop stash@{1}', 'git stash clear', 'git checkout -f', 'git checkout --force main',
    'git switch --discard-changes main', 'git switch -f main', 'git restore :/', 'git restore ./', "git restore '*'",
    'git restore --staged --worktree .', 'git restore -SW .', 'git checkout HEAD -- .', 'git checkout :/',
  ]) assert.ok(checkBash(c), `should deny: ${c}`);
  for (const c of ['git stash push -u -- .tack/ROADMAP.md', 'git stash pop', 'git stash list', 'git restore -S .', 'git restore src/a.ts', 'git checkout -- src/a.ts', 'git switch milestone/1.2']) {
    assert.equal(checkBash(c), null, `should allow: ${c}`);
  }
});

test('denies pushes of every branch, and patterns that reach a protected one', () => {
  for (const c of ['git push --all', 'git push --branches origin', 'git push --mirror', 'git push --al', 'git push --mi', 'git push origin :', "git push origin 'refs/heads/*:refs/heads/*'", 'git push -o ci.skip origin main', 'git push origin heads/main', 'git push origin --delete main']) {
    assert.ok(checkBash(c), `should deny: ${c}`);
  }
  for (const c of ["git push origin 'refs/tags/*'", "git push origin 'refs/heads/milestone/*'", 'git push origin --delete milestone/1.2', 'git push origin main:refs/heads/copy']) {
    assert.equal(checkBash(c), null, `should allow: ${c}`);
  }
});

test('a push that names no branch is judged by the branch checked out', () => {
  const pushes = ['git push', 'git push origin', 'git push -u origin HEAD', 'git push origin @', 'git push 2>&1 | tail -3', 'git push origin "$(git branch --show-current)"', 'git push origin $(git rev-parse --abbrev-ref HEAD)'];
  const onMain = repo('main');
  const onDevelop = repo('develop', 'Trunk: develop\n');
  const onMilestone = repo('milestone/1.2', 'Trunk: develop\n');
  for (const c of pushes) {
    assert.match(run(onMain, c) ?? '', /main/, `on main, should deny: ${c}`);
    assert.match(run(onDevelop, c) ?? '', /develop/, `on the trunk, should deny: ${c}`);
    assert.equal(run(onMilestone, c), null, `on the milestone, should allow: ${c}`);
  }
  for (const c of ['git push origin v1.2.0', 'git push --tags', 'git push origin HEAD:refs/heads/quick/x', 'git checkout -b quick/x && git push -u origin HEAD', 'git switch -c quick/x && git push -u origin HEAD', 'git checkout milestone/1.2 && git push']) {
    assert.equal(run(onMain, c), null, `on main, should allow: ${c}`);
  }
  for (const c of ['git checkout main && git push', 'git switch develop; git push', 'git checkout missing.txt; git checkout main; git push']) {
    assert.ok(run(onMilestone, c), `should deny: ${c}`);
  }
});

test('a branch switch is remembered across cd, -C and subshells', () => {
  const dir = repo('milestone/1.2', 'Trunk: develop\n');
  const other = repo('milestone/1.2');
  const plain = fs.mkdtempSync(path.join(os.tmpdir(), 'not-tack-'));
  fs.mkdirSync(path.join(dir, 'sub'));
  for (const c of [
    'git checkout main && cd sub && git push', 'git checkout develop && cd . && git push', `git checkout main && cd ${dir} && git push`,
    'cd sub; git checkout main; cd ..; git push', '(git checkout main) && git push', "bash -c 'git checkout main'; git push",
    'git checkout main && git checkout milestone/1.2 && git checkout - && git push', 'git checkout -t origin/main && git push',
  ]) assert.ok(run(dir, c), `should deny: ${c}`);
  assert.ok(run(plain, `git -C ${dir} checkout main && git -C ${dir} push`));
  for (const c of [
    'git checkout main && git checkout - && git push', 'git checkout main && git checkout milestone/1.2 && cd sub && git push',
    `git -C ${other} checkout main && git push`,
  ]) assert.equal(run(dir, c), null, `should allow: ${c}`);
  assert.equal(run(repo('main'), 'git checkout -b quick/x && cd .tack && git push -u origin HEAD'), null);
});

test('a branch switch that may have failed does not clear a push', () => {
  const dir = repo('main');
  for (const c of [
    'git checkout milestone/1.2; git push', 'git checkout milestone/1.2\ngit push', 'git checkout milestone/1.2 || true; git push',
    'git checkout milestone/1.2 || true && git push', 'false && git checkout milestone/1.2; git push', 'true || git checkout milestone/1.2 && git push',
    'git checkout milestone/1.2 | tail -1 && git push', 'git checkout milestone/1.2 & git push', 'echo $(git checkout milestone/1.2) && git push',
    'git checkout -b quick/x; git push -u origin HEAD', '(git checkout milestone/1.2; true) && git push',
    '! git checkout milestone/1.2 && git push', '! (git checkout milestone/1.2) && git push', '! true | git checkout milestone/1.2 && git push', "! bash -c 'git checkout milestone/1.2' && git push",
    'a=$(git checkout milestone/1.2) b=$(true) && git push', 'bash run.sh $(git checkout milestone/1.2) && git push', '(git checkout milestone/1.2 &) && git push', '((git checkout milestone/1.2) &) && git push',
    '(git checkout milestone/1.2) | cat && git push', 'git push origin HEAD $(git checkout milestone/1.2)', 'if true; then git checkout milestone/1.2; fi; git push',
  ]) assert.match(run(dir, c) ?? '', /main/, `should deny: ${c}`);
  assert.match(run(dir, 'git checkout milestone/1.2; git push'), /might fail/);
  for (const c of [
    'git checkout milestone/1.2 && git pull --ff-only && git push', 'git checkout milestone/1.2 &&\n  git push', 'git checkout milestone/1.2 || git checkout -b milestone/1.2 && git push',
    '(git checkout milestone/1.2) && git push', "bash -c 'git checkout milestone/1.2' && git push", 'git checkout milestone/1.2 2>&1 && git push',
    'git status; git checkout -b quick/x && git add a && git commit -m x && git push -u origin HEAD', 'git checkout milestone/1.2; git push origin milestone/1.2',
  ]) assert.equal(run(dir, c), null, `should allow: ${c}`);
});

test('commands between a switch and its push do not cast doubt on the switch', () => {
  const dir = repo('main');
  for (const c of [
    'git checkout -b quick/x && git add a.txt && git commit -m "$(cat <<\'EOF\'\nfix: x\nEOF\n)" && git push -u origin HEAD',
    "git checkout -b quick/x && git commit -F - <<'EOF' && git push -u origin HEAD\nfix: x\nEOF",
    'git checkout milestone/1.2 && git commit -m "$(date; date)" && git push', 'git checkout milestone/1.2 && git push -u origin "$(git branch --show-current)"',
    'git checkout -b "quick/$(date +%s)" && git push -u origin HEAD', 'git checkout milestone/1.2 && git status | head && git push',
    'git checkout milestone/1.2 && git pull --rebase 2>&1 | tail -3 && git push', 'git checkout -b x && git push -u origin HEAD 2>&1 | tail -3',
    'git checkout milestone/1.2 && git push &', 'git checkout milestone/1.2 && ! false && git push', 'git checkout milestone/1.2 && (true; true) && git push',
  ]) assert.equal(run(dir, c), null, `should allow: ${c}`);
  for (const c of [
    'git checkout milestone/1.2; git commit -m "$(date)" && git push', 'git checkout milestone/1.2 && git status | head; git push', 'git checkout milestone/1.2 && git push || git push -u origin HEAD',
    'git checkout milestone/1.2 && git status | git checkout main && git push', 'git checkout milestone/1.2 && echo $(git checkout main) && git push',
  ]) assert.match(run(dir, c) ?? '', /main/, `should deny: ${c}`);
});

test('a push is judged by its upstream too', () => {
  const dir = repo('milestone/1.2');
  for (const [k, v] of [['remote.origin.url', dir], ['remote.origin.fetch', '+refs/heads/*:refs/remotes/origin/*'], ['branch.milestone/1.2.remote', 'origin'], ['branch.milestone/1.2.merge', 'refs/heads/main'], ['push.default', 'upstream']]) {
    spawnSync('git', ['config', k, v], { cwd: dir });
  }
  spawnSync('git', ['fetch', '-q', 'origin'], { cwd: dir });
  assert.match(run(dir, 'git push') ?? '', /main/);
});

test('cd and -C are followed, into a Tack project and between them', () => {
  const plain = fs.mkdtempSync(path.join(os.tmpdir(), 'not-tack-'));
  const onMain = repo('main');
  const onMilestone = repo('milestone/1.2');
  assert.ok(run(plain, `cd ${onMain} && git push`));
  assert.ok(run(plain, `git -C ${onMain} push`));
  assert.ok(run(onMilestone, `cd "${onMain}" && git push`));
  assert.equal(run(onMain, `cd ${onMilestone} && git push`), null);
  assert.ok(run(onMain, `(cd ${onMilestone} && git push); git push`), 'a subshell cd ends with it');
  assert.ok(run(onMain, `cd ${plain} && git push -f origin x`), 'leaving the project keeps the guard');
  assert.equal(run(plain, 'git push'), null);
});

test('hostile or unfinished input ends, and quickly', () => {
  const start = Date.now();
  for (const c of [`git add ${'.'.repeat(5000)}x`, '$('.repeat(2000), '"$('.repeat(1000), 'cat <<E', 'cat <<E\nx', "echo 'x", '`', '((((', 'a=(', 'git', 'git -C', 'bash -c', '\\', 'git push -o']) checkBash(c);
  assert.ok(Date.now() - start < 2000);
});

test('check guards Bash only, and does nothing outside a Tack project', () => {
  const plain = fs.mkdtempSync(path.join(os.tmpdir(), 'not-tack-'));
  assert.equal(check({ tool_name: 'Bash', cwd: plain, tool_input: { command: 'git push --force' } }), null);
  const dir = tackProject();
  assert.ok(check({ tool_name: 'Bash', cwd: path.join(dir, '.tack'), tool_input: { command: 'git push --force' } }));
  assert.equal(check({ tool_name: 'Edit', cwd: dir, tool_input: { file_path: path.join(dir, 'a.ts') } }), null);
});

test('the hook process exits 2 with the reason on stderr, 0 otherwise', () => {
  const dir = tackProject();
  const hook = new URL('./guard.mjs', import.meta.url).pathname;
  const run = (input) => spawnSync('node', [hook], { input, encoding: 'utf8' });
  let r = run(JSON.stringify({ tool_name: 'Bash', cwd: dir, tool_input: { command: 'git add -A' } }));
  assert.equal(r.status, 2);
  assert.match(r.stderr, /explicit path/);
  r = run(JSON.stringify({ tool_name: 'Bash', cwd: dir, tool_input: { command: 'git status' } }));
  assert.equal(r.status, 0);
  assert.equal(run('not json').status, 0);
  const link = path.join(dir, 'linked.mjs');
  fs.symlinkSync(hook, link);
  r = spawnSync('node', [link], { input: JSON.stringify({ tool_name: 'Bash', cwd: dir, tool_input: { command: 'git add -A' } }), encoding: 'utf8' });
  assert.equal(r.status, 2, 'runs through a symlinked plugin directory');
});

test('readTrunk reads the ROADMAP Trunk: line, with or without backticks', () => {
  assert.equal(readTrunk('# Roadmap\nVerify: `x`\nTrunk: develop\n'), 'develop');
  assert.equal(readTrunk('Trunk: `develop`\n'), 'develop');
  assert.equal(readTrunk('# Roadmap\nVerify: `x`\n'), null);
});

test('pushes to the Trunk: branch are denied; without the line they are allowed', () => {
  assert.ok(checkBash('git push origin develop', 'develop'));
  assert.ok(checkBash('git push origin HEAD:refs/heads/develop', 'develop'));
  assert.ok(checkBash('git push origin main', 'develop'), 'main stays protected');
  assert.equal(checkBash('git push -u origin milestone/1.2', 'develop'), null);
  assert.equal(checkBash('git push origin develop'), null);

  const withTrunk = tackProject('Trunk: develop\n');
  assert.match(check({ tool_name: 'Bash', cwd: withTrunk, tool_input: { command: 'git push origin develop' } }), /develop/);
  const plain = tackProject();
  assert.equal(check({ tool_name: 'Bash', cwd: plain, tool_input: { command: 'git push origin develop' } }), null);
});
