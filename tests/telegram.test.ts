import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { hasLaunchParams, launchParam, rgbToHex, routeFromStartParam, startAppLink, stripLaunchParams, telegramShareUrl } from "../assets/ts/telegram";
import { validateInitData } from "../supabase/functions/telegram-auth/validate";

test("detecta y limpia los parámetros que Telegram escribe en el hash", () => {
  const h = "#tgWebAppData=query_id%3DAA%26user%3D%7B%7D&tgWebAppVersion=8.0&tgWebAppPlatform=ios&tgWebAppThemeParams=%7B%7D";
  assert.ok(hasLaunchParams(h));
  assert.equal(stripLaunchParams(h), "");
  assert.equal(stripLaunchParams("#/store&tgWebAppVersion=8.0"), "#/store");
  assert.equal(stripLaunchParams("#/c/fr"), "#/c/fr", "un hash normal no se toca");
  assert.ok(!hasLaunchParams("#/c/fr/d/1/study?x=tgWebApp"), "no confunde rutas con parámetros");
  assert.equal(launchParam("#tgWebAppStartParam=c_fr&tgWebAppVersion=8.0", "tgWebAppStartParam"), "c_fr");
});

test("enlaces directos (startapp) a rutas de la app", () => {
  assert.equal(routeFromStartParam("store"), "/store");
  assert.equal(routeFromStartParam("settings"), "/ajustes");
  assert.equal(routeFromStartParam("c_fr"), "/c/fr");
  assert.equal(routeFromStartParam("c_zh-hans"), "/c/zh-hans");
  assert.equal(routeFromStartParam("r_en"), "/c/en/review");
  for (const bad of ["", null, undefined, "c_", "c_../x", "x_fr", "c_fr/../../x", "javascript:1", "c_" + "a".repeat(40)]) assert.equal(routeFromStartParam(bad as string), null, String(bad));
});

test("enlace para compartir dentro de Telegram", () => {
  assert.equal(startAppLink("https://t.me/BasendaBot/app", "c_fr"), "https://t.me/BasendaBot/app?startapp=c_fr");
  assert.equal(startAppLink("https://evil.example/x", "c_fr"), null);
  assert.equal(startAppLink("https://t.me/BasendaBot/app", "c fr&x=1"), null);
  assert.equal(telegramShareUrl("https://a.b/c?d=1", "Hola & adiós"), "https://t.me/share/url?url=https%3A%2F%2Fa.b%2Fc%3Fd%3D1&text=Hola%20%26%20adi%C3%B3s");
});

test("color CSS a hexadecimal para la barra de Telegram", () => {
  assert.equal(rgbToHex("rgb(15, 17, 26)"), "#0f111a");
  assert.equal(rgbToHex("rgba(255, 255, 255, 1)"), "#ffffff");
  assert.equal(rgbToHex("transparent"), null);
});

/* Implementación de referencia con node:crypto, distinta a la de WebCrypto que usa la función. */
function sign(fields: Record<string, string>, token: string): string {
  const check = Object.entries(fields).map(([k, v]) => `${k}=${v}`).sort().join("\n");
  const secret = createHmac("sha256", "WebAppData").update(token).digest();
  const hash = createHmac("sha256", secret).update(check).digest("hex");
  return new URLSearchParams({ ...fields, hash }).toString();
}

test("initData: acepta una firma válida", async () => {
  const now = 1_800_000_000;
  const user = JSON.stringify({ id: 4242, first_name: "Ana", username: "ana" });
  const data = sign({ auth_date: String(now - 60), query_id: "AAH", user }, "123:ABC");
  const r = await validateInitData(data, "123:ABC", { now: now * 1000 });
  assert.ok(r.ok && r.user.id === 4242 && r.user.first_name === "Ana");
});

test("initData: rechaza firmas falsas, tokens distintos, datos manipulados y caducados", async () => {
  const now = 1_800_000_000;
  const user = JSON.stringify({ id: 1 });
  const good = sign({ auth_date: String(now), user }, "123:ABC");
  const opts = { now: now * 1000 };
  assert.deepEqual(await validateInitData(good, "123:OTHER", opts), { ok: false, reason: "firma no válida" });
  assert.deepEqual(await validateInitData(good.replace("%22id%22%3A1", "%22id%22%3A2"), "123:ABC", opts), { ok: false, reason: "firma no válida" });
  assert.equal((await validateInitData("auth_date=1&user=%7B%7D", "123:ABC", opts)).ok, false, "sin hash");
  const old = sign({ auth_date: String(now - 90_000), user }, "123:ABC");
  assert.deepEqual(await validateInitData(old, "123:ABC", opts), { ok: false, reason: "datos caducados" });
  assert.equal((await validateInitData(old, "123:ABC", { ...opts, maxAgeSec: 200_000 })).ok, true);
  const future = sign({ auth_date: String(now + 3600), user }, "123:ABC");
  assert.equal((await validateInitData(future, "123:ABC", opts)).ok, false, "fecha futura");
  const noUser = sign({ auth_date: String(now), user: "{}" }, "123:ABC");
  assert.deepEqual(await validateInitData(noUser, "123:ABC", opts), { ok: false, reason: "usuario no válido" });
  assert.equal((await validateInitData("", "123:ABC")).ok, false);
});
