import { app, applyAppearance, type View } from "./app";
import { basenjiIconSvg } from "./flags";
import { dictionaryView } from "./dictionary";
import { courseView, deckView, infoPane } from "./course";
import { homeView, renderList, storeView } from "./courses";
import { levelExamView, placementExamView } from "./exam";
import { getCourse, getSettings, invalidateCoursesCache, listCourses } from "./store";
import { initShortcuts, openPalette } from "./shortcuts";
import { sessionView } from "./study";
import { settingsView } from "./settings";
import { statsView } from "./statsview";
import { unitView } from "./unit";
import { certificateView } from "./certificate";
import { wikiEntryView, wikiHomeView } from "./wiki";
import { createMiniPodcastBar, interruptPodcastForStudy, podcastView } from "./podcast";
import { h, icon, skeletons, toast } from "./ui";
import { getActiveProfile, getSignedInProfile, isUserSignedIn, loadProfiles, logoutActiveProfile, switchActiveProfile } from "./gdrive";
import type { LocalProfile } from "./profiles";
import type { CefrLevel } from "./types";
import { promptDialog } from "./dialogs";
import { closingConfirmation, initTelegram, interceptExternalLinks, onTelegramTheme, setNativeBack } from "./telegram";
import { ensureTelegramProfile } from "./telegram-session";


function openProfileSwitcher() {
  document.getElementById("frasario-profile-modal")?.remove();
  let backdrop!: HTMLElement;
  let activeTab: "login" | "register" = "login";

  const close = () => {
    window.removeEventListener("keydown", onKey);
    backdrop.remove();
  };
  const onKey = (ev: KeyboardEvent) => {
    if (ev.key === "Escape") close();
  };

  const signedInProfile = getSignedInProfile();
  const profiles = loadProfiles();
  const statusEl = h("p", { class: "muted", role: "status", style: "margin:0;min-height:1.2rem;font-size:var(--fs-xs)" });
  const listHost = h("div", { class: "stack", style: "gap:var(--sp-2)" });

  const renderProfiles = () => {
    listHost.replaceChildren(
      ...profiles.map((p: LocalProfile) => {
        const isCurrent = signedInProfile?.id === p.id;
        const hasPin = Boolean(p.pinHash);
        const avatar = h(
          "span",
          {
            style: `display:inline-flex;align-items:center;justify-content:center;width:32px;height:32px;border-radius:999px;background:${p.color};color:#fff;font-weight:700;font-size:var(--fs-sm);flex-shrink:0`,
          },
          p.name.charAt(0).toUpperCase()
        );
        const meta = h(
          "div",
          { class: "grow", style: "min-width:0" },
          h("div", { class: "row", style: "gap:var(--sp-2);align-items:center" },
            h("strong", { style: "overflow:hidden;text-overflow:ellipsis;white-space:nowrap" }, p.name),
            isCurrent ? h("span", { class: "chip-s ok" }, "Sesión abierta") : null,
            hasPin ? h("span", { class: "chip-s", title: "Requiere PIN al ingresar" }, icon("lock", 11), "PIN") : null
          )
        );
        const btn = h(
          "button",
          {
            type: "button",
            class: "btn sm " + (isCurrent ? "btn-secondary" : "btn-primary"),
            disabled: isCurrent,
            onClick: async () => {
              if (hasPin) {
                const pin = await promptDialog(`Introduce el PIN para ingresar a «${p.name}»:`, { secret: true, ok: "Ingresar" });
                if (pin === null) return;
                const ok = await switchActiveProfile(p.id, pin);
                if (!ok) {
                  statusEl.textContent = "PIN incorrecto.";
                  statusEl.style.color = "var(--c-danger)";
                  return;
                }
              } else {
                await switchActiveProfile(p.id);
              }
              toast(`Sesión iniciada: ${p.name}`);
              close();
            },
          },
          isCurrent ? "En uso" : hasPin ? "Ingresar con PIN" : "Ingresar"
        );
        return h(
          "div",
          {
            class: "row",
            style: "justify-content:space-between;align-items:center;gap:var(--sp-3);padding:var(--sp-2) var(--sp-3);border:1px solid var(--c-border);border-radius:var(--r-md)",
          },
          avatar,
          meta,
          btn
        );
      })
    );
  };

  renderProfiles();

  const pinInput = h("input", {
    class: "input",
    id: "switcher-new-pin",
    type: "password",
    inputmode: "numeric",
    maxlength: 8,
    placeholder: "PIN opcional",
    style: "flex:1;min-width:0",
  }) as HTMLInputElement;

  const eyeBtn = h("button", {
    type: "button",
    class: "btn btn-secondary sm",
    "aria-label": "Mostrar contraseña",
    title: "Mostrar contraseña",
    onClick: () => {
      const hidden = pinInput.type === "password";
      pinInput.type = hidden ? "text" : "password";
      eyeBtn.setAttribute("aria-label", hidden ? "Ocultar contraseña" : "Mostrar contraseña");
      eyeBtn.setAttribute("title", hidden ? "Ocultar contraseña" : "Mostrar contraseña");
      eyeBtn.textContent = hidden ? "🙈" : "👁";
    },
  }, "👁");

  const registerForm = h(
    "form",
    {
      class: "stack",
      style: "gap:var(--sp-3)",
      onSubmit: async (e: Event) => {
        e.preventDefault();
        const form = e.currentTarget as HTMLFormElement;
        const nameEl = form.querySelector("#switcher-new-name") as HTMLInputElement;
        const nm = nameEl.value.trim();
        if (!nm) {
          toast("Escribe un nombre para la nueva cuenta");
          nameEl.focus();
          return;
        }
        const { createAndSwitchProfile } = await import("./gdrive");
        const { PROFILE_COLORS } = await import("./profiles");
        const color = PROFILE_COLORS[loadProfiles().length % PROFILE_COLORS.length];
        await createAndSwitchProfile(nm, color, pinInput.value.trim() || undefined);
        toast(`Cuenta «${nm}» creada y activada`);
        close();
      },
    },
    h("input", {
      class: "input",
      id: "switcher-new-name",
      type: "text",
      maxlength: 32,
      placeholder: "Nombre (ej. Ana)",
    }),
    h("div", { class: "row", style: "gap:var(--sp-2);align-items:center" }, pinInput, eyeBtn),
    h("button", { class: "btn btn-primary sm", type: "submit" }, "Crear cuenta")
  );

  const tabContent = h("div", { class: "stack", style: "gap:var(--sp-2)" });
  const loginTabBtn = h("button", { type: "button", role: "tab", class: "btn sm" }, "Iniciar sesión");
  const registerTabBtn = h("button", { type: "button", role: "tab", class: "btn sm" }, "Crear cuenta");

  const updateTabs = () => {
    loginTabBtn.className = "btn sm " + (activeTab === "login" ? "btn-primary" : "btn-secondary");
    loginTabBtn.setAttribute("aria-selected", String(activeTab === "login"));
    registerTabBtn.className = "btn sm " + (activeTab === "register" ? "btn-primary" : "btn-secondary");
    registerTabBtn.setAttribute("aria-selected", String(activeTab === "register"));
    if (activeTab === "login") {
      tabContent.replaceChildren(listHost, statusEl);
    } else {
      tabContent.replaceChildren(registerForm);
    }
  };

  loginTabBtn.addEventListener("click", () => { activeTab = "login"; updateTabs(); });
  registerTabBtn.addEventListener("click", () => { activeTab = "register"; updateTabs(); });
  updateTabs();

  const closeBtn = h("button", { type: "button", class: "btn btn-secondary sm", onClick: close }, "Cerrar");
  backdrop = h(
    "div",
    {
      id: "frasario-profile-modal",
      class: "modal-backdrop",
      role: "dialog",
      "aria-modal": "true",
      "aria-label": "Acceso a cuentas",
      onClick: (e: Event) => {
        if (e.target === backdrop) close();
      },
    },
    h(
      "div",
      { class: "modal-card stack", style: "max-width:440px;max-height:82vh;overflow:auto;padding:var(--sp-4)" },
      h(
        "div",
        { class: "row", style: "justify-content:space-between;align-items:center" },
        h("h2", { class: "h2", style: "margin:0" }, "Cuenta de estudio"),
        closeBtn
      ),
      h("div", { class: "seg", role: "tablist", "aria-label": "Acceso a cuenta", style: "display:grid;grid-template-columns:1fr 1fr;gap:var(--sp-2)" },
        loginTabBtn,
        registerTabBtn
      ),
      tabContent,
      h(
        "div",
        { class: "row", style: "justify-content:space-between;align-items:center;margin-top:var(--sp-1);padding-top:var(--sp-2);border-top:1px solid var(--c-border)" },
        isUserSignedIn()
          ? h("button", {
              type: "button",
              class: "btn btn-secondary sm",
              onClick: async () => {
                await logoutActiveProfile();
                close();
                window.location.hash = "#/";
                app.refreshList();
                app.rerender();
                toast("Sesión cerrada");
              },
            }, "Cerrar sesión")
          : h("span", null),
        closeBtn
      )
    )
  );
  window.addEventListener("keydown", onKey);
  document.body.append(backdrop);
  closeBtn.focus();
}
function openInAppHelp() {
  document.getElementById("frasario-help-modal")?.remove();
  let backdrop!: HTMLElement;
  const close = () => {
    window.removeEventListener("keydown", onKey);
    backdrop.remove();
  };
  const onKey = (ev: KeyboardEvent) => {
    if (ev.key === "Escape") close();
  };
  const closeBtn = h(
    "button",
    {
      type: "button",
      class: "btn btn-secondary sm",
      onClick: close,
    },
    "Cerrar"
  );
  backdrop = h(
    "div",
    {
      id: "frasario-help-modal",
      class: "modal-backdrop",
      role: "dialog",
      "aria-modal": "true",
      "aria-label": "Ayuda rápida",
      onClick: (e: Event) => {
        if (e.target === backdrop) close();
      },
    },
    h(
      "div",
      { class: "modal-card stack", style: "max-width:620px;max-height:82vh;overflow:auto;padding:var(--sp-4)" },
      h(
        "div",
        { class: "row", style: "justify-content:space-between;align-items:center" },
        h("h2", { class: "h2", style: "margin:0" }, "Ayuda rápida"),
        closeBtn
      ),
      h("p", { class: "muted", style: "margin:0" }, "Cada curso se organiza en cursos de hasta 20 tarjetas que se completan en orden mediante Presentación, Quiz, Audición y Escritura."),
      h("strong", null, "Repaso espaciado y exámenes"),
      h("p", { class: "muted", style: "margin:0" }, "Al completar un curso, sus tarjetas pasan al calendario de repaso (SM-2). Los exámenes de nivel y el examen de nivelación permiten evaluar y desbloquear certificados."),
      h("strong", null, "Atajos principales"),
      h("p", { class: "muted", style: "margin:0" }, "Ctrl + K: buscador rápido · Enter: comprobar / continuar · 1–4: opciones · Espacio o R: audio · ?: ver todos los atajos.")
    )
  );
  window.addEventListener("keydown", onKey);
  document.body.append(backdrop);
  closeBtn.focus();
}
window.addEventListener("frasario:open-help", openInAppHelp);

const root = document.getElementById("app")!;
let cleanup: (() => void) | undefined;
let token = 0;

const listPane = h("aside", { class: "pane-list", id: "courses-pane", "aria-label": "Cursos" });
const titleEl = h("h1", { style: "display:flex;align-items:center;gap:8px" }, basenjiIconSvg(26), h("span", null, "Basenda"));
const actionsEl = h("div", { class: "row" });
const content = h("div", { class: "content", id: "main-content" });
const backEl = h("a", { class: "iconbtn back", href: "#/", "aria-label": "Volver" }, icon("back"));
const coursesBtn = h("button", {
  class: "btn btn-secondary sm mobile-courses-btn",
  type: "button",
  "aria-label": "Abrir lista de cursos",
  "aria-controls": "courses-pane",
  "aria-expanded": "false",
  onClick: () => toggleDrawer(),
}, icon("book", 16), "Cursos");
const desktopNav = h("nav", {
  class: "desktop-appbar",
  "aria-label": "Navegación principal",
});

const moreWrap = h("div", { class: "header-menu" });
let menuOpen = false;

function closeHeaderMenu() {
  if (!menuOpen) return;
  menuOpen = false;
  moreWrap.querySelector(".menu-popup")?.classList.remove("is-open");
  moreWrap.querySelector(".header-menu-btn")?.setAttribute("aria-expanded", "false");
}

type MenuEntry = { label: string; href?: string; action?: () => void } | "sep";
const isDarkTheme = () => {
  const cur = document.documentElement.dataset.theme;
  const prefersDark = window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false;
  return cur === "dark" || (!cur && prefersDark);
};
const toggleVisitorTheme = () => {
  const next = isDarkTheme() ? "light" : "dark";
  document.documentElement.dataset.theme = next;
  try { localStorage.setItem("frasario:theme", next); } catch {}
  return next;
};

function renderHeaderMenuItems(items: MenuEntry[], ariaLabel: string) {
  const popup = h(
    "div",
    { class: "menu-popup menu-popup-right" + (menuOpen ? " is-open" : ""), role: "menu" },
    ...items.map((it) => {
      if (it === "sep") return h("hr", { class: "menu-sep", role: "separator" });
      return it.href
        ? h("a", {
            class: "menu-item",
            role: "menuitem",
            href: it.href,
            onClick: () => closeHeaderMenu(),
          }, it.label)
        : h("button", {
            class: "menu-item",
            type: "button",
            role: "menuitem",
            onClick: () => {
              closeHeaderMenu();
              it.action?.();
            },
          }, it.label);
    })
  );

  const trigger = h("button", {
    class: "iconbtn header-menu-btn" + (menuOpen ? " is-open" : ""),
    type: "button",
    "aria-label": ariaLabel,
    title: ariaLabel,
    "aria-haspopup": "menu",
    "aria-expanded": String(menuOpen),
    onClick: (e: Event) => {
      e.stopPropagation();
      menuOpen = !menuOpen;
      popup.classList.toggle("is-open", menuOpen);
      trigger.classList.toggle("is-open", menuOpen);
      trigger.setAttribute("aria-expanded", String(menuOpen));
    },
  }, icon("more", 20));

  moreWrap.replaceChildren(trigger, popup);
}

function renderVisitorMobileMenu(r: R) {
  const items: MenuEntry[] = [
    ...(r.name !== "home" ? [{ label: "Inicio", href: "#/" }] : []),
    { label: "Podcast", href: "#/podcast" },
    { label: "Wiki", href: "#/wiki" },
    "sep",
    {
      label: isDarkTheme() ? "Cambiar a modo claro" : "Cambiar a modo oscuro",
      action: () => {
        toggleVisitorTheme();
        renderVisitorMobileMenu(r);
      },
    },
  ];
  renderHeaderMenuItems(items, "Menú de navegación");
}

function renderHeaderMenu(r: R, hasCourse: boolean) {
  const items: MenuEntry[] = [
    { label: isUserSignedIn() ? `Cambiar cuenta (${getSignedInProfile()?.name ?? getActiveProfile().name})` : "Iniciar sesión en una cuenta", action: () => openProfileSwitcher() },
    ...(isUserSignedIn()
      ? [{
          label: `Cerrar sesión (${getSignedInProfile()?.name ?? "Cuenta"})`,
          action: async () => {
            await logoutActiveProfile();
            toast("Sesión cerrada");
          },
        }]
      : []),
    { label: "Ir a cualquier parte (Ctrl+K)", action: () => void openPalette() },
    ...(r.slug && hasCourse
      ? [
          "sep" as const,
          { label: "Examen de nivelación (100)", href: `#/c/${r.slug}/placement` },
          { label: "Certificados", href: `#/c/${r.slug}/cert` },
        ]
      : []),
    "sep",
    { label: "Atajos de teclado (?)", action: () => window.dispatchEvent(new CustomEvent("frasario:shortcuts")) },
    { label: "Guía de ayuda", action: () => openInAppHelp() },
    { label: "Contactar con soporte", href: "#/ajustes?tab=support" },
    { label: "Acerca de y atribuciones", href: "acerca/" },
  ];
  renderHeaderMenuItems(items, "Más opciones y ayuda");
}

document.addEventListener("click", (e) => {
  if (menuOpen && !moreWrap.contains(e.target as Node)) closeHeaderMenu();
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && menuOpen) {
    closeHeaderMenu();
    (moreWrap.querySelector(".header-menu-btn") as HTMLElement | null)?.focus();
  }
});

const profileBtn = h("button", {
  class: "btn btn-secondary sm profile-pill-btn",
  type: "button",
  "aria-label": "Cambiar perfil de estudio",
  title: "Cambiar perfil de estudio",
  onClick: () => openProfileSwitcher(),
});
function paintProfileBtn() {
  const signedIn = getSignedInProfile();
  if (!signedIn) {
    profileBtn.replaceChildren(icon("lock", 14), h("span", null, "Iniciar sesión"));
    return;
  }
  const dot = h("span", {
    style: `display:inline-flex;align-items:center;justify-content:center;width:18px;height:18px;border-radius:999px;background:${signedIn.color};color:#fff;font-weight:700;font-size:11px;flex-shrink:0`,
  }, signedIn.name.charAt(0).toUpperCase());
  profileBtn.replaceChildren(dot, h("span", { style: "max-width:96px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" }, signedIn.name));
}
paintProfileBtn();
window.addEventListener("frasario:profile-changed", () => paintProfileBtn());
function syncLandingBodyClass(routeName?: string) {
  const rName = routeName ?? parse().name;
  const visitor = !isUserSignedIn();
  document.body.classList.toggle("is-landing", visitor);
  document.body.classList.toggle("is-home-landing", visitor && rName === "home");
  document.body.classList.toggle("is-podcast-view", rName === "podcast");
}
syncLandingBodyClass();
window.addEventListener("frasario:profile-changed", () => syncLandingBodyClass());

window.addEventListener("frasario:open-profiles", () => openProfileSwitcher());

const header = h("header", { class: "header" }, backEl, coursesBtn, titleEl, desktopNav, actionsEl, profileBtn, moreWrap);
const main = h("main", { class: "pane-main", id: "main", tabindex: -1 }, header, content);
const info = h("aside", { class: "pane-info", "aria-label": "Resumen" });
const drawerBackdrop = h("div", { class: "drawer-backdrop", "aria-hidden": "true", onClick: () => closeDrawer() });
const shell = h("div", { class: "shell" }, drawerBackdrop, listPane, main, info);
const tabbar = h("nav", { class: "tabbar", "aria-label": "Principal" });
const appFrame = h("div", { class: "app-frame" }, shell, createMiniPodcastBar(), tabbar);
root.append(appFrame);

let drawerOpen = false;
function openDrawer() {
  if (drawerOpen) return;
  drawerOpen = true;
  shell.classList.add("is-drawer-open");
  coursesBtn.setAttribute("aria-expanded", "true");
  (listPane.querySelector("#course-search, a.deck, button") as HTMLElement | null)?.focus();
}
function closeDrawer(restoreFocus = false) {
  if (!drawerOpen) return;
  drawerOpen = false;
  shell.classList.remove("is-drawer-open");
  coursesBtn.setAttribute("aria-expanded", "false");
  if (restoreFocus) coursesBtn.focus();
}
function toggleDrawer() {
  if (drawerOpen) closeDrawer(true);
  else openDrawer();
}

window.addEventListener("frasario:close-drawer", () => closeDrawer(true));
listPane.addEventListener("click", (e) => {
  if (drawerOpen && (e.target as HTMLElement | null)?.closest("a")) closeDrawer();
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && drawerOpen) closeDrawer(true);
});

type R = { name: string; slug?: string; topic?: string; n?: number; level?: string; mode?: "course" | "individual"; deckOnly?: boolean; includeReview?: boolean; noNew?: boolean };
function parse(): R {
  const p = location.hash.replace(/^#/, "") || "/";
  let m: RegExpMatchArray | null;
  if ((m = p.match(/^\/c\/([\w-]+)\/placement$/))) return { name: "placement", slug: m[1] };
  if ((m = p.match(/^\/c\/([\w-]+)\/exam\/(A1|A2|B1|B2)(?:\?mode=(course|individual))?$/i))) {
    return { name: "exam", slug: m[1], level: m[2].toUpperCase(), mode: (m[3]?.toLowerCase() as "course" | "individual" | undefined) ?? "course" };
  }
  if ((m = p.match(/^\/c\/([\w-]+)\/cert\/(A1|A2|B1|B2)$/i))) return { name: "cert", slug: m[1], level: m[2].toUpperCase() };
  if ((m = p.match(/^\/c\/([\w-]+)\/(?:lecciones|cultural)$/))) return { name: "lessons", slug: m[1] };
  if ((m = p.match(/^\/c\/([\w-]+)\/d\/(\d+)\/unit(?:\?.*)?$/))) return { name: "unit", slug: m[1], n: +m[2] };
  if ((m = p.match(/^\/c\/([\w-]+)\/match\/d\/(\d+)$/))) return { name: "match", slug: m[1], n: +m[2] };
  if ((m = p.match(/^\/c\/([\w-]+)\/match$/))) return { name: "match", slug: m[1] };
  if ((m = p.match(/^\/c\/([\w-]+)\/cert$/))) return { name: "cert", slug: m[1] };
  if ((m = p.match(/^\/c\/([\w-]+)\/d\/(\d+)\/study(?:\?(.*))?$/))) {
    const qs = new URLSearchParams(m[3] ?? "");
    return {
      name: "study",
      slug: m[1],
      n: +m[2],
      deckOnly: qs.get("deckOnly") === "1",
      includeReview: qs.get("noReview") !== "1",
      noNew: qs.get("noNew") === "1",
    };
  }
  if ((m = p.match(/^\/c\/([\w-]+)\/review(?:\?(.*))?$/))) {
    const qs = new URLSearchParams(m[2] ?? "");
    return {
      name: "review",
      slug: m[1],
      noNew: qs.get("noNew") === "1",
    };
  }
  if ((m = p.match(/^\/c\/([\w-]+)\/d\/(\d+)$/))) return { name: "deck", slug: m[1], n: +m[2] };
  if ((m = p.match(/^\/c\/([\w-]+)\/practice\/d\/(\d+)$/))) return { name: "practice", slug: m[1], n: +m[2] };
  if ((m = p.match(/^\/c\/([\w-]+)\/tema\/([^/]+)$/))) return { name: "theme", slug: m[1], topic: decodeURIComponent(m[2]) };
  if ((m = p.match(/^\/c\/([\w-]+)\/practice\/difficult$/))) return { name: "difficult", slug: m[1] };
  if ((m = p.match(/^\/c\/([\w-]+)\/(review|cards|stats)$/))) return { name: m[2], slug: m[1] };
  if ((m = p.match(/^\/diccionario\/([\w-]+)$/))) return { name: "dictionary", slug: m[1] };
  if (p === "/diccionario") return { name: "dictionary" };
  if ((m = p.match(/^\/c\/([\w-]+)$/))) return { name: "course", slug: m[1] };
  if ((m = p.match(/^\/wiki\/([\w-]+)$/))) return { name: "wiki-entry", slug: m[1] };
  if (p === "/wiki") return { name: "wiki" };
  if (p === "/podcast") return { name: "podcast" };
  if (p === "/store") return { name: "store" };
  if (p === "/stats") return { name: "stats" };
  if (p === "/ajustes" || p.startsWith("/ajustes?")) return { name: "settings" };
  return { name: "home" };
}
let lastSlug: string | undefined; try { lastSlug = localStorage.getItem("frasario:last") ?? undefined; } catch { /* sin almacenamiento */ }

const STUDY_ROUTES = new Set(["placement", "exam", "unit", "study", "review", "match", "practice", "difficult", "theme"]);

async function route() {
  const my = ++token;
  cleanup?.(); cleanup = undefined;
  const r = parse();
  syncLandingBodyClass(r.name);
  if (r.slug) { lastSlug = r.slug; try { localStorage.setItem("frasario:last", r.slug); } catch { /* sin almacenamiento */ } }
  closeDrawer();
  shell.classList.toggle("is-open", r.name !== "home");
  document.body.classList.remove("focus");
  content.scrollTop = 0;
  listPane.scrollTop = 0;
  info.scrollTop = 0;
  content.replaceChildren(skeletons(3));
  let v: View;
  try {
    const requireAuth = async (msg: string, fn: () => Promise<View>): Promise<View> => {
      if (!isUserSignedIn()) {
        toast(msg);
        openProfileSwitcher();
        return homeView();
      }
      return fn();
    };

    if (STUDY_ROUTES.has(r.name)) {
      interruptPodcastForStudy();
    }

    v = r.name === "dictionary" ? await dictionaryView(r.slug)
      : r.name === "cards" ? await dictionaryView(r.slug)
      : r.name === "wiki-entry" ? await wikiEntryView(r.slug!)
      : r.name === "wiki" ? await wikiHomeView()
      : r.name === "podcast" ? await podcastView()
      : r.name === "lessons" ? await requireAuth("Inicia sesión para ver las cursos de tu cuenta", () => courseView(r.slug!))
      : r.name === "placement" ? await requireAuth("Inicia sesión para realizar la prueba de nivel", () => placementExamView(r.slug!))
      : r.name === "exam" ? await requireAuth("Inicia sesión para rendir exámenes", () => levelExamView(r.slug!, r.level!, { mode: r.mode }))
      : r.name === "unit" ? await requireAuth("Inicia sesión para estudiar las cursos de tu cuenta", () => unitView(r.slug!, r.n!))
      : r.name === "cert" ? await requireAuth("Inicia sesión para ver tus certificados", async () => { const m = await getCourse(r.slug!); return m ? certificateView(m, r.level as CefrLevel | undefined) : courseView(r.slug!); })
      : r.name === "study" ? await requireAuth("Inicia sesión para estudiar cursos", () => sessionView(r.slug!, { mode: "study", deck: r.n!, deckOnly: r.deckOnly, includeReview: r.includeReview }))
      : r.name === "review" ? await requireAuth("Inicia sesión para repasar", () => sessionView(r.slug!, { mode: "review", noNew: r.noNew }))
      : r.name === "match" ? await requireAuth("Inicia sesión para practicar", () => sessionView(r.slug!, { mode: "practice", deck: r.n, matchOnly: true }))
      : r.name === "practice" ? await requireAuth("Inicia sesión para practicar", () => sessionView(r.slug!, { mode: "practice", deck: r.n }))
      : r.name === "theme" ? await requireAuth("Inicia sesión para practicar", () => sessionView(r.slug!, { mode: "practice", topic: r.topic }))
      : r.name === "difficult" ? await requireAuth("Inicia sesión para practicar difíciles", () => sessionView(r.slug!, { mode: "practice", difficult: true }))
      : r.name === "deck" ? await requireAuth("Inicia sesión para acceder a tus cursos", () => deckView(r.slug!, r.n!))
      : r.name === "stats" ? await requireAuth("Inicia sesión para ver tus estadísticas", () => statsView(r.slug))
      : r.name === "course" ? await requireAuth("Inicia sesión para acceder a tus cursos", () => courseView(r.slug!))
      : r.name === "store" ? await requireAuth("Inicia sesión para acceder a Store", () => storeView())
      : r.name === "settings" ? await requireAuth("Inicia sesión para gestionar los ajustes de tu cuenta", () => settingsView())
      : await homeView();
  } catch (e) {
    console.error(e);
    v = { title: "Algo salió mal", el: h("div", { class: "banner err", role: "alert" }, "No pudimos cargar esta pantalla. Recarga la página e inténtalo de nuevo.") };
  }
  if (my !== token) { v.cleanup?.(); return; }
  cleanup = v.cleanup;
  document.body.classList.toggle("focus", !!v.focus);
  titleEl.textContent = v.title;
  document.title = `${v.title} · Basenda`;
  backEl.setAttribute("href", "#" + (v.back ?? "/"));
  setNativeBack(r.name === "home" ? null : (v.back ?? "/")); // botón Atrás de Telegram
  closingConfirmation(STUDY_ROUTES.has(r.name)); // no perder una sesión de estudio a medias
  actionsEl.replaceChildren(...(v.actions ?? []));
  if (v.focus) {
    main.replaceChildren(v.el);
  } else {
    content.replaceChildren(v.el);
    content.classList.remove("view-fade-in");
    requestAnimationFrame(() => content.classList.add("view-fade-in"));
    const existingFooter = main.querySelector("footer.site-footer");
    if (main.firstElementChild !== header) {
      main.replaceChildren(header, content, ...(existingFooter ? [existingFooter] : []));
    }
  }
  info.replaceChildren(...(v.info ? [v.info] : []));
  closeHeaderMenu();
  void drawNav(r);
  void renderList(listPane, r.slug);
  if (!v.focus) main.focus({ preventScroll: true });
}

function buildSiteFooter(): HTMLElement {
  const brandCol = h("div", { class: "site-footer-col" },
    h("div", { class: "row", style: "gap:10px;align-items:center" },
      basenjiIconSvg(32),
      h("strong", { style: "font-size:var(--fs-md)" }, "Basenda")
    ),
    h("p", { class: "muted", style: "margin:0;font-size:var(--fs-xs);line-height:1.6;max-width:34ch" },
      "Plataforma abierta para aprender idiomas con cursos de 20 tarjetas con lecturas, podcast independiente y repaso espaciado sin conexión."
    )
  );

  const navCol = h("div", { class: "site-footer-col" },
    h("strong", { class: "site-footer-heading" }, "Explorar"),
    h("a", { class: "site-footer-link", href: "#/" }, "Inicio"),
    h("a", { class: "site-footer-link", href: "#/diccionario" }, "Diccionario"),
    h("a", { class: "site-footer-link", href: "#/podcast" }, "Podcast"),
    h("a", { class: "site-footer-link", href: "#/wiki" }, "Wiki")
  );

  const infoCol = h("div", { class: "site-footer-col" },
    h("strong", { class: "site-footer-heading" }, "Información"),
    h("a", { class: "site-footer-link", href: "acerca/" }, "Acerca de Basenda"),
    h("a", { class: "site-footer-link", href: "ayuda/" }, "Guía de ayuda"),
    h("a", { class: "site-footer-link", href: "#/ajustes?tab=support" }, "Contacto y soporte")
  );

  const socialLinks: [string, string][] = [
    ["https://youtube.com", "YouTube"],
    ["https://instagram.com", "Instagram"],
    ["https://x.com", "X"],
    ["https://tiktok.com", "TikTok"],
  ];

  const socialCol = h("div", { class: "site-footer-col" },
    h("strong", { class: "site-footer-heading" }, "Redes sociales"),
    ...socialLinks.map(([href, label]) =>
      h("a", {
        class: "site-footer-link",
        href,
        target: "_blank",
        rel: "noopener noreferrer",
      }, label)
    )
  );

  const topGrid = h("div", { class: "site-footer-grid" }, brandCol, navCol, infoCol, socialCol);
  const bottomBar = h("div", { class: "site-footer-bottom" },
    h("span", { class: "muted", style: "font-size:var(--fs-xs)" }, "Basenda · Vocabulario en contexto y aprendizaje autónomo."),
    h("span", { class: "muted", style: "font-size:var(--fs-xs)" }, "Aprendizaje abierto")
  );

  return h("footer", { class: "site-footer", role: "contentinfo" },
    h("div", { class: "site-footer-inner" }, topGrid, bottomBar)
  );
}

let siteFooterEl: HTMLElement | null = null;
function syncFooter() {
  const existing = main.querySelector("footer.site-footer");
  if (isUserSignedIn()) {
    existing?.remove();
    return;
  }
  if (!existing) {
    siteFooterEl ??= buildSiteFooter();
    main.append(siteFooterEl);
  }
}

async function drawNav(r: R) {
  const signedIn = isUserSignedIn();
  const downloaded = signedIn ? (await listCourses()).items.filter((x) => x.downloaded) : [];
  const isCourseCtx = Boolean(signedIn && r.slug && downloaded.some((c) => c.slug === r.slug));

  moreWrap.classList.toggle("visitor-mobile-menu", !signedIn);
  moreWrap.style.display = "";
  if (signedIn) renderHeaderMenu(r, isCourseCtx);
  else renderVisitorMobileMenu(r);

  const showHomeLink = signedIn || r.name !== "home";
  const desktopLinks: [string, string, string, boolean][] = [
    ...(showHomeLink ? [["#/", "Inicio", "route", r.name === "home"] as [string, string, string, boolean]] : []),
    ...(signedIn ? [["#/store", "Store", "down", r.name === "store"] as [string, string, string, boolean]] : []),
    ["#/diccionario", "Diccionario", "cards", r.name === "dictionary"],
    ["#/podcast", "Podcast", "ear", r.name === "podcast"],
    ["#/wiki", "Wiki", "book", r.name === "wiki" || r.name === "wiki-entry"],
  ];
  desktopNav.replaceChildren(
    ...desktopLinks.map(([href, label, ic, active]) =>
      h("a", {
        href,
        class: "btn sm " + (active ? "btn-primary" : "btn-ghost"),
        "aria-current": active ? "page" : null,
      }, icon(ic as "book", 15), label)
    ),
    signedIn
      ? h("a", {
          href: "#/ajustes",
          class: "iconbtn desktop-gear-btn" + (r.name === "settings" ? " is-active" : ""),
          "aria-label": "Ajustes",
          title: "Ajustes",
          "aria-current": r.name === "settings" ? "page" : null,
        }, icon("gear", 19))
      : (() => {
          const dark = isDarkTheme();
          const btn = h("button", {
            type: "button",
            class: "iconbtn landing-theme-btn",
            "aria-label": dark ? "Cambiar a modo claro" : "Cambiar a modo oscuro",
            title: dark ? "Cambiar a modo claro" : "Cambiar a modo oscuro",
            onClick: () => {
              const next = toggleVisitorTheme();
              const lbl = next === "dark" ? "Cambiar a modo claro" : "Cambiar a modo oscuro";
              btn.replaceChildren(icon(next === "dark" ? "sun" : "moon", 19));
              btn.setAttribute("aria-label", lbl);
              btn.setAttribute("title", lbl);
            },
          }, icon(dark ? "sun" : "moon", 19));
          return btn;
        })()
  );

  const tabs: [string, string, string, boolean][] = signedIn
    ? [
        ["#/", "Inicio", "route", ["home", "course", "deck"].includes(r.name)],
        ["#/store", "Store", "down", r.name === "store"],
        ["#/diccionario", "Diccionario", "cards", r.name === "dictionary"],
        ["#/podcast", "Podcast", "ear", r.name === "podcast"],
        ["#/wiki", "Wiki", "book", r.name === "wiki" || r.name === "wiki-entry"],
        ["#/ajustes", "Ajustes", "gear", r.name === "settings"],
      ]
    : [
        ["#/", "Inicio", "route", r.name === "home"],
        ["#/diccionario", "Diccionario", "cards", r.name === "dictionary"],
        ["#/podcast", "Podcast", "ear", r.name === "podcast"],
        ["#/wiki", "Wiki", "book", r.name === "wiki" || r.name === "wiki-entry"],
      ];
  tabbar.replaceChildren(...tabs.map(([href, label, ic, active]) =>
    h("a", {
      href,
      "aria-current": active ? "page" : null,
      "aria-label": label,
    },
      h("span", { class: "tabbar-ico" }, icon(ic as "book", 20)),
      h("span", { class: "tabbar-lbl" }, label))));

  syncFooter();
}

app.rerender = () => void route();
app.refreshList = () => void renderList(listPane, parse().slug);
app.refreshInfo = async () => { const s = parse().slug; if (s && !document.body.classList.contains("focus")) { const p = await infoPane(s); info.replaceChildren(...(p ? [p] : [])); } };

(async () => {
  initTelegram(); // limpia el hash de Telegram antes de que lo lea el router
  interceptExternalLinks();
  if (await ensureTelegramProfile()) window.dispatchEvent(new CustomEvent("frasario:profile-changed")); // repinta el botón de perfil
  app.settings = await getSettings();
  applyAppearance(app.settings);
  onTelegramTheme(() => applyAppearance(app.settings));
  window.addEventListener("hashchange", route);
  window.addEventListener("online", () => {
    invalidateCoursesCache();
    app.refreshList();
    void app.refreshInfo();
  });
  initShortcuts();
  if (__SYNC__) import("./sync").then((m) => m.init()).catch(() => { /* sin sincronización */ });
  await route();
  const sw = root.dataset.sw;
  if ("serviceWorker" in navigator && sw && location.protocol !== "file:") navigator.serviceWorker.register(sw).catch(() => { /* sin SW */ });
})();