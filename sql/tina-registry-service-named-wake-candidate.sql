create function tina_private.render_named_wake_candidate(p_payload jsonb,p_agent text)
returns jsonb language plpgsql stable set search_path=''
as $function$
declare
    active_name text;
    result jsonb := p_payload;
    item_path text[];
    mapped jsonb;
begin
    select registered.agent_name into active_name
    from mini.abilities a
    cross join lateral pg_catalog.unnest(a.agents) as registered(agent_name)
    where a.id = 183 and a.version = 'v3' and a.status = 'live'
      and pg_catalog.lower(registered.agent_name) = pg_catalog.lower(pg_catalog.btrim(p_agent));

    if active_name is null or active_name = 'Claude' then
        return result;
    end if;

    for item_path in
        select keys from (values
            (array['core']),
            (array['triggered']),
            (array['base','core']),
            (array['base','triggered']),
            (array['bundle_rules'])
        ) paths(keys)
    loop
        if pg_catalog.jsonb_typeof(result #> item_path) = 'array' then
            select coalesce(pg_catalog.jsonb_agg(
                case when item->>'rule_no' in ('1167','1168','1177','1179') then
                    item || coalesce((
                        select pg_catalog.jsonb_object_agg(field, pg_catalog.regexp_replace(
                            item->>field, 'Hey, Claude\M', 'Hey, ' || active_name, 'gi'
                        ))
                        from pg_catalog.unnest(array['title','body']) field
                        where pg_catalog.jsonb_typeof(item->field) = 'string'
                    ), '{}'::jsonb)
                else item end
                order by position
            ), '[]'::jsonb) into mapped
            from pg_catalog.jsonb_array_elements(result #> item_path) with ordinality x(item,position);
            result := pg_catalog.jsonb_set(result, item_path, mapped, false);
        end if;
    end loop;

    return result || pg_catalog.jsonb_build_object(
        'named_wake_rendering', pg_catalog.jsonb_build_object(
            'active_name', active_name, 'ability_id', 183, 'ability_version', 'v3'
        )
    );
end;
$function$;

create or replace function tina_private.load_turn_dynamic_named_wake_candidate(p_words text,p_agent text,p_chat_ref text,p_tools text[])
returns jsonb language sql volatile set search_path=''
as $function$
    select tina_private.render_named_wake_candidate(mini.load_turn_dynamic(p_words,p_agent,p_chat_ref,p_tools),p_agent);
$function$;

create function tina_private.gm_load_turn_svc_named_wake_candidate(p_words text,p_agent text)
returns jsonb language sql volatile set search_path=''
as $function$
    select tina_private.render_named_wake_candidate(public.gm_load_turn_svc(p_words,p_agent),p_agent);
$function$;

revoke all on function tina_private.render_named_wake_candidate(jsonb,text) from public,anon,authenticated;
revoke all on function tina_private.gm_load_turn_svc_named_wake_candidate(text,text) from public,anon,authenticated;

