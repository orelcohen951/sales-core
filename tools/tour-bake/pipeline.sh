#!/usr/bin/env bash
# One plan spec -> the files the app's realistic tour viewer loads (used by .github/workflows/tour-bake.yml).
#   PY=<python with bpy, shapely, pyoidn> tools/tour-bake/pipeline.sh <spec.json> <assets_dir> <out_dir>
# out_dir gets: apartment.glb (quantized, no Draco/meshopt: the app's CSP has no WebAssembly),
#               lm_arch.webp lm_ceil.webp lm_furn.webp sky.jpg meta.json
# Exit 3 = the furniture audit found a problem (meta.json "check" not empty): nothing is published.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"; PY="${PY:-python3}"
SPEC="$1"; ASSETS="$2"; OUT="$3"; W="$(mktemp -d)"; mkdir -p "$OUT"
AR="${TOUR_AR:-1536}"; FR="${TOUR_FR:-1536}"; SPP="${TOUR_SPP:-96}"; FSPP="${TOUR_FSPP:-64}"
export TOUR_TRI_CAP="${TOUR_TRI_CAP:-3500}"
LMS="${TOUR_LM_SCALE:-6}"   # lightmap PNG = irradiance / LMS (lit walls reach ~4.5, so 4 clipped them); the viewer reads meta.lm_scale
"$PY" "$here/build_tour.py" -- "$SPEC" "$ASSETS" "$W/scene.blend" "$W/meta.json"
if ! "$PY" -c "import json,sys; c=json.load(open(sys.argv[1])).get('check') or []; [print('CHECK:', x) for x in c]; sys.exit(1 if c else 0)" "$W/meta.json"; then
  cp "$W/meta.json" "$OUT/meta.json"; exit 3
fi
"$PY" "$here/bake_tour.py" -- "$W/scene.blend" "$W/bk" "$AR" "$FR" "$SPP" "$FSPP"
for n in arch ceil furn; do
  "$PY" "$here/lm2png.py" "$W/bk/lm_$n.npy" "$W/bk/lm_$n.png" "$LMS" denoise
  "$PY" -c "import sys; from PIL import Image; Image.open(sys.argv[1]).save(sys.argv[2], quality=90, method=6)" "$W/bk/lm_$n.png" "$OUT/lm_$n.webp"
done
"$PY" "$here/sky.py" -- "$ASSETS" "$OUT/sky.jpg"
GT="${GLTF_TRANSFORM:-npx -y @gltf-transform/cli@4.5.1}"
$GT resize "$W/bk/apartment.glb" "$W/a.glb" --width 1024 --height 1024
$GT webp "$W/a.glb" "$W/b.glb" --quality 80
$GT quantize "$W/b.glb" "$OUT/apartment.glb"
"$PY" -c "import json,sys; m=json.load(open(sys.argv[1])); m['lm_scale']=float(sys.argv[3]); json.dump(m,open(sys.argv[2],'w'),ensure_ascii=False)" "$W/meta.json" "$OUT/meta.json" "$LMS"
ls -la "$OUT"
