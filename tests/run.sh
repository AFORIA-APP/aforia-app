#!/usr/bin/env bash
# Corre todas las pruebas: primero las unitarias (rápidas), luego las de punta a punta.
set -euo pipefail
cd "$(dirname "$0")/.."
shopt -s nullglob
unit=(tests/unit/*.test.mjs); e2e=(tests/e2e/*.test.mjs)
if ((${#unit[@]})); then node --test --test-concurrency=1 "${unit[@]}"; fi
npx deno test --quiet supabase/functions/aforia-boletas/nucleo.test.ts supabase/functions/aforia-mesa/nucleo.test.ts
if ((${#e2e[@]})); then node --test --test-concurrency=1 "${e2e[@]}"; fi
