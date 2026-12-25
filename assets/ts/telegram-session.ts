/* Dentro de Telegram no hay pantalla de «crear perfil»: se abre (o crea) el perfil local de ese usuario. */
import { createProfile, getSignedInProfileId, loadProfiles, setActiveProfileId, updateProfile } from "./profiles";
import { isTelegram, telegramUser } from "./telegram";

/** Devuelve true si abrió sesión. */
export async function ensureTelegramProfile(): Promise<boolean> {
  const u = telegramUser();
  if (!isTelegram() || !u || getSignedInProfileId()) return false;
  const list = loadProfiles();
  let p = list.find((x) => x.telegramId === u.id);
  if (!p) {
    const name = [u.first_name, u.last_name].filter(Boolean).join(" ") || u.username || "Telegram";
    // el perfil «Principal» recién estrenado se aprovecha en lugar de dejar uno vacío de sobra
    const fresh = list.find((x) => x.id === "default" && !x.pinHash && !x.enrolledSlugs?.length && x.createdAt === x.updatedAt && !x.telegramId);
    p = fresh ? updateProfile(fresh.id, { name: name.slice(0, 32), telegramId: u.id }) : undefined;
    if (!p) { const c = await createProfile(name); p = updateProfile(c.id, { telegramId: u.id }) ?? c; }
  }
  if (p.pinHash) return false; // si protegió su perfil con PIN, se le pide como siempre
  setActiveProfileId(p.id);
  return true;
}
