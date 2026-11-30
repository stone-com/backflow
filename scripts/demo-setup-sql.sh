#!/usr/bin/env bash
# Builds one SQL file with every migration plus the demo data (supabase/seed.sql), to paste into a
# brand-new hosted Supabase project's SQL Editor. For a demo/test project only: the seed creates
# owner@lbf.local and tester@lbf.local with the password "password123".
#   scripts/demo-setup-sql.sh > demo-setup.sql
set -euo pipefail
cd "$(dirname "$0")/.."
echo "-- Lacey Backflow demo setup, built $(date -u +%Y-%m-%dT%H:%MZ). Run once in a NEW project's SQL Editor."
echo "begin;"
echo "create extension if not exists pgcrypto with schema extensions;"
echo "set search_path = public, extensions;"
for f in supabase/migrations/*.sql supabase/seed.sql; do
  echo; echo "-- ===== $f ====="; cat "$f"
done
echo; echo "commit;"
