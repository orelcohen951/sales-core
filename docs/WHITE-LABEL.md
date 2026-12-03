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
- brand.domain / brand.email / brand.phone: the business's own domain (used for short links like `<domain>/q`, `/b/<id>`, `/r/<code>`), contact email and phone
- brand.wa_template_prefix: prefix of the WhatsApp (Meta) template names, e.g. `nova` -> `nova_new_lead` (must match the templates approved in the business's Meta account; defaults to the slug)
- links: `app` (where the app is hosted), `vsl` (webinar/landing page), `project_vsl`, `marketing`
- replace: any other extra text swaps
- Fields left out fall back to neutral placeholders (`<slug>.example`), never to the original business. The build prints which ones are placeholders.

Leak check: the build fails if any original branding (My Side / Myside / myside.co.il / מיי סייד / the original phone) is left in the output, so a new business never ships with the original name or links.
- supabase: url + publishable key only. Secrets never go in this file (the validator refuses them)

Not done yet (next steps):
- Database side: migrations still hold My Side role ids and project ref; setup script for a new Supabase project
- Edge functions (supabase/functions, not part of this build yet): My Side message texts and integrations (WhatsApp provider, CRM sync, e-sign) per business
- Code comments still mention the original staff in Latin letters (not visible in the app)
