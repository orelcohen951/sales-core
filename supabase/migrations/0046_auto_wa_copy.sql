-- 0046 (Orel 2026-11-20, with the new Hebrew copywriting skill + the team meeting list): the automation texts, final.
--   * every client WhatsApp text rewritten: one ask per message, an easy one-word answer, neutral Hebrew for men and women,
--     no variable at the start or end (Meta's template rule), opt-out line on the two promotional follow-ups.
--     The same words go to Meta as templates (names in the plan doc); the old texts are kept in audit_log.
--   * "אין מענה" starts only after the Nth unanswered call (team meeting: 4-6 attempts; default 4, auto_flows.cfg.min_attempts),
--     counted since the client's last answered call, and its first message carries a self-booking link ({book_link}).
--   * {meet_when} = "יום ראשון 23.11" for the planning-meeting reschedule message.
--   * a link left empty in the settings now skips the message (with the reason) instead of sending a blank line.
-- Nothing is sent by this migration; the engine and every flow stay as they are (off).
begin;

insert into public.audit_log(actor_id, action, table_name, record_id, details)
select null, 'update', 'auto_steps', s.flow || ':' || s.n, jsonb_build_object('old_body', s.body, 'why', '0046 texts')
  from public.auto_steps s where s.ch = 'wa';

update public.auto_steps s set body = v.body, tpl_vars = v.vars from (values
  ('newlead', 1, E'היי {first}, כאן {coord} מ-My Side 👋\nקיבלתי את הפרטים שהשארת לגבי השקעה בנדל"ן, ואתקשר אליך בדקות הקרובות.\nלא נוח לדבר עכשיו? אפשר לכתוב לי כאן מתי נוח, ואחזור בדיוק אז.', array['first','coord']::text[]),
  ('noans', 1, E'היי {first}, כאן {coord} מ-My Side. ניסיתי להשיג אותך כמה פעמים לגבי ההשקעה בנדל"ן, ולא הצלחנו להתחבר 🙂\nכדי שלא נמשיך לפספס, אפשר לבחור כאן מועד לשיחה של 10 דקות:\n{book_link}\nאו פשוט לענות "בוקר" או "ערב", ואתקשר בזמן שנוח לך.', array['first','coord','book_link']::text[]),
  ('noans', 2, E'היי {first}, רק כדי שיהיה לך בראש: בשיחה הראשונה איתנו בודקים יחד כמה הון עצמי יש לך היום, לאן אפשר להגיע איתו ואיזה נכס מתאים לזה. 10 דקות, בלי התחייבות.\nמתאים לך היום או מחר?\n(להסרה אפשר לענות "הסר")', array['first']::text[]),
  ('noans', 4, E'היי {first}, לא רוצה להטריד. אם ההשקעה כבר לא רלוונטית עכשיו, אפשר לענות "לא" ואסגור את הפנייה.\nאם זה עדיין מעניין, מספיק לענות "כן" ונקבע שיחה קצרה.', array['first']::text[]),
  ('noshow', 1, E'היי {first}, חיכינו לך היום לפגישה, מקווים שהכול בסדר.\nאפשר לבחור מועד חדש כאן:\n{book_link}\nאו פשוט לענות "לקבוע" ונחזור אליך.', array['first','book_link']::text[]),
  ('booked', 1, E'היי {first}, מחכים לך היום ב-{meet_time} 🙂\nכתובת: {address}\nניווט: {waze}\nכדי שנדע שהכול מתואם, אפשר לענות 1 לאישור, או 2 אם צריך להזיז.', array['first','meet_time','address','waze']::text[]),
  ('replan', 1, E'היי {first}, עדכון מ-My Side: פגישת התכנון הפיננסי שלך עם {seller} נקבעה ל{meet_when} בשעה {meet_time}.\nהמועד לא מתאים? אפשר לענות כאן ונמצא מועד אחר 🙂', array['first','seller','meet_when','meet_time']::text[]),
  ('nosign', 1, E'היי {first}, תודה שהגעת אלינו אתמול 🙏\nאחרי פגישה כזו בדרך כלל עולות שאלות: על המימון, על הסיכון או על לוח הזמנים. אפשר לשלוח כאן כל שאלה, ונענה לך אישית.', array['first']::text[]),
  ('nosign', 3, E'היי {first}, הרבה משקיעים מתלבטים בדיוק בשלב הזה, וזה טבעי. מה שבדרך כלל עוזר הוא לעבור שוב על המספרים שלך בשיחה של 15 דקות, בלי לחץ.\nמתאים לך מחר בבוקר או בערב?\n(להסרה אפשר לענות "הסר")', array['first']::text[]),
  ('signed', 1, E'היי {first}, ברוכים הבאים ל-My Side! 🎉\nמהיום אנחנו לצידך עד המפתח: תכנית כלכלית, סיור, התאמת עסקה, חוזה ומסירה.\nהליווי האישי שלך אצל {rep}, ובימים הקרובים נחזור אליך עם הצעד הראשון.', array['first','rep']::text[]),
  ('signed', 2, E'כדי לפתוח את התיק, אפשר להסדיר את דמי הפתיחה (5,770 ש"ח + מע"מ) בקישור המאובטח:\n{pay_link}\nיש שאלה? אפשר לענות כאן.', array['pay_link']::text[]),
  ('signed', 3, E'כדי שנתקדם מהר, אלה המסמכים שנצטרך (אפשר לשלוח צילום כאן בצ''אט):\n1. צילום ת"ז\n2. 3 תלושי שכר אחרונים\n3. אישור על ההון העצמי\n4. דוח נתוני אשראי מבנק ישראל\nתודה!', array[]::text[]),
  ('signed', 4, E'היי {first}, תזכורת קטנה: אם עוד לא שלחת את המסמכים, אפשר לשלוח אותם כאן ונתקדם לשלב הבא.', array['first']::text[])

) v(flow, n, body, vars) where s.flow = v.flow and s.n = v.n;

update public.auto_flows set cfg = cfg || jsonb_build_object('min_attempts', coalesce((cfg->>'min_attempts')::int, 4)),
       trig = 'הלקוח לא ענה ל-4 שיחות יוצאות (כל אחת צלצלה 20 שניות לפחות), מאז השיחה האחרונה שענה'
 where id = 'noans';
update public.auto_config set vars = jsonb_build_object('book_link', '') || vars where id = 1;

create or replace function private.aw_fill(t text, l jsonb, ctx jsonb, vars jsonb) returns text
language plpgsql stable security definer set search_path = '' as $$
declare v jsonb; k text; out text := t; nm text := btrim(coalesce(l->>'name', '')); mt timestamptz := nullif(ctx->>'meet_at', '')::timestamptz;
begin
  v := coalesce(vars, '{}') || jsonb_build_object(
    'first', coalesce(nullif(split_part(nm, ' ', 1), ''), ''), 'name', nm,
    'coord', private.aw_name_of(l->>'coord'), 'rep', private.aw_name_of(coalesce(l->>'rep', l->>'coord')),
    'seller', private.aw_name_of(coalesce(nullif(ctx->>'seller', ''), l->>'rep', l->>'coord')),
    'meet_time', coalesce(to_char(mt at time zone 'Asia/Jerusalem', 'HH24:MI'), ''),
    'meet_day', coalesce(to_char(mt at time zone 'Asia/Jerusalem', 'DD.MM'), ''),
    'meet_wday', coalesce((array['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'])[extract(dow from mt at time zone 'Asia/Jerusalem')::int + 1], ''),
    -- one value for "day + date" (a Meta template may not put two variables side by side): "יום ראשון 23.11"
    'meet_when', coalesce('יום ' || (array['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'])[extract(dow from mt at time zone 'Asia/Jerusalem')::int + 1]
                          || ' ' || to_char(mt at time zone 'Asia/Jerusalem', 'DD.MM'), ''));
  for k in select jsonb_object_keys(v) loop
    -- a link or detail from the settings that was never filled stays as {key}: auto_claim then skips the message
    -- ("חסר קישור או פרט בהגדרות") instead of sending a text with an empty line where the link should be
    continue when coalesce(v->>k, '') = '' and coalesce(vars, '{}') ? k;
    out := replace(out, '{' || k || '}', coalesce(v->>k, ''));
  end loop;
  return out;
end $$;

create or replace function private.aw_on_call() returns trigger
language plpgsql security definer set search_path = '' as $$
declare cf jsonb := coalesce((select f.cfg from public.auto_flows f where f.id = 'noans'), '{}');
        ring int := coalesce((cf->>'min_ring')::int, 20); need int := greatest(coalesce((cf->>'min_attempts')::int, 4), 1); n int;
begin
  if new.lead_id is null or not exists (select 1 from public.auto_config c where c.id = 1 and c.mode <> 'off') then return null; end if;
  if new.answered then
    perform private.aw_stop(new.lead_id, null, '{noans}', false, 'הלקוח ענה לשיחה');
  elsif new.direction = 'out' and new.ring_time >= ring then
    -- unanswered outgoing calls since the client last answered (or in the last 30 days)
    select count(*) into n from public.vc_calls c
     where c.lead_id = new.lead_id and c.direction = 'out' and not c.answered and c.ring_time >= ring
       and c.at > greatest(now() - interval '30 days',
                           coalesce((select max(x.at) from public.vc_calls x where x.lead_id = new.lead_id and x.answered), '-infinity'));
    if n >= need then perform private.aw_enroll('noans', new.lead_id, '{}', new.at); end if;
  end if;
  return null;
end $$;

-- the settings screen may now save the self-booking link
create or replace function public.auto_set_vars(p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare k text; v text; keep jsonb;
begin
  if not private.is_manager() then raise exception 'forbidden' using errcode = '42501'; end if;
  select vars into keep from public.auto_config where id = 1;
  for k, v in select key, value from jsonb_each_text(coalesce(p, '{}')) loop
    if k not in ('book_link', 'pay_link', 'bit_link', 'review_link', 'ref_base', 'address', 'waze', 'q_link') then raise exception 'bad_key' using errcode = '22023'; end if;
    v := btrim(coalesce(v, ''));
    if k not in ('address') and v <> '' and v !~ '^https://[^[:space:]<>"]{3,}$' then raise exception 'bad_link' using errcode = '22023'; end if;
    if length(v) > 400 then raise exception 'too_long' using errcode = '22023'; end if;
    keep := keep || jsonb_build_object(k, v);
  end loop;
  update public.auto_config set vars = keep, updated_at = now() where id = 1;
end $$;
revoke all on function public.auto_set_vars(jsonb) from public, anon;
grant execute on function public.auto_set_vars(jsonb) to authenticated;

commit;

-- the 13 Meta templates were submitted via Bulldog (2026-11-20): link each step to its template name,
-- so outside the 24h window the engine sends the approved template instead of skipping.
update public.auto_steps s set tpl=v.t from (values ('newlead',1,'myside_new_lead'),('noans',1,'myside_noans_1'),('noans',2,'myside_noans_2'),('noans',4,'myside_noans_3'),('noshow',1,'myside_noshow'),('booked',1,'myside_meeting_today'),('replan',1,'myside_replan'),('nosign',1,'myside_after_meeting'),('nosign',3,'myside_after_meeting_2'),('signed',1,'myside_welcome'),('signed',2,'myside_pay_link'),('signed',3,'myside_docs_list'),('signed',4,'myside_docs_reminder')) v(f,n,t) where s.flow=v.f and s.n=v.n and s.ch='wa';
