import { speaker } from "./dictsearch";
import { h } from "./ui";
import type { Card } from "./types";

/** Tarjeta de aprendizaje: al tocarla se revela el significado y los apoyos. */
export function flashcard(c: Card, lang: string, ipa: boolean, extras: (HTMLElement | null)[] = []): HTMLElement {
  const back = h("div", { class: "flash-back", hidden: true }, h("p", { class: "flash-mean" }, c.src.join(", ")),
    ipa && c.def ? h("p", { class: "muted", lang: "en" }, c.def) : null, ...extras);
  const hint = h("span", { class: "muted flash-hint" }, "Toca para ver el significado");
  const flip = () => { back.hidden = !back.hidden; hint.hidden = !back.hidden; };
  return h("div", { class: "flash", onClick: (e: Event) => { if (!(e.target as HTMLElement).closest("button,a")) flip(); } },
    speaker(c, c.slug, lang),
    h("button", { type: "button", class: "flash-face", onClick: flip },
      h("span", { class: "flash-word", lang }, c.tgt[0]),
      ipa && c.ipa ? h("span", { class: "q-ipa" }, `/${c.ipa}/`) : null, hint),
    back);
}
