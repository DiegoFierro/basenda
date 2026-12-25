/* Teclados virtuales y barras de diacríticos para sistemas de escritura. */
import { h } from "./ui";
import type { Card } from "./types";

export const VIRTUAL_KEYBOARDS: Record<string, string[][]> = {
  // Cirílico (Ruso, Ucraniano, Búlgaro, etc.)
  cyrillic: [
    ["й", "ц", "у", "к", "е", "н", "г", "ш", "щ", "з", "х", "ъ"],
    ["ф", "ы", "в", "а", "п", "р", "о", "л", "д", "ж", "э"],
    ["я", "ч", "с", "м", "и", "т", "ь", "б", "ю", "є", "і", "ї"],
  ],
  // Griego
  greek: [
    ["ε", "ρ", "τ", "υ", "θ", "ι", "ο", "π"],
    ["α", "σ", "δ", "φ", "γ", "η", "ξ", "κ", "λ"],
    ["ζ", "χ", "ψ", "ω", "β", "ν", "μ", "ς"],
  ],
  // Árabe
  arabic: [
    ["ض", "ص", "ث", "ق", "ف", "غ", "ع", "ه", "خ", "ح", "ج"],
    ["ش", "س", "ي", "ب", "ل", "ا", "ت", "ن", "م", "ك", "ط"],
    ["ئ", "ء", "ؤ", "ر", "لا", "ى", "ة", "و", "ز", "ظ"],
  ],
  // Hebreo
  hebrew: [
    ["ק", "ר", "א", "ט", "ו", "ן", "ם", "פ"],
    ["ש", "ד", "ג", "כ", "ע", "י", "ח", "ל", "ך", "ף"],
    ["ז", "ס", "ב", "ה", "נ", "מ", "צ", "ת", "ץ"],
  ],
};

const NON_LATIN_LANG_MAP: Record<string, string> = {
  ru: "cyrillic", uk: "cyrillic", be: "cyrillic", bg: "cyrillic", mk: "cyrillic", sr: "cyrillic",
  el: "greek",
  ar: "arabic", "egyptian-arabic": "arabic",
  he: "hebrew",
};

export const COMMON_DIACRITICS: Record<string, string[]> = {
  fr: ["é", "è", "ê", "ë", "à", "â", "ç", "î", "ï", "ô", "ù", "û", "œ"],
  de: ["ä", "ö", "ü", "ß"],
  pt: ["á", "à", "â", "ã", "é", "ê", "í", "ó", "ô", "õ", "ú", "ç"],
  it: ["à", "è", "é", "ì", "ò", "ó", "ù", "ú"],
  es: ["á", "é", "í", "ó", "ú", "ü", "ñ"],
  pl: ["ą", "ć", "ę", "ł", "ń", "ó", "ś", "ź", "ż"],
  cs: ["á", "č", "ď", "é", "ě", "í", "ň", "ó", "ř", "š", "ť", "ú", "ů", "ý", "ž"],
  ro: ["ă", "â", "î", "ș", "ț"],
  sv: ["å", "ä", "ö"],
  da: ["æ", "ø", "å"],
  no: ["æ", "ø", "å"],
  fi: ["ä", "ö"],
  hu: ["á", "é", "í", "ó", "ö", "ő", "ú", "ü", "ű"],
  tr: ["ç", "ğ", "ı", "ö", "ş", "ü"],
  eo: ["ĉ", "ĝ", "ĥ", "ĵ", "ŝ", "ŭ"],
};

export function getDiacriticsForCard(c: Card, lang: string): string[] {
  const base = String(lang ?? "").split("-")[0].toLowerCase();
  const standard = COMMON_DIACRITICS[base] ?? COMMON_DIACRITICS[lang] ?? [];
  const fromCard: string[] = [];
  for (const t of c.tgt) {
    for (const ch of t.toLowerCase()) {
      if (/[^\x00-\x7F\s\p{P}]/u.test(ch) && !fromCard.includes(ch)) {
        fromCard.push(ch);
      }
    }
  }
  return [...new Set([...fromCard, ...standard])].slice(0, 16);
}

export function isNonLatinLang(lang: string): boolean {
  const base = String(lang ?? "").split("-")[0].toLowerCase();
  return base in NON_LATIN_LANG_MAP || lang in NON_LATIN_LANG_MAP;
}

export function insertAtCursor(input: HTMLInputElement, text: string) {
  const start = input.selectionStart ?? input.value.length;
  const end = input.selectionEnd ?? input.value.length;
  input.value = input.value.slice(0, start) + text + input.value.slice(end);
  const nextPos = start + text.length;
  input.setSelectionRange(nextPos, nextPos);
  input.focus();
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

export function renderInputAccessories(
  input: HTMLInputElement,
  c: Card,
  lang: string,
  onTranslitToggle?: () => void
): HTMLElement {
  const wrap = h("div", { class: "input-accessories" });
  const base = String(lang ?? "").split("-")[0].toLowerCase();
  const keyboardType = NON_LATIN_LANG_MAP[base] ?? NON_LATIN_LANG_MAP[lang];

  if (keyboardType && VIRTUAL_KEYBOARDS[keyboardType]) {
    const kbdContainer = h("div", { class: "virtual-keyboard", role: "toolbar", "aria-label": "Teclado virtual" });
    for (const row of VIRTUAL_KEYBOARDS[keyboardType]) {
      const rowEl = h("div", { class: "kbd-row" });
      for (const char of row) {
        rowEl.append(
          h("button", {
            class: "kbd-key",
            type: "button",
            tabindex: -1,
            onClick: () => insertAtCursor(input, char),
          }, char)
        );
      }
      kbdContainer.append(rowEl);
    }
    wrap.append(kbdContainer);
  } else {
    const accents = getDiacriticsForCard(c, lang);
    if (accents.length > 0) {
      const bar = h("div", { class: "accent-bar", role: "toolbar", "aria-label": "Caracteres especiales" },
        ...accents.map((ch) => h("button", {
          class: "accent-btn",
          type: "button",
          tabindex: -1,
          "aria-label": `Insertar ${ch}`,
          onClick: () => insertAtCursor(input, ch),
        }, ch))
      );
      wrap.append(bar);
    }
  }

  return wrap;
}
