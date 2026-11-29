#!/usr/bin/env bash
# Apply all migrations to a fresh database on plain Postgres and run the SQL tests.
# Usage: PGHOST=/tmp PGPORT=54329 PGUSER=postgres scripts/db-test.sh
set -euo pipefail
DB="${DB_TEST_NAME:-lbf_test}"
cd "$(dirname "$0")/.."
dropdb --if-exists "$DB" >/dev/null
createdb "$DB"
run() { psql -X -q -v ON_ERROR_STOP=1 -d "$DB" -f "$1" >/dev/null; }
run supabase/tests/00_supabase_shim.sql
for f in supabase/migrations/*.sql; do echo "migrate  $(basename "$f")"; run "$f"; done
for f in supabase/tests/[1-9]*.sql; do echo "test     $(basename "$f")"; psql -X -q -v ON_ERROR_STOP=1 -d "$DB" -f "$f" -o /dev/null; done
echo "all database tests passed"
