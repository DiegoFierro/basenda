import { app, cap, go, langName, type View } from "./app";
import {
  downloadCourse,
  enrollCourseForActiveProfile,
  getActiveProfileEnrolledSlugs,
  getDecks,
  getSrs,
  listCourses,
  removeCourse,
  resetCourse,
} from "./store";
import { h, icon, norm, plural, toast } from "./ui";
import { isDue } from "./srs";
import type { CourseMeta } from "./types";
import { isUserSignedIn } from "./gdrive";
import { loadWikiIndex, sortWikiByUpdatedDesc } from "./wiki-store";
import { WIKI_CATEGORY_LABELS } from "./wiki-types";
import { basenjiLogoSvg, langFlag } from "./flags";
import { confirmDialog, promptDialog } from "./dialogs";


const CUSTOM_FLAGS_KEY = "basenda:custom_flags:v1";

function loadCustomFlags(): Record<string, string> {
  try {
    const raw = localStorage.getItem(CUSTOM_FLAGS_KEY);
    return raw ? (JSON.parse(raw) as Record<string, string>) : {};
  } catch {
    return {};
  }
}

function saveCustomFlag(slug: string, value: string): void {
  try {
    const map = loadCustomFlags();
    const clean = value.trim();
    if (!clean) delete map[slug];
    else map[slug] = clean;
    localStorage.setItem(CUSTOM_FLAGS_KEY, JSON.stringify(map));
  } catch {
    // sin almacenamiento
  }
}

export function getCourseFlag(slug: string, targetLang: string): string {
  const custom = loadCustomFlags()[slug];
  return custom || langFlag(slug, targetLang);
}

let query = "";
export const courseName = (c: { target_lang: string; title?: string }) =>
  cap(langName(c.target_lang) === c.target_lang ? c.title ?? c.target_lang : langName(c.target_lang));

export interface Summary { learned: number; total: number; due: number; decksDone: number; decks: number }
export async function summaryOf(c: CourseMeta): Promise<Summary> {
  const [srs, decks] = await Promise.all([getSrs(c.slug), getDecks(c.slug)]);
  const now = Date.now();
  let due = 0;
  srs.forEach((s) => { if (isDue(s, now)) due++; });
  let decksDone = 0;
  decks.forEach((d) => { if (d.completed) decksDone++; });
  return {
    learned: srs.size,
    total: c.card_count,
    due,
    decksDone,
    decks: c.deck_count,
  };
}

export async function renderList(host: HTMLElement, current?: string) {
  const signedIn = isUserSignedIn();
  const [{ items }, enrolled] = await Promise.all([
    listCourses(),
    signedIn ? getActiveProfileEnrolledSlugs() : Promise.resolve(new Set<string>()),
  ]);
  const mine = signedIn ? items.filter((c) => c.downloaded && enrolled.has(c.slug)) : [];
  const mineSlugs = new Set(mine.map((m) => m.slug));
  const storeCount = items.filter((c) => !mineSlugs.has(c.slug)).length;

  const head = h("div", { class: "list-head row between", style: "align-items:center" },
    h("h2", null, "Mis cursos"),
    signedIn
      ? h("a", { class: "btn btn-secondary sm mobile-only-btn", href: "#/store" }, icon("down", 14), `Store (${storeCount})`)
      : null,
    h("button", {
      class: "iconbtn mobile-only-btn",
      type: "button",
      "aria-label": "Cerrar cursos",
      title: "Cerrar",
      onClick: () => window.dispatchEvent(new CustomEvent("basenda:close-drawer")),
    }, icon("x", 20))
  );

  const body = h("div", { role: "region", "aria-label": "Mis cursos" });

  if (!signedIn) {
    body.append(
      h("div", { class: "empty" },
        h("strong", null, "Sin sesión iniciada"),
        h("span", null, "Usa el botón de arriba para iniciar sesión en una cuenta o explora los cursos desde Store.")
      )
    );
    host.replaceChildren(head, body);
    return;
  }

  const summaries = await Promise.all(mine.map((c) => summaryOf(c)));
  const rowsData = mine.map((c, i) => ({
    c,
    s: summaries[i],
    key: norm(courseName(c)),
  }));

  const search = h("input", {
    class: "input search",
    id: "course-search",
    type: "search",
    placeholder: "Buscar idioma  ( / )",
    "aria-label": "Buscar idioma",
    value: query,
    autocomplete: "off",
  }) as HTMLInputElement;

  const paintRows = () => {
    const q = norm(query.trim());
    const matches = rowsData.filter(({ c, key }) => !q || key.includes(q) || c.target_lang.includes(q));
    const nodes: HTMLElement[] = [];

    if (!mine.length) {
      nodes.push(
        h("div", { class: "empty" },
          h("strong", null, "Tu vista de cursos está libre"),
          h("span", null, "Aún no agregaste cursos a esta cuenta. En Store puedes descargar nuevos idiomas o comenzar uno de los que ya están descargados en el sistema."),
          h("a", { class: "btn btn-primary", href: "#/store" }, icon("down", 16), "Ir a Store")
        )
      );
    } else if (!matches.length) {
      nodes.push(h("p", { class: "muted" }, "Ningún curso coincide."));
    } else {
      for (const { c, s } of matches) {
        const outdated = c.latest !== undefined && c.latest > c.version;
        const flagVal = getCourseFlag(c.slug, c.target_lang);
        const moreBtn = h("button", {
          type: "button",
          class: "iconbtn course-more-btn",
          title: `Opciones de ${courseName(c)}`,
          "aria-label": `Opciones de ${courseName(c)}`,
          onClick: (ev: MouseEvent) => {
            ev.preventDefault();
            ev.stopPropagation();
            document.querySelectorAll(".course-menu").forEach((m) => m.remove());
            const rect = (ev.currentTarget as HTMLElement).getBoundingClientRect();
            const menu = h("div", { class: "course-menu", role: "menu" },
              h("button", {
                type: "button",
                class: "course-menu-item",
                role: "menuitem",
                onClick: () => { menu.remove(); go(`#/estadisticas`); },
              }, icon("chart", 15), h("span", null, "Ver estadísticas")),
              h("button", {
                type: "button",
                class: "course-menu-item",
                role: "menuitem",
                onClick: async () => {
                  menu.remove();
                  const next = await promptDialog(
                    `Emoji o texto de bandera para ${courseName(c)} (deja vacío para restaurar la original):`,
                    { value: flagVal, maxLength: 16, ok: "Guardar" }
                  );
                  if (next === null) return;
                  saveCustomFlag(c.slug, next);
                  toast(next.trim() ? `Bandera actualizada para ${courseName(c)}` : `Bandera restaurada para ${courseName(c)}`);
                  void renderList(host, current);
                },
              }, icon("settings", 15), h("span", null, "Cambiar bandera")),
              h("div", { class: "course-menu-sep" }),
              h("button", {
                type: "button",
                class: "course-menu-item",
                role: "menuitem",
                onClick: async () => {
                  menu.remove();
                  const ok = await confirmDialog(`¿Resetear todo el progreso de ${courseName(c)}?`, { ok: "Resetear", danger: true });
                  if (!ok) return;
                  await resetCourse(c.slug);
                  toast(`Progreso de ${courseName(c)} reseteado`);
                  await renderList(host, current);
                  app.rerender();
                },
              }, icon("refresh", 15), h("span", null, "Resetear progreso")),
              h("button", {
                type: "button",
                class: "course-menu-item is-danger",
                role: "menuitem",
                onClick: async () => {
                  menu.remove();
                  const ok = await confirmDialog(`¿Eliminar ${courseName(c)} de tu dispositivo?`, { ok: "Eliminar", danger: true });
                  if (!ok) return;
                  await removeCourse(c.slug);
                  toast(`Curso ${courseName(c)} eliminado`);
                  await renderList(host, current);
                  app.rerender();
                },
              }, icon("x", 15), h("span", null, "Eliminar curso"))
            );
            menu.style.top = `${Math.min(rect.bottom + 6, window.innerHeight - 220)}px`;
            menu.style.right = `${Math.max(12, window.innerWidth - rect.right)}px`;
            const close = (e: MouseEvent) => {
              if (!menu.contains(e.target as Node)) { menu.remove(); document.removeEventListener("click", close); }
            };
            setTimeout(() => document.addEventListener("click", close), 0);
            document.body.append(menu);
          },
        }, "⋮");

        nodes.push(
          h("div", { class: "deck deck-course" },
            h("a", {
              class: "deck-link",
              href: `#/c/${c.slug}`,
              "aria-current": c.slug === current ? "page" : null,
            },
              h("span", { class: "ico", "aria-hidden": "true" }, flagVal),
              h("span", { class: "body" },
                h("span", { class: "title" }, courseName(c)),
                progressBar(percent(s), `Progreso de ${courseName(c)}`),
                h("span", { class: "sub deck-stats" },
                  h("span", null, `${s.learned} de ${s.total} tarjetas`),
                  h("span", null, `${s.decksDone} de ${s.decks} mazos`))
              )
            ),
            s.due ? h("span", { class: "badge" }, String(s.due), h("span", { class: "sr-only" }, " para repasar")) : null,
            moreBtn
          )
        );
        if (outdated) nodes.push(updateRow(c, host, current));
      }
    }
    body.replaceChildren(...nodes);
  };

  search.addEventListener("input", () => {
    query = search.value;
    paintRows();
  });

  paintRows();
  host.replaceChildren(head, search, body);
}

function updateRow(c: CourseMeta, host: HTMLElement, current?: string) {
  const msg = h("span", { role: "status" }, "Hay una versión nueva de este curso.");
  const btn = h("button", { class: "btn btn-secondary sm", type: "button", "aria-label": `Actualizar ${courseName(c)}` }, icon("down", 16), "Actualizar");
  btn.addEventListener("click", async () => {
    btn.disabled = true;
    try {
      await downloadCourse(c.slug, (d, t) => { msg.textContent = `Actualizando ${d} de ${t}…`; });
      toast("Curso actualizado; tu progreso se conserva");
      await renderList(host, current);
      app.rerender();
    } catch {
      msg.textContent = "No se pudo actualizar. Revisa tu conexión.";
      btn.disabled = false;
    }
  });
  return h("div", { class: "banner row between", style: "margin:0 0 var(--sp-2)" }, msg, btn);
}

const endonymCache = new Map<string, string | null>();
/** Nombre del idioma en su propia lengua, si el navegador lo conoce y difiere del español. */
function endonym(code: string, name: string): string | null {
  const key = `${code}|${name}`;
  if (endonymCache.has(key)) return endonymCache.get(key)!;
  let result: string | null = null;
  try {
    if (Intl.DisplayNames.supportedLocalesOf([code]).length) {
      const own = new Intl.DisplayNames([code], { type: "language", fallback: "none" }).of(code);
      if (own && norm(own) !== norm(name)) {
        // Solo estas escrituras llevan mayúscula inicial (en georgiano, p. ej., la deformaría).
        result = /^[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}]/u.test(own)
          ? own.charAt(0).toLocaleUpperCase(code) + own.slice(1)
          : own;
      }
    }
  } catch {
    result = null;
  }
  endonymCache.set(key, result);
  return result;
}

const percent = (s: Summary) => (s.total ? Math.min(100, Math.round((s.learned / s.total) * 100)) : 0);

function progressBar(pct: number, label: string) {
  return h("div", { class: "progress", role: "progressbar", "aria-valuemin": 0, "aria-valuemax": 100, "aria-valuenow": pct, "aria-label": label },
    h("i", { style: `width:${pct}%` }));
}

function cardHead(c: CourseMeta) {
  const name = courseName(c);
  const own = endonym(c.target_lang, name);
  return h("div", { class: "store-card-top" },
    h("span", { class: "store-card-flag", "aria-hidden": "true" }, getCourseFlag(c.slug, c.target_lang)),
    h("div", { class: "store-card-names" },
      h("h4", { class: "store-card-name" }, name),
      own ? h("span", { class: "store-card-own", lang: c.target_lang }, own) : null));
}

function exploreRow(
  c: CourseMeta,
  host: HTMLElement,
  current: string | undefined,
  offline: boolean,
  signedIn: boolean,
  summary: Summary | undefined
) {
  const name = courseName(c);

  if (c.under_construction) {
    return h("a", { class: "store-soon", href: `#/c/${c.slug}`, "aria-label": `${name}: Curso en construcción` },
      h("span", { class: "store-soon-flag", "aria-hidden": "true" }, getCourseFlag(c.slug, c.target_lang)),
      h("span", null, name));
  }

  const meta = `${plural(c.card_count, "tarjeta", "tarjetas")} · ${plural(c.deck_count, "mazo", "mazos")}`;
  const status = h("span", { class: "store-card-meta", role: "status" }, meta);
  const card = (action: HTMLElement, extra: HTMLElement | null = null, mod = "") =>
    h("article", { class: `store-card ${mod}` },
      cardHead(c),
      extra,
      h("div", { class: "store-card-footer" }, status, action));

  if (c.downloaded) {
    if (!signedIn) {
      return card(h("button", {
        class: "btn btn-secondary sm store-card-act",
        type: "button",
        "aria-label": `Iniciar sesión para estudiar ${name}`,
        onClick: () => window.dispatchEvent(new CustomEvent("basenda:open-profiles")),
      }, "Iniciar sesión"));
    }

    if (summary) {
      const pct = percent(summary);
      status.textContent = `${summary.learned} de ${summary.total} tarjetas`;
      return card(
        h("a", { class: "btn btn-primary sm store-card-act", href: `#/c/${c.slug}`, "aria-label": `Continuar ${name}` }, "Continuar"),
        h("div", { class: "store-card-progress" }, progressBar(pct, `Progreso de ${name}`), h("span", null, `${pct} %`)),
        "is-mine");
    }

    return card(h("button", {
      class: "btn btn-primary sm store-card-act",
      type: "button",
      "aria-label": `Comenzar estudio de ${name}`,
      onClick: () => {
        enrollCourseForActiveProfile(c.slug);
        toast(`«${name}» agregado a Mis cursos`);
        app.refreshList();
        go(`/c/${c.slug}`);
      },
    }, "Comenzar"));
  }

  const btn = h("button", {
    class: "btn btn-secondary sm store-card-act",
    type: "button",
    disabled: offline,
    "aria-label": `Descargar curso de ${name}`,
  }, icon("down", 16), "Descargar");
  btn.addEventListener("click", async () => {
    if (!isUserSignedIn()) {
      toast("Inicia sesión en una cuenta para descargar y estudiar cursos");
      window.dispatchEvent(new CustomEvent("basenda:open-profiles"));
      return;
    }
    btn.disabled = true;
    try {
      await downloadCourse(c.slug, (d, t) => { status.textContent = `Descargando ${d} de ${t}…`; });
      toast("Curso listo para usar sin conexión");
      query = "";
      await renderList(host, current);
      go(`/c/${c.slug}`);
    } catch {
      status.textContent = "No se pudo descargar. Revisa tu conexión.";
      btn.disabled = false;
      btn.replaceChildren(icon("down", 16), "Reintentar");
    }
  });
  return card(btn);
}

type StoreFilter = "all" | "local" | "remote" | "soon";

export async function storeView(): Promise<View> {
  const signedIn = isUserSignedIn();
  const [{ items, offline }, enrolled] = await Promise.all([
    listCourses(),
    signedIn ? getActiveProfileEnrolledSlugs() : Promise.resolve(new Set<string>()),
  ]);
  const enrolledCourses = items.filter((c) => c.downloaded && enrolled.has(c.slug));
  const enrolledSummaries = await Promise.all(enrolledCourses.map((c) => summaryOf(c)));
  const progress = new Map<string, Summary>();
  enrolledCourses.forEach((c, i) => progress.set(c.slug, enrolledSummaries[i]));
  const indexedItems = items
    .map((c) => {
      const name = courseName(c);
      return { c, name, key: `${norm(name)} ${c.target_lang} ${norm(endonym(c.target_lang, name) ?? "")}` };
    })
    .sort((a, b) => a.name.localeCompare(b.name, "es"));
  let storeQuery = "";
  let filter: StoreFilter = "all";
  const listHost = h("div", { class: "stack store-list" });
  const filterHost = h("div", { class: "store-filters", role: "group", "aria-label": "Filtrar cursos" });

  const groups: { id: Exclude<StoreFilter, "all">; chip: string; title: string; note?: string; has: (c: CourseMeta) => boolean }[] = [
    { id: "local", chip: "En este dispositivo", title: "En este dispositivo", note: "Puedes estudiarlos sin conexión.", has: (c) => !c.under_construction && !!c.downloaded },
    { id: "remote", chip: "Por descargar", title: "Disponibles para descargar", has: (c) => !c.under_construction && !c.downloaded },
    { id: "soon", chip: "En construcción", title: "En construcción", note: "Sus traducciones están en validación lingüística.", has: (c) => !!c.under_construction },
  ];

  const renderStore = () => {
    const q = norm(storeQuery.trim());
    const found = q ? indexedItems.filter((x) => x.key.includes(q)).map((x) => x.c) : indexedItems.map((x) => x.c);

    filterHost.replaceChildren(
      ...[{ id: "all" as StoreFilter, chip: "Todos", count: found.length },
        ...groups.map((g) => ({ id: g.id as StoreFilter, chip: g.chip, count: found.filter(g.has).length }))]
        .map((f) => h("button", {
          type: "button",
          class: "store-filter",
          "aria-pressed": String(filter === f.id),
          onClick: () => {
            filter = f.id;
            renderStore();
            (filterHost.querySelector('[aria-pressed="true"]') as HTMLElement | null)?.focus();
          },
        }, f.chip, h("span", null, String(f.count)))));

    const nodes: HTMLElement[] = [];
    if (offline) {
      nodes.push(h("div", { class: "banner err", role: "alert" }, "Sin conexión: solo puedes usar los cursos ya descargados en el sistema."));
    }
    let shown = 0;
    for (const g of groups) {
      const list = found.filter(g.has);
      if (!list.length || (filter !== "all" && filter !== g.id)) continue;
      shown += list.length;
      nodes.push(h("section", { class: "stack", style: "gap:var(--sp-3)" },
        h("div", null,
          h("h3", { class: "store-heading" }, g.title),
          g.note ? h("p", { class: "muted store-note" }, g.note) : null),
        h("div", { class: g.id === "soon" ? "store-soon-grid" : "store-card-grid" },
          ...list.map((c) => exploreRow(c, listHost, undefined, offline, signedIn, progress.get(c.slug))))));
    }
    if (!shown) {
      nodes.push(h("p", { class: "muted" }, q ? "Ningún idioma coincide." : "No hay cursos en esta vista."));
    }
    listHost.replaceChildren(...nodes);
  };

  const search = h("input", {
    class: "input",
    type: "search",
    placeholder: "Buscar idioma en Store…",
    "aria-label": "Buscar idioma en Store",
    autocomplete: "off",
  });
  search.addEventListener("input", () => {
    storeQuery = (search as HTMLInputElement).value;
    renderStore();
  });

  renderStore();
  return {
    title: "Store",
    back: "/",
    el: h("div", { class: "stack" },
      h("div", { class: "card course-hero" },
        h("h2", { class: "lang-title" }, "Store de cursos"),
        h("p", { class: "kicker" }, "Comienza un curso ya descargado en el sistema o descarga nuevos idiomas para estudiarlos sin conexión.")),
      search,
      filterHost,
      listHost),
  };
}

async function buildFeaturedWikiCard(): Promise<HTMLElement | null> {
  try {
    const idx = await loadWikiIndex();
    if (!idx.length) return null;
    const sorted = sortWikiByUpdatedDesc(idx);
    const dayIndex = Math.floor(Date.now() / 86_400_000) % sorted.length;
    const article = sorted[dayIndex] ?? sorted[0];
    return h("article", { class: "card stack", style: "gap:var(--sp-2)" },
      h("div", { class: "row", style: "justify-content:space-between;align-items:center;flex-wrap:wrap;gap:var(--sp-2)" },
        h("span", { class: "chip-s acc" }, `Wiki · ${WIKI_CATEGORY_LABELS[article.category] ?? article.category}`),
        h("a", { class: "btn btn-ghost sm", href: "#/wiki" }, "Explorar toda la Wiki")
      ),
      h("h3", { class: "h2", style: "margin:0" },
        h("a", { href: `#/wiki/${article.slug}`, style: "color:inherit;text-decoration:none" }, article.title)
      ),
      article.subtitle ? h("p", { class: "kicker", style: "margin:0" }, article.subtitle) : null,
      h("p", { class: "muted", style: "margin:0;font-size:var(--fs-sm);line-height:1.55" }, article.summary),
      h("div", { class: "row", style: "justify-content:space-between;align-items:center;margin-top:var(--sp-1)" },
        h("span", { class: "muted", style: "font-size:var(--fs-xs)" }, `Por ${article.author}`),
        h("a", { class: "btn btn-secondary sm", href: `#/wiki/${article.slug}` }, "Leer artículo")
      )
    );
  } catch {
    return null;
  }
}

function triggerTopLogin() {
  const topLoginBtn = document.querySelector(".header .profile-pill-btn") as HTMLElement | null;
  if (topLoginBtn) {
    topLoginBtn.click();
    return;
  }
  window.dispatchEvent(new CustomEvent("basenda:open-profiles"));
}

export async function homeView(): Promise<View> {
  const signedIn = isUserSignedIn();
  const { items } = await listCourses();
  const systemDownloaded = items.filter((c) => c.downloaded);
  const wikiCard = await buildFeaturedWikiCard();

  if (!signedIn) {
    let landingQuery = "";

    const welcomeBand = h("section", { class: "landing-band landing-band--hero" },
      h("div", { class: "landing-inner" },
        h("div", { class: "landing-hero-layout" },
          basenjiLogoSvg(),
          h("div", { class: "stack", style: "gap:var(--sp-3)" },
            h("span", { class: "chip-s acc", style: "align-self:flex-start" }, "Plataforma abierta de aprendizaje de idiomas"),
            h("h2", { class: "lang-title", style: "margin:0;font-size:clamp(1.9rem, 3.6vw, 2.8rem)" }, "Bienvenido a Basenda"),
            h("p", { class: "kicker", style: "margin:0;line-height:1.65;max-width:64ch;font-size:clamp(1rem, 1.3vw, 1.12rem)" },
              "Explora lenguas del mundo con mazos de 20 tarjetas con lecturas, ejercicios de audición y escritura, repaso espaciado y podcast independiente. Funciona incluso sin conexión."
            ),
            h("div", { class: "row landing-hero-actions", style: "gap:var(--sp-3);flex-wrap:wrap;margin-top:var(--sp-1)" },
              h("button", {
                type: "button",
                class: "btn btn-primary lg",
                onClick: (e: Event) => { e.preventDefault(); e.stopPropagation(); triggerTopLogin(); },
              }, "Crear cuenta o iniciar sesión"),
              h("button", {
                type: "button",
                class: "btn btn-secondary lg",
                onClick: () => document.getElementById("landing-catalog-box")?.scrollIntoView({ behavior: "smooth" }),
              }, "Ver idiomas disponibles")
            )
          )
        )
      )
    );

    const pillarsBand = h("section", { class: "landing-band landing-band--pillars" },
      h("div", { class: "landing-inner" },
        h("div", { class: "stack", style: "gap:var(--sp-1);max-width:62ch" },
          h("h3", { class: "h2", style: "margin:0;font-size:clamp(1.35rem, 2.2vw, 1.75rem)" }, "Aprende a tu ritmo, paso a paso"),
          h("p", { class: "muted", style: "margin:0;font-size:var(--fs-md);line-height:1.6" },
            "Cada curso está pensado para avanzar en sesiones breves y consolidar la memoria a largo plazo."
          )
        ),
        h("div", { class: "landing-grid-3" },
          h("div", { class: "landing-pillar" },
            h("strong", { style: "font-size:var(--fs-md)" }, "Mazos de 20 tarjetas"),
            h("span", { class: "muted", style: "font-size:var(--fs-sm);line-height:1.6" }, "Combina presentación, quiz, audición y escritura en bloques cortos y enfocados.")
          ),
          h("div", { class: "landing-pillar" },
            h("strong", { style: "font-size:var(--fs-md)" }, "Cursos y niveles MCER"),
            h("span", { class: "muted", style: "font-size:var(--fs-sm);line-height:1.6" }, "Progresión estructurada desde A1 hasta B2 con textos en contexto y exámenes por nivel.")
          ),
          h("div", { class: "landing-pillar" },
            h("strong", { style: "font-size:var(--fs-md)" }, "Repaso espaciado y offline"),
            h("span", { class: "muted", style: "font-size:var(--fs-sm);line-height:1.6" }, "Descarga tus cursos y estudia sin internet; cada cuenta guarda su propio historial.")
          )
        )
      )
    );

    const landingIndex = items.map((c) => ({
      c,
      name: courseName(c),
      key: `${norm(courseName(c))} ${c.target_lang.toLowerCase()}`,
    }));
    const langGridHost = h("div", { class: "lang-flag-grid" });
    const renderLanguageGrid = () => {
      const q = norm(landingQuery.trim());
      const filtered = q ? landingIndex.filter((x) => x.key.includes(q)) : landingIndex;
      if (!filtered.length) {
        langGridHost.replaceChildren(h("p", { class: "muted" }, "Ningún idioma coincide con tu búsqueda."));
        return;
      }
      langGridHost.replaceChildren(
        ...filtered.map(({ c, name }) =>
          h("button", {
            type: "button",
            class: "lang-flag-tile",
            onClick: () => {
              toast(`Inicia sesión para aprender ${name}`);
              triggerTopLogin();
            },
          },
            h("span", { class: "lang-flag-emoji", "aria-hidden": "true" }, langFlag(c.slug, c.target_lang)),
            h("span", { class: "lang-flag-label" }, name)
          )
        )
      );
    };

    const catalogSearch = h("input", {
      class: "input",
      type: "search",
      placeholder: "Buscar idioma…",
      "aria-label": "Buscar idioma",
      style: "max-width:420px",
      onInput: (e: Event) => {
        landingQuery = (e.target as HTMLInputElement).value;
        renderLanguageGrid();
      },
    });
    renderLanguageGrid();

    const languagesBand = h("section", { id: "landing-catalog-box", class: "landing-band landing-band--languages" },
      h("div", { class: "landing-inner" },
        h("div", { class: "row between", style: "align-items:flex-end;flex-wrap:wrap;gap:var(--sp-3)" },
          h("div", { class: "stack", style: "gap:var(--sp-1)" },
            h("h3", { class: "h2", style: "margin:0;font-size:clamp(1.35rem, 2.2vw, 1.75rem)" }, "Idiomas disponibles"),
            h("p", { class: "muted", style: "margin:0;font-size:var(--fs-sm)" }, "Selecciona cualquier idioma para crear tu cuenta y empezar a practicar.")
          ),
          catalogSearch
        ),
        langGridHost
      )
    );

    const productsBand = h("section", { id: "landing-products-box", class: "landing-band landing-band--wiki" },
      h("div", { class: "landing-inner landing-products-centered" },
        h("div", { class: "stack", style: "gap:var(--sp-2);max-width:62ch;margin:0 auto;text-align:center;align-items:center" },
          h("h3", { class: "h2", style: "margin:0;font-size:clamp(1.35rem, 2.2vw, 1.75rem)" }, "Productos de Basenda"),
          h("p", { class: "muted", style: "margin:0;font-size:var(--fs-md);line-height:1.6" },
            "Explora nuestras herramientas abiertas junto a los cursos de idiomas: Diccionario, Podcast independiente y Wiki lingüística."
          )
        ),
        h("div", { class: "landing-grid-3 landing-products-grid" },
          h("div", { class: "landing-pillar landing-product-card" },
            h("span", { class: "chip-s acc" }, "Producto · Léxico"),
            h("strong", { style: "font-size:var(--fs-lg)" }, "Diccionario de Basenda"),
            h("span", { class: "muted", style: "font-size:var(--fs-sm);line-height:1.6" },
              "Consulta vocabulario, traducciones y transcripción fonética en los distintos idiomas disponibles."
            ),
            h("div", { style: "margin-top:auto;padding-top:var(--sp-3)" },
              h("a", { class: "btn btn-primary sm", href: "#/diccionario" }, "Ir al Diccionario")
            )
          ),
          h("div", { class: "landing-pillar landing-product-card" },
            h("span", { class: "chip-s acc" }, "Producto · Audio"),
            h("strong", { style: "font-size:var(--fs-lg)" }, "Podcast de Basenda"),
            h("span", { class: "muted", style: "font-size:var(--fs-sm);line-height:1.6" },
              "Episodios y conversaciones en audio para entrenar el oído, conocer contextos y acompañar tu estudio diario."
            ),
            h("div", { style: "margin-top:auto;padding-top:var(--sp-3)" },
              h("a", { class: "btn btn-primary sm", href: "#/podcast" }, "Ir al Podcast")
            )
          ),
          h("div", { class: "landing-pillar landing-product-card" },
            h("span", { class: "chip-s ok" }, "Producto · Consulta"),
            h("strong", { style: "font-size:var(--fs-lg)" }, "Wiki de Basenda"),
            h("span", { class: "muted", style: "font-size:var(--fs-sm);line-height:1.6" },
              "Guías gramaticales, notas de lectura y referencias de consulta rápida para profundizar en cada lengua."
            ),
            h("div", { style: "margin-top:auto;padding-top:var(--sp-3)" },
              h("a", { class: "btn btn-secondary sm", href: "#/wiki" }, "Ir a la Wiki")
            )
          )
        ),
        h("div", { class: "landing-wiki-featured-wrap" }, wikiCard)
      )
    );

    return {
      title: "Inicio",
      el: h("div", { class: "landing-flow" },
        welcomeBand,
        pillarsBand,
        languagesBand,
        productsBand
      ),
    };
  }

  const enrolled = await getActiveProfileEnrolledSlugs();
  const mine = items.filter((c) => c.downloaded && enrolled.has(c.slug));
  if (!mine.length) {
    return {
      title: "Inicio",
      el: h("div", { class: "stack" },
        h("div", { class: "empty" },
          icon("book", 40),
          h("strong", null, "Tu lista de cursos está libre"),
          h("span", null,
            systemDownloaded.length
              ? `Hay ${plural(systemDownloaded.length, "curso ya descargado", "cursos ya descargados")} en el sistema. Abre Store para elegir cuál comenzar o descargar otro.`
              : "Ve a Store para descargar un idioma y empezar a estudiar sin conexión."
          ),
          h("a", { class: "btn btn-primary", href: "#/store" }, icon("down", 16), "Ir a Store")
        ),
        wikiCard,
        shortcutHint()
      ),
    };
  }

  const rows = await Promise.all(mine.map(async (c) => ({ c, s: await summaryOf(c) })));
  const totalDue = rows.reduce((n, r) => n + r.s.due, 0);
  let last: string | null = null;
  try { last = localStorage.getItem("basenda:last"); } catch { /* sin almacenamiento */ }
  const pick = rows.find((r) => r.c.slug === last) ?? rows[0];
  const pct = pick.s.total ? Math.round((pick.s.learned / pick.s.total) * 100) : 0;
  const hero = h("div", { class: "card course-hero" },
    h("p", { class: "kicker", style: "margin:0" }, totalDue ? `Tienes ${plural(totalDue, "tarjeta", "tarjetas")} para repasar.` : "Estás al día con los repasos."),
    h("h2", { class: "lang-title" }, courseName(pick.c)),
    h("p", { class: "kicker", style: "margin:0" }, `${pick.s.decksDone} de ${pick.s.decks} mazos · ${pick.s.learned} de ${pick.s.total} tarjetas (${pct} %)`),
    h("div", { class: "progress big-progress", role: "progressbar", "aria-valuemin": 0, "aria-valuemax": 100, "aria-valuenow": pct, "aria-label": "Progreso del curso" },
      h("i", { style: `width:${pct}%` })),
    h("div", { class: "hero-cta" },
      pick.s.due ? h("a", { class: "btn btn-primary lg", href: `#/c/${pick.c.slug}/review` }, icon("repeat", 18), `Repasar (${pick.s.due})`) : null,
      h("a", { class: pick.s.due ? "btn btn-secondary lg" : "btn btn-primary lg", href: `#/c/${pick.c.slug}` }, icon("route", 18), "Continuar la ruta"))
  );
  const others = rows
    .filter((r) => r !== pick && r.s.due)
    .map((r) => h("a", { class: "btn btn-secondary", href: `#/c/${r.c.slug}/review` }, `${courseName(r.c)}: ${r.s.due} por repasar`));
  return {
    title: "Inicio",
    el: h("div", { class: "stack" }, hero, others.length ? h("div", { class: "row" }, ...others) : null, wikiCard, shortcutHint()),
  };
}

const shortcutHint = () =>
  h("p", { class: "muted desktop-only kbd-hint" }, "Atajos: ", h("kbd", null, "Ctrl"), " + ", h("kbd", null, "K"), " para ir a cualquier parte, ", h("kbd", null, "?"), " para ver todos.");
