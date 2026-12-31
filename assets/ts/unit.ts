/* Cursos: sección de lecciones del curso y vista de aprendizaje a pantalla completa paso a paso. */
import { getSignedInProfile } from "./profiles";
import { flashcard } from "./flashcard";
import { app, go, type View } from "./app";
import { buildLessonUnit, discoverManualLessons, getLevelForDeck, loadManualLessonFile } from "./lessons";
import { gradeWrite } from "./grade";
import { renderInputAccessories } from "./keyboards";
import { stageOf } from "./srs";
import { addActivity, decksOf, getUnifiedCards, getCourse, getSrs } from "./store";
import { speak, hasVoice } from "./tts";
import { h, icon, iconBtn } from "./ui";
import { courseName } from "./courses";
import { missingView } from "./course";
import type { Card, CefrLevel, ClozeItem, HighlightMode, ManualLessonSpec } from "./types";

type InlineSegment =
  | { kind: "text"; text: string }
  | {
      kind: "manual";
      word: string;
      meaning?: string;
      transliteration?: string;
      ipa?: string;
    };

function parseManualSegments(text: string): InlineSegment[] {
  const segs: InlineSegment[] = [];
  let cursor = 0;
  while (cursor < text.length) {
    const start = text.indexOf("[[", cursor);
    if (start === -1) {
      segs.push({ kind: "text", text: text.slice(cursor) });
      break;
    }
    if (start > cursor) {
      segs.push({ kind: "text", text: text.slice(cursor, start) });
    }
    const end = text.indexOf("]]", start + 2);
    if (end === -1) {
      segs.push({ kind: "text", text: text.slice(start) });
      break;
    }
    const rawInner = text.slice(start + 2, end);
    const parts = rawInner.split("|").map((p) => p.trim());
    const word = parts[0] ?? "";
    if (word) {
      segs.push({
        kind: "manual",
        word,
        meaning: parts[1] || undefined,
        transliteration: parts[2] || undefined,
        ipa: parts[3] || undefined,
      });
    }
    cursor = end + 2;
  }
  return segs;
}

export async function unitView(slug: string, lessonNum = 1): Promise<View> {
  
  const meta = await getCourse(slug);
  if (!meta) return missingView();

  const [allCards, srs] = await Promise.all([
    getUnifiedCards(slug).catch(() => [] as Card[]),
    getSrs(slug).catch(() => new Map()),
  ]);
  const byDeck = decksOf(allCards);
  const deckList = byDeck.get(lessonNum) ?? allCards.slice(0, 20);

  const globalLookup = new Map<string, Card>();
  for (const c of allCards) {
    for (const t of c.tgt) {
      const k = t.trim().toLowerCase();
      if (k && !globalLookup.has(k)) globalLookup.set(k, c);
    }
  }

  const manualLessons = await discoverManualLessons(slug, 100).catch(() => []);
  const initialLesson = manualLessons.some((l) => l.lessonNumber === lessonNum)
    ? lessonNum
    : (manualLessons[0]?.lessonNumber ?? lessonNum);
  const initialLevel: CefrLevel =
    manualLessons.find((l) => l.lessonNumber === initialLesson)?.level ??
    getLevelForDeck(initialLesson, 100);

  let activeLevel: CefrLevel = initialLevel;
  let activeLesson = initialLesson;

  const voice = await hasVoice(meta.target_lang).catch(() => false);
  const tl = meta.target_lang;
  const lessonsListPath = `/c/${slug}`;

  let popoverEl: HTMLElement | null = null;
  const closePopover = () => {
    popoverEl?.remove();
    popoverEl = null;
  };
  const onDocKey = (e: KeyboardEvent) => {
    if (e.key === "Escape" && popoverEl) {
      e.preventDefault();
      closePopover();
    }
  };
  document.addEventListener("keydown", onDocKey);

  const showWordDetails = (
    targetWord: string,
    meaningText: string,
    c?: Card,
    manualTranslit?: string,
    manualIpa?: string
  ) => {
    closePopover();
    const resolvedTranslit = manualTranslit || undefined;
    const resolvedIpa = manualIpa || c?.ipa || undefined;
    popoverEl = h("div", {
      class: "card word-popover",
      role: "dialog",
      "aria-modal": "false",
    },
      h("div", { class: "row between", style: "margin-bottom:var(--sp-2)" },
        h("div", { class: "row", style: "gap:var(--sp-2)" },
          h("strong", { style: "font-size:var(--fs-lg)", lang: tl }, targetWord),
          voice ? iconBtn("volume", "Pronunciar", () => void speak(targetWord, tl, app.settings.ttsRate)) : null),
        h("button", { class: "iconbtn", type: "button", "aria-label": "Cerrar", onClick: closePopover }, icon("x", 16))),
      h("div", { style: "font-weight:600;margin:var(--sp-1) 0" }, meaningText),
      resolvedTranslit ? h("div", { class: "muted", style: "font-size:var(--fs-xs)" }, `Transcripción: ${resolvedTranslit}`) : null,
      resolvedIpa ? h("div", { class: "muted", style: "font-size:var(--fs-xs)" }, `IPA: ${resolvedIpa}`) : null);
    document.body.append(popoverEl);
    if (voice) void speak(targetWord, tl, app.settings.ttsRate);
  };

  const root = h("div", { class: "session" });

  const renderLessonBody = async () => {
    const lessonCards = byDeck.get(activeLesson) ?? deckList;
    const manualSpec: ManualLessonSpec | null = await loadManualLessonFile(slug, activeLesson, 100).catch(() => null);
    const inLevel = manualLessons.some((l) => l.lessonNumber === activeLesson && l.level === activeLevel);
    const unitData = inLevel ? buildLessonUnit(slug, activeLesson, lessonCards, 100, manualSpec) : null;

    const topBarEmpty = h("div", { class: "s-top" },
      iconBtn("x", "Salir del curso", () => go(lessonsListPath)),
      h("div", { class: "progress", role: "progressbar", "aria-valuemin": 0, "aria-valuemax": 100, "aria-valuenow": 0 }, h("i", { style: "width:0%" })),
      iconBtn("keyboard", "Atajos de teclado (?)", () => window.dispatchEvent(new CustomEvent("basenda:shortcuts"))));

    if (!unitData) {
      root.replaceChildren(
        topBarEmpty,
        h("div", { class: "card stack", style: "gap:var(--sp-3)" },
          h("h3", { class: "h2", style: "margin:0" }, "Curso no disponible"),
          h("p", { class: "muted", style: "margin:0" },
            "No encontramos el contenido de este curso.")),
        h("div", { class: "s-actions" },
          h("span", { class: "grow" }),
          h("a", { class: "btn btn-primary lg", href: `#${lessonsListPath}` }, "Volver al curso"))
      );
      return;
    }

    const mode: HighlightMode = unitData.highlightMode ?? "manual";
    let phraseRe: RegExp | null = null;
    if (mode === "pending" || mode === "all") {
      const phrases: string[] = [];
      const seen = new Set<string>();
      for (const c of allCards) {
        for (const t of c.tgt) {
          const phrase = t.trim();
          const low = phrase.toLowerCase();
          if (!phrase || phrase.length < 2 || seen.has(low)) continue;
          seen.add(low);
          phrases.push(phrase);
        }
      }
      if (phrases.length) {
        phrases.sort((a, b) => b.length - a.length);
        const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        phraseRe = new RegExp(`(${phrases.map(esc).join("|")})`, "gi");
      }
    }

    const makeWordMark = (
      cls: string,
      wordText: string,
      meaningText: string,
      cardRef?: Card,
      manualTranslit?: string,
      manualIpa?: string
    ) =>
      h("mark", {
        class: cls,
        tabindex: 0,
        role: "button",
        lang: tl,
        style: "cursor:pointer;padding:1px 6px;border-radius:4px;background:var(--c-accent-soft);color:var(--c-on-accent-soft);font-weight:600",
        onClick: () => showWordDetails(wordText, meaningText, cardRef, manualTranslit, manualIpa),
        onKeydown: (e: KeyboardEvent) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            showWordDetails(wordText, meaningText, cardRef, manualTranslit, manualIpa);
          }
        },
      }, wordText);

    const renderPlainWithAutoHighlight = (pEl: HTMLElement, plainText: string) => {
      if (mode === "none" || mode === "manual" || !phraseRe) {
        pEl.append(document.createTextNode(plainText));
        return;
      }
      for (const part of plainText.split(phraseRe)) {
        if (!part) continue;
        const mCard = globalLookup.get(part.toLowerCase());
        const shouldHighlight = mCard && (mode === "all" || stageOf(srs.get(mCard.id)) !== "mature");
        if (shouldHighlight && mCard) {
          pEl.append(makeWordMark("target-chip pending", part, mCard.src.join(", "), mCard));
        } else {
          pEl.append(document.createTextNode(part));
        }
      }
    };

    const buildParagraphElement = (p: unknown): HTMLElement => {
      const pText = typeof p === "string" ? p : String((p as { text?: unknown })?.text ?? "");
      const pEl = h("p", { style: "margin:0;line-height:1.85;font-size:var(--fs-md)" });
      const segs = parseManualSegments(pText);
      for (const seg of segs) {
        if (seg.kind === "text") {
          renderPlainWithAutoHighlight(pEl, seg.text);
        } else {
          const matchedCard = globalLookup.get(seg.word.toLowerCase());
          const meaning = seg.meaning
            ? seg.meaning
            : matchedCard
              ? matchedCard.src.join(", ")
              : "Sin tarjeta asociada en el curso";
          if (mode === "none") {
            pEl.append(document.createTextNode(seg.word));
          } else {
            pEl.append(
              makeWordMark(
                "target-chip manual-mark",
                seg.word,
                meaning,
                matchedCard,
                seg.transliteration,
                seg.ipa
              )
            );
          }
        }
      }
      return pEl;
    };

    interface LessonStep {
      kind: "explain" | "quiz";
      label: string;
      /** Devuelve [tarjeta de contenido, barra de acciones]: la barra queda anclada al pie, como en los mazos. */
      render: (onNext: () => void, isLast: boolean) => [HTMLElement, HTMLElement];
    }

    const steps: LessonStep[] = [];
    const part = new URLSearchParams(location.hash.split("?")[1]).get("part");
    const lessonHeading = unitData.title && unitData.title !== `Curso ${unitData.deck}`
      ? `LECCIÓN ${unitData.deck} · ${unitData.title}`
      : `LECCIÓN ${unitData.deck}`;

    if (unitData.paragraphs.length) {
      unitData.paragraphs.forEach((p, idx) => {
        steps.push({
          kind: "explain",
          label: `Texto y explicación (${idx + 1}/${unitData.paragraphs.length})`,
          render: (onNext, isLast) => {
            const btn = h("button", {
              type: "button",
              class: "btn btn-primary lg",
              onClick: onNext,
            }, isLast ? "Finalizar curso" : "Continuar");
            const actions = h("div", { class: "s-actions" },
              h("span", { class: "grow kicker" }, "Lee y toca las palabras resaltadas para ver detalles."),
              btn);
            const body = h("div", { class: "stack", style: "gap:var(--sp-3)" },
              h("div", { class: "row between wrap", style: "gap:var(--sp-2)" },
                h("span", { class: "chip-s acc" }, `${lessonHeading} · NIVEL ${unitData.level}`)),
              buildParagraphElement(p));
            return [h("div", { class: "card stack session-step-card" }, body), actions];
          },
        });
      });
    } else {
      steps.push({
        kind: "explain",
        label: "Explicación",
        render: (onNext, isLast) => {
          const btn = h("button", {
            type: "button",
            class: "btn btn-primary lg",
            onClick: onNext,
          }, isLast ? "Finalizar curso" : "Continuar");
          const actions = h("div", { class: "s-actions" }, h("span", { class: "grow" }), btn);
          const body = h("div", { class: "stack", style: "gap:var(--sp-2)" },
            h("span", { class: "chip-s acc" }, lessonHeading),
            h("p", { class: "muted", style: "margin:0" }, "Revisa los ejercicios de este curso."));
          return [h("div", { class: "card stack session-step-card" }, body), actions];
        },
      });
    }

    deckList.forEach((c, i) => {
      steps.push({
        kind: "explain",
        label: `Vocabulario (${i + 1}/${deckList.length})`,
        render: (onNext, isLast) => [
          h("div", { class: "flash-wrap session-step-card" }, flashcard(c, meta.target_lang, Boolean(meta.has_ipa))),
          h("div", { class: "s-actions" }, h("button", { type: "button", class: "btn btn-primary lg grow", onClick: onNext }, isLast ? "Finalizar curso" : "Siguiente")),
        ],
      });
    });

    if (unitData.singleQuiz) {
      const sq = unitData.singleQuiz;
      steps.push({
        kind: "quiz",
        label: "Comprensión · Opción única",
        render: (onNext, isLast) => {
          const singleFb = h("div", { role: "status" });
          const nextBtn = h("button", {
            type: "button",
            class: "btn btn-primary lg",
            style: "display:none",
            onClick: onNext,
          }, isLast ? "Finalizar curso" : "Continuar") as HTMLButtonElement;
          const optsHost = h("div", { class: "opts" });
          optsHost.append(
            ...sq.options.map((optLabel, idx) =>
              h("button", {
                type: "button",
                class: "opt",
                onClick: () => {
                  const ok = optLabel === sq.answer;
                  optsHost.querySelectorAll("button").forEach((b, i) => {
                    b.classList.toggle("right", sq.options[i] === sq.answer);
                    b.classList.toggle("wrong", i === idx && !ok);
                  });
                  singleFb.replaceChildren(
                    h("div", { class: `fb ${ok ? "ok" : "bad"}` },
                      ok ? "¡Respuesta correcta!" : `Respuesta correcta: ${sq.answer}`)
                  );
                  nextBtn.style.display = "";
                  void addActivity(slug, { tests: 1, correct: ok ? 1 : 0 });
                },
              }, h("kbd", null, String.fromCharCode(65 + idx)), optLabel)
            )
          );
          const body = h("div", { class: "stack", style: "gap:var(--sp-3)" },
            h("span", { class: "chip-s acc", style: "align-self:flex-start" }, "Ejercicio · Opción única"),
            h("h3", { class: "h2", style: "margin:0" }, sq.prompt),
            optsHost,
            singleFb);
          const actions = h("div", { class: "s-actions" }, h("span", { class: "grow" }), nextBtn);
          return [h("div", { class: "card stack session-step-card" }, body), actions];
        },
      });
    }

    if (unitData.multiQuiz) {
      const mq = unitData.multiQuiz;
      steps.push({
        kind: "quiz",
        label: "Comprensión · Selección múltiple",
        render: (onNext, isLast) => {
          const expected = new Set(mq.correct);
          const selected = new Set<string>();
          const multiFb = h("div", { role: "status" });
          const nextBtn = h("button", {
            type: "button",
            class: "btn btn-primary lg",
            style: "display:none",
            onClick: onNext,
          }, isLast ? "Finalizar curso" : "Continuar") as HTMLButtonElement;
          const multiBox = h("div", { class: "stack", style: "gap:var(--sp-2)" });
          for (const optLabel of mq.options) {
            const cb = h("input", { type: "checkbox" }) as HTMLInputElement;
            cb.addEventListener("change", () => {
              if (cb.checked) selected.add(optLabel);
              else selected.delete(optLabel);
            });
            multiBox.append(h("label", { class: "row", style: "gap:var(--sp-2);cursor:pointer" }, cb, h("span", null, optLabel)));
          }
          const checkBtn = h("button", {
            type: "button",
            class: "btn btn-secondary",
            onClick: () => {
              const ok = selected.size === expected.size && [...selected].every((x) => expected.has(x));
              multiFb.replaceChildren(
                h("div", { class: `fb ${ok ? "ok" : "bad"}` },
                  ok ? "¡Selección exacta!" : `Opciones correctas: ${mq.correct.join(", ")}`)
              );
              nextBtn.style.display = "";
              void addActivity(slug, { tests: 1, correct: ok ? 1 : 0 });
            },
          }, "Comprobar");
          const body = h("div", { class: "stack", style: "gap:var(--sp-3)" },
            h("span", { class: "chip-s acc", style: "align-self:flex-start" }, "Ejercicio · Selección múltiple"),
            h("h3", { class: "h2", style: "margin:0" }, mq.prompt),
            multiBox,
            multiFb);
          const actions = h("div", { class: "s-actions" }, h("span", { class: "grow" }), checkBtn, nextBtn);
          return [h("div", { class: "card stack session-step-card" }, body), actions];
        },
      });
    }

    unitData.cloze.forEach((item: ClozeItem, i: number) => {
      steps.push({
        kind: "quiz",
        label: `Completar oración (${i + 1}/${unitData.cloze.length})`,
        render: (onNext, isLast) => {
          const input = h("input", {
            type: "text",
            class: "input",
            placeholder: item.hint ? `Pista: ${item.hint}` : "Escribe la palabra que falta...",
          }) as HTMLInputElement;
          const fb = h("div", { role: "status" });
          const nextBtn = h("button", {
            type: "button",
            class: "btn btn-primary lg",
            style: "display:none",
            onClick: onNext,
          }, isLast ? "Finalizar curso" : "Continuar") as HTMLButtonElement;
          const acc = item.accepted?.length ? item.accepted : [item.blank];
          const check = () => {
            const val = input.value.trim();
            if (!val) return;
            const ok = gradeWrite(val, acc, app.settings.accents !== "strict").verdict !== "bad";
            fb.replaceChildren(
              h("div", { class: `fb ${ok ? "ok" : "bad"}` },
                ok ? "¡Correcto!" : `Respuesta esperada: ${acc.join(" / ")}`)
            );
            nextBtn.style.display = "";
            void addActivity(slug, { tests: 1, correct: ok ? 1 : 0 });
          };
          input.addEventListener("keydown", (e: KeyboardEvent) => {
            if (e.key === "Enter") {
              e.preventDefault();
              check();
            }
          });
          const checkBtn = h("button", { type: "button", class: "btn btn-secondary", onClick: check }, "Comprobar");
          const body = h("div", { class: "stack", style: "gap:var(--sp-2)" },
            h("span", { class: "chip-s acc", style: "align-self:flex-start" }, `Completar oración (${i + 1}/${unitData.cloze.length})`),
            h("div", { class: "muted", style: "font-size:var(--fs-sm)" }, item.translation),
            h("p", { style: "margin:0;font-weight:600;font-size:var(--fs-lg)", lang: tl },
              String(item.sentence ?? "").replace(String(item.blank ?? ""), "_____")),
            input,
            renderInputAccessories(input, item.card ?? ({ tgt: acc } as unknown as Card), tl),
            fb);
          const actions = h("div", { class: "s-actions" }, h("span", { class: "grow" }), checkBtn, nextBtn);
          return [h("div", { class: "card stack session-step-card" }, body), actions];
        },
      });
    });

    steps.splice(0, steps.length, ...steps.filter((x) => (x.kind === "quiz") === (part === "ex")));
    const resumeKey = `basenda:lesson:${getSignedInProfile()?.id}:${slug}:${lessonNum}`;
    let stepIdx = Number(localStorage.getItem(resumeKey)) || 0;
    if (stepIdx >= steps.length) stepIdx = 0;

    const paintStep = () => {
      closePopover();
      localStorage.setItem(resumeKey, String(stepIdx));
      const pct = Math.min(100, Math.round((stepIdx / Math.max(1, steps.length)) * 100));
      const topBar = h("div", { class: "s-top" },
        iconBtn("x", "Salir del curso", () => go(lessonsListPath)),
        h("div", {
          class: "progress",
          role: "progressbar",
          "aria-valuemin": 0,
          "aria-valuemax": 100,
          "aria-valuenow": pct,
          "aria-label": "Avance del curso",
        }, h("i", { style: `width:${pct}%` })),
        iconBtn("keyboard", "Atajos de teclado (?)", () => window.dispatchEvent(new CustomEvent("basenda:shortcuts"))));

      if (stepIdx >= steps.length) {
        localStorage.setItem(`basenda:lesson-done:${getSignedInProfile()?.id}:${slug}:${lessonNum}`, "1");
        /* Tras la explicación vienen las tarjetas; los ejercicios de la lectura llegan al final de estas. */
        if (part !== "ex") { go(`/c/${slug}/d/${unitData.deck}/study?leido=1`); return; }
        const doneBar = h("div", { class: "s-top" },
          iconBtn("x", "Salir del curso", () => go(lessonsListPath)),
          h("div", { class: "progress", role: "progressbar", "aria-valuemin": 0, "aria-valuemax": 100, "aria-valuenow": 100 }, h("i", { style: "width:100%" })),
          iconBtn("keyboard", "Atajos de teclado (?)", () => window.dispatchEvent(new CustomEvent("basenda:shortcuts"))));

        root.replaceChildren(
          doneBar,
          h("div", { class: "card stack", style: "gap:var(--sp-4);text-align:center;padding:var(--sp-6)" },
            h("h3", { class: "h2", style: "margin:0" }, `¡Curso ${unitData.deck} completado!`),
            h("p", { class: "muted", style: "margin:0" }, "Has completado los textos, explicaciones y ejercicios de este curso.")),
          h("div", { class: "s-actions" },
            h("span", { class: "grow" }),
            h("button", {
              type: "button",
              class: "btn btn-secondary lg",
              onClick: () => {
                stepIdx = 0;
                paintStep();
              },
            }, "Repetir curso"),
            h("a", { class: "btn btn-primary lg", href: `#${lessonsListPath}` }, "Volver al curso"))
        );
        return;
      }

      const cur = steps[stepIdx];
      const onNext = () => {
        stepIdx++;
        paintStep();
      };

      root.replaceChildren(
        topBar,
        ...cur.render(onNext, part === "ex" && stepIdx === steps.length - 1)
      );
    };

    paintStep();
  };

  await renderLessonBody();

  return {
    title: `Curso ${activeLesson} · ${courseName(meta)}`,
    el: root,
    back: lessonsListPath,
    focus: true,
    cleanup: () => {
      closePopover();
      document.removeEventListener("keydown", onDocKey);
    },
  };
}
