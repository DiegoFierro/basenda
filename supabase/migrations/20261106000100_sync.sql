-- Frasario: sincronización de datos de usuario (Supabase / Postgres).
-- El contenido (cursos, mazos y tarjetas) NO está en la base: se sirve como JSON estático.
-- Reglas: filas privadas por usuario (RLS), última escritura gana (updated_at del cliente), cursor de descarga con hora
-- del servidor (synced_at), contadores de actividad que solo suben, y límites de tamaño y de cantidad.

-- ---------- estado de repetición espaciada por tarjeta ----------
create table public.sync_cards (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  slug text not null check (slug ~ '^[a-z0-9][a-z0-9-]{0,63}$'),
  pos int not null check (pos between 1 and 100000),
  deck int not null check (deck between 1 and 10000),
  ease real not null check (ease between 1.3 and 4.0),
  interval_days real not null check (interval_days between 0 and 3650),
  reps int not null check (reps between 0 and 100000),
  lapses int not null check (lapses between 0 and 100000),
  due_at timestamptz not null,
  last_at timestamptz not null,
  introduced_at timestamptz not null,
  skills jsonb not null check (jsonb_typeof(skills) = 'object' and pg_column_size(skills) < 512),
  suspended boolean not null default false,
  updated_at timestamptz not null,
  synced_at timestamptz not null default now(),
  primary key (user_id, slug, pos)
);
create index on public.sync_cards (user_id, synced_at);

-- ---------- mazos iniciados y completados ----------
create table public.sync_decks (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  slug text not null check (slug ~ '^[a-z0-9][a-z0-9-]{0,63}$'),
  deck int not null check (deck between 1 and 10000),
  started_at timestamptz,
  completed_at timestamptz,
  updated_at timestamptz not null,
  synced_at timestamptz not null default now(),
  primary key (user_id, slug, deck)
);
create index on public.sync_decks (user_id, synced_at);

-- ---------- notas («mems»), con borrado lógico ----------
create table public.sync_notes (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  slug text not null check (slug ~ '^[a-z0-9][a-z0-9-]{0,63}$'),
  pos int not null check (pos between 1 and 100000),
  text text not null check (char_length(text) <= 500),
  deleted boolean not null default false,
  updated_at timestamptz not null,
  synced_at timestamptz not null default now(),
  primary key (user_id, slug, pos)
);
create index on public.sync_notes (user_id, synced_at);

-- ---------- actividad por curso y día (los contadores solo suben) ----------
create table public.sync_activity (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  slug text not null check (slug ~ '^[a-z0-9][a-z0-9-]{0,63}$'),
  day date not null,
  reviews int not null check (reviews between 0 and 100000),
  correct int not null check (correct between 0 and 100000),
  tests int not null check (tests between 0 and 100000),
  seconds int not null check (seconds between 0 and 86400),
  learned int not null check (learned between 0 and 100000),
  updated_at timestamptz not null,
  synced_at timestamptz not null default now(),
  primary key (user_id, slug, day),
  check (correct <= reviews)
);
create index on public.sync_activity (user_id, synced_at);

-- ---------- ajustes ----------
create table public.sync_settings (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  value jsonb not null check (jsonb_typeof(value) = 'object' and pg_column_size(value) < 4096),
  updated_at timestamptz not null,
  synced_at timestamptz not null default now()
);

-- ---------- reinicios de progreso por curso ----------
create table public.sync_resets (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  slug text not null check (slug ~ '^[a-z0-9][a-z0-9-]{0,63}$'),
  reset_at timestamptz not null,
  synced_at timestamptz not null default now(),
  primary key (user_id, slug)
);
create index on public.sync_resets (user_id, synced_at);

-- ---------- reglas de escritura (triggers) ----------
-- Ninguna fecha puede estar en el futuro; synced_at siempre lo pone el servidor;
-- una escritura más antigua que la guardada se ignora (última escritura gana).
create function public.sync_guard() returns trigger language plpgsql as $$
begin
  new.synced_at := now();
  if new.updated_at > now() + interval '5 minutes' then new.updated_at := now(); end if;
  if tg_op = 'UPDATE' and new.updated_at < old.updated_at then return null; end if;
  return new;
end $$;

create function public.activity_guard() returns trigger language plpgsql as $$
begin
  new.synced_at := now();
  if new.updated_at > now() + interval '5 minutes' then new.updated_at := now(); end if;
  if tg_op = 'UPDATE' then
    new.reviews := greatest(old.reviews, new.reviews); new.correct := greatest(old.correct, new.correct); new.tests := greatest(old.tests, new.tests);
    new.seconds := greatest(old.seconds, new.seconds); new.learned := greatest(old.learned, new.learned);
    new.updated_at := greatest(old.updated_at, new.updated_at);
    if new.correct > new.reviews then new.correct := new.reviews; end if;
  end if;
  return new;
end $$;

create function public.resets_guard() returns trigger language plpgsql as $$
begin
  new.synced_at := now();
  if new.reset_at > now() + interval '5 minutes' then new.reset_at := now(); end if;
  if tg_op = 'UPDATE' then new.reset_at := greatest(old.reset_at, new.reset_at); end if;
  return new;
end $$;

-- Tope de filas por usuario (no se aplica a sync_cards, acotada por curso × tarjeta).
create function public.quota_guard() returns trigger language plpgsql as $$
declare n bigint;
begin
  execute format('select count(*) from public.%I where user_id = $1', tg_table_name) into n using new.user_id;
  if n >= tg_argv[0]::bigint then raise exception 'cuota excedida en %', tg_table_name using errcode = '54000'; end if;
  return new;
end $$;

create trigger guard before insert or update on public.sync_cards for each row execute function public.sync_guard();
create trigger guard before insert or update on public.sync_decks for each row execute function public.sync_guard();
create trigger guard before insert or update on public.sync_notes for each row execute function public.sync_guard();
create trigger guard before insert or update on public.sync_settings for each row execute function public.sync_guard();
create trigger guard before insert or update on public.sync_activity for each row execute function public.activity_guard();
create trigger guard before insert or update on public.sync_resets for each row execute function public.resets_guard();
create trigger quota before insert on public.sync_decks for each row execute function public.quota_guard(50000);
create trigger quota before insert on public.sync_notes for each row execute function public.quota_guard(50000);
create trigger quota before insert on public.sync_activity for each row execute function public.quota_guard(60000);
create trigger quota before insert on public.sync_resets for each row execute function public.quota_guard(500);

-- ---------- acceso ----------
alter table public.sync_cards enable row level security;
alter table public.sync_decks enable row level security;
alter table public.sync_notes enable row level security;
alter table public.sync_activity enable row level security;
alter table public.sync_settings enable row level security;
alter table public.sync_resets enable row level security;

create policy own on public.sync_cards for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy own on public.sync_decks for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy own on public.sync_notes for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy own on public.sync_activity for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy own on public.sync_settings for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy own on public.sync_resets for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

revoke all on public.sync_cards, public.sync_decks, public.sync_notes, public.sync_activity, public.sync_settings, public.sync_resets from anon, public;
grant select, insert, update, delete on public.sync_cards, public.sync_decks, public.sync_notes, public.sync_activity, public.sync_settings, public.sync_resets to authenticated;
