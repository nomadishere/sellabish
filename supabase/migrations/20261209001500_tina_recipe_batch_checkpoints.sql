begin;

-- A private durable trial of the actions already supported by Teach by doing.
-- Each event carries the complete state. Restoring appends another event.
create table tina_private.tina_recipe_batch_checkpoints (
    owner_id uuid not null references auth.users(id) on delete cascade,
    event_id uuid not null,
    revision bigint not null check (revision > 0),
    operation text not null check (operation in ('apply', 'undo')),
    checkpoint_name text not null check (char_length(checkpoint_name) between 1 and 90),
    target_checkpoint_id uuid,
    recipe jsonb,
    before_card jsonb not null,
    after_card jsonb not null,
    preview_sha256 text not null check (preview_sha256 ~ '^[a-f0-9]{64}$'),
    recorded_at timestamptz not null default now(),
    primary key (owner_id, event_id),
    unique (owner_id, revision),
    foreign key (owner_id, target_checkpoint_id)
        references tina_private.tina_recipe_batch_checkpoints(owner_id, event_id),
    check ((operation = 'apply' and recipe is not null and target_checkpoint_id is null)
        or (operation = 'undo' and recipe is null and target_checkpoint_id is not null))
);
alter table tina_private.tina_recipe_batch_checkpoints enable row level security;
revoke all on tina_private.tina_recipe_batch_checkpoints from public, anon, authenticated, service_role;

create function public.gm_tina_recipe_batch(
    p_action text,
    p_event_id uuid default null,
    p_checkpoint_name text default null,
    p_recipe jsonb default null,
    p_target_checkpoint_id uuid default null,
    p_preview_sha256 text default null
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
    v_owner uuid := auth.uid();
    v_kind text;
    v_name text := btrim(p_checkpoint_name);
    v_before jsonb;
    v_after jsonb;
    v_revision bigint;
    v_head tina_private.tina_recipe_batch_checkpoints%rowtype;
    v_target tina_private.tina_recipe_batch_checkpoints%rowtype;
    v_record tina_private.tina_recipe_batch_checkpoints%rowtype;
    v_step jsonb;
    v_plan jsonb;
    v_hash text;
begin
    if v_owner is null or not coalesce(tina_private.ryan_room_owner(), false) then
        raise insufficient_privilege;
    end if;
    if p_action is null or p_action not in ('read', 'preview_apply', 'apply', 'preview_undo', 'undo') then
        raise invalid_parameter_value using message = 'Choose a supported recipe batch action.';
    end if;
    if p_action in ('apply', 'undo') then
        -- Serialize exact-view compare and append for the same owner.
        perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('tina-recipe-trial:' || v_owner, 0));
    end if;
    select * into v_head from tina_private.tina_recipe_batch_checkpoints
    where owner_id = v_owner order by revision desc limit 1;
    v_revision := coalesce(v_head.revision, 0);
    v_before := coalesce(v_head.after_card, '{"title":"Sample review","priority":"normal","reviewed":false}'::jsonb);
    if p_action = 'read' then
        return jsonb_build_object('revision', v_revision, 'card', v_before,
            'checkpoint', case when v_head.operation = 'apply' then
                jsonb_build_object('event_id', v_head.event_id, 'name', v_head.checkpoint_name,
                    'revision', v_head.revision) end);
    end if;

    v_kind := case when p_action in ('preview_apply', 'apply') then 'apply' else 'undo' end;
    if p_event_id is null or v_name is null or char_length(v_name) not between 1 and 90
        or (v_kind = 'apply' and (p_recipe is null or p_target_checkpoint_id is not null))
        or (v_kind = 'undo' and (p_recipe is not null or p_target_checkpoint_id is null)) then
        raise invalid_parameter_value using message = 'Supply the named checkpoint and exact recipe or restore target.';
    end if;
    if p_action in ('apply', 'undo') then
        select * into v_record from tina_private.tina_recipe_batch_checkpoints
        where owner_id = v_owner and event_id = p_event_id;
        if found then
            if (v_record.operation, v_record.checkpoint_name, v_record.target_checkpoint_id,
                    v_record.recipe, v_record.preview_sha256)
                is distinct from (v_kind, v_name, p_target_checkpoint_id, p_recipe, p_preview_sha256) then
                raise unique_violation using message = 'This recipe batch ID already belongs to another request.';
            end if;
            return jsonb_build_object('status', 'replayed', 'event_id', v_record.event_id,
                'revision', v_record.revision, 'card', v_record.after_card,
                'head_revision', v_revision, 'is_current', v_record.revision = v_revision);
        end if;
    end if;

    if v_kind = 'apply' then
        if jsonb_typeof(p_recipe) is distinct from 'object'
            or jsonb_typeof(p_recipe->'name') is distinct from 'string'
            or char_length(btrim(p_recipe->>'name')) not between 1 and 90
            or coalesce(p_recipe->>'version', '') !~ '^v[1-9][0-9]{0,8}$'
            or coalesce(p_recipe->>'source_ref', '') !~* '^teach-by-doing/synthetic-review-card@v1#[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$'
            or jsonb_typeof(p_recipe->'steps') is distinct from 'array'
            or (p_recipe - array['name','version','source_ref','steps']) <> '{}'::jsonb then
            raise invalid_parameter_value using message = 'Use a versioned Teach by doing sample recipe.';
        end if;
        if jsonb_array_length(p_recipe->'steps') not between 1 and 12 then
            raise invalid_parameter_value using message = 'Record between one and twelve sample actions.';
        end if;
        v_after := v_before;
        for v_step in select value from jsonb_array_elements(p_recipe->'steps')
        loop
            if jsonb_typeof(v_step) is distinct from 'object'
                or (v_step - array['action','value']) <> '{}'::jsonb then
                raise invalid_parameter_value using message = 'Choose a valid action for the sample card.';
            end if;
            if v_step->>'action' = 'rename' and jsonb_typeof(v_step->'value') = 'string'
                and char_length(btrim(v_step->>'value')) between 1 and 120 then
                v_after := jsonb_set(v_after, '{title}', to_jsonb(btrim(v_step->>'value')));
            elsif v_step->>'action' = 'priority' and v_step->>'value' in ('normal', 'high') then
                v_after := jsonb_set(v_after, '{priority}', v_step->'value');
            elsif v_step->>'action' = 'reviewed' and v_step->'value' = 'true'::jsonb then
                v_after := jsonb_set(v_after, '{reviewed}', 'true'::jsonb);
            else
                raise invalid_parameter_value using message = 'Choose a valid action for the sample card.';
            end if;
        end loop;
        if v_after = v_before then
            raise invalid_parameter_value using message = 'This batch would leave the trial card unchanged.';
        end if;
    else
        select * into v_target from tina_private.tina_recipe_batch_checkpoints
        where owner_id = v_owner and event_id = p_target_checkpoint_id and operation = 'apply'
            and checkpoint_name = v_name;
        if not found then
            raise invalid_parameter_value using message = 'Choose the exact named trial checkpoint.';
        end if;
        if v_head.event_id is distinct from v_target.event_id or v_before is distinct from v_target.after_card then
            raise serialization_failure using message = 'The trial card changed after this checkpoint. Refresh it before restoring.';
        end if;
        v_after := v_target.before_card;
    end if;

    v_plan := jsonb_build_object('event_id', p_event_id, 'operation', v_kind, 'name', v_name,
        'target_checkpoint_id', p_target_checkpoint_id, 'recipe', p_recipe,
        'current_revision', v_revision, 'before', v_before, 'after', v_after);
    v_hash := pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(v_owner::text || ':' || v_plan::text, 'UTF8')), 'hex');
    if p_action in ('preview_apply', 'preview_undo') then
        return v_plan || jsonb_build_object('status', 'preview', 'sha256', v_hash);
    end if;
    if p_preview_sha256 is distinct from v_hash then
        raise serialization_failure using message = 'The exact trial preview is stale. Refresh the card and preview again.';
    end if;

    insert into tina_private.tina_recipe_batch_checkpoints (
        owner_id, event_id, revision, operation, checkpoint_name, target_checkpoint_id,
        recipe, before_card, after_card, preview_sha256
    ) values (
        v_owner, p_event_id, v_revision + 1, v_kind, v_name, p_target_checkpoint_id,
        p_recipe, v_before, v_after, v_hash
    );
    select * into strict v_record from tina_private.tina_recipe_batch_checkpoints
    where owner_id = v_owner order by revision desc limit 1;
    if v_record.event_id is distinct from p_event_id or v_record.after_card is distinct from v_after
        or v_record.preview_sha256 is distinct from v_hash then
        raise serialization_failure using message = 'The trial checkpoint could not be verified.';
    end if;
    return jsonb_build_object('status', 'recorded', 'event_id', v_record.event_id,
        'revision', v_record.revision, 'card', v_record.after_card,
        'head_revision', v_record.revision, 'is_current', true);
end;
$function$;

revoke all on function public.gm_tina_recipe_batch(text, uuid, text, jsonb, uuid, text)
    from public, anon, authenticated, service_role;
grant execute on function public.gm_tina_recipe_batch(text, uuid, text, jsonb, uuid, text) to authenticated;

commit;
