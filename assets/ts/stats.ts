/* Estadísticas de completitud y de práctica a lo largo del tiempo. Sin puntos ni niveles. Funciones puras. */
import { stageOf } from "./srs";
import { DAY, type Activity, type DeckState, type Srs } from "./types";

export const dayKey = (t = Date.now()) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const startOfDay = (t: number) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };

export interface Completion { decksTotal: number; decksDone: number; cardsTotal: number; cardsLearned: number; stages: { new: number; learning: number; young: number; mature: number; suspended: number }; pctLearned: number; pctMature: number }

export function completion(cardsPerDeck: Record<number, number>, decks: DeckState[], srs: Srs[]): Completion {
  const cardsTotal = Object.values(cardsPerDeck).reduce((a, b) => a + b, 0);
  const stages = { new: 0, learning: 0, young: 0, mature: 0, suspended: 0 };
  for (const s of srs) stages[stageOf(s)]++;
  stages.new = Math.max(0, cardsTotal - srs.length);
  const decksTotal = Object.keys(cardsPerDeck).length;
  const decksDone = decks.filter((d) => d.completed && cardsPerDeck[d.deck] !== undefined).length;
  const cardsLearned = srs.length;
  return { decksTotal, decksDone, cardsTotal, cardsLearned, stages, pctLearned: cardsTotal ? Math.round((cardsLearned / cardsTotal) * 100) : 0, pctMature: cardsTotal ? Math.round((stages.mature / cardsTotal) * 100) : 0 };
}

/** Tarjetas que vencen cada día. El día 0 incluye las ya vencidas. */
export function forecast(srs: Srs[], now: number, days = 14): number[] {
  const out = new Array(days).fill(0), t0 = startOfDay(now);
  for (const s of srs) {
    if (s.suspended) continue;
    const i = Math.max(0, Math.floor((startOfDay(s.due) - t0) / DAY));
    if (i < days) out[i]++;
  }
  return out;
}

export interface Point { day: string; reviews: number; correct: number; tests: number; seconds: number; learned: number; cumulative: number }
/** Serie diaria de los últimos `days` días (con ceros) y acumulado de tarjetas aprendidas. */
export function history(activity: Activity[], now: number, days = 30): Point[] {
  const t0 = startOfDay(now) - (days - 1) * DAY;
  const cutoff = dayKey(t0);
  const by = new Map<string, Activity>();
  let cumulative = 0;
  for (const a of activity) {
    if (a.day < cutoff) {
      cumulative += a.learned;
      continue;
    }
    const p = by.get(a.day);
    by.set(a.day, p ? { ...p, reviews: p.reviews + a.reviews, correct: p.correct + a.correct, tests: p.tests + a.tests, seconds: p.seconds + a.seconds, learned: p.learned + a.learned } : a);
  }
  const out: Point[] = [];
  for (let i = 0; i < days; i++) {
    const day = dayKey(t0 + i * DAY + DAY / 2), a = by.get(day);
    cumulative += a?.learned ?? 0;
    out.push({ day, reviews: a?.reviews ?? 0, correct: a?.correct ?? 0, tests: a?.tests ?? 0, seconds: a?.seconds ?? 0, learned: a?.learned ?? 0, cumulative });
  }
  return out;
}

export function practice(activity: Activity[], now: number) {
  const days = new Set<string>();
  let reviews = 0, correct = 0, tests = 0, seconds = 0;
  for (const a of activity) {
    if (a.tests + a.reviews + a.learned > 0) days.add(a.day);
    reviews += a.reviews;
    correct += a.correct;
    tests += a.tests;
    seconds += a.seconds;
  }
  let current = 0, t = now;
  if (!days.has(dayKey(t))) t -= DAY;
  while (days.has(dayKey(t))) { current++; t -= DAY; }
  const sorted = [...days].sort(); let best = 0, run = 0, prev = 0;
  for (const d of sorted) { const x = new Date(d + "T12:00:00").getTime(); run = prev && Math.round((x - prev) / DAY) === 1 ? run + 1 : 1; best = Math.max(best, run); prev = x; }
  return { daysPracticed: days.size, currentStreak: current, bestStreak: Math.max(best, current), reviews, tests, seconds, retention: reviews ? Math.round((correct / reviews) * 100) : null };
}

export const formatDuration = (sec: number) => { const m = Math.round(sec / 60); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")} min`; };

export interface SkillStat { skill: "quiz" | "listen" | "write"; label: string; correct: number; total: number; pct: number }
export function skillsPerformance(srsList: Srs[]): SkillStat[] {
  const totals = { quiz: [0, 0], listen: [0, 0], write: [0, 0] };
  for (const s of srsList) {
    if (!s.skills) continue;
    if (s.skills.quiz) { totals.quiz[0] += s.skills.quiz[0]; totals.quiz[1] += s.skills.quiz[1]; }
    if (s.skills.listen) { totals.listen[0] += s.skills.listen[0]; totals.listen[1] += s.skills.listen[1]; }
    if (s.skills.write) { totals.write[0] += s.skills.write[0]; totals.write[1] += s.skills.write[1]; }
  }
  const calc = (k: "quiz" | "listen" | "write", label: string): SkillStat => {
    const [c, t] = totals[k];
    return { skill: k, label, correct: c, total: t, pct: t ? Math.round((c / t) * 100) : 0 };
  };
  return [calc("quiz", "Quiz (reconocer)"), calc("listen", "Audición (escuchar)"), calc("write", "Escritura (producir)")];
}

export interface IntervalGroup { label: string; count: number; pct: number; hint: string }
export function intervalDistribution(srsList: Srs[]): IntervalGroup[] {
  const active = srsList.filter((s) => !s.suspended);
  const total = active.length;
  let d0 = 0, d1to3 = 0, d4to20 = 0, d21plus = 0;
  for (const s of active) {
    if (s.interval <= 0) d0++;
    else if (s.interval <= 3) d1to3++;
    else if (s.interval < 21) d4to20++;
    else d21plus++;
  }
  const pct = (n: number) => (total ? Math.round((n / total) * 100) : 0);
  return [
    { label: "Mismo día", count: d0, pct: pct(d0), hint: "Repaso inmediato o tras caídas" },
    { label: "1 a 3 días", count: d1to3, pct: pct(d1to3), hint: "Primeros repasos" },
    { label: "4 a 20 días", count: d4to20, pct: pct(d4to20), hint: "Tarjetas jóvenes en afianzamiento" },
    { label: "21+ días", count: d21plus, pct: pct(d21plus), hint: "Tarjetas dominadas" },
  ];
}
