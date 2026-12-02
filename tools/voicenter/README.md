# Voice Center CPanel export -> vc_calls (one-time history import)

Used 2026-11-17 for Calls.xlsx (01/11/2026 - 17/11/2026 11:48:56, 2,738 calls). No call data is kept in the repo.

1. `python3 -I parse_cpanel_export.py Calls.xlsx rows.json` - reads sheet 1 (title row, header row, then calls).
   Time column is Israel wall clock -> `at_local`. Rep = the line label (in caller for outgoing, in target for incoming).
   ANSWER = talk > 0 on an agent line; everything else NOANSWER.
2. `python3 -I pack_for_browser.py` - gzip+base64 of a compact text form (rows.json -> all.b64) with its SHA-256.
3. In the Supabase SQL editor tab: paste the base64 in parts (check each part's SHA-256), decode with
   `decode_in_browser.js` (checks the total SHA-256), then `select public.vc_ingest($x$<json>$x$::jsonb, 'file')`.
   Rows get `XL-<sha1>` ids; a call already pushed with its real id (same type + client phone within 3 s) is skipped
   (`dup_of_real`), and a later push replaces the XL stand-in.
4. Reconcile: count / answered / talk seconds per day, type and rep against the file.

Result 2026-11-17: inserted 2,736 + 2 already pushed = 2,738; answered 920; talk 199,484 s - all equal to the file.
Recording links were not imported (CPanel links need a CPanel login).
