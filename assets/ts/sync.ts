/* Cuentas y sincronización con Supabase. Solo se incluye en el paquete si la app se compila con URL y clave. */
import { createClient, type Session, type SupabaseClient } from "@supabase/supabase-js";
import { app, applyTheme } from "./app";
import { db } from "./db";
import { activityToRow, chunk, deckToRow, iso, mergeActivity, noteToRow, remoteWins, rowToActivity, rowToDeck, rowToNote, rowToSrs, sameActivity, srsToRow, toMs, wipedByReset } from "./merge";
import { clearCardCache } from "./store";
import type { Activity, DeckState, Note, Settings, Srs } from "./types";
import { confirmDialog } from "./dialogs";

const PAGE = 1000;
const OVERLAP_MS = 2000;
const TABLES = ["resets", "cards", "decks", "notes", "activity", "settings"] as const;
type T = (typeof TABLES)[number];
const table = (t: T) => `sync_${t}`;

interface State { userId: string | null; cursors: Partial<Record<T, string>>; pushedAt: number; lastSyncAt: number | null }
export type Status = { kind: "idle" | "syncing" | "ok" | "error"; at: number | null; message?: string };

let sb: SupabaseClient | null = null;
let status: Status = { kind: "idle", at: null };
let running = false, again = false, timer = 0;

const emit = (name: string, detail?: unknown) => window.dispatchEvent(new CustomEvent("frasario:" + name, { detail }));
export const getStatus = () => status;
const setStatus = (s: Status) => { status = s; emit("sync-status", s); };

/** La clave pública (anon/publishable) es segura en el navegador; la secreta (service_role) jamás. */
function keyIsSafe(key: string): boolean {
  if (key.startsWith("sb_secret_")) return false;
  const part = key.split(".")[1];
  if (part) { try { if (JSON.parse(atob(part.replace(/-/g, "+").replace(/_/g, "/"))).role === "service_role") return false; } catch { /* no es un JWT: se acepta */ } }
  return true;
}

export const client = (): SupabaseClient | null => sb;
export const configured = () => sb !== null;

export function init() {
  if (!__SB_URL__ || !__SB_KEY__) return;
  if (!keyIsSafe(__SB_KEY__)) { console.error("Frasario: la clave configurada es secreta (service_role). Usa solo la clave pública (anon). Sincronización desactivada."); return; }
  sb = createClient(__SB_URL__, __SB_KEY__, { auth: { flowType: "pkce", persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: "frasario:auth" } });
  app.dirty = scheduleSync;
  app.signOutLocal = async () => { await sb?.auth.signOut({ scope: "local" }); };
  sb.auth.onAuthStateChange((event, session) => {
    // no se llama a Supabase dentro del callback para evitar bloqueos internos
    setTimeout(() => {
      emit("auth", { event, session });
      if (event === "SIGNED_IN" || event === "INITIAL_SESSION") { if (session) void onSession(session); }
      if (event === "SIGNED_OUT") setStatus({ kind: "idle", at: null });
    }, 0);
  });
  window.addEventListener("online", () => scheduleSync(500));
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") scheduleSync(500); });
  window.setInterval(() => { if (document.visibilityState === "visible") scheduleSync(0); }, 90_000);
}

/* ---------- estado local de sincronización ---------- */
async function loadState(): Promise<State> {
  const v = await (await db()).get<{ value: State }>("kv", "syncState");
  return v?.value ?? { userId: null, cursors: {}, pushedAt: 0, lastSyncAt: null };
}
async function saveState(s: State) { await (await db()).put("kv", { key: "syncState", value: s }); }

async function onSession(session: Session) {
  const st = await loadState();
  if (st.userId && st.userId !== session.user.id) {
    if (!(await confirmDialog("En este dispositivo hay datos de otra cuenta. Si continúas, se subirán a la cuenta con la que acabas de entrar. ¿Continuar?"))) { await sb!.auth.signOut({ scope: "local" }); return; }
    st.cursors = {}; st.pushedAt = 0;
  }
  st.userId = session.user.id;
  await saveState(st);
  scheduleSync(0);
}

function scheduleSync(delay = 4000) {
  if (!sb) return;
  clearTimeout(timer);
  timer = window.setTimeout(() => void syncNow(), delay);
}

export async function syncNow(): Promise<void> {
  if (!sb) return;
  if (running) { again = true; return; }
  const { data } = await sb.auth.getSession();
  const session = data.session;
  if (!session) return;
  running = true;
  setStatus({ kind: "syncing", at: status.at });
  try {
    const st = await loadState();
    if (st.userId !== session.user.id) { st.userId = session.user.id; st.cursors = {}; st.pushedAt = 0; }
    const t0 = Date.now();
    const changed = await pull(st);
    await push(st, session.user.id, t0);
    st.lastSyncAt = Date.now();
    await saveState(st);
    setStatus({ kind: "ok", at: st.lastSyncAt });
    if (changed) { clearCardCache(); app.refreshList(); app.refreshInfo(); emit("synced"); }
  } catch (e) {
    console.warn("Sincronización fallida", e);
    setStatus({ kind: "error", at: status.at, message: friendly(e) });
  } finally {
    running = false;
    if (again) { again = false; scheduleSync(1500); }
  }
}

/* ---------- descarga ---------- */
async function fetchPages(t: T, st: State): Promise<any[]> {
  const out: any[] = [];
  const since = st.cursors[t] ? iso(Date.parse(st.cursors[t]!) - OVERLAP_MS) : null;
  for (let from = 0; ; from += PAGE) {
    let q = sb!.from(table(t)).select("*");
    if (since) q = q.gt("synced_at", since);
    const { data, error } = await q.order("synced_at", { ascending: true }).range(from, from + PAGE - 1);
    if (error) throw error;
    out.push(...(data ?? []));
    if (!data || data.length < PAGE) break;
  }
  if (out.length) st.cursors[t] = out.reduce((m, r) => (r.synced_at > m ? r.synced_at : m), out[0].synced_at);
  return out;
}

async function pull(st: State): Promise<boolean> {
  const d = await db();
  let changed = false;
  const resets = ((await d.get<{ value: Record<string, number> }>("kv", "resets"))?.value) ?? {};

  // 1) reinicios de curso: borran en este dispositivo lo anterior a ese momento
  const resetRows = await fetchPages("resets", st);
  for (const r of resetRows) {
    const at = toMs(r.reset_at)!;
    if ((resets[r.slug] ?? 0) >= at) continue;
    resets[r.slug] = at; changed = true;
    const [srsRows, deckRows, actRows, noteRows] = await Promise.all([
      d.bySlug<Srs>("srs", r.slug),
      d.bySlug<DeckState>("decks", r.slug),
      d.bySlug<Activity>("activity", r.slug),
      d.bySlug<Note>("notes", r.slug),
    ]);
    const clearedNotes = noteRows.filter((x) => wipedByReset(x.updated, at) && !x.deleted).map((x) => ({ ...x, text: "", deleted: true }));
    await Promise.all([
      ...srsRows.filter((s) => wipedByReset(s.updated, at)).map((s) => d.del("srs", s.id)),
      ...deckRows.filter((x) => wipedByReset(x.updated, at)).map((x) => d.del("decks", x.id)),
      ...actRows.filter((x) => wipedByReset(x.updated, at)).map((x) => d.del("activity", x.id)),
      clearedNotes.length ? d.putMany("notes", clearedNotes) : Promise.resolve(),
    ]);
  }
  await d.put("kv", { key: "resets", value: resets });

  // 2–6) descargar tablas independientes y sus instantáneas locales en paralelo
  const [localSrsArr, remoteCards, localDecksArr, remoteDecks, localNotesArr, remoteNotes, localActArr, remoteAct, remoteSettings] = await Promise.all([
    d.all<Srs>("srs"),
    fetchPages("cards", st),
    d.all<DeckState>("decks"),
    fetchPages("decks", st),
    d.all<Note>("notes"),
    fetchPages("notes", st),
    d.all<Activity>("activity"),
    fetchPages("activity", st),
    fetchPages("settings", st),
  ]);

  const localSrs = new Map(localSrsArr.map((s) => [s.id, s]));
  const srs: Srs[] = [];
  for (const r of remoteCards) { const s = rowToSrs(r); if (!wipedByReset(s.updated, resets[s.slug]) && remoteWins(localSrs.get(s.id)?.updated, s.updated)) srs.push(s); }

  const localDecks = new Map(localDecksArr.map((x) => [x.id, x]));
  const decks: DeckState[] = [];
  for (const r of remoteDecks) { const x = rowToDeck(r); if (!wipedByReset(x.updated, resets[x.slug]) && remoteWins(localDecks.get(x.id)?.updated, x.updated)) decks.push(x); }

  const localNotes = new Map(localNotesArr.map((x) => [x.id, x]));
  const notes: Note[] = [];
  for (const r of remoteNotes) { const x = rowToNote(r); if (!wipedByReset(x.updated, resets[x.slug]) && remoteWins(localNotes.get(x.id)?.updated, x.updated)) notes.push(x); }

  const localAct = new Map(localActArr.map((x) => [x.id, x]));
  const acts: Activity[] = [];
  for (const r of remoteAct) {
    const x = rowToActivity(r); if (wipedByReset(x.updated, resets[x.slug])) continue;
    const cur = localAct.get(x.id), merged = mergeActivity(cur, x);
    if (!cur || !sameActivity(cur, merged)) acts.push(merged);
  }

  await Promise.all([
    srs.length ? d.putMany("srs", srs) : Promise.resolve(),
    decks.length ? d.putMany("decks", decks) : Promise.resolve(),
    notes.length ? d.putMany("notes", notes) : Promise.resolve(),
    acts.length ? d.putMany("activity", acts) : Promise.resolve(),
  ]);
  if (srs.length || decks.length || notes.length || acts.length) changed = true;

  // 6) ajustes
  for (const r of remoteSettings) {
    const cur = await d.get<{ updated_at?: number }>("kv", "settings");
    const at = toMs(r.updated_at)!;
    if (remoteWins(cur?.updated_at, at)) {
      const value = { ...app.settings, ...(r.value as Partial<Settings>) };
      await d.put("kv", { key: "settings", value, updated_at: at });
      Object.assign(app.settings, value); applyTheme(value.theme); changed = true;
      try { value.theme === "system" ? localStorage.removeItem("frasario:theme") : localStorage.setItem("frasario:theme", value.theme); } catch { /* sin almacenamiento */ }
    }
  }
  return changed;
}

/* ---------- subida ---------- */
async function upsert(t: T, rows: object[], onConflict: string) {
  for (const part of chunk(rows, 500)) {
    const { error } = await sb!.from(table(t)).upsert(part, { onConflict });
    if (error) throw error;
  }
}

async function push(st: State, userId: string, t0: number) {
  const d = await db(), since = st.pushedAt;
  const resets = ((await d.get<{ value: Record<string, number> }>("kv", "resets"))?.value) ?? {};

  // reinicios: primero se borra lo remoto de ese curso y luego se registra el reinicio
  const fresh = Object.entries(resets).filter(([, at]) => at > since);
  for (const [slug, at] of fresh) for (const t of ["cards", "decks", "activity"] as const) {
    const del = await sb!.from(table(t)).delete().eq("slug", slug).lte("updated_at", iso(at));
    if (del.error) throw del.error;
  }
  if (fresh.length) await upsert("resets", fresh.map(([slug, at]) => ({ user_id: userId, slug, reset_at: iso(at) })), "user_id,slug");

  const [allSrs, allDecks, allNotes, allActs, set] = await Promise.all([
    d.all<Srs>("srs"),
    d.all<DeckState>("decks"),
    d.all<Note>("notes"),
    d.all<Activity>("activity"),
    d.get<{ value: Settings; updated_at?: number }>("kv", "settings"),
  ]);
  const srs = allSrs.filter((s) => s.updated > since && !wipedByReset(s.updated, resets[s.slug]));
  const decks = allDecks.filter((x) => x.updated > since && !wipedByReset(x.updated, resets[x.slug]));
  const notes = allNotes.filter((x) => x.updated > since);
  const acts = allActs.filter((x) => x.updated > since && !wipedByReset(x.updated, resets[x.slug]) && x.reviews + x.tests + x.learned > 0);
  await Promise.all([
    srs.length ? upsert("cards", srs.map((s) => srsToRow(s, userId)), "user_id,slug,pos") : Promise.resolve(),
    decks.length ? upsert("decks", decks.map((x) => deckToRow(x, userId)), "user_id,slug,deck") : Promise.resolve(),
    notes.length ? upsert("notes", notes.map((x) => noteToRow(x, userId)), "user_id,slug,pos") : Promise.resolve(),
    acts.length ? upsert("activity", acts.map((x) => activityToRow(x, userId)), "user_id,slug,day") : Promise.resolve(),
    set && (set.updated_at ?? 0) > since ? upsert("settings", [{ user_id: userId, value: set.value, updated_at: iso(set.updated_at!) }], "user_id") : Promise.resolve(),
  ]);
  st.pushedAt = t0;
}

/* ---------- autenticación ---------- */
const redirect = () => location.origin + location.pathname;
export async function signUp(email: string, password: string) { return sb!.auth.signUp({ email, password, options: { emailRedirectTo: redirect() } }); }
export async function signIn(email: string, password: string) { return sb!.auth.signInWithPassword({ email, password }); }
export async function magicLink(email: string) { return sb!.auth.signInWithOtp({ email, options: { emailRedirectTo: redirect(), shouldCreateUser: true } }); }
/** Entra con la identidad de Telegram: el servidor valida la firma del initData y devuelve un token de un solo uso. */
export async function signInWithTelegram(initData: string) {
  const { data, error } = await sb!.functions.invoke("telegram-auth", { method: "POST", body: { initData } });
  if (error) return { data: { user: null, session: null }, error };
  return sb!.auth.verifyOtp({ token_hash: data.token_hash, type: "magiclink" });
}
export async function resetPassword(email: string) { return sb!.auth.resetPasswordForEmail(email, { redirectTo: redirect() }); }
export async function updatePassword(password: string) { return sb!.auth.updateUser({ password }); }
export async function signOut(everywhere: boolean) { return sb!.auth.signOut({ scope: everywhere ? "global" : "local" }); }
export async function currentSession() { return (await sb?.auth.getSession())?.data.session ?? null; }

export async function deleteAccount(): Promise<void> {
  const { error } = await sb!.functions.invoke("delete-account", { method: "POST" });
  if (error) throw error;
  await sb!.auth.signOut({ scope: "local" });
  const d = await db(); await d.del("kv", "syncState");
}

export function friendly(e: unknown): string {
  const any = e as { message?: string; code?: string; status?: number; name?: string };
  const m = `${any?.code ?? ""} ${any?.message ?? ""}`.toLowerCase();
  if (!navigator.onLine || m.includes("failed to fetch") || m.includes("networkerror") || m.includes("load failed")) return "Sin conexión. Se reintentará solo.";
  if (m.includes("invalid_credentials") || m.includes("invalid login")) return "Correo o contraseña incorrectos.";
  if (m.includes("email_not_confirmed")) return "Confirma tu correo antes de entrar (revisa también el spam).";
  if (m.includes("rate") || any?.status === 429) return "Demasiados intentos. Espera un momento e inténtalo de nuevo.";
  if (m.includes("weak_password") || m.includes("password")) return "La contraseña es demasiado débil. Usa al menos 10 caracteres con mayúsculas, minúsculas y números.";
  if (m.includes("jwt") || any?.status === 401) return "La sesión expiró. Vuelve a entrar.";
  if (m.includes("cuota") || any?.code === "54000") return "Alcanzaste el límite de datos de tu cuenta.";
  return "No se pudo completar la operación. Inténtalo de nuevo.";
}

/** Sella una marca de tiempo actualizada en milisegundos para control de concurrencia local. */
export const stampUpdated = <T extends { updated?: number }>(record: T): T & { updated: number } => ({
  ...record,
  updated: Date.now(),
});
