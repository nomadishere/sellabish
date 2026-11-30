create table tina_private.bucket_feedback (
  user_id uuid not null,
  submission_id uuid not null,
  bucket_key text not null check (bucket_key ~ '^bucket-[a-z0-9-]{1,64}$'),
  kind text not null check (kind in ('question', 'thumbs_up')),
  question text,
  created_at timestamptz not null default now(),
  primary key (user_id, submission_id),
  check ((kind = 'question' and question is not null and char_length(btrim(question)) between 1 and 1000)
      or (kind = 'thumbs_up' and question is null))
);
alter table tina_private.bucket_feedback enable row level security;
revoke all on tina_private.bucket_feedback from public, anon, authenticated;

create function tina_private.save_bucket_feedback(p_bucket text, p_kind text, p_question text, p_submission uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  question_text text := nullif(btrim(p_question), '');
begin
  if caller is null or tina_private.agent_chats() is null then
    raise exception 'Library access required' using errcode = '42501';
  end if;
  if p_bucket is null or p_bucket !~ '^bucket-[a-z0-9-]{1,64}$'
      or p_kind is null or p_kind not in ('question', 'thumbs_up') or p_submission is null
      or (p_kind = 'question' and (question_text is null or char_length(p_question) > 1000))
      or (p_kind = 'thumbs_up' and p_question is not null) then
    raise exception 'Invalid feedback' using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.library_books b
    cross join lateral jsonb_array_elements(b.body::jsonb) entry
    where b.title = 'Ryan Awakens Decision Log' and entry->>'key' = p_bucket
  ) then
    raise exception 'Unknown bucket' using errcode = '22023';
  end if;

  insert into tina_private.bucket_feedback (user_id, submission_id, bucket_key, kind, question)
    values (caller, p_submission, p_bucket, p_kind, question_text)
    on conflict (user_id, submission_id) do nothing;
  if not found and not exists (
    select 1 from tina_private.bucket_feedback f
    where f.user_id = caller and f.submission_id = p_submission
      and f.bucket_key = p_bucket and f.kind = p_kind and f.question is not distinct from question_text
  ) then
    raise exception 'Submission ID already used' using errcode = '22023';
  end if;
  return true;
end;
$$;

create function public.gm_web_save_bucket_feedback(p_bucket text, p_kind text, p_question text, p_submission uuid)
returns boolean
language sql
security invoker
set search_path = ''
as $$ select tina_private.save_bucket_feedback(p_bucket, p_kind, p_question, p_submission) $$;

revoke all on function tina_private.save_bucket_feedback(text,text,text,uuid) from public, anon;
revoke all on function public.gm_web_save_bucket_feedback(text,text,text,uuid) from public, anon;
grant execute on function tina_private.save_bucket_feedback(text,text,text,uuid) to authenticated;
grant execute on function public.gm_web_save_bucket_feedback(text,text,text,uuid) to authenticated;
