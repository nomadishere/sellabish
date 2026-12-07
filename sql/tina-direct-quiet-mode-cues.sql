-- The quiet mode takes a direct request. Mentioning it cannot change the sticky session mode.
create function mini.is_direct_quiet_mode_request(p_words text, p_agent text)
returns boolean
language plpgsql immutable
set search_path = ''
as $$
declare
  phrase text := lower(btrim(coalesce(p_words,'')));
  address text := 'hey ' || lower(btrim(coalesce(p_agent,'')));
  remainder text;
begin
  phrase := pg_catalog.regexp_replace(phrase, '^hey[[:space:]]*[, ]+[[:space:]]*', 'hey ');
  if phrase like 'hey %' then
    if length(address) <= 4 or left(phrase,length(address)) <> address then return false; end if;
    remainder := substr(phrase,length(address)+1);
    if remainder !~ '^[[:space:]]*[,!:—-][[:space:]]*' then return false; end if;
    phrase := pg_catalog.regexp_replace(remainder, '^[[:space:]]*[,!:—-][[:space:]]*', '');
  end if;
  return phrase ~ '^((can|could) you[[:space:]]+|i want[[:space:]]+)?(please[ ,]+)?((switch to|enter|use)[[:space:]]+quiet mode|quiet mode|few words|no narration|just listen)([ ,]+please)?[.!?]*$';
end;
$$;

revoke all on function mini.is_direct_quiet_mode_request(text,text) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION mini.load_modes(p_words text, p_agent text, p_chat_ref text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'mini', 'public'
AS $function$
declare v_hit text[]; v_sticky text[]; v_active text[]; v_core int[]; v_top int[]; v_r int[]; v_out jsonb;
begin
  select coalesce(array_agg(m.mode),'{}') into v_hit from mini.modes m where m.status='live' and m.trigger_regex is not null and p_words ~* m.trigger_regex
    and (m.mode <> 'quiet' or mini.is_direct_quiet_mode_request(p_words,p_agent));
  select coalesce(s.modes,'{}') into v_sticky from mini.session_mode s where s.chat_ref=p_chat_ref;
  v_active := (select coalesce(array_agg(distinct x),'{}') from unnest(coalesce(v_sticky,'{}') || v_hit) x);
  if p_chat_ref is not null then
    insert into mini.session_mode(chat_ref,modes,updated_at) values (p_chat_ref,v_active,now())
    on conflict (chat_ref) do update set modes=excluded.modes, updated_at=now();
  end if;
  select m.core_rules into v_core from mini.modes m where m.mode='core';
  select case when 'top_now'=any(v_active) then m.rule_nos else '{}' end into v_top from mini.modes m where m.mode='top_now';
  select coalesce(array_agg(distinct n),'{}') into v_r from mini.modes m, unnest(m.rule_nos) n where m.mode = any(v_active) and m.mode<>'top_now';
  select jsonb_build_object('agent',p_agent,'active_modes',v_active,'newly_hit',v_hit,
    'top',(select coalesce(jsonb_agg(jsonb_build_object('rule_no',x.rule_no,'title',x.title,'body',left(coalesce(x.body,x.rule_text),600)) order by array_position(v_top,x.rule_no)),'[]') from mini.rules x where x.rule_no = any(v_top)),
    'core',(select coalesce(jsonb_agg(jsonb_build_object('rule_no',x.rule_no,'title',x.title,'body',left(coalesce(x.body,x.rule_text),600)) order by x.rule_no),'[]') from mini.rules x where x.rule_no = any(v_core) and x.rule_no <> all(v_top)),
    'mode_rules',(select coalesce(jsonb_agg(jsonb_build_object('rule_no',x.rule_no,'title',x.title,'body',left(coalesce(x.body,x.rule_text),600)) order by x.rule_no),'[]') from mini.rules x where x.rule_no = any(v_r) and x.rule_no <> all(v_core) and x.rule_no <> all(v_top)))
  into v_out;
  return v_out;
end $function$;

CREATE OR REPLACE FUNCTION mini.load_turn_named_wake_cue_v19(loaded jsonb, p_words text, p_agent text)
 RETURNS jsonb
 LANGUAGE plpgsql
AS $function$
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
  if phrase ~ '^((can|could) you +)?(please[ ,]+)?(be quiet|stop listening)( for now)?([ ,]+please)?[.!?]*$'
      or (lower(btrim(p_agent))='claude'
          and phrase ~ '^(please[ ,]+)?just listen([ ,]+please)?[.!?]*$') then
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
$function$;
