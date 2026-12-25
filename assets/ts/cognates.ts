/* Cognados: lógica pura (sin DOM ni almacenamiento) para que sea comprobable.
   Compara la palabra meta con su glosa en español y con palabras ya aprendidas en otros cursos,
   usando una «forma fonética» común. La interfaz está en cognate-ui.ts. */

/* ───────── Normalización ───────── */

export function stripDiacritics(s: string): string {
  return s.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
}

const CYRILLIC: Record<string, string> = {
  а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ж: "j", з: "z", и: "i", й: "i", к: "k", л: "l", м: "m",
  н: "n", о: "o", п: "p", р: "r", с: "s", т: "t", у: "u", ф: "f", х: "h", ц: "c", ч: "ch", ш: "sh", щ: "sh",
  ъ: "", ы: "i", ь: "", э: "e", ю: "yu", я: "ya", і: "i", ї: "i", є: "ye", ґ: "g", ђ: "dj", ј: "j", љ: "l",
  њ: "n", ћ: "c", џ: "dj", ѓ: "g", ќ: "k", ѕ: "z",
};
const GREEK: Record<string, string> = {
  α: "a", β: "v", γ: "g", δ: "d", ε: "e", ζ: "z", η: "i", θ: "t", ι: "i", κ: "k", λ: "l", μ: "m", ν: "n",
  ξ: "ks", ο: "o", π: "p", ρ: "r", σ: "s", ς: "s", τ: "t", υ: "i", φ: "f", χ: "h", ψ: "ps", ω: "o",
};

export type Script = "latin" | "cyrillic" | "greek" | "other";
export function scriptOf(s: string): Script {
  if (/\p{Script=Latin}/u.test(s)) return "latin";
  if (/\p{Script=Cyrillic}/u.test(s)) return "cyrillic";
  if (/\p{Script=Greek}/u.test(s)) return "greek";
  return "other";
}

/** Cirílico y griego a letras latinas (aproximación fonética pensada para comparar con el español). */
export function romanize(s: string): string {
  const base = stripDiacritics(s).replace(/ου/g, "u");
  return Array.from(base).map((ch) => CYRILLIC[ch] ?? GREEK[ch] ?? ch).join("");
}

const ARTICLES = new Set([
  "el", "la", "los", "las", "un", "una", "unos", "unas", "lo", "ο", "η", "το", "οι", "τα", "των", "ενα", "μια", "ενας",
  "o", "a", "os", "as", "um", "uma", "il", "gli", "le", "uno", "les", "des", "du", "de", "els", "ses",
  "the", "an", "der", "die", "das", "ein", "eine", "het", "een", "et", "ett", "en", "al", "del",
]);

/** Determinantes que van DESPUÉS del sustantivo (criollo haitiano: «liv la», «fanm nan», «bagay yo»). */
const POSTPOSED: Record<string, Set<string>> = { ht: new Set(["a", "an", "la", "lan", "nan", "yo"]) };

/** Quita paréntesis, artículos iniciales y elisiones (l', d'). Devuelve el núcleo léxico.
    `lang` (código del curso) activa reglas propias, como los determinantes pospuestos. */
export function coreOf(raw: string, lang?: string): string {
  let s = raw.replace(/\(.*?\)/g, " ").replace(/^(to|zu|att|å)\s+(?=\S)/i, "").trim();
  s = s.replace(/^[\p{L}]{1,2}['’]/u, "").trim();
  const parts = s.split(/\s+/);
  if (parts.length > 1 && ARTICLES.has(stripDiacritics(parts[0]).replace(/[^\p{L}]/gu, ""))) s = parts.slice(1).join(" ");
  const post = lang ? POSTPOSED[lang] : undefined;
  if (post) {
    const w = s.trim().split(/\s+/);
    if (w.length > 1 && post.has(stripDiacritics(w[w.length - 1]))) s = w.slice(0, -1).join(" ");
  }
  return s.trim();
}

/** Variantes de una celda: «casa, hogar» o «a/b» → ["casa", "hogar"]. */
export function variantsOf(list: string[], max = 3, lang?: string): string[] {
  const out: string[] = [];
  for (const item of list) {
    for (const part of item.split(/[,;/]/)) {
      const c = coreOf(part, lang);
      if (c && !out.includes(c)) out.push(c);
      if (out.length >= max) return out;
    }
  }
  return out;
}

export function isInfinitive(es: string): boolean {
  return /^[\p{L}]{3,}(ar|er|ir)(se)?$/u.test(stripDiacritics(es));
}

/** Forma fonética aproximada: lo que suena igual (c/k/qu, v/b, z/s, h muda, dobles) se escribe igual. */
export function skeleton(raw: string, opts: { verbOf?: boolean; lang?: string } = {}): string {
  let s = romanize(coreOf(raw, opts.lang)).replace(/[^a-z]/g, "");
  s = s
    .replace(/(.)\1+/g, "$1")
    .replace(/ph/g, "f").replace(/th/g, "t").replace(/ch/g, "ʃ").replace(/sh/g, "ʃ").replace(/qu/g, "k").replace(/ck/g, "k")
    .replace(/(tion|sion|cion|zione|sione)s?$/, "sion")
    .replace(/(dad|tad|tat|tate)$/, "t")
    .replace(/c(?=[eiy])/g, "s").replace(/c/g, "k")
    .replace(/z/g, "s").replace(/y/g, "i").replace(/[vw]/g, "b").replace(/h/g, "")
    .replace(/ct/g, "t").replace(/pt/g, "t")
    .replace(/(.)\1+/g, "$1");
  if (opts.verbOf) s = s.replace(/(are|ere|ire|ar|er|ir|re|r)$/, "");
  if (s.length > 4) s = s.replace(/[aeiou]$/, "");
  return s;
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
}

/** 0‒1 entre dos formas fonéticas. Las muy cortas solo valen si son idénticas. */
export function skeletonSimilarity(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return a.length >= 2 ? 1 : 0;
  if (Math.min(a.length, b.length) < 4) return 0;
  return 1 - levenshtein(a, b) / Math.max(a.length, b.length);
}

/* ───────── Español ↔ palabra meta ───────── */

export type EsTier = "same" | "close" | "related";
export interface SpanishCognate { esWord: string; tgtWord: string; tier: EsTier; similarity: number; romanized?: string }
export interface CardLike { src: string[]; tgt: string[] }

export const ES_THRESHOLD = 0.7;

export function detectSpanishCognate(card: CardLike, lang?: string): SpanishCognate | null {
  const esList = variantsOf(card.src, 3), tgtList = variantsOf(card.tgt, 3, lang);
  let best: SpanishCognate | null = null;
  for (const es of esList) {
    const verb = isInfinitive(es);
    const sk = skeleton(es, { verbOf: verb });
    for (const tgt of tgtList) {
      const sim = skeletonSimilarity(sk, skeleton(tgt, { verbOf: verb, lang }));
      if (sim < ES_THRESHOLD) continue;
      const nonLatin = scriptOf(tgt) !== "latin";
      const same = !nonLatin && stripDiacritics(es) === stripDiacritics(tgt);
      const tier: EsTier = same ? "same" : sim >= 0.85 ? "close" : "related";
      if (!best || sim > best.similarity) {
        best = { esWord: es, tgtWord: tgt, tier, similarity: sim, romanized: nonLatin ? romanize(tgt) : undefined };
      }
    }
  }
  return best;
}

/* ───────── Falsos amigos (palabra meta que se parece a otra española con distinto significado) ───────── */

// curso → palabra meta (sin acentos ni artículo) → palabra española con la que se confunde
export const FALSE_FRIENDS: Record<string, Record<string, string>> = {
  en: {
    actually: "actualmente", embarrassed: "embarazada", library: "librería", carpet: "carpeta", constipated: "constipado",
    exit: "éxito", success: "suceso", sensible: "sensible", sympathetic: "simpático", fabric: "fábrica", large: "largo",
    college: "colegio", assist: "asistir", attend: "atender", pretend: "pretender", realize: "realizar", lecture: "lectura",
    parents: "parientes", resume: "resumir", date: "dato", support: "soportar", eventually: "eventualmente", preservative: "preservativo",
    rope: "ropa", mayor: "mayor", pie: "pie", sin: "sin", dice: "dice", contest: "contestar", deception: "decepción", disgust: "disgusto",
    idiom: "idioma", vase: "vaso", intoxicated: "intoxicado", ordinary: "ordinario",
  },
  fr: { attendre: "atender", demander: "demandar", rester: "restar", location: "locación", large: "largo", crier: "criar", salir: "salir", constipe: "constipado", sale: "sale", dos: "dos" },
  pt: { esquisito: "exquisito", largo: "largo", pegar: "pegar", cena: "cena", oficina: "oficina", rato: "rato", polvo: "polvo", salada: "salada", apelido: "apellido", borracha: "borracha", pronto: "pronto", mala: "mala", vaso: "vaso", embaracado: "embarazado" },
  it: { burro: "burro", largo: "largo", camera: "cámara", caldo: "caldo", salire: "salir", fattoria: "factoría", morbido: "mórbido" },
};

export interface FalseFriend { lookalike: string; identical: boolean }

export function detectFalseFriend(slug: string, card: CardLike): FalseFriend | null {
  const table = FALSE_FRIENDS[slug];
  if (!table) return null;
  for (const w of variantsOf(card.tgt, 3, slug)) {
    const key = stripDiacritics(w);
    const look = table[key];
    if (look) return { lookalike: look, identical: stripDiacritics(look) === key };
  }
  return null;
}

/* ───────── Otros cursos que ya estudias ───────── */

export type PeerKind = "exact" | "shift" | "script";
export interface PeerMatch { slug: string; word: string; kind: PeerKind; similarity: number }
export interface PeerWord { slug: string; word: string }
export type PeerIndex = Map<string, PeerWord[]>;

const FAMILIES: string[][] = [
  ["es", "pt", "it", "fr", "ca", "gl", "ro", "oc", "ia", "neolatino", "lad", "la"],
  ["sv", "da", "no", "nb", "nn", "is", "fo"],
  ["bs", "hr", "sr", "sl", "mk", "bg"],
  ["pl", "cs", "sk", "ru", "uk", "be", "bg"],
  ["en", "de", "nl", "af", "fy", "lb", "yi"],
];
const FAMILY_OF = new Map<string, number>();
FAMILIES.forEach((f, idx) => f.forEach((code) => FAMILY_OF.set(code, idx)));
const sameFamily = (a: string, b: string) => {
  const fa = FAMILY_OF.get(a);
  return fa !== undefined && fa === FAMILY_OF.get(b);
};
export const PEER_THRESHOLD = 0.74;
export const PEER_THRESHOLD_FAMILY = 0.62;

const glossKey = (s: string) => stripDiacritics(coreOf(s)).replace(/[^a-z0-9 ]/g, "");

/** Índice glosa española → palabras ya aprendidas en otros cursos. */
export function buildPeerIndex(cards: { slug: string; src: string[]; tgt: string[] }[]): PeerIndex {
  const idx: PeerIndex = new Map();
  for (const c of cards) {
    const word = coreOf((c.tgt[0] ?? "").split(/[,;/]/)[0], c.slug);
    if (!word) continue;
    for (const g of variantsOf(c.src, 2)) {
      const k = glossKey(g);
      if (!k) continue;
      const list = idx.get(k) ?? [];
      list.push({ slug: c.slug, word });
      idx.set(k, list);
    }
  }
  return idx;
}

const skeletonCache = new Map<string, string>();
function cachedSkeleton(raw: string, lang?: string): string {
  const key = lang ? `${lang}\0${raw}` : raw;
  let val = skeletonCache.get(key);
  if (val === undefined) {
    if (skeletonCache.size >= 4096) skeletonCache.clear();
    val = skeleton(raw, { lang });
    skeletonCache.set(key, val);
  }
  return val;
}

export function findPeerMatch(card: CardLike, slug: string, peers: PeerIndex): PeerMatch | null {
  const mine = coreOf((card.tgt[0] ?? "").split(/[,;/]/)[0], slug);
  if (!mine || !peers.size) return null;
  const mineSk = cachedSkeleton(mine, slug);
  let best: PeerMatch | null = null;
  for (const g of variantsOf(card.src, 2)) {
    for (const p of peers.get(glossKey(g)) ?? []) {
      if (p.slug === slug) continue;
      const sim = skeletonSimilarity(mineSk, cachedSkeleton(p.word, p.slug));
      if (sim < (sameFamily(slug, p.slug) ? PEER_THRESHOLD_FAMILY : PEER_THRESHOLD)) continue;
      const diffScript = scriptOf(mine) !== scriptOf(p.word);
      const kind: PeerKind = diffScript ? "script" : stripDiacritics(coreOf(mine)) === stripDiacritics(coreOf(p.word)) ? "exact" : "shift";
      if (!best || sim > best.similarity) best = { slug: p.slug, word: p.word, kind, similarity: sim };
    }
  }
  return best;
}

/* ───────── Resultado combinado ───────── */

export interface CognateInfo { es?: SpanishCognate; peer?: PeerMatch; falseFriend?: FalseFriend }

export function analyzeCard(card: CardLike, slug: string, peers: PeerIndex): CognateInfo | null {
  const falseFriend = detectFalseFriend(slug, card) ?? undefined;
  const es = falseFriend ? undefined : detectSpanishCognate(card, slug) ?? undefined;
  const peer = findPeerMatch(card, slug, peers) ?? undefined;
  return es || peer || falseFriend ? { es, peer, falseFriend } : null;
}

/* ───────── Diferencias ortográficas ───────── */

export interface DiffPart { text: string; changed: boolean }

/** Marca las letras de `tgt` que no están en `es` (subsecuencia común más larga, sin tildes). */
export function spellingDiff(es: string, tgt: string): DiffPart[] {
  const a = Array.from(es), b = Array.from(tgt);
  const ka = a.map((c) => stripDiacritics(c)), kb = b.map((c) => stripDiacritics(c));
  const dp = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) dp[i][j] = ka[i] === kb[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  }
  const changed = new Array<boolean>(b.length).fill(true);
  for (let i = 0, j = 0; i < a.length && j < b.length;) {
    if (ka[i] === kb[j]) { changed[j] = false; i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) i++;
    else j++;
  }
  const parts: DiffPart[] = [];
  b.forEach((ch, j) => {
    const last = parts[parts.length - 1];
    if (last && last.changed === changed[j]) last.text += ch;
    else parts.push({ text: ch, changed: changed[j] });
  });
  return parts;
}
