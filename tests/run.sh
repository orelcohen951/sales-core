#!/bin/sh
# Full local test: build both example businesses, run SQL tests, config tests and web tests.
set -e
cd "$(dirname "$0")/.."
for b in example-clinic example-realestate; do node tools/new-business.mjs local businesses/$b.json 2>&1 | grep -v NOTICE; done
psql -X -q -d salescore_example_clinic -f tests/sql/core_tests.sql 2>&1 | grep -E "passed|FAIL|ERROR" 
psql -X -q -d salescore_example_realestate -f tests/sql/generic_tests.sql 2>&1 | grep -E "passed|FAIL|ERROR"
node --test tests/node/*.test.mjs
node web/build.mjs --demo businesses/example-clinic.json --out web/dist/demo-clinic
node tests/ui/smoke.mjs web/dist/demo-clinic build/shots
