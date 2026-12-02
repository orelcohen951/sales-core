# tour-bake: realistic apartment tour from a plan

Turns the plan analysis the app already makes for the 3D tour (`pjAnalyze`) into a Blender scene with real
furniture, bakes the lighting with Cycles, and exports a GLB + lightmaps for a web viewer.

1. `fetch_assets.py <assets>` downloads the free CC0 Poly Haven models, textures and sky.
2. `build_tour.py -- spec.json <assets> scene.blend meta.json` builds walls, doors, windows and furniture.
   Every furniture item is measured from its real mesh. An item is dropped if it overlaps another item,
   blocks a door swing or the space in front of an opening, or leaves its room. After furnishing, every room must keep
   a 50 cm walkway between all its entrances (optional items are removed until it does). The camera route is
   found on the walkable floor (40 cm from furniture where possible). `meta.json` holds the route, the rooms,
   the list of skipped items and `check` (the final audit; it must be empty).
3. `bake_tour.py -- scene.blend <out>` bakes lightmaps and exports `apartment.glb`; `lm2png.py` turns the
   float lightmaps into PNGs (value / 4, sRGB; optional OIDN denoise).
4. `viewer/tour.html` (three.js) shows the result: free walk, auto tour, dollhouse.

Checks: `PY=<python with bpy + shapely> ASSETS=<assets> test/check_layouts.sh` builds the r3/r4/r5 sample plans
and fails on any audit finding. It also plants a chair inside the sofa and a plant in a door swing and fails
if the audit does not catch them. `TOUR_DEBUG=1` adds item footprints and walk areas to meta.json.

## In the live app (baked ahead, Orel 2026-12-01)

Every apartment type of the real projects is baked here and stored in the public Storage bucket `pj-tours`
(migration 0196) as `pj-tours/<project>-<type>/{apartment.glb, lm_arch.webp, lm_ceil.webp, lm_furn.webp, sky.jpg, meta.json}`.
`web/live/pj-bake.js` lists the baked types in `PJB_READY` ("<project>:<type>" -> version); their 3D tour gets the
"סיור ריאליסטי" button. A type that is not listed keeps the live three.js tour only.

To add or rebuild a type:
1. `node tools/tour-bake/mkspecs-projects.cjs <specs>` (reads the project data files; closes wall-thick gaps between rooms,
   gives every room a door to the rest of the flat, applies the per-plan fixes listed in the file).
2. `PY=python3 tools/tour-bake/pipeline.sh <specs>/<project>-<type>.json <assets> <out>/<project>-<type>` (about 6 minutes on 4 cores).
3. Upload the folder to the bucket (Supabase dashboard -> Storage -> pj-tours -> upload folder), add or bump the key in `PJB_READY`, deploy the site.

## Background build (PR #152, not deployed)

The section below describes the server build from PR #152, kept for later.

## In the live app (background build)

`pipeline.sh <spec.json> <assets> <out>` runs all steps for one plan and writes what the app's viewer loads:
`apartment.glb` (quantized; no Draco/meshopt because the app's CSP has no WebAssembly), `lm_*.webp`, `sky.jpg`, `meta.json`.
It exits with 3 when the furniture audit is not empty, so a plan with a problem is never published.

Flow:
1. The app (`web/live/pj-bake.js`) builds the spec from `pjAnalyze` and calls the Edge Function `tour-bake`
   (active user + 2FA). The key is the sha256 of the spec, so the same plan is built once and shared.
2. `tour-bake` stores the job (`pj_tours`, migration 0151), applies the caps (`pj_tour_config`: builds per month,
   per user per hour) and starts `.github/workflows/tour-bake.yml` with the key.
3. The workflow gets the spec from the Edge Function `tour-worker` (header `x-tour-secret`), runs `pipeline.sh`,
   uploads the files to the private bucket `pj-tours/<key>/` through signed upload links, and reports done or failed.
4. The app polls `tour-bake` and loads the files through 1-hour signed links.

Setup (once):
- Run migration 0151 (SQL editor).
- Supabase secrets: `TOUR_WORKER_SECRET` (random, 64 hex chars), `GH_DISPATCH_TOKEN` (fine-grained GitHub token,
  this repository only, permission "Actions: read and write").
- GitHub repository secret: `TOUR_WORKER_SECRET` (same value).
- Deploy `tour-bake` (JWT check on) and `tour-worker` (`--no-verify-jwt`; the shared secret guards it).
- The workflow file must be on the default branch (`main`) for the dispatch to find it.
- Kill switch: `update public.pj_tour_config set on_ = false where id = 1;`
