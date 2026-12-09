#!/usr/bin/env bash
set -euo pipefail

# Use only the CLI stack created for this verification job.
container=supabase_db_gnosis-lh
target=gnosis_restore_rehearsal
evidence=test-results/restore
mkdir -p "$evidence"
work=$(mktemp -d)
created=false
cleanup() {
  if $created; then
    docker exec "$container" dropdb --username postgres --if-exists "$target" >/dev/null 2>&1 || true
  fi
  rm -f "$work/database.dump" "$work/before.json" "$work/after.json"
  rmdir "$work"
}

audit() {
  docker exec -i "$container" psql --username postgres --dbname "$1" --no-psqlrc \
    --quiet --tuples-only --no-align --set ON_ERROR_STOP=1 < scripts/release-audit.sql
}

trap cleanup EXIT
audit postgres > "$work/before.json"
docker exec "$container" createdb --username postgres --template template0 "$target"
created=true

dump_started=$(date +%s%3N)
docker exec "$container" pg_dump --username postgres --dbname postgres --format custom > "$work/database.dump"
dump_finished=$(date +%s%3N)
# Match the managed Supabase object owners in this isolated cluster.
docker exec -i "$container" pg_restore --username supabase_admin --dbname "$target" --exit-on-error < "$work/database.dump"
restore_finished=$(date +%s%3N)
audit "$target" > "$work/after.json"
cmp "$work/before.json" "$work/after.json"

jq --argjson dump "$((dump_finished - dump_started))" \
  --argjson restore "$((restore_finished - dump_finished))" \
  '{dataset: "synthetic", dump_ms: $dump, restore_ms: $restore, before_and_after_match: true, checks: .}' \
  "$work/after.json" | tee "$evidence/rehearsal.json"
