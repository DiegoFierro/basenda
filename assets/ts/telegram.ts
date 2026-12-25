/* Telegram Mini Apps (https://core.telegram.org/bots/webapps).
   Todo es opcional y defensivo: fuera de Telegram (o si el SDK no cargó) cada función es un no-op. */

interface TgUser { id: number; first_name?: string; last_name?: string; username?: string; language_code?: string }
interface TgWebApp {
  initData: string;
  initDataUnsafe: { user?: TgUser; start_param?: string };
  version: string;
  platform: string;
  colorScheme: "light" | "dark";
  isVersionAtLeast(v: string): boolean;
  ready(): void;
  expand(): void;
  close(): void;
  disableVerticalSwipes?(): void;
  enableClosingConfirmation?(): void;
  disableClosingConfirmation?(): void;
  setHeaderColor?(color: string): void;
  setBackgroundColor?(color: string): void;
  setBottomBarColor?(color: string): void;
  openLink(url: string, options?: { try_instant_view?: boolean }): void;
  openTelegramLink(url: string): void;
  onEvent(name: string, cb: () => void): void;
  BackButton: { show(): void; hide(): void; onClick(cb: () => void): void };
  HapticFeedback?: {
    impactOccurred(style: "light" | "medium" | "heavy" | "rigid" | "soft"): void;
    notificationOccurred(type: "error" | "success" | "warning"): void;
    selectionChanged(): void;
  };
}
declare global { interface Window { Telegram?: { WebApp?: TgWebApp } } }

const tg = (): TgWebApp | null => (typeof window !== "undefined" && window.Telegram?.WebApp) || null;
const atLeast = (v: string) => { try { return tg()?.isVersionAtLeast(v) ?? false; } catch { return false; } };

/** Verdadero solo dentro de Telegram (el SDK entrega `initData` firmado o una plataforma conocida). */
export const isTelegram = (): boolean => { const w = tg(); return !!w && (!!w.initData || w.platform !== "unknown"); };
export const telegramUser = (): TgUser | null => tg()?.initDataUnsafe?.user ?? null;
/** Cadena firmada que valida el servidor (ver supabase/functions/telegram-auth). */
export const telegramInitData = (): string => tg()?.initData ?? "";
export const telegramColorScheme = (): "light" | "dark" | null => (isTelegram() ? tg()!.colorScheme : null);

/* ───────── Parámetros de arranque (funciones puras) ───────── */

/** Telegram escribe sus parámetros en el hash (#tgWebAppData=…), que es justo donde enruta esta app. */
export const hasLaunchParams = (hash: string): boolean => /(^#|&)tgWebApp\w*=/.test(hash);

/** Quita los parámetros `tgWebApp*` y conserva el resto del hash (p. ej. «#/store»). */
export function stripLaunchParams(hash: string): string {
  const rest = hash.replace(/^#/, "").split("&").filter((p) => p && !p.startsWith("tgWebApp")).join("&");
  return rest ? "#" + rest : "";
}

export function launchParam(hash: string, name: string): string | null {
  for (const p of hash.replace(/^#/, "").split("&")) {
    const i = p.indexOf("=");
    if (i > 0 && p.slice(0, i) === name) { try { return decodeURIComponent(p.slice(i + 1)); } catch { return null; } }
  }
  return null;
}

const START_ROUTES: Record<string, string> = { store: "/store", podcast: "/podcast", wiki: "/wiki", stats: "/stats", settings: "/ajustes", dictionary: "/diccionario" };

/** Enlace directo `t.me/<bot>/<app>?startapp=<param>` → ruta de la app. Solo admite A-Z a-z 0-9 _ -. */
export function routeFromStartParam(param?: string | null): string | null {
  if (!param) return null;
  if (START_ROUTES[param]) return START_ROUTES[param];
  const m = param.match(/^([cr])_([A-Za-z0-9-]{1,32})$/);
  if (!m) return null;
  return m[1] === "c" ? `/c/${m[2]}` : `/c/${m[2]}/review`;
}

/** Enlace para compartir un curso dentro de Telegram, si el sitio conoce la URL de su Mini App. */
export function startAppLink(appUrl: string, param: string): string | null {
  return /^https:\/\/t\.me\/[\w]+(\/[\w]+)?$/.test(appUrl) && /^[A-Za-z0-9_-]{1,64}$/.test(param) ? `${appUrl}?startapp=${param}` : null;
}

export function rgbToHex(css: string): string | null {
  const m = css.match(/^rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/);
  if (!m) return null;
  return "#" + [m[1], m[2], m[3]].map((n) => Math.min(255, +n).toString(16).padStart(2, "0")).join("");
}

/* ───────── Arranque ───────── */

const START_DONE = "frasario:tg:start_done";

/** Limpia el hash, aplica el enlace directo (solo en el primer arranque de la sesión) y prepara la ventana. */
export function initTelegram(): boolean {
  const hash = location.hash;
  const w = tg();
  if (hasLaunchParams(hash)) {
    let route: string | null = null;
    try {
      if (!sessionStorage.getItem(START_DONE)) {
        route = routeFromStartParam(w?.initDataUnsafe?.start_param ?? launchParam(hash, "tgWebAppStartParam"));
        sessionStorage.setItem(START_DONE, "1");
      }
    } catch { /* sin sessionStorage */ }
    const next = route ? "#" + route : stripLaunchParams(hash);
    history.replaceState(null, "", location.pathname + location.search + next);
  }
  if (!w || !isTelegram()) return false;

  const root = document.documentElement;
  root.classList.add("tg", `tg-${w.platform}`);
  if (atLeast("6.1")) root.classList.add("tg-native-back");
  try {
    w.ready();
    w.expand();
    if (atLeast("7.7")) w.disableVerticalSwipes?.(); // evita cerrar la app al desplazar tarjetas hacia abajo
    if (atLeast("6.1")) w.BackButton.onClick(() => { if (backTarget) location.hash = "#" + backTarget; });
  } catch { /* SDK parcial */ }
  return true;
}

/* ───────── Botón Atrás nativo ───────── */

let backTarget: string | null = null;
export function setNativeBack(target: string | null): void {
  backTarget = target;
  const w = tg();
  if (!w || !atLeast("6.1")) return;
  try { target ? w.BackButton.show() : w.BackButton.hide(); } catch { /* sin botón */ }
}

/* ───────── Tema ───────── */

export function onTelegramTheme(cb: () => void): void {
  try { tg()?.onEvent("themeChanged", cb); } catch { /* sin eventos */ }
}

/** Pinta la barra superior/inferior de Telegram con el fondo real de la app. Llamar tras cambiar el tema. */
export function syncTelegramChrome(): void {
  const w = tg();
  if (!w || !isTelegram() || !atLeast("6.9")) return;
  requestAnimationFrame(() => {
    const hex = rgbToHex(getComputedStyle(document.body).backgroundColor);
    if (!hex) return;
    try { w.setHeaderColor?.(hex); w.setBackgroundColor?.(hex); if (atLeast("7.10")) w.setBottomBarColor?.(hex); } catch { /* sin colores */ }
  });
}

/* ───────── Interacción ───────── */

export type Haptic = "success" | "error" | "warning" | "light" | "select";
export function haptic(kind: Haptic): void {
  const f = tg()?.HapticFeedback;
  if (!f || !atLeast("6.1")) return;
  try {
    if (kind === "light") f.impactOccurred("light");
    else if (kind === "select") f.selectionChanged();
    else f.notificationOccurred(kind);
  } catch { /* sin háptica */ }
}

/** Pide confirmar antes de cerrar la Mini App (sesiones de estudio a medias). */
export function closingConfirmation(on: boolean): void {
  const w = tg();
  if (!w || !atLeast("6.2")) return;
  try { on ? w.enableClosingConfirmation?.() : w.disableClosingConfirmation?.(); } catch { /* sin confirmación */ }
}

/** Abre un enlace externo: navegador del sistema desde Telegram, pestaña nueva en la web. */
export function openExternal(url: string): void {
  const w = tg();
  if (w && isTelegram() && atLeast("6.1")) {
    try {
      const host = new URL(url, location.href).hostname;
      if (host === "t.me" || host === "telegram.me") w.openTelegramLink(url); else w.openLink(url);
      return;
    } catch { /* cae a window.open */ }
  }
  window.open(url, "_blank", "noopener,noreferrer");
}

/** Compartir en Telegram (funciona igual en la web y dentro de Telegram). */
export function telegramShareUrl(url: string, text: string): string {
  return `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}`;
}

/** En Telegram, los enlaces a otros sitios deben abrirse con openLink para no sacar el WebView de la app. */
export function interceptExternalLinks(): void {
  if (!isTelegram()) return;
  document.addEventListener("click", (e) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey) return;
    const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
    if (!a || a.hasAttribute("download") || !/^https?:$/.test(a.protocol) || a.origin === location.origin) return;
    e.preventDefault();
    openExternal(a.href);
  });
}

export async function copyText(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* sin permiso: se prueba el método clásico */ }
  const ta = document.createElement("textarea");
  ta.value = text; ta.setAttribute("readonly", ""); ta.style.cssText = "position:fixed;opacity:0;top:0";
  document.body.append(ta); ta.select();
  let ok = false;
  try { ok = document.execCommand("copy"); } catch { /* sin portapapeles */ }
  ta.remove();
  return ok;
}
