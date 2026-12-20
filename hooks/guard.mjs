#!/usr/bin/env node
// tack-guard — PreToolUse hook that turns Tack's "never" rules into denials.
// Active only inside a Tack project (.tack/ROADMAP.md): no broad staging, no
// amend, no skipped git hooks, no force-push, no pushes to main/master or the
// ROADMAP's `Trunk:` branch, nothing that throws away uncommitted or stashed
// work, no phase commit of files the full verify hasn't passed on. A guardrail,
// not a sandbox.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { RUN, lastVerified, list, project, projectRoot, snapshot, upcoming } from './verify.mjs';

const KEYWORDS = new Set(['if', 'then', 'elif', 'else', 'do', 'while', 'until', '!', '{']);
// Commands that run the command after them, with the short options that take a value.
const WRAPPERS = { sudo: 'ughpCT', command: '', builtin: '', env: 'uC', nohup: '', time: 'of', exec: 'a', timeout: 'sk', nice: 'n', xargs: 'IndLPsEa' };
const isShell = (word) => /(^|\/)(ba|z|da|k)?sh$/.test(word || '');
// Stands for the output of a command substitution.
const OUTPUT = '$()';

// Parses shell text into nodes: { argv, subs, op, unsure, aside }.
// - `subs`: the node lists the command runs on the side: `$(…)`, backticks, `(…)`,
//   `sh -c '…'`, `eval`, and a heredoc fed to a shell.
// - `op`: what joins it to the command before: `&&`, `||` or `;` (also a newline
//   and `&`). First commands and those after a pipe have `&&`: they run whenever
//   their parent or the pipe's first command does.
// - `unsure`: its own success doesn't show, as it is negated, piped or in the background.
// - `aside`: the success of its `subs` doesn't decide its own.
// Other heredoc text, comments and redirections are dropped. Reads until `stop`
// (a closing `)` or backtick). Not a full shell parser.
function parse(text, start = 0, stop = null) {
  const nodes = [];
  let node = { argv: [], subs: [] };
  let op = '&&';
  let word = '';
  let inWord = false;
  let skipWord = false; // the next word is a redirection's target
  let heredocs = [];
  let i = start;

  const endWord = () => {
    if (inWord && skipWord) skipWord = false;
    else if (inWord) node.argv.push(word);
    word = '';
    inWord = false;
  };
  const endCmd = (next = ';') => {
    endWord();
    skipWord = false;
    if (node.argv.length || node.subs.length) {
      nodes.push({ ...node, op });
      op = next;
    } else if (next !== ';') op = next;
    node = { argv: [], subs: [] };
  };
  // Runs the nested parser from `from`; leaves `i` on its closing character.
  const nested = (from, close) => {
    const inner = parse(text, from, close);
    node.subs.push(inner.nodes);
    i = inner.end;
  };
  const doubleQuoted = () => {
    for (i++; i < text.length && text[i] !== '"'; i++) {
      if (text[i] === '\\' && i + 1 < text.length) {
        i++;
        if (text[i] !== '\n') word += text[i];
      } else if (text[i] === '$' && text[i + 1] === '(') {
        nested(i + 2, ')');
        word += OUTPUT;
      } else if (text[i] === '`') {
        nested(i + 1, '`');
        word += OUTPUT;
      } else word += text[i];
    }
  };
  const heredocStart = () => {
    i += 2;
    const tabs = text[i] === '-';
    if (tabs) i++;
    while (text[i] === ' ' || text[i] === '\t') i++;
    const m = /^(?:'[^'\n]*'|"[^"\n]*"|\\.|[^\s;&|<>()'"`\\])+/.exec(text.slice(i));
    if (!m) return;
    heredocs.push({ node, tabs, end: m[0].replace(/['"\\]/g, ''), expands: !/['"\\]/.test(m[0]) });
    i += m[0].length - 1;
  };
  // `i` is on the newline that ends the line the heredocs started on.
  const heredocBodies = () => {
    for (const doc of heredocs) {
      const body = [];
      while (i < text.length) {
        const eol = text.indexOf('\n', i + 1);
        const line = text.slice(i + 1, eol === -1 ? text.length : eol);
        i = eol === -1 ? text.length : eol;
        if ((doc.tabs ? line.replace(/^\t+/, '') : line) === doc.end) break;
        body.push(line);
      }
      const argv = unwrap(doc.node.argv);
      if (isShell(argv[0]) && shellScript(argv).stdin) doc.node.subs.push(parse(body.join('\n')).nodes);
      else if (doc.expands) doc.node.subs.push(...parse(`: "${body.join('\n').replace(/"/g, '')}\n"`).nodes.flatMap((n) => n.subs));
    }
    heredocs = [];
  };

  for (; i < text.length; i++) {
    const c = text[i];
    if (c === stop) break;
    if (c === "'") {
      const ansi = word.endsWith('$');
      if (ansi) word = word.slice(0, -1);
      for (i++; i < text.length && text[i] !== "'"; i++) {
        if (ansi && text[i] === '\\') i++;
        word += text[i] ?? '';
      }
      inWord = true;
    } else if (c === '"') {
      inWord = true;
      doubleQuoted();
    } else if (c === '\\') {
      i++;
      if (i < text.length && text[i] !== '\n') {
        word += text[i];
        inWord = true;
      }
    } else if (c === '#' && !inWord) {
      while (i + 1 < text.length && text[i + 1] !== '\n') i++;
    } else if (c === '\n') {
      endCmd();
      if (heredocs.length) {
        heredocBodies();
        i--; // the closing line's own newline is read next
        if (i + 1 >= text.length) break;
      }
    } else if (c === ';' || c === '|' || c === ')' || (c === '&' && text[i + 1] !== '>')) {
      const joined = c !== ';' && c !== ')' && text[i + 1] === c;
      const alone = !joined && (c === '|' || c === '&');
      if (joined) i++;
      // A pipe's next command runs whenever the one before it does.
      endCmd(joined ? c + c : alone && c === '|' ? '&&' : ';');
      if (alone && nodes.length) nodes.at(-1).unsure = true;
      if (alone && c === '|') node.unsure = true;
    } else if (c === '(') {
      const output = word.endsWith('$');
      if (!output) endWord();
      nested(i + 1, ')');
      if (output) word = word.slice(0, -1) + OUTPUT;
      else endCmd();
    } else if (c === '`') {
      nested(i + 1, '`');
      word += OUTPUT;
      inWord = true;
    } else if (c === '<' || c === '>' || c === '&') {
      if (/^\d+$/.test(word)) {
        word = '';
        inWord = false;
      }
      endWord();
      if (c === '<' && text.startsWith('<<', i) && text[i + 2] !== '<') heredocStart();
      else if (c !== '&' && text[i + 1] === '(') {
        nested(i + 2, ')');
        word = OUTPUT;
        inWord = true;
      } else {
        while (/[<>&|]/.test(text[i + 1] ?? '')) i++;
        skipWord = true;
      }
    } else if (c === ' ' || c === '\t' || c === '\r') {
      endWord();
    } else {
      word += c;
      inWord = true;
    }
  }
  endCmd();
  return { nodes: nodes.map(expand), end: i };
}

// Unwraps prefixes and adds the commands a `sh -c` or `eval` runs.
function expand({ argv: raw, subs, op, unsure }) {
  const argv = unwrap(raw);
  const node = (script) => ({
    argv,
    op,
    subs: script === undefined ? subs : [...subs, parse(script).nodes],
    // Only a lone `(…)`, `sh -c` or `eval` passes on how its commands ended.
    aside: subs.length > 0 && (raw.length > 0 || script !== undefined),
    unsure: unsure || raw.includes('!'),
  });
  if (isShell(argv[0])) return node(shellScript(argv).script);
  return node(argv[0] === 'eval' ? argv.slice(1).join(' ') : undefined);
}

// Drops env assignments, keywords and transparent prefixes: `then FOO=1 sudo -u x git …` → `git …`.
function unwrap(argv) {
  let i = 0;
  while (i < argv.length) {
    const name = path.basename(argv[i]);
    if (/^[A-Za-z_][A-Za-z0-9_]*\+?=/.test(argv[i]) || KEYWORDS.has(argv[i])) i++;
    else if (argv[i] === 'function') i += 2;
    else if (Object.hasOwn(WRAPPERS, name)) {
      for (i++; argv[i]?.startsWith('-'); i++) {
        if (/^-[A-Za-z]$/.test(argv[i]) && WRAPPERS[name].includes(argv[i][1])) i++;
      }
      if (name === 'timeout') i++;
    } else break;
  }
  return argv.slice(i);
}

// What a shell argv runs: `-c` text as `script`, its standard input, or a file (neither).
function shellScript(argv) {
  let command = false;
  for (let i = 1; i < argv.length; i++) {
    if (/^[-+][A-Za-z]+$/.test(argv[i])) {
      if (argv[i][0] === '-' && argv[i].includes('c')) command = true;
      if (/[oO]/.test(argv[i])) i++;
    } else if (['--rcfile', '--init-file'].includes(argv[i])) i++;
    else if (!argv[i].startsWith('--')) return command ? { script: argv[i] } : {};
  }
  return { stdin: !command };
}

const flatten = (nodes) => nodes.flatMap(({ argv, subs }) => [...(argv.length ? [argv] : []), ...subs.flatMap(flatten)]);

// The simple commands (argv arrays) a shell command line runs.
export function commands(line) {
  return flatten(parse(line).nodes);
}

// For a git argv: the subcommand, its args, the `-C` directories and the `-c` settings.
function gitParts(argv) {
  const dirs = [];
  const settings = [];
  let i = 1;
  while (i < argv.length && argv[i].startsWith('-')) {
    if (argv[i] === '-C') dirs.push(argv[i + 1] ?? '');
    if (argv[i] === '-c') settings.push(argv[i + 1] ?? '');
    if (['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--exec-path', '--config-env'].includes(argv[i])) i += 2;
    else i++;
  }
  return { sub: argv[i], args: argv.slice(i + 1), dirs, settings };
}

// Options that take a value, by subcommand: short ones as letters, then long names.
// `attached` letters take one only in the same word (`-Skey`).
const VALUES = {
  commit: { short: 'mFCct', attached: 'Su', long: ['--message', '--file', '--author', '--date', '--reuse-message', '--reedit-message', '--template', '--fixup', '--squash', '--cleanup', '--trailer', '--pathspec-from-file'] },
  push: { short: 'o', long: ['--push-option', '--repo', '--receive-pack', '--exec'] },
  merge: { short: 'mFsX', attached: 'S', long: ['--message', '--file', '--strategy', '--strategy-option', '--into-name', '--cleanup'] },
  checkout: { short: 'bB', long: ['--orphan', '--conflict', '--pathspec-from-file'] },
  switch: { short: 'cC', long: ['--create', '--force-create', '--orphan', '--conflict'] },
  restore: { short: 's', long: ['--source', '--conflict', '--pathspec-from-file'] },
  clean: { short: 'e', long: ['--exclude'] },
};

// Splits args into options and operands. `has('f', '--force')` knows clusters
// (`-df`) and the prefixes git accepts (`--forc`, `--am`).
function options(sub, args) {
  const { short = '', attached = '', long = [] } = VALUES[sub] ?? {};
  const letters = new Map();
  const names = new Map();
  const operands = [];
  const messages = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--') {
      operands.push(...args.slice(i + 1));
      break;
    }
    if (a.startsWith('--')) {
      const name = a.split('=')[0];
      const takes = !a.includes('=') && long.some((l) => l === name || (name.length > 3 && l.startsWith(name)));
      names.set(name, takes ? args[++i] : a.slice(name.length + 1));
      if (name.length > 3 && '--message'.startsWith(name)) messages.push(names.get(name));
    } else if (/^-./.test(a)) {
      for (let j = 1; j < a.length; j++) {
        const takes = short.includes(a[j]);
        const rest = a.slice(j + 1);
        letters.set(a[j], takes ? rest || args[++i] : rest);
        if (a[j] === 'm') messages.push(letters.get('m'));
        if (takes || attached.includes(a[j])) break;
      }
    } else operands.push(a);
  }
  const named = (n) => [...names.keys()].find((name) => name === n || (name.length > 2 && n.startsWith(name)));
  return {
    operands,
    messages,
    has: (...flags) => flags.some((f) => (f.startsWith('--') ? named(f) !== undefined : letters.has(f))),
    value: (...flags) => flags.map((f) => (f.startsWith('--') ? names.get(named(f)) : letters.get(f))).find((v) => v !== undefined),
  };
}

// A pathspec for the whole tree: `.`, `./`, `..`, `*`, `:/`, `:/*`, `:(top)`.
const wholeTree = (p) => /^\.{1,2}(\/+\.{1,2})*\/*\*?$|^\*{1,2}$|^:$|^:(\/|\(top\))(\.|\*{1,2})?$/.test(p);

const ALWAYS_PROTECTED = ['main', 'master'];
const branchName = (ref) => ref.replace(/^(refs\/)?heads\//, '');

// Whether a command substitution prints the current branch.
const printsBranch = (subs) =>
  subs.flatMap(flatten).some((argv) => {
    if (path.basename(argv[0]) !== 'git') return false;
    const { sub, args } = gitParts(argv);
    return (sub === 'branch' && args.includes('--show-current')) || (sub === 'rev-parse' && args.includes('--abbrev-ref')) || sub === 'symbolic-ref';
  });

// The branches a push writes to, or a reason it can't be allowed at all.
function pushTargets(opts, { current, destination, subs, isProtected }) {
  const refs = opts.operands.slice(1);
  if (refs.length === 0) return opts.has('--tags') || opts.has('d', '--delete') ? [] : destination();
  return refs.flatMap((ref) => {
    const target = ref.slice(ref.lastIndexOf(':') + 1);
    if (target === '' || target.includes('*')) {
      const matches = new RegExp(`^${target.split('*').map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`);
      return ref === ':' ? ALWAYS_PROTECTED : isProtected.names.filter((b) => matches.test(`refs/heads/${b}`));
    }
    if (target === 'HEAD' || target === '@' || (target === OUTPUT && printsBranch(subs))) return current();
    return [branchName(target)];
  });
}

function checkGit({ sub, args, settings }, trunk, context) {
  const names = trunk ? [...ALWAYS_PROTECTED, trunk] : ALWAYS_PROTECTED;
  const isProtected = Object.assign((branch) => names.includes(branch), { names });
  const opts = options(sub, args);
  const { operands, has } = opts;

  if ((sub === 'add' || sub === 'stage') && !has('n', '--dry-run')) {
    if (has('A', '--all', 'u', '--update')) return 'Tack stages by explicit path — `git add -A`/`-u` would sweep in unrelated files. List the paths.';
    if (operands.some(wholeTree)) return 'Tack stages by explicit path — `git add .` would sweep in unrelated files. List the paths.';
  }
  if (sub === 'commit') {
    if (has('--amend')) return 'Tack never amends commits — make a new commit.';
    if (has('a', '--all') || operands.some(wholeTree)) return 'Tack stages by explicit path — `git commit -a` would sweep in unrelated files. `git add` the paths, then commit.';
  }
  if (has('--no-verify') || (sub === 'commit' && has('n')) || (['commit', 'push', 'merge'].includes(sub) && settings.some((s) => /^core\.hookspath=/i.test(s)))) {
    return 'Tack never skips git hooks — fix what the hook reports, or ask the user.';
  }
  if (sub === 'push') {
    if (has('f', '--force', '--force-with-lease', '--force-if-includes') || operands.some((r) => r.startsWith('+'))) return 'Tack never force-pushes.';
    if (has('--all', '--branches', '--mirror')) return 'Tack pushes one branch at a time — `--all` and `--mirror` reach the trunk too. Name the branch.';
    const target = pushTargets(opts, { ...context, isProtected }).find(isProtected);
    if (target) return `Tack never pushes to ${target} directly — changes reach it through PRs (/tack:ship).${context.current().length > 1 ? ' A branch switch earlier in this command might fail: join every command from it to the push with `&&`, or name the branch.' : ''}`;
  }
  if (sub === 'reset' && has('--hard')) return 'Tack never hard-resets — revert, or ask the user.';
  if (sub === 'clean' && has('f', '--force') && !has('n', '--dry-run')) return '`git clean -f` deletes untracked work — ask the user.';
  if (sub === 'stash' && ['drop', 'clear'].includes(operands[0])) return `\`git stash ${operands[0]}\` deletes stashed work — ask the user.`;
  if ((sub === 'checkout' && has('f', '--force')) || (sub === 'switch' && has('f', '--force', '--discard-changes'))) return 'A forced switch throws away uncommitted changes — commit or stash them, or ask the user.';
  const discards = sub === 'checkout' || (sub === 'restore' && (!has('S', '--staged') || has('W', '--worktree')));
  if (discards && operands.some(wholeTree)) return 'Discarding all working-tree changes needs the user — restore specific paths.';
  return null;
}

const PHASE = /^\s*[a-z]+\(\d{3,}\)!?:/;

// Whether a commit is a phase's: its subject starts `type(NNN):`. A subject the
// argv doesn't hold is looked for in the command: the first line of a heredoc,
// or the start of a quoted string.
function isPhaseCommit({ messages, value }, dir, text) {
  const file = value('F', '--file');
  if (!messages.length && !file) return false;
  if (messages.length && !/^\s*([a-z]+\()?[$`]/.test(messages[0])) return PHASE.test(messages[0]);
  const at = file && path.resolve(dir, file);
  if (at && fs.existsSync(at) && fs.statSync(at).isFile()) {
    const name = file.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (!new RegExp(`(>\\|?|\\btee\\b[^\\n;|&]*)\\s*["']?${name}`).test(text)) return PHASE.test(fs.readFileSync(at, 'utf8'));
  }
  const subjects = [];
  const rest = text.replace(/<<-?[ \t]*(["']?)\\?(\w+)\1([^\n]*)\n([\s\S]*?)\n[ \t]*\2(?![^\s)"'`;])/g, (_, q, end, tail, body) => {
    subjects.push(body);
    return tail;
  });
  return subjects.some((s) => PHASE.test(s)) || /["'][ \t]*[a-z]+\(\d{3,}\)!?:/.test(rest);
}

// The paths an add, rm, mv or commit names, for `upcoming`.
function named(sub, { operands, has }, dir) {
  const unsure = has('--pathspec-from-file') || operands.some((p) => /[$`{]|^~/.test(p));
  return { sub, dir, operands, unsure, include: has('i', '--include') };
}

// A reason to refuse a phase commit: the full verify never passed, or the
// commit would take a file that isn't as the verify saw it.
function unverified(found, staging, commit) {
  const going = upcoming(found.tree, staging, commit, 3000);
  if (!going) return null;
  const again = `Run the full verify in its own command, \`${RUN}\`, then commit.`;
  const record = lastVerified(found);
  if (!record) return `No passing full verify is recorded for this phase. ${again}`;
  const first = 'To delete or rename a file, do that first, in its own command.';
  if (staging.some(({ sub, unsure }) => unsure && (sub === 'rm' || sub === 'mv'))) return `Can't tell which files this deletes or renames before the commit. ${first} ${again}`;
  const stale = [...new Set(going.filter(([f, entry]) => entry !== record.files[f]).map(([f]) => f))].sort();
  if (!stale.length) return null;
  const now = snapshot(found.tree, 3000) ?? {};
  const edited = stale.filter((f) => now[f] !== record.files[f]);
  if (edited.length) return `Changed since the last full verify: ${list(edited)}. ${again} If a file changed after the user approved the diff, show them that change first.`;
  return `The commit would take something other than the verified files on disk: ${list(stale)}. Stage them as they are on disk. ${first} ${again}`;
}

// A git query's output, or null when it fails.
function git(dir, ...args) {
  try {
    return execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 2000 }).trim() || null;
  } catch {
    return null;
  }
}

// Where `cd` or `-C` leads, or `from` when that can't be told.
function enter(from, to) {
  const dir = path.resolve(from, to.replace(/^~(?=\/|$)/, os.homedir()));
  return to !== '' && fs.existsSync(dir) ? dir : from;
}

// The branch a checkout or switch leaves checked out, or undefined if it stays.
// `previous` is what `-` goes back to.
function switchedTo(sub, args, dir, previous) {
  const { operands, value, has } = options(sub, args);
  const created = sub === 'checkout' ? value('b', 'B', '--orphan') : value('c', 'C', '--create', '--force-create', '--orphan');
  if (created) return created;
  if (operands.length !== 1 || args.includes('--')) return undefined;
  const [name] = operands;
  if (name === '-') return previous ?? git(dir, 'rev-parse', '--abbrev-ref', '@{-1}') ?? undefined;
  if (has('t', '--track')) return name.replace(/^(refs\/remotes\/)?[^/]+\//, '');
  const exists = ['refs/heads/', 'refs/remotes/origin/'].some((at) => git(dir, 'rev-parse', '--verify', '--quiet', at + name));
  return ALWAYS_PROTECTED.includes(name) || exists ? name : undefined;
}

// What a command may find checked out: `ok` if every command before it in its
// `&&` chain worked, `all` whatever failed. Any other operator falls back to `all`.
function trackHeads(heads, op) {
  const earlier = new Map([...heads].map(([at, head]) => [at, head.ok]));
  if (op !== '&&') for (const head of heads.values()) head.ok = head.all;
  const before = new Map([...heads].map(([at, head]) => [at, { head, ok: head.ok }]));
  return {
    get: (at, onDisk) => heads.get(at)?.ok ?? new Set([onDisk]),
    previous: (at) => heads.get(at)?.previous,
    switch(at, onDisk, branch) {
      const { ok, all } = heads.get(at) ?? { ok: new Set([onDisk]), all: new Set([onDisk]) };
      heads.set(at, { ok: new Set([branch]), all: new Set([...all, branch]), previous: [...ok].at(-1) });
    },
    // Doubt falls on the switches this command made, never on an earlier one.
    settle(doubt) {
      for (const [at, head] of heads) {
        if (before.get(at)?.head === head) head.ok = before.get(at).ok;
        else if (doubt) head.ok = head.all;
      }
    },
    // After `a || b`, either one may be what worked.
    end(doubt) {
      this.settle(doubt);
      if (op === '||') for (const [at, head] of heads) head.ok = new Set([...(earlier.get(at) ?? head.all), ...head.ok]);
    },
  };
}

// Walks the commands in order. `cd` lasts as long as its shell; a branch switch
// belongs to the checkout, so `state.heads` (by git dir) is shared by all, and so
// is `state.staging`. `state.text` is the whole command.
// `trunkAt(dir)` gives the project's trunk, null for none set, undefined outside a project.
function walk(nodes, state, trunkAt) {
  for (const { argv, subs, op, unsure, aside } of nodes) {
    const heads = trackHeads(state.heads, op);
    for (const inner of subs) {
      const reason = walk(inner, { ...state }, trunkAt);
      if (reason) return reason;
    }
    heads.settle(unsure || aside);
    if (argv[0] === 'cd') state.dir = enter(state.dir, argv.slice(1).find((a) => !/^-./.test(a)) ?? os.homedir());
    if (path.basename(argv[0] || '') === 'git') {
      const parts = gitParts(argv);
      const dir = parts.dirs.reduce(enter, state.dir);
      const trunk = trunkAt(dir);
      const checkout = () => git(dir, 'rev-parse', '--absolute-git-dir') ?? dir;
      const onDisk = () => git(dir, 'symbolic-ref', '--short', 'HEAD') ?? undefined;
      const current = () => [...heads.get(checkout(), onDisk())].filter(Boolean);
      const destination = () => {
        const branches = current();
        const upstream = branches.includes(onDisk()) && git(dir, 'rev-parse', '--abbrev-ref', '@{push}')?.replace(/^[^/]+\//, '');
        return upstream ? [...branches, upstream] : branches;
      };
      const reason = trunk === undefined ? null : checkGit(parts, trunk, { current, destination, subs });
      if (reason) return reason;
      const opts = options(parts.sub, parts.args);
      if (['add', 'stage', 'rm', 'mv'].includes(parts.sub) && !opts.has('n', '--dry-run')) state.staging.push(named(parts.sub, opts, dir));
      if (parts.sub === 'commit' && state.text !== undefined && isPhaseCommit(opts, dir, state.text)) {
        const found = project(dir);
        const stale = found && unverified(found, state.staging, named('commit', opts, dir));
        if (stale) return stale;
      }
      if (parts.sub === 'checkout' || parts.sub === 'switch') {
        const at = checkout();
        const branch = switchedTo(parts.sub, parts.args, dir, heads.previous(at));
        if (branch) heads.switch(at, onDisk(), branch);
      }
    }
    heads.end(unsure);
  }
  return null;
}

export function checkBash(command, trunk = null, cwd = process.cwd()) {
  return walk(parse(command).nodes, { dir: cwd, heads: new Map(), staging: [] }, () => trunk);
}

// The ROADMAP header's `Trunk: <branch>` line, or null (the trunk is main).
export function readTrunk(roadmap) {
  const m = /^Trunk:\s*`?([^\s`]+)`?\s*$/m.exec(roadmap);
  return m ? m[1] : null;
}

// The trunk of the Tack project `start` is in, or undefined outside one.
function projectTrunk(start) {
  const root = projectRoot(start);
  return root && readTrunk(fs.readFileSync(path.join(root, '.tack', 'ROADMAP.md'), 'utf8'));
}

// The whole decision for one PreToolUse event → a denial reason or null.
export function check(input) {
  if (input.tool_name !== 'Bash') return null;
  const cwd = input.cwd || process.cwd();
  // A command that leaves the project for a directory outside any stays guarded.
  const home = projectTrunk(cwd);
  const trunkAt = (dir) => {
    const trunk = projectTrunk(dir);
    return trunk === undefined ? home : trunk;
  };
  const text = String(input.tool_input?.command || '');
  return walk(parse(text).nodes, { dir: cwd, heads: new Map(), staging: [], text }, trunkAt);
}

// Node resolves links in import.meta.url but not in argv.
if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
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
