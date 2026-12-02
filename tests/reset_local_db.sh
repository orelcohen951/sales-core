#!/bin/sh
# Rebuild the local test database (Supabase emulation + all migrations + sample data). Run as root.
set -e
cd "$(dirname "$0")/.."
su postgres -c "psql -qc 'drop database if exists myside_test' -c 'create database myside_test'"
for f in tests/00_supabase_shim.sql $(ls supabase/migrations/*.sql | grep -v 0007_) tests/01_seed_sample.sql; do
  su postgres -c "psql -q -X -v ON_ERROR_STOP=1 -d myside_test -f $f" >/dev/null || { echo "FAILED $f"; exit 1; }
done
echo "local db ready"
