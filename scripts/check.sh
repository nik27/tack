#!/usr/bin/env bash
# Static checks for the Tack plugin. Usage: scripts/check.sh [repo-root]
# Exits non-zero on any failure; prints one line per problem.
set -uo pipefail

root="${1:-$(cd "$(dirname "$0")/.." && pwd)}"
cd "$root" || exit 2
fail=0
err() { echo "FAIL: $*"; fail=1; }

# 1. Manifests, skills and agents pass Claude Code's own validator.
if command -v claude >/dev/null 2>&1; then
  claude plugin validate --strict . >/dev/null 2>&1 || err "claude plugin validate --strict . (marketplace)"
  claude plugin validate --strict .claude-plugin/plugin.json >/dev/null 2>&1 || err "claude plugin validate --strict (plugin manifest)"
else
  echo "skip: claude CLI not found — manifest validation not run"
fi

# Frontmatter value of key $2 in file $1 (first block only).
fm() { awk -v k="$2" 'NR==1&&$0=="---"{f=1;next} f&&$0=="---"{exit} f&&index($0,k": ")==1{sub(k": *","");print;exit}' "$1"; }

# 2. Skill frontmatter: name matches directory, description present, no
#    underscore keys (Claude Code ignores user_invocable and friends silently).
for skill in skills/*/SKILL.md; do
  dir=$(basename "$(dirname "$skill")")
  [ "$(fm "$skill" name)" = "$dir" ] || err "$skill: name is not '$dir'"
  [ -n "$(fm "$skill" description)" ] || err "$skill: missing description"
  awk 'NR==1{next} $0=="---"{exit} /^[a-z]+_[a-z_]+:/{print}' "$skill" | grep -v '^when_to_use:' | while read -r line; do
    echo "FAIL: $skill: unrecognized underscore key '${line%%:*}' (Claude Code uses hyphens)"
  done | grep . && fail=1
done

# 3. Agent frontmatter: name matches file name.
for agent in agents/*.md; do
  [ "$(fm "$agent" name)" = "$(basename "$agent" .md)" ] || err "$agent: name does not match file name"
done

# 4. Every agent the skills name (`tack:<agent>`) exists in agents/, and every
#    command they name (`/tack:<skill>`) exists in skills/.
for name in $(grep -ohE '`tack:[a-z-]+`' skills/*/SKILL.md | tr -d '`' | sed 's/^tack://' | sort -u); do
  [ -f "agents/$name.md" ] || err "skills reference agent 'tack:$name' but agents/$name.md does not exist"
done
for name in $(grep -ohE '/tack:[a-z-]+' skills/*/SKILL.md skills/*/references/*.md agents/*.md README.md | sed 's#^/tack:##' | sort -u); do
  [ -f "skills/$name/SKILL.md" ] || err "command '/tack:$name' has no skills/$name/SKILL.md"
done

# 5. Relative markdown links in skills and agents resolve.
for f in skills/*/SKILL.md skills/*/references/*.md agents/*.md README.md; do
  grep -oE '\]\([^)#:]+\)' "$f" | sed -E 's/^\]\((.*)\)$/\1/' | while read -r link; do
    [ -e "$(dirname "$f")/$link" ] || echo "FAIL: $f: broken link $link"
  done | grep . && fail=1
done

# 6. Project specifics live in each project's ROADMAP header, never in the
#    skills. The names to keep out are listed in the untracked .private-names
#    (one regex per line), so the list itself never lands in the repo.
if [ -s .private-names ]; then
  if grep -rnIiE -f .private-names skills agents README.md CHANGELOG.md; then
    err "project-specific names in skills/agents/docs (move them to the project's ROADMAP header)"
  fi
else
  echo "skip: no .private-names — project-name check not run"
fi

# 7. Guard-hook unit tests.
if command -v node >/dev/null 2>&1; then
  node --test hooks/guard.test.mjs >/dev/null 2>&1 || err "guard tests (node --test hooks/guard.test.mjs)"
else
  echo "skip: node not found — guard tests not run"
fi

[ "$fail" -eq 0 ] && echo "ok: all checks passed"
exit "$fail"
