-- God mode. Align TINA's service endpoint with the current rules loader.
begin;

create or replace function public.gm_load_turn_svc(
  p_words text,
  p_agent text default 'Tina'
)
returns jsonb
language sql
security definer
set search_path to 'public', 'mini'
as $function$
  select case
    when lower(btrim(p_agent)) = 'tina'
      then mini.load_turn(p_words, p_agent, false)
    else mini.load_turn_v11(p_words, p_agent)::jsonb
  end
$function$;

commit;
