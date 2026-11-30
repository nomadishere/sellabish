-- Return only routes explicitly enabled for the owner directory.
create schema if not exists tina_private;
revoke all on schema tina_private from public;
grant usage on schema tina_private to authenticated;

create or replace function tina_private.agent_chats()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when exists (
    select 1
    from public.members m
    where m.conversation_id = 'da93f4e2-21d9-4044-89fc-a80b279c6a36'
      and m.member = 'Woz'
      and m.user_id = auth.uid()
  ) then jsonb_build_array(jsonb_build_object('id', 'ryan-v8', 'title', 'Ryan v8.0'))
  else null end;
$$;
revoke all on function tina_private.agent_chats() from public, anon;
grant execute on function tina_private.agent_chats() to authenticated;

create or replace function public.gm_web_agent_chats()
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$ select tina_private.agent_chats() $$;
revoke all on function public.gm_web_agent_chats() from public, anon;
grant execute on function public.gm_web_agent_chats() to authenticated;
