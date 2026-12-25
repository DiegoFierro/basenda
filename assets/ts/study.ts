import { loadManualLessonFile } from "./lessons";
import { inTopic, TOPICS } from "./topics";
import { interruptPodcastForStudy } from "./podcast";
/* Sesiones: estudio de un curso, repaso por vencimiento y práctica libre. Modo concentración, teclado completo, deshacer. */
import { app, go, langName, type View } from "./app";
import { gradeWrite, hint, options, proximityCheck, seedOf, shuffle, type Verdict } from "./grade";
import { openNote } from "./note";
import { renderInputAccessories } from "./keyboards";
import { advanceMatch, advancePresent, answer, buildReview, buildStudy, current, difficult, isDone, progress, type Item, type Session } from "./session";
import { chooseSkill, isDue, qualityOf } from "./srs";
import { addActivity, applyReview, clearSession, completeDeck, decksOf, deckStatus, getUnifiedCards, getCourse, getDecks, getNotes, getSrs, loadSession, putActivity, putSrs, saveSession, startDeck } from "./store";
import { dayKey, forecast, formatDuration } from "./stats";
import { hasVoice, speak, speakSlow, stopSpeaking } from "./tts";
import { empty, h, icon, iconBtn, plural, toast } from "./ui";
import { courseName } from "./courses";
import { loadCognateContext, renderCognateSupport } from "./cognate-ui";
import { missingView } from "./course";
import type { Activity, Card, Skill, Srs } from "./types";
import { db } from "./db";
import { haptic } from "./telegram";

export type Kind =
  | { mode: "study"; deck: number; deckOnly?: boolean; includeReview?: boolean }
  | { mode: "review"; noNew?: boolean }
  | { mode: "practice"; deck?: number; difficult?: boolean; matchOnly?: boolean; topic?: string };
const SKILL_LABEL: Record<Skill, string> = { quiz: "Quiz", listen: "Audición", match: "Unir parejas", write: "Escritura" };

export async function sessionView(slug: string, kind: Kind): Promise<View> {
  interruptPodcastForStudy();
  const meta = await getCourse(slug);
  if (!meta?.downloaded) return missingView();
  const [cards, decks, notesArr, srs, cog, spec, voice] = await Promise.all([
    getUnifiedCards(slug),
    getDecks(slug),
    getNotes(slug),
    getSrs(slug),
    loadCognateContext(slug),
    kind.mode === "study" ? loadManualLessonFile(slug, kind.deck, 100).catch(() => null) : Promise.resolve(null),
    hasVoice(meta.target_lang),
  ]);
  const byId = new Map(cards.map((c) => [c.id, c])), byDeck = decksOf(cards), order = [...byDeck.keys()];
  const notes = new Map(notesArr.map((n) => [n.pos, n.text]));
  const skills: Skill[] = voice ? ["quiz", "listen", "write"] : ["quiz", "write"];
  const tl = meta.target_lang, name = courseName(meta), now = Date.now();
  const backPath = kind.mode === "study" || (kind.mode === "practice" && kind.deck) ? `/c/${slug}/d/${kind.deck}` : `/c/${slug}`;

  /* ---------- construir o reanudar ---------- */
  let session: Session | undefined; let resumed = false;
  const valid = (s?: Session) => (s && s.rounds.every((r) => (r.kind === "present" || r.kind === "match" ? r.ids : r.items.map((i) => i.id)).every((id) => byId.has(id))) ? s : undefined);
  if (kind.mode === "study") {
    const st = deckStatus(order, decks, kind.deck);
    const list = byDeck.get(kind.deck);
    if (!list) return missingView();
    if (st === "locked" && app.settings.strictSequence !== false) {
      queueMicrotask(() => go(`/c/${slug}/d/${kind.deck}`));
      return { title: name, el: h("div") };
    }
    const deckOnly = Boolean(kind.deckOnly);
    if (!deckOnly) {
      session = valid(await loadSession(slug, "study", kind.deck));
      resumed = !!session;
    }
    if (spec?.paragraphs?.length && !deckOnly && !session && !location.hash.includes("leido=1")) {
      queueMicrotask(() => location.replace(`#/c/${slug}/d/${kind.deck}/unit`));
      return { title: name, el: h("div") };
    }
    const deckCardIds = list.map((c) => c.id);
    /* Un curso estudia solo sus palabras; lo ajeno queda para el repaso general. */
    const combinedIds = deckCardIds;
    if (session && !session.rounds.every((r) => (r.kind === "present" || r.kind === "match" ? r.ids : r.items.map((i) => i.id)).every((id) => combinedIds.includes(id)))) {
      session = undefined; resumed = false;
    }
    session ??= buildStudy(slug, kind.deck, combinedIds, skills, now);
    await startDeck(slug, kind.deck);
  } else if (kind.mode === "review") {
    const noNew = Boolean(kind.noNew);
    if (!noNew) {
      session = valid(await loadSession(slug, "review"));
      resumed = !!session;
    }
    if (!session) {
      const learnedEntries = [...srs.values()].filter((s) => byId.has(s.id));
      let due = learnedEntries.filter((s) => isDue(s, now)).sort((a, b) => a.due - b.due).slice(0, app.settings.reviewSize);
      if (noNew && !due.length && learnedEntries.length) {
        due = [...learnedEntries].sort((a, b) => a.due - b.due).slice(0, app.settings.reviewSize);
      }
      if (!due.length) {
        const f = forecast([...srs.values()], now, 14), nextDay = f.findIndex((n, i) => i > 0 && n > 0);
        return {
          title: noNew ? "Repaso (sin nuevas)" : "Repaso",
          back: backPath,
          el: h("div", { class: "stack" },
            empty(
              noNew ? "Sin tarjetas aprendidas para repasar" : "Estás al día",
              srs.size
                ? (nextDay > 0 ? `Lo siguiente vence ${nextDay === 1 ? "mañana" : `en ${nextDay} días`}.` : "No hay repasos en los próximos 14 días.")
                : "Completa tu primer curso para empezar a repasar.",
              h("a", { class: "btn btn-primary", href: `#/c/${slug}` }, "Volver al curso")
            ))
        };
      }
      session = buildReview(
        "review",
        slug,
        due.map((s) => ({ id: s.id, skill: chooseSkill(s, skills, seedOf(dayKey())) })),
        now,
        noNew ? "Repaso (sin nuevas)" : "Repaso"
      );
    }
  } else {
    const pool = kind.matchOnly && !kind.deck
      ? (srs.size ? [...srs.keys()] : cards.map((c) => c.id))
      : kind.difficult
      ? [...srs.values()].filter((s) => s.lapses >= 2 || (s.skills.quiz[1] + s.skills.listen[1] + s.skills.write[1] >= 3 && (s.skills.quiz[0] + s.skills.listen[0] + s.skills.write[0]) / (s.skills.quiz[1] + s.skills.listen[1] + s.skills.write[1]) < 0.6)).map((s) => s.id)
      : kind.topic
      ? cards.filter((c) => !c.lesson && inTopic(c.cat, kind.topic!)).map((c) => c.id)
      : (byDeck.get(kind.deck ?? -1) ?? []).map((c) => c.id);
    const ids = shuffle(pool.filter((id) => byId.has(id)), seedOf(slug + dayKey())).slice(0, kind.topic ? 40 : 30);
    if (!ids.length) return { title: "Práctica", back: backPath, el: h("div", { class: "stack" }, empty("No hay tarjetas para practicar", kind.difficult ? "Aún no tienes tarjetas difíciles." : "Este curso está vacío.", h("a", { class: "btn btn-primary", href: `#${backPath}` }, "Volver"))) };
    if (kind.matchOnly) {
      const chunks: { kind: "match"; ids: string[] }[] = [];
      for (let i = 0; i < ids.length; i += 5) {
        const part = ids.slice(i, i + 5);
        if (part.length >= 2) chunks.push({ kind: "match", ids: part });
      }
      session = { v: 1, mode: "practice", slug, deck: kind.deck, label: kind.deck ? `Unir parejas · Curso ${kind.deck}` : "Unir parejas", rounds: chunks, r: 0, queue: [], firstTry: {}, errors: {}, assisted: {}, total: chunks.reduce((a, r) => a + r.ids.length, 0), done: 0, answered: 0, correct: 0, startedAt: now, seconds: 0 };
    } else {
      session = buildReview("practice", slug, ids.map((id, i) => ({ id, skill: skills[(i + (seedOf(id) % 3)) % skills.length] })), now, kind.topic ? `Curso: ${TOPICS[kind.topic] ?? kind.topic}` : kind.difficult ? "Tarjetas difíciles" : `Práctica del curso ${kind.deck}`);
    }
  }
  let s: Session = session!;
  const sessionDeck = kind.mode === "study" ? kind.deck : undefined;

  /* ---------- estado de pantalla ---------- */
  type Shown = { item: Item; ok: boolean; verdict?: Verdict; match?: string; chosen?: number; assisted: boolean };
  let shown: Shown | null = null;     // respuesta ya dada, mostrando la corrección
  let t0 = performance.now(), hinted = false, hintLevel = 0;
  let snap: { session: Session; srs?: Srs; activity?: Activity; id: string } | null = null;
  let finished = false;
  const root = h("div", { class: "session" });
  const persist = () => (s.mode === "practice" ? Promise.resolve() : saveSession(s));
  const say = (c: Card) => void speak(c.tgt[0], tl, app.settings.ttsRate);
  const saySlow = (c: Card) => void speakSlow(c.tgt[0], tl, app.settings.ttsRate);
  const exit = () => go(backPath);
  const noteOf = (c: Card) => notes.get(c.pos);

  const top = () => {
    const pct = Math.round(progress(s) * 100);
    return h("div", { class: "s-top" },
      iconBtn("x", "Salir (Esc). Tu progreso se guarda", exit),
      h("div", { class: "progress", role: "progressbar", "aria-valuemin": 0, "aria-valuemax": 100, "aria-valuenow": pct, "aria-label": "Avance de la sesión" }, h("i", { style: `width:${pct}%` })),
      snap && shown ? iconBtn("undo", "Deshacer la última respuesta (U)", () => void undo()) : null,
      iconBtn("keyboard", "Atajos de teclado (?)", () => window.dispatchEvent(new CustomEvent("frasario:shortcuts"))));
  };

  /* ---------- presentación ---------- */
  function renderPresent(ids: string[]) {
    const list = ids.map((id) => byId.get(id)!);
    const go1 = () => { s = advancePresent(s); void persist(); render(); };
    root.replaceChildren(top(), h("div", { class: "s-label" }, `${s.mode === "study" ? `Curso ${sessionDeck}` : ""} · Aprende estas ${list.length}`),
      h("div", { class: "present-list" }, ...list.map((c) => {
        const nt = noteOf(c);
        return h("div", { class: "pcard" },
          iconBtn("volume", `Escuchar ${c.tgt[0]}`, () => say(c)),
          h("div", { class: "grow" }, h("div", { class: "t", lang: tl }, c.tgt[0], meta!.has_ipa && c.ipa ? h("span", { class: "q-ipa" }, `  /${c.ipa}/`) : null),
            h("div", { class: "sub" }, c.src.join(", "), c.tgt.length > 1 ? ` · también: ${c.tgt.slice(1, 3).join(", ")}` : ""),
            c.def && meta!.has_ipa ? h("div", { class: "sub", lang: "en" }, c.def) : null,
            renderCognateSupport(c, cog, true),
            nt ? h("div", { class: "sub" }, `📝 ${nt}`) : null),
          c.cat ? h("span", { class: "chip-s" }, c.cat) : null,
          iconBtn("note", `Nota sobre ${c.tgt[0]}`, () => void openNote(slug, c, (t) => { notes.set(c.pos, t); renderPresent(ids); })));
      })),
      h("div", { class: "s-actions" }, h("span", { class: "grow kicker" }, "Intenta memorizarlas; enseguida las pondremos a prueba."), h("button", { class: "btn btn-primary lg", type: "button", id: "go", onClick: go1 }, "Probar lo aprendido ", h("kbd", null, "Enter"))));
    (document.getElementById("go") as HTMLElement | null)?.focus();
  }


  /* ---------- unir parejas ---------- */
  function renderMatch(ids: string[]) {
    const list = ids.map((id) => byId.get(id)!);
    const seed = seedOf(slug + ":match:" + s.r + ":" + ids.join(","));
    const leftCards = shuffle(list, seed + 1);
    const rightCards = shuffle(list, seed + 2);
    const matchedIds = new Set<string>();
    const matchErrors: Record<string, number> = {};
    let selLeft: string | null = null;
    let selRight: string | null = null;
    let focusCol: 0 | 1 = 0;
    let focusRow = 0;
    const mStart = performance.now();

    const statusMsg = h("div", { class: "q-sub", "aria-live": "polite" }, "Selecciona una palabra y su traducción correspondiente.");
    const leftBtns = new Map<string, HTMLButtonElement>();
    const rightBtns = new Map<string, HTMLButtonElement>();

    const syncCursor = () => {
      const colList = focusCol === 0 ? leftCards : rightCards;
      focusRow = Math.max(0, Math.min(colList.length - 1, focusRow));
      leftCards.forEach((c, idx) => {
        const b = leftBtns.get(c.id)!;
        b.classList.toggle("is-cursor", focusCol === 0 && focusRow === idx && !matchedIds.has(c.id));
      });
      rightCards.forEach((c, idx) => {
        const b = rightBtns.get(c.id)!;
        b.classList.toggle("is-cursor", focusCol === 1 && focusRow === idx && !matchedIds.has(c.id));
      });
    };

    const updateSelectionStyles = () => {
      leftCards.forEach((c) => {
        const b = leftBtns.get(c.id)!;
        b.classList.toggle("is-selected", selLeft === c.id);
        b.disabled = matchedIds.has(c.id);
        b.classList.toggle("right", matchedIds.has(c.id));
      });
      rightCards.forEach((c) => {
        const b = rightBtns.get(c.id)!;
        b.classList.toggle("is-selected", selRight === c.id);
        b.disabled = matchedIds.has(c.id);
        b.classList.toggle("right", matchedIds.has(c.id));
      });
      syncCursor();
    };

    const tryPair = () => {
      if (!selLeft || !selRight) return;
      const lId = selLeft, rId = selRight;
      const lBtn = leftBtns.get(lId)!, rBtn = rightBtns.get(rId)!;
      if (lId === rId) {
        matchedIds.add(lId);
        selLeft = null;
        selRight = null;
        updateSelectionStyles();
        const card = byId.get(lId)!;
        statusMsg.textContent = `¡Pareja unida! ${card.tgt[0]} = ${card.src[0]}`;
        // Mover cursor al siguiente elemento no emparejado
        const nextIdx = (focusCol === 0 ? leftCards : rightCards).findIndex((c) => !matchedIds.has(c.id));
        if (nextIdx >= 0) focusRow = nextIdx;
        syncCursor();

        if (matchedIds.size === list.length) {
          const ms = performance.now() - mStart;
          void addActivity(slug, { tests: list.length, seconds: Math.min(180, ms / 1000) });
          s = advanceMatch(s, { matched: list.length, errors: matchErrors, ms });
          void persist();
          toast("¡Todas las parejas unidas!");
          haptic("success");
          setTimeout(() => render(), 450);
        }
      } else {
        matchErrors[lId] = (matchErrors[lId] ?? 0) + 1;
        lBtn.classList.add("wrong", "shake");
        rBtn.classList.add("wrong", "shake");
        haptic("error");
        statusMsg.textContent = "No coinciden, inténtalo de nuevo.";
        selLeft = null;
        selRight = null;
        setTimeout(() => {
          lBtn.classList.remove("wrong", "shake", "is-selected");
          rBtn.classList.remove("wrong", "shake", "is-selected");
          syncCursor();
        }, 420);
      }
    };

    const pickLeft = (c: Card, idx: number) => {
      if (matchedIds.has(c.id)) return;
      focusCol = 0; focusRow = idx;
      selLeft = selLeft === c.id ? null : c.id;
      if (selLeft && voice) say(c);
      updateSelectionStyles();
      tryPair();
    };

    const pickRight = (c: Card, idx: number) => {
      if (matchedIds.has(c.id)) return;
      focusCol = 1; focusRow = idx;
      selRight = selRight === c.id ? null : c.id;
      updateSelectionStyles();
      tryPair();
    };

    const leftCol = h("div", { class: "match-col", role: "group", "aria-label": `Palabras en ${langName(tl)}` },
      ...leftCards.map((c, idx) => {
        const b = h("button", {
          class: "opt serif match-btn",
          type: "button",
          lang: tl,
          onMouseenter: () => { if (!matchedIds.has(c.id)) { focusCol = 0; focusRow = idx; syncCursor(); } },
          onClick: () => pickLeft(c, idx),
        }, h("kbd", null, String(idx + 1)), c.tgt[0]);
        leftBtns.set(c.id, b);
        return b;
      }));

    const rightCol = h("div", { class: "match-col", role: "group", "aria-label": "Significados en español" },
      ...rightCards.map((c, idx) => {
        const b = h("button", {
          class: "opt match-btn",
          type: "button",
          lang: "es",
          onMouseenter: () => { if (!matchedIds.has(c.id)) { focusCol = 1; focusRow = idx; syncCursor(); } },
          onClick: () => pickRight(c, idx),
        }, h("kbd", null, String(idx + 1 + leftCards.length)), c.src[0]);
        rightBtns.set(c.id, b);
        return b;
      }));

    const grid = h("div", { class: "match-grid" }, leftCol, rightCol);
    (grid as any)._nav = (dir: "up" | "down" | "left" | "right" | "pick" | number) => {
      if (typeof dir === "number") {
        if (dir < leftCards.length) pickLeft(leftCards[dir], dir);
        else if (dir - leftCards.length < rightCards.length) pickRight(rightCards[dir - leftCards.length], dir - leftCards.length);
        return;
      }
      if (dir === "left") { focusCol = 0; syncCursor(); return; }
      if (dir === "right") { focusCol = 1; syncCursor(); return; }
      const colCards = focusCol === 0 ? leftCards : rightCards;
      if (dir === "up" || dir === "down") {
        const step = dir === "down" ? 1 : -1;
        for (let tries = 0; tries < colCards.length; tries++) {
          focusRow = (focusRow + step + colCards.length) % colCards.length;
          if (!matchedIds.has(colCards[focusRow].id)) break;
        }
        syncCursor();
        const btn = (focusCol === 0 ? leftBtns : rightBtns).get(colCards[focusRow].id);
        btn?.focus({ preventScroll: true });
        return;
      }
      if (dir === "pick") {
        const c = colCards[focusRow];
        if (!c) return;
        if (focusCol === 0) pickLeft(c, focusRow);
        else pickRight(c, focusRow);
      }
    };

    root.replaceChildren(
      top(),
      h("div", { class: "s-label" }, `${s.mode === "study" ? `Curso ${sessionDeck} · ` : ""}Unir parejas (${list.length})`),
      statusMsg,
      grid,
      h("div", { class: "s-actions" },
        h("span", { class: "grow kicker" }, "Usa el ratón o las flechas (↑ ↓ ← →) y Enter, o las teclas numéricas."),
      )
    );
    syncCursor();
  }

  /* ---------- pregunta ---------- */
  function renderAsk(item: Item, retry: boolean) {
    const c = byId.get(item.id)!;
    let skill = item.skill;
    const pool = cards;
    const seed = seedOf(c.id + ":" + s.answered);
    const label = h("div", { class: "s-label" }, `${s.label ?? (s.mode === "study" ? `Curso ${sessionDeck}` : "")} · ${SKILL_LABEL[skill]}${retry ? " · otra vez" : ""}`);
    const card = h("div", { class: "q-card" + (retry ? " pop" : "") });
    const actions = h("div", { class: "s-actions" });
    let optItems: { items: Card[]; answer: number } | null = null;
    const optsEl = h("div", { class: "opts", role: "group", "aria-label": "Opciones" });

    let selectedOpt = -1;
    let lastClientX = -1, lastClientY = -1;
    const syncOptHighlight = (idx: number) => {
      selectedOpt = idx;
      optsEl.querySelectorAll<HTMLButtonElement>(".opt").forEach((b, bi) => {
        b.classList.toggle("is-selected", bi === idx);
        if (bi === idx) b.setAttribute("aria-current", "true");
        else b.removeAttribute("aria-current");
      });
    };
    const finishOpt = (i: number) => { if (shown) return; const ok = i === optItems!.answer; void submit({ item, ok, chosen: i, assisted: false }); };
    const mkOpts = (text: (x: Card) => string, serif: boolean) => {
      optItems = options(c, pool, text, seed);
      optItems.items.forEach((o, i) => optsEl.append(h("button", {
        class: "opt" + (serif ? " serif" : ""),
        type: "button",
        "data-i": i,
        lang: serif ? tl : "es",
        onMousemove: (ev: MouseEvent) => {
          if (shown) return;
          if (ev.clientX !== lastClientX || ev.clientY !== lastClientY) {
            lastClientX = ev.clientX;
            lastClientY = ev.clientY;
            if (selectedOpt !== i) syncOptHighlight(i);
          }
        },
        onMouseleave: () => {
          if (!shown && selectedOpt === i && document.activeElement !== optsEl.children[i]) {
            syncOptHighlight(-1);
          }
        },
        onClick: () => finishOpt(i)
      }, h("kbd", null, String(i + 1)), text(o))));
    };

    if (skill === "quiz") {
      card.append(h("div", { class: "q-sub" }, `¿Cómo se dice en ${langName(tl)}?`), h("p", { class: "q-word" }, c.src.slice(0, 2).join(", ")), ...(c.cat ? [h("span", { class: "chip-s" }, c.cat)] : []), ...(meta!.has_ipa && c.def ? [h("div", { class: "q-sub", lang: "en" }, c.def)] : []), ...[renderCognateSupport(c, cog, false)].filter((n): n is HTMLElement => !!n));
      mkOpts((x) => x.tgt[0], true);
      actions.append(h("button", { class: "btn btn-ghost sm", type: "button", onClick: () => finishOpt(-1) }, "No lo sé"));
    } else if (skill === "listen") {
      if (voice) {
        card.append(h("div", { class: "q-sub" }, "Escucha y elige el significado"),
          h("div", { class: "row", style: "justify-content:center;gap:var(--sp-2)" },
            h("button", { class: "btn btn-primary lg", type: "button", id: "play", "aria-label": "Escuchar de nuevo (Espacio)", onClick: () => say(c) }, icon("volume", 22), "Escuchar"),
            h("button", { class: "btn btn-secondary lg", type: "button", id: "play-slow", "aria-label": "Escuchar lento (Shift+Espacio)", onClick: () => saySlow(c) }, icon("slow", 20), "Lento")));
        queueMicrotask(() => say(c));
      } else card.append(h("div", { class: "q-sub" }, "Sin voz disponible: se muestra la palabra"), h("p", { class: "q-word target", lang: tl }, c.tgt[0]));
      mkOpts((x) => x.src[0], false);
      actions.append(h("button", { class: "btn btn-ghost sm", type: "button", onClick: () => finishOpt(-1) }, "No lo sé"));
    } else {
      card.append(h("div", { class: "q-sub" }, `Escríbelo en ${langName(tl)}`), h("p", { class: "q-word" }, c.src.slice(0, 2).join(", ")), ...(c.cat ? [h("span", { class: "chip-s" }, c.cat)] : []), ...(meta!.has_ipa && c.def ? [h("div", { class: "q-sub", lang: "en" }, c.def)] : []), ...[renderCognateSupport(c, cog, false)].filter((n): n is HTMLElement => !!n));
      const hintEl = h("div", { class: "q-ipa", "aria-live": "polite" });
      const proxEl = h("div", { class: "proximity-alert", "aria-live": "polite", style: "display:none;color:var(--c-accent);font-size:var(--fs-sm);margin:var(--sp-1) 0;font-weight:600" });
      const input = h("input", { class: "input", id: "typed", type: "text", lang: tl, autocomplete: "off", autocapitalize: "off", spellcheck: "false", "aria-label": `Respuesta en ${langName(tl)}`, style: "text-align:center;font-size:var(--fs-lg);max-width:420px;width:100%" }) as HTMLInputElement;
      const check = () => {
        if (shown) return; const v = input.value;
        if (!v.trim()) { input.focus(); return; }
        const g = gradeWrite(v, c.tgt, app.settings.accents === "lenient");
        void submit({ item, ok: g.verdict !== "bad", verdict: g.verdict, match: g.match, assisted: hinted || g.verdict === "accent" });
      };
      input.addEventListener("input", () => {
        if (shown) return;
        const v = input.value;
        if (!v.trim()) { proxEl.style.display = "none"; return; }
        const g = gradeWrite(v, c.tgt, app.settings.accents === "lenient");
        if (g.verdict === "ok" && app.settings.autoVerify !== false) {
          proxEl.style.display = "none";
          void submit({ item, ok: true, verdict: "ok", match: g.match, assisted: hinted });
          return;
        }
        if (app.settings.proximityAlerts !== false) {
          const prox = proximityCheck(v, c.tgt);
          if (prox.close && prox.message) {
            proxEl.textContent = prox.message;
            proxEl.style.display = "block";
          } else { proxEl.style.display = "none"; }
        }
      });
      input.addEventListener("keydown", (e) => { if ((e as KeyboardEvent).key === "Enter") { e.preventDefault(); if (shown) next(); else check(); } });
      const doHint = () => { if (shown) return; hinted = true; hintLevel = Math.min(hintLevel + 1, 3); hintEl.textContent = hint(c.tgt[0], hintLevel); };
      (card as any)._hint = doHint;
      const accessories = app.settings.accentBar !== false ? renderInputAccessories(input, c, tl) : null;
      card.append(input, proxEl, ...(accessories ? [accessories] : []), hintEl);
      actions.append(h("button", { class: "btn btn-primary lg", type: "button", id: "check", onClick: check }, "Comprobar ", h("kbd", null, "Enter")), h("button", { class: "btn btn-ghost", type: "button", onClick: doHint }, icon("bulb", 18), "Pista ", h("kbd", null, "H")), h("button", { class: "btn btn-ghost", type: "button", onClick: () => void submit({ item, ok: false, assisted: false, verdict: "bad" }) }, "No lo sé"));
    }
    root.replaceChildren(top(), label, card, ...(optItems ? [optsEl] : []), actions);
    t0 = performance.now(); hinted = false; hintLevel = 0; shown = null;
    if (skill === "write") (document.getElementById("typed") as HTMLInputElement | null)?.focus();
  }

  /* ---------- corrección ---------- */
  function renderFeedback(sh: Shown) {
    const c = byId.get(sh.item.id)!;
    const ok = sh.ok;
    haptic(ok ? "success" : "error");
    const fb = h("div", { class: "fb " + (ok ? "ok" : "bad") + (ok ? "" : " shake"), role: "status" },
      icon(ok ? "check" : "x", 22),
      h("div", { class: "grow" }, h("strong", null, ok ? (sh.verdict === "accent" ? "Correcto, pero ojo con los acentos" : "¡Correcto!") : sh.item.skill === "write" && sh.verdict !== undefined && sh.match ? "Casi: revisa los acentos" : "Todavía no"),
        h("div", { class: "ans", lang: tl }, c.tgt[0], meta!.has_ipa && c.ipa ? h("span", { class: "q-ipa" }, `  /${c.ipa}/`) : null),
        c.tgt.length > 1 ? h("div", { class: "muted" }, `También vale: ${c.tgt.slice(1).join(", ")}`) : null, h("div", { class: "muted" }, c.src.join(", ")),
        renderCognateSupport(c, cog, true),
        noteOf(c) ? h("div", { class: "muted" }, `📝 ${noteOf(c)}`) : null));
    const opts = root.querySelectorAll<HTMLButtonElement>(".opt");
    if (opts.length) opts.forEach((b, i) => { b.disabled = true; if (sh.item.skill && i === (sh.chosen ?? -1)) b.classList.add(ok ? "right" : "wrong"); });
    if (opts.length && !ok) { const right = [...opts].findIndex((b) => b.textContent!.slice(1) === (sh.item.skill === "listen" ? c.src[0] : c.tgt[0])); if (right >= 0) opts[right].classList.add("right"); }
    const input = document.getElementById("typed") as HTMLInputElement | null; if (input) { input.readOnly = true; input.classList.add(ok ? "ok" : "bad"); }
    root.querySelector(".s-actions")?.remove();
    const acts = h("div", { class: "s-actions" },
      h("button", { class: "btn btn-primary lg", type: "button", id: "next", onClick: next }, isDone(s) ? "Terminar " : "Continuar ", h("kbd", null, "Enter")),
      iconBtn("volume", "Escuchar (R)", () => say(c)),
      iconBtn("slow", "Escuchar lento (Shift+R)", () => saySlow(c)),
      iconBtn("note", "Añadir nota (N)", () => void openNote(slug, c, (t) => { notes.set(c.pos, t); renderFeedback(sh); })),
      kind.mode === "review" ? h("button", { class: "btn btn-ghost sm", type: "button", onClick: () => void suspend(c) }, "Suspender tarjeta ", h("kbd", null, "S")) : null);
    const kept = [...root.children].filter((x) => !x.matches(".s-top, .s-actions"));
    root.replaceChildren(top(), ...kept, fb, acts);
    (document.getElementById("next") as HTMLElement | null)?.focus();
    if (app.settings.tts && voice && sh.item.skill !== "listen") say(c);
  }

  async function submit(a: { item: Item; ok: boolean; assisted: boolean; verdict?: Verdict; match?: string; chosen?: number }) {
    if (shown || finished) return;
    const ms = performance.now() - t0, k = `${a.item.id}|${a.item.skill}`, first = !(k in s.firstTry), c = byId.get(a.item.id)!;
    const day = dayKey(), act = await (await db()).get<Activity>("activity", `${slug}:${day}`);
    snap = { session: s, srs: srs.get(c.id), activity: act, id: c.id };
    s = answer(s, a.ok, { assisted: a.assisted, ms });
    shown = { ...a, assisted: a.assisted };
    const secs = Math.min(60, ms / 1000);
    if (kind.mode === "review" && first && srs.has(c.id)) {
      const n = await applyReview(srs.get(c.id)!, qualityOf(a.ok, a.assisted, ms, a.item.skill), a.item.skill);
      srs.set(c.id, n);
      await addActivity(slug, { tests: 1, reviews: 1, correct: a.ok ? 1 : 0, seconds: secs });
    } else await addActivity(slug, { tests: 1, seconds: secs });
    await persist();
    renderFeedback(shown); app.refreshList();
  }

  function next() {
    if (!shown) return;
    shown = null;
    if (isDone(s)) { void finish(); return; }
    render();
  }

  async function undo() {
    if (!snap || !shown) return;
    const sn = snap; snap = null; shown = null;
    s = sn.session;
    if (sn.srs) { await putSrs(sn.srs); srs.set(sn.srs.id, sn.srs); }
    if (sn.activity) await putActivity(sn.activity); else await (await db()).del("activity", `${slug}:${dayKey()}`);
    await persist(); render(); toast("Respuesta deshecha");
  }

  async function suspend(c: Card) {
    const cur = srs.get(c.id); if (!cur) return;
    const n = { ...cur, suspended: true, updated: Date.now() }; await putSrs(n); srs.set(c.id, n); toast("Tarjeta suspendida: no volverá a salir en los repasos");
  }

  /* ---------- fin ---------- */
  async function finish() {
    finished = true; stopSpeaking(); haptic("success");
    const hard = difficult(s).map((id) => byId.get(id)!).filter(Boolean);
    let learned = 0;
    if (kind.mode === "study") learned = await completeDeck(slug, kind.deck, byDeck.get(kind.deck)!, s.errors);
    await clearSession(slug, s.mode, sessionDeck);
    app.refreshList(); app.refreshInfo();
    const nextDeck = kind.mode === "study" ? order[order.indexOf(kind.deck) + 1] : undefined;
    const title = kind.mode === "study" ? `¡Curso ${kind.deck} completado!` : kind.mode === "review" ? "Repaso terminado" : "Práctica terminada";
    const more = kind.mode === "review" ? [...(await getSrs(slug)).values()].filter((x) => isDue(x, Date.now())).length : 0;
    root.replaceChildren(h("div", { class: "s-top" }, iconBtn("x", "Cerrar", exit)), h("div", { class: "q-card summary" },
      h("div", { class: "row" }, h("span", { class: "chip-s ok" }, icon("check", 14), "Hecho"), h("span", { class: "kicker" }, name)), h("h2", { class: "h2" }, title),
      h("p", { class: "q-sub", style: "margin:0" }, kind.mode === "study" ? `${plural(learned, "tarjeta", "tarjetas")} ya en tu calendario de repaso. ${nextDeck !== undefined ? `El curso ${nextDeck} está desbloqueado.` : "¡Has completado todos los cursos del curso!"}` : `${plural(s.done, "tarjeta repasada", "tarjetas repasadas")}.`),
      h("p", { class: "q-sub", style: "margin:0" }, `Tiempo: ${formatDuration(s.seconds)} · ${plural(s.answered, "prueba", "pruebas")}`),
      hard.length ? h("div", { class: "stack" }, h("strong", null, "Te costaron un poco más"), h("div", { class: "diff-list" }, ...hard.map((c) => h("span", { class: "chip-s bad", lang: tl }, `${c.tgt[0]} · ${c.src[0]}`)))) : h("p", { class: "q-sub", style: "margin:0" }, "Sin tarjetas difíciles en esta sesión.")),
      h("div", { class: "s-actions" },
        spec ? h("a", { class: "btn btn-primary lg", href: `#/c/${slug}/d/${sessionDeck}/unit?part=ex` }, "Ejercicios de la lección") : null,
        nextDeck !== undefined ? h("a", { class: "btn btn-primary lg", id: "next", href: `#/c/${slug}/d/${nextDeck}` }, `Ir al curso ${nextDeck}`) : null,
        kind.mode === "review" && more ? h("a", { class: "btn btn-primary lg", id: "next", href: `#/c/${slug}/review`, onClick: () => setTimeout(() => app.rerender(), 0) }, `Seguir repasando (${more})`) : null,
        h("a", { class: nextDeck !== undefined || more ? "btn btn-secondary lg" : "btn btn-primary lg", href: `#${backPath}`, id: nextDeck !== undefined || more ? undefined : "next" }, "Volver")));
    (document.getElementById("next") as HTMLElement | null)?.focus();
  }

  /* ---------- dibujo y teclado ---------- */
  function render() {
    const st = current(s);
    if (st.type === "done") { void finish(); return; }
    if (st.type === "present") renderPresent(st.ids); else if (st.type === "match") renderMatch(st.ids); else renderAsk(st.item, st.retry);
  }

  const onKey = (e: KeyboardEvent) => {
    if (document.querySelector("dialog[open]") || e.ctrlKey || e.metaKey) return;
    const t = e.target as HTMLElement, typing = t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement;
    const k = e.key.toLowerCase(), alt = e.altKey;
    if (finished) { if (k === "enter" && !(t instanceof HTMLAnchorElement || t instanceof HTMLButtonElement)) (document.getElementById("next") as HTMLElement | null)?.click(); if (k === "escape") exit(); return; }
    const st = current(s);
    if (k === "escape") { e.preventDefault(); exit(); return; }
    if (st.type === "match" && !typing) {
      const nav = (root.querySelector(".match-grid") as any)?._nav;
      if (nav) {
        if (k === "arrowdown") { e.preventDefault(); e.stopImmediatePropagation(); nav("down"); return; }
        if (k === "arrowup") { e.preventDefault(); e.stopImmediatePropagation(); nav("up"); return; }
        if (k === "arrowleft") { e.preventDefault(); e.stopImmediatePropagation(); nav("left"); return; }
        if (k === "arrowright") { e.preventDefault(); e.stopImmediatePropagation(); nav("right"); return; }
        if (k === "enter" || k === " ") { e.preventDefault(); e.stopImmediatePropagation(); nav("pick"); return; }
        if (/^[1-9]$/.test(k)) { e.preventDefault(); e.stopImmediatePropagation(); nav(Number(k) - 1); return; }
        if (k === "0") { e.preventDefault(); e.stopImmediatePropagation(); nav(9); return; }
      }
    }
    if ((k === "arrowdown" || k === "arrowup") && !shown && st.type === "ask" && !typing) {
      const opts = [...root.querySelectorAll<HTMLButtonElement>(".opt:not([disabled])")];
      if (opts.length) {
        e.preventDefault();
        e.stopImmediatePropagation();
        const cur = opts.findIndex((b) => b.classList.contains("is-selected"));
        const dir = k === "arrowdown" ? 1 : -1;
        const nextIdx = cur === -1 ? (dir === 1 ? 0 : opts.length - 1) : (cur + dir + opts.length) % opts.length;
        opts.forEach((b, idx) => {
          b.classList.toggle("is-selected", idx === nextIdx);
          if (idx === nextIdx) b.setAttribute("aria-current", "true");
          else b.removeAttribute("aria-current");
        });
        opts[nextIdx].focus({ preventScroll: true });
        return;
      }
    }
    if (k === "enter") {
      if (!shown && st.type === "ask" && !typing) {
        const selectedBtn = root.querySelector<HTMLButtonElement>(".opt.is-selected:not([disabled])");
        if (selectedBtn) {
          e.preventDefault();
          e.stopImmediatePropagation();
          const idx = Number(selectedBtn.dataset.i ?? -1);
          if (idx >= 0) {
            selectedBtn.click();
          }
          return;
        }
      }
      if (t instanceof HTMLButtonElement && t.id !== "next" && t.id !== "go" && t.id !== "check" && !t.classList.contains("opt")) return;
      if (t instanceof HTMLAnchorElement) return;
      if (shown) { e.preventDefault(); next(); } else if (st.type === "present") { e.preventDefault(); document.getElementById("go")?.click(); } else if (typing) { /* lo gestiona el campo */ } else document.getElementById("check")?.click();
      return;
    }
    if (typing && !alt) return;
    if (/^[1-4]$/.test(k) && !shown && st.type === "ask" && !typing) { e.preventDefault(); root.querySelector<HTMLButtonElement>(`.opt[data-i="${+k - 1}"]`)?.click(); return; }
    if ((k === "h" || (alt && k === "h")) && st.type === "ask") { e.preventDefault(); (root.querySelector(".q-card") as any)?._hint?.(); return; }
    if ((k === "r" || k === " " || (alt && k === "r")) && (st.type === "ask" || shown)) {
      e.preventDefault(); const id = shown?.item.id ?? (st.type === "ask" ? st.item.id : ""); const c = byId.get(id);
      if (c) { if (e.shiftKey) saySlow(c); else say(c); }
      return;
    }
    if ((k === "n" || (alt && k === "n")) && (st.type === "ask" || shown)) { e.preventDefault(); const id = shown?.item.id ?? (st.type === "ask" ? st.item.id : ""); const c = byId.get(id); if (c) void openNote(slug, c, (tx) => { notes.set(c.pos, tx); }); return; }
    if ((k === "u" || (alt && k === "z")) && snap && shown) { e.preventDefault(); void undo(); return; }
    if ((k === "s" || (alt && k === "s")) && kind.mode === "review" && shown) { e.preventDefault(); void suspend(byId.get(shown.item.id)!); }
  };
  document.addEventListener("keydown", onKey);
  if (resumed) toast("Sesión retomada donde la dejaste");
  render();
  return { title: name, el: root, focus: true, back: backPath, cleanup: () => { document.removeEventListener("keydown", onKey); stopSpeaking(); } };
}
