-- 0057 (Orel 2026-11-22): a new login role 'office' (office manager, Tohar). Own file: Postgres only lets a new enum
-- value be used after the transaction that adds it has committed, and 0058 uses it.
alter type public.app_role add value if not exists 'office';
