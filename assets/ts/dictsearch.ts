import { speak, hasVoice } from "./tts";
import { h, icon } from "./ui";
import { app } from "./app";
import type { Card } from "./types";

export const fold = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/’/g, "'").toLowerCase().trim();
const bare = (t: string) => t.replace(/^(l'|d'|(el|la|los|las|le|les|un|une|una|der|die|das|il|lo|the|o|a) )/, "");
const json = <T>(path: string) => fetch(path).then((r) => (r.ok ? (r.json() as Promise<T>) : ({} as T))).catch(() => ({} as T));
let posData: Record<string, string> = {};
let audios: Record<string, Record<string, string>> = {};
export const ready = Promise.all([json<typeof posData>("collections/pos.json"), json<typeof audios>("audio/index.json")]).then(([p, a]) => { posData = p; audios = a; });
export const posOf = (c: Card) => posData[c.en.toLowerCase()] ?? "";

/** Busca solo en el idioma del curso y en español; el inglés de la hoja no cuenta. */
export function matches(c: Card, q: string, mode: string, side: string, pos: string): boolean {
  if (pos && !posOf(c).includes(pos)) return false;
  const words = [...(side === "es" ? [] : c.tgt), ...(side === "tgt" ? [] : c.src)];
  return words.some((w) => [fold(w), bare(fold(w))].some((t) =>
    mode === "exact" ? t === q : mode === "start" ? t.startsWith(q) : mode === "end" ? t.endsWith(q) : t.includes(q)));
}

export function dictRow(c: Card, slug: string, lang: string, ipa: boolean): HTMLElement {
  const listen = speaker(c, slug, lang);
  return h("div", { class: "dict-row" },
    h("div", { class: "grow" }, h("strong", { lang }, c.tgt[0]), ipa && c.ipa ? h("span", { class: "q-ipa" }, ` /${c.ipa}/`) : null,
      h("div", null, c.src.join(", ")), posOf(c) ? h("span", { class: "chip-s" }, posOf(c)) : null),
    listen);
}

export const POS = ["sustantivo", "verbo", "adjetivo", "adverbio", "preposición", "pronombre", "conjunción"];

export function speaker(c: Card, slug: string, lang: string): HTMLButtonElement {
  const b = h("button", { type: "button", class: "iconbtn speak", hidden: true, "aria-label": `Escuchar ${c.tgt[0]}`, onClick: () => {
    const file = audios[slug]?.[c.tgt[0]];
    if (file) void new Audio(`audio/${slug}/${encodeURIComponent(file)}`).play();
    else void speak(c.tgt[0], lang, app.settings.ttsRate);
  } }, icon("volume", 20));
  void Promise.all([ready, hasVoice(lang).catch(() => false)]).then(([, voice]) => { b.hidden = !voice && !audios[slug]?.[c.tgt[0]]; });
  return b;
}
