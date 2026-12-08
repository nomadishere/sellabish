begin;

-- Use the normal dispatcher checks while claiming only the assignment the
-- operator is verifying. The existing general worker uses the original poll.
CREATE OR REPLACE FUNCTION public.gm_project_successor_worker(p_token text, p_action text, p_id bigint DEFAULT NULL::bigint, p_state text DEFAULT NULL::text, p_turn text DEFAULT NULL::text, p_outcome text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare job tina_private.project_dispatch_successor%rowtype;
begin
 if p_token is null or length(p_token)<>64 or not exists (
   select 1 from tina_private.project_dispatch_config where singleton and worker_hash=encode(extensions.digest(p_token,'sha256'),'hex')
 ) then raise exception 'Invalid worker credential' using errcode='42501'; end if;
 if p_action='capacity' then return to_jsonb((select execution_capacity from tina_private.project_dispatch_config where singleton));
 elsif p_action in ('poll','poll_exact') then
   if p_action='poll_exact' and (p_id is null or p_id < 1) then
     raise exception 'Exact assignment ID required' using errcode='22023';
   end if;
   perform pg_catalog.pg_advisory_xact_lock(99124711);
   if not coalesce((select stopped_at is null from tina_private.project_dispatch_run order by id desc limit 1),false) then return null; end if;
   update tina_private.project_dispatch_successor
   set state=case when turn_id is not null and receipt_recoveries=0 then 'waiting' else 'failed' end,
       receipt_recoveries=receipt_recoveries+case when turn_id is not null and receipt_recoveries=0 then 1 else 0 end,
       changed_at=now(),
       outcome=case when turn_id is not null and receipt_recoveries=0
         then 'Recovering the existing turn receipt. No new turn will start.'
         else 'Worker stopped reporting. Check the original chat before retrying.' end
   where state in ('claimed','running') and changed_at<now()-interval '15 minutes'
     and (p_action='poll' or id=p_id);
   if (select count(*) from tina_private.project_dispatch_job where state in ('claimed','running')) +
      (select count(*) from tina_private.project_dispatch_manager where state in ('claimed','running')) +
      (select count(*) from tina_private.project_dispatch_successor where state in ('claimed','running')) + (select count(*) from tina_private.project_dispatch_successor where verification_state='running')  >= (select execution_capacity from tina_private.project_dispatch_config where singleton) then return null; end if;
   update tina_private.project_dispatch_successor s set state='claimed',changed_at=now()
   where s.id=(
     select a.id from tina_private.project_dispatch_successor a
     join tina_private.project_dispatch_manager m using(run_id,layer,slot)
     join tina_private.project_dispatch_run r on r.id=a.run_id
     where (p_action='poll' or a.id=p_id) and a.state='waiting' and (a.bucket_key is null or a.native_pin_verified_at is not null) and (a.depends_on is null or exists (select 1 from tina_private.project_dispatch_successor predecessor where predecessor.id=a.depends_on and predecessor.run_id=a.run_id and predecessor.state='completed' and predecessor.verified_at is not null and predecessor.verification_turn is not null)) and m.state='completed' and m.turn_id is not null and r.stopped_at is null
       and not exists(select 1 from tina_private.project_dispatch_successor b where b.thread_id=a.thread_id and b.state in ('claimed','running'))
       and not exists(select 1 from tina_private.project_dispatch_job j where j.thread_id=a.thread_id and j.state in ('queued','claimed','running'))
     order by a.approved_at,a.id for update of a skip locked limit 1
   ) returning s.* into job;
   return case when job.id is null then null else to_jsonb(job) end;
 elsif p_action='report' then
   update tina_private.project_dispatch_successor set state=case when (state='claimed' and turn_id is null and p_turn is null and p_state='failed' and p_outcome='thread/resume rejected by Codex' and resume_retries=0) then 'waiting' else p_state end,turn_id=coalesce(p_turn,turn_id),
     resume_retries=resume_retries+case when (state='claimed' and turn_id is null and p_turn is null and p_state='failed' and p_outcome='thread/resume rejected by Codex' and resume_retries=0) then 1 else 0 end,
     outcome=case when (state='claimed' and turn_id is null and p_turn is null and p_state='failed' and p_outcome='thread/resume rejected by Codex' and resume_retries=0) then 'Retrying after a rejected resume. No turn was started.' else left(p_outcome,900) end,changed_at=now()
   where id=p_id and ((state='claimed' and p_state in ('running','failed')) or (state='running' and p_state in ('completed','failed')));
   return jsonb_build_object('accepted',found);
 end if;
 raise exception 'Unknown successor action' using errcode='22023';
end;
$function$;

CREATE OR REPLACE FUNCTION public.gm_project_verify_worker(p_token text, p_action text, p_id bigint DEFAULT NULL::bigint, p_verdict text DEFAULT NULL::text, p_turn text DEFAULT NULL::text, p_result text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare job tina_private.project_dispatch_successor%rowtype;
begin
 if p_token is null or length(p_token)<>64 or not exists(select 1 from tina_private.project_dispatch_config where singleton and worker_hash=encode(extensions.digest(p_token,'sha256'),'hex'))
 then raise exception 'Invalid worker credential' using errcode='42501'; end if;
 if p_action in ('poll','poll_exact') then
  if p_action='poll_exact' and (p_id is null or p_id < 1) then
    raise exception 'Exact assignment ID required' using errcode='22023';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(99124711);
  if not coalesce((select stopped_at is null from tina_private.project_dispatch_run order by id desc limit 1),false) then return null; end if;
  update tina_private.project_dispatch_successor set verification_state='blocked',verification_result='Verification worker stopped reporting. Check the manager chat before retrying.'
  where verification_state='running' and verification_claimed_at<now()-interval '15 minutes'
    and (p_action='poll' or id=p_id);
  if (select count(*) from tina_private.project_dispatch_successor where verification_state='running') + (select count(*) from tina_private.project_dispatch_manager where state in ('claimed','running')) >= (select manager_capacity from tina_private.project_dispatch_config where singleton) or (select count(*) from tina_private.project_dispatch_successor where verification_state='running') +
   (select count(*) from tina_private.project_dispatch_job where state in ('claimed','running')) +
   (select count(*) from tina_private.project_dispatch_manager where state in ('claimed','running')) +
   (select count(*) from tina_private.project_dispatch_successor where state in ('claimed','running'))  >= (select execution_capacity from tina_private.project_dispatch_config where singleton) then return null; end if;
  update tina_private.project_dispatch_successor s set verification_state='running',verification_claimed_at=now()
  where s.id=(select a.id from tina_private.project_dispatch_successor a
   join tina_private.project_dispatch_manager m using(run_id,layer,slot)
   join tina_private.project_dispatch_run r on r.id=a.run_id
   where (p_action='poll' or a.id=p_id) and a.state='completed' and a.turn_id is not null and a.verified_at is null and a.verification_state is null
    and r.stopped_at is null and (a.run_id=(select max(id) from tina_private.project_dispatch_run) or a.bucket_key is not null or exists(select 1 from tina_private.project_dispatch_successor next_work where next_work.depends_on=a.id and next_work.state='waiting'))
    and m.state='completed' and m.thread_id is not null
    and not exists (
      select 1 from tina_private.project_dispatch_successor busy
      join tina_private.project_dispatch_manager owner using(run_id,layer,slot)
      where busy.verification_state='running' and owner.thread_id=m.thread_id
    )
   order by a.id for update of a skip locked limit 1) returning s.* into job;
  if job.id is null then return null; end if;
  return to_jsonb(job)||jsonb_build_object('manager_chat',(select thread_id from tina_private.project_dispatch_manager where run_id=job.run_id and layer=job.layer and slot=job.slot));
 elsif p_action='report' and p_verdict in ('verified','blocked') then
  if p_verdict='verified' and (p_turn is null or nullif(btrim(p_result),'') is null) then raise exception 'Verification receipt required'; end if;
  update tina_private.project_dispatch_successor set verification_state=p_verdict, verification_turn=p_turn,
   verified_at=case when p_verdict='verified' then now() else null end, verification_result=left(p_result,900),changed_at=now()
  where id=p_id and verification_state='running' and verified_at is null;
  return jsonb_build_object('accepted',found);
 end if;
 raise exception 'Unknown verification action' using errcode='22023';
end;
$function$;

commit;
