import { h } from "./ui";

const PALETTES = [["matcha", "Matcha (verde)"], ["sakura", "Sakura (rosa)"], ["fuji", "Fuji (lavanda)"]];

/** Selector de tema de color; se guarda en este dispositivo. */
export function palettePicker(): HTMLElement {
  const root = document.documentElement;
  const buttons = PALETTES.map(([id, label]) => h("button", { type: "button", "aria-pressed": String((root.dataset.palette ?? "matcha") === id), onClick: () => {
    root.dataset.palette = id;
    try { localStorage.setItem("basenda:palette", id); } catch { /* sin almacenamiento */ }
    buttons.forEach((b, i) => b.setAttribute("aria-pressed", String(PALETTES[i][0] === id)));
  } }, label));
  return h("div", { class: "stack" }, h("strong", null, "Tema de color"), h("div", { class: "palettes", role: "group", "aria-label": "Tema de color" }, ...buttons));
}
