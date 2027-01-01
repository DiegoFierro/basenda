/* Cursos: carga los cursos compiladas o escritas en static/collections/<slug>/lecciones/. */
import { CEFR_LEVELS, LESSONS_PER_LEVEL, type Card, type CefrLevel, type ClozeItem, type LessonUnit, type ManualLessonSpec, type ManualLessonVocab } from "./types";

const manualLessonCache = new Map<string, ManualLessonSpec | null>();
const availableLessonsCache = new Map<string, { lessonNumber: number; level: CefrLevel; indexInLevel: number; title: string }[]>();
const indexFetchedCache = new Set<string>();
const lessonsBundleCache = new Map<string, Record<string, ManualLessonSpec> | null>();

export function normalizeCefrLevel(raw?: string): CefrLevel | null {
  if (!raw) return null;
  const up = raw.trim().toUpperCase();
  return (CEFR_LEVELS as readonly string[]).includes(up) ? (up as CefrLevel) : null;
}

export function getLevelForDeck(deck: number, totalDecks: number, deckCards?: Card[]): CefrLevel {
  if (deckCards?.length) {
    const counts = new Map<CefrLevel, number>();
    for (const c of deckCards) {
      const lvl = normalizeCefrLevel(c.lvl);
      if (lvl) counts.set(lvl, (counts.get(lvl) ?? 0) + 1);
    }
    if (counts.size > 0) {
      let best: CefrLevel = "A1";
      let max = -1;
      for (const lvl of CEFR_LEVELS) {
        const n = counts.get(lvl) ?? 0;
        if (n > max) {
          max = n;
          best = lvl;
        }
      }
      return best;
    }
  }
  const q = deck / Math.max(1, totalDecks);
  if (q <= 0.25) return "A1";
  if (q <= 0.50) return "A2";
  if (q <= 0.75) return "B1";
  return "B2";
}

export function getLessonsForLevel(level: CefrLevel): { lessonNumber: number; level: CefrLevel; indexInLevel: number; title: string }[] {
  const lvlIdx = CEFR_LEVELS.indexOf(level);
  const baseNum = (lvlIdx >= 0 ? lvlIdx : 0) * LESSONS_PER_LEVEL;
  const out: { lessonNumber: number; level: CefrLevel; indexInLevel: number; title: string }[] = [];
  for (let i = 1; i <= LESSONS_PER_LEVEL; i++) {
    const num = baseNum + i;
    out.push({
      lessonNumber: num,
      level,
      indexInLevel: i,
      title: `Curso ${num}`,
    });
  }
  return out;
}

function candidateLessonFiles(slug: string, deck: number, totalDecks: number): string[] {
  const level = getLevelForDeck(deck, totalDecks);
  const idxInLevel = ((deck - 1) % LESSONS_PER_LEVEL) + 1;
  const padded = String(deck).padStart(2, "0");
  const lvlPadded = `${level}-${String(idxInLevel).padStart(2, "0")}`;
  const names = Array.from(new Set([
    `${padded}.json`,
    `${deck}.json`,
    `${lvlPadded}.json`,
    `${level}-${idxInLevel}.json`,
  ]));
  return names.map((fn) => `collections/${encodeURIComponent(slug)}/lecciones/${fn}`);
}

async function loadLessonsBundle(slug: string): Promise<Record<string, ManualLessonSpec> | null> {
  if (lessonsBundleCache.has(slug)) return lessonsBundleCache.get(slug) ?? null;
  try {
    const res = await fetch(`collections/${encodeURIComponent(slug)}/lecciones/lessons.json`);
    if (res.ok) {
      const raw = (await res.json()) as {
        defaultHighlightMode?: ManualLessonSpec["highlightMode"];
        lessons?: Record<string, ManualLessonSpec>;
      };
      if (raw && typeof raw === "object" && raw.lessons && typeof raw.lessons === "object") {
        const out: Record<string, ManualLessonSpec> = {};
        for (const [k, spec] of Object.entries(raw.lessons)) {
          if (spec && typeof spec === "object") {
            out[String(k)] = {
              ...spec,
              highlightMode: spec.highlightMode ?? raw.defaultHighlightMode ?? "manual",
            };
          }
        }
        lessonsBundleCache.set(slug, out);
        return out;
      }
    }
  } catch {
    // sin lessons.json agrupado
  }
  lessonsBundleCache.set(slug, null);
  return null;
}

export async function loadManualLessonFile(slug: string, deck: number, totalDecks = 100): Promise<ManualLessonSpec | null> {
  const cacheKey = `${slug}:${deck}`;
  if (manualLessonCache.has(cacheKey)) return manualLessonCache.get(cacheKey) ?? null;

  // Evita hasta 5 peticiones 404 por mazo en cursos sin lecciones.
  const discovered = await discoverManualLessons(slug, totalDecks);
  if (manualLessonCache.has(cacheKey)) return manualLessonCache.get(cacheKey) ?? null;
  if (!discovered.some((entry) => entry.lessonNumber === deck)) {
    manualLessonCache.set(cacheKey, null);
    return null;
  }

  for (const url of candidateLessonFiles(slug, deck, totalDecks)) {
    try {
      const res = await fetch(url);
      if (!res.ok) continue;
      const spec = (await res.json()) as ManualLessonSpec;
      if (spec && typeof spec === "object" && Array.isArray(spec.paragraphs)) {
        manualLessonCache.set(cacheKey, spec);
        return spec;
      }
    } catch {
      // probar siguiente candidato
    }
  }

  const bundle = await loadLessonsBundle(slug);
  const bundled = bundle?.[String(deck)] ?? bundle?.[String(deck).padStart(2, "0")];
  if (bundled && typeof bundled === "object") {
    manualLessonCache.set(cacheKey, bundled);
    return bundled;
  }

  manualLessonCache.set(cacheKey, null);
  return null;
}

export async function discoverManualLessons(slug: string, totalDecks = 100): Promise<{ lessonNumber: number; level: CefrLevel; indexInLevel: number; title: string }[]> {
  if (availableLessonsCache.has(slug)) return availableLessonsCache.get(slug)!;

  if (!indexFetchedCache.has(slug)) {
    indexFetchedCache.add(slug);
    try {
      const res = await fetch(`collections/${encodeURIComponent(slug)}/lecciones/index.json`);
      if (res.ok) {
        const data = (await res.json()) as {
          lessons?: { lessonNumber?: number; level?: string; title?: string }[];
        };
        if (Array.isArray(data?.lessons)) {
          const indexed = data.lessons
            .filter((item) => typeof item.lessonNumber === "number" && item.lessonNumber >= 1)
            .map((item) => {
              const num = item.lessonNumber!;
              const level = normalizeCefrLevel(item.level) ?? getLevelForDeck(num, totalDecks);
              const idxInLevel = ((num - 1) % LESSONS_PER_LEVEL) + 1;
              return {
                lessonNumber: num,
                level,
                indexInLevel: idxInLevel,
                title: item.title?.trim() || `Curso ${num}`,
              };
            })
            .sort((a, b) => a.lessonNumber - b.lessonNumber);
          availableLessonsCache.set(slug, indexed);
          return indexed;
        }
      }
    } catch {
      // fallback a lessons.json / exploración individual
    }
  }

  const bundle = await loadLessonsBundle(slug);
  if (bundle) {
    const fromBundle = Object.entries(bundle)
      .map(([k, spec]) => {
        const num = Number(k);
        if (!Number.isFinite(num) || num < 1) return null;
        const level = normalizeCefrLevel(spec.level) ?? getLevelForDeck(num, totalDecks);
        const idxInLevel = ((num - 1) % LESSONS_PER_LEVEL) + 1;
        manualLessonCache.set(`${slug}:${num}`, spec);
        return {
          lessonNumber: num,
          level,
          indexInLevel: idxInLevel,
          title: spec.title?.trim() || `Curso ${num}`,
        };
      })
      .filter((x): x is { lessonNumber: number; level: CefrLevel; indexInLevel: number; title: string } => x !== null)
      .sort((a, b) => a.lessonNumber - b.lessonNumber);
    availableLessonsCache.set(slug, fromBundle);
    return fromBundle;
  }

  // Sin index.json ni lessons.json el curso no tiene lecciones.
  availableLessonsCache.set(slug, []);
  return [];
}

export async function loadAllManualLessonsForLevel(slug: string, level: CefrLevel, totalDecks = 100): Promise<LessonUnit[]> {
  const list = (await discoverManualLessons(slug, totalDecks)).filter((entry) => entry.level === level);
  const units = await Promise.all(
    list.map(async (entry) => {
      const spec = await loadManualLessonFile(slug, entry.lessonNumber, totalDecks);
      return buildLessonUnit(slug, entry.lessonNumber, [], totalDecks, spec);
    })
  );
  return units.filter((u): u is LessonUnit => u !== null);
}

export function buildLessonUnit(
  slug: string,
  deck: number,
  cards: Card[],
  totalDecks: number,
  manualSpec?: ManualLessonSpec | null
): LessonUnit | null {
  if (!manualSpec) {
    return null;
  }

  const level = normalizeCefrLevel(manualSpec.level) ?? getLevelForDeck(deck, totalDecks);
  const resolvedRegion = manualSpec.region ?? "";
  const paragraphs = manualSpec.paragraphs ?? [];
  const cloze: ClozeItem[] = (manualSpec.cloze ?? []).map((item, idx) => {
    const matchedCard = cards.find((c) =>
      c.tgt.some((t) => t.toLowerCase() === item.answer.toLowerCase()) ||
      (item.accepted ?? []).some((a) => c.tgt.some((t) => t.toLowerCase() === a.toLowerCase()))
    );
    const sentence = item.sentence.includes("___")
      ? item.sentence.replace("___", item.answer)
      : item.sentence;
    return {
      id: `${slug}:manual:${deck}:${idx}`,
      sentence,
      blank: item.answer,
      accepted: item.accepted?.length ? item.accepted : [item.answer],
      translation: item.translation,
      hint: item.hint,
      card: matchedCard,
    };
  });

  return {
    slug,
    deck,
    level,
    title: manualSpec.title?.trim() || `Curso ${deck}`,
    region: resolvedRegion,
    paragraphs,
    cloze,
    singleQuiz: manualSpec.singleQuiz,
    multiQuiz: manualSpec.multiQuiz,
    isManual: true,
    highlightMode: manualSpec.highlightMode ?? "manual",
  };
}


export function lessonVocabularyToCards(
  slug: string,
  unitNum: number,
  spec: ManualLessonSpec | null | undefined,
  existingCards: Card[]
): Card[] {
  if (!spec) return [];
  const existingWords = new Set(
    existingCards.flatMap((c) => c.tgt.map((t) => t.trim().toLowerCase()))
  );
  const rawList = spec.vocabulary ?? [];
  const out: Card[] = [];
  rawList.forEach((item, idx) => {
    const w = item.word.trim();
    const m = item.meaning.trim();
    if (!w || !m || existingWords.has(w.toLowerCase())) return;
    existingWords.add(w.toLowerCase());
    const pos = 100_000 + unitNum * 100 + idx;
    out.push({
      id: `${slug}:${pos}`,
      slug,
      pos,
      deck: unitNum,
      src: m.split(/\s*;\s*/).filter(Boolean),
      tgt: [w],
      en: "",
      ipa: item.ipa,
      cat: spec.category?.trim() || spec.title?.trim() || `Unidad ${unitNum}`,
      lvl: spec.level,
    });
  });
  return out;
}

const normWord = (s: string) => s.normalize("NFC").replace(/[\u064B-\u065F\u0670\u0640]/g, "").trim().toLowerCase();

/** Cada curso con lección contiene solo sus palabras. Los cursos generados no repiten ninguna palabra de lección
 *  y ocupan, en orden, los números que las lecciones dejan libres. */
export function composeCourses(slug: string, base: Card[], specs: Map<number, ManualLessonSpec>): Card[] {
  const out: Card[] = [], words = new Set<string>(), used = new Set<string>(), lessons = new Set<number>();
  const baseByNorm = new Map<string, Card[]>();
  const baseNorms = new Map<Card, string[]>();
  for (const c of base) {
    const norms = c.tgt.map(normWord);
    baseNorms.set(c, norms);
    for (const k of norms) {
      if (!k) continue;
      let arr = baseByNorm.get(k);
      if (!arr) { arr = []; baseByNorm.set(k, arr); }
      arr.push(c);
    }
  }
  for (const [n, spec] of [...specs].sort((a, b) => a[0] - b[0])) {
    const own = new Set<string>();
    (spec.vocabulary ?? []).forEach((item, idx) => {
      const w = item.word.trim(), m = item.meaning.trim(), key = normWord(w);
      if (!key || !m || own.has(key)) return;
      own.add(key); words.add(key); lessons.add(n);
      /* Se reutiliza la tarjeta de la hoja (y su progreso) la primera vez; otra lección crea la suya. */
      const match = baseByNorm.get(key)?.find((c) => !used.has(c.id));
      if (match) used.add(match.id);
      const pos = match?.pos ?? 100_000 + n * 100 + idx;
      out.push({ ...match, id: match?.id ?? `${slug}:${pos}`, slug, pos, deck: n, lesson: true,
        src: m.split(/\s*;\s*/).filter(Boolean), tgt: [w], en: match?.en ?? "", ipa: item.ipa ?? match?.ipa,
        cat: match?.cat ?? spec.category ?? spec.title, lvl: spec.level ?? match?.lvl });
    });
  }
  const rest = base.filter((c) => !(baseNorms.get(c) ?? []).some((t) => words.has(t)));
  const numbers = new Map<number, number>();
  let k = 0;
  for (const d of [...new Set(rest.map((c) => c.deck))].sort((a, b) => a - b)) {
    do k++; while (lessons.has(k));
    numbers.set(d, lessons.size ? k : d);
  }
  return [...out, ...rest.map((c) => ({ ...c, deck: numbers.get(c.deck)! }))].sort((a, b) => a.deck - b.deck || a.pos - b.pos);
}
