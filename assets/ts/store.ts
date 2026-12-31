import type { ManualLessonSpec } from "./types";
/* Capa de datos local-first. Las firmas son las que usa la sincronización (sync.ts). */
import { db, STORE_NAMES } from "./db";
import { app } from "./app";
import { scheduleDriveAutoBackup } from "./gdrive";
import { enrollProfileCourse, getSignedInProfile, getSignedInProfileId, updateProfile } from "./profiles";
import { introduce, review as srsReview, type Quality } from "./srs";
import { dayKey } from "./stats";
import { discoverManualLessons, composeCourses, loadManualLessonFile } from "./lessons";
import { DEFAULT_SETTINGS, LEVEL_EXAM_COOLDOWN_MS, type Activity, type Card, type CefrLevel, type CourseMeta, type DeckState, type LevelExamResult, type Note, type PlacementExamResult, type Settings, type Skill, type Srs } from "./types";
import type { Session } from "./session";

const url = (p: string) => new URL(p, document.baseURI).href;
/** Dirección única por petición: ninguna caché (antigua o nueva) puede responder con una copia vieja. */
const fresh = (p: string) => fetch(url(p) + "?u=" + Date.now(), { cache: "no-store" });
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36));

/* ---------- cursos ---------- */
const LIST_CACHE_TTL_MS = 15_000;
let listCache: { items: CourseMeta[]; offline: boolean; at: number } | null = null;
let listInFlight: Promise<{ items: CourseMeta[]; offline: boolean }> | null = null;
export function invalidateCoursesCache() { listCache = null; }

export async function listCourses(): Promise<{ items: CourseMeta[]; offline: boolean }> {
  const now = Date.now();
  if (listCache && now - listCache.at < LIST_CACHE_TTL_MS) return listCache;
  if (listInFlight) return listInFlight;
  listInFlight = (async () => {
    const d = await db();
    const local = await d.all<CourseMeta>("courses");
    const by = new Map(local.map((c) => [c.slug, c]));
    let offline = false, remote: CourseMeta[] = [];
    const candidates = [
      url("collections/index.json"),
      new URL("collections/index.json", window.location.href.split("#")[0]).href,
    ];
    let loaded = false;
    for (const candidate of candidates) {
      try {
        const r = await fetch(candidate + "?u=" + Date.now(), { cache: "no-store" });
        if (!r.ok) continue;
        remote = await r.json();
        await d.put("kv", { key: "index", value: remote });
        loaded = true;
        break;
      } catch {
        // probar siguiente ruta
      }
    }
    if (!loaded) {
      remote = ((await d.get<{ value: CourseMeta[] }>("kv", "index"))?.value) ?? [];
      offline = !navigator.onLine || remote.length === 0;
    }
    const slugs = new Set(remote.map((c) => c.slug));
    const items: CourseMeta[] = remote.map((c) => {
      const loc = by.get(c.slug);
      return {
        ...c,
        ...(loc ?? {}),
        title: c.title,
        card_count: c.card_count,
        deck_count: c.deck_count,
        version: loc?.version ?? c.version,
        latest: c.version,
        downloaded: loc?.downloaded ?? false,
      };
    });
    for (const c of local) if (c.downloaded && !slugs.has(c.slug)) items.push(c); // un curso retirado de la hoja se sigue pudiendo usar
    const result = { items, offline };
    listCache = { ...result, at: Date.now() };
    return result;
  })();
  try {
    return await listInFlight;
  } finally {
    listInFlight = null;
  }
}
export async function getCourse(slug: string): Promise<CourseMeta | undefined> {
  const local = await (await db()).get<CourseMeta>("courses", slug);
  if (local) return local;
  try {
    const mr = await fetch(url(`collections/${slug}/manifest.json`));
    if (mr.ok) {
      const remoteMeta: CourseMeta = await mr.json();
      return remoteMeta;
    }
  } catch {}
  return undefined;
}

const MAX_CARD_CACHE = 4;
const cardCache = new Map<string, Card[]>();
function setCardCache(slug: string, cards: Card[]) {
  cardCache.delete(slug);
  if (cardCache.size >= MAX_CARD_CACHE) {
    const oldest = cardCache.keys().next().value;
    if (oldest !== undefined) cardCache.delete(oldest);
  }
  cardCache.set(slug, cards);
}
const mapRawCard = (slug: string, x: any): Card => ({
  id: `${slug}:${x.p}`,
  slug,
  pos: x.p,
  deck: x.d,
  src: Array.isArray(x.s) ? x.s : [],
  tgt: Array.isArray(x.t) ? x.t : [],
  en: x.e,
  ipa: x.i,
  def: x.f,
  cat: x.c,
  lvl: x.l,
  auto: !!x.a,
});

export async function downloadCourse(slug: string, onProgress: (done: number, total: number) => void): Promise<void> {
  const d = await db();
  const mr = await fresh(`collections/${slug}/manifest.json`);
  if (!mr.ok) throw new Error("manifest " + mr.status);
  const meta: CourseMeta = await mr.json();
  const chunks = meta.chunks ?? [];
  onProgress(0, chunks.length);
  let n = 0;
  const parts = await Promise.all(
    chunks.map(async (c) => {
      const r = await fresh(`collections/${slug}/${c}`);
      if (!r.ok) throw new Error(c + " " + r.status);
      const arr = await r.json();
      onProgress(++n, chunks.length);
      return arr.map((x: any) => mapRawCard(slug, x)) as Card[];
    })
  );
  const rows: Card[] = parts.flat();
  await d.delBySlug("cards", slug); // al actualizar se quitan las tarjetas retiradas; el progreso se conserva (posiciones estables)
  await d.putMany("cards", rows);
  await d.put("courses", { ...meta, downloaded: true });
  const pid = getSignedInProfileId();
  if (pid) enrollProfileCourse(pid, slug);
  cardCache.delete(slug);
  listCache = null;
  try {
    const prefix = `basenda:deck-total:${slug}:`;
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      if (k && k.startsWith(prefix)) localStorage.removeItem(k);
    }
  } catch {}
}

export async function getActiveProfileEnrolledSlugs(): Promise<Set<string>> {
  const prof = getSignedInProfile();
  if (!prof) return new Set();
  if (Array.isArray(prof.enrolledSlugs)) {
    return new Set(prof.enrolledSlugs);
  }
  const d = await db();
  const [courses, srsList, deckList] = await Promise.all([
    d.all<CourseMeta>("courses"),
    d.all<Srs>("srs"),
    d.all<DeckState>("decks"),
  ]);
  const downloaded = courses.filter((c) => c.downloaded).map((c) => c.slug);
  const srsSlugs = srsList.map((s) => s.slug);
  const deckSlugs = deckList.map((dk) => dk.slug);
  const merged = [...new Set([...downloaded, ...srsSlugs, ...deckSlugs])];
  updateProfile(prof.id, { enrolledSlugs: merged });
  return new Set(merged);
}

export function enrollCourseForActiveProfile(slug: string): void {
  const pid = getSignedInProfileId();
  if (pid) enrollProfileCourse(pid, slug);
}

export async function removeCourse(slug: string) {
  const d = await db();
  await Promise.all([d.delBySlug("cards", slug), d.del("courses", slug)]);
  cardCache.delete(slug); // el progreso y las notas se conservan
  listCache = null;
}
export function clearCardCache() { cardCache.clear(); listCache = null; }
export async function fetchRemoteCards(slug: string, metaOverride?: CourseMeta): Promise<Card[]> {
  let meta = metaOverride;
  if (!meta) {
    const mr = await fetch(url(`collections/${slug}/manifest.json`));
    if (!mr.ok) return [];
    meta = await mr.json();
  }
  const chunks = meta?.chunks ?? [];
  if (!chunks.length) return [];
  const parts = await Promise.all(
    chunks.map(async (ch) => {
      try {
        const r = await fetch(url(`collections/${slug}/${ch}`));
        if (!r.ok) return [];
        const arr = await r.json();
        return Array.isArray(arr) ? arr.map((x) => mapRawCard(slug, x)) : [];
      } catch {
        return [];
      }
    })
  );
  return parts.flat().sort((a, b) => a.deck - b.deck || a.pos - b.pos);
}

export async function getCards(slug: string): Promise<Card[]> {
  let c = cardCache.get(slug);
  if (!c) {
    c = (await (await db()).bySlug<Card>("cards", slug)).sort((a, b) => a.deck - b.deck || a.pos - b.pos);
    setCardCache(slug, c);
  } else {
    setCardCache(slug, c);
  }
  return c;
}
export const decksOf = (cards: Card[]) => { const m = new Map<number, Card[]>(); for (const c of cards) (m.get(c.deck) ?? m.set(c.deck, []).get(c.deck)!).push(c); return new Map([...m.entries()].sort((a, b) => a[0] - b[0])); };

/* ---------- repetición espaciada ---------- */
export async function getSrs(slug: string): Promise<Map<string, Srs>> { return new Map((await (await db()).bySlug<Srs>("srs", slug)).map((s) => [s.id, s])); }
export async function putSrs(s: Srs) { await (await db()).put("srs", s); app.dirty(); scheduleDriveAutoBackup(); }
export async function allSrs(): Promise<Srs[]> { return (await db()).all<Srs>("srs"); }

export async function getDecks(slug: string): Promise<Map<number, DeckState>> { return new Map((await (await db()).bySlug<DeckState>("decks", slug)).map((s) => [s.deck, s])); }
export async function putDeck(s: DeckState) { await (await db()).put("decks", s); app.dirty(); scheduleDriveAutoBackup(); }
export const deckId = (slug: string, deck: number) => `${slug}:${deck}`;

/* ---------- exámenes de nivel (80% aprobación, 2h reloj, reactivación semanal en curso) ---------- */
export async function getLevelExams(slug: string): Promise<Map<CefrLevel, LevelExamResult>> {
  const rec = ((await (await db()).get<{ value: Record<string, LevelExamResult> }>("kv", `exams:${slug}`))?.value) ?? {};
  const map = new Map<CefrLevel, LevelExamResult>();
  for (const [k, v] of Object.entries(rec)) {
    map.set(k as CefrLevel, v);
  }
  return map;
}

export async function saveLevelExam(res: LevelExamResult): Promise<void> {
  const d = await db();
  const cur = ((await d.get<{ value: Record<string, LevelExamResult> }>("kv", `exams:${res.slug}`))?.value) ?? {};
  const prev = cur[res.level];
  const attemptTs = res.lastAttemptAt ?? res.completedAt ?? Date.now();
  if (!prev) {
    cur[res.level] = { ...res, lastAttemptAt: attemptTs };
  } else {
    const bestScore = Math.max(prev.score, res.score);
    const passed = prev.passed || res.passed;
    cur[res.level] = {
      ...prev,
      ...res,
      score: bestScore,
      passed,
      completedAt: res.score >= prev.score ? res.completedAt : prev.completedAt,
      lastAttemptAt: attemptTs,
    };
  }
  await d.put("kv", { key: `exams:${res.slug}`, value: cur });
  app.dirty(); scheduleDriveAutoBackup();
}

export function getCourseExamCooldownRemaining(res?: LevelExamResult, now = Date.now()): number {
  if (!res) return 0;
  const last = res.lastAttemptAt ?? res.completedAt ?? 0;
  if (!last) return 0;
  return Math.max(0, last + LEVEL_EXAM_COOLDOWN_MS - now);
}

/* ---------- examen de nivelación (opcional al ingresar por primera vez, 100 preguntas, sin límite) ---------- */
export async function getPlacementExam(slug: string): Promise<PlacementExamResult | undefined> {
  return (await (await db()).get<{ value: PlacementExamResult }>("kv", `placement:${slug}`))?.value;
}

export async function savePlacementExam(res: PlacementExamResult): Promise<void> {
  const d = await db();
  await d.put("kv", { key: `placement:${res.slug}`, value: res });
  app.dirty(); scheduleDriveAutoBackup();
}

export async function isPlacementPromptDismissed(slug: string): Promise<boolean> {
  return Boolean((await (await db()).get<{ value: boolean }>("kv", `placement_dismissed:${slug}`))?.value);
}

export async function dismissPlacementPrompt(slug: string): Promise<void> {
  const d = await db();
  await d.put("kv", { key: `placement_dismissed:${slug}`, value: true });
}

/** Un curso está disponible si es el primero o si el anterior (en la ruta) está completado. */
export function deckStatus(order: number[], decks: Map<number, DeckState>, deck: number): "completed" | "available" | "locked" {
  if (decks.get(deck)?.completed) return "completed";
  const i = order.indexOf(deck);
  return i <= 0 || decks.get(order[i - 1])?.completed ? "available" : "locked";
}

/** Fin del estudio de un mazo: alta de sus tarjetas en el calendario de repaso y curso completado. */
export async function completeDeck(slug: string, deck: number, cards: Card[], errors: Record<string, number>, now = Date.now()): Promise<number> {
  const d = await db(), have = await getSrs(slug);
  const fresh = cards.filter((c) => !have.has(c.id));
  await d.putMany("srs", fresh.map((c) => introduce(c, errors[c.id] ?? 0, now)));
  const prev = (await d.get<DeckState>("decks", deckId(slug, deck))) ?? { id: deckId(slug, deck), slug, deck, updated: now };
  await d.put("decks", { ...prev, started: prev.started ?? now, completed: prev.completed ?? now, updated: now });
  await addActivity(slug, { learned: fresh.length });
  app.dirty(); scheduleDriveAutoBackup();
  return fresh.length;
}
export async function startDeck(slug: string, deck: number) {
  const d = await db(), prev = await d.get<DeckState>("decks", deckId(slug, deck));
  if (!prev?.started) { await d.put("decks", { ...(prev ?? { id: deckId(slug, deck), slug, deck }), started: Date.now(), updated: Date.now() }); app.dirty(); scheduleDriveAutoBackup(); }
}

export async function applyReview(s: Srs, q: Quality, skill: Skill, now = Date.now()): Promise<Srs> {
  const n = srsReview(s, q, skill, now); await putSrs(n); return n;
}

/* ---------- actividad ---------- */
export async function getActivity(slug?: string): Promise<Activity[]> { const d = await db(); return slug ? d.bySlug<Activity>("activity", slug) : d.all<Activity>("activity"); }
export async function addActivity(slug: string, add: Partial<Pick<Activity, "reviews" | "correct" | "tests" | "seconds" | "learned">>) {
  const d = await db(), day = dayKey(), id = `${slug}:${day}`;
  const cur = (await d.get<Activity>("activity", id)) ?? { id, slug, day, reviews: 0, correct: 0, tests: 0, seconds: 0, learned: 0, updated: 0 };
  const n = { ...cur, reviews: cur.reviews + (add.reviews ?? 0), correct: cur.correct + (add.correct ?? 0), tests: cur.tests + (add.tests ?? 0), seconds: Math.round(cur.seconds + (add.seconds ?? 0)), learned: cur.learned + (add.learned ?? 0), updated: Date.now() };
  await d.put("activity", n); app.dirty(); scheduleDriveAutoBackup(); return n;
}
export async function putActivity(a: Activity) { await (await db()).put("activity", a); app.dirty(); scheduleDriveAutoBackup(); }

/* ---------- notas («mems») ---------- */
export async function getNotes(slug: string) { return (await (await db()).bySlug<Note>("notes", slug)).filter((n) => !n.deleted); }
export async function saveNote(slug: string, pos: number, text: string) {
  const d = await db(), id = `${slug}:${pos}`, t = text.trim().slice(0, 500);
  await d.put("notes", { id, slug, pos, text: t, deleted: !t, updated: Date.now() }); app.dirty(); scheduleDriveAutoBackup();
}

/* ---------- sesiones reanudables (solo locales) ---------- */
const skey = (slug: string, mode: string, deck?: number) => `session:${slug}:${mode}:${deck ?? 0}`;
export async function loadSession(slug: string, mode: string, deck?: number) { return (await (await db()).get<{ value: Session }>("kv", skey(slug, mode, deck)))?.value; }
export async function saveSession(s: Session) { await (await db()).put("kv", { key: skey(s.slug, s.mode, s.deck), value: s }); }
export async function clearSession(slug: string, mode: string, deck?: number) { await (await db()).del("kv", skey(slug, mode, deck)); }

/* ---------- ajustes ---------- */
export async function getSettings(): Promise<Settings> {
  const v = await (await db()).get<{ value: Partial<Settings> }>("kv", "settings");
  return { ...DEFAULT_SETTINGS, ...(v?.value ?? {}) };
}
export async function saveSettings(s: Settings) {
  await (await db()).put("kv", { key: "settings", value: s, updated_at: Date.now() });
  try { s.theme === "system" ? localStorage.removeItem("basenda:theme") : localStorage.setItem("basenda:theme", s.theme); } catch { /* sin almacenamiento */ }
  app.dirty(); scheduleDriveAutoBackup();
}

/* ---------- reinicio, copias de seguridad ---------- */
export async function resetCourse(slug: string) {
  const d = await db(), now = Date.now();
  const [notes, kvAll, resetsRec] = await Promise.all([
    d.bySlug<Note>("notes", slug),
    d.all<{ key: string }>("kv"),
    d.get<{ value: Record<string, number> }>("kv", "resets"),
    ...["srs", "decks", "activity"].map((s) => d.delBySlug(s, slug)),
  ]);
  const clearedNotes = notes.map((n) => ({ ...n, text: "", deleted: true, updated: now }));
  const r = resetsRec?.value ?? {};
  r[slug] = now;
  const sessionPrefix = `session:${slug}:`;
  const sessionKeys = kvAll.map((x) => x.key).filter((k) => k.startsWith(sessionPrefix));
  await Promise.all([
    clearedNotes.length ? d.putMany("notes", clearedNotes) : Promise.resolve(),
    d.put("kv", { key: "resets", value: r }),
    d.del("kv", `exams:${slug}`),
    d.del("kv", `placement:${slug}`),
    d.del("kv", `placement_dismissed:${slug}`),
    ...sessionKeys.map((k) => d.del("kv", k)),
  ]);
  app.dirty(); scheduleDriveAutoBackup();
}
export async function exportBackup(): Promise<string> {
  const d = await db();
  const [srs, decks, notes, activity, kvAll, courses] = await Promise.all([
    d.all("srs"),
    d.all("decks"),
    d.all("notes"),
    d.all("activity"),
    d.all<{ key: string }>("kv"),
    d.all<CourseMeta>("courses"),
  ]);
  const out: Record<string, unknown> = {
    app: "basenda",
    version: 2,
    at: new Date().toISOString(),
    srs,
    decks,
    notes,
    activity,
    kv: kvAll.filter((k) => ["settings", "resets"].includes(k.key) || k.key.startsWith("exams:") || k.key.startsWith("placement:") || k.key.startsWith("placement_dismissed:")),
    downloaded: courses.filter((c) => c.downloaded).map((c) => c.slug),
  };
  return JSON.stringify(out);
}
export async function importBackup(text: string): Promise<void> {
  const o = JSON.parse(text);
  if (o?.app !== "basenda" || o.version !== 2) throw new Error("Archivo no válido");
  const d = await db();
  await Promise.all([
    ...(["srs", "decks", "notes", "activity"].map((s) => (o[s]?.length ? d.putMany(s, o[s]) : Promise.resolve()))),
    ...((o.kv ?? []).map((k: object) => d.put("kv", k))),
  ]);
  listCache = null;
}
export async function resetAll() { const d = await db(); await Promise.all(STORE_NAMES.map((s) => d.clear(s))); cardCache.clear(); listCache = null; }
export { uid, url };

export interface DictionaryEntry {
  card: Card;
  slug: string;
  courseName: string;
  targetLang: string;
  hasIpa: boolean;
}

export async function getDictionaryCardsForCourse(slug: string): Promise<{ entries: DictionaryEntry[]; title: string; downloaded: boolean; offlineBlocked: boolean }> {
  const isOffline = typeof navigator !== "undefined" && !navigator.onLine;
  let meta: CourseMeta | undefined;
  try {
    meta = await getCourse(slug);
  } catch {
    meta = undefined;
  }
  const downloaded = Boolean(meta?.downloaded);
  const label = meta?.title || slug;

  if (isOffline && !downloaded) {
    return { entries: [], title: label, downloaded: false, offlineBlocked: true };
  }

  let cards: Card[] = [];
  if (downloaded) {
    try {
      cards = await getCards(slug);
    } catch {
      cards = [];
    }
  }
  if (!cards.length && !isOffline) {
    try {
      cards = await fetchRemoteCards(slug, meta);
    } catch {
      cards = [];
    }
  }
  const targetLang = meta?.target_lang || cards[0]?.slug || slug;
  const hasIpa = Boolean(meta?.has_ipa);
  const entries: DictionaryEntry[] = cards.map((card) => ({
    card,
    slug,
    courseName: label,
    targetLang,
    hasIpa,
  }));
  return { entries, title: label, downloaded, offlineBlocked: false };
}

export async function getUnifiedCards(slug: string): Promise<Card[]> {
  const [baseCards, lessons] = await Promise.all([
    getCards(slug),
    discoverManualLessons(slug, 100).catch(() => []),
  ]);
  if (!lessons.length) return baseCards;
  const loaded = await Promise.all(
    lessons.map(async (ls) => [ls.lessonNumber, await loadManualLessonFile(slug, ls.lessonNumber, 100).catch(() => null)] as const)
  );
  const specs = new Map<number, ManualLessonSpec>();
  for (const [num, spec] of loaded) {
    if (spec) specs.set(num, spec);
  }
  return composeCourses(slug, baseCards, specs);
}

/** Mazos que se muestran en el recorrido: las lecciones pueden añadir alguno al total del catálogo. */
export async function deckTotal(slug: string, version: unknown, fallback: number): Promise<number> {
  const key = `basenda:deck-total:${slug}:${String(version)}`;
  const saved = Number(localStorage.getItem(key));
  if (saved) return saved;
  const cards = await getUnifiedCards(slug).catch(() => []);
  const total = new Set(cards.map((c) => c.deck)).size;
  if (!total) return fallback;
  localStorage.setItem(key, String(total));
  return total;
}
