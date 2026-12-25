/* Motor de sesiones: estudio de un curso, repaso por vencimiento y práctica libre con unir parejas integrado. */
import { seedOf, shuffle } from "./grade";
import type { Skill } from "./types";

export interface Item { id: string; skill: Skill }
export type Round = { kind: "present"; ids: string[] } | { kind: "match"; ids: string[] } | { kind: "test"; skill: Skill | "mixed"; items: Item[] };
export type Mode = "study" | "review" | "practice";

export interface Session {
  v: 1; mode: Mode; slug: string; deck?: number; label?: string;
  rounds: Round[]; r: number; queue: Item[];
  firstTry: Record<string, boolean>; errors: Record<string, number>; assisted: Record<string, boolean>;
  total: number; done: number; answered: number; correct: number; startedAt: number; seconds: number;
}

export const CHUNK = 5;
const key = (i: Item) => `${i.id}|${i.skill}`;

function base(mode: Mode, slug: string, rounds: Round[], now: number, extra: Partial<Session> = {}): Session {
  const s: Session = { v: 1, mode, slug, rounds, r: 0, queue: [], firstTry: {}, errors: {}, assisted: {}, total: 0, done: 0, answered: 0, correct: 0, startedAt: now, seconds: 0, ...extra };
  s.total = rounds.reduce((n, r) => n + (r.kind === "test" ? r.items.length : r.kind === "match" ? r.ids.length : 0), 0);
  enter(s);
  return s;
}
function enter(s: Session) {
  const r = s.rounds[s.r];
  s.queue = r && r.kind === "test" ? [...r.items] : [];
}

/** Estudio de un curso con presentación, quiz, audición, unir parejas y escritura integrados. */
export function buildStudy(slug: string, deck: number, ids: string[], skills: Skill[], now: number): Session {
  const seed = seedOf(slug + ":" + deck);
  const rounds: Round[] = [];
  const order: Skill[] = (["quiz", "listen", "write"] as Skill[]).filter((k) => skills.includes(k));
  for (let i = 0; i < ids.length; i += CHUNK) {
    const part = ids.slice(i, i + CHUNK);
    rounds.push({ kind: "present", ids: part });
    if (skills.includes("quiz")) rounds.push({ kind: "test", skill: "quiz", items: shuffle(part, seed + i).map((id) => ({ id, skill: "quiz" })) });
    if (skills.includes("listen")) rounds.push({ kind: "test", skill: "listen", items: shuffle(part, seed + i + 1).map((id) => ({ id, skill: "listen" })) });
    if (part.length >= 2) rounds.push({ kind: "match", ids: part });
    if (skills.includes("write")) rounds.push({ kind: "test", skill: "write", items: shuffle(part, seed + i + 2).map((id) => ({ id, skill: "write" })) });
  }
  const final = shuffle(ids, seed + 99).map((id, n) => ({ id, skill: order[n % order.length] }));
  rounds.push({ kind: "test", skill: "mixed", items: final });
  return base("study", slug, rounds, now, { deck });
}

/** Repaso o práctica general: incluye rondas de unir parejas dentro de los ejercicios generales. */
export function buildReview(mode: "review" | "practice", slug: string, items: Item[], now: number, label?: string): Session {
  const matchItems = items.filter((it) => it.skill === "match").map((it) => it.id);
  const testItems = items.filter((it) => it.skill !== "match");
  const rounds: Round[] = [];
  if (testItems.length) rounds.push({ kind: "test", skill: "mixed", items: testItems });
  for (let i = 0; i < matchItems.length; i += CHUNK) {
    const part = matchItems.slice(i, i + CHUNK);
    if (part.length >= 2) rounds.push({ kind: "match", ids: part });
    else if (part.length === 1) rounds.push({ kind: "test", skill: "mixed", items: [{ id: part[0], skill: "quiz" }] });
  }
  if (!rounds.length && items.length) rounds.push({ kind: "test", skill: "mixed", items });
  return base(mode, slug, rounds, now, { label });
}

export type Step = { type: "present"; ids: string[]; round: number } | { type: "match"; ids: string[]; round: number } | { type: "ask"; item: Item; round: number; retry: boolean } | { type: "done" };

export function current(s: Session): Step {
  const r = s.rounds[s.r];
  if (!r) return { type: "done" };
  if (r.kind === "present") return { type: "present", ids: r.ids, round: s.r };
  if (r.kind === "match") return { type: "match", ids: r.ids, round: s.r };
  const item = s.queue[0];
  return item ? { type: "ask", item, round: s.r, retry: s.errors[item.id] > 0 && s.firstTry[key(item)] === false } : { type: "done" };
}

function nextRound(s: Session): Session {
  const n = { ...s, r: s.r + 1 };
  enter(n);
  while (n.rounds[n.r]?.kind === "test" && n.queue.length === 0) { n.r++; enter(n); }
  return n;
}

export function advancePresent(s: Session): Session {
  return s.rounds[s.r]?.kind === "present" ? nextRound(s) : s;
}

export function advanceMatch(s: Session, stats: { matched: number; errors: Record<string, number>; ms: number }): Session {
  if (s.rounds[s.r]?.kind !== "match") return s;
  const errors = { ...s.errors };
  for (const [id, cnt] of Object.entries(stats.errors)) {
    if (cnt > 0) errors[id] = (errors[id] ?? 0) + cnt;
  }
  const n: Session = {
    ...s,
    errors,
    done: s.done + stats.matched,
    answered: s.answered + stats.matched,
    correct: s.correct + stats.matched,
    seconds: s.seconds + Math.min(180, stats.ms / 1000),
  };
  return nextRound(n);
}

/** Registra una respuesta a la pregunta actual. Si falla, la pregunta vuelve al final de la ronda hasta acertarla. */
export function answer(s: Session, ok: boolean, o: { assisted?: boolean; ms?: number } = {}): Session {
  const st = current(s);
  if (st.type !== "ask") return s;
  const it = st.item, k = key(it);
  const n: Session = { ...s, firstTry: { ...s.firstTry }, errors: { ...s.errors }, assisted: { ...s.assisted }, answered: s.answered + 1, correct: s.correct + (ok ? 1 : 0), seconds: s.seconds + Math.min(60, (o.ms ?? 0) / 1000) };
  if (!(k in n.firstTry)) { n.firstTry[k] = ok; if (o.assisted) n.assisted[k] = true; }
  if (ok) {
    n.queue = s.queue.slice(1); n.done = s.done + 1;
    return n.queue.length ? n : nextRound(n);
  }
  n.errors[it.id] = (s.errors[it.id] ?? 0) + 1;
  n.queue = [...s.queue.slice(1), it];
  if (n.queue.length > 1 && n.queue[0].id === it.id) n.queue = [n.queue[1], n.queue[0], ...n.queue.slice(2)];
  return n;
}

export const isDone = (s: Session) => current(s).type === "done";
export const progress = (s: Session) => (s.total ? s.done / s.total : 1);
export const difficult = (s: Session) => Object.keys(s.errors).filter((id) => s.errors[id] > 0);
