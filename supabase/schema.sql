-- Kokan Trip database.
-- Paste this whole file into Supabase > SQL Editor and press Run.
-- Running it again is safe: it updates the rules and never deletes trip data.
-- Afterwards set the trip code (see SETUP.md). Never write the code in this file.

create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

-- "private" is not reachable from the app. It holds the hashes and device sessions.
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

------------------------------------------------------------------------------
-- Tables
------------------------------------------------------------------------------
create table if not exists public.members (
  id uuid primary key default gen_random_uuid(),
  name text not null constraint members_name_length check (char_length(btrim(name)) between 1 and 40),
  is_admin boolean not null default false,
  joined boolean not null default false
);
create unique index if not exists members_name_unique on public.members (lower(btrim(name)));

create table if not exists private.config (
  id integer primary key check (id = 1),
  code_hash text
);
insert into private.config (id) values (1) on conflict do nothing;

create table if not exists private.code_failures (
  user_id uuid not null,
  at timestamptz not null default now()
);
create table if not exists private.member_secrets (
  member_id uuid primary key references public.members (id) on delete cascade,
  pin_hash text,
  failed integer not null default 0,
  locked_until timestamptz
);
create table if not exists private.sessions (
  user_id uuid primary key references auth.users (id) on delete cascade,
  member_id uuid not null references public.members (id) on delete cascade,
  created_at timestamptz not null default now()
);
create index if not exists sessions_member on private.sessions (member_id);

create table if not exists public.trip (
  id integer primary key default 1 constraint trip_single check (id = 1),
  name text not null constraint trip_name_length check (char_length(btrim(name)) between 1 and 80),
  start_date date not null,
  end_date date not null,
  budget_paise integer constraint trip_budget_amount check (budget_paise between 1 and 1000000000),
  advance_paise integer constraint trip_advance_amount check (advance_paise between 1 and 1000000000),
  drive_url text constraint trip_drive_https check (drive_url ~* '^https://[^[:space:]]+$' and char_length(drive_url) <= 2000),
  pool_holder uuid references public.members (id),
  constraint trip_dates check (end_date >= start_date)
);

create table if not exists public.expenses (
  id uuid primary key default gen_random_uuid(),
  description text not null constraint expenses_description_length check (char_length(btrim(description)) between 1 and 200),
  category text not null constraint expenses_category check (category in ('petrol', 'toll', 'stay', 'food', 'ferry', 'activities', 'shopping', 'other')),
  amount_paise integer not null constraint expenses_amount check (amount_paise between 1 and 1000000000),
  spent_on date not null,
  from_pool boolean not null default false,
  payers jsonb not null default '{}',
  shares jsonb not null,
  split_mode text not null default 'equal' constraint expenses_split_mode check (split_mode in ('equal', 'exact')),
  bill_path text constraint expenses_bill_path check (bill_path ~ '^[0-9a-f-]{36}/[^[:space:]]{1,250}$' and bill_path !~ '[.][.]'),
  created_by uuid not null references public.members (id),
  created_at timestamptz not null default now()
);

create table if not exists public.advances (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.members (id),
  amount_paise integer not null constraint advances_amount check (amount_paise between 1 and 1000000000),
  paid_on date not null,
  created_by uuid not null references public.members (id),
  created_at timestamptz not null default now()
);

create table if not exists public.settlements (
  id uuid primary key default gen_random_uuid(),
  from_member uuid not null references public.members (id),
  to_member uuid not null references public.members (id),
  amount_paise integer not null constraint settlements_amount check (amount_paise between 1 and 1000000000),
  created_by uuid not null references public.members (id),
  created_at timestamptz not null default now(),
  constraint settlements_two_people check (from_member <> to_member)
);

create table if not exists public.places (
  id uuid primary key default gen_random_uuid(),
  name text not null constraint places_name_length check (char_length(btrim(name)) between 1 and 200),
  maps_url text constraint places_maps_https check (maps_url ~* '^https://[^[:space:]]+$' and char_length(maps_url) <= 2000),
  note text constraint places_note_length check (char_length(note) <= 2000),
  preferred_day date,
  created_by uuid not null references public.members (id),
  created_at timestamptz not null default now()
);

create table if not exists public.place_votes (
  place_id uuid not null references public.places (id) on delete cascade,
  member_id uuid not null references public.members (id),
  primary key (place_id, member_id)
);

create table if not exists public.photos (
  id uuid primary key default gen_random_uuid(),
  path text not null,
  thumb_path text not null,
  taken_on date not null,
  place_id uuid references public.places (id) on delete set null,
  size_bytes integer not null constraint photos_size check (size_bytes between 0 and 10485760),
  created_by uuid not null references public.members (id),
  created_at timestamptz not null default now(),
  constraint photos_own_folder check (
    starts_with(path, created_by::text || '/') and starts_with(thumb_path, created_by::text || '/')
    and path !~ '[.][.]' and thumb_path !~ '[.][.]' and char_length(path) <= 300 and char_length(thumb_path) <= 300)
);

create table if not exists public.videos (
  id uuid primary key default gen_random_uuid(),
  title text not null constraint videos_title_length check (char_length(btrim(title)) between 1 and 200),
  url text not null constraint videos_url_https check (url ~* '^https://[^[:space:]]+$' and char_length(url) <= 2000),
  taken_on date not null,
  place_id uuid references public.places (id) on delete set null,
  created_by uuid not null references public.members (id),
  created_at timestamptz not null default now()
);

create table if not exists public.plan_items (
  id uuid primary key default gen_random_uuid(),
  day date not null,
  time text constraint plan_items_time check (time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  title text not null constraint plan_items_title_length check (char_length(btrim(title)) between 1 and 200),
  place_id uuid references public.places (id) on delete set null,
  notes text constraint plan_items_notes_length check (char_length(notes) <= 2000),
  maps_url text constraint plan_items_maps_https check (maps_url ~* '^https://[^[:space:]]+$' and char_length(maps_url) <= 2000),
  created_by uuid not null references public.members (id),
  created_at timestamptz not null default now()
);

create table if not exists public.bookings (
  id uuid primary key default gen_random_uuid(),
  name text not null constraint bookings_name_length check (char_length(btrim(name)) between 1 and 200),
  address text constraint bookings_address_length check (char_length(address) <= 500),
  phone text constraint bookings_phone_length check (char_length(phone) <= 50),
  check_in text constraint bookings_check_in check (check_in ~ '^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])T([01][0-9]|2[0-3]):[0-5][0-9]$'),
  total_paise integer not null constraint bookings_total_amount check (total_paise between 1 and 1000000000),
  advance_paise integer not null default 0,
  notes text constraint bookings_notes_length check (char_length(notes) <= 2000),
  created_by uuid not null references public.members (id),
  created_at timestamptz not null default now(),
  constraint bookings_advance check (advance_paise between 0 and total_paise)
);

-- First run only. Names changed later in the app are left alone.
insert into public.members (name, is_admin)
select n, n = 'Mayur' from unnest(array['Mayur', 'Pranita', 'Rutuja', 'Anjali', 'Rupesh', 'Sonu']) as n
where not exists (select 1 from public.members);
insert into public.trip (id, name, start_date, end_date, pool_holder)
values (1, 'Kokan Trip', '2027-01-02', '2027-01-07', (select id from public.members where is_admin order by name limit 1))
on conflict (id) do nothing;

------------------------------------------------------------------------------
-- Who is asking? (used by the security rules)
------------------------------------------------------------------------------
create or replace function private.my_member() returns uuid
language sql stable security definer set search_path = '' as $$
  select member_id from private.sessions where user_id = auth.uid()
$$;

create or replace function private.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from private.sessions s join public.members m on m.id = s.member_id
                 where s.user_id = auth.uid() and m.is_admin)
$$;

create or replace function private.media_used() returns bigint
language sql stable security definer set search_path = '' as $$
  select coalesce(sum((metadata ->> 'size')::bigint), 0)::bigint from storage.objects where bucket_id = 'media'
$$;

create or replace function private.media_has_room() returns boolean
language sql stable security definer set search_path = '' as $$
  select private.media_used() < 900 * 1024 * 1024
$$;

------------------------------------------------------------------------------
-- Checks that need to look at other rows
------------------------------------------------------------------------------
create or replace function private.keep_author() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.id <> old.id or new.created_by <> old.created_by then
    raise exception 'The person who added an entry cannot be changed.';
  end if;
  new.created_at := old.created_at;
  return new;
end $$;

-- Raises unless the split is {member id: whole paise, ...} adding up to total.
create or replace function private.check_split(split jsonb, total integer, what text) returns void
language plpgsql security definer set search_path = '' as $$
declare k text; v jsonb; n numeric; added numeric := 0;
begin
  if jsonb_typeof(split) is distinct from 'object' or split = '{}' then
    raise exception 'Choose at least one person for %.', what;
  end if;
  for k, v in select * from jsonb_each(split) loop
    -- The lock stops this member being removed at the same moment.
    perform 1 from public.members where id::text = k for key share;
    if not found then raise exception 'Someone in % is no longer in the trip.', what; end if;
    if jsonb_typeof(v) <> 'number' then raise exception 'The amounts in % are not valid.', what; end if;
    n := (v #>> '{}')::numeric;
    if n < 0 or n <> trunc(n) then raise exception 'The amounts in % are not valid.', what; end if;
    added := added + n;
  end loop;
  if added is distinct from total::numeric then
    raise exception 'The amounts in % do not add up to the total.', what;
  end if;
end $$;

create or replace function private.check_expense() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform private.check_split(new.shares, new.amount_paise, 'the split');
  if new.from_pool then
    if new.payers is distinct from '{}'::jsonb then
      raise exception 'An expense paid from the pool cannot also have payers.';
    end if;
  else
    perform private.check_split(new.payers, new.amount_paise, 'who paid');
  end if;
  return new;
end $$;

create or replace function private.vote_for_own_place() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.place_votes (place_id, member_id) values (new.id, new.created_by) on conflict do nothing;
  return null;
end $$;

create or replace function private.check_plan_place() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.place_id is null then return new; end if;
  if tg_op = 'UPDATE' and new.place_id is not distinct from old.place_id then return new; end if;
  if not exists (select 1 from public.places where id = new.place_id) then
    raise exception 'This place was already deleted.';
  end if;
  if (select count(*) from public.place_votes where place_id = new.place_id) < 3 then
    raise exception 'This place is not approved yet. It needs 3 OKs.';
  end if;
  return new;
end $$;

create or replace function private.check_member_delete() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.expenses where payers ? old.id::text or shares ? old.id::text) then
    raise exception 'This person is part of an expense, so they cannot be removed.';
  end if;
  return old;
end $$;

drop trigger if exists check_expense on public.expenses;
create trigger check_expense before insert or update on public.expenses for each row execute function private.check_expense();
drop trigger if exists own_vote on public.places;
create trigger own_vote after insert on public.places for each row execute function private.vote_for_own_place();
drop trigger if exists check_plan_place on public.plan_items;
create trigger check_plan_place before insert or update on public.plan_items for each row execute function private.check_plan_place();
drop trigger if exists check_member_delete on public.members;
create trigger check_member_delete before delete on public.members for each row execute function private.check_member_delete();

------------------------------------------------------------------------------
-- Security rules. Everything is granted and revoked by name, so this works
-- the same whichever options were ticked when the Supabase project was created.
------------------------------------------------------------------------------
alter table private.config enable row level security;
alter table private.code_failures enable row level security;
alter table private.member_secrets enable row level security;
alter table private.sessions enable row level security;
grant usage on schema public to authenticated;

do $$
declare
  t text; extra text;
  me constant text := '(select private.my_member())';
  admin constant text := '(select private.is_admin())';
begin
  foreach t in array array['trip', 'members', 'expenses', 'advances', 'settlements', 'photos', 'videos', 'places', 'place_votes', 'plan_items', 'bookings'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('drop policy if exists "read" on public.%I', t);
    execute format('drop policy if exists "add" on public.%I', t);
    execute format('drop policy if exists "change" on public.%I', t);
    execute format('drop policy if exists "delete" on public.%I', t);
    execute format('create policy "read" on public.%I for select to authenticated using (%s is not null)', t, me);
  end loop;

  foreach t in array array['expenses', 'advances', 'settlements', 'photos', 'videos', 'places', 'plan_items', 'bookings'] loop
    extra := case t
      when 'advances' then format('(member_id = %s or %s)', me, admin)
      when 'settlements' then format('to_member = %s', me) -- Only the person who received the money can record it. Not even the admin can do it for them.
      else 'true' end;
    execute format('grant insert, update, delete on public.%I to authenticated', t);
    execute format('create policy "add" on public.%I for insert to authenticated with check (created_by = %s and %s)', t, me, extra);
    execute format('create policy "change" on public.%1$I for update to authenticated using (created_by = %2$s or %3$s) with check ((created_by = %2$s or %3$s) and %4$s)', t, me, admin, extra);
    execute format('create policy "delete" on public.%I for delete to authenticated using (created_by = %s or %s)', t, me, admin);
    execute format('drop trigger if exists keep_author on public.%I', t);
    execute format('create trigger keep_author before update on public.%I for each row execute function private.keep_author()', t);
  end loop;
end $$;

grant update on public.trip to authenticated;
create policy "change" on public.trip for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));

-- The admin can add, rename and remove people, but not change who is admin or who has joined.
grant insert, delete, update (name) on public.members to authenticated;
create policy "add" on public.members for insert to authenticated with check ((select private.is_admin()) and not is_admin and not joined);
create policy "change" on public.members for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy "delete" on public.members for delete to authenticated using ((select private.is_admin()) and not is_admin);

grant insert, delete on public.place_votes to authenticated;
create policy "add" on public.place_votes for insert to authenticated with check (member_id = (select private.my_member()));
create policy "delete" on public.place_votes for delete to authenticated using (member_id = (select private.my_member()));

------------------------------------------------------------------------------
-- Joining. Wrong tries are returned as a status, never raised: an exception
-- would undo the failure count.
------------------------------------------------------------------------------
create or replace function private.clean_code(code text) returns text
language sql immutable set search_path = '' as $$
  select upper(regexp_replace(left(coalesce(code, ''), 200), '[[:space:]]', '', 'g'))
$$;

create or replace function private.check_code(code text) returns text
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); h text; everyone integer; mine integer;
begin
  if uid is null or not exists (select 1 from auth.users where id = uid) then return 'auth'; end if;
  -- This lock makes checks run one at a time. It also fails in a read-only (GET)
  -- request, where failures could not be counted.
  select code_hash into h from private.config where id = 1 for update;
  if h is null then return 'not_ready'; end if;
  delete from private.code_failures where at < now() - interval '10 minutes';
  select count(*), count(*) filter (where user_id = uid) into everyone, mine from private.code_failures;
  -- Old failures expire, so nobody is locked out for good. Phones already joined are not affected.
  if mine >= 5 or everyone >= 100 then return 'throttled'; end if;
  if extensions.crypt(private.clean_code(code), h) = h then return 'ok'; end if;
  insert into private.code_failures (user_id) values (uid);
  return 'wrong_code';
end $$;

create or replace function public.list_members(code text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare st text := private.check_code(code);
begin
  if st <> 'ok' then return jsonb_build_object('status', st); end if;
  return jsonb_build_object('status', 'ok', 'members',
    (select coalesce(jsonb_agg(to_jsonb(m) order by m.is_admin desc, m.name), '[]') from public.members m));
end $$;

create or replace function public.join_trip(code text, member_id uuid, pin text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
#variable_conflict use_column
declare st text := private.check_code(code); s private.member_secrets; who uuid := join_trip.member_id;
begin
  if st <> 'ok' then return jsonb_build_object('status', st); end if;
  if coalesce(pin, '') !~ '^[0-9]{4}$' then return jsonb_build_object('status', 'bad_pin'); end if;
  perform 1 from public.members where id = who for key share;
  if not found then return jsonb_build_object('status', 'no_member'); end if;

  insert into private.member_secrets (member_id) values (who) on conflict do nothing;
  -- Two phones claiming the same name queue here; the second must match the first one's PIN.
  select * into s from private.member_secrets x where x.member_id = who for update;
  if s.locked_until > now() then
    return jsonb_build_object('status', 'locked', 'minutes', ceil(extract(epoch from s.locked_until - now()) / 60)::integer);
  end if;
  if s.pin_hash is null then
    update private.member_secrets x set pin_hash = extensions.crypt(pin, extensions.gen_salt('bf', 8)), failed = 0, locked_until = null where x.member_id = who;
    update public.members set joined = true where id = who;
  elsif extensions.crypt(pin, s.pin_hash) <> s.pin_hash then
    if s.failed + 1 >= 5 then
      update private.member_secrets x set failed = 0, locked_until = now() + interval '15 minutes' where x.member_id = who;
      return jsonb_build_object('status', 'locked', 'minutes', 15);
    end if;
    update private.member_secrets x set failed = s.failed + 1 where x.member_id = who;
    return jsonb_build_object('status', 'wrong_pin', 'left', 4 - s.failed);
  else
    update private.member_secrets x set failed = 0, locked_until = null where x.member_id = who;
  end if;
  insert into private.sessions as x (user_id, member_id) values (auth.uid(), who)
    on conflict (user_id) do update set member_id = excluded.member_id;
  return jsonb_build_object('status', 'ok', 'member_id', who);
end $$;

create or replace function public.leave_trip() returns void
language sql volatile security definer set search_path = '' as $$
  delete from private.sessions where user_id = auth.uid()
$$;

create or replace function public.current_member() returns uuid
language sql stable security definer set search_path = '' as $$
  select private.my_member()
$$;

create or replace function private.clear_pin(who uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from private.member_secrets where member_id = who;
  delete from private.sessions where member_id = who;
  update public.members set joined = false where id = who;
end $$;

create or replace function public.reset_pin(member_id uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
begin
  if not private.is_admin() then raise exception 'Only the admin can reset a PIN.'; end if;
  -- Otherwise anyone with the trip code could claim the admin's name.
  if reset_pin.member_id = private.my_member() then raise exception 'Reset your own PIN in Supabase. See SETUP.md.'; end if;
  if not exists (select 1 from public.members m where m.id = reset_pin.member_id) then
    raise exception 'That person is not in the trip.';
  end if;
  perform private.clear_pin(reset_pin.member_id);
end $$;

create or replace function public.storage_used() returns bigint
language plpgsql stable security definer set search_path = '' as $$
begin
  if private.my_member() is null then raise exception 'Please join again.'; end if;
  return private.media_used();
end $$;

-- Everything the app shows, from one moment in time. Null when this device has not joined.
-- Runs as the caller, so the security rules above still apply.
create or replace function public.load_trip() returns jsonb
language sql stable security invoker set search_path = '' as $$
  select case when public.current_member() is null then null else jsonb_build_object(
    'trip', (select to_jsonb(t) from public.trip t where id = 1),
    'members', (select coalesce(jsonb_agg(to_jsonb(t) order by t.is_admin desc, t.name), '[]') from public.members t),
    'expenses', (select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at, t.id), '[]') from public.expenses t),
    'advances', (select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at, t.id), '[]') from public.advances t),
    'settlements', (select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at, t.id), '[]') from public.settlements t),
    'photos', (select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at, t.id), '[]') from public.photos t),
    'videos', (select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at, t.id), '[]') from public.videos t),
    'places', (select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at, t.id), '[]') from public.places t),
    'place_votes', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.place_votes t),
    'plan_items', (select coalesce(jsonb_agg(to_jsonb(t) order by t.day, t.time nulls last, t.created_at), '[]') from public.plan_items t),
    'bookings', (select coalesce(jsonb_agg(to_jsonb(t) order by t.check_in nulls last, t.created_at), '[]') from public.bookings t)
  ) end
$$;

-- For the owner, in the SQL Editor only.
create or replace function private.set_trip_code(code text) returns text
language plpgsql security definer set search_path = '' as $$
declare c text := private.clean_code(code);
begin
  if char_length(c) < 8 or octet_length(c) > 72 then
    raise exception 'Use a trip code of 8 to 72 letters and numbers. Spaces do not count.';
  end if;
  update private.config set code_hash = extensions.crypt(c, extensions.gen_salt('bf', 8)) where id = 1;
  delete from private.code_failures;
  return 'Trip code saved.';
end $$;

-- Sets a new PIN directly, so the name is never open for someone else to claim.
create or replace function private.set_pin(member_name text, new_pin text) returns text
language plpgsql security definer set search_path = '' as $$
declare who uuid;
begin
  select id into who from public.members where lower(btrim(name)) = lower(btrim(member_name));
  if who is null then raise exception 'No member is called %.', member_name; end if;
  if coalesce(new_pin, '') !~ '^[0-9]{4}$' then raise exception 'The PIN must be 4 digits, in quotes.'; end if;
  perform private.clear_pin(who);
  insert into private.member_secrets (member_id, pin_hash) values (who, extensions.crypt(new_pin, extensions.gen_salt('bf', 8)));
  update public.members set joined = true where id = who;
  return 'PIN saved. Join again on every phone with the new PIN.';
end $$;

-- Functions can be called by everyone unless that is taken away.
revoke all on all functions in schema private from public, anon, authenticated;
revoke all on all tables in schema private from public, anon, authenticated;
grant execute on function private.my_member(), private.is_admin(), private.media_has_room() to authenticated;
revoke all on function public.list_members(text), public.join_trip(text, uuid, text), public.leave_trip(), public.current_member(),
  public.reset_pin(uuid), public.storage_used(), public.load_trip() from public, anon, authenticated;
grant execute on function public.list_members(text), public.join_trip(text, uuid, text), public.leave_trip(), public.current_member(),
  public.reset_pin(uuid), public.storage_used(), public.load_trip() to authenticated;

------------------------------------------------------------------------------
-- Photo and bill files
------------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('media', 'media', false, 5242880, array['image/jpeg', 'image/webp'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "trip media read" on storage.objects;
create policy "trip media read" on storage.objects for select to authenticated
  using (bucket_id = 'media' and (select private.my_member()) is not null);
drop policy if exists "trip media add" on storage.objects;
create policy "trip media add" on storage.objects for insert to authenticated
  with check (bucket_id = 'media' and (storage.foldername(name))[1] = (select private.my_member())::text and (select private.media_has_room()));
drop policy if exists "trip media delete" on storage.objects;
create policy "trip media delete" on storage.objects for delete to authenticated
  using (bucket_id = 'media' and ((storage.foldername(name))[1] = (select private.my_member())::text or (select private.is_admin())));

------------------------------------------------------------------------------
-- Live updates
------------------------------------------------------------------------------
do $$
declare t text;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime' and not puballtables) then return; end if;
  foreach t in array array['trip', 'members', 'expenses', 'advances', 'settlements', 'photos', 'videos', 'places', 'place_votes', 'plan_items', 'bookings'] loop
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

-- Ask the API to notice the new functions straight away.
notify pgrst, 'reload schema';
select 'Kokan Trip database is ready.' as result;
