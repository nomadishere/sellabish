begin;

-- Prior v19 service entry point, preserved here for exact rollback.
-- CREATE OR REPLACE FUNCTION public.gm_load_turn_svc(p_words text, p_agent text DEFAULT 'Tina'::text)
--  RETURNS jsonb
--  LANGUAGE plpgsql
--  SECURITY DEFINER
--  SET search_path TO 'public', 'mini'
-- AS $function$
-- declare payload jsonb;
-- begin
--   if lower(btrim(p_agent)) = 'tina' then
--     return mini.load_turn(p_words,p_agent,false);
--   end if;
--   payload:=mini.load_turn_v11(p_words,p_agent)::jsonb;
--   return mini.load_turn_named_wake_cue_v19(
--     jsonb_set(payload,'{core}',mini.shared_first_core()||coalesce(payload->'core','[]'::jsonb)),p_words,p_agent);
-- end
-- $function$

create or replace function public.gm_load_turn_svc(p_words text,p_agent text default 'Tina')
returns jsonb language plpgsql security definer set search_path to 'public','mini' as $$
declare
  payload jsonb;
  canonical jsonb;
  core_tail jsonb;
  mode_rules jsonb;
begin
  if lower(btrim(p_agent))='tina' then
    return mini.load_turn(p_words,p_agent,false);
  end if;
  payload:=mini.load_turn_v11(p_words,p_agent)::jsonb;
  payload:=jsonb_set(payload,'{core}',mini.shared_first_core()||coalesce(payload->'core','[]'::jsonb));

  -- Validate the explicit invocation before consulting the current dry loader.
  if btrim(p_words) ~* '^(super ultra god mode|sugm|calm freakout)[.!]?$'
    or btrim(p_words) ~* '^(no,[[:space:]]+)?(please[[:space:]]+)?(enter|stay in|go back to|switch to|use)[[:space:]]+(super ultra god mode|sugm|calm freakout)($|[,.!])'
  then
    canonical:=mini.load_turn(p_words,p_agent,true);
    if canonical#>>'{talk_mode,rule_no}'='1153' then
      select jsonb_agg(item order by position) into mode_rules
      from jsonb_array_elements(canonical->'core') with ordinality x(item,position)
      where item->>'rule_no' in ('1153','81');
      select coalesce(jsonb_agg(item order by position),'[]'::jsonb) into core_tail
      from jsonb_array_elements(payload->'core') with ordinality x(item,position)
      where coalesce(item->>'rule_no','') not in ('1153','81');
      payload:=jsonb_set(payload,'{core}',mode_rules||core_tail);
      payload:=jsonb_set(payload,'{talk_mode}',canonical->'talk_mode');
    end if;
  end if;

  return mini.load_turn_named_wake_cue_v19(payload,p_words,p_agent);
end
$$;

commit;
