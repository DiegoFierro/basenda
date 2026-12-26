import { isUserSignedIn } from "./gdrive";
import { app, applyAppearance, langName, type View } from "./app";
import { isFullCourseCertUnlocked, isLevelCertUnlocked } from "./certificate";
import { exportBackup, getLevelExams, getPlacementExam, importBackup, listCourses, resetAll, saveSettings } from "./store";
import { download, h, icon, sanitizeSlug, toast } from "./ui";
import { getVoicesForLang, speak } from "./tts";
import { CEFR_LEVELS, type Settings } from "./types";
import {
  authorizeDrive,
  backupProfileToDrive,
  disconnectDriveSession,
  getActiveProfile,
  getCachedDriveToken,
  isDriveConfigured,
  loadProfiles,
  removeProfileAndDb,
  restoreProfileFromDrive,
  updateProfile,
} from "./gdrive";
import { DEFAULT_PROFILE_ID, hashPin, verifyProfilePin } from "./profiles";
import { createSupportComposer } from "./mailto";
import { confirmDialog, promptDialog } from "./dialogs";
import { isTelegram } from "./telegram";

type SettingsTab = "profiles" | "appearance" | "practice" | "audio" | "exams" | "certs" | "data" | "support";

export async function settingsView(): Promise<View> {
  const s = app.settings;
  const hashTab = location.hash.match(/[?&]tab=([a-z]+)/)?.[1] as SettingsTab | undefined;
  const validTabs: SettingsTab[] = ["profiles", "appearance", "practice", "audio", "exams", "certs", "data", "support"];
  let activeTab: SettingsTab = hashTab && validTabs.includes(hashTab) ? hashTab : "appearance";

  const update = async (patch: Partial<Settings>) => {
    Object.assign(app.settings, patch);
    applyAppearance(app.settings);
    await saveSettings(app.settings);
    toast("Guardado");
  };

  const select = (
    id: string,
    label: string,
    value: string,
    opts: [string, string][],
    on: (v: string) => void,
    hintText = ""
  ) =>
    h("div", { class: "setrow" },
      h("label", { for: id, style: "font-weight:600" }, label),
      h("select", {
        class: "input",
        id,
        onChange: (e: Event) => on((e.target as HTMLSelectElement).value),
      }, ...opts.map(([v, t]) => h("option", { value: v, selected: v === value }, t))),
      hintText ? h("span", { class: "muted", style: "font-size:var(--fs-xs)" }, hintText) : null);

  const toggle = (id: string, label: string, hintText: string, checked: boolean, on: (v: boolean) => void) =>
    h("div", { class: "setrow" },
      h("label", { class: "switch", for: id },
        h("span", { style: "font-weight:600" }, label),
        h("input", {
          id,
          type: "checkbox",
          role: "switch",
          checked,
          onChange: (e: Event) => on((e.target as HTMLInputElement).checked),
        })),
      hintText ? h("span", { class: "muted", style: "font-size:var(--fs-xs)" }, hintText) : null);

  const number = (
    id: string,
    label: string,
    value: number,
    min: number,
    max: number,
    on: (v: number) => void,
    hintText = ""
  ) =>
    h("div", { class: "setrow" },
      h("label", { for: id, style: "font-weight:600" }, label),
      h("input", {
        class: "input",
        id,
        type: "number",
        min,
        max,
        value,
        onChange: (e: Event) => {
          const v = Math.round(Number((e.target as HTMLInputElement).value));
          if (v >= min && v <= max) on(v);
          else toast(`Elige un valor entre ${min} y ${max}`);
        },
      }),
      hintText ? h("span", { class: "muted", style: "font-size:var(--fs-xs)" }, hintText) : null);

  const file = h("input", {
    type: "file",
    accept: "application/json",
    class: "sr-only",
    id: "imp",
    onChange: async (e: Event) => {
      const f = (e.target as HTMLInputElement).files?.[0];
      if (!f) return;
      try {
        await importBackup(await f.text());
        toast("Copia importada");
        app.refreshList();
        app.rerender();
      } catch {
        toast("El archivo no es una copia válida.");
      }
    },
  });

  const { items } = await listCourses();
  const downloaded = items.filter((c) => c.downloaded);

  const voiceRows: HTMLElement[] = [];
  for (const c of downloaded) {
    const vList = await getVoicesForLang(c.target_lang);
    if (vList.length > 0) {
      const curVoice = s.voiceByLang?.[c.target_lang] ?? "";
      const voiceOpts: [string, string][] = [
        ["", "Voz predeterminada del sistema"],
        ...vList.map((v) => [v.name, `${v.name} (${v.lang})`] as [string, string]),
      ];
      const sel = h("select", {
        class: "input",
        id: `voice-${c.slug}`,
        "aria-label": `Voz para ${langName(c.target_lang)}`,
        onChange: (e: Event) => {
          const v = (e.target as HTMLSelectElement).value;
          const voiceByLang = { ...(s.voiceByLang ?? {}), [c.target_lang]: v };
          void update({ voiceByLang });
        },
      }, ...voiceOpts.map(([val, label]) => h("option", { value: val, selected: val === curVoice }, label)));

      const testBtn = h("button", {
        class: "btn btn-secondary sm",
        type: "button",
        onClick: () => void speak("Hola", c.target_lang, s.ttsRate),
      }, icon("volume", 14), "Probar");

      voiceRows.push(h("div", { class: "setrow" },
        h("label", { for: `voice-${c.slug}`, style: "font-weight:600" }, `Voz para ${langName(c.target_lang)}`),
        h("div", { class: "row", style: "gap:var(--sp-2)" }, h("div", { class: "grow" }, sel), testBtn)));
    }
  }

  const courseExamAndCertData = await Promise.all(
    downloaded.map(async (c) => ({
      course: c,
      exams: await getLevelExams(c.slug),
      placement: await getPlacementExam(c.slug),
    }))
  );


  const profilesPanel = h("section", { class: "card stack", style: "gap:var(--sp-3)" });
  const drawProfilesPanel = () => {
    const active = getActiveProfile();
    const allProfiles = loadProfiles();
    const driveReady = isDriveConfigured();
    const driveToken = getCachedDriveToken(active.id);
    const statusMsg = h("p", { class: "muted", role: "status", style: "margin:0;min-height:1.25rem;font-size:var(--fs-xs)" });
    const sayDrive = (t: string, bad = false) => {
      statusMsg.textContent = t;
      statusMsg.style.color = bad ? "var(--c-danger)" : "";
    };

    const nameInput = h("input", {
      class: "input",
      id: "prof-active-name",
      type: "text",
      maxlength: 32,
      value: active.name,
      "aria-label": "Nombre del perfil activo",
    }) as HTMLInputElement;

    const pinInput = h("input", {
      class: "input",
      id: "prof-active-pin",
      type: "password",
      inputmode: "numeric",
      maxlength: 8,
      placeholder: active.pinHash ? "Cambiar PIN (vacío para mantener)" : "Configurar PIN obligatorio (4–8 dígitos)",
      "aria-label": "PIN local del perfil",
    }) as HTMLInputElement;

    const saveActiveRow = h("div", { class: "row", style: "gap:var(--sp-2);flex-wrap:wrap" },
      h("button", {
        class: "btn btn-secondary sm",
        type: "button",
        onClick: async () => {
          const nextName = nameInput.value.trim().slice(0, 32) || active.name;
          const rawPin = pinInput.value.trim();
          const patch: any = { name: nextName };
          if (rawPin) patch.pinHash = await hashPin(rawPin);
          updateProfile(active.id, patch);
          pinInput.value = "";
          window.dispatchEvent(new CustomEvent("basenda:profile-changed"));
          toast("Perfil actualizado");
          drawProfilesPanel();
        },
      }, "Guardar cambios del perfil"),
      active.pinHash
        ? h("button", {
            class: "btn btn-ghost sm",
            type: "button",
            onClick: () => {
              updateProfile(active.id, { pinHash: undefined });
              toast("PIN eliminado");
              drawProfilesPanel();
            },
          }, "Quitar PIN")
        : null
    );

    // Google Drive block for active profile
    const lastBackupLabel = active.drive?.lastBackupAt
      ? new Date(active.drive.lastBackupAt).toLocaleString("es", { dateStyle: "short", timeStyle: "short" })
      : "Aún no respaldado";

    const driveBox = h("div", {
      class: "stack",
      style: "gap:var(--sp-2);padding:var(--sp-3);border:1px solid var(--c-border);border-radius:var(--r-md);background:var(--c-surface)",
    },
      h("div", { class: "row", style: "justify-content:space-between;align-items:center;flex-wrap:wrap;gap:var(--sp-2)" },
        h("strong", null, "Respaldo privado en Google Drive"),
        h("span", { class: "chip-s " + (driveToken ? "ok" : "") },
          driveToken ? "Conectado en esta sesión" : active.drive?.email ? `Vinculado (${active.drive.email})` : "Sin vincular"
        )
      ),
      h("p", { class: "muted", style: "margin:0;font-size:var(--fs-xs);line-height:1.5" },
        "Cada perfil respalda su progreso en su propia carpeta «Basenda» de Google Drive usando permiso restringido (drive.file): la app solo puede acceder a los archivos que ella misma crea con tu autorización."
      ),
      h("p", { class: "muted", style: "margin:0;font-size:var(--fs-xs)" },
        `Último respaldo en Drive: ${lastBackupLabel}`
      ),
      !driveReady
        ? h("p", { class: "muted", style: "margin:0;font-size:var(--fs-xs)" },
            isTelegram() ? "En Telegram no se puede iniciar sesión con Google. Usa una cuenta con sincronización, o exporta e importa tu copia desde el navegador." : "Nota técnica: define HUGO_GDRIVE_CLIENT_ID en la compilación (o en hugo.toml → [params.gdrive]) para activar OAuth con Google Drive. Mientras tanto puedes usar la exportación/importación JSON."
          )
        : null,
      h("div", { class: "row", style: "gap:var(--sp-2);flex-wrap:wrap" },
        h("button", {
          class: "btn btn-primary sm",
          type: "button",
          
          onClick: async (e: Event) => {
            const btn = e.currentTarget as HTMLButtonElement;
            btn.disabled = true;
            sayDrive("Autorizando y subiendo respaldo a Google Drive…");
            try {
              const res = await backupProfileToDrive(active.id, true);
              sayDrive(res.fileId ? `Respaldo guardado en la carpeta «Basenda» (${new Date(res.at).toLocaleTimeString("es", { hour: "2-digit", minute: "2-digit" })}).` : "Redirigiendo a Google Drive para autorizar el acceso…");
              if (res.fileId) toast("Respaldado en Google Drive");
              drawProfilesPanel();
            } catch (err: any) {
              sayDrive(err?.message || "No se pudo respaldar en Google Drive.", true);
            } finally {
              btn.disabled = false;
            }
          },
        }, "Respaldar ahora en Google Drive"),
        h("button", {
          class: "btn btn-secondary sm",
          type: "button",
          
          onClick: async (e: Event) => {
            if (!(await confirmDialog("Se importará el progreso guardado en la carpeta «Basenda» de tu Google Drive sobre este perfil local. ¿Continuar?", { ok: "Importar" }))) return;
            const btn = e.currentTarget as HTMLButtonElement;
            btn.disabled = true;
            sayDrive("Buscando respaldo en Google Drive…");
            try {
              await restoreProfileFromDrive(active.id, true);
              sayDrive("Progreso restaurado desde Google Drive.");
              toast("Progreso restaurado");
              app.refreshList();
              app.rerender();
            } catch (err: any) {
              sayDrive(err?.message || "No se pudo restaurar desde Google Drive.", true);
            } finally {
              btn.disabled = false;
            }
          },
        }, "Restaurar desde Google Drive"),
        driveToken
          ? h("button", {
              class: "btn btn-ghost sm",
              type: "button",
              onClick: () => {
                disconnectDriveSession(active.id);
                toast("Sesión de Google Drive cerrada");
                drawProfilesPanel();
              },
            }, "Desconectar sesión Drive")
          : driveReady
            ? h("button", {
                class: "btn btn-ghost sm",
                type: "button",
                onClick: async () => {
                  try {
                    await authorizeDrive(active.id, true, active.drive?.email);
                    toast("Google Drive conectado");
                    drawProfilesPanel();
                  } catch (err: any) {
                    sayDrive(err?.message || "Autorización cancelada.", true);
                  }
                },
              }, "Autorizar cuenta Google")
            : null
      ),
      h("label", { class: "switch", style: "margin-top:var(--sp-1)" },
        h("span", { style: "font-size:var(--fs-xs);font-weight:600" }, "Respaldar automáticamente tras estudiar (mientras la sesión de Drive esté activa)"),
        h("input", {
          type: "checkbox",
          role: "switch",
          checked: active.drive?.autoBackup !== false,
          onChange: (e: Event) => {
            updateProfile(active.id, { drive: { autoBackup: (e.target as HTMLInputElement).checked } });
            toast("Preferencia guardada");
          },
        })
      ),
      statusMsg
    );

    const deleteAccountSection =
      active.id !== DEFAULT_PROFILE_ID && allProfiles.length > 1
        ? h("div", {
            class: "stack",
            style: "gap:var(--sp-2);margin-top:var(--sp-3);padding-top:var(--sp-3);border-top:1px solid var(--c-border)",
          },
            h("strong", { style: "color:var(--c-danger)" }, "Eliminar esta cuenta"),
            h("p", { class: "muted", style: "margin:0;font-size:var(--fs-xs);line-height:1.5" },
              `Esta acción eliminará de forma permanente la cuenta «${active.name}» y todo su progreso, repasos, notas y configuraciones locales en este dispositivo. El respaldo en Google Drive de esta cuenta no se borra.`
            ),
            h("button", {
              class: "btn btn-danger sm",
              type: "button",
              style: "align-self:flex-start",
              onClick: async () => {
                const warningMsg =
                  `Advertencia: se eliminará de forma permanente la cuenta «${active.name}» y todo su progreso, repasos, notas y configuraciones locales en este dispositivo (su respaldo en Google Drive no se borra).\n\n¿Deseas continuar con la eliminación?`;
                if (!(await confirmDialog(warningMsg, { danger: true, ok: "Continuar" }))) return;
                if (!active.pinHash) {
                  toast("Esta cuenta necesita tener un PIN configurado antes de poder eliminarse.");
                  return;
                }
                const enteredPin = await promptDialog(`Para confirmar la eliminación de «${active.name}», introduce su PIN:`, { secret: true, ok: "Eliminar", danger: true });
                if (enteredPin === null) return;
                const pinValid = await verifyProfilePin(active, enteredPin);
                if (!pinValid) {
                  toast("PIN incorrecto: no se eliminó la cuenta");
                  return;
                }
                const targetToDelete = active.id;
                const deletedName = active.name;
                await removeProfileAndDb(targetToDelete);
                toast(`Cuenta «${deletedName}» eliminada`);
                drawProfilesPanel();
              },
            }, "Eliminar cuenta")
          )
        : null;

    profilesPanel.replaceChildren(
      h("h3", { class: "h2", style: "margin:0" }, "Cuenta activa y respaldo independiente"),
      h("p", { class: "muted", style: "margin:0;font-size:var(--fs-sm)" },
        "Esta sección administra únicamente la cuenta activa: su nombre, PIN, configuraciones y respaldo independiente en Google Drive. Para cambiar o crear cuentas utiliza el selector de cuentas en la barra superior."
      ),
      h("div", { class: "setrow" },
        h("label", { for: "prof-active-name", style: "font-weight:600" }, `Cuenta activa: ${active.name}`),
        h("div", { class: "row", style: "gap:var(--sp-2);flex-wrap:wrap" },
          h("div", { class: "grow" }, nameInput),
          h("div", { style: "width:220px;max-width:100%" }, pinInput)
        ),
        saveActiveRow
      ),
      driveBox,
      deleteAccountSection ?? ""
    );
  };
  drawProfilesPanel();

  const panels = {
    profiles: profilesPanel,
    appearance: h("section", { class: "card stack", style: "gap:var(--sp-3)" },
      h("h3", { class: "h2", style: "margin:0" }, "Apariencia y lectura"),
      toggle("sidebar-dict", "Diccionario en la barra lateral de resumen", "Muestra un buscador rápido del diccionario en la parte superior del panel lateral.", s.sidebarDictionary !== false, (v) => {
        void update({ sidebarDictionary: v }).then(() => app.refreshInfo());
      }),
      select("set-theme", "Tema de apariencia", s.theme, [
        ["system", "Según el sistema"],
        ["light", "Claro"],
        ["dark", "Oscuro"],
      ], (v) => update({ theme: v as Settings["theme"] })),
      select("set-font-size", "Tamaño de fuente", s.fontSize ?? "medium", [
        ["small", "Pequeño (14px)"],
        ["medium", "Normal (16px)"],
        ["large", "Grande (18px)"],
        ["xlarge", "Muy grande (20px)"],
      ], (v) => update({ fontSize: v as Settings["fontSize"] })),
      select("set-font-family", "Tipografía de lectura", s.fontFamily ?? "sans", [
        ["sans", "Manrope (Sans-serif moderna)"],
        ["serif", "Source Serif 4 (Editorial tradicional)"],
        ["dyslexic", "Alta legibilidad (OpenDyslexic / Accesible)"],
      ], (v) => update({ fontFamily: v as Settings["fontFamily"] }))),

    practice: h("section", { class: "card stack", style: "gap:var(--sp-3)" },
      h("h3", { class: "h2", style: "margin:0" }, "Práctica y escritura"),
      select("set-acc", "Acentos en la escritura", s.accents, [
        ["lenient", "Flexible: avisa pero acepta"],
        ["strict", "Estricto: cuentan como error"],
      ], (v) => update({ accents: v as Settings["accents"] })),
      number("set-size", "Tarjetas por sesión de repaso", s.reviewSize, 5, 100,
        (v) => update({ reviewSize: v }),
        "Si hay más vencidas, seguirás repasando al terminar."),
      toggle("set-autoverify", "Autoverificación inmediata al escribir", "", s.autoVerify !== false, (v) => void update({ autoVerify: v })),
      toggle("set-prox", "Alertas visuales de proximidad", "", s.proximityAlerts !== false, (v) => void update({ proximityAlerts: v })),
      toggle("set-strict", "Bloqueo secuencial estricto de ruta", "", s.strictSequence !== false, (v) => void update({ strictSequence: v })),
      toggle("set-accbar", "Barra de caracteres especiales y teclados", "", s.accentBar !== false, (v) => void update({ accentBar: v }))),

    audio: h("section", { class: "card stack", style: "gap:var(--sp-3)" },
      h("h3", { class: "h2", style: "margin:0" }, "Voz y audición"),
      toggle("set-tts", "Leer en voz alta al ver la respuesta", "", s.tts, (v) => void update({ tts: v })),
      number("set-rate", "Velocidad de la voz (50–200 %)", Math.round(s.ttsRate * 100), 50, 200,
        (v) => update({ ttsRate: v / 100 })),
      ...voiceRows),

    exams: h("section", { class: "card stack", style: "gap:var(--sp-3)" },
      h("h3", { class: "h2", style: "margin:0" }, "Exámenes y nivelación"),
      h("p", { class: "muted", style: "margin:0;font-size:var(--fs-xs)" },
        "Nivelación: 100 preguntas aleatorias (25 por nivel), sin límite de tiempo. Exámenes individuales por nivel: 50 preguntas aleatorias, 2 horas reloj."),
      ...(downloaded.length
        ? downloaded.map((c) =>
            h("div", { class: "setrow" },
              h("strong", null, `${c.title} (${langName(c.target_lang)})`),
              h("div", { class: "row", style: "gap:var(--sp-2);flex-wrap:wrap" },
                h("a", { class: "btn btn-secondary sm", href: `#/c/${c.slug}/placement` }, "Nivelación (100 · Sin límite)"),
                ...CEFR_LEVELS.map((lvl) =>
                  h("a", { class: "btn btn-secondary sm", href: `#/c/${c.slug}/exam/${lvl}?mode=individual` }, `Examen ${lvl} (50 · 2h)`)
                ))))
        : [h("p", { class: "muted", style: "margin:0" }, "Descarga un idioma para acceder a nivelación o exámenes individuales por nivel.")])),

    certs: h("section", { class: "card stack", style: "gap:var(--sp-3)" },
      h("h3", { class: "h2", style: "margin:0" }, "Certificados"),
      h("div", { class: "setrow" },
        h("label", { for: "set-student-name", style: "font-weight:600" }, "Nombre en certificados"),
        h("input", {
          class: "input",
          id: "set-student-name",
          type: "text",
          value: s.studentName ?? "",
          placeholder: "Tu nombre completo",
          onChange: (e: Event) => update({ studentName: (e.target as HTMLInputElement).value }),
        })),
      ...(courseExamAndCertData.length
        ? courseExamAndCertData.map(({ course: c, exams, placement }) => {
            const fullUnlocked = isFullCourseCertUnlocked(exams, placement);
            return h("div", { class: "setrow" },
              h("strong", null, `Certificados · ${c.title}`),
              h("div", { class: "row", style: "gap:var(--sp-2);flex-wrap:wrap" },
                ...CEFR_LEVELS.map((lvl) => {
                  const ok = isLevelCertUnlocked(lvl, exams, placement);
                  return ok
                    ? h("a", { class: "btn btn-secondary sm", href: `#/c/${c.slug}/cert/${lvl}` }, `Certificado ${lvl}`)
                    : h("button", { class: "btn btn-secondary sm", type: "button", disabled: true }, icon("lock", 12), `Certificado ${lvl}`);
                }),
                fullUnlocked
                  ? h("a", { class: "btn btn-primary sm", href: `#/c/${c.slug}/cert` }, "Completo (A1–B2)")
                  : h("button", { class: "btn btn-secondary sm", type: "button", disabled: true }, icon("lock", 12), "Completo (A1–B2)")));
          })
        : [h("p", { class: "muted", style: "margin:0" }, "Descarga un idioma y aprueba sus exámenes o nivelación para desbloquear certificados.")])),

    data: h("section", { class: "card stack", style: "gap:var(--sp-3)" },
      h("h3", { class: "h2", style: "margin:0" }, "Datos y copia de seguridad"),
      h("div", { class: "setrow" },
        h("strong", null, "Atajos de teclado"),
        h("button", {
          class: "btn btn-secondary",
          type: "button",
          style: "align-self:flex-start",
          onClick: () => window.dispatchEvent(new CustomEvent("basenda:shortcuts")),
        }, "Ver atajos ( ? )")),
      h("div", { class: "setrow" },
        h("strong", null, "Copia de seguridad"),
        h("div", { class: "row" },
          h("button", {
            class: "btn btn-secondary",
            type: "button",
            onClick: async () => {
              const slug = sanitizeSlug(getActiveProfile().name);
              download(`basenda-copia-${slug}-${new Date().toISOString().slice(0, 10)}.json`, await exportBackup(), "application/json");
            },
          }, "Exportar copia"),
          h("label", {
            class: "btn btn-secondary",
            for: "imp",
            tabindex: 0,
            role: "button",
            onKeydown: (e: KeyboardEvent) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); (file as HTMLInputElement).click(); } },
          }, "Importar copia"),
          file)),
      h("div", { class: "setrow" },
        h("span", null, h("button", { type: "button", class: "linkbtn", style: "background:none;border:0;padding:0;color:inherit;text-decoration:underline;cursor:pointer;font:inherit", onClick: () => window.dispatchEvent(new CustomEvent("basenda:open-help")) }, "Ayuda"), " · ", h("a", { href: "acerca/" }, "Acerca de y atribuciones"))),
      h("div", {
        class: "stack",
        style: "gap:var(--sp-2);margin-top:var(--sp-3);padding-top:var(--sp-3);border-top:1px solid var(--c-border)",
      },
        h("strong", { style: "color:var(--c-danger)" }, "Zona delicada"),
        h("button", {
          class: "btn btn-danger",
          type: "button",
          style: "align-self:flex-start",
          onClick: async () => {
            if (await confirmDialog("Se borrarán cursos, progreso, notas y ajustes de este dispositivo. ¿Continuar?", { danger: true, ok: "Borrar todo" })) {
              await app.signOutLocal();
              await resetAll();
              toast("Datos borrados");
              setTimeout(() => location.assign("./"), 600);
            }
          },
        }, "Borrar los datos de este dispositivo"))),
  } as Record<SettingsTab, HTMLElement>;

  const tabMeta: [SettingsTab, string][] = [
    ["profiles", "Cuenta y respaldo"],
    ["appearance", "Apariencia"],
    ["practice", "Práctica"],
    ["audio", "Voz"],
    ["exams", "Exámenes"],
    ["certs", "Certificados"],
    ["data", "Datos"],
    ["support", "Soporte"],
  ];

  panels.support = createSupportComposer({
    supportEmail: "soporte@basenda.app",
    appName: "Basenda",
  });
  const supportWrap = h("div", { class: "stack" },
    panels.support,
    h("section", { class: "card stack", "aria-label": "Información y ayuda" },
      h("h3", { class: "h3", style: "margin:0" }, "Ayuda e información"),
      h("div", { class: "row" },
        h("a", { class: "btn btn-secondary", href: "ayuda/" }, "Guía de ayuda"),
        h("a", { class: "btn btn-secondary", href: "acerca/" }, "Acerca de")
      )
    )
  );
  panels.support = supportWrap;
    const panelHost = h("div", { class: "stack" }, panels[activeTab]);
  const tabBar = h("nav", { class: "course-tabs settings-tabs seg", role: "tablist", "aria-label": "Secciones de ajustes" },
    ...tabMeta.map(([key, label]) => {
      const btn = h("button", {
        type: "button",
        role: "tab",
        class: "course-tab",
        "aria-selected": String(key === activeTab),
        "aria-current": key === activeTab ? "page" : null,
        onClick: () => {
          activeTab = key;
          tabBar.querySelectorAll("button").forEach((b, idx) => {
            const isSel = tabMeta[idx][0] === activeTab;
            b.setAttribute("aria-selected", String(isSel));
            if (isSel) b.setAttribute("aria-current", "page");
            else b.removeAttribute("aria-current");
          });
          panelHost.replaceChildren(panels[activeTab]);
        },
      }, label);
      return btn;
    }));

  const wrap = h("div", { class: "stack", style: "gap:var(--sp-4)" }, tabBar, panelHost);
  if (__SYNC__) import("./account").then((m) => wrap.prepend(m.accountCard()));
  return { title: "Ajustes", el: wrap, back: "/" };
}
