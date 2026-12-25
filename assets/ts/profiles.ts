/* Gestión local de perfiles múltiples con cierre de sesión explícito y al cerrar la app. */
export interface ProfileDriveMeta {
  email?: string;
  folderId?: string;
  fileId?: string;
  lastBackupAt?: number;
  autoBackup?: boolean;
}

export interface LocalProfile {
  id: string;
  name: string;
  color: string;
  pinHash?: string;
  enrolledSlugs?: string[];
  drive?: ProfileDriveMeta;
  /** ID de Telegram si el perfil se creó automáticamente al abrir la Mini App. */
  telegramId?: number;
  createdAt: number;
  updatedAt: number;
}

const PROFILES_KEY = "frasario:profiles:v1";
const SESSION_ACTIVE_KEY = "frasario:session_active_profile:v1";
const UNLOCKED_SESSION_KEY = "frasario:unlocked_profiles:v1";

export const DEFAULT_PROFILE_ID = "default";
export const PROFILE_COLORS = ["#3d57d6", "#16805c", "#b45309", "#7c3aed", "#be123c", "#0f766e"];

const uid = () =>
  typeof crypto !== "undefined" && crypto.randomUUID
    ? crypto.randomUUID().slice(0, 8)
    : Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

function defaultList(): LocalProfile[] {
  const now = Date.now();
  return [
    {
      id: DEFAULT_PROFILE_ID,
      name: "Principal",
      color: PROFILE_COLORS[0],
      drive: { autoBackup: true },
      createdAt: now,
      updatedAt: now,
    },
  ];
}

export function loadProfiles(): LocalProfile[] {
  try {
    const raw = localStorage.getItem(PROFILES_KEY);
    if (!raw) {
      const init = defaultList();
      localStorage.setItem(PROFILES_KEY, JSON.stringify(init));
      return init;
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || !parsed.length) return defaultList();
    const cleaned = parsed.filter((p): p is LocalProfile => Boolean(p && typeof p.id === "string" && typeof p.name === "string"));
    if (!cleaned.some((p) => p.id === DEFAULT_PROFILE_ID)) {
      const now = Date.now();
      cleaned.unshift({ id: DEFAULT_PROFILE_ID, name: "Principal", color: PROFILE_COLORS[0], drive: { autoBackup: true }, createdAt: now, updatedAt: now });
    }
    return cleaned;
  } catch {
    return defaultList();
  }
}

export function saveProfiles(list: LocalProfile[]): void {
  try {
    localStorage.setItem(PROFILES_KEY, JSON.stringify(list));
  } catch {
    // sin almacenamiento
  }
}

export function getSignedInProfileId(): string | null {
  try {
    const id = sessionStorage.getItem(SESSION_ACTIVE_KEY);
    if (!id) return null;
    const all = loadProfiles();
    return all.some((p) => p.id === id) ? id : null;
  } catch {
    return null;
  }
}

export function getSignedInProfile(): LocalProfile | null {
  const id = getSignedInProfileId();
  if (!id) return null;
  return loadProfiles().find((p) => p.id === id) ?? null;
}

export function getActiveProfileId(): string {
  return getSignedInProfileId() ?? DEFAULT_PROFILE_ID;
}

export function getActiveProfile(): LocalProfile {
  const signed = getSignedInProfile();
  if (signed) return signed;
  const list = loadProfiles();
  return list.find((p) => p.id === DEFAULT_PROFILE_ID) ?? list[0];
}

export function setActiveProfileId(id: string | null): void {
  try {
    if (!id) {
      sessionStorage.removeItem(SESSION_ACTIVE_KEY);
    } else {
      sessionStorage.setItem(SESSION_ACTIVE_KEY, id);
    }
  } catch {
    // sin almacenamiento
  }
}

export async function createProfile(name: string, color?: string, pin?: string): Promise<LocalProfile> {
  const cleanName = name.trim().slice(0, 32) || "Nuevo perfil";
  const list = loadProfiles();
  const c = color || PROFILE_COLORS[list.length % PROFILE_COLORS.length];
  const now = Date.now();
  const pinHash = pin && pin.trim() ? await hashPin(pin.trim()) : undefined;
  const created: LocalProfile = {
    id: `p_${uid()}`,
    name: cleanName,
    color: c,
    pinHash,
    enrolledSlugs: [],
    drive: { autoBackup: true },
    createdAt: now,
    updatedAt: now,
  };
  list.push(created);
  saveProfiles(list);
  return created;
}

export function updateProfile(id: string, patch: Partial<Omit<LocalProfile, "id" | "createdAt">>): LocalProfile | undefined {
  const list = loadProfiles();
  const idx = list.findIndex((p) => p.id === id);
  if (idx < 0) return undefined;
  const prev = list[idx];
  const updated: LocalProfile = {
    ...prev,
    ...patch,
    drive: patch.drive !== undefined ? { ...(prev.drive ?? {}), ...patch.drive } : prev.drive,
    updatedAt: Date.now(),
  };
  list[idx] = updated;
  saveProfiles(list);
  return updated;
}

export function enrollProfileCourse(profileId: string, slug: string): void {
  const list = loadProfiles();
  const prof = list.find((p) => p.id === profileId);
  if (!prof) return;
  const cur = new Set(prof.enrolledSlugs ?? []);
  if (cur.has(slug)) return;
  cur.add(slug);
  updateProfile(profileId, { enrolledSlugs: [...cur] });
}

export function unenrollProfileCourse(profileId: string, slug: string): void {
  const list = loadProfiles();
  const prof = list.find((p) => p.id === profileId);
  if (!prof) return;
  const next = (prof.enrolledSlugs ?? []).filter((s) => s !== slug);
  updateProfile(profileId, { enrolledSlugs: next });
}

export function deleteProfile(id: string): boolean {
  if (id === DEFAULT_PROFILE_ID) return false;
  const list = loadProfiles();
  if (list.length <= 1) return false;
  const next = list.filter((p) => p.id !== id);
  saveProfiles(next);
  if (getSignedInProfileId() === id) {
    setActiveProfileId(null);
  }
  return true;
}

export async function hashPin(pin: string): Promise<string> {
  if (typeof crypto !== "undefined" && crypto.subtle) {
    const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(pin));
    return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
  }
  let h = 2166136261;
  for (let i = 0; i < pin.length; i++) {
    h ^= pin.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16);
}

export function isProfileUnlockedInSession(id: string): boolean {
  try {
    const raw = sessionStorage.getItem(UNLOCKED_SESSION_KEY);
    if (!raw) return false;
    const arr = JSON.parse(raw);
    return Array.isArray(arr) && arr.includes(id);
  } catch {
    return false;
  }
}

export function markProfileUnlockedInSession(id: string): void {
  try {
    const raw = sessionStorage.getItem(UNLOCKED_SESSION_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    const set = new Set<string>(Array.isArray(parsed) ? parsed : []);
    set.add(id);
    sessionStorage.setItem(UNLOCKED_SESSION_KEY, JSON.stringify([...set]));
  } catch {
    // sin sessionStorage
  }
}

export function clearUnlockedSession(): void {
  try {
    sessionStorage.removeItem(UNLOCKED_SESSION_KEY);
  } catch {
    // sin sessionStorage
  }
}

export async function verifyProfilePin(profile: LocalProfile, pin: string): Promise<boolean> {
  const clean = pin.trim();
  if (!clean || !profile.pinHash) return false;
  const h = await hashPin(clean);
  return h === profile.pinHash;
}
