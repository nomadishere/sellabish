create or replace function public.gm_tina_voice_modes_v2(
    p_conversation_id uuid,
    p_session uuid,
    p_surface text,
    p_words text
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
    v_owner uuid := auth.uid();
    v_modes jsonb;
    v_active jsonb;
    v_rules jsonb;
begin
    if v_owner is null or not coalesce(tina_private.ryan_room_owner(), false) or not exists (
        select 1 from public.members m
        where m.conversation_id = p_conversation_id and m.user_id = v_owner
    ) then
        raise insufficient_privilege;
    end if;
    if p_session is null or p_surface is null or p_surface not in ('face', 'creative-room')
        or p_words is null or char_length(p_words) not between 1 and 8000 then
        raise invalid_parameter_value;
    end if;

    -- Preserve the canonical loader. The pilot uses an isolated context for each owner and session.
    v_modes := mini.load_modes_v2(p_words, 'Tina',
        'tina-voice-v2:' || v_owner || ':' || p_conversation_id || ':' || p_surface || ':' || p_session,
        null);

    select coalesce(jsonb_agg(jsonb_build_object(
        'name', m.mode, 'version', m.version, 'description', left(m.description, 300),
        'style', left(m.talk_style, 300)
    ) order by m.on_top desc nulls last, m.mode), '[]'::jsonb)
      into v_active
      from mini.modes m
      where m.status = 'live' and (v_modes->'active_modes') ? m.mode;

    -- Keep the existing voice core. Do not project Claude's hard stops or unscoped core rows into Tina.
    select coalesce(jsonb_agg(jsonb_build_object(
        'rule_no', r.rule_no, 'title', r.title, 'version', r.version,
        'body', left(coalesce(r.body, r.rule_text), 600)
    ) order by l.position), '[]'::jsonb)
      into v_rules
      from jsonb_array_elements(coalesce(v_modes->'top','[]'::jsonb)
          || coalesce(v_modes->'mode_rules','[]'::jsonb)) with ordinality l(item, position)
      join mini.rules r on r.rule_no = (l.item->>'rule_no')::int and r.status = 'live'
      where r.rule_no not in (1167, 1168, 1177)
        and (r.agents is null or cardinality(r.agents) = 0 or exists (
            select 1 from unnest(r.agents) a where lower(a) in ('tina', 'all', '*', 'core')
        ));

    return jsonb_build_object('engine', 'shared-v2', 'active', v_active, 'rules', v_rules);
end;
$function$;

revoke all on function public.gm_tina_voice_modes_v2(uuid, uuid, text, text) from public, anon;
grant execute on function public.gm_tina_voice_modes_v2(uuid, uuid, text, text) to authenticated;
