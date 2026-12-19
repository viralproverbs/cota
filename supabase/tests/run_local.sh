#!/usr/bin/env bash
# Throw-away local Postgres: migrate, seed, check, stop. Needs Homebrew postgresql@18 and postgis.
set -euo pipefail
cd "$(dirname "$0")/../.."
export LC_ALL=${LC_ALL:-en_US.UTF-8} LANG=${LANG:-en_US.UTF-8}
PG=${PG_BIN:-/opt/homebrew/opt/postgresql@18/bin}
PORT=${PG_PORT:-54329}
DATA=.pgdata
cleanup() { "$PG/pg_ctl" -D "$DATA" stop -m fast >/dev/null 2>&1 || true; }
trap cleanup EXIT
rm -rf "$DATA"
"$PG/initdb" -D "$DATA" -U postgres --auth=trust -E UTF8 >/dev/null
"$PG/pg_ctl" -D "$DATA" -o "-p $PORT -k /tmp" -l "$DATA/log" start >/dev/null
"$PG/psql" -h /tmp -p "$PORT" -U postgres -qc "create database cota_test;"
URL="postgresql://postgres@/cota_test?host=/tmp&port=$PORT"
if [ ! -f pipeline/out/run.json ]; then
  .venv/bin/cota-run --readings cota-seed/data/gauges/stations_daily.csv --inputs cota-seed/pipeline --out pipeline/out >/dev/null
fi
.venv/bin/python supabase/seed/seed.py --migrate --run-dir pipeline/out --url "$URL"
# a second run must be a no-op for the schema and an upsert for the data (the production workflow is re-runnable)
.venv/bin/python supabase/seed/seed.py --migrate --run-dir pipeline/out --url "$URL" >/dev/null
"$PG/psql" -h /tmp -p "$PORT" -U postgres -d cota_test -v ON_ERROR_STOP=1 -f supabase/tests/check_seed.sql | tee /tmp/cota_db_checks.txt
if grep -q " f$" /tmp/cota_db_checks.txt; then echo "A database check failed"; exit 1; fi
echo "database checks passed"
