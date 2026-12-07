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
