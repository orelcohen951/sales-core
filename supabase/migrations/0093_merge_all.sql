-- מיזוג ליד כפול לכל המשתמשים (אוראל 24/11): "תיתן לכולם גם הרשאה למזג ליד כפול"
-- Before: public.mgr_merge (0082) allowed managers only (private.is_manager()).
-- Now: managers / office (sees_all) may merge any two cards; everyone else only two cards they may edit
-- (private.can_write_lead: they are the seller or the coordinator of BOTH cards).
-- Undo stays in the recycle bin (mgr_restore, managers only). Nothing else in the function changes:
-- the live definition is read and only the permission line is replaced, so later edits to mgr_merge are kept.
do $mig$
declare def text; nd text;
  old_l text := $o$if not private.is_manager() then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_keep is null$o$;
  new_l text := $n$if not private.is_allowed() then raise exception 'forbidden' using errcode = '42501'; end if;
  if not private.is_manager() and not coalesce((select bool_and(private.can_write_lead(l.rep, l.coord))
                                                  from public.app_leads l where l.id in (p_keep, p_drop)), false) then
    raise exception 'forbidden' using errcode = '42501';   -- 0093: only cards this user works on
  end if;
  if p_keep is null$n$;
begin
  select pg_get_functiondef('public.mgr_merge(text,text)'::regprocedure) into def;
  if position('0093: only cards' in def) > 0 then raise notice 'mgr_merge already open to everyone'; return; end if;
  if position(old_l in def) = 0 then raise exception 'mgr_merge: permission line not found, nothing changed'; end if;
  nd := replace(def, old_l, new_l);
  execute nd;
end $mig$;

grant execute on function public.mgr_merge(text, text) to authenticated;
