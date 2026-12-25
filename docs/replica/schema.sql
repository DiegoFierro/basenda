-- 10,000 sentences clone: schema (Postgres / Supabase)
-- Contenido compartido (solo lectura para usuarios) + datos de usuario con RLS.

create extension if not exists pgcrypto;

-- ---------- contenido compartido ----------
create table collections (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,                    -- p.ej. 'fr-for-es'
  target_lang text not null,                    -- idioma que se aprende (BCP-47)
  source_lang text not null,                    -- idioma que ya sabes
  title text not null,
  sentence_count int not null default 0,
  version int not null default 1,               -- sube al regenerar el corpus
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (target_lang, source_lang)
);

create table sentence_pairs (
  id uuid primary key default gen_random_uuid(),
  collection_id uuid not null references collections(id) on delete cascade,
  position int not null,                        -- orden de complejidad (1 = más fácil)
  source_text text not null,
  target_text text not null,
  target_tokens jsonb not null,                 -- palabras ya tokenizadas (evita tokenizar en el cliente)
  source_tatoeba_id bigint,
  target_tatoeba_id bigint,
  source_author text,                           -- atribución CC-BY 2.0
  target_author text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (collection_id, position),
  check (position > 0)
);
create index on sentence_pairs (collection_id, position);

-- ---------- datos de usuario ----------
-- user_id referencia auth.users (Supabase Auth). Sin cuenta, todo vive solo en el dispositivo.
create table user_sentence_progress (
  user_id uuid not null references auth.users(id) on delete cascade,
  pair_id uuid not null references sentence_pairs(id) on delete cascade,
  collection_id uuid not null references collections(id) on delete cascade,
  status text not null default 'REPEAT'
    check (status in ('DONE','REPEAT','IGNORE')),  -- TODO = ausencia de fila
  attempts int not null default 0,
  last_attempt_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, pair_id)                 -- excepción deliberada al id uuid: tabla de unión
);
create index on user_sentence_progress (user_id, collection_id, status);
create index on user_sentence_progress (pair_id);

create table annotations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  collection_id uuid not null references collections(id) on delete cascade,
  text text not null,                            -- texto libre, gramaticalmente neutro
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on annotations (user_id, collection_id);

create table annotation_words (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  annotation_id uuid not null references annotations(id) on delete cascade,
  pair_id uuid not null references sentence_pairs(id) on delete cascade,
  word_index int not null,
  word_norm text not null,                       -- minúsculas, sin puntuación
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (annotation_id, pair_id, word_index)
);
create index on annotation_words (user_id, word_norm);
create index on annotation_words (pair_id);

create table user_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  tts_enabled boolean not null default true,
  tts_rate real not null default 1.0 check (tts_rate between 0.5 and 2.0),
  repeat_limit int not null default 20 check (repeat_limit between 1 and 500), -- SUPUESTO: el valor original no está documentado
  skip_below_position int not null default 0 check (skip_below_position >= 0),
  updated_at timestamptz not null default now()
);

-- ---------- acceso (RLS) ----------
alter table collections enable row level security;
alter table sentence_pairs enable row level security;
create policy "lectura pública" on collections for select using (true);
create policy "lectura pública" on sentence_pairs for select using (true);
-- escritura de contenido: solo service role (importador), sin políticas de insert/update.

alter table user_sentence_progress enable row level security;
alter table annotations enable row level security;
alter table annotation_words enable row level security;
alter table user_settings enable row level security;

create policy "dueño" on user_sentence_progress for all
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "dueño" on annotations for all
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "dueño" on annotation_words for all
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "dueño" on user_settings for all
  using (user_id = auth.uid()) with check (user_id = auth.uid());
