/* Atajos globales, paleta de comandos (Ctrl+K) y ayuda de teclado (?). */
import { app, go } from "./app";
import { courseName, summaryOf } from "./courses";
import { listCourses, saveSettings } from "./store";
import { applyTheme } from "./app";
import { h, norm } from "./ui";

const isTyping = (t: EventTarget | null) => t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement || (t instanceof HTMLElement && t.isContentEditable);
const currentSlug = () => location.hash.match(/^#\/c\/([\w-]+)/)?.[1] ?? (() => { try { return localStorage.getItem("frasario:last") ?? undefined; } catch { return undefined; } })();

interface Cmd { label: string; hint?: string; run: () => void }
async function commands(): Promise<Cmd[]> {
  const out: Cmd[] = [{ label: "Inicio", hint: "g c", run: () => go("/") }, { label: "Podcast", hint: "g p", run: () => go("/podcast") }, { label: "Soporte por correo", run: () => go("/ajustes?tab=support") }, { label: "Estadísticas generales", hint: "g e", run: () => go("/stats") }, { label: "Ajustes", hint: "g a", run: () => go("/ajustes") }, { label: "Ayuda", run: () => location.assign("ayuda/") },
    { label: "Ver atajos de teclado", hint: "?", run: showHelp },
    { label: document.documentElement.dataset.theme === "dark" ? "Cambiar a tema claro" : "Cambiar a tema oscuro", run: async () => { const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark"; app.settings.theme = next; applyTheme(next); await saveSettings(app.settings); } }];
  for (const c of (await listCourses()).items.filter((x) => x.downloaded)) {
    const s = await summaryOf(c), n = courseName(c);
    out.push({ label: `Abrir ${n}`, run: () => go(`/c/${c.slug}`) });
    if (s.due) out.push({ label: `Repasar ${n} (${s.due})`, hint: "g r", run: () => go(`/c/${c.slug}/review`) });
    out.push({ label: `Lectura y cloze de ${n}`, hint: "g u", run: () => go(`/c/${c.slug}/lecciones`) });
    out.push({ label: `Unir parejas en ${n}`, run: () => go(`/c/${c.slug}/match`) });
    out.push({ label: `Diccionario de ${n}`, hint: "g t", run: () => go(`/diccionario/${c.slug}`) });
    out.push({ label: `Practicar difíciles de ${n}`, run: () => go(`/c/${c.slug}/practice/difficult`) });
    out.push({ label: `Estadísticas de ${n}`, run: () => go(`/c/${c.slug}/stats`) });
  }
  return out;
}

let paletteOpen = false;
export async function openPalette() {
  if (paletteOpen) return;
  paletteOpen = true;
  const all = await commands();
  let sel = 0, shown = all;
  const dlg = h("dialog", { class: "palette", "aria-label": "Ir a cualquier parte" });
  const input = h("input", { type: "text", placeholder: "¿A dónde quieres ir?", "aria-label": "Buscar comando", role: "combobox", "aria-expanded": "true", "aria-controls": "pal-list", autocomplete: "off" });
  const ul = h("ul", { id: "pal-list", role: "listbox" });
  const close = () => { dlg.close(); dlg.remove(); paletteOpen = false; };
  const draw = () => {
    ul.replaceChildren(...(shown.length ? shown.map((c, i) => h("li", {
      role: "option",
      "aria-selected": String(i === sel),
      onMouseenter: () => { if (sel !== i) { sel = i; draw(); } },
      onClick: () => { close(); c.run(); }
    }, c.label, c.hint ? h("small", null, h("kbd", null, c.hint)) : null)) : [h("li", null, "Sin resultados")]));
    ul.querySelector("[aria-selected=true]")?.scrollIntoView({ block: "nearest" });
  };
  input.addEventListener("input", () => { const q = norm((input as HTMLInputElement).value).split(/\s+/).filter(Boolean); shown = all.filter((c) => q.every((w) => norm(c.label).includes(w))); sel = 0; draw(); });
  input.addEventListener("keydown", (e) => {
    const k = (e as KeyboardEvent).key;
    if (k === "ArrowDown") { e.preventDefault(); sel = Math.min(sel + 1, shown.length - 1); draw(); }
    else if (k === "ArrowUp") { e.preventDefault(); sel = Math.max(sel - 1, 0); draw(); }
    else if (k === "Enter") { e.preventDefault(); const c = shown[sel]; if (c) { close(); c.run(); } }
  });
  dlg.addEventListener("cancel", () => { dlg.remove(); paletteOpen = false; });
  dlg.addEventListener("click", (e) => { if (e.target === dlg) close(); });
  dlg.append(input, ul); document.body.append(dlg); draw(); dlg.showModal(); (input as HTMLInputElement).focus();
}

const ROWS: [string, [string, string][]][] = [
  ["En cualquier parte", [["Ctrl + K", "Ir a cualquier curso o pantalla"], ["?", "Ver estos atajos"], ["g c", "Inicio"], ["g r", "Repaso del curso actual"], ["g t", "Tarjetas del curso actual"], ["g u", "Lección actual"], ["g e", "Estadísticas"], ["g a", "Ajustes"], ["/", "Buscar un idioma"]]],
  ["En una sesión", [["Enter", "Comprobar / continuar"], ["1 – 4 / ↑ ↓ ← → / Enter", "Elegir opción o unir parejas"], ["Espacio o R", "Escuchar de nuevo"], ["Shift + Espacio o Shift + R", "Escuchar más lento"], ["H", "Pista (escritura)"], ["N", "Nota sobre la tarjeta"], ["U", "Deshacer la última respuesta"], ["S", "Suspender la tarjeta (repaso)"], ["Esc", "Salir (el progreso se guarda)"]]],
  ["Mientras escribes", [["Enter", "Comprobar"], ["Alt + H", "Pista"], ["Alt + R", "Escuchar"], ["Alt + N", "Nota"], ["Alt + Z", "Deshacer"], ["Barra de acentos", "Botones para insertar letras con acentos"]]],
];
export function showHelp() {
  if (document.querySelector("dialog.help")) return;
  const dlg = h("dialog", { class: "help", "aria-labelledby": "help-t" });
  const close = () => { dlg.close(); dlg.remove(); };
  dlg.append(h("div", { class: "stack" },
    h("div", { class: "row between" },
      h("h2", { class: "h2", id: "help-t" }, "Atajos de teclado"),
      h("button", { class: "btn btn-secondary sm", type: "button", onClick: close }, "Cerrar")),
    ...ROWS.map(([t, rows]) => h("div", null, h("strong", null, t), h("table", { class: "kbd-table" }, h("tbody", null, ...rows.map(([k, d]) => h("tr", null, h("td", null, ...k.split(" ").map((x, i) => (x === "+" || x === "–" || x === "o" ? ` ${x} ` : h("kbd", null, x)))), h("td", null, d))))))),
    h("button", { class: "btn btn-primary", type: "button", style: "align-self:flex-start", onClick: close }, "Cerrar")));
  dlg.addEventListener("cancel", () => dlg.remove());
  dlg.addEventListener("click", (e) => { if (e.target === dlg) close(); });
  document.body.append(dlg); dlg.showModal();
}

export function initShortcuts() {
  let g = 0;
  window.addEventListener("frasario:shortcuts", showHelp);
  document.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); void openPalette(); return; }
    if (e.ctrlKey || e.metaKey || e.altKey || document.querySelector("dialog[open]") || isTyping(e.target)) return;
    if (e.key === "?") { e.preventDefault(); showHelp(); return; }
    if (document.body.classList.contains("focus")) return; // las sesiones tienen sus propios atajos
    if (e.key === "/") { e.preventDefault(); const f = () => document.getElementById("course-search") as HTMLInputElement | null; if (f()) f()!.focus(); else { go("/"); setTimeout(() => f()?.focus(), 250); } return; }
    if (g && Date.now() - g < 1200) {
      g = 0; const slug = currentSlug();
      const map: Record<string, string | undefined> = { c: "/", e: "/stats", a: "/ajustes", r: slug && `/c/${slug}/review`, t: slug ? `/diccionario/${slug}` : "/diccionario", u: slug && `/c/${slug}/lecciones` };
      const dest = map[e.key.toLowerCase()]; if (dest) { e.preventDefault(); go(dest); }
      return;
    }
    if (e.key.toLowerCase() === "g") g = Date.now();
  });

  /* Navegación de listas de cursos y cursos fuera de sesión (cuando no hay .session activa) */
  const NAV_SELECTORS = ".pane-list .deck, .course-tabs .course-tab, .pane-main a.card-n";
  let hoveredNav: HTMLElement | null = null;
  let activeNavIdx = -1;

  const visibleNavItems = (): HTMLElement[] => {
    if (document.body.classList.contains("focus")) return [];
    return [...document.querySelectorAll<HTMLElement>(NAV_SELECTORS)].filter((el) => el.offsetParent !== null && !el.closest("dialog"));
  };

  const setSelectedNav = (items: HTMLElement[], idx: number) => {
    items.forEach((el, i) => el.classList.toggle("is-selected", i === idx));
    activeNavIdx = idx;
  };

  let lastNavX = -1, lastNavY = -1;
  document.addEventListener("pointermove", (e) => {
    if (document.body.classList.contains("focus")) return;
    if (e.clientX === lastNavX && e.clientY === lastNavY) return;
    lastNavX = e.clientX;
    lastNavY = e.clientY;
    const target = (e.target as HTMLElement | null)?.closest<HTMLElement>(NAV_SELECTORS) ?? null;
    if (target !== hoveredNav || activeNavIdx !== (target ? visibleNavItems().indexOf(target) : -1)) {
      hoveredNav = target;
      const items = visibleNavItems();
      setSelectedNav(items, target ? items.indexOf(target) : -1);
    }
  });

  document.addEventListener("pointerout", (e) => {
    const target = (e.target as HTMLElement | null)?.closest<HTMLElement>(NAV_SELECTORS) ?? null;
    const related = (e.relatedTarget as HTMLElement | null)?.closest<HTMLElement>(NAV_SELECTORS) ?? null;
    if (target && target === hoveredNav && related !== target) {
      hoveredNav = null;
      setSelectedNav(visibleNavItems(), -1);
    }
  });

  document.addEventListener("keydown", (e) => {
    if (document.body.classList.contains("focus")) return;
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || document.querySelector("dialog[open]") || isTyping(e.target)) return;
    const k = e.key;
    const items = visibleNavItems();
    if (!items.length) return;

    if (k === "ArrowDown" || k === "ArrowUp" || k === "ArrowLeft" || k === "ArrowRight") {
      const inTabs = (document.activeElement as HTMLElement | null)?.closest(".course-tabs");
      if ((k === "ArrowLeft" || k === "ArrowRight") && !inTabs && !(activeNavIdx >= 0 && items[activeNavIdx]?.closest(".course-tabs"))) return;
      e.preventDefault();
      const dir = (k === "ArrowDown" || k === "ArrowRight") ? 1 : -1;
      const current = activeNavIdx >= 0 && activeNavIdx < items.length ? activeNavIdx : (hoveredNav ? items.indexOf(hoveredNav) : -1);
      const nextIdx = current === -1 ? (dir === 1 ? 0 : items.length - 1) : (current + dir + items.length) % items.length;
      setSelectedNav(items, nextIdx);
      items[nextIdx]?.scrollIntoView({ block: "nearest" });
      items[nextIdx]?.focus({ preventScroll: true });
      return;
    }

    if (k === "Enter") {
      const target = (activeNavIdx >= 0 && items[activeNavIdx]) ? items[activeNavIdx] : hoveredNav;
      if (target && document.body.contains(target)) {
        e.preventDefault();
        e.stopImmediatePropagation();
        target.click();
      }
    }
  });
}
