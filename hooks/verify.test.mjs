import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { check } from './guard.mjs';
import { readVerify, snapshot } from './verify.mjs';

const VERIFY = fileURLToPath(new URL('./verify.mjs', import.meta.url));

// A Tack project with one commit, `a.txt` and `lib/b.txt`.
function project(verify = 'true') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tack-verify-test-'));
  const write = (file, text) => {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), text);
  };
  const git = (...args) => {
    const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd: dir, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout;
  };
  write('.tack/ROADMAP.md', `# Roadmap — test\nVerify: \`${verify}\`\n`);
  write('a.txt', 'a\n');
  write('lib/b.txt', 'b\n');
  git('init', '-q', '-b', 'milestone/1.0');
  git('add', '.');
  git('commit', '-q', '-m', 'base');
  return {
    dir, write, git,
    verify: (cwd = dir) => spawnSync('node', [VERIFY], { cwd, encoding: 'utf8' }),
    guard: (command, cwd = dir) => check({ tool_name: 'Bash', cwd, tool_input: { command } }),
  };
}
const COMMIT = 'git commit -m "feat(003): x"';

test('readVerify reads the command, with or without backticks or a note after it', () => {
  assert.equal(readVerify('# R\nVerify: `a && b`\nFast: `c`\n'), 'a && b');
  assert.equal(readVerify('Verify: make test\n'), 'make test');
  assert.equal(readVerify('Verify: `a` (needs Docker)\n'), 'a');
  assert.equal(readVerify('# R\nVerify:\nFast: `c`\n'), null);
});

test('a phase commit needs a passing full verify', () => {
  const p = project();
  assert.match(p.guard(COMMIT), /No passing full verify.*verify\.mjs/);
  assert.equal(p.verify().status, 0);
  assert.equal(p.guard(COMMIT), null);
  assert.equal(p.git('status', '--porcelain'), '');
});

test('a failing verify passes on its exit code and clears the earlier record', () => {
  const p = project('test ! -f broken');
  assert.equal(p.verify().status, 0);
  p.write('.git/x', '');
  p.write('broken', '');
  assert.equal(p.verify().status, 1);
  fs.rmSync(path.join(p.dir, 'broken'));
  assert.match(p.guard(COMMIT), /No passing full verify/);
  assert.equal(project('exit 7').verify().status, 7);
});

test('a file changed, added or deleted after the verify blocks the commit that takes it', () => {
  const edits = {
    'a.txt': (p) => p.write('a.txt', 'changed\n'),
    'new file.txt': (p) => p.write('new file.txt', 'new\n'),
    'lib/b.txt': (p) => fs.rmSync(path.join(p.dir, 'lib/b.txt')),
  };
  for (const [file, edit] of Object.entries(edits)) {
    const p = project();
    p.verify();
    edit(p);
    for (const c of [
      `git add -- "${file}" && ${COMMIT}`, `git add -- .tack/ROADMAP.md "${file}"\ngit commit -q -F - <<'EOF'\nfeat(003): x\n\n- y\nEOF`,
      `git ls-files -mo --exclude-standard -z | xargs -0 git add -- && ${COMMIT}`, `git add "$F" && ${COMMIT}`, `git add lib *.txt && ${COMMIT}`,
      `git commit -m "fix(003)!: x" -- "${file}"`,
    ]) assert.ok(p.guard(c)?.includes(file), `should name ${file}: ${c}`);
    p.git('add', '-A');
    assert.ok(p.guard(COMMIT)?.includes(file), `staged: ${file}`);
    p.verify();
    assert.equal(p.guard(COMMIT), null);
  }
});

test('a change the commit leaves out does not block it', () => {
  const p = project();
  p.write('a.txt', 'phase\n');
  p.verify();
  p.write('lib/b.txt', 'someone else\n');
  p.write('notes.txt', 'mine\n');
  assert.equal(p.guard(`git add -- a.txt .tack/ROADMAP.md && ${COMMIT}`), null);
  assert.equal(p.guard(`cd lib && git add ../a.txt && ${COMMIT}`), null);
  assert.ok(p.guard(`cd lib && git add b.txt && ${COMMIT}`));
  assert.ok(p.guard(`git add lib && ${COMMIT}`));
});

test('what counts is the version the commit takes, not the one on disk', () => {
  const p = project();
  p.write('a.txt', 'broken\n');
  p.git('add', 'a.txt');
  p.write('a.txt', 'fixed\n');
  p.verify();
  assert.match(p.guard(COMMIT), /other than the verified files on disk: a\.txt/);
  assert.equal(p.guard(`git add a.txt && ${COMMIT}`), null);
  p.git('add', 'a.txt');
  assert.equal(p.guard(COMMIT), null);
  p.git('rm', '-q', '--cached', 'lib/b.txt');
  assert.ok(p.guard(COMMIT)?.includes('lib/b.txt'));
});

test('a deletion or rename in the same command blocks, one made before the verify does not', () => {
  const p = project();
  p.verify();
  for (const c of ['git rm -q lib/b.txt', 'git rm -rq lib', 'git mv lib/b.txt z.txt', 'git mv lib z']) {
    assert.ok(p.guard(`${c} && ${COMMIT}`)?.includes('lib/b.txt'), `should deny: ${c}`);
  }
  for (const c of ['git rm -q "$F"', 'git rm -rq lib/{b,c}.txt', 'git mv "$F" z.txt', 'git rm -q --cached lib/b.txt; git add "$F"', 'git rm -q --cached lib/b.txt; git add missing.txt']) {
    assert.ok(p.guard(`${c}; ${COMMIT}`), `should deny: ${c}`);
  }
  p.git('mv', 'lib/b.txt', 'z.txt');
  fs.rmSync(path.join(p.dir, 'a.txt'));
  p.verify();
  assert.equal(p.guard(COMMIT), null);
  assert.equal(p.guard(`git rm -q a.txt && ${COMMIT}`), null);
  assert.equal(p.guard(`git add -- a.txt && ${COMMIT}`), null);
});

test('paths the shell or git still has to expand are not taken as names', () => {
  const p = project();
  p.verify();
  p.write('lib/b.txt', 'changed\n');
  const link = `${p.dir}-link`;
  fs.symlinkSync(p.dir, link);
  for (const c of [
    `git add lib/{b,c}.txt && ${COMMIT}`, `git add ~/x && ${COMMIT}`, `${COMMIT} -- lib/*.txt`, `${COMMIT} -- '*.txt'`, `${COMMIT} -- "$F"`,
    `git add ${link}/lib/b.txt && ${COMMIT}`, `${COMMIT} --pathspec-from-file=list`, `git add missing.txt && ${COMMIT}`,
  ]) assert.ok(p.guard(c)?.includes('lib/b.txt'), `should deny: ${c}`);
  assert.equal(p.guard(`git add a.* && ${COMMIT}`), null);
});

test('a commit that names its paths takes only those, unless --include', () => {
  const p = project();
  p.verify();
  p.write('lib/b.txt', 'changed\n');
  p.git('add', 'lib/b.txt');
  assert.equal(p.guard(`${COMMIT} -- a.txt`), null);
  assert.ok(p.guard(`git commit -i -m "feat(003): x" -- a.txt`));
  assert.ok(p.guard(COMMIT));
});

test('a file rewritten at the same size right after staging is seen', () => {
  const p = project();
  p.verify();
  p.write('a.txt', 'b\n');
  p.git('add', 'a.txt');
  p.write('a.txt', 'c\n');
  p.verify();
  p.write('a.txt', 'd\n');
  assert.ok(p.guard(`git add a.txt && ${COMMIT}`));
});

test('a project in a subdirectory, with a change elsewhere in the repository', () => {
  const p = project();
  p.write('app/.tack/ROADMAP.md', '# Roadmap — app\nVerify: `test -f c.txt`\n');
  p.write('app/c.txt', 'c\n');
  const app = path.join(p.dir, 'app');
  assert.equal(p.verify(app).status, 0);
  assert.equal(p.guard(`git add c.txt .tack/ROADMAP.md && ${COMMIT}`, app), null);
  p.write('lib/b.txt', 'changed\n');
  assert.equal(p.guard(`git add c.txt && ${COMMIT}`, app), null);
  assert.ok(p.guard(`git add ../lib && ${COMMIT}`, app)?.includes('lib/b.txt'));
  assert.ok(p.guard(COMMIT), 'the outer project has its own record');
});

test('edits under .tack/ do not count, but a changed Verify: line does', () => {
  const p = project();
  p.verify();
  p.write('.tack/phases/003-x/PLAN.md', 'done\n');
  p.write('.tack/ROADMAP.md', '# Roadmap — test\nVerify: `true`\n\n- [x] 003-x\n');
  assert.equal(p.guard(`git add -- .tack/ROADMAP.md .tack/phases/003-x/PLAN.md && ${COMMIT}`), null);
  p.write('.tack/ROADMAP.md', '# Roadmap — test\nVerify: `echo skip`\n');
  assert.match(p.guard(COMMIT), /No passing full verify/);
});

test('it works where git ignores .tack/', () => {
  const p = project();
  p.write('.git/info/exclude', '.tack/\n');
  p.git('rm', '-rq', '--cached', '.tack');
  p.git('commit', '-q', '-m', 'ignore');
  assert.ok(p.guard(COMMIT));
  assert.equal(p.verify().status, 0);
  assert.equal(p.guard(COMMIT), null);
  p.write('a.txt', 'changed\n');
  assert.ok(p.guard(`git add a.txt && ${COMMIT}`)?.includes('a.txt'));
});

test('staging in a directory that does not exist keeps the rest guarded', () => {
  assert.match(project().guard('cd nowhere; git add a.txt; git push -f'), /force/i);
});

test('only phase commits are held to it, however the message is given', () => {
  const p = project();
  p.write('msg.txt', 'feat(012): from a file\n');
  for (const c of [
    COMMIT, "git commit -qm 'fix(012): x'", 'git commit -m "feat(003): x" -m "body"', 'git commit --message="refactor(003)!: x"', 'git commit --mess "feat(003): x"',
    "git commit -F - <<'EOF'\nfeat(003): x\nEOF", "git commit -m \"$(cat <<'EOF'\nfeat(003): x\nEOF\n)\"", 'git commit -F msg.txt', 'M="feat(003): x"; git commit -m "$M"',
    "cat > msg.txt <<'EOF'\nfix(012): new\nEOF\ngit commit -F msg.txt", 'git commit -m "feat(003): $X"',
    `git -C ${p.dir} commit -m "feat(003): x"`, "bash -c \"git commit -m 'feat(003): x'\"",
  ]) assert.ok(p.guard(c), `should deny: ${c}`);
  for (const c of [
    'git commit -m "chore(tack): plan milestone v1.0"', 'git commit -m "chore(release): v1.0.0"', 'git commit -m "fix: x"', 'git commit -m "docs: what feat(003): means"',
    'git commit -m "chore(tack): x" -m "feat(003): y"', "git commit -F - <<'EOF'\nfix: x\n\nSee feat(003): y\nEOF", "git commit -F - <<'EOF'\nfix: x\n\nfeat(003): follow-up\nEOF", "git commit -m \"$(cat <<'EOF'\nchore(release): v1.0.0\n\nfeat(003): a\nfeat(004): b\nEOF\n)\"",
    "git commit -m \"$(cat <<'EOF'\nRevert \"feat(003): x\"\nEOF\n)\"", 'printf "fix: new\\n" > msg.txt && git commit -F msg.txt', 'git commit',
    'echo "feat(003): x"', "git log --grep 'feat(003):'",
  ]) assert.equal(p.guard(c), null, `should allow: ${c}`);
});

test('files that change during the run are not recorded as verified', () => {
  const p = project('echo formatted > a.txt');
  const r = p.verify();
  assert.equal(r.status, 1);
  assert.match(r.stderr, /changed while it ran.*a\.txt/);
  assert.ok(p.guard(COMMIT));
  assert.equal(p.verify().status, 0); // the second run changes nothing
  assert.equal(p.guard(COMMIT), null);
});

test('it runs at the project root from a subdirectory, and each worktree has its own record', () => {
  const p = project('test -f a.txt');
  assert.equal(p.verify(path.join(p.dir, 'lib')).status, 0);
  const tree = `${p.dir}-tree`;
  p.git('worktree', 'add', '-q', '-b', 'other', tree);
  assert.ok(p.guard(COMMIT, tree));
  assert.equal(p.verify(tree).status, 0);
  assert.equal(p.guard(COMMIT, tree), null);
  assert.equal(p.guard(COMMIT), null);
});

test('a worktree inside the project, without its own .tack/, is verified itself', () => {
  const p = project('test ! -f broken');
  p.write('.git/info/exclude', '.tack/\n.claude/\n');
  p.git('rm', '-rq', '--cached', '.tack');
  p.git('commit', '-q', '-m', 'ignore');
  const tree = path.join(p.dir, '.claude/worktrees/w');
  p.git('worktree', 'add', '-q', '-b', 'w', tree);
  p.write('.claude/worktrees/w/broken', '');
  assert.equal(p.verify(tree).status, 1);
  assert.ok(p.guard(`git add broken && ${COMMIT}`, tree));
  fs.rmSync(path.join(tree, 'broken'));
  assert.equal(p.verify(tree).status, 0);
  assert.equal(p.guard(COMMIT, tree), null);
  assert.ok(p.guard(COMMIT));
});

test('a snapshot leaves the index and the object store alone', () => {
  const p = project();
  p.write('big.txt', 'unstaged\n');
  const store = () => p.git('count-objects', '-v') + p.git('status', '--porcelain');
  const before = store();
  assert.ok(snapshot(p.dir)['big.txt']);
  p.guard(`git rm a.txt; git add big.txt && ${COMMIT}`);
  assert.equal(store(), before);
});

test('outside a project, without a Verify: line, or without git', () => {
  const bare = fs.mkdtempSync(path.join(os.tmpdir(), 'tack-verify-test-'));
  assert.equal(spawnSync('node', [VERIFY], { cwd: bare }).status, 2);
  fs.mkdirSync(path.join(bare, '.tack'));
  fs.writeFileSync(path.join(bare, '.tack/ROADMAP.md'), '# R\n');
  assert.equal(spawnSync('node', [VERIFY], { cwd: bare }).status, 2);
  fs.writeFileSync(path.join(bare, '.tack/ROADMAP.md'), '# R\nVerify: `true`\n');
  const r = spawnSync('node', [VERIFY], { cwd: bare, encoding: 'utf8' });
  assert.equal(r.status, 0);
  assert.match(r.stderr, /nothing was recorded/);
  assert.equal(check({ tool_name: 'Bash', cwd: bare, tool_input: { command: COMMIT } }), null);
});
