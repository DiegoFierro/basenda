import { interruptPodcastForStudy } from "./podcast";
import { app, go, langName, type View } from "./app";
import { courseName } from "./courses";
import { missingView } from "./course";
import { getLevelForDeck, loadAllManualLessonsForLevel, normalizeCefrLevel } from "./lessons";
import { gradeWrite, shuffle as seededShuffle } from "./grade";
import { addActivity, getUnifiedCards, getCourse, saveLevelExam, savePlacementExam } from "./store";
import { h, icon, toast } from "./ui";
import {
  CEFR_LEVELS,
  LEVEL_EXAM_COURSE_QUESTIONS,
  LEVEL_EXAM_DURATION_MS,
  LEVEL_EXAM_INDIVIDUAL_QUESTIONS,
  LEVEL_EXAM_PASS_THRESHOLD,
  PLACEMENT_QUESTIONS_PER_LEVEL,
  type Card,
  type CefrLevel,
  type PlacementExamResult,
  type LessonUnit,
} from "./types";

type ExamQuestion =
  | {
      kind: "single";
      level: CefrLevel;
      sourceTag: string;
      prompt: string;
      options: string[];
      answer: string;
    }
  | {
      kind: "multi";
      level: CefrLevel;
      sourceTag: string;
      prompt: string;
      options: string[];
      correct: string[];
    }
  | {
      kind: "cloze";
      level: CefrLevel;
      sourceTag: string;
      sentenceBefore: string;
      sentenceAfter: string;
      answer: string;
      accepted: string[];
      translation: string;
    };

const shuffle = <T>(items: T[]): T[] => seededShuffle(items, (Math.random() * 0xffffffff) >>> 0);

function attachExamKeys(root: HTMLElement, onExit: () => void): () => void {
  const onKey = (e: KeyboardEvent) => {
    if (document.querySelector("dialog[open]") || e.ctrlKey || e.metaKey || e.altKey) return;
    const t = e.target as HTMLElement;
    const typing = t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement;
    if (e.key === "Escape") { e.preventDefault(); onExit(); return; }
    if (typing) return;

    const opts = Array.from(root.querySelectorAll<HTMLButtonElement>(".opt:not([disabled])"));
    if (opts.length && (e.key === "ArrowDown" || e.key === "ArrowRight" || e.key === "ArrowUp" || e.key === "ArrowLeft")) {
      e.preventDefault();
      const idx = opts.indexOf(document.activeElement as HTMLButtonElement);
      const delta = e.key === "ArrowDown" || e.key === "ArrowRight" ? 1 : -1;
      const nextIdx = idx === -1 ? (delta === 1 ? 0 : opts.length - 1) : (idx + delta + opts.length) % opts.length;
      opts[nextIdx].focus();
      return;
    }

    if (/^[1-9]$/.test(e.key)) {
      const btn = opts[Number(e.key) - 1];
      if (btn) { e.preventDefault(); btn.click(); }
      return;
    }
    if (e.key === "Enter") {
      if (t instanceof HTMLButtonElement && t.classList.contains("opt")) return;
      const nextBtn = root.querySelector<HTMLButtonElement>("#next-exam");
      if (nextBtn && t !== nextBtn) { e.preventDefault(); nextBtn.click(); }
    }
  };
  document.addEventListener("keydown", onKey);
  return () => document.removeEventListener("keydown", onKey);
}

function formatDuration(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return hrs > 0 ? `${hrs}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
}

function buildLessonQuestionsForLevel(lessons: LessonUnit[], level: CefrLevel): ExamQuestion[] {
  const pool: ExamQuestion[] = [];
  for (const unit of lessons) {
    if (unit.singleQuiz) {
      pool.push({
        kind: "single",
        level,
        sourceTag: `Curso ${unit.deck}`,
        prompt: unit.singleQuiz.prompt,
        options: [...unit.singleQuiz.options],
        answer: unit.singleQuiz.answer,
      });
    }
    if (unit.multiQuiz) {
      pool.push({
        kind: "multi",
        level,
        sourceTag: `Curso ${unit.deck}`,
        prompt: unit.multiQuiz.prompt,
        options: [...unit.multiQuiz.options],
        correct: [...unit.multiQuiz.correct],
      });
    }
    for (const item of unit.cloze) {
      const idx = item.sentence.indexOf(item.blank);
      const before = idx >= 0 ? item.sentence.slice(0, idx) : item.sentence;
      const after = idx >= 0 ? item.sentence.slice(idx + item.blank.length) : "";
      pool.push({
        kind: "cloze",
        level,
        sourceTag: `Curso ${unit.deck}`,
        sentenceBefore: before,
        sentenceAfter: after,
        answer: item.blank,
        accepted: item.accepted?.length ? item.accepted : [item.blank],
        translation: item.translation,
      });
    }
  }
  return pool;
}

function buildCardQuestionsForLevel(cards: Card[], allCards: Card[], level: CefrLevel, totalDecks: number): ExamQuestion[] {
  const byDeckCards = new Map<number, Card[]>();
  for (const c of cards) { const arr = byDeckCards.get(c.deck) ?? []; arr.push(c); byDeckCards.set(c.deck, arr); }
  const levelCards = cards.filter((c) => (normalizeCefrLevel(c.lvl) ?? getLevelForDeck(c.deck, totalDecks, byDeckCards.get(c.deck))) === level);
  const sourcePool = levelCards.length ? levelCards : allCards;
  const distractorPool = allCards.length >= 4 ? allCards : sourcePool;
  const out: ExamQuestion[] = [];

  for (const c of shuffle(sourcePool)) {
    const tgtWord = c.tgt[0] ?? "";
    const srcMeaning = c.src.join(", ");
    if (!tgtWord || !srcMeaning) continue;

    const distractors = shuffle(
      distractorPool.filter((other) => other.id !== c.id && other.src.join(", ") !== srcMeaning)
    )
      .slice(0, 3)
      .map((other) => other.src.join(", "));

    if (distractors.length >= 3) {
      out.push({
        kind: "single",
        level,
        sourceTag: `Tarjeta · Curso ${c.deck}`,
        prompt: `¿Cuál es el significado de «${tgtWord}»?`,
        options: shuffle([srcMeaning, ...distractors]),
        answer: srcMeaning,
      });
    }

    out.push({
      kind: "cloze",
      level,
      sourceTag: `Escritura · Curso ${c.deck}`,
      sentenceBefore: "Completa el término para «",
      sentenceAfter: "»",
      answer: tgtWord,
      accepted: c.tgt,
      translation: srcMeaning,
    });
  }

  return out;
}

function renderExamEmpty(slug: string, title: string, heading: string, body?: string): View {
  const root = h("div", { class: "session" },
    h("div", { class: "s-top" },
      h("a", { class: "iconbtn", href: `#/c/${slug}`, "aria-label": "Volver al curso" }, icon("x"))),
    h("div", { class: "q-card summary" },
      h("h2", { class: "h2" }, heading),
      ...(body ? [h("p", { class: "q-sub" }, body)] : []),
      h("div", { class: "s-actions" },
        h("a", { class: "btn btn-primary lg", href: `#/c/${slug}` }, "Volver al curso")))
  );
  return { title, el: root, focus: true, back: `/c/${slug}` };
}

function createExamRunner(opts: {
  root: HTMLElement;
  slug: string;
  tl: string;
  questions: ExamQuestion[];
  exitLabel: string;
  statusChip: HTMLElement;
  subLabel: (q: ExamQuestion) => string;
  onAnswer: (q: ExamQuestion, ok: boolean) => void;
  onFinish: () => Promise<void>;
}): () => void {
  const { root, slug, tl, questions, exitLabel, statusChip, subLabel, onAnswer, onFinish } = opts;
  let step = 0;

  const renderQ = () => {
    if (step >= questions.length) {
      void onFinish();
      return;
    }
    const q = questions[step];
    const pct = Math.round((step / questions.length) * 100);
    const top = h("div", { class: "s-top" },
      h("a", { class: "iconbtn", href: `#/c/${slug}`, "aria-label": exitLabel }, icon("x")),
      h("div", { class: "progress", role: "progressbar", "aria-valuemin": 0, "aria-valuemax": 100, "aria-valuenow": pct },
        h("i", { style: `width:${pct}%` })),
      statusChip,
      h("span", { class: "kicker" }, `${step + 1}/${questions.length}`));

    const cardEl = h("div", { class: "q-card" });
    const actionsEl = h("div", { class: "s-actions" });

    const advance = (ok: boolean, correctAnsText: string) => {
      onAnswer(q, ok);
      const fb = h("div", { class: "fb " + (ok ? "ok" : "bad") + (ok ? "" : " shake"), role: "status" },
        icon(ok ? "check" : "x", 20),
        h("div", { class: "grow" },
          h("strong", null, ok ? "¡Correcto!" : "Revisa la respuesta"),
          h("div", { class: "ans", lang: tl }, correctAnsText)));
      const nextBtn = h("button", {
        class: "btn btn-primary lg",
        id: "next-exam",
        type: "button",
        onClick: () => { step++; renderQ(); },
      }, step + 1 >= questions.length ? "Ver resultado" : "Siguiente pregunta ", h("kbd", null, "Enter"));
      actionsEl.replaceChildren(nextBtn);
      root.append(fb, actionsEl);
      nextBtn.focus();
    };

    if (q.kind === "single") {
      cardEl.append(
        h("div", { class: "q-sub" }, `${subLabel(q)} · Opción única`),
        h("p", { class: "q-word" }, q.prompt)
      );
      const ansLow = q.answer.trim().toLowerCase();
      const optsEl = h("div", { class: "opts" },
        ...q.options.map((optLabel, i) =>
          h("button", {
            class: "opt serif",
            type: "button",
            lang: tl,
            onClick: () => {
              const ok = optLabel.trim().toLowerCase() === ansLow;
              optsEl.querySelectorAll("button").forEach((b, bi) => {
                const hb = b as HTMLButtonElement;
                hb.disabled = true;
                if (bi === i) hb.classList.add(ok ? "right" : "wrong");
                if (!ok && q.options[bi].trim().toLowerCase() === ansLow) hb.classList.add("right");
              });
              advance(ok, q.answer);
            },
          }, h("kbd", null, String(i + 1)), optLabel)
        )
      );
      root.replaceChildren(top, cardEl, optsEl);
    } else if (q.kind === "multi") {
      const correctSet = new Set(q.correct.map((x) => x.trim().toLowerCase()));
      const picked = new Set<string>();
      cardEl.append(
        h("div", { class: "q-sub" }, `${subLabel(q)} · Selección múltiple`),
        h("p", { class: "q-word" }, q.prompt)
      );
      const optsEl = h("div", { class: "opts" },
        ...q.options.map((optLabel) => {
          const key = optLabel.trim().toLowerCase();
          const btn = h("button", {
            class: "opt serif",
            type: "button",
            lang: tl,
            onClick: () => {
              const on = !picked.has(key);
              if (on) picked.add(key); else picked.delete(key);
              btn.classList.toggle("is-selected", on);
            },
          }, optLabel);
          return btn;
        })
      );
      actionsEl.append(
        h("button", {
          class: "btn btn-primary lg",
          type: "button",
          onClick: () => {
            optsEl.querySelectorAll("button").forEach((b) => { (b as HTMLButtonElement).disabled = true; });
            const ok = picked.size === correctSet.size && [...correctSet].every((id) => picked.has(id));
            advance(ok, q.correct.join(", "));
          },
        }, "Comprobar selección")
      );
      root.replaceChildren(top, cardEl, optsEl, actionsEl);
    } else {
      cardEl.append(
        h("div", { class: "q-sub" }, `${subLabel(q)} · Completar en contexto`),
        h("p", { class: "q-word" }, `${q.sentenceBefore}______${q.sentenceAfter}`),
        ...(q.translation ? [h("p", { class: "muted" }, q.translation)] : [])
      );
      const input = h("input", {
        class: "input",
        type: "text",
        lang: tl,
        autocomplete: "off",
        autocapitalize: "off",
        spellcheck: "false",
        placeholder: `Escribe en ${langName(tl)}`,
        style: "max-width:380px;width:100%;text-align:center",
      }) as HTMLInputElement;
      const checkCloze = () => {
        const g = gradeWrite(input.value, q.accepted, app.settings.accents === "lenient");
        input.readOnly = true;
        advance(g.verdict !== "bad", q.answer);
      };
      input.addEventListener("keydown", (e) => {
        if ((e as KeyboardEvent).key === "Enter") { e.preventDefault(); checkCloze(); }
      });
      cardEl.append(input);
      actionsEl.append(h("button", { class: "btn btn-primary lg", type: "button", onClick: checkCloze }, "Comprobar"));
      root.replaceChildren(top, cardEl, actionsEl);
      input.focus();
    }
  };

  return renderQ;
}

export async function levelExamView(
  slug: string,
  rawLevel: string,
  opts?: { mode?: "course" | "individual" }
): Promise<View> {
  interruptPodcastForStudy();
  const meta = await getCourse(slug);
  if (!meta?.downloaded) return missingView();
  const level: CefrLevel = CEFR_LEVELS.includes(rawLevel as CefrLevel) ? (rawLevel as CefrLevel) : "A1";
  const mode: "course" | "individual" = opts?.mode === "individual" ? "individual" : "course";
  const targetCount = mode === "individual" ? LEVEL_EXAM_INDIVIDUAL_QUESTIONS : LEVEL_EXAM_COURSE_QUESTIONS;

  const allCards = await getUnifiedCards(slug);
  const totalDecks = Math.max(1, new Set(allCards.map((c) => c.deck)).size || meta.deck_count || 100);
  const levelLessons = await loadAllManualLessonsForLevel(slug, level, totalDecks);
  const tl = meta.target_lang;
  const name = courseName(meta);

  const combined = shuffle([
    ...buildLessonQuestionsForLevel(levelLessons, level),
    ...buildCardQuestionsForLevel(allCards, allCards, level, totalDecks),
  ]);
  const questions = combined.slice(0, Math.min(targetCount, combined.length));

  if (!questions.length) {
    return renderExamEmpty(slug, `Examen ${level} · ${name}`, `Sin preguntas disponibles para Nivel ${level}`, "Asegúrate de tener tarjetas o cursos descargadas en este curso.");
  }

  let scoreCount = 0;
  let finished = false;
  const startMs = performance.now();
  const deadlineMs = Date.now() + LEVEL_EXAM_DURATION_MS;
  const root = h("div", { class: "session" });
  const timerBadge = h("span", { class: "chip-s acc", "aria-live": "polite" }, formatDuration(LEVEL_EXAM_DURATION_MS));

  const renderDone = async (timedOut = false) => {
    if (finished) return;
    finished = true;
    window.clearInterval(timerId);
    const total = Math.max(1, questions.length);
    const pct = Math.round((scoreCount / total) * 100);
    const passed = pct / 100 >= LEVEL_EXAM_PASS_THRESHOLD;
    const secs = Math.min(LEVEL_EXAM_DURATION_MS / 1000, (performance.now() - startMs) / 1000);
    const nowTs = Date.now();

    await addActivity(slug, { tests: total, correct: scoreCount, seconds: secs });
    await saveLevelExam({
      id: `${slug}:${level}`,
      slug,
      level,
      score: pct,
      passed,
      completedAt: nowTs,
      lastAttemptAt: nowTs,
      mode,
    });
    if (passed) toast(`¡Examen ${level} aprobado con ${pct}%!`);

    root.replaceChildren(
      h("div", { class: "s-top" },
        h("a", { class: "iconbtn", href: `#/c/${slug}`, "aria-label": "Volver al curso" }, icon("x"))),
      h("div", { class: "q-card summary" },
        h("div", { class: "row" },
          h("span", { class: "chip-s " + (passed ? "ok" : "bad") }, passed ? "Aprobado (≥ 80%)" : "No aprobado (< 80%)"),
          h("span", { class: "kicker" }, `${name} · Nivel ${level} · ${mode === "individual" ? "Individual (50)" : "Curso (40)"}`)),
        h("h2", { class: "h2" }, timedOut ? "Tiempo agotado (2 horas)" : passed ? `¡Nivel ${level} aprobado!` : `Resultado del examen ${level}`),
        h("p", { class: "q-sub" }, `Obtuviste ${scoreCount} de ${total} (${pct} %). Se requiere un 80 % para aprobar.`),
        h("div", { class: "s-actions" },
          h("a", { class: "btn btn-primary lg", href: `#/c/${slug}` }, "Volver al curso"),
          h("a", { class: "btn btn-secondary lg", href: `#/c/${slug}/cert/${level}` }, `Certificado ${level}`))));
  };

  const timerId = window.setInterval(() => {
    if (finished) return;
    const rem = deadlineMs - Date.now();
    timerBadge.textContent = formatDuration(rem);
    if (rem <= 0) {
      window.clearInterval(timerId);
      void renderDone(true);
    }
  }, 1000);

  const renderQ = createExamRunner({
    root,
    slug,
    tl,
    questions,
    exitLabel: "Salir del examen",
    statusChip: timerBadge,
    subLabel: (q) => `Examen ${q.level} · ${q.sourceTag}`,
    onAnswer: (_q, ok) => { if (ok) scoreCount++; },
    onFinish: () => renderDone(false),
  });

  const detachKeys = attachExamKeys(root, () => go(`/c/${slug}`));
  renderQ();
  return {
    title: `Examen ${level} · ${name}`,
    el: root,
    focus: true,
    back: `/c/${slug}`,
    cleanup: () => {
      finished = true;
      window.clearInterval(timerId);
      detachKeys();
    },
  };
}

export async function placementExamView(slug: string): Promise<View> {
  interruptPodcastForStudy();
  const meta = await getCourse(slug);
  if (!meta?.downloaded) return missingView();
  const allCards = await getUnifiedCards(slug);
  const totalDecks = Math.max(1, new Set(allCards.map((c) => c.deck)).size || meta.deck_count || 100);
  const tl = meta.target_lang;
  const name = courseName(meta);

  const selectedByLevel: ExamQuestion[] = [];
  for (const lvl of CEFR_LEVELS) {
    const lessons = await loadAllManualLessonsForLevel(slug, lvl, totalDecks);
    const combined = shuffle([
      ...buildLessonQuestionsForLevel(lessons, lvl),
      ...buildCardQuestionsForLevel(allCards, allCards, lvl, totalDecks),
    ]);
    selectedByLevel.push(...combined.slice(0, Math.min(PLACEMENT_QUESTIONS_PER_LEVEL, combined.length)));
  }

  const questions = shuffle(selectedByLevel);
  if (!questions.length) {
    return renderExamEmpty(slug, `Nivelación · ${name}`, "Sin preguntas disponibles para nivelación");
  }

  const startMs = performance.now();
  const byLevelStats: Record<CefrLevel, { correct: number; total: number }> = {
    A1: { correct: 0, total: 0 },
    A2: { correct: 0, total: 0 },
    B1: { correct: 0, total: 0 },
    B2: { correct: 0, total: 0 },
  };
  for (const q of questions) byLevelStats[q.level].total++;
  const root = h("div", { class: "session" });

  const computeRecommendedLevel = (): CefrLevel => {
    const ratio = (lvl: CefrLevel) =>
      byLevelStats[lvl].total > 0 ? byLevelStats[lvl].correct / byLevelStats[lvl].total : 0;
    if (ratio("A1") < 0.6) return "A1";
    if (ratio("A2") < 0.6) return "A2";
    if (ratio("B1") < 0.6) return "B1";
    return ratio("B2") >= 0.6 ? "B2" : "B1";
  };

  const renderDone = async () => {
    const total = questions.length;
    const totalCorrect = CEFR_LEVELS.reduce((acc, lvl) => acc + byLevelStats[lvl].correct, 0);
    const pct = Math.round((totalCorrect / Math.max(1, total)) * 100);
    const recommendedLevel = computeRecommendedLevel();
    const secs = Math.min(1800, (performance.now() - startMs) / 1000);
    await addActivity(slug, { tests: total, correct: totalCorrect, seconds: secs });

    const result: PlacementExamResult = {
      id: `placement:${slug}`,
      slug,
      score: pct,
      total,
      recommendedLevel,
      byLevel: byLevelStats,
      completedAt: Date.now(),
    };
    await savePlacementExam(result);
    toast(`Nivelación completada · Nivel sugerido: ${recommendedLevel}`);

    root.replaceChildren(
      h("div", { class: "s-top" },
        h("a", { class: "iconbtn", href: `#/c/${slug}`, "aria-label": "Volver al curso" }, icon("x"))),
      h("div", { class: "q-card summary" },
        h("span", { class: "chip-s acc" }, `Nivel sugerido: ${recommendedLevel}`),
        h("h2", { class: "h2" }, `Resultado de nivelación · ${name}`),
        h("p", { class: "q-sub" }, `Aciertos totales: ${totalCorrect} de ${total} (${pct} %). Sin límite de tiempo.`),
        h("div", { class: "stack", style: "gap:var(--sp-2);margin:var(--sp-3) 0;text-align:left" },
          ...CEFR_LEVELS.map((lvl) =>
            h("div", { class: "row between" },
              h("strong", null, `Nivel ${lvl}`),
              h("span", { class: "muted" }, `${byLevelStats[lvl].correct} / ${byLevelStats[lvl].total}`))
          )
        ),
        h("div", { class: "s-actions" },
          h("a", { class: "btn btn-primary lg", href: `#/c/${slug}` }, `Continuar en ${recommendedLevel}`),
          h("a", { class: "btn btn-secondary lg", href: `#/c/${slug}/cert/${recommendedLevel}` }, `Certificado ${recommendedLevel}`)))
    );
  };

  const renderQ = createExamRunner({
    root,
    slug,
    tl,
    questions,
    exitLabel: "Salir de nivelación",
    statusChip: h("span", { class: "chip-s" }, "Sin límite de tiempo"),
    subLabel: (q) => `Nivelación · Bloque ${q.level} · ${q.sourceTag}`,
    onAnswer: (q, ok) => { if (ok) byLevelStats[q.level].correct++; },
    onFinish: renderDone,
  });

  const detachKeys = attachExamKeys(root, () => go(`/c/${slug}`));
  renderQ();
  return { title: `Nivelación · ${name}`, el: root, focus: true, back: `/c/${slug}`, cleanup: detachKeys };
}
