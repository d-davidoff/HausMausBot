#!/usr/bin/env bash
set -euo pipefail

if [ ! -d node_modules ]; then
  pnpm install --frozen-lockfile
fi

BASE_REF="${FACTORY_BASE_REF:-main}"

pnpm lint
pnpm typecheck

CHANGED_TESTS=()
while IFS= read -r file; do
  if [ -n "$file" ] && [ -f "$file" ]; then
    CHANGED_TESTS+=("$file")
  fi
done < <(
  {
    git diff --name-only "$BASE_REF"...HEAD
    git diff --name-only
    git diff --name-only --cached
    git ls-files --others --exclude-standard
  } | grep -E '\.test\.(ts|mjs)$' | sort -u
)

if [ "${#CHANGED_TESTS[@]}" -gt 0 ]; then
  pnpm exec vitest run "${CHANGED_TESTS[@]}"
else
  echo "No changed test files; skipping vitest."
fi
