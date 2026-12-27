import { isUserSignedIn } from "./gdrive";
import { rememberRecent, recentRank } from "./recent";
import { app, langName, type View } from "./app";
import { courseName } from "./courses";
import { getDictionaryCardsForCourse, listCourses, type DictionaryEntry } from "./store";
import { hasVoice, speak } from "./tts";
import type { CourseMeta } from "./types";
import { empty, h, icon, iconBtn, norm, plural, skeletons, toast } from "./ui";

const PAGE = 60;

export async function dictionaryView(slug?: string): Promise<View> {
  if (!isUserSignedIn() && !navigator.onLine) {
    window.addEventListener("online", () => app.rerender(), { once: true });
    return { title: "Diccionario", back: "/", info: null, el: h("p", { class: "card" }, "Sin iniciar sesión, el diccionario solo funciona con conexión a internet.") };
  }
  const isOffline = typeof navigator !== "undefined" && !navigator.onLine;
  let entries: DictionaryEntry[] = [];
  let courseTitle = "Diccionario";
  let offlineBlocked = false;
  let availableCourses: CourseMeta[] = [];
  let selectedSlug = slug ?? "";

  if (!slug) {
    try {
      const res = await listCourses();
      availableCourses = (res.items ?? []).filter((c) => !c.under_construction && (!isOffline || c.downloaded));
      const rank = recentRank("basenda:dicts");
      availableCourses.sort((a, b) => rank(a.slug) - rank(b.slug));
      selectedSlug = availableCourses[0]?.slug ?? "";
    } catch {
      availableCourses = [];
    }
  }

  const searchKeys = new WeakMap<DictionaryEntry, string>();
  const getSearchKey = (e: DictionaryEntry) => {
    let k = searchKeys.get(e);
    if (k === undefined) {
      const tgtArr = Array.isArray(e.card.tgt) ? e.card.tgt : [];
      const srcArr = Array.isArray(e.card.src) ? e.card.src : [];
      k = norm([...tgtArr, ...srcArr, e.card.en ?? "", e.card.ipa ?? "", e.card.cat ?? "", e.courseName].join(" "));
      searchKeys.set(e, k);
    }
    return k;
  };

  const loadCourseEntries = async (targetSlug: string) => {
    if (!targetSlug) {
      entries = [];
      offlineBlocked = false;
      return;
    }
    rememberRecent(targetSlug, "basenda:dicts");
    try {
      const res = await getDictionaryCardsForCourse(targetSlug);
      courseTitle = res.title;
      entries = [...res.entries].sort((a, b) => (a.card.tgt?.[0] ?? "").localeCompare(b.card.tgt?.[0] ?? "", a.targetLang || undefined));
      for (const e of entries) getSearchKey(e);
      offlineBlocked = res.offlineBlocked;
    } catch {
      entries = [];
    }
  };

  await loadCourseEntries(selectedSlug);

  let q = "";
  let shown = PAGE;

  const voiceCache = new Map<string, boolean>();
  const checkVoice = async (lang: string): Promise<boolean> => {
    if (!lang) return false;
    if (voiceCache.has(lang)) return voiceCache.get(lang)!;
    try {
      const ok = await hasVoice(lang);
      voiceCache.set(lang, ok);
      return ok;
    } catch {
      voiceCache.set(lang, false);
      return false;
    }
  };

  if (entries[0]?.targetLang) void checkVoice(entries[0].targetLang);

  const list = h("div", { role: "list" });
  const counter = h("p", { class: "muted", role: "status", style: "margin:0" });

  const renderRow = (entry: DictionaryEntry) => {
    const { card, targetLang, hasIpa, courseName: cName } = entry;
    const tgtArr = Array.isArray(card.tgt) ? card.tgt : [];
    const srcArr = Array.isArray(card.src) ? card.src : [];
    const word = tgtArr[0] ?? "";
    const altForms = tgtArr.slice(1);
    return h("div", { class: "crow", role: "listitem" },
      h("div", { class: "grow" },
        h("div", { class: "t", lang: targetLang || undefined },
          word,
          hasIpa && card.ipa ? h("span", { class: "q-ipa", style: "margin-left:var(--sp-2);font-size:var(--fs-xs)" }, `/${card.ipa}/`) : null,
          altForms.length ? h("span", { class: "muted", style: "margin-left:var(--sp-2);font-size:var(--fs-xs)" }, `(${altForms.join(", ")})`) : null),
        h("div", { class: "muted" }, srcArr.join(", ")),
        h("div", { class: "muted", style: "font-size:var(--fs-xs)" }, `${cName} · ${langName(targetLang)}`)),
      h("div", { class: "crow-meta" },
        card.cat ? h("span", { class: "chip-s" }, card.cat) : null,
        word
          ? iconBtn("volume", `Escuchar ${word}`, () => {
              void checkVoice(targetLang).then((ok) => {
                if (ok) void speak(word, targetLang, app.settings.ttsRate);
                else toast(`Sin voz disponible para ${langName(targetLang)}`);
              });
            })
          : null));
  };

  const fill = () => {
    const nq = norm(q.trim());
    const filtered = nq ? entries.filter((e) => getSearchKey(e).includes(nq)) : entries;
    counter.textContent = `${plural(filtered.length, "palabra", "palabras")} en el diccionario`;

    const emptyTitle = offlineBlocked
      ? "Idioma no descargado para uso sin conexión"
      : isOffline && !entries.length
        ? "Sin diccionarios descargados"
        : "Sin entradas";
    const emptyDesc = offlineBlocked
      ? "Conéctate a internet para consultar este diccionario en línea o descarga el curso en Store para usarlo sin conexión."
      : isOffline && !entries.length
        ? "Estás sin conexión. Para consultar un diccionario offline, primero debes tener descargado el idioma en Store."
        : entries.length
          ? "Prueba con otra palabra o selecciona otro idioma."
          : "No hay entradas cargadas todavía.";

    list.replaceChildren(
      ...(filtered.length
        ? filtered.slice(0, shown).map(renderRow)
        : [empty(emptyTitle, emptyDesc, !entries.length ? h("a", { class: "btn btn-primary", href: "#/store" }, "Ir a Store") : undefined)])
    );
    if (filtered.length > shown) {
      list.append(
        h("button", {
          class: "btn btn-secondary",
          type: "button",
          onClick: () => {
            shown += PAGE;
            fill();
          },
        }, `Mostrar más (${filtered.length - shown})`)
      );
    }
  };

  const search = h("input", {
    class: "input",
    type: "search",
    placeholder: "Buscar palabra, traducción o pronunciación...",
    "aria-label": "Buscar en el diccionario",
    id: "dict-search",
    autocomplete: "off",
  });
  search.addEventListener("input", () => {
    q = (search as HTMLInputElement).value;
    shown = PAGE;
    fill();
  });

  const langSel = !slug && availableCourses.length > 0
    ? h("select", {
        class: "input",
        "aria-label": "Idioma del diccionario",
        onChange: async (e: Event) => {
          selectedSlug = (e.target as HTMLSelectElement).value;
          shown = PAGE;
          list.replaceChildren(skeletons(3));
          await loadCourseEntries(selectedSlug);
          if (entries[0]?.targetLang) void checkVoice(entries[0].targetLang);
          fill();
        },
      },
      ...availableCourses.map((c) => h("option", { value: c.slug, selected: c.slug === selectedSlug ? true : undefined }, `${courseName(c)} (${c.target_lang})`)))
    : null;

  fill();

  const onNetChange = () => { app.rerender(); };
  window.addEventListener("online", onNetChange);
  window.addEventListener("offline", onNetChange);

  return {
    title: slug ? `Diccionario · ${courseTitle}` : "Diccionario",
    back: slug ? `/c/${slug}` : "/",
    info: null,
    cleanup: () => {
      window.removeEventListener("online", onNetChange);
      window.removeEventListener("offline", onNetChange);
    },
    el: h("div", { class: "stack" },
      h("div", { class: "card stack", style: "gap:var(--sp-2)" },
        h("div", { class: "row between wrap", style: "gap:var(--sp-2)" },
          h("h2", { class: "h2", style: "margin:0" }, slug ? `Diccionario · ${courseTitle}` : "Diccionario")),
        h("p", { class: "muted", style: "margin:0;font-size:var(--fs-sm)" },
          isOffline
            ? "Modo sin conexión: solo se muestran los diccionarios de los idiomas descargados en este dispositivo."
            : "Consulta léxica abierta en línea. Para usar un diccionario sin conexión, descarga el idioma desde Store.")),
      h("div", { class: "cards-toolbar" },
        h("div", { class: "grow" }, search),
        ...(langSel ? [langSel] : [])),
      counter,
      h("div", { class: "card" }, list)),
  };
}

export function buildSidebarDictionaryWidget(slug?: string): HTMLElement {
  const input = h("input", {
    class: "input",
    type: "search",
    placeholder: "Buscar palabra...",
    "aria-label": "Consulta rápida en el diccionario",
    style: "font-size:var(--fs-xs);padding:6px 10px",
  }) as HTMLInputElement;

  const resultsBox = h("div", { class: "stack", style: "gap:6px" });
  let cachedEntries: { entry: DictionaryEntry; key: string }[] | null = null;
  let lastOnlineState = typeof navigator !== "undefined" ? navigator.onLine : true;

  const indexEntries = (list: DictionaryEntry[]) =>
    list.map((entry) => ({
      entry,
      key: norm([...(entry.card.tgt ?? []), ...(entry.card.src ?? []), entry.card.en ?? ""].join(" ")),
    }));

  const ensureEntries = async () => {
    const nowOnline = typeof navigator !== "undefined" ? navigator.onLine : true;
    if (cachedEntries && nowOnline === lastOnlineState) return cachedEntries;
    lastOnlineState = nowOnline;
    if (slug) {
      const res = await getDictionaryCardsForCourse(slug).catch(() => ({ entries: [] as DictionaryEntry[], title: slug, downloaded: false, offlineBlocked: false }));
      cachedEntries = indexEntries(res.entries);
      return cachedEntries;
    }
    const { items } = await listCourses().catch(() => ({ items: [] as CourseMeta[] }));
    const downloaded = items.filter((c) => c.downloaded);
    const results = await Promise.all(
      downloaded.map((c) => getDictionaryCardsForCourse(c.slug).catch(() => null))
    );
    cachedEntries = indexEntries(results.flatMap((res) => res?.entries ?? []));
    return cachedEntries;
  };

  const runSearch = async () => {
    const raw = input.value.trim();
    if (!raw) {
      resultsBox.replaceChildren();
      return;
    }
    const entries = await ensureEntries();
    const nq = norm(raw);
    const hits: DictionaryEntry[] = [];
    for (const item of entries) {
      if (item.key.includes(nq)) {
        hits.push(item.entry);
        if (hits.length >= 5) break;
      }
    }

    if (!hits.length) {
      const msg = typeof navigator !== "undefined" && !navigator.onLine && !entries.length
        ? "Sin conexión: descarga el idioma para consultar offline."
        : "Sin coincidencias.";
      resultsBox.replaceChildren(h("p", { class: "muted", style: "margin:0;font-size:var(--fs-xs)" }, msg));
      return;
    }

    resultsBox.replaceChildren(
      ...hits.map((hit) =>
        h("div", {
          style: "padding:6px 8px;border-radius:var(--r-sm);background:var(--c-surface-alt, rgba(0,0,0,.04));font-size:var(--fs-xs)",
        },
          h("div", { style: "font-weight:600" }, hit.card.tgt?.[0] ?? ""),
          h("div", { class: "muted" }, (hit.card.src ?? []).join(", ")))
      )
    );
  };

  input.addEventListener("input", () => { void runSearch(); });

  return h("div", { class: "card stack", style: "gap:var(--sp-2);padding:var(--sp-3)" },
    h("div", { class: "row between", style: "align-items:center" },
      h("strong", { style: "font-size:var(--fs-xs);display:inline-flex;align-items:center;gap:6px" }, icon("book", 14), "Diccionario rápido"),
      h("a", { href: slug ? `#/diccionario/${slug}` : "#/diccionario", style: "font-size:var(--fs-xs)" }, "Abrir")),
    input,
    resultsBox);
}
