// 0149 lead-agent Edge Function test with a stubbed database, Claude and Bulldog. Run from a scratch dir:
//   sed "s#jsr:@supabase/supabase-js@2#./stub.mjs#" supabase/functions/lead-agent/index.ts > fn.ts; npx esbuild fn.ts --format=esm --outfile=fn.mjs; node edge_test.mjs
import * as stub from './stub.mjs';
let handler; const env = { SUPABASE_URL: 'x', SUPABASE_SERVICE_ROLE_KEY: 'x', ANTHROPIC_API_KEY: 'k', BULLDOG_API_KEY: 'b' };
globalThis.Deno = { serve: (h) => { handler = h; }, env: { get: (k) => env[k] } };
const sent = []; let modelReply;
globalThis.fetch = async (url, o) => {
  if (String(url).includes('anthropic')) { const b = JSON.parse(o.body); sent.push(['ai', b]);
    return new Response(JSON.stringify({ model: 'claude-opus-5-5', stop_reason: 'end_turn', usage: { input_tokens: 3000, output_tokens: 400 }, content: [{ type: 'text', text: JSON.stringify(modelReply) }] }), { status: 200 }); }
  sent.push(['bulldog', JSON.parse(o.body)]); return new Response(JSON.stringify({ id: 'bd9' }), { status: 200 });
};
await import('./fn.mjs');
const item = { id: 7, kind: 'new', now: 'Fri 27.11.2026 10:30', first: 'דנה', source: 'wa', coord_name: 'תמרה', book_url: 'https://myside-live.pages.dev/book?l=WA-1&s=ab', replies: 0, max_replies: 8, answers: {},
  questions: [{ k: 'goal', q: 'מה המטרה?' }], faq: [{ id: 3, q: 'איפה המשרד?', a: 'ראשון לציון' }], convo: [{ who: 'client', at: '27.11 10:29', kind: 'text', text: 'איפה המשרד?' }] };
const req = (b) => new Request('http://x', { method: 'POST', headers: { 'x-sync-secret': 'a'.repeat(64) }, body: JSON.stringify(b) });
const ok = (c, m) => console.log(c ? 'ok  ' : 'FAIL', m);
// live: reply with the real link -> sent
stub.state.claim = { mode: 'live', items: [item] };
modelReply = { reply: 'המשרד בראשון לציון 🙂 מה המטרה שלך?', intent: 'question', answers: [{ k: 'goal', a: 'דירה ראשונה' }, { k: 'BAD', a: 'x' }], summary: 's', handoff: false, needs_human: false, faq_ids: [3], why: 'w' };
let r = await (await handler(req({}))).json();
ok(r.done[0].sent === true, 'live sends');
const done = stub.calls.find((c) => c[0] === 'la_done');
ok(JSON.stringify(done[1].p.answers) === '{"goal":"דירה ראשונה"}', 'answers mapped, bad key dropped');
ok(sent.find((s) => s[0] === 'bulldog')[1].message.startsWith('המשרד'), 'bulldog got text');
ok(stub.calls.some((c) => c[0] === 'la_sent' && c[1].p_ok === true && c[1].p_msg_id === 'bd9'), 'la_sent ok');
const ai = sent.find((s) => s[0] === 'ai')[1];
ok(ai.model === 'claude-opus-5-5' && ai.output_config.format.type === 'json_schema' && ai.fallbacks === 'default', 'request shape');
ok(ai.messages[0].content.includes('3. ש: איפה המשרד?'), 'faq in prompt');
ok(!ai.messages[0].content.includes('book'), 'no booking link in prompt');
// a made-up link -> fail, nothing sent
stub.calls.length = 0; sent.length = 0;
modelReply = { ...modelReply, reply: 'אפשר לקבוע כאן: https://myside-live.pages.dev/book?l=WA-1' };
r = await (await handler(req({}))).json();
ok(r.done[0].ok === false && !sent.some((s) => s[0] === 'bulldog'), 'any link blocked');
ok(stub.calls.some((c) => c[0] === 'la_done' && c[1].p.ok === false && /link/.test(c[1].p.err)), 'fail recorded');
// draft: never calls Bulldog
stub.calls.length = 0; sent.length = 0; stub.state.claim = { mode: 'draft', items: [item] };
modelReply = { ...modelReply, reply: 'היי!' };
r = await (await handler(req({})));
ok(!sent.some((s) => s[0] === 'bulldog') && !stub.calls.some((c) => c[0] === 'la_sent'), 'draft sends nothing');
// dry
stub.state.item = item; sent.length = 0;
r = await (await handler(req({ dry: true, lead: 'WA-1' }))).json();
ok(r.v && r.v.reply === 'היי!' && !sent.some((s) => s[0] === 'bulldog'), 'dry returns draft');
