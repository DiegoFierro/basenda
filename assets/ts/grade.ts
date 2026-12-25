/* Corrección de respuestas escritas y opciones del quiz. Funciones puras. */
const strip = (s: string) => s.normalize("NFC").toLowerCase().replace(/[’‘`´]/g, "'").replace(/[\p{P}¿¡]+/gu, (m) => (m === "'" ? "'" : " ")).replace(/\s+/g, " ").trim();
const noMarks = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "");

export type Verdict = "ok" | "accent" | "bad";
export interface Graded { verdict: Verdict; match?: string }

export function editDistance(s1: string, s2: string): number {
  const m = s1.length, n = s2.length;
  if (Math.abs(m - n) > 2) return Math.max(m, n);
  const dp: number[] = Array.from({ length: n + 1 }, (_, i) => i);
  for (let i = 1; i <= m; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= n; j++) {
      const temp = dp[j];
      if (s1[i - 1] === s2[j - 1]) {
        dp[j] = prev;
      } else {
        dp[j] = 1 + Math.min(prev, dp[j], dp[j - 1]);
      }
      prev = temp;
    }
  }
  return dp[n];
}

export interface ProximityAlert {
  close: boolean;
  message?: string;
}

export function proximityCheck(answer: string, targets: string[]): ProximityAlert {
  const a = strip(answer);
  if (a.length < 2) return { close: false };
  for (const t of targets) {
    const s = strip(t);
    if (a === s) return { close: false }; // Coincidencia exacta (se autoverifica)
    if (noMarks(s) === noMarks(a)) {
      return { close: true, message: "¡Muy cerca! Revisa los acentos o diacríticos." };
    }
    const dist = editDistance(a, s);
    if (dist === 1) {
      if (s.startsWith(a)) return { close: true, message: "¡Muy cerca! Falta la última letra." };
      if (a.length < s.length) return { close: true, message: "¡Muy cerca! Falta una letra." };
      if (a.length > s.length) return { close: true, message: "¡Muy cerca! Te sobra una letra." };
      return { close: true, message: "¡Muy cerca! Revisa una letra." };
    }
  }
  return { close: false };
}

export function gradeWrite(answer: string, targets: string[], lenientAccents: boolean): Graded {
  const a = strip(answer);
  if (!a) return { verdict: "bad" };
  let accent: string | undefined;
  for (const t of targets) {
    const s = strip(t);
    if (s === a) return { verdict: "ok", match: t };
    if (noMarks(s) === noMarks(a)) accent ??= t;
  }
  return accent && lenientAccents ? { verdict: "accent", match: accent } : { verdict: "bad", match: accent };
}

/** Primeras letras como pista: «p _ _ _ _ _» (no revela el resto). */
export const hint = (word: string, revealed = 1) => [...word].map((ch, i) => (i < revealed || /[\s\-']/.test(ch) ? ch : "_")).join(" ");

export function shuffle<T>(a: T[], seed: number): T[] {
  const r = [...a]; let x = (seed >>> 0) || 1;
  for (let i = r.length - 1; i > 0; i--) { x = (Math.imul(x, 1664525) + 1013904223) >>> 0; const j = x % (i + 1); [r[i], r[j]] = [r[j], r[i]]; }
  return r;
}
export const seedOf = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };

/** Opciones de un quiz: la correcta y hasta 3 distractores distintos (del mismo curso primero, luego del curso). */
export function options<T extends { id: string; deck: number }>(correct: T, pool: T[], text: (c: T) => string, seed: number, n = 4): { items: T[]; answer: number } {
  const right = strip(text(correct));
  const seen = new Set([right]);
  const pick = (list: T[]) => { for (const c of shuffle(list, seed)) { const t = strip(text(c)); if (c.id !== correct.id && t && !seen.has(t) && seen.size < n) { seen.add(t); out.push(c); } } };
  const out: T[] = [];
  pick(pool.filter((c) => c.deck === correct.deck));
  if (out.length < n - 1) pick(pool.filter((c) => c.deck !== correct.deck));
  const items = shuffle([correct, ...out], seed + 7);
  return { items, answer: items.findIndex((c) => c.id === correct.id) };
}
