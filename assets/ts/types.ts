export type Skill = "quiz" | "listen" | "match" | "write";
export const SKILLS: Skill[] = ["quiz", "listen", "match", "write"];
export type CefrLevel = "A1" | "A2" | "B1" | "B2";
export const CEFR_LEVELS: CefrLevel[] = ["A1", "A2", "B1", "B2"];
export const LESSONS_PER_LEVEL = 25;
export const LEVEL_EXAM_PASS_THRESHOLD = 0.8;
export const LEVEL_EXAM_COURSE_QUESTIONS = 40;
export const LEVEL_EXAM_INDIVIDUAL_QUESTIONS = 50;
export const PLACEMENT_QUESTIONS_PER_LEVEL = 25;
export const LEVEL_EXAM_DURATION_MS = 2 * 60 * 60 * 1000; // 2 horas reloj
export const LEVEL_EXAM_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000; // 1 semana

export interface CourseMeta {
  slug: string; // código del idioma que se aprende (fr, en, pt…)
  title: string;
  target_lang: string;
  source_lang: string; // siempre «es»: todos los cursos son para hispanohablantes
  card_count: number;
  deck_count: number;
  version: number;
  has_ipa?: boolean;
  deck_size?: number;
  attribution?: string;
  chunks?: string[];
  downloaded?: boolean;
  under_construction?: boolean;
  /** versión publicada (solo en la lista) */
  latest?: number;
}

export interface Card {
  id: string; // `${slug}:${pos}`
  slug: string;
  pos: number;
  deck: number; // 1..n; la ruta recorre los cursos en este orden
  src: string[]; // significado en español (la primera es la que se muestra)
  tgt: string[]; // traducciones aceptadas en el idioma del curso (la primera es la que se muestra)
  en: string; // palabra en inglés de la hoja (pista)
  ipa?: string;
  def?: string;
  cat?: string;
  lvl?: string;
  lesson?: boolean; // pertenece a un curso con lección
  auto?: boolean; // traducción marcada como automática en la hoja
}

/** Estado de repetición espaciada de una tarjeta. No existe hasta que se completa su curso por primera vez. */
export interface Srs {
  id: string; slug: string; pos: number; deck: number;
  ease: number; interval: number; reps: number; lapses: number;
  due: number; last: number; introduced: number;
  skills: Record<Skill, [number, number]>; // [aciertos, intentos] por tipo de prueba
  suspended?: boolean;
  updated: number;
}

export interface DeckState { id: string; slug: string; deck: number; started?: number; completed?: number; updated: number }

export interface LevelExamResult {
  id: string;
  slug: string;
  level: CefrLevel;
  score: number;
  passed: boolean;
  completedAt: number;
  lastAttemptAt?: number;
  mode?: "course" | "individual";
}

export interface PlacementExamResult {
  id: string;
  slug: string;
  score: number;
  total: number;
  recommendedLevel: CefrLevel;
  byLevel: Record<CefrLevel, { correct: number; total: number }>;
  completedAt: number;
}

export interface Note { id: string; slug: string; pos: number; text: string; deleted?: boolean; updated: number }
/** Actividad de un curso en un día. «reviews/correct» son repasos de repetición espaciada (primer intento); «tests» son todas las pruebas respondidas. */
export interface Activity { id: string; slug: string; day: string; reviews: number; correct: number; tests: number; seconds: number; learned: number; updated: number }

export interface Settings {
  theme: "system" | "light" | "dark";
  tts: boolean; // leer en voz alta al mostrar la respuesta
  ttsRate: number;
  accents: "lenient" | "strict";
  reviewSize: number; // tarjetas por sesión de repaso
  accentBar?: boolean; // mostrar barra de acentos en pruebas de escritura
  autoVerify?: boolean; // autoverificación inmediata al escribir la palabra correcta
  proximityAlerts?: boolean; // avisos visuales cuando se está cerca de la respuesta correcta
  strictSequence?: boolean; // bloqueo de cursos secuencial estricto
  fontSize?: "small" | "medium" | "large" | "xlarge";
  fontFamily?: "sans" | "serif" | "dyslexic";
  voiceByLang?: Record<string, string>; // voz preferida por idioma (slug -> voice name)
  studentName?: string; // nombre para la emisión del certificado
  sidebarDictionary?: boolean; // buscador rápido del diccionario en la barra lateral
}
export const DEFAULT_SETTINGS: Settings = {
  theme: "system",
  tts: true,
  ttsRate: 1,
  accents: "lenient",
  reviewSize: 20,
  accentBar: true,
  autoVerify: true,
  proximityAlerts: true,
  strictSequence: true,
  fontSize: "medium",
  fontFamily: "sans",
  voiceByLang: {},
  studentName: "",
  sidebarDictionary: true,
};

export interface ClozeItem {
  id: string;
  sentence: string;      // Oración con la palabra integrada
  blank: string;         // Palabra objetivo que se oculta
  accepted?: string[];   // Variantes válidas aceptadas
  translation: string;   // Traducción de la oración al español
  hint?: string;
  category?: string;
  card?: Card;
}

export type HighlightMode = "pending" | "all" | "manual" | "none";

export interface ManualSingleQuizSpec {
  prompt: string;
  options: string[];
  answer: string;
}

export interface ManualMultiQuizSpec {
  prompt: string;
  options: string[];
  correct: string[];
}

export interface ManualClozeItem {
  sentence: string;
  answer: string;
  accepted?: string[];
  translation: string;
  hint?: string;
}

export interface ManualLessonVocab {
  word: string;
  meaning: string;
  transliteration?: string;
  ipa?: string;
}

export interface ManualLessonSpec {
  title?: string;
  region?: string;
  level?: CefrLevel;
  paragraphs?: string[];
  vocabulary?: ManualLessonVocab[];
  category?: string;
  highlightMode?: HighlightMode;
  singleQuiz?: ManualSingleQuizSpec;
  multiQuiz?: ManualMultiQuizSpec;
  cloze?: ManualClozeItem[];
}

export interface LessonUnit {
  slug: string;
  deck: number;
  level: "A1" | "A2" | "B1" | "B2";
  title: string;
  region: string;
  paragraphs: string[];
  cloze: ClozeItem[];
  singleQuiz?: ManualSingleQuizSpec;
  multiQuiz?: ManualMultiQuizSpec;
  isManual?: boolean;
  highlightMode?: HighlightMode;
}

export const DAY = 86_400_000;
