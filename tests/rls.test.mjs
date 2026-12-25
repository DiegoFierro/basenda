// Pruebas de las reglas de acceso y de los triggers contra Postgres real (PGlite, en memoria).
// Simula Supabase: esquema auth, auth.uid() leyendo el claim "sub", y los roles anon/authenticated.
import { PGlite } from "@electric-sql/pglite";
import { readdirSync, readFileSync } from "node:fs";
import { test, before } from "node:test";
import assert from "node:assert/strict";

const A = "11111111-1111-1111-1111-111111111111", B = "22222222-2222-2222-2222-222222222222";
const TABLES = ["sync_cards", "sync_decks", "sync_notes", "sync_activity", "sync_settings", "sync_resets"];
let db;
const as = async (uid) => { await db.exec("reset role"); await db.query("select set_config('request.jwt.claim.sub', $1, false)", [uid ?? ""]); await db.exec("set role authenticated"); };
const asAnon = async () => { await db.exec("reset role"); await db.exec("set role anon"); };
const rejects = (fn, re) => assert.rejects(fn, re);
const dir = new URL("../supabase/migrations/", import.meta.url);

before(async () => {
  db = new PGlite();
  await db.exec(`
    create role anon nologin; create role authenticated nologin;
    create schema auth;
    create table auth.users (id uuid primary key, email text);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant usage on schema auth to authenticated, anon; grant usage on schema public to authenticated, anon;
    grant execute on function auth.uid() to authenticated, anon;
    insert into auth.users values ('${A}','a@example.test'), ('${B}','b@example.test');
  `);
  for (const f of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) await db.exec(readFileSync(new URL(f, dir), "utf8"));
});

const card = (uid, pos, o = {}) => {
  const v = { slug: "fr", deck: 1, ease: 2.5, interval_days: 1, reps: 1, lapses: 0, skills: "{\"quiz\":[1,1],\"listen\":[0,0],\"write\":[0,0]}", ...o };
  return `insert into sync_cards (user_id, slug, pos, deck, ease, interval_days, reps, lapses, due_at, last_at, introduced_at, skills, updated_at)
          values ('${uid}', '${v.slug}', ${pos}, ${v.deck}, ${v.ease}, ${v.interval_days}, ${v.reps}, ${v.lapses}, now(), now(), now(), '${v.skills}', ${v.updated ?? "now()"})`;
};

test("un usuario solo ve y modifica sus propias tarjetas", async () => {
  await as(A); await db.exec(card(A, 1)); await db.exec(card(A, 2));
  await as(B);
  assert.equal((await db.query("select * from sync_cards")).rows.length, 0, "B no debe ver nada de A");
  assert.equal((await db.query("update sync_cards set ease = 2.0 returning *")).rows.length, 0, "B no debe poder actualizar");
  assert.equal((await db.query("delete from sync_cards returning *")).rows.length, 0, "B no debe poder borrar");
  await as(A); assert.equal((await db.query("select * from sync_cards")).rows.length, 2);
});

test("todas las tablas aíslan a los usuarios", async () => {
  await as(A);
  await db.exec(`insert into sync_decks (slug, deck, completed_at, updated_at) values ('fr', 1, now(), now())`);
  await db.exec(`insert into sync_notes (slug, pos, text, updated_at) values ('fr', 1, 'nota', now())`);
  await db.exec(`insert into sync_activity (slug, day, reviews, correct, tests, seconds, learned, updated_at) values ('fr', '2026-11-05', 5, 4, 20, 120, 5, now())`);
  await db.exec(`insert into sync_settings (value, updated_at) values ('{"theme":"dark"}', now())`);
  await db.exec(`insert into sync_resets (slug, reset_at) values ('de', now())`);
  await as(B);
  for (const t of TABLES) assert.equal((await db.query(`select * from ${t}`)).rows.length, 0, t);
});

test("no se puede escribir con el user_id de otra persona", async () => {
  await as(B);
  await rejects(() => db.exec(card(A, 9)), /row-level security/);
  await rejects(() => db.exec(`insert into sync_settings (user_id, value, updated_at) values ('${A}', '{}', now())`), /row-level security/);
  await rejects(() => db.exec(`insert into sync_notes (user_id, slug, pos, text, updated_at) values ('${A}', 'fr', 1, 'x', now())`), /row-level security/);
});

test("sin sesión (anon) no hay acceso a ninguna tabla", async () => {
  await asAnon();
  for (const t of TABLES) await rejects(() => db.query(`select * from ${t}`), /permission denied/);
});

test("authenticated sin claim (sin usuario) no ve nada ni escribe", async () => {
  await as("");
  assert.equal((await db.query("select * from sync_cards")).rows.length, 0);
  await rejects(() => db.exec(card(A, 5)), /row-level security|null value/);
});

test("última escritura gana: una escritura vieja se ignora y una nueva se aplica", async () => {
  await as(A);
  await db.exec("update sync_cards set interval_days = 9, updated_at = now() + interval '1 minute' where pos = 1");
  await db.exec("update sync_cards set interval_days = 2, updated_at = now() - interval '1 hour' where pos = 1");
  assert.equal((await db.query("select interval_days from sync_cards where pos = 1")).rows[0].interval_days, 9, "la escritura antigua no debe pisar la nueva");
  await db.exec("update sync_cards set interval_days = 20, updated_at = now() + interval '2 minutes' where pos = 1");
  assert.equal((await db.query("select interval_days from sync_cards where pos = 1")).rows[0].interval_days, 20);
});

test("las fechas futuras se recortan y synced_at lo pone el servidor", async () => {
  await as(A);
  await db.exec(card(A, 50, { updated: "now() + interval '30 days'" }).replace("introduced_at, skills, updated_at)", "introduced_at, skills, updated_at, synced_at)").replace(/\)$/, ", '2000-01-01')"));
  const r = (await db.query("select updated_at, synced_at, now() as n from sync_cards where pos = 50")).rows[0];
  assert.ok(new Date(r.updated_at) <= new Date(new Date(r.n).getTime() + 1000), "updated_at no puede quedar en el futuro");
  assert.ok(new Date(r.synced_at).getFullYear() >= 2026, "synced_at no puede venir del cliente");
});

test("validaciones: facilidad, intervalo, posición, curso, tamaños", async () => {
  await as(A);
  await rejects(() => db.exec(card(A, 3, { ease: 1.0 })), /check/);
  await rejects(() => db.exec(card(A, 3, { ease: 5 })), /check/);
  await rejects(() => db.exec(card(A, 3, { interval_days: -1 })), /check/);
  await rejects(() => db.exec(card(A, 0)), /check/);
  await rejects(() => db.exec(card(A, 3, { slug: "Francés!" })), /check/);
  await rejects(() => db.exec(card(A, 3, { deck: 0 })), /check/);
  await rejects(() => db.exec(card(A, 3, { skills: "[1,2]" })), /check/);
  await rejects(() => db.exec(`insert into sync_notes (slug, pos, text, updated_at) values ('fr', 2, repeat('x', 501), now())`), /check/);
  await rejects(() => db.exec(`insert into sync_activity (slug, day, reviews, correct, tests, seconds, learned, updated_at) values ('fr', '2026-11-06', 2, 3, 5, 10, 0, now())`), /check/);
  await rejects(() => db.exec(`insert into sync_activity (slug, day, reviews, correct, tests, seconds, learned, updated_at) values ('fr', '2026-11-06', 2, 1, 5, 99999, 0, now())`), /check/);
  await rejects(() => db.exec(`insert into sync_settings (user_id, value, updated_at) values ('${A}', '[1]', now()) on conflict do nothing`), /check|row-level/);
});

test("actividad: los contadores solo suben y los aciertos nunca superan los repasos", async () => {
  await as(A);
  await db.exec(`insert into sync_activity (user_id, slug, day, reviews, correct, tests, seconds, learned, updated_at) values ('${A}', 'fr', '2026-11-05', 3, 2, 8, 60, 0, now())
                 on conflict (user_id, slug, day) do update set reviews = excluded.reviews, correct = excluded.correct, tests = excluded.tests, seconds = excluded.seconds, learned = excluded.learned, updated_at = excluded.updated_at`);
  const r = (await db.query("select reviews, correct, tests, seconds, learned from sync_activity where slug = 'fr' and day = '2026-11-05'")).rows[0];
  assert.deepEqual([r.reviews, r.correct, r.tests, r.seconds, r.learned], [5, 4, 20, 120, 5], "gana el mayor de cada contador");
});

test("reinicios: la fecha solo avanza", async () => {
  await as(A);
  await db.exec(`update sync_resets set reset_at = now() - interval '1 day' where slug = 'de'`);
  assert.equal((await db.query("select reset_at > now() - interval '1 hour' as ok from sync_resets where slug = 'de'")).rows[0].ok, true);
});

test("cuotas por usuario en tablas pequeñas", async () => {
  await as(A);
  await db.exec(`insert into sync_resets (slug, reset_at) select 'c' || g, now() from generate_series(1, 499) g`);
  await rejects(() => db.exec(`insert into sync_resets (slug, reset_at) values ('extra', now())`), /cuota/);
  await as(B); await db.exec(`insert into sync_resets (slug, reset_at) values ('de', now())`);
});

test("borrar la cuenta elimina todos sus datos (cascada) y no toca los de otros", async () => {
  await as(B); await db.exec(card(B, 1));
  await db.exec("reset role");
  await db.exec(`delete from auth.users where id = '${A}'`);
  for (const t of TABLES) assert.equal((await db.query(`select count(*)::int n from ${t} where user_id = '${A}'`)).rows[0].n, 0, t);
  assert.equal((await db.query(`select count(*)::int n from sync_cards where user_id = '${B}'`)).rows[0].n, 1, "los datos de B se conservan");
});
