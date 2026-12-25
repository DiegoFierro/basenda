-- 002: repetición espaciada (estilo Anki/Lingvist). Estados siguen siendo DONE/REPEAT/IGNORE.
alter table user_sentence_progress
  add column due_at timestamptz,
  add column interval_days real not null default 0 check (interval_days >= 0),
  add column ease real not null default 2.5 check (ease between 1.3 and 4.0),
  add column lapses int not null default 0;
create index on user_sentence_progress (user_id, collection_id, due_at);

-- racha y objetivo diario
create table daily_activity (
  user_id uuid not null references auth.users(id) on delete cascade,
  day date not null,
  reviewed int not null default 0,
  correct int not null default 0,
  updated_at timestamptz not null default now(),
  primary key (user_id, day)
);
alter table daily_activity enable row level security;
create policy "dueño" on daily_activity for all using (user_id = auth.uid()) with check (user_id = auth.uid());
alter table user_settings add column daily_goal int not null default 20 check (daily_goal between 1 and 500);
alter table user_settings add column theme text not null default 'system' check (theme in ('system','light','dark'));
