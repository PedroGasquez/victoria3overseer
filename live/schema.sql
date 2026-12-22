-- Live multiplayer matches for the Victoria 3 Overseer (Supabase / PostgreSQL 15+).
-- Paste all of it in Supabase: SQL Editor → New query → Run. Running it again is safe and keeps the matches.
--
-- The page's key is public, so nobody may touch the tables: they sit in a schema the API does not
-- expose, with row level security on and no policy. Everything goes through the functions below, which
-- check the organizer's key or the player's token. Only hashes of those are stored.

create schema if not exists overseer;
revoke all on schema overseer from public;

create table if not exists overseer.matches (
  id text primary key,
  key_hash text not null,
  name text not null default '' check (length(name) <= 80),
  starts_at timestamptz,
  version text not null default '' check (length(version) <= 20),
  mods text not null default '' check (length(mods) <= 300),
  rules text not null default '' check (length(rules) <= 2000),
  rev bigint not null default 1,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index if not exists matches_expires on overseer.matches (expires_at);
create index if not exists matches_created on overseer.matches (created_at);

create table if not exists overseer.seats (
  id bigint generated always as identity primary key,
  match_id text not null references overseer.matches (id) on delete cascade,
  country text not null default '' check (length(country) <= 60),
  player text check (length(player) between 1 and 40),
  sure boolean not null default false,
  token_hash text,
  joined_at timestamptz,
  check (player is not null or (token_hash is null and joined_at is null)),
  unique (match_id, token_hash) -- one country per person
);

alter table overseer.matches enable row level security;
alter table overseer.seats enable row level security;
revoke all on all tables in schema overseer from public;

-- ---------- helpers (not reachable from the page) ----------
create or replace function overseer.hash(p text) returns text
language sql immutable set search_path = '' as $$
  select encode(sha256(convert_to(p, 'UTF8')), 'hex')
$$;

-- One line of text: control characters and runs of spaces become one space.
create or replace function overseer.line(p text, p_max int) returns text
language sql immutable set search_path = '' as $$
  select btrim(left(btrim(regexp_replace(coalesce(p, ''), '[[:cntrl:][:space:]]+', ' ', 'g')), p_max))
$$;

-- Minutes since 1970 (as JSON) → a time from 2020 to two years ahead, or null.
create or replace function overseer.start_of(p jsonb) returns timestamptz
language plpgsql stable set search_path = '' as $$
declare n numeric;
begin
  if jsonb_typeof(p) is distinct from 'number' then return null; end if;
  n := (p #>> '{}')::numeric;
  if n < 26297280 or n > extract(epoch from now() + interval '2 years') / 60 then return null; end if;
  return to_timestamp((round(n) * 60)::double precision);
end $$;

-- A match goes 30 days after its start (or after its last edit, when that is later or there is no start).
create or replace function overseer.expiry(p_start timestamptz) returns timestamptz
language sql stable set search_path = '' as $$
  select greatest(coalesce(p_start, now()), now()) + interval '30 days'
$$;

create or replace function overseer.purge() returns void
language sql set search_path = '' as $$
  delete from overseer.matches where expires_at < now()
$$;

-- The match locked for a change, or an error. p_key null: a player's change.
create or replace function overseer.lock_match(p_id text, p_key text, p_owner boolean) returns void
language plpgsql set search_path = '' as $$
declare h text;
begin
  select key_hash into h from overseer.matches where id = p_id and expires_at >= now() for update;
  if not found then raise exception 'not_found'; end if;
  if p_owner and h is distinct from overseer.hash(p_key) then raise exception 'bad_key'; end if;
end $$;

create or replace function overseer.show(p_id text, p_key text, p_token text) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'id', m.id, 'rev', m.rev, 'name', m.name, 'version', m.version, 'mods', m.mods, 'rules', m.rules,
    'start', floor(extract(epoch from m.starts_at) / 60)::bigint,
    'expires', floor(extract(epoch from m.expires_at) * 1000)::bigint,
    'owner', coalesce(m.key_hash = overseer.hash(p_key), false),
    'seats', coalesce((select jsonb_agg(jsonb_build_object(
        'id', s.id, 'country', s.country, 'player', s.player, 'sure', s.sure,
        'joined', floor(extract(epoch from s.joined_at) * 1000)::bigint,
        'mine', coalesce(s.token_hash = overseer.hash(p_token), false)) order by s.id)
      from overseer.seats s where s.match_id = m.id), '[]'::jsonb))
  from overseer.matches m where m.id = p_id and m.expires_at >= now()
$$;

create or replace function overseer.changed(p_id text) returns void
language sql set search_path = '' as $$
  update overseer.matches set rev = rev + 1 where id = p_id
$$;

-- ---------- what the page can call ----------
-- p_data: {name, start, version, mods, rules, seats: [{country, player, sure}]} → {id, key}. The key is shown only here.
create or replace function public.match_create(p_data jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_id text := left(replace(gen_random_uuid()::text, '-', ''), 12);
  v_key text := replace(gen_random_uuid()::text, '-', '');
  v_start timestamptz := overseer.start_of(p_data -> 'start');
  s jsonb;
begin
  if jsonb_typeof(p_data) is distinct from 'object' or length(p_data::text) > 40000 then raise exception 'bad_data'; end if;
  perform overseer.purge();
  -- Limits for everybody together, so a script cannot fill the database. No addresses are stored.
  if (select count(*) from overseer.matches where created_at > now() - interval '1 hour') >= 100
    or (select count(*) from overseer.matches) >= 5000 then raise exception 'busy'; end if;
  insert into overseer.matches (id, key_hash, name, starts_at, version, mods, rules, expires_at)
  values (v_id, overseer.hash(v_key), overseer.line(p_data ->> 'name', 80), v_start, overseer.line(p_data ->> 'version', 20),
    overseer.line(p_data ->> 'mods', 300), btrim(left(coalesce(p_data ->> 'rules', ''), 2000)), overseer.expiry(v_start));
  if jsonb_typeof(p_data -> 'seats') = 'array' then
    if jsonb_array_length(p_data -> 'seats') > 60 then raise exception 'full'; end if;
    for s in select * from jsonb_array_elements(p_data -> 'seats') loop
      insert into overseer.seats (match_id, country, player, sure, joined_at)
      values (v_id, overseer.line(s ->> 'country', 60), nullif(overseer.line(s ->> 'player', 40), ''),
        overseer.line(s ->> 'player', 40) <> '' and coalesce(s -> 'sure' = 'true'::jsonb, false),
        case when overseer.line(s ->> 'player', 40) <> '' then now() end);
    end loop;
  end if;
  return jsonb_build_object('id', v_id, 'key', v_key);
end $$;

-- p_rev: the version already on screen; when nothing changed the answer is just {"same": true}.
create or replace function public.match_get(p_id text, p_key text default null, p_token text default null, p_rev bigint default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r bigint;
begin
  select rev into r from overseer.matches where id = p_id and expires_at >= now();
  if not found then
    delete from overseer.matches where id = p_id; -- expired
    raise exception 'not_found';
  end if;
  if r = p_rev then return '{"same": true}'::jsonb; end if;
  return overseer.show(p_id, p_key, p_token);
end $$;

create or replace function public.match_update(p_id text, p_key text, p_data jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_start timestamptz := overseer.start_of(p_data -> 'start');
begin
  perform overseer.lock_match(p_id, p_key, true);
  update overseer.matches set name = overseer.line(p_data ->> 'name', 80), starts_at = v_start,
    version = overseer.line(p_data ->> 'version', 20), mods = overseer.line(p_data ->> 'mods', 300),
    rules = btrim(left(coalesce(p_data ->> 'rules', ''), 2000)), expires_at = overseer.expiry(v_start)
  where id = p_id;
  perform overseer.changed(p_id);
  return overseer.show(p_id, p_key, null);
end $$;

-- The organizer's changes to a seat. p_op: add (p_text = country) | remove | free (take the player out) | assign (p_text = player).
create or replace function public.match_seat(p_id text, p_key text, p_op text, p_seat bigint default null, p_text text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  perform overseer.lock_match(p_id, p_key, true);
  if p_op = 'add' then
    if (select count(*) from overseer.seats where match_id = p_id) >= 60 then raise exception 'full'; end if;
    insert into overseer.seats (match_id, country) values (p_id, overseer.line(p_text, 60));
  elsif p_op = 'remove' then
    delete from overseer.seats where id = p_seat and match_id = p_id and player is null;
    get diagnostics n = row_count;
    if n = 0 then raise exception 'taken'; end if;
  elsif p_op = 'free' then
    update overseer.seats set player = null, sure = false, token_hash = null, joined_at = null where id = p_seat and match_id = p_id;
  elsif p_op = 'assign' then
    if overseer.line(p_text, 40) = '' then raise exception 'no_name'; end if;
    update overseer.seats set player = overseer.line(p_text, 40), sure = true, joined_at = now()
    where id = p_seat and match_id = p_id and player is null;
    get diagnostics n = row_count;
    if n = 0 then raise exception 'taken'; end if;
  else raise exception 'bad_data';
  end if;
  perform overseer.changed(p_id);
  return overseer.show(p_id, p_key, null);
end $$;

create or replace function public.match_delete(p_id text, p_key text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform overseer.lock_match(p_id, p_key, true);
  delete from overseer.matches where id = p_id;
end $$;

-- A player takes a free country. p_token: 32+ random characters made by their browser; it is what lets them change or leave it.
create or replace function public.match_take(p_id text, p_token text, p_seat bigint, p_player text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if coalesce(p_token, '') !~ '^[0-9a-f]{32,64}$' then raise exception 'bad_data'; end if;
  if overseer.line(p_player, 40) = '' then raise exception 'no_name'; end if;
  perform overseer.lock_match(p_id, null, false); -- one at a time per match: the first click wins
  if exists (select 1 from overseer.seats where match_id = p_id and token_hash = overseer.hash(p_token)) then raise exception 'one_seat'; end if;
  update overseer.seats set player = overseer.line(p_player, 40), sure = true, token_hash = overseer.hash(p_token), joined_at = now()
  where id = p_seat and match_id = p_id and player is null;
  get diagnostics n = row_count;
  if n = 0 then raise exception 'taken'; end if;
  perform overseer.changed(p_id);
  return overseer.show(p_id, null, p_token);
end $$;

-- A player's own seat: p_sure true (confirmed) | false (maybe) | null (leave it).
create or replace function public.match_mine(p_id text, p_token text, p_sure boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  perform overseer.lock_match(p_id, null, false);
  if p_sure is null then
    update overseer.seats set player = null, sure = false, token_hash = null, joined_at = null
    where match_id = p_id and token_hash = overseer.hash(p_token);
  else
    update overseer.seats set sure = p_sure where match_id = p_id and token_hash = overseer.hash(p_token);
  end if;
  get diagnostics n = row_count;
  if n = 0 then raise exception 'not_yours'; end if;
  perform overseer.changed(p_id);
  return overseer.show(p_id, null, p_token);
end $$;

-- ---------- permissions ----------
revoke all on all functions in schema overseer from public;
do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in ('match_create', 'match_get', 'match_update', 'match_seat', 'match_delete', 'match_take', 'match_mine')
  loop
    execute format('revoke all on function %s from public', f);
    execute format('grant execute on function %s to anon', f);
  end loop;
end $$;

-- Erase expired matches every day, where the scheduler exists (it does in Supabase).
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('overseer-purge', '17 4 * * *', 'select overseer.purge()');
  end if;
exception when others then
  raise notice 'No daily clean-up (%): expired matches are erased when the next one is created.', sqlerrm;
end $$;

notify pgrst, 'reload schema';
