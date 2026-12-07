#!/usr/bin/env node
// tack-guard — PreToolUse hook that turns Tack's "never" rules into denials.
// Active only inside a Tack project (.tack/ROADMAP.md): no broad `git add`,
// no amend, no force-push, no pushes to main/master or the ROADMAP's
// `Trunk:` branch, no hard reset / clean /
// restore-all. A guardrail, not a sandbox.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

// Splits a shell command line into simple commands (argv arrays). Quote-aware;
// recurses into `sh -c '…'` / `bash -c` / `eval`. Not a full shell parser.
export function commands(line) {
  const out = [];
  let argv = [];
  let word = '';
  let inWord = false;
  let quote = null;
  const endWord = () => {
    if (inWord) argv.push(word);
    word = '';
    inWord = false;
  };
  const endCmd = () => {
    endWord();
    if (argv.length) out.push(argv);
    argv = [];
  };
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quote) {
      if (c === quote) quote = null;
      else if (c === '\\' && quote === '"' && i + 1 < line.length) word += line[++i];
      else word += c;
      continue;
    }
    if (c === "'" || c === '"') {
      quote = c;
      inWord = true;
    } else if (c === '\\' && i + 1 < line.length) {
      word += line[++i];
      inWord = true;
    } else if (c === ';' || c === '&' || c === '|' || c === '\n' || c === '(' || c === ')' || c === '`') {
      endCmd();
    } else if (c === ' ' || c === '\t') {
      endWord();
    } else {
      word += c;
      inWord = true;
    }
  }
  endCmd();
  return out.flatMap((a) => {
    const argv0 = unwrap(a);
    const sh = /(^|\/)(ba|z|da)?sh$/.test(argv0[0] || '');
    if (sh && argv0[1] === '-c' && argv0[2] !== undefined) return [argv0, ...commands(argv0[2])];
    if (argv0[0] === 'eval') return [argv0, ...commands(argv0.slice(1).join(' '))];
    return [argv0];
  });
}

// Drops env assignments and transparent prefixes: `FOO=1 sudo env git …` → `git …`.
function unwrap(argv) {
  let i = 0;
  while (i < argv.length) {
    const a = argv[i];
    if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(a)) i++;
    else if (['sudo', 'command', 'env', 'nohup', 'time', 'exec'].includes(a)) i++;
    else break;
  }
  return argv.slice(i);
}

// For a git argv, returns { sub, args } with global options skipped.
function gitParts(argv) {
  let i = 1;
  while (i < argv.length && argv[i].startsWith('-')) {
    if (['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--exec-path', '--config-env'].includes(argv[i])) i += 2;
    else i++;
  }
  return { sub: argv[i], args: argv.slice(i + 1) };
}

const ALWAYS_PROTECTED = ['main', 'master'];

function checkGit(argv, trunk) {
  const protectedBranches = trunk ? [...ALWAYS_PROTECTED, trunk] : ALWAYS_PROTECTED;
  const isProtected = (ref) => protectedBranches.includes(ref.replace(/^refs\/heads\//, ''));
  const { sub, args } = gitParts(argv);
  const flags = args.filter((a) => a.startsWith('-'));
  const has = (...names) => flags.some((f) => names.includes(f) || names.some((n) => n.startsWith('--') && f.startsWith(n + '=')));
  const shortHas = (ch) => flags.some((f) => /^-[A-Za-z]+$/.test(f) && f.includes(ch));
  const operands = args.filter((a) => !a.startsWith('-'));

  if (sub === 'add') {
    if (has('-A', '--all', '-u', '--update') || shortHas('A') || shortHas('u')) return 'Tack stages by explicit path — `git add -A`/`-u` would sweep in unrelated files. List the paths.';
    if (operands.some((p) => ['.', ':/', '*', ':'].includes(p) || p === './')) return 'Tack stages by explicit path — `git add .` would sweep in unrelated files. List the paths.';
  }
  if (sub === 'commit' && has('--amend')) return 'Tack never amends commits — make a new commit.';
  if (sub === 'push') {
    if (has('-f', '--force', '--force-with-lease', '--force-if-includes') || shortHas('f') || operands.some((r) => r.startsWith('+'))) return 'Tack never force-pushes.';
    const target = operands.slice(1).map((r) => r.split(':').pop()).find(isProtected);
    if (target) return `Tack never pushes to ${target.replace(/^refs\/heads\//, '')} directly — changes reach it through PRs (/tack:ship).`;
  }
  if (sub === 'reset' && has('--hard')) return 'Tack never hard-resets — revert, or ask the user.';
  if (sub === 'clean' && (has('--force') || shortHas('f'))) return '`git clean -f` deletes untracked work — ask the user.';
  if ((sub === 'checkout' || sub === 'restore') && args.includes('.') && !has('--staged')) return 'Discarding all working-tree changes needs the user — restore specific paths.';
  return null;
}

export function checkBash(command, trunk = null) {
  for (const argv of commands(command)) {
    const reason = path.basename(argv[0] || '') === 'git' ? checkGit(argv, trunk) : null;
    if (reason) return reason;
  }
  return null;
}

// The ROADMAP header's `Trunk: <branch>` line, or null (the trunk is main).
export function readTrunk(roadmap) {
  const m = /^Trunk:\s*`?([^\s`]+)`?\s*$/m.exec(roadmap);
  return m ? m[1] : null;
}

function tackRoot(start) {
  for (let d = path.resolve(start); ; d = path.dirname(d)) {
    if (fs.existsSync(path.join(d, '.tack', 'ROADMAP.md'))) return d;
    if (path.dirname(d) === d) return null;
  }
}

// The whole decision for one PreToolUse event → a denial reason or null.
export function check(input) {
  const root = tackRoot(input.cwd || process.cwd());
  if (!root) return null;
  if (input.tool_name !== 'Bash') return null;
  const trunk = readTrunk(fs.readFileSync(path.join(root, '.tack', 'ROADMAP.md'), 'utf8'));
  return checkBash(String(input.tool_input?.command || ''), trunk);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  let raw = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (c) => (raw += c));
  process.stdin.on('end', () => {
    let reason = null;
    try {
      reason = check(JSON.parse(raw));
    } catch {
      // Malformed input: allow. The guard is a guardrail, not a gate.
    }
    if (reason) {
      process.stderr.write(`tack-guard: ${reason}\n`);
      process.exit(2);
    }
    process.exit(0);
  });
}
