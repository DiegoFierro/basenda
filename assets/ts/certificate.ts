/* Generador y emisión de certificados por nivel y de completitud completa, sujetos a exámenes. */
import { app, type View } from "./app";
import { courseName } from "./courses";
import { getLevelExams, getPlacementExam, saveSettings } from "./store";
import { download, h, icon, toast } from "./ui";
import { CEFR_LEVELS, type CefrLevel, type CourseMeta, type LevelExamResult, type PlacementExamResult } from "./types";
import { isTelegram, openExternal, startAppLink, telegramShareUrl } from "./telegram";

export function generateCertId(slug: string, name: string, level?: CefrLevel): string {
  const scope = level ?? "FULL";
  const raw = `${slug}:${name}:${scope}:frasario-cert-v3`;
  let h = 0x811c9dc5;
  for (let i = 0; i < raw.length; i++) {
    h ^= raw.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return "FR-" + Math.abs(h).toString(36).toUpperCase().padStart(8, "0");
}

function levelUnlockedByPlacement(lvl: CefrLevel, placement?: PlacementExamResult): boolean {
  if (!placement) return false;
  const lvlStat = placement.byLevel?.[lvl];
  if (lvlStat && lvlStat.total > 0 && lvlStat.correct / lvlStat.total >= 0.8) {
    return true;
  }
  const recIdx = CEFR_LEVELS.indexOf(placement.recommendedLevel);
  const curIdx = CEFR_LEVELS.indexOf(lvl);
  return recIdx >= 0 && curIdx >= 0 && curIdx <= recIdx;
}

export function isLevelCertUnlocked(
  lvl: CefrLevel,
  exams: Map<CefrLevel, LevelExamResult>,
  placement?: PlacementExamResult
): boolean {
  if (exams.get(lvl)?.passed) return true;
  return levelUnlockedByPlacement(lvl, placement);
}

export function isFullCourseCertUnlocked(
  exams: Map<CefrLevel, LevelExamResult>,
  placement?: PlacementExamResult
): boolean {
  return CEFR_LEVELS.every((lvl) => isLevelCertUnlocked(lvl, exams, placement));
}

export async function certificateView(meta: CourseMeta, level?: CefrLevel): Promise<View> {
  const name = courseName(meta);
  const [exams, placement] = [await getLevelExams(meta.slug), await getPlacementExam(meta.slug)];

  const unlocked = level
    ? isLevelCertUnlocked(level, exams, placement)
    : isFullCourseCertUnlocked(exams, placement);

  if (!unlocked) {
    const reqText = level
      ? `Completa y aprueba el examen del Nivel ${level} (mínimo 80 %) o alcanza este nivel en el examen de nivelación para desbloquear su certificado.`
      : "Completa y aprueba todos los niveles (A1, A2, B1 y B2) mediante sus exámenes correspondientes para desbloquear el certificado completo.";

    const lockedEl = h("div", { class: "card stack", style: "padding:var(--sp-6);text-align:center;gap:var(--sp-3)" },
      h("div", { class: "row", style: "justify-content:center" },
        h("span", { class: "chip-s" }, icon("lock", 14), "Certificado bloqueado")),
      h("h2", { class: "h2", style: "margin:0" }, level ? `Certificado de Nivel ${level} bloqueado` : "Certificado completo bloqueado"),
      h("p", { class: "muted", style: "max-width:520px;margin:0 auto;line-height:1.6" }, reqText),
      h("div", { class: "row", style: "justify-content:center;gap:var(--sp-2);flex-wrap:wrap;margin-top:var(--sp-2)" },
        level
          ? h("a", { class: "btn btn-primary", href: `#/c/${meta.slug}/exam/${level}` }, `Ir al examen ${level}`)
          : h("a", { class: "btn btn-primary", href: `#/c/${meta.slug}` }, "Ir a los exámenes del curso"),
        h("a", { class: "btn btn-secondary", href: `#/c/${meta.slug}/placement` }, "Examen de nivelación")));

    return {
      title: level ? `Certificado ${level} · ${name}` : `Certificado completo · ${name}`,
      el: lockedEl,
      back: `/c/${meta.slug}`,
    };
  }

  let studentName = app.settings.studentName?.trim() || "Estudiante de Basenda";
  const now = new Date();
  const dateStr = now.toLocaleDateString("es-ES", { year: "numeric", month: "long", day: "numeric" });
  let currentCertId = generateCertId(meta.slug, studentName, level);

  const scopeTitle = level ? `Nivel ${level} de ${name}` : `${name} (Niveles A1 a B2)`;
  const scopeDesc = level
    ? `Ha completado y aprobado satisfactoriamente las evaluaciones correspondientes al Nivel ${level} del programa oficial de ${name}.`
    : `Ha completado satisfactoriamente todos los niveles (A1 a B2) del programa oficial de estudio en ${name}, consolidando vocabulario, lecturas y evaluaciones.`;

  const nameInput = h("input", {
    class: "input",
    id: "cert-student-name",
    type: "text",
    value: studentName,
    placeholder: "Tu nombre y apellido",
    style: "font-size:var(--fs-lg);font-weight:700;text-align:center;max-width:380px;width:100%",
  }) as HTMLInputElement;

  const certDisplay = h("div", {
    class: "certificate-card",
  },
    h("div", { style: "font-family:serif;font-size:var(--fs-xs);letter-spacing:3px;text-transform:uppercase;color:#92400e;margin-bottom:var(--sp-2)" },
      level ? `Certificado de Nivel ${level}` : "Certificado Oficial Completo"),
    h("h2", { class: "certificate-brand" }, "Basenda"),
    h("p", { style: "font-size:var(--fs-sm);color:#475569;margin:0 0 var(--sp-2) 0" }, "Por cuanto se certifica que"),
    h("h3", { id: "cert-name-label", class: "certificate-recipient" }, studentName),
    h("p", { style: "font-size:var(--fs-sm);color:#475569;line-height:1.6;margin:var(--sp-3) 0" },
      scopeDesc,
      " ",
      h("strong", null, scopeTitle)),
    h("div", { class: "certificate-footer" },
      h("div", { style: "text-align:left" },
        h("div", null, `Fecha: ${dateStr}`),
        h("div", { id: "cert-id-label" }, `Credencial: ${currentCertId}`)),
      h("div", { style: "text-align:right" },
        h("strong", { style: "display:block;color:#78350f" }, "Basenda Lingüística Aplicada"),
        h("span", null, "Verificación Local-First"))));

  let nameSaveTimer = 0;
  nameInput.addEventListener("input", () => {
    studentName = nameInput.value.trim() || "Estudiante de Basenda";
    currentCertId = generateCertId(meta.slug, studentName, level);
    const lbl = document.getElementById("cert-name-label");
    if (lbl) lbl.textContent = studentName;
    const idLbl = document.getElementById("cert-id-label");
    if (idLbl) idLbl.textContent = `Credencial: ${currentCertId}`;
    app.settings.studentName = studentName;
    window.clearTimeout(nameSaveTimer);
    nameSaveTimer = window.setTimeout(() => void saveSettings(app.settings), 400);
  });

  const shareLinkedIn = () => {
    const title = level ? `${name} · Nivel ${level}` : `Curso Completo de ${name} (A1-B2)`;
    const year = now.getFullYear();
    const month = now.getMonth() + 1;
    const addCertUrl = `https://www.linkedin.com/profile/add?startTask=CERTIFICATION_NAME&name=${encodeURIComponent(title)}&organizationName=${encodeURIComponent("Basenda")}&issueYear=${year}&issueMonth=${month}&certId=${encodeURIComponent(currentCertId)}&certUrl=${encodeURIComponent(location.origin + location.pathname)}`;
    openExternal(addCertUrl);
  };

  const sharePostLinkedIn = () => {
    const postText = `¡Certificado obtenido en ${scopeTitle} en Basenda! Credencial ${currentCertId}.`;
    const shareUrl = `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(location.origin + location.pathname)}&summary=${encodeURIComponent(postText)}`;
    openExternal(shareUrl);
  };

  const shareTelegram = () => {
    const link = (__TG_APP_URL__ && startAppLink(__TG_APP_URL__, `c_${meta.slug}`)) || location.origin + location.pathname;
    openExternal(telegramShareUrl(link, `¡Certificado obtenido en ${scopeTitle} en Basenda! Credencial ${currentCertId}.`));
  };

  const escXml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const downloadSvg = () => {
    const suffix = level ? `-${level}` : "-completo";
    const svgData = `
<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600" viewBox="0 0 800 600">
  <defs>
    <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#fdfbf7"/>
      <stop offset="100%" stop-color="#f5f0e8"/>
    </linearGradient>
  </defs>
  <rect width="800" height="600" fill="url(#bg)"/>
  <rect x="25" y="25" width="750" height="550" fill="none" stroke="#b45309" stroke-width="4"/>
  <rect x="35" y="35" width="730" height="530" fill="none" stroke="#b45309" stroke-width="1"/>
  <text x="400" y="90" text-anchor="middle" font-family="serif" font-size="14" letter-spacing="4" fill="#92400e">${level ? `CERTIFICADO OFICIAL · NIVEL ${escXml(level)}` : "CERTIFICADO OFICIAL COMPLETO"}</text>
  <text x="400" y="145" text-anchor="middle" font-family="serif" font-size="36" font-weight="bold" fill="#78350f">Basenda</text>
  <text x="400" y="210" text-anchor="middle" font-family="sans-serif" font-size="16" fill="#475569">Por cuanto se certifica que</text>
  <text x="400" y="270" text-anchor="middle" font-family="sans-serif" font-size="28" font-weight="bold" fill="#0f172a">${escXml(studentName)}</text>
  <line x1="200" y1="285" x2="600" y2="285" stroke="#cbd5e1" stroke-width="1.5"/>
  <text x="400" y="340" text-anchor="middle" font-family="sans-serif" font-size="16" fill="#334155">Ha completado satisfactoriamente</text>
  <text x="400" y="375" text-anchor="middle" font-family="sans-serif" font-size="22" font-weight="bold" fill="#1e293b">${escXml(scopeTitle)}</text>
  <text x="70" y="520" text-anchor="start" font-family="sans-serif" font-size="13" fill="#64748b">Fecha: ${escXml(dateStr)}</text>
  <text x="70" y="540" text-anchor="start" font-family="sans-serif" font-size="13" fill="#64748b">ID de Credencial: ${escXml(currentCertId)}</text>
  <text x="730" y="520" text-anchor="end" font-family="sans-serif" font-size="13" font-weight="bold" fill="#78350f">Basenda Lingüística Aplicada</text>
  <text x="730" y="540" text-anchor="end" font-family="sans-serif" font-size="12" fill="#64748b">Validación Local-First</text>
</svg>
`.trim();
    download(`certificado-${meta.slug}${suffix}-${currentCertId}.svg`, svgData, "image/svg+xml");
    toast("Certificado descargado");
  };

  const actions = h("div", { class: "stack", style: "align-items:center;margin-top:var(--sp-6);gap:var(--sp-3)" },
    h("div", { class: "row", style: "gap:var(--sp-2);align-items:center" },
      h("label", { for: "cert-student-name", style: "font-weight:600" }, "Nombre en el certificado:"),
      nameInput),
    h("div", { class: "row", style: "gap:var(--sp-3);flex-wrap:wrap;justify-content:center;margin-top:var(--sp-2)" },
      h("button", { class: isTelegram() ? "btn btn-primary lg" : "btn btn-secondary lg", type: "button", onClick: shareTelegram },
        icon("share", 18), "Compartir en Telegram"),
      h("button", { class: isTelegram() ? "btn btn-secondary lg" : "btn btn-primary lg", type: "button", onClick: shareLinkedIn },
        icon("share", 18), "Añadir certificación a LinkedIn"),
      h("button", { class: "btn btn-secondary lg", type: "button", onClick: sharePostLinkedIn },
        icon("share", 18), "Compartir logro en LinkedIn"),
      h("button", { class: "btn btn-secondary lg", type: "button", onClick: downloadSvg },
        icon("down", 18), "Descargar Certificado (SVG)")));

  const el = h("div", { class: "stack", style: "gap:var(--sp-6)" }, certDisplay, actions);

  return {
    title: level ? `Certificado ${level} · ${name}` : `Certificado completo · ${name}`,
    el,
    back: `/c/${meta.slug}`,
  };
}
