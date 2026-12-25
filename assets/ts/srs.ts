/* Repetición espaciada: variante de SM-2 (la de Anki) con tres pruebas por tarjeta. Funciones puras. */
import { DAY, type Skill, type Srs } from "./types";

export const MIN_EASE = 1.3, START_EASE = 2.5, MAX_EASE = 3.5, MAX_INTERVAL = 365;
export type Quality = 1 | 3 | 4 | 5; // 1 = fallo · 3 = acierto con ayuda · 4 = acierto · 5 = acierto rápido produciendo

/** Calidad de una respuesta. Reconocer (quiz, audición) no puede superar «4»: hay azar. */
export function qualityOf(correct: boolean, assisted: boolean, ms: number, skill: Skill): Quality {
  if (!correct) return 1;
  if (assisted) return 3;
  if (skill === "write" && ms <= 9000) return 5;
  return 4;
}

const hash = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0) / 4294967295; };
const round1 = (n: number) => Math.round(n * 10) / 10;

/** Alta de una tarjeta al terminar el estudio de su mazo. Más errores durante el estudio = repaso más pronto. */
export function introduce(c: { id: string; slug: string; pos: number; deck: number }, errors: number, now: number): Srs {
  const due = errors === 0 ? now + DAY : errors <= 2 ? now + DAY / 2 : now + DAY / 6;
  return {
    id: c.id, slug: c.slug, pos: c.pos, deck: c.deck, ease: Math.max(2.1, START_EASE - 0.05 * errors), interval: errors >= 3 ? 0 : 1, reps: errors >= 3 ? 0 : 1, lapses: 0,
    due, last: now, introduced: now, skills: { quiz: [0, 0], listen: [0, 0], match: [0, 0], write: [0, 0] }, updated: now,
  };
}

export function review(s: Srs, q: Quality, skill: Skill, now: number): Srs {
  const curSk = s.skills[skill] ?? [0, 0];
  const n: Srs = { ...s, skills: { ...s.skills, [skill]: [curSk[0] + (q >= 3 ? 1 : 0), curSk[1] + 1] as [number, number] }, last: now, updated: now };
  if (q < 3) {
    n.lapses = s.lapses + 1; n.reps = 0; n.interval = 0; n.ease = Math.max(MIN_EASE, round1((s.ease - 0.2) * 100) / 100);
    n.due = now + 10 * 60_000; // se vuelve a ver en la misma sesión; si no, en 10 minutos
    return n;
  }
  n.reps = s.reps + 1;
  const elapsed = Math.max(0, (now - s.last) / DAY);
  let interval: number;
  if (n.reps === 1) interval = 1;
  else if (n.reps === 2) interval = 3;
  else {
    const base = Math.max(s.interval, Math.min(elapsed, s.interval * 2)); // un repaso tardío cuenta algo más
    interval = q === 3 ? Math.max(s.interval + 1, s.interval * 1.2) : q === 4 ? base * s.ease : base * s.ease * 1.3;
  }
  n.ease = Math.min(MAX_EASE, Math.max(MIN_EASE, Math.round((s.ease + 0.1 - (5 - q) * (0.08 + (5 - q) * 0.02)) * 100) / 100));
  interval = Math.min(MAX_INTERVAL, Math.max(1, interval));
  if (interval >= 7) interval *= 0.95 + 0.1 * hash(s.id + ":" + n.reps); // dispersión ±5 % para que no se acumulen
  n.interval = Math.min(MAX_INTERVAL, round1(interval));
  n.due = now + n.interval * DAY;
  return n;
}

export type Stage = "new" | "learning" | "young" | "mature" | "suspended";
export function stageOf(s: Srs | undefined): Stage {
  if (!s) return "new";
  if (s.suspended) return "suspended";
  if (s.interval < 1) return "learning";
  return s.interval >= 21 ? "mature" : "young";
}

/** Prueba más adecuada para repasar: la más débil de la tarjeta; las maduras tienden a producción (escribir). */
export function chooseSkill(s: Srs, available: Skill[], seed: number): Skill {
  const pool = available.length ? available : (["quiz", "write"] as Skill[]);
  const w = pool.map((k) => {
    const [ok, total] = s.skills[k] ?? [0, 0];
    let weight = 1 - (ok + 1) / (total + 2) + 0.15;
    if (k === "write" && s.interval >= 21) weight *= 1.8;
    if (k === "quiz" && s.interval >= 21) weight *= 0.5;
    return weight;
  });
  let r = (hash(s.id + ":" + s.reps + ":" + seed)) * w.reduce((a, b) => a + b, 0);
  for (let i = 0; i < pool.length; i++) { r -= w[i]; if (r <= 0) return pool[i]; }
  return pool[pool.length - 1];
}

export const isDue = (s: Srs, now: number) => !s.suspended && s.due <= now;
