// Elimina la cuenta de quien hace la llamada. Corre en el servidor de Supabase (Edge Function, Deno).
// Despliegue: supabase functions deploy delete-account   (ver replica/backend.md)
// Variables: SUPABASE_URL, SUPABASE_ANON_KEY y SUPABASE_SERVICE_ROLE_KEY las inyecta Supabase.
// ALLOWED_ORIGIN: origen exacto de tu sitio, p. ej. https://frasario.example  (supabase secrets set ALLOWED_ORIGIN=...)
import { createClient } from "npm:@supabase/supabase-js@2";

const origin = Deno.env.get("ALLOWED_ORIGIN") ?? "";
const cors = {
  "Access-Control-Allow-Origin": origin,
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
};
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (!origin) return json(500, { error: "ALLOWED_ORIGIN no configurado" });
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST") return json(405, { error: "método no permitido" });
  if (req.headers.get("Origin") !== origin) return json(403, { error: "origen no permitido" });

  const token = req.headers.get("Authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) return json(401, { error: "sin sesión" });

  const url = Deno.env.get("SUPABASE_URL")!;
  const asUser = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: `Bearer ${token}` } } });
  const { data, error } = await asUser.auth.getUser(token);
  if (error || !data.user) return json(401, { error: "sesión no válida" });

  const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const del = await admin.auth.admin.deleteUser(data.user.id); // las tablas sync_* se borran en cascada
  if (del.error) return json(500, { error: "no se pudo eliminar la cuenta" });
  return json(200, { ok: true });
});
