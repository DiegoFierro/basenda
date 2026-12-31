import { downloadCourse } from "./store";
import { listCourses } from "./store";
import { updateRow } from "./courses";
import { getSignedInProfile } from "./profiles";
import { levelTabs } from "./levels";
import { confirmWithPassword, coverStyle, deleteCourseForAccount, getFicha, sharePreview } from "./idioma";
import { buildSidebarDictionaryWidget } from "./dictionary";
import { app, go, langName, type View } from "./app";
import { courseName, getCourseFlag } from "./courses";
import { langFlag } from "./flags";
import { decksOf, deckStatus, dismissPlacementPrompt, getUnifiedCards, getCourse, getCourseExamCooldownRemaining, getDecks, getLevelExams, getPlacementExam, getSrs, isPlacementPromptDismissed, loadSession, resetCourse, saveSettings } from "./store";
import { isFullCourseCertUnlocked, isLevelCertUnlocked } from "./certificate";
import { completion, forecast } from "./stats";
import { empty, h, icon, plural, toast } from "./ui";
import { isDue, stageOf } from "./srs";
import { getVoicesForLang, hasVoice, speak, stopSpeaking } from "./tts";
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

export async function courseView(slug: string, profile = false): Promise<View> {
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
  const sum = { learned: srs.size, total: meta.card_count, due: dueSum, decksDone, decks: order.length };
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
  const strict = app.settings.strictSequence !== false;
  const withLesson = new Set(lessonsByLevel.flat().map((u) => u.deck));
  const lessonDone = (n: number) => Boolean(localStorage.getItem(`basenda:lesson-done:${getSignedInProfile()?.id}:${slug}:${n}`));
  // Lección pendiente: mazo aprendido, lección sin hacer y nada completado después.
  const pending = strict ? order.find((n, i) => withLesson.has(n) && decks.get(n)?.completed && !lessonDone(n) && !order.slice(i + 1).some((m) => decks.get(m)?.completed)) : undefined;
  const examRows: HTMLElement[] = [];
  for (let li = 0; li < activeLevels.length; li++) {
    const [lvl, deckNumbers] = activeLevels[li];
    const levelLessonsList = lessonsByLevel[li];
    const titles = new Map(levelLessonsList.map((u) => [u.deck, u.title]));
    const lessonDecks = new Set(levelLessonsList.map((u) => u.deck));
    const nodes = await Promise.all(deckNumbers.map(async (n) => {
      const rawSt = deckStatus(order, decks, n), list = byDeck.get(n)!;
      const st = !strict && rawSt === "locked" ? "available"
        : pending !== undefined && order.indexOf(n) > order.indexOf(pending) ? "locked" : rawSt;
      const resumed = st === "available" && !!(await loadSession(slug, "study", n));
      const [cls, label] = STATUS[st];
      const lessonTitle = titles.get(n);
      const hasLesson = lessonDecks.has(n);
      const headingText = lessonTitle && lessonTitle !== `Mazo ${n}` && lessonTitle !== `Curso ${n}`
        ? `Mazo ${n} · ${lessonTitle}`
        : `Mazo ${n}`;
      const sub = lessonTitle && lessonTitle !== `Mazo ${n}` && lessonTitle !== `Curso ${n}` ? lessonTitle : plural(list.length, "tarjeta", "tarjetas");
      // Cada rectángulo lleva sus propios botones; repasar se activa al completarlo.
      const step = (st: typeof rawSt, href: string, cls: string, face: Node | string, title: string, text: string, learn: string, review: string, done: boolean) =>
        h("div", { class: "step " + cls },
          h(st === "locked" ? "div" : "a", { class: "step-main", href: st === "locked" ? null : href },
            h("span", { class: "tile" }, face),
            h("span", { class: "meta" }, h("b", null, title), h("span", null, text))),
          h("span", { class: "chip-s " + STATUS[st][0] }, resumed ? "En curso" : STATUS[st][1]),
          st === "locked" ? null : h("div", { class: "step-actions" },
            h("a", { class: "btn sm " + (done ? "btn-secondary" : "btn-primary"), href: learn }, "Aprender"),
            done ? h("a", { class: "btn btn-primary sm", href: review }, "Repasar")
              : h("button", { type: "button", class: "btn btn-secondary sm", disabled: true, title: "Se activa al completarlo" }, "Repasar")));
      const deckStep = step(st, `#/c/${slug}/d/${n}`, "step-deck",
        st === "completed" ? icon("check", 26) : st === "locked" ? icon("lock", 20) : String(n),
        `Mazo ${n}`, sub, `#/c/${slug}/d/${n}/study?deckOnly=1&noReview=1`, `#/c/${slug}/practice/d/${n}`, st === "completed");
      const unit = `#/c/${slug}/d/${n}/unit`;
      const lessonSt = lessonDone(n) ? "completed" : st === "completed" || !strict ? "available" : "locked";
      const lessonStep = hasLesson ? step(lessonSt, unit, "step-lesson", icon("book", 20), "Lección", `Mazo ${n}`, unit, unit,
        lessonDone(n)) : null;
      const isCurrent = n === next;
      return h("li", { class: "node " + st + (isCurrent ? " is-current" : ""), id: `deck-node-${n}` }, deckStep, lessonStep);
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
        }, cdRem > 0 ? null : icon("lock", 14), `Examen ${lvl}`);

    const certUnlocked = isLevelCertUnlocked(lvl, exams, placementRes);
    const certBtn = certUnlocked
      ? h("a", { class: "btn sm btn-secondary", href: `#/c/${slug}/cert/${lvl}` }, `Certificado ${lvl}`)
      : h("span", { class: "chip-s", title: "Bloqueado hasta aprobar examen o nivelación" }, icon("lock", 12), `Certificado ${lvl}`);

    examRows.push(h("div", { class: "setrow" },
      h("strong", null, LEVEL_NAMES[lvl]),
      h("span", { class: "muted", style: "font-size:var(--fs-xs)" }, statusLine),
      h("div", { class: "row", style: "gap:var(--sp-2);flex-wrap:wrap" }, examBtn, certBtn)));
    const doneInLevel = deckNumbers.filter((dNum) => Boolean(decks.get(dNum)?.completed)).length;
    const containsNext = next !== undefined && deckNumbers.includes(next);
    const isLevelOpen = containsNext || (!levelDecksDone && li === 0);
    pathSections.push(
      h("section", { class: "level", "data-label": `${lvl} · ${doneInLevel} de ${deckNumbers.length}`, hidden: !isLevelOpen },
        h("ol", { class: "path", "aria-label": `Mazos nivel ${lvl}` }, ...nodes)));
  }

  const coursePct = sum.total ? Math.round((sum.learned / sum.total) * 100) : 0;
  const flagBadge = getCourseFlag(slug, meta.target_lang) || langFlag(slug, meta.target_lang);
  const avatar = () => h("span", { class: "chat-avatar", "aria-hidden": "true" }, flagBadge);
  const link = (href: string, ic: string, label: string) => h("a", { class: "profile-link", href }, icon(ic as "book", 18), label);

  if (profile) {
    const toggle = (label: string, checked: boolean, set: (v: boolean) => void) =>
      h("label", { class: "profile-link" }, h("span", { class: "grow" }, label),
        h("input", { type: "checkbox", checked: checked ? true : null, onChange: async (e: Event) => {
          set((e.target as HTMLInputElement).checked);
          await saveSettings(app.settings);
          app.rerender();
        } }));
    const danger = (label: string, run: () => Promise<void>) =>
      h("button", { type: "button", class: "profile-link is-danger", onClick: () => void run() }, label);
    const ficha = await getFicha(slug);
    const save = async (patch: Partial<typeof app.settings>) => {
      Object.assign(app.settings, patch);
      await saveSettings(app.settings);
      toast("Guardado");
    };
    const field = (label: string, control: HTMLElement) => h("label", { class: "stack profile-field" }, h("span", null, label), control);
    const voices = await getVoicesForLang(meta.target_lang);
    const curVoice = app.settings.voiceByLang?.[meta.target_lang] ?? "";
    const voiceBox = [
      voices.length ? field(`Voz para ${langName(meta.target_lang)}`, h("select", { class: "input", onChange: (e: Event) => void save({ voiceByLang: { ...(app.settings.voiceByLang ?? {}), [meta.target_lang]: (e.target as HTMLSelectElement).value } }) },
        ...[["", "Voz predeterminada del sistema"], ...voices.map((v) => [v.name, `${v.name} (${v.lang})`])].map(([val, label]) => h("option", { value: val, selected: val === curVoice }, label)))) : h("p", { class: "muted" }, "Este dispositivo no tiene voces para este idioma."),
      voices.length ? h("button", { type: "button", class: "profile-link", onClick: () => void speak("Hola", meta.target_lang, app.settings.ttsRate) }, icon("volume", 18), "Probar voz") : null,
      field("Velocidad de la voz, 50 a 200 % (todos los cursos)", h("input", { class: "input", type: "number", min: 50, max: 200, value: Math.round(app.settings.ttsRate * 100),
        onChange: (e: Event) => void save({ ttsRate: Math.min(200, Math.max(50, Number((e.target as HTMLInputElement).value) || 100)) / 100 }) })),
    ];
    const extraExams = h("div", { class: "stack" },
      h("strong", null, "Exámenes individuales (50 preguntas · 2 horas)"),
      h("div", { class: "row", style: "gap:var(--sp-2);flex-wrap:wrap" },
        ...CEFR_LEVELS.map((lvl) => h("a", { class: "btn btn-secondary sm", href: `#/c/${slug}/exam/${lvl}?mode=individual` }, `Examen ${lvl}`))));
    const certName = field("Nombre en certificados", h("input", { class: "input", type: "text", value: app.settings.studentName ?? "", placeholder: "Tu nombre completo",
      onChange: (e: Event) => void save({ studentName: (e.target as HTMLInputElement).value }) }));
    const box = (title: string, ...kids: (HTMLElement | null)[]) => h("section", { class: "card profile-box" }, h("h3", null, title), ...kids);
    const el = h("div", { class: "stack" },
      h("div", { class: "cover", style: coverStyle(slug, ficha) }),
      h("div", { class: "profile-head has-cover" }, avatar(), h("h2", { class: "lang-title" }, name),
        h("button", { type: "button", class: "btn btn-secondary sm", onClick: () => sharePreview(slug, name, ficha) }, "Compartir")),
      box("Descripción", h("p", null, ficha?.dato ?? "Estamos preparando la ficha de este idioma."),
        ficha?.familia ? h("p", { class: "muted" }, `Familia: ${ficha.familia}. Escritura: ${ficha.escritura}.`) : null,
        ficha?.lat !== undefined ? h("a", { class: "profile-link", target: "_blank", rel: "noopener", href: `https://www.openstreetmap.org/?mlat=${ficha.lat}&mlon=${ficha.lon}#map=4/${ficha.lat}/${ficha.lon}` }, `📍 ${ficha.lugar}`) : null,
        null),
      box("Estadísticas",
        h("p", null, `${sum.decksDone} de ${sum.decks} mazos · ${sum.learned} de ${sum.total} tarjetas (${coursePct} %) · ${sum.due} por repasar`),
        link(`#/c/${slug}/stats`, "chart", "Ver estadísticas completas"),
        link(`#/c/${slug}/cards`, "cards", "Ver todas las tarjetas")),
      box("Ajustes",
        toggle("Activar voz (todos los cursos)", app.settings.tts, (v) => { app.settings.tts = v; }),
        toggle("Secuencia estricta (todos los cursos)", app.settings.strictSequence !== false, (v) => { app.settings.strictSequence = v; })),
      box("Voz y audición", ...voiceBox),
      box("Exámenes y certificados", placementCard, ...examRows, extraExams, certName,
        fullCertUnlocked ? link(`#/c/${slug}/cert`, "award", "Certificado del curso") : null),
      box("Datos del curso",
        h("button", { type: "button", class: "profile-link", onClick: async () => {
          toast("Descargando el contenido…");
          try {
            await downloadCourse(slug, () => {});
            toast("Contenido actualizado; tu progreso se conserva");
            app.refreshList(); app.rerender();
          } catch (e) { toast(`No se pudo actualizar (${(e as Error).message})`); }
        } }, icon("down", 18), "Volver a descargar el contenido"),
        danger("Eliminar datos (reiniciar progreso)", async () => {
          if (!(await confirmWithPassword("Se borrarán mazos completados, repasos, exámenes y notas de este curso.", "Reiniciar"))) return;
          await resetCourse(slug); toast("Progreso reiniciado"); app.refreshList(); app.rerender();
        }),
        danger("Eliminar curso", async () => {
          if (await deleteCourseForAccount(slug)) { app.refreshList(); go("/"); }
        })));
    return { title: "Perfil del curso", el, back: `/c/${slug}` };
  }

  const listed = (await listCourses()).items.find((c) => c.slug === slug);
  const head = h("a", { class: "chat-head", href: `#/c/${slug}/info`, "aria-label": `Perfil del curso ${name}` }, avatar(),
    h("span", { class: "meta" }, h("b", null, name), h("span", null, `${sum.decksDone} de ${sum.decks} mazos completados`)));
  const action = (href: string, cls: string, label: string) => h("a", { class: "btn " + cls, href }, label);
  const el = h("div", { class: "course-chat" },
    listed?.latest !== undefined && listed.latest > listed.version ? updateRow(listed) : null,
    levelTabs(pathSections),
    ...pathSections,
    h("div", { class: "chat-actions" },
      pending !== undefined ? action(`#/c/${slug}/d/${pending}/unit`, "btn-primary lg", "Aprender")
        : next !== undefined ? action(`#/c/${slug}/d/${next}/study`, "btn-primary lg", sum.learned > 0 ? "Aprender con repaso" : "Aprender")
        : action(`#/c/${slug}/review?noNew=1`, "btn-primary lg", "Repasar"),
      fullCertUnlocked ? action(`#/c/${slug}/cert`, "btn-secondary", "Certificado") : null));
  return { title: name, head, el, back: "/" };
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
    h("p", { class: "muted", style: "font-size:var(--fs-xs)" }, h("button", { type: "button", class: "linkbtn", style: "background:none;border:0;padding:0;color:inherit;text-decoration:underline;cursor:pointer;font:inherit", onClick: () => window.dispatchEvent(new CustomEvent("basenda:open-help")) }, "Ayuda"), " · ", h("a", { href: "acerca/" }, "Acerca de")));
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
    const hasMeta = Boolean(c.cat && c.cat !== "!") || (st !== "locked" && (stage === "mature" || stage === "suspended")) || (st !== "locked" && voice);
    const el = h("div", { class: "crow", "data-pos": c.pos },
      h("div", { class: "grow" }, h("div", { class: "t", lang: meta.target_lang }, c.tgt[0], meta.has_ipa && c.ipa ? h("span", { class: "q-ipa" }, `  /${c.ipa}/`) : null), h("div", { class: "muted" }, c.src.join(", "))),
      hasMeta ? h("div", { class: "crow-meta" },
        c.cat && c.cat !== "!" ? h("span", { class: "chip-s" }, c.cat) : null,
        st !== "locked" && (stage === "mature" || stage === "suspended") ? h("span", { class: "chip-s " + (stage === "mature" ? "ok" : "acc") }, { learning: "Aprendiendo", young: "Recientes", mature: "Dominada", suspended: "Suspendida", new: "" }[stage]) : null,
        st !== "locked" && voice ? h("button", { class: "iconbtn", type: "button", "aria-label": `Escuchar ${c.tgt[0]}`, onClick: () => void speak(c.tgt[0], meta.target_lang, app.settings.ttsRate) }, icon("volume")) : null) : null);
    cardRows[i] = el;
    return el;
  };

  let playingIndex = -1;
  let isPlaying = false;
  let playTimer: number | null = null;
  let playRate = app.settings.ttsRate;

  const playerStatus = h("span", { class: "muted", style: "font-size:var(--fs-xs)" }, "");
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
    playerStatus.textContent = "";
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
        h("a", { class: st === "completed" ? "btn btn-secondary lg" : "btn btn-primary lg", href: `#/c/${slug}/d/${n}/study?deckOnly=1&noReview=1` }, icon("book", 16), "Aprender"),
        st === "completed"
          ? h("a", { class: "btn btn-primary lg", href: `#/c/${slug}/practice/d/${n}` }, icon("repeat", 16), "Repasar")
          : h("button", { type: "button", class: "btn btn-secondary lg", disabled: true, title: "Se activa al aprender el mazo" }, icon("repeat", 16), "Repasar"));

  const el = h("div", { class: "stack" },
    h("div", { class: "card course-hero" },
      h("p", { class: "kicker" }, `${plural(list.length, "tarjeta", "tarjetas")} · mazo ${n} de ${order.length}`),
      hasReading ? h("p", { class: "muted" }, "Explicación → tarjetas y sus ejercicios → ejercicios de la lección → repaso.") : null,
      list.some((c) => c.cat === "!") ? h("p", { class: "muted", style: "font-size:var(--fs-xs)" }, "Algunas traducciones son automáticas y pueden tener errores.") : null,
      cta,
      playerBar),
    h("div", { class: "card" }, ...list.map((c, i) => row(c, i))));

  return { title: `${name} · mazo ${n}`, el, back: `/c/${slug}`, info: await infoPane(slug, { meta, cards, decks, srs }), cleanup: stopPlayer };
}
