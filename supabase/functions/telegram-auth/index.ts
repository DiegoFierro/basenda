// Inicia sesión con Telegram: comprueba la firma del initData con el token del bot y devuelve un token de un solo uso
// que el navegador canjea (verifyOtp) por una sesión normal de Supabase. No envía ningún correo.
// Despliegue: supabase functions deploy telegram-auth --no-verify-jwt
// Secretos:   supabase secrets set TELEGRAM_BOT_TOKEN=123456:ABC… ALLOWED_ORIGIN=https://tu-sitio.example
//             (opcional) TELEGRAM_EMAIL_DOMAIN=telegram.invalid   TELEGRAM_MAX_AGE_SEC=86400
import { createClient } from "npm:@supabase/supabase-js@2";
import { validateInitData } from "./validate.ts";

const origin = Deno.env.get("ALLOWED_ORIGIN") ?? "";
const cors = {
  "Access-Control-Allow-Origin": origin,
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
};
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  const token = Deno.env.get("TELEGRAM_BOT_TOKEN");
  if (!origin || !token) return json(500, { error: "función sin configurar" });
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST") return json(405, { error: "método no permitido" });
  if (req.headers.get("Origin") !== origin) return json(403, { error: "origen no permitido" });

  let initData = "";
  try { initData = String((await req.json())?.initData ?? ""); } catch { return json(400, { error: "petición no válida" }); }

  const v = await validateInitData(initData, token, { maxAgeSec: Number(Deno.env.get("TELEGRAM_MAX_AGE_SEC")) || 86_400 });
  if (!v.ok) return json(401, { error: v.reason });

  const email = `tg_${v.user.id}@${Deno.env.get("TELEGRAM_EMAIL_DOMAIN") ?? "telegram.invalid"}`;
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

  // la primera vez se crea la cuenta (si ya existe, el error se ignora)
  await admin.auth.admin.createUser({
    email,
    email_confirm: true,
    user_metadata: { telegram_id: v.user.id, first_name: v.user.first_name ?? null, username: v.user.username ?? null },
  });
  const { data, error } = await admin.auth.admin.generateLink({ type: "magiclink", email });
  if (error || !data?.properties?.hashed_token) return json(500, { error: "no se pudo iniciar sesión" });
  return json(200, { token_hash: data.properties.hashed_token });
});
