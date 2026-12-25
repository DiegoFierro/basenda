// Valida el `initData` que Telegram entrega a una Mini App (https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app).
// Solo usa WebCrypto, así que funciona igual en Deno (Edge Functions) y en Node (pruebas).

export interface TelegramUser { id: number; first_name?: string; last_name?: string; username?: string; language_code?: string }
export type Validation = { ok: true; user: TelegramUser; authDate: number } | { ok: false; reason: string };

const enc = new TextEncoder();

async function hmac(key: ArrayBuffer | Uint8Array, data: string): Promise<ArrayBuffer> {
  const k = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return crypto.subtle.sign("HMAC", k, enc.encode(data));
}
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");

/** Comparación en tiempo constante entre dos cadenas hexadecimales. */
function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

export async function validateInitData(initData: string, botToken: string, opts: { maxAgeSec?: number; now?: number } = {}): Promise<Validation> {
  if (!initData || initData.length > 4096 || !botToken) return { ok: false, reason: "datos ausentes" };
  const params = new URLSearchParams(initData);
  const given = params.get("hash");
  if (!given) return { ok: false, reason: "sin firma" };
  params.delete("hash");
  const check = [...params.entries()].map(([k, v]) => `${k}=${v}`).sort().join("\n");
  const secret = await hmac(enc.encode("WebAppData"), botToken);
  if (!safeEqual(hex(await hmac(secret, check)), given.toLowerCase())) return { ok: false, reason: "firma no válida" };

  const authDate = Number(params.get("auth_date"));
  const now = Math.floor((opts.now ?? Date.now()) / 1000);
  if (!Number.isFinite(authDate) || authDate <= 0) return { ok: false, reason: "fecha no válida" };
  if (now - authDate > (opts.maxAgeSec ?? 86_400) || authDate - now > 300) return { ok: false, reason: "datos caducados" };

  try {
    const user = JSON.parse(params.get("user") ?? "") as TelegramUser;
    if (!Number.isSafeInteger(user?.id) || user.id <= 0) return { ok: false, reason: "usuario no válido" };
    return { ok: true, user, authDate };
  } catch {
    return { ok: false, reason: "usuario no válido" };
  }
}
