/* Voz del navegador (Web Speech). La disponibilidad depende de las voces instaladas en el dispositivo. */
import { app } from "./app";

let voicesP: Promise<SpeechSynthesisVoice[]> | null = null;

export const supported = () => typeof window !== "undefined" && "speechSynthesis" in window && typeof SpeechSynthesisUtterance !== "undefined";

export function voices(): Promise<SpeechSynthesisVoice[]> {
  if (!supported()) return Promise.resolve([]);
  voicesP ??= new Promise((resolve) => {
    const have = () => speechSynthesis.getVoices();
    if (have().length) return resolve(have());
    const done = () => { const v = have(); if (!v.length) voicesP = null; resolve(v); }; // una lista vacía no se guarda: se vuelve a preguntar
    speechSynthesis.addEventListener?.("voiceschanged", done, { once: true });
    setTimeout(done, 1500); // algunos navegadores nunca avisan
  });
  return voicesP;
}

const ALIAS: Record<string, string> = { nb: "no", iw: "he", hns: "hi" };

export function normLang(lang: string): string {
  const base = String(lang ?? "").split("-")[0].toLowerCase();
  return (ALIAS[base] ?? base).toLowerCase();
}

export async function getVoicesForLang(lang: string): Promise<SpeechSynthesisVoice[]> {
  const base = normLang(lang);
  const all = await voices();
  return all.filter((v) => v.lang.toLowerCase().replace("_", "-").startsWith(base));
}

export async function hasVoice(lang: string): Promise<boolean> {
  const list = await getVoicesForLang(lang);
  return list.length > 0;
}

export async function speak(text: string, lang: string, rate = 1): Promise<boolean> {
  if (!supported()) return false;
  const list = await getVoicesForLang(lang);
  const prefName = app.settings?.voiceByLang?.[lang] ?? app.settings?.voiceByLang?.[normLang(lang)];
  const v = (prefName ? list.find((x) => x.name === prefName) : undefined) ?? list[0];
  speechSynthesis.cancel();
  return new Promise((resolve) => {
    const u = new SpeechSynthesisUtterance(text);
    u.lang = v?.lang ?? lang;
    u.rate = rate;
    try { if (v) u.voice = v; } catch { /* voz no asignable: se usa la del idioma */ }
    u.onend = () => resolve(true);
    u.onerror = () => resolve(false);
    speechSynthesis.speak(u);
    setTimeout(() => resolve(true), 6000);
  });
}

export async function speakSlow(text: string, lang: string, baseRate = 1): Promise<boolean> {
  return speak(text, lang, Math.max(0.4, Number((baseRate * 0.65).toFixed(2))));
}

export const stopSpeaking = () => { if (supported()) speechSynthesis.cancel(); };
