/* Respaldo privado en Google Drive por perfil usando OAuth 2.0 (scope drive.file).
   Cada usuario autoriza solo la carpeta y archivos creados por Basenda en su propia cuenta. */
import { app, applyAppearance } from "./app";
import {
  clearUnlockedSession,
  createProfile,
  deleteProfile,
  getActiveProfile,
  getActiveProfileId,
  getSignedInProfile,
  getSignedInProfileId,
  loadProfiles,
  setActiveProfileId,
  updateProfile,
  verifyProfilePin,
  type LocalProfile,
} from "./profiles";
import { exportBackup, importBackup } from "./store";
import { sanitizeSlug } from "./ui";
import { isTelegram } from "./telegram";

const DRIVE_SCOPE = "https://www.googleapis.com/auth/drive.file";
const FOLDER_NAME = "Basenda";
const GIS_SCRIPT_SRC = "https://accounts.google.com/gsi/client";

interface TokenEntry {
  token: string;
  email?: string;
  expiresAt: number;
}

const tokensByProfile = new Map<string, TokenEntry>();
let autoBackupTimer = 0;

const emit = (name: string, detail?: unknown) => {
  window.dispatchEvent(new CustomEvent("basenda:" + name, { detail }));
};

export function isDriveConfigured(): boolean {
  // el inicio de sesión de Google abre otra ventana y no puede devolver el permiso a un WebView de Telegram
  return !isTelegram() && typeof __GDRIVE_CLIENT_ID__ === "string" && __GDRIVE_CLIENT_ID__.trim().length > 0;
}

function loadGisScript(): Promise<void> {
  return new Promise((resolve, reject) => {
    const g = (window as any).google;
    if (g?.accounts?.oauth2) return resolve();
    const existing = document.querySelector(`script[src="${GIS_SCRIPT_SRC}"]`) as HTMLScriptElement | null;
    if (existing) {
      existing.addEventListener("load", () => resolve(), { once: true });
      existing.addEventListener("error", () => reject(new Error("No se pudo cargar Google Identity Services.")), { once: true });
      return;
    }
    const s = document.createElement("script");
    s.src = GIS_SCRIPT_SRC;
    s.async = true;
    s.defer = true;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error("No se pudo cargar Google Identity Services."));
    document.head.appendChild(s);
  });
}

async function fetchGoogleEmail(accessToken: string): Promise<string | undefined> {
  try {
    const r = await fetch("https://www.googleapis.com/oauth2/v3/userinfo", {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!r.ok) return undefined;
    const j = await r.json();
    return typeof j?.email === "string" ? j.email : undefined;
  } catch {
    return undefined;
  }
}

export function getCachedDriveToken(profileId: string): string | null {
  const entry = tokensByProfile.get(profileId);
  if (!entry) return null;
  if (Date.now() >= entry.expiresAt - 15_000) {
    tokensByProfile.delete(profileId);
    return null;
  }
  return entry.token;
}

export function disconnectDriveSession(profileId: string): void {
  const entry = tokensByProfile.get(profileId);
  if (entry?.token) {
    try {
      (window as any).google?.accounts?.oauth2?.revoke?.(entry.token, () => {});
    } catch {
      // ignorar
    }
    tokensByProfile.delete(profileId);
  }
}

const DEFAULT_OAUTH_REDIRECT = () => location.origin + location.pathname;

function openDirectGoogleAuth(profileId: string, loginHint?: string): void {
  const clientId = isDriveConfigured() ? __GDRIVE_CLIENT_ID__.trim() : "basenda-direct-drive";
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: DEFAULT_OAUTH_REDIRECT(),
    response_type: "token",
    scope: DRIVE_SCOPE,
    include_granted_scopes: "true",
    state: JSON.stringify({ profileId, ts: Date.now() }),
  });
  if (loginHint) params.set("login_hint", loginHint);
  window.open(`https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`, "_blank", "noopener,noreferrer");
}

export async function authorizeDrive(profileId: string, interactive = true, loginHint?: string): Promise<string> {
  if (!isDriveConfigured()) {
    if (interactive) {
      openDirectGoogleAuth(profileId, loginHint);
      return "";
    }
    throw new Error("Conecta tu cuenta de Google Drive desde el botón correspondiente.");
  }
  const cached = getCachedDriveToken(profileId);
  if (cached) return cached;

  await loadGisScript();
  const oauth2 = (window as any).google?.accounts?.oauth2;
  if (!oauth2?.initTokenClient) {
    throw new Error("Google Identity Services no está disponible.");
  }

  return new Promise<string>((resolve, reject) => {
    const client = oauth2.initTokenClient({
      client_id: __GDRIVE_CLIENT_ID__.trim(),
      scope: DRIVE_SCOPE,
      prompt: interactive ? "" : "none",
      hint: loginHint,
      callback: async (resp: any) => {
        if (resp?.error || !resp?.access_token) {
          reject(new Error(resp?.error_description || resp?.error || "Autorización cancelada."));
          return;
        }
        const expiresInSec = Number(resp.expires_in) || 3600;
        const email = await fetchGoogleEmail(resp.access_token);
        tokensByProfile.set(profileId, {
          token: resp.access_token,
          email,
          expiresAt: Date.now() + expiresInSec * 1000,
        });
        updateProfile(profileId, {
          drive: {
            email: email ?? loadProfiles().find((p) => p.id === profileId)?.drive?.email,
          },
        });
        emit("drive-auth", { profileId, email });
        resolve(resp.access_token);
      },
      error_callback: (err: any) => {
        reject(new Error(err?.message || "No se pudo conectar con Google Drive."));
      },
    });
    client.requestAccessToken({ prompt: interactive ? (loginHint ? "" : "consent") : "none" });
  });
}

async function driveFetch(token: string, url: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers ?? {});
  headers.set("Authorization", `Bearer ${token}`);
  return fetch(url, { ...init, headers });
}

async function ensureAppFolder(token: string, profile: LocalProfile): Promise<string> {
  if (profile.drive?.folderId) {
    const check = await driveFetch(
      token,
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(profile.drive.folderId)}?fields=id,trashed`
    );
    if (check.ok) {
      const meta = await check.json();
      if (!meta?.trashed && meta?.id) return meta.id;
    }
  }

  const profileFolderName = `${FOLDER_NAME} - ${profile.name} (${profile.id})`;
  const q = encodeURIComponent(
    `name = '${profileFolderName.replace(/'/g, "\\'")}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`
  );
  const searchRes = await driveFetch(
    token,
    `https://www.googleapis.com/drive/v3/files?q=${q}&spaces=drive&fields=files(id,name)`
  );
  if (searchRes.ok) {
    const data = await searchRes.json();
    const existing = data?.files?.[0]?.id;
    if (existing) {
      updateProfile(profile.id, { drive: { folderId: existing } });
      return existing;
    }
  }

  const createRes = await driveFetch(token, "https://www.googleapis.com/drive/v3/files?fields=id", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: profileFolderName,
      mimeType: "application/vnd.google-apps.folder",
    }),
  });
  if (!createRes.ok) {
    throw new Error("No se pudo crear la carpeta «Basenda» en Google Drive.");
  }
  const created = await createRes.json();
  updateProfile(profile.id, { drive: { folderId: created.id } });
  return created.id;
}

const backupFileNameFor = (profile: LocalProfile) =>
  `basenda-respaldo-${sanitizeSlug(profile.name)}-${profile.id}.json`;

async function findBackupFile(token: string, folderId: string, fileName: string, knownFileId?: string): Promise<string | null> {
  if (knownFileId) {
    const check = await driveFetch(
      token,
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(knownFileId)}?fields=id,trashed`
    );
    if (check.ok) {
      const m = await check.json();
      if (!m?.trashed && m?.id) return m.id;
    }
  }
  const q = encodeURIComponent(
    `name = '${fileName}' and '${folderId}' in parents and trashed = false`
  );
  const res = await driveFetch(
    token,
    `https://www.googleapis.com/drive/v3/files?q=${q}&spaces=drive&fields=files(id,name,modifiedTime)`
  );
  if (!res.ok) return null;
  const json = await res.json();
  return json?.files?.[0]?.id ?? null;
}

export async function backupProfileToDrive(profileId = getActiveProfileId(), interactive = true): Promise<{ fileId: string; at: number }> {
  const profile = loadProfiles().find((p) => p.id === profileId);
  if (!profile) throw new Error("Perfil no encontrado.");
  const token = await authorizeDrive(profile.id, interactive, profile.drive?.email);
  if (!token) {
    return { fileId: profile.drive?.fileId ?? "", at: Date.now() };
  }
  const folderId = await ensureAppFolder(token, profile);
  const fileName = backupFileNameFor(profile);
  const existingFileId = await findBackupFile(token, folderId, fileName, profile.drive?.fileId);

  const payloadObj = JSON.parse(await exportBackup());
  payloadObj.profile = { id: profile.id, name: profile.name };
  const bodyStr = JSON.stringify(payloadObj);

  const boundary = "basenda_drive_boundary_" + Date.now().toString(36);
  const metadata = existingFileId
    ? { name: fileName, mimeType: "application/json" }
    : { name: fileName, mimeType: "application/json", parents: [folderId] };

  const multipartBody =
    `--${boundary}
` +
    `Content-Type: application/json; charset=UTF-8

` +
    `${JSON.stringify(metadata)}
` +
    `--${boundary}
` +
    `Content-Type: application/json; charset=UTF-8

` +
    `${bodyStr}
` +
    `--${boundary}--`;

  const uploadUrl = existingFileId
    ? `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(existingFileId)}?uploadType=multipart&fields=id,modifiedTime`
    : `https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,modifiedTime`;

  const res = await driveFetch(token, uploadUrl, {
    method: existingFileId ? "PATCH" : "POST",
    headers: { "Content-Type": `multipart/related; boundary=${boundary}` },
    body: multipartBody,
  });

  if (!res.ok) {
    throw new Error("Error al subir el respaldo a Google Drive.");
  }
  const uploaded = await res.json();
  const at = Date.now();
  updateProfile(profile.id, {
    drive: {
      fileId: uploaded.id || existingFileId || undefined,
      lastBackupAt: at,
    },
  });
  emit("drive-backup", { profileId: profile.id, at });
  return { fileId: uploaded.id, at };
}

export async function restoreProfileFromDrive(profileId = getActiveProfileId(), interactive = true): Promise<{ importedAt?: string }> {
  const profile = loadProfiles().find((p) => p.id === profileId);
  if (!profile) throw new Error("Perfil no encontrado.");
  const token = await authorizeDrive(profile.id, interactive, profile.drive?.email);
  if (!token) {
    return {};
  }
  const folderId = await ensureAppFolder(token, profile);
  const fileName = backupFileNameFor(profile);
  const fileId = await findBackupFile(token, folderId, fileName, profile.drive?.fileId);
  if (!fileId) {
    throw new Error(`No se encontró un respaldo exclusivo de la cuenta «${profile.name}» en su carpeta de Google Drive.`);
  }

  const dl = await driveFetch(
    token,
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`
  );
  if (!dl.ok) {
    throw new Error("No se pudo descargar el respaldo desde Google Drive.");
  }
  const text = await dl.text();
  await importBackup(text);
  updateProfile(profile.id, { drive: { fileId, lastBackupAt: Date.now() } });
  const parsed = JSON.parse(text);
  return { importedAt: parsed?.at };
}

export function scheduleDriveAutoBackup(delayMs = 15_000): void {
  if (!isDriveConfigured()) return;
  const p = getActiveProfile();
  if (!p || p.drive?.autoBackup === false) return;
  if (!getCachedDriveToken(p.id)) return;
  window.clearTimeout(autoBackupTimer);
  autoBackupTimer = window.setTimeout(() => {
    void backupProfileToDrive(p.id, false).catch(() => {
      // respaldo silencioso en segundo plano
    });
  }, delayMs);
}

export function isUserSignedIn(): boolean {
  return getSignedInProfileId() !== null;
}

export async function switchActiveProfile(targetId: string, pin?: string, skipPinCheck = false): Promise<boolean> {
  const list = loadProfiles();
  const target = list.find((p) => p.id === targetId);
  if (!target) return false;

  if (target.pinHash && !skipPinCheck) {
    const ok = await verifyProfilePin(target, pin ?? "");
    if (!ok) return false;
  }

  const prevId = getSignedInProfileId();
  if (prevId && prevId !== target.id) {
    disconnectDriveSession(prevId);
  }

  setActiveProfileId(target.id);
  const { getSettings } = await import("./store");
  app.settings = await getSettings();
  applyAppearance(app.settings);
  emit("profile-changed", { profile: target, signedIn: true });
  app.refreshList();
  app.rerender();
  return true;
}

export async function logoutActiveProfile(): Promise<void> {
  const prevId = getSignedInProfileId();
  if (prevId) {
    disconnectDriveSession(prevId);
  }
  clearUnlockedSession();
  setActiveProfileId(null);
  const { DEFAULT_SETTINGS } = await import("./types");
  app.settings = { ...DEFAULT_SETTINGS };
  applyAppearance(app.settings);
  emit("profile-changed", { profile: null, signedIn: false });
  app.refreshList();
  app.rerender();
}

export async function createAndSwitchProfile(name: string, color?: string, pin?: string): Promise<LocalProfile> {
  const created = await createProfile(name, color, pin);
  await switchActiveProfile(created.id, undefined, true);
  return created;
}

export async function removeProfileAndDb(profileId: string): Promise<boolean> {
  if (profileId === getActiveProfileId()) {
    const list = loadProfiles();
    const fallback = list.find((p) => p.id !== profileId);
    if (fallback?.pinHash) {
      await logoutActiveProfile();
    } else if (fallback) {
      await switchActiveProfile(fallback.id);
    }
  }
  disconnectDriveSession(profileId);
  const ok = deleteProfile(profileId);
  if (ok) {
    const { deleteProfileDb } = await import("./db");
    await deleteProfileDb(profileId);
    emit("profile-changed", { deletedId: profileId });
    app.refreshList();
    app.rerender();
  }
  return ok;
}

export { clearUnlockedSession, getActiveProfile, getActiveProfileId, getSignedInProfile, getSignedInProfileId, loadProfiles, updateProfile };
