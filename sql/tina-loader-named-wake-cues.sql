begin;

-- Preserve the exact active v18 body before extending its cue matching.
CREATE OR REPLACE FUNCTION mini.load_turn_v18_before_named_wake(p_words text, p_agent text DEFAULT 'Ryan'::text, p_dry boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
AS $function$
declare
  j jsonb;
  prior_mode jsonb;
  active_mode jsonb;
  core_rules jsonb;
  matched_abilities jsonb;
  requested_mode text;
begin
  j := mini.load_turn_v17_before_sugm(p_words, p_agent, p_dry);
  if j is null then return j; end if;

  if jsonb_typeof(j->'abilities') = 'array' then
    select jsonb_agg(case when pause.id is not null then
        a.item || jsonb_build_object('how', pause.how_text, 'version', pause.version)
      else a.item end order by a.seq)
      into matched_abilities
      from jsonb_array_elements(j->'abilities') with ordinality as a(item,seq)
      left join mini.abilities pause
        on pause.id = 183 and pause.status = 'live' and a.item->>'ability' = pause.name;
    if matched_abilities is not null then
      j := jsonb_set(j, '{abilities}', matched_abilities);
    end if;
  end if;

  -- Match the explicit mode grammar shared with the Tina voice entry point.
  requested_mode := lower(coalesce(
    (regexp_match(btrim(p_words), '^(super ultra god mode|sugm|calm freakout)[.!]?$', 'i'))[1],
    (regexp_match(btrim(p_words), '^(?:no,[[:space:]]+)?(?:please[[:space:]]+)?(?:enter|stay in|go back to|switch to|use)[[:space:]]+(super ultra god mode|sugm|calm freakout)(?:$|[,.!])', 'i'))[1]
  ));
  prior_mode := mini.codex_buffalo_mode_v1(statement_timestamp(), p_agent);
  if prior_mode is null and requested_mode is null then return j; end if;

  select jsonb_agg(jsonb_build_object('rule_no',r.rule_no,'title',r.title,'body',r.body,'version',r.version) order by r.rule_no desc)
    into core_rules from mini.rules r where r.rule_no in (1153,81) and r.status in ('active','live');
  if coalesce(jsonb_array_length(core_rules),0) <> 2 then
    raise exception 'Approved Super Ultra God Mode and Guru rules were expected';
  end if;

  select jsonb_agg(c.item order by c.ord) into active_mode
    from jsonb_array_elements(j->'core') with ordinality as c(item,ord)
    where not (c.ord=1 and c.item->>'title'='BUFFALO MODE FOR CODEX TONIGHT')
      and coalesce(c.item->>'rule_no','') not in ('81','1153');

  j := jsonb_set(j,'{core}',core_rules || coalesce(active_mode,'[]'::jsonb));
  return jsonb_set(j,'{talk_mode}',jsonb_build_object(
    'name',case when requested_mode = 'calm freakout' then 'Calm Freakout' else 'Super Ultra God Mode' end,
    'persona','Load the existing Super Ultra God Mode and Guru rules. Work before speaking. Honor the active quiet request and resume only on a direct invitation by name. Return to Buffalo mode only when Justin explicitly asks.',
    'voice_hint','Slow, unhurried, quiet.',
    'length_hint','Few words, one reply after work.',
    'scope',case when requested_mode is null then 'Codex' else p_agent end,
    'rule_no',1153,
    'expires_at',prior_mode->'expires_at'
  ));
end
$function$;

create or replace function mini.load_turn_named_wake_cue_v19(loaded jsonb,p_words text,p_agent text)
returns jsonb language plpgsql as $body$
declare
  phrase text := regexp_replace(lower(btrim(coalesce(p_words,''))), '^hey[[:space:]]*,[[:space:]]*', 'hey ');
  prefix text := 'hey ' || lower(btrim(coalesce(p_agent,'')));
  remainder text;
  addressed boolean;
  cue text;
  pause_rule mini.abilities%rowtype;
  entries jsonb;
begin
  if loaded is null or length(prefix)<=4 then return loaded; end if;
  phrase:=regexp_replace(phrase,'^hey[[:space:]]+','hey ');
  remainder:=substr(phrase,length(prefix)+1);
  addressed:=left(phrase,length(prefix))=prefix
    and (remainder='' or remainder ~ '^[[:space:]]*[,.!?:—-]');
  if addressed then
    phrase:=regexp_replace(remainder,'^[[:space:]]*[,.!?:—-][[:space:]]*','');
  end if;
  if phrase ~ '^((can|could) you +)?(please[ ,]+)?(be quiet|stop listening)( for now)?([ ,]+please)?[.!?]*$' then
    cue:='quiet';
  elsif addressed then
    cue:='wake';
  else
    return loaded;
  end if;

  select a.* into pause_rule from mini.abilities a where a.id=183 and a.status='live'
    and exists(select 1 from unnest(a.agents) name where lower(name)=lower(btrim(p_agent)));
  if not found then return loaded; end if;

  select coalesce(jsonb_agg(item order by position),'[]'::jsonb) into entries
  from jsonb_array_elements(coalesce(loaded->'abilities','[]'::jsonb)) with ordinality x(item,position)
  where item->>'ability' is distinct from pause_rule.name;
  entries:=jsonb_build_array(jsonb_build_object('ability',pause_rule.name,'how',pause_rule.how_text,
    'rule',1153,'status',pause_rule.status,'version',pause_rule.version,'named_wake_cue',cue)) || entries;
  return jsonb_set(loaded,'{abilities}',entries);
end
$body$;

create or replace function mini.load_turn(p_words text,p_agent text default 'Ryan',p_dry boolean default false)
returns jsonb language sql as $$
  select mini.load_turn_named_wake_cue_v19(mini.load_turn_v18_before_named_wake(p_words,p_agent,p_dry),p_words,p_agent)
$$;

-- Preserve the service wrapper's v11 payload for other agents, extending only direct cue retrieval.
create or replace function public.gm_load_turn_svc(p_words text,p_agent text default 'Tina')
returns jsonb language plpgsql security definer set search_path to 'public','mini' as $$
declare payload jsonb;
begin
  if lower(btrim(p_agent)) = 'tina' then
    return mini.load_turn(p_words,p_agent,false);
  end if;
  payload:=mini.load_turn_v11(p_words,p_agent)::jsonb;
  return mini.load_turn_named_wake_cue_v19(
    jsonb_set(payload,'{core}',mini.shared_first_core()||coalesce(payload->'core','[]'::jsonb)),p_words,p_agent);
end
$$;

commit;
