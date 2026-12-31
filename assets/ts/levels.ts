import { h } from "./ui";

/** Selector de nivel: siempre hay uno visible; se abre en el nivel en curso. */
export function levelTabs(sections: HTMLElement[]): HTMLElement {
  if (sections.length && sections.every((s) => s.hidden)) sections[sections.length - 1].hidden = false;
  const tabs = sections.map((section) =>
    h("button", { type: "button", class: "level-pill", "aria-pressed": String(!section.hidden), onClick: () => {
      sections.forEach((s, i) => { s.hidden = s !== section; tabs[i].setAttribute("aria-pressed", String(s === section)); });
    } }, section.dataset.label ?? ""));
  return h("div", { class: "level-tabs", role: "group", "aria-label": "Nivel" }, ...tabs);
}
