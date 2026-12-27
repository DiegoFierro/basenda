import { h, toast } from "./ui";
import { confirmDialog, promptDialog } from "./dialogs";
import { getSignedInProfile, loadProfiles, unenrollProfileCourse, verifyProfilePin } from "./profiles";
import { removeCourse } from "./store";

export interface Ficha { nombre: string; bandera: string; dato?: string; familia?: string; escritura?: string; lugar?: string; lat?: number; lon?: number; portada?: string; ruta: string }

const base = () => location.href.split("#")[0];
let fichas: Promise<Record<string, Ficha>> | null = null;
export async function getFicha(slug: string): Promise<Ficha | undefined> {
  fichas ??= fetch(new URL("collections/idiomas.json", base()).href).then((r) => r.json()).catch(() => { fichas = null; return {}; });
  return (await fichas!)[slug];
}

/** Color de portada: varía por idioma y coincide con el de su página pública (FNV-1a). */
export function coverStyle(slug: string, f?: Ficha): string {
  let n = 0x811c9dc5;
  for (const b of new TextEncoder().encode(slug)) n = Math.imul(n ^ b, 0x01000193) >>> 0;
  return `--hue:${n % 360}` + (f?.portada ? `;background-image:url('${new URL(f.portada, base()).href}')` : "");
}

/** Vista previa antes de compartir la página pública del idioma. */
export function sharePreview(slug: string, name: string, f?: Ficha): void {
  const link = new URL(`idiomas/${f?.ruta ?? slug}/`, base()).href;
  const dlg = h("dialog", { class: "share" }) as HTMLDialogElement;
  const share = async () => {
    try {
      if (navigator.share) await navigator.share({ title: `Aprende ${name} en Basenda`, url: link });
      else { await navigator.clipboard.writeText(link); toast("Enlace copiado"); }
    } catch (e) { if ((e as Error).name !== "AbortError") toast(`Copia este enlace: ${link}`); }
  };
  dlg.append(h("div", { class: "cover", style: coverStyle(slug, f) }),
    h("strong", null, `${f?.bandera ?? ""} Aprende ${name} en Basenda`), h("p", null, f?.dato ?? ""), h("small", null, link),
    h("p", { class: "row" },
      h("button", { type: "button", class: "btn btn-primary", onClick: () => void share() }, "Compartir enlace"),
      h("button", { type: "button", class: "btn btn-secondary", onClick: () => dlg.close() }, "Cerrar")));
  dlg.addEventListener("close", () => dlg.remove());
  document.body.append(dlg);
  dlg.showModal();
}

/** Advierte y, si la cuenta tiene contraseña, la exige. */
export async function confirmWithPassword(question: string, ok: string): Promise<boolean> {
  const me = getSignedInProfile();
  if (!me) return false;
  if (!me.pinHash) return confirmDialog(question, { danger: true, ok });
  const pin = await promptDialog(`${question} Escribe la contraseña de «${me.name}» para continuar.`, { secret: true, ok, danger: true });
  if (pin === null) return false;
  if (await verifyProfilePin(me, pin)) return true;
  toast("Contraseña incorrecta");
  return false;
}

/** Quita el curso de la cuenta actual; los archivos solo se borran si ninguna otra cuenta lo tiene. */
export async function deleteCourseForAccount(slug: string): Promise<boolean> {
  const me = getSignedInProfile();
  if (!me) return false;
  const shared = loadProfiles().some((p) => p.id !== me.id && (p.enrolledSlugs ?? []).includes(slug));
  if (!(await confirmWithPassword(shared ? "Se quitará este curso solo de tu cuenta." : "Se eliminará este curso de este dispositivo.", "Eliminar"))) return false;
  await removeCourse(slug);
  unenrollProfileCourse(me.id, slug);
  if (!shared && "caches" in window) {
    for (const key of await caches.keys()) {
      const cache = await caches.open(key);
      for (const req of await cache.keys()) if (req.url.includes(`/collections/${slug}/`)) await cache.delete(req);
    }
  }
  return true;
}
