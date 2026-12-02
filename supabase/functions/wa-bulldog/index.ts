// Bulldog -> WhatsApp log receiver (Supabase Edge Function, Deno). Bulldog -> us only.
//
// Hard rules (same as voicenter-cdr):
//   1. This function never calls Bulldog. It only stores what Bulldog sends for each WhatsApp message.
//   2. The URL carries a secret key ?k=<key> (vault 'wa_hook_key', migration 0029). Wrong key -> 403, nothing stored.
//   3. Messages are stored only through wa_ingest (dedupe on the message id, so retries are harmless). A new number
//      that writes to us becomes a lead in our system only (Orel 2026-11-18), never in Fireberry.
//   4. Deploy with "Verify JWT" OFF; the key check replaces it.
// Bulldog's exact payload is not documented to us yet, so the mapping below accepts the common shapes
// (Bulldog/Green-API/WhatsApp-Web style and Meta Cloud API style). The log line lists field NAMES only (no content),
// so the mapping can be tightened after the first real messages.
import { createClient } from "jsr:@supabase/supabase-js@2";

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const str = (v: unknown, max = 200) => (v == null ? "" : typeof v === "object" ? "" : String(v).slice(0, max));
const pick = (o: any, ...paths: string[]) => {
  for (const p of paths) {
    let v = o;
    for (const k of p.split(".")) v = v == null ? undefined : v[k];
    if (v != null && v !== "" && typeof v !== "object") return v;
  }
  return undefined;
};
const digits = (v: unknown) => str(v, 80).replace(/@.*$/, "").replace(/[^0-9]/g, "");
function when(v: unknown): string | null {
  if (v == null || v === "") return null;
  const n = Number(v);
  if (Number.isFinite(n) && n > 0) return new Date(n < 1e12 ? n * 1000 : n).toISOString();
  const d = new Date(String(v));
  return isNaN(d.getTime()) ? null : d.toISOString();
}

// one message object -> wa_ingest row (null = not a 1:1 chat message we keep)
function toRow(m: any, top: any) {
  const chat = str(pick(m, "chat.id", "chatId", "chat_id", "remoteJid", "key.remoteJid", "senderData.chatId", "conversation.phone", "chat.id"), 80);
  if (/@g\.us$/.test(chat) || pick(m, "isGroup", "is_group") === true || /^(group|channel|broadcast)$/.test(String(pick(m, "chat.type") ?? ""))) return null;         // groups are not client chats
  const dirRaw = String(pick(m, "flow", "direction", "event", "typeWebhook") ?? "").toLowerCase();   // Bulldog: flow inbound/outbound, event message:in:new / message:out:new
  const fromMe = pick(m, "fromMe", "from_me", "key.fromMe", "isFromMe");
  const out = fromMe === true || fromMe === "true" || /out|sent/.test(dirRaw);
  const client = out
    ? pick(m, "toNumber", "to", "recipient", "recipient_id", "chatId", "phone", "senderData.chatId", "key.remoteJid")
    : pick(m, "fromNumber", "from", "sender", "phone", "wa_id", "chatId", "senderData.sender", "senderData.chatId", "key.remoteJid", "contact.phone");
  const line = out ? pick(m, "fromNumber", "device.phone", "from", "instance", "line", "metadata.display_phone_number") : pick(m, "toNumber", "device.phone", "to", "instance", "line", "metadata.display_phone_number");
  const body = pick(m, "body", "text", "text.body", "message", "message.conversation", "message.extendedTextMessage.text", "messageData.textMessageData.textMessage",
    "messageData.extendedTextMessageData.text", "caption", "content", "image.caption", "document.caption");
  const kind = String(pick(m, "kind", "msgType", "messageType", "messageData.typeMessage", "media_type", "type") ?? "text").toLowerCase().replace(/message$/, "");
  return {
    msg_id: str(pick(m, "id", "msg_id", "message_id", "messageId", "idMessage", "key.id", "wamid", "uid"), 200),
    direction: out ? "out" : "in",
    phone: digits(client ?? chat),
    line: digits(line ?? pick(top, "instance", "line", "phone_number")),
    at: when(pick(m, "date", "timestamp", "time", "created_at", "createdAt", "date", "t")),
    body: str(body, 8000),
    kind: ["text", "image", "document", "audio", "video", "ptt", "sticker", "location"].includes(kind) ? kind.replace("ptt", "audio") : "other",
    media_url: str(pick(m, "media_url", "mediaUrl", "url", "downloadUrl", "messageData.fileMessageData.downloadUrl", "file.url"), 1000),
    name: str(pick(m, "chat.contact.displayName", "chat.contact.name", "chat.name", "pushName", "senderName", "sender_name", "name", "contact.name", "senderData.senderName", "profile.name", "contactName"), 120),
    agent: out ? str(pick(m, "user.displayName", "user.name", "agent.displayName", "agent.name", "agent", "agent_name", "user", "user_name", "sent_by", "operator"), 120) : "",
    status: str(pick(m, "ack", "status", "statusMessage"), 20).toLowerCase(),
  };
}

// field names only (never content) so the mapping can be checked against Bulldog's real payload
function keysOf(o: any, pre = "", out: string[] = [], depth = 0): string[] {
  if (o && typeof o === "object" && depth < 4) for (const k of Object.keys(o).slice(0, 40)) {
    const v = o[k];
    if (v && typeof v === "object" && !Array.isArray(v)) keysOf(v, pre + k + ".", out, depth + 1); else out.push(pre + k);
  }
  return out;
}

Deno.serve(async (req) => {
  if (req.method !== "POST" && req.method !== "GET") return json(405, { ok: false });
  const url = new URL(req.url);
  const k = url.searchParams.get("k") ?? "";
  if (!/^[0-9a-f]{48}$/.test(k)) return json(403, { ok: false });
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const { data: good } = await db.rpc("wa_check_hook", { k });
  if (good !== true) return json(403, { ok: false });
  if (req.method === "GET") return json(200, { ok: true });                                 // URL check from Bulldog's settings screen

  const text = (await req.text()).slice(0, 2_000_000);
  let body: any;
  try {
    const ct = req.headers.get("content-type") ?? "";
    if (ct.includes("application/x-www-form-urlencoded") || (!/^\s*[[{]/.test(text) && text.includes("="))) {
      body = Object.fromEntries(new URLSearchParams(text).entries());
      for (const f of ["data", "message", "payload"]) if (typeof body[f] === "string" && /^\s*[[{]/.test(body[f])) { try { body[f] = JSON.parse(body[f]); } catch { /* text */ } }
    } else body = JSON.parse(text);
  } catch { return json(200, { ok: false, err: "parse" }); }

  // unwrap the usual envelopes: {data:{...}}, {messages:[...]}, Meta's entry[].changes[].value.messages[]
  let list: any[] = [];
  if (Array.isArray(body)) list = body;
  else if (Array.isArray(body?.entry)) for (const e of body.entry) for (const c of e?.changes ?? []) {
    const v = c?.value ?? {};
    for (const m of v.messages ?? []) list.push({ ...m, pushName: v.contacts?.[0]?.profile?.name, metadata: v.metadata });
    for (const s of v.statuses ?? []) list.push({ id: s.id, status: s.status, recipient_id: s.recipient_id, timestamp: s.timestamp, fromMe: true });
  }
  else if (Array.isArray(body?.messages)) list = body.messages;
  else if (Array.isArray(body?.data)) list = body.data;
  else if (body?.data && typeof body.data === "object") list = [{ ...body, ...body.data }];
  else if (body && typeof body === "object") list = [body];
  console.log(JSON.stringify({ in: list.length, keys: keysOf(list[0] ?? body).slice(0, 80) }));

  const rows = list.slice(0, 100).map((m) => toRow(m, body)).filter((r) => r && r.msg_id && r.phone.length >= 9);
  if (!rows.length) return json(200, { ok: true, stored: 0 });
  const { data, error } = await db.rpc("wa_ingest", { p_rows: rows });
  if (error) { console.log(JSON.stringify({ ingest_error: error.code, msg: error.message })); return json(500, { ok: false }); }   // Bulldog retries
  console.log(JSON.stringify({ stored: data }));
  return json(200, { ok: true });
});
