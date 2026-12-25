-- Run once in Supabase, after supabase-setup.sql: SQL Editor -> New query -> paste -> Run.
create table if not exists public.friends (
  from_id uuid not null references auth.users(id) on delete cascade,
  to_id uuid not null references auth.users(id) on delete cascade,
  accepted boolean not null default false,
  primary key (from_id, to_id),
  check (from_id <> to_id)
);
create unique index if not exists friends_pair on public.friends (least(from_id, to_id), greatest(from_id, to_id));
alter table public.friends enable row level security;
drop policy if exists "friends read" on public.friends;
drop policy if exists "friends ask" on public.friends;
drop policy if exists "friends accept" on public.friends;
drop policy if exists "friends remove" on public.friends;
create policy "friends read" on public.friends for select to authenticated using (auth.uid() in (from_id, to_id));
create policy "friends ask" on public.friends for insert to authenticated with check (auth.uid() = from_id and not accepted);
create policy "friends accept" on public.friends for update to authenticated using (auth.uid() = to_id) with check (auth.uid() = to_id and accepted);
create policy "friends remove" on public.friends for delete to authenticated using (auth.uid() in (from_id, to_id));
revoke all on public.friends from anon, authenticated;
grant select, insert, delete on public.friends to authenticated;
grant update (accepted) on public.friends to authenticated;

-- Search (2+ letters) or, with no query, your friends and requests. Only the listed profile fields are shared.
create or replace function public.players(q text default '')
returns table (id uuid, username text, card jsonb, relation text)
language sql stable security definer set search_path = '' as $$
  select u.id, u.raw_user_meta_data->>'username',
    coalesce((select jsonb_object_agg(e.key, e.value) from jsonb_each(s.data) e where e.key = any (array['createdAt','avatar','tag','tagText','wp','gwp','gbp','bj','bjp','bucks','peakBucks','splitCompleted','wheelSessionsCompleted','playSeconds','ach','achAt','bp','equip'])), '{}'::jsonb),
    case when f.from_id is null then 'none' when f.accepted then 'friend' when f.to_id = auth.uid() then 'incoming' else 'outgoing' end
  from auth.users u
  left join public.saves s on s.user_id = u.id
  left join public.friends f on (f.from_id = auth.uid() and f.to_id = u.id) or (f.to_id = auth.uid() and f.from_id = u.id)
  where auth.uid() is not null and u.id <> auth.uid()
    -- the shown name must match the login name, so nobody can pose as someone else
    and u.email = 'u' || lower(rtrim(translate(encode(convert_to(u.raw_user_meta_data->>'username', 'UTF8'), 'base64'), '+/', '-_'), '=')) || '@accounts.blinkarcade.invalid'
    and case when length(trim(q)) >= 2 then position(lower(trim(q)) in lower(u.raw_user_meta_data->>'username')) > 0 else f.from_id is not null end
  order by case when f.to_id = auth.uid() and not f.accepted then 0 else 1 end, 2
  limit 100;
$$;
revoke all on function public.players(text) from public, anon;
grant execute on function public.players(text) to authenticated;
