import { buildSidebarDictionaryWidget } from "./dictionary";
import { app, go, langName, type View } from "./app";
import { courseName, getCourseFlag } from "./courses";
import { langFlag } from "./flags";
import { decksOf, deckStatus, dismissPlacementPrompt, getUnifiedCards, getCourse, getCourseExamCooldownRemaining, getDecks, getLevelExams, getPlacementExam, getSrs, isPlacementPromptDismissed, loadSession, removeCourse, resetCourse } from "./store";
import { isFullCourseCertUnlocked, isLevelCertUnlocked } from "./certificate";
import { completion, forecast } from "./stats";
import { empty, h, icon, plural, toast } from "./ui";
import { isDue, stageOf } from "./srs";
import { hasVoice, speak, stopSpeaking } from "./tts";
import { getLevelForDeck, loadAllManualLessonsForLevel } from "./lessons";
import { inTopic, TOPICS } from "./topics";
import { CEFR_LEVELS, type Card, type CefrLevel } from "./types";
import { confirmDialog } from "./dialogs";

export function courseTabs(slug: string, active: "path" | "stats"): HTMLElement {
  const items: [string, "path" | "stats", string, string][] = [
    [`#/c/${slug}`, "path", "route", "Cursos"],
    [`#/c/${slug}/stats`, "stats", "chart", "Estadísticas"],
  ];
  return h("nav", { class: "course-tabs seg", role: "tablist", "aria-label": "Secciones del curso" },
    ...items.map(([href, key, ic, label]) =>
      h("a", {
        href,
        role: "tab",
        class: "course-tab",
        "aria-selected": String(active === key),
        "aria-current": active === key ? "page" : null,
      }, icon(ic as "book", 16), label)
    )
  );
}

export async function missingView(): Promise<View> {
  return { title: "Curso no disponible", el: empty("No encontramos este curso", "Puede que no esté descargado en este dispositivo.", h("a", { class: "btn btn-primary", href: "#/" }, "Volver al inicio")) };
}

const STATUS = { completed: ["ok", "Completado"], available: ["acc", "Siguiente"], locked: ["", "Bloqueado"] } as const;

export async function courseView(slug: string): Promise<View> {
  const meta = await getCourse(slug);
  if (!meta) return missingView();
  const name = courseName(meta);

  if (meta.under_construction) {
    const el = h("div", { class: "stack" },
      h("div", { class: "card course-hero" },
        h("h2", { class: "lang-title" }, name),
        h("span", { class: "chip-s acc", style: "margin-top:var(--sp-2)" }, "Curso en construcción")),
      h("div", { class: "card", style: "padding:var(--sp-6);text-align:center" },
        icon("book", 40),
        h("h3", { class: "h2", style: "margin:var(--sp-3) 0 var(--sp-1)" }, "Curso en fase de validación lingüística"),
        h("p", { class: "muted", style: "max-width:520px;margin:0 auto var(--sp-4);line-height:1.6" },
          "Este idioma contiene celdas con el signo «!» pendientes de revisión en la fuente oficial. Siguiendo las directrices del proyecto, las palabras no se muestran como tarjetas interactivas hasta que se complete su validación."),
        h("a", { class: "btn btn-primary", href: "#/" }, "Volver a Cursos")));
    return { title: `${name} (En construcción)`, el, back: "/" };
  }

  const [cards, decks, srs, exams, placementRes, dismissed] = await Promise.all([
    getUnifiedCards(slug),
    getDecks(slug),
    getSrs(slug),
    getLevelExams(slug),
    getPlacementExam(slug),
    isPlacementPromptDismissed(slug),
  ]);
  const byDeck = decksOf(cards), order = [...byDeck.keys()];
  const nowSum = Date.now();
  let dueSum = 0;
  srs.forEach((s) => { if (isDue(s, nowSum)) dueSum++; });
  let decksDone = 0;
  decks.forEach((d) => { if (d.completed) decksDone++; });
  const sum = { learned: srs.size, total: meta.card_count, due: dueSum, decksDone, decks: meta.deck_count };
  const next = order.find((d) => {
    const st = deckStatus(order, decks, d);
    return app.settings.strictSequence === false ? !decks.get(d)?.completed : st === "available";
  });
  const fullCertUnlocked = isFullCourseCertUnlocked(exams, placementRes);

  const placementCard = !dismissed || placementRes
    ? h("div", { class: "card stack placement-card" },
        h("div", { class: "row between", style: "gap:var(--sp-2);flex-wrap:wrap" },
          h("div", { class: "row", style: "gap:var(--sp-2);align-items:center" },
            icon("award", 18),
            h("strong", null, "Examen de nivelación (100 preguntas)")
          ),
          placementRes ? h("span", { class: "chip-s ok" }, `Nivel sugerido: ${placementRes.recommendedLevel}`) : h("span", { class: "chip-s" }, "A1 – B2")
        ),
        h("p", { class: "muted", style: "margin:0;line-height:1.55" },
          placementRes
            ? `Último resultado: ${placementRes.score}/${placementRes.total} · Nivel recomendado ${placementRes.recommendedLevel}.`
            : "Evalúa tu conocimiento de A1 a B2 en 100 preguntas y desbloquea niveles o certificados."
        ),
        h("div", { class: "row", style: "gap:var(--sp-2);flex-wrap:wrap" },
          h("a", { class: "btn btn-secondary sm", href: `#/c/${slug}/placement` }, placementRes ? "Repetir nivelación" : "Hacer nivelación"),
          !dismissed && !placementRes
            ? h("button", {
                class: "btn btn-ghost sm",
                type: "button",
                onClick: async () => {
                  await dismissPlacementPrompt(slug);
                  app.rerender();
                }
              }, "Ocultar")
            : null
        )
      )
    : null;

  const LEVEL_NAMES: Record<CefrLevel, string> = {
    A1: "Nivel A1 · Acceso Inicial",
    A2: "Nivel A2 · Plataforma Básica",
    B1: "Nivel B1 · Umbral Intermedio",
    B2: "Nivel B2 · Dominio Avanzado",
  };

  const levelGroups = new Map<CefrLevel, number[]>();
  for (const lvl of CEFR_LEVELS) levelGroups.set(lvl, []);
  for (const n of order) {
    const lvl = getLevelForDeck(n, order.length, byDeck.get(n));
    levelGroups.get(lvl)!.push(n);
  }

  const activeLevels = [...levelGroups.entries()].filter(([, deckNumbers]) => deckNumbers.length > 0);
  const lessonsByLevel = await Promise.all(
    activeLevels.map(([lvl]) => loadAllManualLessonsForLevel(slug, lvl, order.length))
  );
  const pathSections: HTMLElement[] = [];
  for (let li = 0; li < activeLevels.length; li++) {
    const [lvl, deckNumbers] = activeLevels[li];
    const levelLessonsList = lessonsByLevel[li];
    const titles = new Map(levelLessonsList.map((u) => [u.deck, u.title]));
    const lessonDecks = new Set(levelLessonsList.map((u) => u.deck));
    const nodes = await Promise.all(deckNumbers.map(async (n) => {
      const rawSt = deckStatus(order, decks, n), list = byDeck.get(n)!;
      const st = app.settings.strictSequence === false && rawSt === "locked" ? "available" : rawSt;
      const resumed = st === "available" && !!(await loadSession(slug, "study", n));
      const [cls, label] = STATUS[st];
      const lessonTitle = titles.get(n);
      const hasLesson = lessonDecks.has(n);
      const headingText = lessonTitle && lessonTitle !== `Mazo ${n}` && lessonTitle !== `Curso ${n}`
        ? `Mazo ${n} · ${lessonTitle}`
        : `Mazo ${n}`;
      const sampleWords = list.slice(0, 3).map((c) => c.tgt[0]).join(", ");
      const body = h("div", { class: "meta" },
        h("div", { class: "node-card-top" },
          h("b", null, headingText),
          hasLesson ? h("span", { class: "chip-s" }, icon("book", 12), "Lección") : null
        ),
        h("span", null, `${plural(list.length, "tarjeta", "tarjetas")}${sampleWords ? ` · ${sampleWords}…` : ""}`)
      );
      const chip = h("span", { class: "chip-s " + cls }, st === "locked" ? icon("lock", 12) : st === "completed" ? icon("check", 12) : null, resumed ? "En curso" : label);
      const footerActions = st === "locked"
        ? h("span", { class: "muted", style: "font-size:var(--fs-xs)" }, "Completa el mazo anterior para desbloquear")
        : h("div", { class: "node-card-foot" },
            h("span", { class: "node-card-cta" }, "Abrir mazo"),
            hasLesson
              ? h("a", {
                  class: "btn btn-ghost sm",
                  href: `#/c/${slug}/d/${n}/unit`,
                  onClick: (ev: Event) => ev.stopPropagation(),
                }, icon("book", 14), "Ver lección")
              : null
          );
      const inner = [
        h("div", { class: "node-card-main" }, body, chip),
        h("div", { class: "node-card-bottom" }, footerActions),
      ];
      const dot = h("span", { class: "dot" }, st === "completed" ? icon("check", 22) : st === "locked" ? icon("lock", 18) : String(n));
      const card = st === "locked"
        ? h("div", { class: "card-n is-structured", "aria-disabled": "true", title: "Completa el mazo anterior para desbloquearlo" }, ...inner)
        : h("a", { class: "card-n is-structured", href: `#/c/${slug}/d/${n}`, "aria-label": `Mazo ${n}: ${label}` }, ...inner);
      const isCurrent = n === next;
      return h("li", { class: "node " + st + (isCurrent ? " is-current" : ""), id: `deck-node-${n}` }, dot, card);
    }));

    const levelDecksDone = deckNumbers.every((dNum) => Boolean(decks.get(dNum)?.completed));
    const levelLessonsDone = levelLessonsList.every((u) => Boolean(decks.get(u.deck)?.completed));
    const levelCourseReady = levelDecksDone && levelLessonsDone;

    const ex = exams.get(lvl);
    const cdRem = getCourseExamCooldownRemaining(ex);
    const cdDays = Math.ceil(cdRem / (24 * 60 * 60 * 1000));
    const canTakeCourseExam = levelCourseReady && cdRem <= 0;

    const statusLine = !levelCourseReady
      ? `Completa todas las tarjetas y cursos de ${lvl} para activar este examen (40 preguntas · 2 horas reloj · Mínimo 80 %).`
      : cdRem > 0
        ? `Disponible nuevamente en ${cdDays} día(s) (reactivación semanal). Calificación: ${ex?.score ?? 0}%.`
        : ex
          ? `Mejor calificación: ${ex.score}% · ${ex.passed ? "Aprobado" : "Requiere 80 %"} · 40 preguntas · 2 horas reloj.`
          : "40 preguntas aleatorias de los mazos del nivel · 2 horas reloj · Mínimo 80 % para aprobar.";

    const examBtn = canTakeCourseExam
      ? h("a", {
          class: "btn sm " + (ex?.passed ? "btn-secondary" : "btn-primary"),
          href: `#/c/${slug}/exam/${lvl}`,
        }, ex?.passed ? "Repetir examen" : `Examen ${lvl}`)
      : h("button", {
          class: "btn sm btn-secondary",
          type: "button",
          disabled: true,
        }, cdRem > 0 ? `En ${cdDays}d` : icon("lock", 14), `Examen ${lvl}`);

    const examBox = h("div", {
      class: "row between exam-box",
    },
      h("div", { class: "stack grow", style: "gap:2px" },
        h("strong", null, `Examen final del nivel · ${LEVEL_NAMES[lvl]}`),
        h("span", { class: "muted", style: "font-size:var(--fs-xs)" }, statusLine)),
      examBtn);

    const certUnlocked = isLevelCertUnlocked(lvl, exams, placementRes);
    const certBtn = certUnlocked
      ? h("a", { class: "btn sm btn-secondary", href: `#/c/${slug}/cert/${lvl}` }, `Certificado ${lvl}`)
      : h("span", { class: "chip-s", title: "Bloqueado hasta aprobar examen o nivelación" }, icon("lock", 12), `Certificado ${lvl}`);

    const doneInLevel = deckNumbers.filter((dNum) => Boolean(decks.get(dNum)?.completed)).length;
    const containsNext = next !== undefined && deckNumbers.includes(next);
    const isLevelOpen = containsNext || (!levelDecksDone && li === 0);
    pathSections.push(
      h("details", { class: "card level-card level-details", "aria-label": LEVEL_NAMES[lvl], open: isLevelOpen ? true : null },
        h("summary", { class: "level-card-head row between", style: "gap:var(--sp-2);flex-wrap:wrap" },
          h("div", { class: "stack", style: "gap:2px" },
            h("h4", { class: "level-title", style: "font-size:var(--fs-md);color:var(--c-accent);margin:0;display:flex;align-items:center;gap:var(--sp-2);flex-wrap:wrap" },
              h("span", { class: "chip-s acc" }, lvl),
              h("span", null, LEVEL_NAMES[lvl])
            ),
            h("span", { class: "muted", style: "font-size:var(--fs-xs)" }, `${doneInLevel} de ${deckNumbers.length} mazos completados en este nivel · ${isLevelOpen ? "Ocultar" : "Mostrar"}`)
          ),
          certBtn
        ),
        h("div", { class: "level-details-body" },
          examBox,
          h("ol", { class: "path", "aria-label": `Mazos nivel ${lvl}` }, ...nodes)
        )
      )
    );
  }



  const jumpToCurrentDeck = () => {
    if (next === undefined) return;
    const target = document.getElementById(`deck-node-${next}`);
    if (!target) return;
    const parentDetails = target.closest("details") as HTMLDetailsElement | null;
    if (parentDetails && !parentDetails.open) parentDetails.open = true;
    target.scrollIntoView({ behavior: "smooth", block: "center" });
    target.classList.remove("is-jumping");
    void (target as HTMLElement).offsetWidth;
    target.classList.add("is-jumping");
    window.setTimeout(() => target.classList.remove("is-jumping"), 650);
  };
  const coursePct = sum.total ? Math.round((sum.learned / sum.total) * 100) : 0;
  const flagBadge = getCourseFlag(slug, meta.target_lang) || langFlag(slug, meta.target_lang);
  const el = h("div", { class: "stack" },
    h("div", { class: "card course-hero", style: "position:relative" },
      h("div", {
        class: "row",
        style: "position:absolute;top:var(--sp-3);right:var(--sp-3);gap:var(--sp-1)",
      },
        h("a", {
          href: `#/c/${slug}/stats`,
          class: "iconbtn",
          title: "Estadísticas",
          "aria-label": "Estadísticas",
        }, icon("chart", 18), h("span", { class: "sr-only" }, "Estadísticas")),
        h("button", {
          type: "button",
          class: "iconbtn",
          title: "Ajustes del curso",
          "aria-label": "Ajustes del curso",
          onClick: () => {
            const existing = document.getElementById("course-data-dialog");
            if (existing) { existing.remove(); return; }
            const dlg = h("div", {
              id: "course-data-dialog",
              class: "card stack course-data-card",
              role: "dialog",
              "aria-label": "Ajustes del curso",
              style: "position:fixed;top:calc(var(--header-h) + var(--sp-3));right:var(--sp-4);z-index:80;width:min(92vw,360px);box-shadow:var(--shadow-md)",
            },
              h("div", { class: "row between", style: "align-items:center" },
                h("strong", null, "Datos de este curso"),
                h("button", {
                  type: "button",
                  class: "iconbtn",
                  "aria-label": "Cerrar ajustes",
                  onClick: () => dlg.remove(),
                }, icon("x", 16))
              ),
              h("span", { class: "muted", style: "font-size:var(--fs-xs)" }, "Administra el progreso local o libera espacio eliminando los archivos descargados en este dispositivo."),
              h("div", { class: "row", style: "gap:var(--sp-2);flex-wrap:wrap" },
                h("button", {
                  class: "btn btn-secondary sm",
                  type: "button",
                  onClick: async () => {
                    if (await confirmDialog("¿Reiniciar el progreso de este curso? Se borran mazos completados, repasos, exámenes y notas.", { danger: true, ok: "Reiniciar" })) {
                      dlg.remove();
                      await resetCourse(slug);
                      toast("Progreso reiniciado");
                      app.refreshList();
                      app.rerender();
                    }
                  }
                }, "Reiniciar progreso"),
                h("button", {
                  class: "btn btn-danger sm",
                  type: "button",
                  onClick: async () => {
                    if (await confirmDialog("¿Quitar las tarjetas de este dispositivo? Tu progreso y tus notas se conservan.", { ok: "Quitar" })) {
                      dlg.remove();
                      await removeCourse(slug);
                      app.refreshList();
                      go("/");
                    }
                  }
                }, "Quitar descarga")
              )
            );
            document.body.append(dlg);
          }
        }, icon("settings", 18), h("span", { class: "sr-only" }, "Ajustes del curso"))
      ),
      h("div", { class: "course-hero-top", style: "padding-right:2.5rem" },
        h("span", { class: "course-hero-flag", "aria-hidden": "true" }, flagBadge),
        h("div", { class: "stack", style: "gap:4px;min-width:0" },
          h("div", { class: "row", style: "gap:var(--sp-2);align-items:center;flex-wrap:wrap" },
            h("h2", { class: "lang-title", style: "margin:0" }, name),
            h("span", { class: "chip-s" }, "Para hispanohablantes"),
            h("span", { class: "chip-s acc" }, "A1 – B2")
          ),
          h("p", { class: "kicker", style: "margin:0" }, `${sum.decksDone} de ${sum.decks} mazos completados · ${sum.learned} de ${sum.total} tarjetas aprendidas (${coursePct} %)`)
        )
      ),
      h("div", { class: "course-stats-strip" },
        h("div", { class: "course-stat-pill" },
          h("strong", null, `${sum.decksDone}/${sum.decks}`),
          h("span", null, "Mazos")
        ),
        h("div", { class: "course-stat-pill" },
          h("strong", null, `${sum.learned}/${sum.total}`),
          h("span", null, "Tarjetas")
        ),
        h("div", { class: "course-stat-pill" },
          h("strong", null, String(sum.due)),
          h("span", null, "Por repasar")
        ),
        h("div", { class: "course-stat-pill" },
          h("strong", null, `${coursePct}%`),
          h("span", null, "Avance")
        )
      ),
      h("div", { class: "progress big-progress", role: "progressbar", "aria-valuemin": 0, "aria-valuemax": 100, "aria-valuenow": coursePct, "aria-label": "Progreso del curso" },
        h("i", { style: `width:${coursePct}%` })),
      h("div", { class: "hero-cta" },
        next !== undefined
          ? h("a", { class: "btn btn-primary lg", href: `#/c/${slug}/d/${next}/study` }, icon("route", 18), `Estudiar con repaso · Mazo ${next}`)
          : null,
        next !== undefined
          ? h("a", { class: "btn btn-secondary lg", href: `#/c/${slug}/d/${next}/study?deckOnly=1&noReview=1` }, icon("book", 16), `Solo mazo ${next}`)
          : null,
        sum.learned > 0
          ? h("a", { class: "btn btn-secondary lg", href: `#/c/${slug}/review?noNew=1` }, icon("repeat", 16), sum.due ? `Solo repaso (${sum.due})` : "Solo repaso")
          : null,
        next === undefined
          ? h("span", { class: "chip-s ok" }, icon("check", 12), "Curso completado")
          : null,
        fullCertUnlocked ? h("a", { class: "btn btn-primary btn-cert lg", href: `#/c/${slug}/cert` }, icon("check", 18), "🎓 Certificado LinkedIn") : null)),
    placementCard,
    h("div", { class: "card stack" },
      h("div", { class: "row between", style: "gap:var(--sp-2);flex-wrap:wrap" },
        h("h3", { class: "h2", style: "margin:0" }, "Ruta Curricular (A1 a B2)"),
        h("div", { class: "row", style: "gap:var(--sp-2);align-items:center" },
          next !== undefined
            ? h("button", { class: "btn btn-secondary sm", type: "button", onClick: jumpToCurrentDeck }, icon("route", 14), `Ir al mazo ${next}`)
            : null,
          h("span", { class: "chip-s" }, app.settings.strictSequence === false ? "Modo libre activo" : "Secuencia estricta"))),
      h("p", { class: "muted", style: "margin:0;line-height:1.55" }, "Cada mazo incluye presentación, quiz, audición, unir parejas y escritura dentro de los ejercicios generales."),
      ...pathSections)
  );
  return { title: name, el, info: await infoPane(slug, { meta, cards, decks, srs }), back: "/" };
}

export async function infoPane(
  slug: string,
  preloaded?: { meta: NonNullable<Awaited<ReturnType<typeof getCourse>>>; cards: Card[]; decks: Awaited<ReturnType<typeof getDecks>>; srs: Awaited<ReturnType<typeof getSrs>> }
): Promise<HTMLElement | null> {
  const meta = preloaded?.meta ?? (await getCourse(slug));
  if (!meta?.downloaded) return null;
  const [cards, decks, srs] = preloaded
    ? [preloaded.cards, preloaded.decks, preloaded.srs]
    : await Promise.all([getUnifiedCards(slug), getDecks(slug), getSrs(slug)]);
  const per: Record<number, number> = {}; cards.forEach((c) => { per[c.deck] = (per[c.deck] ?? 0) + 1; });
  const c = completion(per, [...decks.values()], [...srs.values()]);
  const f = forecast([...srs.values()], Date.now(), 7);
  const stat = (v: string | number, l: string) => h("div", { class: "stat" }, h("b", null, String(v)), h("span", null, l));
  const voice = h("p", { class: "muted", style: "font-size:var(--fs-xs)" }, "Comprobando voz…");
  void hasVoice(meta.target_lang).then((ok) => { voice.textContent = ok ? `Audición disponible en ${langName(meta.target_lang)}.` : `Tu dispositivo no tiene voz para ${langName(meta.target_lang)}: las pruebas de audición se omiten.`; });
  const showSidebarDict = app.settings.sidebarDictionary !== false;
  return h("div", { class: "stack" },
    ...(showSidebarDict ? [buildSidebarDictionaryWidget(slug)] : []),
    h("h2", { class: "h2" }, "Resumen"),
    h("div", { class: "stats", style: "grid-template-columns:1fr 1fr" }, stat(c.cardsLearned, "Aprendidas"), stat(c.stages.mature, "Dominadas")),
    h("div", { class: "stat" }, h("b", null, String(f[0])), h("span", null, "Para repasar hoy"), h("span", null, `Próximos 7 días: ${f.slice(1).reduce((a, b) => a + b, 0)}`)),
    voice,
    meta.attribution ? h("p", { class: "muted", style: "font-size:var(--fs-xs)" }, meta.attribution) : null,
    h("p", { class: "muted", style: "font-size:var(--fs-xs)" }, h("button", { type: "button", class: "linkbtn", style: "background:none;border:0;padding:0;color:inherit;text-decoration:underline;cursor:pointer;font:inherit", onClick: () => window.dispatchEvent(new CustomEvent("frasario:open-help")) }, "Ayuda"), " · ", h("a", { href: "acerca/" }, "Acerca de")));
}

export async function deckView(slug: string, n: number): Promise<View> {
  const meta = await getCourse(slug);
  if (!meta?.downloaded) return missingView();
  const [cards, decks, srs, voice] = await Promise.all([
    getUnifiedCards(slug),
    getDecks(slug),
    getSrs(slug),
    hasVoice(meta.target_lang),
  ]);
  const byDeck = decksOf(cards), order = [...byDeck.keys()], list = byDeck.get(n);
  if (!list) return missingView();
  const st = deckStatus(order, decks, n);
  const [resume, levelLessons] = await Promise.all([
    st === "available" ? loadSession(slug, "study", n).then(Boolean) : Promise.resolve(false),
    loadAllManualLessonsForLevel(slug, getLevelForDeck(n, order.length, list), order.length),
  ]);
  const name = courseName(meta);

  const cardRows: HTMLElement[] = [];
  const row = (c: Card, i: number) => {
    const stage = stageOf(srs.get(c.id));
    const hasMeta = Boolean(c.cat) || (st !== "locked" && stage !== "new") || (st !== "locked" && voice);
    const el = h("div", { class: "crow", "data-pos": c.pos },
      h("div", { class: "grow" }, h("div", { class: "t", lang: meta.target_lang }, c.tgt[0], meta.has_ipa && c.ipa ? h("span", { class: "q-ipa" }, `  /${c.ipa}/`) : null), h("div", { class: "muted" }, c.src.join(", "))),
      hasMeta ? h("div", { class: "crow-meta" },
        c.cat ? h("span", { class: "chip-s" }, c.cat) : null,
        st !== "locked" && stage !== "new" ? h("span", { class: "chip-s " + (stage === "mature" ? "ok" : "acc") }, { learning: "Aprendiendo", young: "Recientes", mature: "Dominada", suspended: "Suspendida", new: "" }[stage]) : null,
        st !== "locked" && voice ? h("button", { class: "iconbtn", type: "button", "aria-label": `Escuchar ${c.tgt[0]}`, onClick: () => void speak(c.tgt[0], meta.target_lang, app.settings.ttsRate) }, icon("volume")) : null) : null);
    cardRows[i] = el;
    return el;
  };

  let playingIndex = -1;
  let isPlaying = false;
  let playTimer: number | null = null;
  let playRate = app.settings.ttsRate;

  const playerStatus = h("span", { class: "muted", style: "font-size:var(--fs-xs)" }, `Escuchar vocabulario (${list.length})`);
  const hasReading = levelLessons.some((u) => u.deck === n);
  const playBtn = h("button", { class: "btn btn-secondary sm", type: "button", "aria-label": "Escuchar todo el mazo" }, icon("play", 16), "Escuchar mazo");
  const stopBtn = h("button", { class: "btn btn-ghost sm", type: "button", style: "display:none", "aria-label": "Detener reproducción" }, icon("stop", 16), "Detener");
  const speedBtn = h("button", { class: "btn btn-ghost sm", type: "button", "aria-label": "Cambiar velocidad" }, `${playRate}x`);

  const stopPlayer = () => {
    isPlaying = false;
    if (playTimer) { clearTimeout(playTimer); playTimer = null; }
    stopSpeaking();
    if (playingIndex >= 0 && cardRows[playingIndex]) {
      cardRows[playingIndex].classList.remove("is-playing");
    }
    playingIndex = -1;
    playBtn.replaceChildren(icon("play", 16), "Escuchar mazo");
    stopBtn.style.display = "none";
    playerStatus.textContent = `Escuchar vocabulario (${list.length})`;
  };

  const playNext = async () => {
    if (!isPlaying) return;
    if (playingIndex >= 0 && cardRows[playingIndex]) {
      cardRows[playingIndex].classList.remove("is-playing");
    }
    playingIndex++;
    if (playingIndex >= list.length) {
      stopPlayer();
      toast("Fin del vocabulario del mazo");
      return;
    }
    const cur = list[playingIndex];
    if (cardRows[playingIndex]) {
      cardRows[playingIndex].classList.add("is-playing");
      cardRows[playingIndex].scrollIntoView({ block: "nearest", behavior: "smooth" });
    }
    playerStatus.textContent = `${playingIndex + 1}/${list.length}: ${cur.tgt[0]}`;
    await speak(cur.tgt[0], meta.target_lang, playRate);
    if (!isPlaying) return;
    playTimer = window.setTimeout(() => void playNext(), 1200);
  };

  playBtn.addEventListener("click", () => {
    if (isPlaying) {
      isPlaying = false;
      if (playTimer) { clearTimeout(playTimer); playTimer = null; }
      stopSpeaking();
      playBtn.replaceChildren(icon("play", 16), "Reanudar");
    } else {
      isPlaying = true;
      playBtn.replaceChildren(icon("pause", 16), "Pausar");
      stopBtn.style.display = "inline-flex";
      void playNext();
    }
  });
  stopBtn.addEventListener("click", stopPlayer);
  speedBtn.addEventListener("click", () => {
    playRate = playRate === 1 ? 0.7 : playRate === 0.7 ? 1.25 : 1;
    speedBtn.textContent = `${playRate}x`;
  });

  const playerBar = (st !== "locked" && voice && list.length > 0)
    ? h("div", { class: "row between player-bar" },
        h("div", { class: "row", style: "gap:var(--sp-2);align-items:center" }, playBtn, stopBtn, speedBtn),
        playerStatus)
    : null;

  const cta = st === "locked" && app.settings.strictSequence !== false
    ? h("div", { class: "banner" }, icon("lock", 16), " Completa el curso anterior para desbloquear este.", " ", h("a", { href: `#/c/${slug}/d/${order[order.indexOf(n) - 1]}` }, `Ir al mazo ${order[order.indexOf(n) - 1]}`))
    : h("div", { class: "hero-cta" },
        st !== "completed"
          ? h("a", { class: "btn btn-primary lg", href: `#/c/${slug}/d/${n}/study` }, icon("route", 18), resume ? "Continuar mazo" : "Curso")
          : null,
        h("a", { class: st === "completed" ? "btn btn-primary lg" : "btn btn-secondary lg", href: `#/c/${slug}/d/${n}/study?deckOnly=1&noReview=1` }, icon("book", 16), "Solo mazo"),
        h("a", { class: "btn btn-secondary lg", href: `#/c/${slug}/review?noNew=1` }, icon("repeat", 16), "Solo repaso"));

  const el = h("div", { class: "stack" },
    h("div", { class: "card course-hero" },
      h("p", { class: "kicker" }, `${name} · mazo ${n} de ${order.length}`),
      hasReading ? h("p", { class: "muted" }, "Explicación → tarjetas y sus ejercicios → ejercicios de la lección → repaso.") : null,
      h("h2", { class: "lang-title" }, `Mazo ${n}`),
      h("p", { class: "kicker" }, `${plural(list.length, "tarjeta", "tarjetas")} (máximo 20 por mazo)`),
      cta,
      playerBar),
    h("div", { class: "card" }, ...list.map((c, i) => row(c, i))));

  return { title: `${name} · mazo ${n}`, el, back: `/c/${slug}`, info: await infoPane(slug, { meta, cards, decks, srs }), cleanup: stopPlayer };
}
