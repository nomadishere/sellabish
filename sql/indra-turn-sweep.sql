-- Apply to God mode (cstozxwrwbaufyzbetba). This is the CPU-only lexical
-- stage. Semantic vector processing and Taskmaster delivery are separate.
begin;

alter table mini.turn_analysis_queue
  add column if not exists lexical_swept_at timestamptz,
  add column if not exists lexical_status text,
  add column if not exists lexical_hits integer,
  add column if not exists lexical_error text;

create or replace function mini.sweep_turn_lexical(p_turn_id bigint)
returns void
language plpgsql
security invoker
set search_path = pg_catalog, mini, public
as $function$
declare
  turn_words text;
  hit_count integer;
begin
  -- Serialize retries against the existing one-row-per-turn analyzer receipt.
  perform 1 from mini.turn_analysis_queue
  where turn_id = p_turn_id and lexical_swept_at is null
  for update;
  if not found then
    return;
  end if;

  select lower(words) into turn_words
  from public.gm_turns where id = p_turn_id;
  if not found then
    return;
  end if;

  if length(turn_words) >= 40 then
    insert into mini.sweep_hits (turn_id, alias, gestalt_id)
    select p_turn_id, candidate.alias, candidate.thing_id
    from (
      select distinct on (lower(a.alias)) lower(a.alias) as alias, a.thing_id
      from mini.aliases a
      where length(a.alias) >= 4
        and turn_words like '%' || lower(a.alias) || '%'
      order by lower(a.alias), a.weight desc, a.thing_id
    ) candidate
    on conflict (turn_id, alias) do nothing;
  end if;

  select count(*) into hit_count from mini.sweep_hits where turn_id = p_turn_id;

  insert into mini.sweep_turn (turn_id, gestalt_id, sim, set_by)
  select p_turn_id, gestalt_id, count(*)::real, 'indra-turn-lexical-v1'
  from mini.sweep_hits
  where turn_id = p_turn_id
  group by gestalt_id
  order by count(*) desc, gestalt_id
  limit 1
  on conflict (turn_id) do nothing;

  update mini.turn_analysis_queue
  set lexical_swept_at = clock_timestamp(), lexical_status = 'ok',
      lexical_hits = hit_count, lexical_error = null
  where turn_id = p_turn_id;
end;
$function$;

create or replace function mini.sweep_inserted_gm_turn()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, mini, public
as $function$
begin
  begin
    perform mini.sweep_turn_lexical(new.id);
  exception when others then
    update mini.turn_analysis_queue
    set lexical_status = 'error', lexical_error = left(sqlerrm, 200)
    where turn_id = new.id;
  end;
  return new;
end;
$function$;

revoke all on function mini.sweep_turn_lexical(bigint) from public, anon, authenticated;
revoke all on function mini.sweep_inserted_gm_turn() from public, anon, authenticated;

-- PostgreSQL fires same-kind triggers by name. This follows the analyzer.
do $migration$
begin
  if not exists (
    select 1 from pg_trigger
    where tgrelid = 'public.gm_turns'::regclass and tgname = 'trg_z_sweep_gm_turn'
  ) then
    create trigger trg_z_sweep_gm_turn
    after insert on public.gm_turns
    for each row execute function mini.sweep_inserted_gm_turn();
  end if;
end;
$migration$;

commit;
