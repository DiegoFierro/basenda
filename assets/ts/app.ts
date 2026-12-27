import { DEFAULT_SETTINGS, type Settings } from "./types";
import { syncTelegramChrome, telegramColorScheme } from "./telegram";

export interface View { title: string; head?: HTMLElement; el: HTMLElement; cleanup?: () => void; info?: HTMLElement | null; actions?: HTMLElement[]; focus?: boolean; back?: string }

export const app = {
  settings: { ...DEFAULT_SETTINGS } as Settings,
  refreshList: (() => {}) as () => void,
  refreshInfo: (() => {}) as () => void,
  /** Vuelve a dibujar la pantalla actual. */
  rerender: (() => {}) as () => void,
  /** Avisa de que hay datos locales nuevos para sincronizar (lo reemplaza sync.ts si está activo). */
  dirty: (() => {}) as () => void,
  /** Cierra la sesión solo en este dispositivo (lo reemplaza sync.ts si está activo). */
  signOutLocal: (async () => {}) as () => Promise<void>,
};

export const go = (path: string) => { location.hash = "#" + path; };

export function applyTheme(t: Settings["theme"]) {
  const tgScheme = t === "system" ? telegramColorScheme() : null; // en Telegram, «sistema» sigue el tema del chat
  if (t === "system" && !tgScheme) delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = tgScheme ?? t;
  syncTelegramChrome();
}

export function applyAppearance(s: Settings) {
  applyTheme(s.theme);
  if (s.fontSize) document.documentElement.dataset.fontSize = s.fontSize;
  if (s.fontFamily) document.documentElement.dataset.fontFamily = s.fontFamily;
}

const displayNamesEs = (() => {
  try { return new Intl.DisplayNames(["es"], { type: "language" }); } catch { return null; }
})();

export const langName = (code: string) => {
  try { return displayNamesEs?.of(code) ?? code; } catch { return code; }
};
export const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
