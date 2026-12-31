import { h } from "./ui";
import { courseName, getCourseFlag } from "./courses";
import { langFlag } from "./flags";
import { fold } from "./dictsearch";
import type { CourseMeta } from "./types";

export const langLabel = (c: CourseMeta) => `${getCourseFlag(c.slug, c.target_lang) || langFlag(c.slug, c.target_lang)}  ${courseName(c)}`;

/** Lista de idiomas con su propio buscador; los consultados hace poco van primero. */
export function pickLanguage(courses: CourseMeta[], current: string, onPick: (slug: string) => void): void {
  const dlg = h("dialog", { class: "lang-dialog", "aria-label": "Elegir idioma" }) as HTMLDialogElement;
  const list = h("div", { class: "lang-options" });
  const paint = (q: string) => {
    const found = courses.filter((c) => fold(`${courseName(c)} ${c.title} ${c.slug}`).includes(q));
    list.replaceChildren(...(found.length ? found.map((c) => h("button", { type: "button", class: "lang-option", "aria-current": c.slug === current ? "true" : null,
      onClick: () => { dlg.close(); onPick(c.slug); } }, langLabel(c))) : [h("p", { class: "muted" }, "No hay idiomas con ese nombre.")]));
  };
  const input = h("input", { class: "input", type: "search", placeholder: "Buscar idioma…", "aria-label": "Buscar idioma", onInput: (e: Event) => paint(fold((e.target as HTMLInputElement).value)) });
  dlg.append(h("div", { class: "lang-head" }, input, h("button", { type: "button", class: "btn btn-ghost sm", onClick: () => dlg.close() }, "Cerrar")), list);
  dlg.addEventListener("close", () => dlg.remove());
  dlg.addEventListener("click", (e) => { if (e.target === dlg) dlg.close(); });
  paint("");
  document.body.append(dlg);
  dlg.showModal();
}
