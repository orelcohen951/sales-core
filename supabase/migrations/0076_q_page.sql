-- 0076 (Orel 2026-11-23): the client questionnaire = the Fillout form "שאלון לפני פגישה" (forms.fillout.com/t/fTpb387eZDus),
-- and the client fills it from a personal WhatsApp link with no login (Orel picked "קישור שלנו בוואטסאפ").
-- Same method as the booking page (0049/0051):
--   * personal signed link https://myside-live.pages.dev/q?l=<lead>&s=<8 hex expiry><32 hex HMAC('q|lead|exp')>, 30 days.
--     Its own message prefix ('q|'), so a booking link's signature never opens the questionnaire and the other way round.
--   * the page talks only to the Edge Function "q" (Verify JWT OFF); q_info / q_take are service role only.
--   * q_take checks every answer against the saved question list (keys, option ids, required, sizes), keeps a copy in
--     q_answers (never lost, even if a screen later saves an older copy of the lead), writes it into the client card
--     (data.q, a note, a task for the seller), a bell alert to the seller + coordinator (managers see all alerts),
--     and one phone push to them + push_config.q_to (Orel).
--   * {q_link} in WhatsApp texts = the client's personal link (a link typed in the automation settings still wins).
--   * app_state 'qs' (the editable question list) becomes the Fillout list; the old list is kept as 'qs_old'.
-- Fireberry is never written. Nothing is sent to the client by this migration.
begin;

alter table public.push_config add column if not exists q_to text[] not null default '{orel}';

create table if not exists public.q_answers(
  id         bigserial primary key,
  lead       text not null,
  answers    jsonb not null,
  at         timestamptz not null default now()
);
create index if not exists q_answers_lead on public.q_answers(lead, at desc);
alter table public.q_answers enable row level security;
alter table public.q_answers force row level security;
revoke all on public.q_answers from public, anon, authenticated;
grant select on public.q_answers to authenticated;
drop policy if exists q_answers_read on public.q_answers;
create policy q_answers_read on public.q_answers for select to authenticated
  using (exists (select 1 from public.app_leads l where l.id = q_answers.lead and private.can_see_lead(l.rep, l.coord, l.data)));
revoke all on sequence public.q_answers_id_seq from public, anon, authenticated;

-- the question list: the Fillout form, word for word
insert into public.app_state(key, data)
  select 'qs_old', s.data from public.app_state s where s.key = 'qs' and coalesce(s.data->0->>'k', '') <> 'fo_name'
  on conflict (key) do nothing;
insert into public.app_state(key, data) values ('qs', $qs$[{"k":"fo_name","h":"פרטים אישיים","hn":"יש למלא את הפרטים במדויק","q":"שם מלא","t":"short","req":true},{"k":"fo_email","q":"כתובת מייל","t":"short","it":"email","req":false},{"k":"fo_phone","q":"מספר פלאפון","t":"short","it":"tel","req":true},{"k":"age","h":"שאלות קצרות","hp":"מטרת השאלות הללו היא להכין את היועץ לקראת הפגישה שלנו","q":"גיל","t":"short","im":"numeric","req":false},{"k":"sex","q":"מין","t":"many","req":false,"o":[["m","גבר"],["f","אישה"]]},{"k":"family","q":"מצב משפחתי","t":"one","req":false,"o":[["married","נשוי/אה"],["single","רווק/ה"],["partner","ידוע/ה בציבור"]]},{"k":"source","q":"איך הגעת אלינו?","t":"one","req":false,"o":[["friend","המלצה מחבר"],["ig","אינסטגרם"],["fb","פייסבוק"],["ad","מודעה שקפצה לי באחת הרשתות"],["podcast","פודקאסט-\"השקעות לעסוקים\""]]},{"k":"work","q":"איזה תחום עיסוק/ מקצוע יש לך כיום?","t":"one","req":true,"o":[["self","עצמאי/ת"],["emp","שכיר/ה"],["student","סטודנט/ית"],["other","אחר"]]},{"k":"drive","q":"מה הניע אותך לחקור את עולם הנדלן?","t":"one","req":true,"o":[["income","שאיפה להגדיל את ההכנסה החודשית"],["curious","סקרנות טבעית כלפי עולם ההשקעות"],["indep","חתירה לעצמאות כלכלית"],["future","הכנסה לעתיד פיננסי יציב"]]},{"k":"know","q":"כיצד היית מגדיר/ה את רמת הידע הנוכחי שלך בנדלן ?","t":"one","req":true,"o":[["new","מתחיל/ה"],["basic","בעל/ת הבנה בסיסית"],["some","בעל/ת ניסיון מסוים"],["pro","משקיע/ה מנוסה"]]},{"k":"indep","q":"בסולם של 1-5, עד כמה חשובה לך השגת עצמאות פיננסית?","t":"one","req":true,"o":[["1","1"],["2","2"],["3","3"],["4","4"],["5","5"]]},{"k":"proud","q":"מה ההישגים הפיננסים שאתה הכי גאה בהם עד היום?","t":"text","req":true},{"k":"equity","h":"מידע פיננסי","hp":"מטרת השאלות הללו היא להכין את היועץ פיננסי ואת היועץ משכנתאות לקראת הפגישה שלנו","q":"הון עצמי/ כמה כסף הצלחת לחסוך עד היום?","t":"text","req":true},{"k":"job","q":"(כדי לאשר משכנתא) האם אתה עובד היום בעבודה מסודרת ?","t":"many","req":true,"o":[["yes","כן"],["no","לא"]]},{"k":"income","q":"מה סך ההכנסות שלך בחודש בממוצע?","t":"short","im":"numeric","req":true},{"k":"expenses","q":"מה סך ההוצאות שלך בחודש בממוצע?","t":"short","im":"numeric","req":true},{"k":"saveM","q":"כמה את/ה חוסך בחודש?","t":"short","im":"numeric","req":true},{"k":"apts","q":"כמה דירות ישנם בבעלותך?","t":"one","req":true,"o":[["0","0"],["1","1"],["2","2"],["3","3"],["4","4"],["5","5"],["6","6"],["7","7"],["8","8"],["9","9"],["10","10"]]},{"k":"checks","q":"האם חזרו לך צ'קים בעבר?","t":"one","req":true,"o":[["no","לא"],["yes","כן"]]},{"k":"goal","q":"מה המטרה שלך ?","t":"one","req":true,"o":[["equity","להגדיל את ההון העצמי- בעזרת עסקאות נדלן"],["cash","לייצר הכנסה שוטפת מנדלן"],["home","לקנות בעתיד בית מגורים"]]},{"k":"p5k","q":"אנחנו מאמינים שכסף הוא אמצעי ולא מטרה.\nהיינו שמחים לשמוע:\nמה היית עושה עם הכנסה פסיבית של 5,000 ש\"ח כל חודש?","t":"text","req":true},{"k":"belief","q":"בסולם של 1-5, עד כמה אתה מאמין שהשקעה בנדלן תעזור לך להשיג את יעדיך?","t":"one","req":false,"o":[["1","1"],["2","2"],["3","3"],["4","4"],["5","5"]]},{"k":"fear","q":"מהו החשש הכי גדול שלך לגבי השקעות בנדלן?","t":"one","req":true,"o":[["loss","הפסד כספי"],["know","אני מרגיש שאין לי מספיק ידע כדי להתחיל"],["alone","קשה לי לסמוך על החלטה גדולה כזו לבד"],["manage","לא רוצה להסתבך עם ניהול נכס ובירוקרטיה"]]},{"k":"regret","q":"בסולם של 1-5 עד כמה אתה מודאג מהאפשרות שבעוד כמה שנים תצטער על כך שלא פעלת היום לשיפור מצבך הכלכלי?","t":"one","req":false,"o":[["1","1"],["2","2"],["3","3"],["4","4"],["5","5"]]},{"k":"scope","q":"ידוע לי כי הליווי הניתן במסגרת התהליך הוא אישי ומותאם לצרכים שלי, ומקיף את כל שלבי העסקה מקצה לקצה — החל מגיבוש האסטרטגיה והיערכות מוקדמת, דרך איתור נכס אטרקטיבי שמותאם לצרכים האישיים של המשקיע ובניית פתרונות מימון ומשכנתא, ובמידת הצורך גם טיפול בהשכרה, ועד לשלב מימוש הנכס ומכירתו.","t":"one","req":true,"o":[["yes","כן, זה בול מה שחישפתי"],["deeper","הגעתי מתוך מחשבה שמדובר רק בעזרה במציאת עסקה טובה, אבל הבנתי שמדובר במשהו עמוק ומקיף הרבה יותר ממה שחשבתי."],["narrow","לא, הבקשה שלי היא לאיתור נכס מתאים במיקום ספציפי בלבד, ללא צורך בליווי רחב יותר."]]},{"k":"basis","q":"ברור לי כי תהליך איתור הנכסים יתבצע על בסיס התאמה מלאה לנתונים הכלכליים האישיים שלי, כפי שינותחו יחד עם מומחה הנדל\"ן של החברה. בחינת העסקאות תיעשה לפי יכולת ההחזר ויכולת המינוף שלי, כאשר שיקולים כמו אזור הנכס, המראה שלו או עלויות נלוות כגון תיווך ושמאות אינם מהווים גורם מכריע בקבלת ההחלטה. הקריטריון המרכזי הוא הכדאיות הכלכלית והרווח נטו לאחר כלל ההוצאות, כפי שיוצגו בתוכנית העסקית שתיבנה עבורי בהתאם לנכסים שיימצאו.","t":"one","req":true,"o":[["ok","מובן וברור"]]}]$qs$::jsonb)
  on conflict (key) do update set data = excluded.data where coalesce(public.app_state.data->0->>'k', '') <> 'fo_name';

-- ---------------------------------------------------------------- links
create or replace function private.q_sig(p_lead text, p_exp bigint) returns text
language sql stable security definer set search_path = '' as $$
  select substr(encode(extensions.hmac(convert_to('q|' || p_lead || '|' || p_exp::text, 'UTF8'),
                                       convert_to((select decrypted_secret from vault.decrypted_secrets where name = 'book_secret'), 'UTF8'),
                                       'sha256'), 'hex'), 1, 32)
$$;
revoke all on function private.q_sig(text, bigint) from public, anon, authenticated;

-- 'ok' | 'bad_link' | 'expired'
create or replace function private.q_check(p_lead text, p_sig text) returns text
language plpgsql stable security definer set search_path = '' as $$
declare e bigint;
begin
  if p_lead is null or p_sig is null or p_lead !~ '^[A-Za-z0-9_-]{1,80}$' or p_sig !~ '^[0-9a-f]{40}$' then return 'bad_link'; end if;
  e := ('x' || substr(p_sig, 1, 8))::bit(32)::bigint;
  if substr(p_sig, 9) <> private.q_sig(p_lead, e) then return 'bad_link'; end if;
  if e < extract(epoch from now()) then return 'expired'; end if;
  if not exists (select 1 from public.app_leads a where a.id = p_lead) then return 'bad_link'; end if;
  return 'ok';
end $$;
revoke all on function private.q_check(text, text) from public, anon, authenticated;

create or replace function private.q_url(p_lead text) returns text
language plpgsql stable security definer set search_path = '' as $$
declare e bigint := floor(extract(epoch from now() + interval '30 days'))::bigint;
begin
  if p_lead is null or p_lead !~ '^[A-Za-z0-9_-]{1,80}$' then return null; end if;
  return 'https://myside-live.pages.dev/q?l=' || p_lead || '&s=' || lpad(to_hex(e), 8, '0') || private.q_sig(p_lead, e);
end $$;
revoke all on function private.q_url(text) from public, anon, authenticated;

-- the team's "copy the questionnaire link" button in the client card (only for a client the caller may see)
create or replace function public.q_link_for(p_lead text) returns text
language plpgsql stable security definer set search_path = '' as $$
declare l record;
begin
  if not private.is_allowed() then raise exception 'forbidden' using errcode = '42501'; end if;
  select a.rep, a.coord, a.data into l from public.app_leads a where a.id = p_lead;
  if not found or not private.can_see_lead(l.rep, l.coord, l.data) then raise exception 'forbidden' using errcode = '42501'; end if;
  return private.q_url(p_lead);
end $$;
revoke all on function public.q_link_for(text) from public, anon;
grant execute on function public.q_link_for(text) to authenticated;

-- the questions as the page needs them (nothing else from the list)
create or replace function private.q_list() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('k', q->>'k', 'q', q->>'q', 't', q->>'t', 'req', coalesce((q->>'req')::boolean, false),
           'o', case when jsonb_typeof(q->'o') = 'array' then q->'o' end, 'it', q->>'it', 'im', q->>'im', 'h', q->>'h', 'hp', q->>'hp', 'hn', q->>'hn',
           'suf', q->>'suf', 'ph', q->>'ph')) order by n), '[]')
    from public.app_state s, jsonb_array_elements(case when jsonb_typeof(s.data) = 'array' then s.data else '[]' end) with ordinality as x(q, n)
   where s.key = 'qs' and coalesce(q->>'k', '') ~ '^[A-Za-z0-9_]{1,40}$'
$$;
revoke all on function private.q_list() from public, anon, authenticated;

-- ---------------------------------------------------------------- the page's two calls (service role only)
create or replace function public.q_info(p_lead text, p_sig text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v text := private.q_check(p_lead, p_sig); nm text; done boolean;
begin
  if v <> 'ok' then return jsonb_build_object('ok', false, 'error', v); end if;
  select btrim(coalesce(a.data->>'name', '')), (jsonb_typeof(a.data->'q'->'a') = 'object') into nm, done from public.app_leads a where a.id = p_lead;
  return jsonb_build_object('ok', true, 'first', split_part(coalesce(nm, ''), ' ', 1), 'done', coalesce(done, false), 'qs', private.q_list());
end $$;
revoke all on function public.q_info(text, text) from public, anon, authenticated;
grant execute on function public.q_info(text, text) to service_role;

create or replace function public.q_take(p_lead text, p_sig text, p_ans jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v text := private.q_check(p_lead, p_sig); qs jsonb := private.q_list(); q jsonb; a jsonb := '{}'; x jsonb; s text; ids text[];
        l record; nm text; tnow text; to_p text[]; note jsonb; task jsonb;
begin
  if v <> 'ok' then return jsonb_build_object('ok', false, 'error', v); end if;
  if p_ans is null or jsonb_typeof(p_ans) <> 'object' or length(p_ans::text) > 40000 then return jsonb_build_object('ok', false, 'error', 'bad_request'); end if;
  if (select count(*) from public.q_answers z where z.lead = p_lead and z.at > now() - interval '1 day') >= 3 then
    return jsonb_build_object('ok', false, 'error', 'too_many');
  end if;
  -- every answer must belong to a question; options must be the question's own; free text has a size limit
  for q in select * from jsonb_array_elements(qs) loop
    x := p_ans->(q->>'k');
    if x is null or x = 'null'::jsonb or x = '""'::jsonb or x = '[]'::jsonb then
      if (q->>'req')::boolean then return jsonb_build_object('ok', false, 'error', 'missing', 'k', q->>'k'); end if;
      continue;
    end if;
    if q->>'t' in ('one', 'many') then
      ids := array(select o->>0 from jsonb_array_elements(coalesce(q->'o', '[]')) o);
      if q->>'t' = 'one' then
        if jsonb_typeof(x) <> 'string' or not (x#>>'{}' = any(ids)) then return jsonb_build_object('ok', false, 'error', 'bad_answer', 'k', q->>'k'); end if;
      else
        if jsonb_typeof(x) <> 'array' or jsonb_array_length(x) > 30
           or exists (select 1 from jsonb_array_elements(x) e where jsonb_typeof(e) <> 'string' or not (e#>>'{}' = any(ids))) then
          return jsonb_build_object('ok', false, 'error', 'bad_answer', 'k', q->>'k');
        end if;
      end if;
    else
      if jsonb_typeof(x) not in ('string', 'number') then return jsonb_build_object('ok', false, 'error', 'bad_answer', 'k', q->>'k'); end if;
      s := btrim(x#>>'{}');
      if length(s) > 3000 then return jsonb_build_object('ok', false, 'error', 'too_long', 'k', q->>'k'); end if;
      if s = '' then
        if (q->>'req')::boolean then return jsonb_build_object('ok', false, 'error', 'missing', 'k', q->>'k'); end if;
        continue;
      end if;
      x := to_jsonb(s);
    end if;
    a := a || jsonb_build_object(q->>'k', x);
  end loop;

  insert into public.q_answers(lead, answers) values (p_lead, a);
  select x2.rep, x2.coord, x2.data into l from public.app_leads x2 where x2.id = p_lead for update;
  nm := coalesce(nullif(btrim(left(l.data->>'name', 60)), ''), 'לקוח');
  tnow := to_char(now() at time zone 'Asia/Jerusalem', 'FMDD.FMMM, HH24:MI');
  -- into the client card: the answers, a note, a task for the seller
  begin
    note := jsonb_build_object('t', tnow, 'at', now(), 'ch', 'client', 'auto', 'שאלון', 'x', '📝 הלקוח מילא את השאלון לפני הפגישה (מהקישור בוואטסאפ). כל התשובות בכרטיס.');
    task := jsonb_build_object('id', 'q' || floor(extract(epoch from now()))::bigint, 'text', 'לעבור על התשובות בשאלון לפני הפגישה', 'type', 'meeting', 'd', 0, 'done', false);
    update public.app_leads x2 set data = x2.data
        || jsonb_build_object('q', jsonb_build_object('a', a, 'at', tnow, 'iso', now(), 'src', 'link', 'foTold', 1))
        || jsonb_build_object('notes', coalesce(case when jsonb_typeof(x2.data->'notes') = 'array' then x2.data->'notes' end, '[]') || jsonb_build_array(note))
        || jsonb_build_object('tasks', coalesce(case when jsonb_typeof(x2.data->'tasks') = 'array' then x2.data->'tasks' end, '[]') || jsonb_build_array(task))
     where x2.id = p_lead;
  exception when others then raise warning 'q card: %', sqlerrm;
  end;
  -- the bell (managers see every alert) + one phone push
  begin
    select array(select distinct p from unnest(array[l.rep, l.coord, nullif(l.data->>'rep', ''), nullif(l.data->>'coord', '')]) p
                 where p is not null and p <> '' and p not like 'x:%') into to_p;
    insert into public.auto_alerts(personas, lead_id, kind, body)
    values (coalesce(to_p, '{}'), p_lead, 'q', '📝 ' || nm || ' סיים/ה את השאלון לפני הפגישה. התשובות בכרטיס.');
    insert into public.push_queue(kind, lead_id, title, body, url, to_personas)
    values ('deal', p_lead, '📝 שאלון מולא: ' || nm, 'הלקוח סיים את השאלון לפני הפגישה. כל התשובות בכרטיס הלקוח.', '/#client-' || p_lead,
            array(select distinct p from unnest(coalesce(to_p, '{}') || (select c.q_to from public.push_config c where c.id = 1)) p where p is not null and p <> ''));
    perform private.push_fire();
  exception when others then raise warning 'q alert: %', sqlerrm;
  end;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.q_take(text, text, jsonb) from public, anon, authenticated;
grant execute on function public.q_take(text, text, jsonb) to service_role;

-- ---------------------------------------------------------------- {q_link} in the WhatsApp texts
-- = the live definition (book_link, meet_date, meet_dm, meet_wd ...) + q_link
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
    'meet_date', coalesce(to_char(mt at time zone 'Asia/Jerusalem', 'DD/MM/YYYY'), ''),
    'meet_dm', coalesce(to_char(mt at time zone 'Asia/Jerusalem', 'DD/MM'), ''),
    'meet_wd', coalesce((array['א׳', 'ב׳', 'ג׳', 'ד׳', 'ה׳', 'ו׳', 'ש׳'])[extract(dow from mt at time zone 'Asia/Jerusalem')::int + 1], ''),
    'meet_wday', coalesce((array['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'])[extract(dow from mt at time zone 'Asia/Jerusalem')::int + 1], ''),
    -- one value for "day + date" (a Meta template may not put two variables side by side): "יום ראשון 23.11"
    'meet_when', coalesce('יום ' || (array['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'])[extract(dow from mt at time zone 'Asia/Jerusalem')::int + 1]
                          || ' ' || to_char(mt at time zone 'Asia/Jerusalem', 'DD.MM'), ''),
    'book_link', coalesce(nullif(btrim(coalesce(vars->>'book_link', '')), ''), private.book_url(l->>'id'), ''),
    'q_link', coalesce(nullif(btrim(coalesce(vars->>'q_link', '')), ''), private.q_url(l->>'id'), ''));
  for k in select jsonb_object_keys(v) loop
    -- a link or detail from the settings that was never filled stays as {key}: auto_claim then skips the message
    -- ("חסר קישור או פרט בהגדרות") instead of sending a text with an empty line where the link should be
    continue when coalesce(v->>k, '') = '' and coalesce(vars, '{}') ? k;
    out := replace(out, '{' || k || '}', coalesce(v->>k, ''));
  end loop;
  return out;
end $$;

commit;
