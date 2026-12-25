import type { View } from "./app";
import { h, icon, toast } from "./ui";
import {
  WIKI_CATEGORY_LABELS,
  type WikiCategory,
  type WikiEntry,
  type WikiIndexItem,
  type WikiReference,
} from "./wiki-types";
import {
  computeBacklinks,
  filterWikiItems,
  isSavedForOffline,
  listSavedOfflineSlugs,
  loadAllWikiEntries,
  loadWikiEntry,
  loadWikiIndex,
  parseInlineWikiLinks,
  removeEntriesFromOffline,
  resolveGroupedRelated,
  saveEntriesForOffline,
  sortWikiByUpdatedDesc,
} from "./wiki-store";

const ALPHABET = "ABCDEFGHIJKLMNÑOPQRSTUVWXYZ".split("");
const CATEGORIES: ("all" | WikiCategory)[] = [
  "all",
  "languages",
  "concepts",
  "territories",
  "articles",
];

function categoryLabel(cat: WikiCategory): string {
  return WIKI_CATEGORY_LABELS[cat] ?? cat;
}

function renderInlineNodes(text: string, titleBySlug: Map<string, string>): (Node | string)[] {
  return parseInlineWikiLinks(text).map((seg) => {
    if (seg.type === "text") return seg.value;
    const resolvedTitle = titleBySlug.get(seg.slug);
    const label = seg.label ?? resolvedTitle ?? seg.slug;
    if (resolvedTitle || seg.label) {
      return h(
        "a",
        {
          href: `#/wiki/${encodeURIComponent(seg.slug)}`,
          class: "wiki-inline-link",
          title: resolvedTitle ? `${resolvedTitle} (ficha wiki)` : `Ficha: ${seg.slug}`,
        },
        label
      );
    }
    return h(
      "a",
      {
        href: `#/wiki/${encodeURIComponent(seg.slug)}`,
        class: "wiki-inline-link is-draft",
        title: "Ficha pendiente o borrador",
      },
      `${label} (borrador)`
    );
  });
}

function formatRef(ref: WikiReference): HTMLElement {
  const parts: (Node | string)[] = [
    h("strong", null, ref.authors),
    ` (${ref.year}). `,
    h("em", null, ref.title),
  ];
  if (ref.kind === "web" && ref.url) {
    parts.push(". Disponible en: ");
    parts.push(
      h(
        "a",
        { href: ref.url, target: "_blank", rel: "noopener noreferrer", class: "wiki-ext-link" },
        ref.url
      )
    );
    if (ref.accessedAt) parts.push(` [Consultado: ${ref.accessedAt}]`);
  } else if (ref.accessedAt) {
    parts.push(` [Consultado: ${ref.accessedAt}]`);
  }
  return h("li", { class: "wiki-ref-item" }, ...parts);
}

export async function wikiHomeView(): Promise<View> {
  const allItems = await loadWikiIndex();
  const sortedRecent = sortWikiByUpdatedDesc(allItems);
  const featured = sortedRecent[0];
  let savedSlugs = new Set(await listSavedOfflineSlugs());
  const selectedSlugs = new Set<string>();

  let query = "";
  let category: "all" | WikiCategory = "all";
  let letter = "";
  let multiSelect = false;

  const searchInput = h("input", {
    type: "search",
    class: "input",
    placeholder: "Buscar por título, etiqueta, autor o resumen…",
    "aria-label": "Buscar en la wiki y bitácora lingüística",
    onInput: (e: Event) => {
      query = (e.target as HTMLInputElement).value;
      updateResults();
    },
  });

  const filterBar = h("div", { class: "wiki-filters", role: "group", "aria-label": "Filtrar por categoría" });
  const alphaBar = h("div", { class: "wiki-alpha", role: "group", "aria-label": "Índice alfabético A-Z" });
  const batchBar = h("div", { class: "wiki-batch-bar", role: "region", "aria-label": "Selección y descarga para lectura posterior" });
  const resultsList = h("div", { class: "stack" });
  const alphaGroupedList = h("div", { class: "stack" });

  async function toggleSingleOffline(slug: string) {
    const key = slug.toLowerCase();
    if (savedSlugs.has(key)) {
      savedSlugs = new Set(await removeEntriesFromOffline([key]));
      toast("Quitada de lectura posterior y eliminada del caché");
    } else {
      savedSlugs = new Set(await saveEntriesForOffline([key]));
      toast("Ficha descargada para lectura posterior");
    }
    updateResults();
  }

  async function applyBatchDownload() {
    if (!selectedSlugs.size) return;
    savedSlugs = new Set(await saveEntriesForOffline([...selectedSlugs]));
    toast("Fichas seleccionadas descargadas para lectura posterior");
    updateResults();
  }

  async function applyBatchRemove() {
    if (!selectedSlugs.size) return;
    savedSlugs = new Set(await removeEntriesFromOffline([...selectedSlugs]));
    toast("Fichas seleccionadas quitadas y eliminadas del caché");
    updateResults();
  }

  function redrawBatchBar(visibleItems: WikiIndexItem[]) {
    const toggleModeBtn = h(
      "button",
      {
        type: "button",
        class: "btn sm " + (multiSelect ? "btn-primary" : "btn-secondary"),
        onClick: () => {
          multiSelect = !multiSelect;
          if (!multiSelect) selectedSlugs.clear();
          updateResults();
        },
      },
      multiSelect ? "Salir de selección múltiple" : "Selección múltiple"
    );

    if (!multiSelect) {
      batchBar.replaceChildren(
        toggleModeBtn,
        h("span", { class: "muted", style: "font-size:var(--fs-xs)" }, `${savedSlugs.size} guardada(s) para lectura posterior`)
      );
      return;
    }

    const selectVisibleBtn = h(
      "button",
      {
        type: "button",
        class: "btn btn-ghost sm",
        onClick: () => {
          for (const it of visibleItems) selectedSlugs.add(it.slug.toLowerCase());
          updateResults();
        },
      },
      `Seleccionar visibles (${visibleItems.length})`
    );

    const clearSelBtn = h(
      "button",
      {
        type: "button",
        class: "btn btn-ghost sm",
        disabled: selectedSlugs.size === 0,
        onClick: () => {
          selectedSlugs.clear();
          updateResults();
        },
      },
      "Limpiar selección"
    );

    const dlBtn = h(
      "button",
      {
        type: "button",
        class: "btn btn-primary sm",
        disabled: selectedSlugs.size === 0,
        onClick: () => void applyBatchDownload(),
      },
      icon("down", 14),
      `Guardar seleccionadas (${selectedSlugs.size})`
    );

    const rmBtn = h(
      "button",
      {
        type: "button",
        class: "btn btn-danger sm",
        disabled: selectedSlugs.size === 0,
        onClick: () => void applyBatchRemove(),
      },
      icon("x", 14),
      `Desmarcar y borrar (${selectedSlugs.size})`
    );

    batchBar.replaceChildren(toggleModeBtn, selectVisibleBtn, clearSelBtn, dlBtn, rmBtn);
  }

  function redrawControls() {
    filterBar.replaceChildren(
      ...CATEGORIES.map((cat) => {
        const active = category === cat;
        return h(
          "button",
          {
            type: "button",
            class: "btn sm " + (active ? "btn-primary" : "btn-secondary"),
            "aria-pressed": String(active),
            onClick: () => {
              category = cat;
              updateResults();
            },
          },
          cat === "all" ? "Todas" : categoryLabel(cat)
        );
      })
    );

    alphaBar.replaceChildren(
      h(
        "button",
        {
          type: "button",
          class: "wiki-alpha-btn" + (letter === "" ? " is-active" : ""),
          "aria-pressed": String(letter === ""),
          onClick: () => {
            letter = "";
            updateResults();
          },
        },
        "A–Z"
      ),
      ...ALPHABET.map((ch) =>
        h(
          "button",
          {
            type: "button",
            class: "wiki-alpha-btn" + (letter === ch ? " is-active" : ""),
            "aria-pressed": String(letter === ch),
            onClick: () => {
              letter = letter === ch ? "" : ch;
              updateResults();
            },
          },
          ch
        )
      )
    );
  }

  function renderEntryCard(item: WikiIndexItem): HTMLElement {
    const key = item.slug.toLowerCase();
    const isSaved = savedSlugs.has(key);
    const isChecked = selectedSlugs.has(key);

    const checkbox = multiSelect
      ? h("input", {
          type: "checkbox",
          checked: isChecked,
          "aria-label": `Seleccionar ${item.title}`,
          onChange: (e: Event) => {
            if ((e.target as HTMLInputElement).checked) selectedSlugs.add(key);
            else selectedSlugs.delete(key);
            updateResults();
          },
        })
      : null;

    const offlineBtn = h(
      "button",
      {
        type: "button",
        class: "btn sm " + (isSaved ? "btn-secondary" : "btn-ghost"),
        "aria-pressed": String(isSaved),
        onClick: () => void toggleSingleOffline(key),
      },
      icon(isSaved ? "check" : "down", 14),
      isSaved ? "Guardada · Quitar" : "Lectura posterior"
    );

    return h(
      "article",
      { class: "card wiki-item-card" },
      h(
        "div",
        { class: "row between", style: "gap:var(--sp-2);flex-wrap:wrap;align-items:center" },
        h(
          "div",
          { class: "row", style: "gap:var(--sp-2);align-items:center" },
          checkbox,
          h("span", { class: "chip-s" }, categoryLabel(item.category)),
          isSaved ? h("span", { class: "chip-s acc" }, "Lectura posterior") : null
        ),
        h(
          "div",
          { class: "row", style: "gap:var(--sp-2);align-items:center" },
          h("span", { class: "muted", style: "font-size:var(--fs-xs)" }, `Actualizado: ${item.updatedAt}`),
          offlineBtn
        )
      ),
      h(
        "h3",
        { class: "wiki-item-title" },
        h("a", { href: `#/wiki/${encodeURIComponent(item.slug)}` }, item.title)
      ),
      h("p", { class: "muted", style: "margin:0;font-size:var(--fs-sm)" }, item.summary),
      h(
        "div",
        { class: "wiki-meta-line" },
        h("span", null, `Por ${item.author}`),
        h("span", null, `Publicado: ${item.publishedAt}`),
        ...item.tags.slice(0, 4).map((t) => h("span", { class: "wiki-tag" }, `#${t}`))
      )
    );
  }

  function buildAlphaGroupedList() {
    const byFirstLetter = new Map<string, WikiIndexItem[]>();
    for (const item of [...allItems].sort((a, b) => a.title.localeCompare(b.title, "es"))) {
      const ch =
        (item.title.trim()[0] ?? "#")
          .normalize("NFD")
          .replace(/[\u0300-\u036f]/g, "")
          .toUpperCase() || "#";
      const list = byFirstLetter.get(ch) ?? [];
      list.push(item);
      byFirstLetter.set(ch, list);
    }

    alphaGroupedList.replaceChildren(
      ...[...byFirstLetter.entries()].map(([ch, list]) =>
        h(
          "div",
          { class: "wiki-az-group" },
          h("strong", { class: "wiki-az-letter" }, ch),
          h(
            "div",
            { class: "wiki-az-links" },
            ...list.map((it) =>
              h("a", { href: `#/wiki/${encodeURIComponent(it.slug)}`, class: "wiki-az-link" }, it.title)
            )
          )
        )
      )
    );
  }

  function updateResults() {
    redrawControls();
    const filtered = filterWikiItems(allItems, { query, category, letter });
    redrawBatchBar(filtered);

    if (!filtered.length) {
      resultsList.replaceChildren(
        h(
          "div",
          { class: "banner" },
          "No hay fichas que coincidan con el filtro actual. ",
          h(
            "button",
            {
              type: "button",
              class: "btn btn-ghost sm",
              onClick: () => {
                query = "";
                category = "all";
                letter = "";
                searchInput.value = "";
                updateResults();
              },
            },
            "Limpiar filtros"
          )
        )
      );
    } else {
      resultsList.replaceChildren(...filtered.map(renderEntryCard));
    }
  }

  buildAlphaGroupedList();
  updateResults();

  const featuredBox = featured
    ? h(
        "section",
        { class: "card wiki-featured", "aria-label": "Entrada destacada más reciente" },
        h(
          "div",
          { class: "row between", style: "gap:var(--sp-2);flex-wrap:wrap" },
          h("span", { class: "chip-s acc" }, `Destacado · ${categoryLabel(featured.category)}`),
          h("span", { class: "muted", style: "font-size:var(--fs-xs)" }, `Publicado ${featured.publishedAt} · Actualizado ${featured.updatedAt}`)
        ),
        h("h2", { class: "wiki-featured-title" }, featured.title),
        featured.subtitle ? h("p", { class: "muted wiki-subtitle" }, featured.subtitle) : null,
        h("p", { style: "margin:0" }, featured.summary),
        h(
          "div",
          { class: "wiki-meta-line" },
          h("span", null, `Autoría: ${featured.author}`),
          ...featured.tags.map((t) => h("span", { class: "wiki-tag" }, `#${t}`))
        ),
        h(
          "div",
          { class: "row", style: "margin-top:var(--sp-2)" },
          h("a", { href: `#/wiki/${encodeURIComponent(featured.slug)}`, class: "btn btn-primary" }, icon("book", 16), "Leer ficha completa")
        )
      )
    : h("div", { class: "banner" }, "Aún no hay fichas publicadas en la wiki.");

  const recentSection = h(
    "section",
    { class: "card stack", "aria-label": "Actualizados recientemente" },
    h("h2", { class: "h2", style: "margin:0" }, "Actualizados recientemente"),
    ...sortedRecent.slice(0, 5).map((item) =>
      h(
        "div",
        { class: "wiki-recent-row" },
        h("a", { href: `#/wiki/${encodeURIComponent(item.slug)}`, class: "wiki-recent-link" }, item.title),
        h("span", { class: "muted", style: "font-size:var(--fs-xs)" }, `${categoryLabel(item.category)} · ${item.updatedAt}`)
      )
    )
  );

  const azSection = h(
    "section",
    { class: "card stack", "aria-label": "Índice alfabético A-Z" },
    h("h2", { class: "h2", style: "margin:0" }, "Índice alfabético (A–Z)"),
    alphaGroupedList
  );

  const el = h(
    "div",
    { class: "stack" },
    featuredBox,
    h(
      "section",
      { class: "card stack", "aria-label": "Exploración de fichas" },
      h("h2", { class: "h2", style: "margin:0" }, "Explorar fichas"),
      searchInput,
      filterBar,
      alphaBar,
      batchBar,
      resultsList
    ),
    recentSection,
    azSection
  );

  const info = h(
    "div",
    { class: "stack" },
    h("div", { class: "h2", style: "margin:0" }, "Wiki y Bitácora"),
    h(
      "p",
      { class: "muted", style: "margin:0;font-size:var(--fs-sm)" },
      "Lectura desde internet por defecto; marcá fichas para lectura posterior o desmarcalas para borrarlas del caché local."
    ),
    h(
      "div",
      { class: "stats" },
      h("div", { class: "stat" }, h("b", null, String(allItems.length)), h("span", null, "Fichas")),
      h("div", { class: "stat" }, h("b", null, String(savedSlugs.size)), h("span", null, "Guardadas"))
    )
  );

  return { title: "Wiki Lingüística", el, info, back: "/" };
}

export async function wikiEntryView(slug: string): Promise<View> {
  const entry: WikiEntry | undefined = await loadWikiEntry(slug);
  if (!entry) {
    return {
      title: "Ficha no encontrada",
      back: "/wiki",
      el: h(
        "div",
        { class: "card stack" },
        h("div", { class: "banner err", role: "alert" }, `No se encontró la ficha «${slug}».`),
        h("a", { href: "#/wiki", class: "btn btn-secondary" }, "Volver a Wiki Lingüística")
      ),
    };
  }

  let saved = await isSavedForOffline(entry.slug);
  const allEntries = await loadAllWikiEntries();
  const titleBySlug = new Map<string, string>();
  for (const e of allEntries) titleBySlug.set(e.slug.toLowerCase(), e.title);

  const grouped = resolveGroupedRelated(entry, allEntries);
  const backlinks = computeBacklinks(entry.slug, allEntries);

  const offlineBtn = h(
    "button",
    {
      type: "button",
      class: "btn sm " + (saved ? "btn-secondary" : "btn-primary"),
      "aria-pressed": String(saved),
      onClick: async () => {
        if (saved) {
          await removeEntriesFromOffline([entry.slug]);
          saved = false;
          toast("Quitada de lectura posterior y eliminada del caché");
        } else {
          await saveEntriesForOffline([entry.slug]);
          saved = true;
          toast("Ficha descargada para lectura posterior");
        }
        offlineBtn.className = "btn sm " + (saved ? "btn-secondary" : "btn-primary");
        offlineBtn.setAttribute("aria-pressed", String(saved));
        offlineBtn.replaceChildren(
          icon(saved ? "check" : "down", 14),
          saved ? "Guardada · Quitar" : "Guardar para lectura posterior"
        );
      },
    },
    icon(saved ? "check" : "down", 14),
    saved ? "Guardada · Quitar" : "Guardar para lectura posterior"
  );

  const toc =
    entry.sections.length >= 2
      ? h(
          "nav",
          { class: "card wiki-toc", "aria-label": "Tabla de contenidos" },
          h("strong", { style: "display:block;margin-bottom:var(--sp-2)" }, "Contenido de la ficha"),
          h(
            "ol",
            { class: "wiki-toc-list" },
            ...entry.sections.map((sec) =>
              h("li", null, h("button", {
                type: "button",
                class: "wiki-toc-link",
                onClick: () => document.getElementById(sec.id)?.scrollIntoView({ behavior: "smooth", block: "start" }),
              }, sec.heading))
            )
          )
        )
      : null;

  const bodySections = entry.sections.map((sec) =>
    h(
      "section",
      { id: sec.id, class: "wiki-section" },
      h("h2", { class: "h2" }, sec.heading),
      ...sec.body.map((para) => h("p", { class: "wiki-para" }, ...renderInlineNodes(para, titleBySlug)))
    )
  );

  const relatedGroups: { key: keyof typeof grouped; heading: string }[] = [
    { key: "languages", heading: "Lenguas" },
    { key: "territories", heading: "Etnias / Territorios" },
    { key: "concepts", heading: "Conceptos lingüísticos" },
    { key: "articles", heading: "Artículos y novedades" },
  ];

  const relatedCard = h(
    "section",
    { class: "card stack", "aria-label": "Relacionados y backlinks" },
    h("h2", { class: "h2", style: "margin:0" }, "Relacionados"),
    ...relatedGroups
      .filter((g) => grouped[g.key].length > 0)
      .map((g) =>
        h(
          "div",
          { class: "wiki-rel-group" },
          h("strong", { class: "wiki-rel-heading" }, g.heading),
          h(
            "div",
            { class: "wiki-rel-chips" },
            ...grouped[g.key].map((item) =>
              h("a", { href: `#/wiki/${encodeURIComponent(item.slug)}`, class: "chip" }, item.title)
            )
          )
        )
      ),
    h(
      "div",
      { class: "wiki-rel-group" },
      h("strong", { class: "wiki-rel-heading" }, "Backlinks (citado desde)"),
      backlinks.length
        ? h(
            "div",
            { class: "wiki-rel-chips" },
            ...backlinks.map((b) =>
              h("a", { href: `#/wiki/${encodeURIComponent(b.slug)}`, class: "chip" }, b.title)
            )
          )
        : h("p", { class: "muted", style: "margin:0;font-size:var(--fs-sm)" }, "Ninguna otra ficha enlaza directamente aquí todavía.")
    )
  );

  const recommendedCard =
    entry.recommendedResources && entry.recommendedResources.length
      ? h(
          "section",
          { class: "card stack", "aria-label": "Cursos y recursos recomendados" },
          h("h2", { class: "h2", style: "margin:0" }, "Cursos y recursos recomendados"),
          ...entry.recommendedResources.map((res) => {
            const isExternal = /^https?:\/\//i.test(res.href);
            return h(
              "div",
              { class: "wiki-res-item" },
              h(
                "div",
                { class: "row between", style: "gap:var(--sp-2);flex-wrap:wrap" },
                h(
                  "a",
                  {
                    href: res.href,
                    class: "wiki-res-title",
                    ...(isExternal ? { target: "_blank", rel: "noopener noreferrer" } : {}),
                  },
                  res.title
                ),
                res.levelOrAudience ? h("span", { class: "chip-s" }, res.levelOrAudience) : null
              ),
              h("p", { class: "muted", style: "margin:var(--sp-1) 0 0;font-size:var(--fs-sm)" }, res.description)
            );
          })
        )
      : null;

  const refsCard = h(
    "section",
    { class: "card stack", "aria-label": "Referencias y fuentes" },
    h("h2", { class: "h2", style: "margin:0" }, "Referencias y fuentes"),
    entry.references.length
      ? h("ol", { class: "wiki-refs-list" }, ...entry.references.map(formatRef))
      : h("p", { class: "muted", style: "margin:0;font-size:var(--fs-sm)" }, "Sin referencias registradas.")
  );

  const el = h(
    "div",
    { class: "stack" },
    h(
      "article",
      { class: "card stack" },
      h(
        "div",
        { class: "row between", style: "gap:var(--sp-2);flex-wrap:wrap;align-items:center" },
        h("span", { class: "chip-s acc" }, categoryLabel(entry.category)),
        h(
          "div",
          { class: "row", style: "gap:var(--sp-2);flex-wrap:wrap" },
          offlineBtn,
          h("a", { href: "#/wiki", class: "btn btn-ghost sm" }, "← Todas las fichas")
        )
      ),
      h("h2", { class: "wiki-article-title" }, entry.title),
      entry.subtitle ? h("p", { class: "muted wiki-subtitle" }, entry.subtitle) : null,
      h("p", { class: "wiki-lead" }, entry.summary),
      h(
        "div",
        { class: "wiki-editorial-meta" },
        h("div", null, h("strong", null, "Autoría principal: "), h("span", null, entry.author)),
        entry.collaborators.length
          ? h(
              "div",
              null,
              h("strong", null, "Colaboradores: "),
              h("span", null, entry.collaborators.map((c) => `${c.name} (${c.role})`).join(" · "))
            )
          : null,
        h(
          "div",
          null,
          h("strong", null, "Publicado: "),
          h("span", null, entry.publishedAt),
          " · ",
          h("strong", null, "Actualizado: "),
          h("span", null, entry.updatedAt)
        ),
        entry.tags.length
          ? h("div", { class: "wiki-meta-line" }, ...entry.tags.map((t) => h("span", { class: "wiki-tag" }, `#${t}`)))
          : null
      ),
      toc,
      ...bodySections
    ),
    relatedCard,
    recommendedCard,
    refsCard
  );

  const info = h(
    "div",
    { class: "stack" },
    h("div", { class: "h2", style: "margin:0" }, "Conexiones"),
    h(
      "p",
      { class: "muted", style: "margin:0;font-size:var(--fs-sm)" },
      `Esta ficha recibe ${backlinks.length} enlace(s) entrante(s) desde otras entradas.`
    ),
    h("a", { href: "#/wiki", class: "btn btn-secondary sm" }, icon("list", 15), "Índice de la wiki")
  );

  return { title: entry.title, el, info, back: "/wiki" };
}