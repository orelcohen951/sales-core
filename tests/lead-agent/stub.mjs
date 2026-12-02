export const calls = [];
export let state = { claim: null };
export function createClient() { return { rpc: async (n, a) => { calls.push([n, a]); if (n === 'la_check_cron') return { data: true };
  if (n === 'la_claim') return { data: state.claim }; if (n === 'la_done') return { data: a.p.ok ? { send: !!a.p.reply, phone: '521111111', text: a.p.reply } : {} };
  if (n === 'la_preview') return { data: state.item }; return { data: null }; } }; }
