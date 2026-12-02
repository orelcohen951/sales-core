#!/usr/bin/env bash
# Builds every test plan and fails if any furniture overlaps, blocks a door, leaves its room,
# or cuts off an entrance (the audit build_tour.py writes into meta.json "check").
#   PY=<python with bpy+shapely> ASSETS=<assets dir> tools/tour-bake/test/check_layouts.sh
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"; out="${OUT:-$(mktemp -d)}"; mkdir -p "$out"; fail=0
for spec in "$here"/spec_*.json; do
  n="$(basename "$spec" .json)"
  "$PY" "$here/../build_tour.py" -- "$spec" "$ASSETS" "$out/$n.blend" "$out/$n.json" > "$out/$n.log" 2>&1 || { echo "$n: build failed"; tail -20 "$out/$n.log"; fail=1; continue; }
  res="$(python3 -c "import json,sys; m=json.load(open(sys.argv[1])); print(len(m['check'])); [print('  -', c) for c in m['check']]" "$out/$n.json")"
  if [ "$(echo "$res" | head -1)" != "0" ]; then echo "$n: FAIL"; echo "$res" | tail -n +2; fail=1; else echo "$n: layout ok"; fi
  # no two visible faces of different objects in the same plane (they render as black streaks)
  if "$PY" "$here/coplanar.py" -- "$out/$n.blend" "$out/$n.json" 2>&1 | grep -q COPLANAR_OK; then echo "$n: surfaces ok"; else echo "$n: FAIL coplanar faces"; "$PY" "$here/coplanar.py" -- "$out/$n.blend" "$out/$n.json" 2>&1 | grep '^COPLANAR (' | head -10; fail=1; fi
done
# the audit itself must catch a chair pushed into the sofa and a plant in a door swing
TOUR_SELFTEST=1 "$PY" "$here/../build_tour.py" -- "$here/spec_r4.json" "$ASSETS" "$out/self.blend" "$out/self.json" > "$out/self.log" 2>&1
if python3 -c "import json,sys; c=json.load(open(sys.argv[1]))['check']; sys.exit(0 if any('selftest chair' in x for x in c) and any('selftest plant' in x for x in c) else 1)" "$out/self.json"; then
  echo "selftest: audit catches overlaps: ok"; else echo "selftest: FAIL (audit missed the planted overlap)"; fail=1; fi
exit $fail
