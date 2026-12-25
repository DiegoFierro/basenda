-- Datos ficticios SOLO para desarrollo local (supabase db reset). No contiene personas reales.
insert into auth.users (id, email) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'ana@example.test'),
  ('bbbbbbbb-0000-0000-0000-000000000002', 'beto@example.test')
on conflict (id) do nothing;

insert into public.sync_cards (user_id, slug, pos, deck, ease, interval_days, reps, lapses, due_at, last_at, introduced_at, skills, updated_at)
select 'aaaaaaaa-0000-0000-0000-000000000001', 'fr', g, 1, 2.5, case when g % 4 = 0 then 0 else 3 end, 2, case when g % 4 = 0 then 1 else 0 end,
       now() + (g - 8) * interval '1 day', now() - interval '1 hour', now() - interval '3 days',
       '{"quiz":[2,2],"listen":[1,2],"write":[1,1]}', now() - interval '1 hour'
from generate_series(1, 20) g on conflict do nothing;

insert into public.sync_decks (user_id, slug, deck, started_at, completed_at, updated_at)
values ('aaaaaaaa-0000-0000-0000-000000000001', 'fr', 1, now() - interval '3 days', now() - interval '3 days', now() - interval '3 days') on conflict do nothing;

insert into public.sync_activity (user_id, slug, day, reviews, correct, tests, seconds, learned, updated_at)
select 'aaaaaaaa-0000-0000-0000-000000000001', 'fr', (current_date - g), 6 + g, 4 + g, 20 + g, 300 + g * 20, case when g = 3 then 20 else 0 end, now() from generate_series(0, 6) g on conflict do nothing;

insert into public.sync_notes (user_id, slug, pos, text, updated_at) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'fr', 2, 'se parece a «a propos»', now()),
  ('bbbbbbbb-0000-0000-0000-000000000002', 'en', 4, 'accident → accidente', now());
