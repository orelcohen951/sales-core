#!/bin/sh
# Rebuild a local test database: Supabase shim + all migrations (+ optional seed file). Needs local Postgres.
set -e
cd "$(dirname "$0")/.."
DB=${DB:-salescore_test}
PSQL="psql -q -X -v ON_ERROR_STOP=1"
run() { if [ "$(id -u)" = 0 ]; then su postgres -c "$PSQL -d $DB -f $1" >/dev/null; else $PSQL -d $DB -f "$1" >/dev/null; fi; }
if [ "$(id -u)" = 0 ]; then su postgres -c "psql -qc 'drop database if exists $DB' -c 'create database $DB'" ; else psql -qc "drop database if exists $DB" -c "create database $DB"; fi
for f in tests/00_shim.sql supabase/migrations/*.sql "$@"; do
  run "$f" || { echo "FAILED $f"; exit 1; }
done
echo "local db $DB ready"
