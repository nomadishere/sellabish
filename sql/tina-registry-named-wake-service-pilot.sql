create function public.gm_load_turn_svc_named_wake_pilot(p_words text, p_agent text)
returns jsonb language sql volatile security definer set search_path=''
as $function$
  select tina_private.gm_load_turn_svc_named_wake_candidate(p_words, p_agent);
$function$;

revoke all on function public.gm_load_turn_svc_named_wake_pilot(text,text) from public, anon, authenticated;
grant execute on function public.gm_load_turn_svc_named_wake_pilot(text,text) to service_role;
