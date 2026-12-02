# White-label build (copy of My Side, dressed per business)

This branch is a 1:1 copy of the My Side system code. The original repo and database are never touched.
A business is described by one file, `businesses/<slug>.json`, and the build "dresses" a copy under `build/<slug>/`.

Run:
- `node tools/whitelabel/apply.mjs businesses/<slug>.json` -> `build/<slug>/preview.html` (offline demo, sample data, password 1234)
- `node tools/whitelabel/apply.mjs businesses/<slug>.json --live` -> also `build/<slug>/web/site/index.html` (the real app, pointed at the business's own Supabase)

What the config controls:
- brand: name (Latin + Hebrew), logo (data URL), optional colors, WhatsApp provider label, CRM label
- people: one person per role slot (manager, owner, seller, closer, dual coordinator+seller, coordinator who gets new leads, field agent, collections, office manager, projects). See `tools/whitelabel/slots.mjs`
- hide_screens: modules this business does not use (hidden from the menu, code stays so nothing breaks)
- replace: extra text swaps (company email, phone)
- supabase: url + publishable key only. Secrets never go in this file (the validator refuses them)

Not done yet (next steps):
- Database side: migrations still hold My Side role ids and project ref; setup script for a new Supabase project
- Edge functions: My Side message texts and integrations (WhatsApp provider, CRM sync, e-sign) per business
- Code comments still mention the original staff in Latin letters (not visible in the app)
