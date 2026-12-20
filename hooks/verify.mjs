#!/usr/bin/env node
// tack-verify — runs the ROADMAP's `Verify:` command and, when it passes,
// records the files it passed on. The guard hook reads that record and refuses
// a phase commit whose files changed since. The record lives in the git
// directory, one per worktree, and is never committed.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const RUN = `node "${fileURLToPath(import.meta.url)}"`;

// The directory holding `.tack/ROADMAP.md`, at or above `start`.
export function projectRoot(start) {
  for (let d = path.resolve(start); ; d = path.dirname(d)) {
    if (fs.existsSync(path.join(d, '.tack', 'ROADMAP.md'))) return d;
    if (path.dirname(d) === d) return undefined;
  }
}

// The header's `Verify:` command, or null.
export function readVerify(roadmap) {
  const line = /^Verify:[ \t]*(.+)$/m.exec(roadmap)?.[1].trim();
  return line ? (/`([^`]+)`/.exec(line)?.[1] ?? line) : null;
}

const verifyOf = (root) => readVerify(fs.readFileSync(path.join(root, '.tack', 'ROADMAP.md'), 'utf8'));

function git(dir, args, { env, timeout } = {}) {
  return execFileSync('git', ['-c', 'core.hooksPath=/dev/null', ...args], {
    cwd: dir, env: { ...process.env, ...env }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 1 << 28, timeout,
  });
}
const revParse = (dir, ...args) => {
  try {
    return git(dir, ['rev-parse', '--path-format=absolute', ...args]).trimEnd();
  } catch {
    return null;
  }
};
const toplevel = (dir) => revParse(dir, '--show-toplevel');

// The Tack project `start` is in: { root, tree }, or undefined. `root` holds
// the ROADMAP. `tree` is where its code is checked out: the same directory,
// except in a worktree nested in the project that has no `.tack/` of its own.
// Null when `start` is in another repository inside the project.
export function project(start) {
  const root = projectRoot(start);
  if (!root) return undefined;
  const [top, here] = [toplevel(root), toplevel(start)];
  if (top === here || !top || !here) return { root, tree: fs.realpathSync(root) };
  if (revParse(root, '--git-common-dir') !== revParse(start, '--git-common-dir')) return null;
  return { root, tree: path.join(here, path.relative(top, fs.realpathSync(root))) };
}

// Calls `fn` with a copy of the index and a throwaway object store, so the
// repo's own stay as they are. Null when git can't answer.
function scratch(tree, timeout, fn) {
  let tmp;
  try {
    const [index, objects] = git(tree, ['rev-parse', '--git-path', 'index', '--git-path', 'objects'], { timeout }).trim().split('\n').map((p) => path.resolve(tree, p));
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tack-verify-'));
    const copy = path.join(tmp, 'index');
    if (fs.existsSync(index)) {
      const { mtimeMs } = fs.statSync(index);
      fs.copyFileSync(index, copy);
      // With a newer time, git would trust file stats it has to check again.
      fs.utimesSync(copy, Math.floor(mtimeMs / 1000), Math.floor(mtimeMs / 1000));
    }
    const env = { GIT_INDEX_FILE: copy, GIT_OBJECT_DIRECTORY: path.join(tmp, 'objects'), GIT_ALTERNATE_OBJECT_DIRECTORIES: objects };
    fs.mkdirSync(env.GIT_OBJECT_DIRECTORY);
    return fn((dir, ...args) => git(dir, args, { env, timeout }));
  } catch {
    return null;
  } finally {
    if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
  }
}

// The index as { path: 'mode hash stage' }, without `.tack/`.
function entries(run, tree) {
  const files = {};
  for (const entry of run(tree, 'ls-files', '-s', '-z', '--full-name', '--', ':/', ':(exclude).tack').split('\0')) {
    const tab = entry.indexOf('\t');
    if (tab !== -1) files[entry.slice(tab + 1)] = entry.slice(0, tab);
  }
  return files;
}

// Excluding `.tack` here too would make git fail in a repo that ignores it.
const addAll = (run, tree) => run(tree, 'add', '-A', '--', ':/');

function loadHead(run, tree) {
  try {
    run(tree, 'read-tree', 'HEAD');
  } catch {
    run(tree, 'read-tree', '--empty'); // no commit yet
  }
}

// Every file in the working tree that git doesn't ignore.
export const snapshot = (tree, timeout) => scratch(tree, timeout, (run) => {
  addAll(run, tree);
  return entries(run, tree);
});

// What a commit would change, as [path, entry] pairs, the entry undefined for a
// deletion. `staging` lists the add, rm and mv commands that run before it,
// `commit` its own paths: { sub, dir, operands, unsure, include }. An add whose
// paths the shell still has to expand (`unsure`), or that fails here, may stage
// nothing or every file, so both count. So does each rm and mv, whatever is
// staged after it.
export const upcoming = (tree, staging, commit, timeout) => scratch(tree, timeout, (run) => {
  const top = toplevel(tree);
  const states = [];
  const apply = ({ sub, dir, operands, unsure }) => {
    if (fs.existsSync(dir) && toplevel(dir) !== top) return;
    const paths = operands.filter((p) => !/(^|\/)\.tack(\/|$)/.test(p));
    if (!unsure && operands.length && !paths.length) return;
    try {
      if (unsure || !paths.length) throw new Error('unknown paths');
      if (sub === 'rm' || sub === 'mv') {
        run(dir, 'rm', '-r', '-q', '-f', '--cached', '--ignore-unmatch', '--', ...(sub === 'mv' ? paths.slice(0, -1) : paths));
        states.push(entries(run, tree));
      } else run(dir, 'add', '-A', '--', ...paths);
    } catch {
      states.push(entries(run, tree));
      addAll(run, tree);
    }
  };
  staging.forEach(apply);
  if (commit.operands.length || commit.unsure) {
    if (!commit.include && !commit.unsure) loadHead(run, tree);
    apply(commit);
  }
  states.push(entries(run, tree));
  loadHead(run, tree);
  const head = entries(run, tree);
  return states.flatMap((after) => changed(head, after).map((f) => [f, after[f]]));
});

export const changed = (a, b) => [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((f) => a[f] !== b[f]).sort();

const recordPath = (tree) => path.resolve(tree, git(tree, ['rev-parse', '--git-path', 'tack-verified.json']).trim());

// What the last full verify passed on: { command, tree, files }, or null for none.
export function lastVerified({ root, tree }) {
  try {
    const record = JSON.parse(fs.readFileSync(recordPath(tree), 'utf8'));
    return record.command === verifyOf(root) && record.tree === tree ? record : null;
  } catch {
    return null;
  }
}

export const list = (files) => files.slice(0, 5).join(', ') + (files.length > 5 ? ` and ${files.length - 5} more` : '');

// Runs the full verify for the project `start` is in; returns the exit code.
function main(start) {
  const say = (line) => process.stderr.write(`tack-verify: ${line}\n`);
  const found = project(start);
  const command = found && verifyOf(found.root);
  if (!command) {
    say(found ? 'ROADMAP.md has no `Verify:` line.' : 'no .tack/ROADMAP.md for this repository, here or above.');
    return 2;
  }
  const { tree } = found;
  const before = snapshot(tree);
  if (before) fs.rmSync(recordPath(tree), { force: true });
  const run = spawnSync('bash', ['-c', command], { cwd: tree, stdio: 'inherit' });
  if (run.error) say(run.error.message);
  if (run.status !== 0) {
    say(`failed (${run.signal ?? `exit ${run.status}`}): ${command}`);
    return run.status || 1;
  }
  const after = before && snapshot(tree);
  if (!after) {
    say('passed, but git could not list the files, so nothing was recorded.');
    return 0;
  }
  const moved = changed(before, after);
  if (moved.length) {
    say(`passed, but these files changed while it ran, so it proves nothing about them: ${list(moved)}. Run it again; gitignore files the run generates.`);
    return 1;
  }
  fs.writeFileSync(recordPath(tree), JSON.stringify({ command, tree, files: after }));
  say('passed and recorded.');
  return 0;
}

// Node resolves links in import.meta.url but not in argv.
if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) process.exitCode = main(process.cwd());
