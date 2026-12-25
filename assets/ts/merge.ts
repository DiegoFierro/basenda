/* Reglas de fusión y conversión de filas para la sincronización. Funciones puras (se prueban con node). */
import type { Activity, DeckState, Note, Skill, Srs } from "./types";

export const iso = (ms: number) => new Date(ms).toISOString();
export const toMs = (s: string | null | undefined): number | null => (s ? Date.parse(s) : null);

/** Última escritura gana. Devuelve true si la versión remota debe reemplazar a la local. */
export const remoteWins = (localMs: number | undefined, remoteMs: number) => localMs === undefined || remoteMs > localMs;
/** Una fila anterior (o igual) al último reinicio del curso se descarta. */
export const wipedByReset = (rowMs: number, resetMs: number | undefined) => resetMs !== undefined && rowMs <= resetMs;

const clampPair = (pair: unknown): [number, number] => {
  const arr = Array.isArray(pair) ? pair : [];
  return [Math.max(0, Number(arr[0]) || 0), Math.max(0, Number(arr[1]) || 0)];
};

const clampSkills = (s: Partial<Record<Skill, [number, number]>>): Record<Skill, [number, number]> => ({
  quiz: clampPair(s.quiz),
  listen: clampPair(s.listen),
  match: clampPair(s.match),
  write: clampPair(s.write),
});

const toSkills = (j: any): Record<Skill, [number, number]> => ({
  quiz: clampPair(j?.quiz),
  listen: clampPair(j?.listen),
  match: clampPair(j?.match),
  write: clampPair(j?.write),
});

/* ---------- tarjetas (estado SRS) ---------- */
export const srsToRow = (s: Srs, userId: string) => ({
  user_id: userId, slug: s.slug, pos: s.pos, deck: s.deck, ease: s.ease, interval_days: s.interval, reps: s.reps, lapses: s.lapses,
  due_at: iso(s.due), last_at: iso(s.last), introduced_at: iso(s.introduced), skills: clampSkills(s.skills), suspended: !!s.suspended, updated_at: iso(s.updated),
});
export const rowToSrs = (r: any): Srs => ({
  id: `${r.slug}:${r.pos}`, slug: r.slug, pos: r.pos, deck: r.deck, ease: r.ease, interval: r.interval_days, reps: r.reps, lapses: r.lapses,
  due: toMs(r.due_at) ?? 0, last: toMs(r.last_at) ?? 0, introduced: toMs(r.introduced_at) ?? 0, skills: toSkills(r.skills), suspended: !!r.suspended, updated: toMs(r.updated_at) ?? 0,
});

/* ---------- cursos ---------- */
export const deckToRow = (d: DeckState, userId: string) => ({ user_id: userId, slug: d.slug, deck: d.deck, started_at: d.started ? iso(d.started) : null, completed_at: d.completed ? iso(d.completed) : null, updated_at: iso(d.updated) });
export const rowToDeck = (r: any): DeckState => {
  const d: DeckState = { id: `${r.slug}:${r.deck}`, slug: r.slug, deck: r.deck, updated: toMs(r.updated_at) ?? 0 };
  const st = toMs(r.started_at), co = toMs(r.completed_at);
  if (st !== null) d.started = st; if (co !== null) d.completed = co;
  return d;
};

/* ---------- notas ---------- */
export const noteToRow = (n: Note, userId: string) => ({ user_id: userId, slug: n.slug, pos: n.pos, text: n.text.slice(0, 500), deleted: !!n.deleted, updated_at: iso(n.updated) });
export const rowToNote = (r: any): Note => ({ id: `${r.slug}:${r.pos}`, slug: r.slug, pos: r.pos, text: r.text, deleted: !!r.deleted, updated: toMs(r.updated_at) ?? 0 });

/* ---------- actividad ---------- */
export const activityToRow = (a: Activity, userId: string) => ({
  user_id: userId, slug: a.slug, day: a.day, reviews: a.reviews, correct: Math.min(a.correct, a.reviews), tests: a.tests, seconds: Math.min(86400, Math.round(a.seconds)), learned: a.learned, updated_at: iso(a.updated),
});
export const rowToActivity = (r: any): Activity => ({ id: `${r.slug}:${r.day}`, slug: r.slug, day: r.day, reviews: r.reviews, correct: r.correct, tests: r.tests, seconds: r.seconds, learned: r.learned, updated: toMs(r.updated_at) ?? 0 });
/** Los contadores de un mismo día se fusionan con el máximo. */
export const mergeActivity = (a: Activity | undefined, b: Activity): Activity => !a ? b : ({
  ...b, reviews: Math.max(a.reviews, b.reviews), correct: Math.max(a.correct, b.correct), tests: Math.max(a.tests, b.tests), seconds: Math.max(a.seconds, b.seconds), learned: Math.max(a.learned, b.learned),
});
export const sameActivity = (a: Activity, b: Activity) => a.reviews === b.reviews && a.correct === b.correct && a.tests === b.tests && a.seconds === b.seconds && a.learned === b.learned;

export const chunk = <T>(a: T[], n: number): T[][] => { const o: T[][] = []; for (let i = 0; i < a.length; i += n) o.push(a.slice(i, i + n)); return o; };
