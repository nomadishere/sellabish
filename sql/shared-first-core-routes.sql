-- God mode: expose the same first-core block on legacy service and room loaders.
begin;

create or replace function mini.shared_first_core()
returns jsonb
language sql stable security invoker
set search_path = pg_catalog, mini
as $function$
  select coalesce((
    select jsonb_build_array(jsonb_build_object(
      'rule_no', 0, 'title', 'FIRST CORE RULES v' || version,
      'body', rendered, 'version', 'v' || version
    ))
    from mini.first_core where status = 'live' order by version desc limit 1
  ), '[]'::jsonb)
$function$;

revoke all on function mini.shared_first_core() from public, anon, authenticated;

create or replace function public.gm_load_turn_svc(p_words text, p_agent text default 'Tina')
returns jsonb
language plpgsql security definer
set search_path to 'public', 'mini'
as $function$
declare payload jsonb;
begin
  if lower(btrim(p_agent)) = 'tina' then
    return mini.load_turn(p_words, p_agent, false);
  end if;
  payload := mini.load_turn_v11(p_words, p_agent)::jsonb;
  return jsonb_set(payload, '{core}', mini.shared_first_core() || coalesce(payload->'core','[]'::jsonb));
end
$function$;

create or replace function public.gm_room_loader(p_token text, p_words text, p_agent text)
returns jsonb
language plpgsql security definer
set search_path to 'public'
as $function$
begin
  if not public._gm_tok_ok(p_token) then raise exception 'bad token'; end if;
  return public.loader_t(p_words, 0, p_agent)::jsonb
    || jsonb_build_object('core', mini.shared_first_core());
end
$function$;

commit;
