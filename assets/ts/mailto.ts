/* Constructor de enlaces mailto: estructurados con datos del remitente, asuntos predefinidos y asunto libre. */
import { h, icon, toast } from "./ui";
import { getActiveProfile } from "./gdrive";
import { isTelegram } from "./telegram";

export interface MailtoPreset {
  id: string;
  label: string;
  subject: string;
  placeholder: string;
  template: string;
}

export interface MailtoConfig {
  supportEmail: string;
  appName?: string;
  presets?: MailtoPreset[];
  context?: Record<string, string | undefined>;
}

export const DEFAULT_MAILTO_PRESETS: MailtoPreset[] = [
  {
    id: "bug",
    label: "Reportar un error técnico",
    subject: "[Error técnico] Problema en la aplicación",
    placeholder: "Describe qué estabas haciendo y qué ocurrió...",
    template: "Pasos para reproducir el problema:\n1. \n2. \n\nResultado esperado:\n",
  },
  {
    id: "audio-podcast",
    label: "Problema con audio o podcast",
    subject: "[Audio / Podcast] Consulta sobre reproducción o episodios",
    placeholder: "Indica el episodio o serie afectada...",
    template: "Episodio o serie afectada:\nDescripción del inconveniente:\n",
  },
  {
    id: "content",
    label: "Sugerir mejora o corrección",
    subject: "[Contenido] Sugerencia o corrección",
    placeholder: "Indica el curso, curso, ficha o episodio que deseas comentar...",
    template: "Sección / Elemento:\nSugerencia:\n",
  },
  {
    id: "account",
    label: "Consulta sobre cuenta o respaldo",
    subject: "[Cuenta] Consulta sobre perfil o copia de seguridad",
    placeholder: "Cuéntanos tu duda sobre perfiles o copias de seguridad...",
    template: "Detalle de la consulta:\n",
  },
  {
    id: "custom",
    label: "Otro motivo (escribir asunto propio)",
    subject: "",
    placeholder: "Escribe aquí tu consulta...",
    template: "",
  },
];

export function buildMailtoHref(params: {
  to: string;
  subject: string;
  body: string;
  senderName?: string;
  senderEmail?: string;
  context?: Record<string, string | undefined>;
}): string {
  const cleanSubject = params.subject.trim() || "Consulta desde la aplicación";
  const lines: string[] = [];

  if (params.senderName?.trim() || params.senderEmail?.trim()) {
    lines.push("Datos de contacto para respuesta:");
    if (params.senderName?.trim()) lines.push(`Nombre: ${params.senderName.trim()}`);
    if (params.senderEmail?.trim()) lines.push(`Correo: ${params.senderEmail.trim()}`);
    lines.push("");
  }

  lines.push(params.body.trim());

  const ctxEntries = Object.entries(params.context ?? {}).filter(
    (entry): entry is [string, string] => Boolean(entry[1] && entry[1].trim())
  );

  if (ctxEntries.length) {
    lines.push("", "---", "Contexto técnico:");
    for (const [k, v] of ctxEntries) lines.push(`${k}: ${v}`);
  }

  const fullBody = lines.join("\n").trim();
  const query = `subject=${encodeURIComponent(cleanSubject)}&body=${encodeURIComponent(fullBody)}`;
  return `mailto:${encodeURIComponent(params.to)}?${query}`;
}

export function createSupportComposer(cfg: MailtoConfig): HTMLElement {
  const presets = cfg.presets?.length ? cfg.presets : DEFAULT_MAILTO_PRESETS;
  const activeProfile = getActiveProfile();
  let selectedId = presets[0].id;
  let senderName = activeProfile?.name ?? "";
  let senderEmail = "";
  let customSubject = presets[0].subject;
  let bodyText = presets[0].template;

  const nameInput = h("input", {
    class: "input",
    type: "text",
    value: senderName,
    placeholder: "Tu nombre",
    "aria-label": "Tu nombre",
    onInput: (e: Event) => {
      senderName = (e.target as HTMLInputElement).value;
    },
  });

  const emailInput = h("input", {
    class: "input",
    type: "email",
    value: senderEmail,
    placeholder: "tu@correo.com",
    "aria-label": "Tu correo electrónico",
    onInput: (e: Event) => {
      senderEmail = (e.target as HTMLInputElement).value;
    },
  });

  const subjectInput = h("input", {
    class: "input",
    type: "text",
    value: customSubject,
    placeholder: "Escribe el asunto del correo...",
    "aria-label": "Asunto del correo",
    onInput: (e: Event) => {
      customSubject = (e.target as HTMLInputElement).value;
      updatePreview();
    },
  });

  const bodyArea = h("textarea", {
    class: "input",
    rows: "5",
    value: bodyText,
    placeholder: presets[0].placeholder,
    "aria-label": "Mensaje para soporte",
    onInput: (e: Event) => {
      bodyText = (e.target as HTMLTextAreaElement).value;
      updatePreview();
    },
  });

  const previewBadge = h("span", {
    class: "muted",
    style: "font-size:var(--fs-xs);overflow:hidden;text-overflow:ellipsis;white-space:nowrap",
  });

  const getContext = (): Record<string, string | undefined> => {
    const profile = getActiveProfile();
    return {
      Aplicación: cfg.appName ?? "Basenda",
      Perfil: profile?.name,
      Ruta: location.hash || "#/",
      Navegador: navigator.userAgent.split(" ").slice(-2).join(" "),
      ...(cfg.context ?? {}),
    };
  };

  const getHref = () =>
    buildMailtoHref({
      to: cfg.supportEmail,
      subject: customSubject,
      body: bodyText,
      senderName,
      senderEmail,
      context: getContext(),
    });

  const updatePreview = () => {
    const subj = customSubject.trim() || "(Sin asunto)";
    previewBadge.textContent = `Para: ${cfg.supportEmail} · Asunto: ${subj}`;
  };

  const selectPreset = (preset: MailtoPreset) => {
    selectedId = preset.id;
    customSubject = preset.subject;
    subjectInput.value = preset.subject;
    bodyArea.placeholder = preset.placeholder;
    if (!bodyText.trim() || presets.some((p) => p.template.trim() === bodyText.trim())) {
      bodyText = preset.template;
      bodyArea.value = preset.template;
    }
    renderChips();
    updatePreview();
    if (preset.id === "custom") subjectInput.focus();
  };

  const chipsWrap = h("div", {
    class: "row",
    role: "radiogroup",
    "aria-label": "Motivos predefinidos",
    style: "gap:var(--sp-2);flex-wrap:wrap",
  });

  const renderChips = () => {
    chipsWrap.replaceChildren(
      ...presets.map((p) => {
        const active = p.id === selectedId;
        return h(
          "button",
          {
            type: "button",
            role: "radio",
            class: "btn sm " + (active ? "btn-primary" : "btn-secondary"),
            "aria-checked": String(active),
            onClick: () => selectPreset(p),
          },
          p.label
        );
      })
    );
  };

  const sendBtn = h(
    "button",
    {
      type: "button",
      class: "btn btn-primary",
      onClick: () => {
        if (!customSubject.trim()) {
          toast("Escribe o selecciona un asunto antes de continuar");
          subjectInput.focus();
          return;
        }
        window.location.href = getHref();
      },
    },
    icon("note", 16),
    "Abrir cliente de correo"
  );

  const copyBtn = h(
    "button",
    {
      type: "button",
      class: "btn btn-secondary sm",
      title: "Copiar correo y mensaje",
      onClick: async () => {
        const contactLines = [
          senderName.trim() ? `Nombre: ${senderName.trim()}` : "",
          senderEmail.trim() ? `Correo de respuesta: ${senderEmail.trim()}` : "",
        ].filter(Boolean);
        const text = [
          `Para: ${cfg.supportEmail}`,
          `Asunto: ${customSubject.trim()}`,
          ...contactLines,
          "",
          bodyText.trim(),
        ].join("\n");
        try {
          await navigator.clipboard.writeText(text);
          toast("Correo y datos copiados al portapapeles");
        } catch {
          toast("No se pudo copiar automáticamente");
        }
      },
    },
    icon("copy", 15),
    "Copiar texto"
  );

  // Telegram no entrega enlaces mailto: al sistema, así que el botón principal es copiar
  if (isTelegram()) { sendBtn.hidden = true; copyBtn.className = "btn btn-primary sm"; }

  renderChips();
  updatePreview();

  return h(
    "section",
    { class: "card stack", style: "gap:var(--sp-3)" },
    h(
      "div",
      { class: "stack", style: "gap:var(--sp-1)" },
      h("h3", { class: "h3", style: "margin:0" }, "Contactar con soporte"),
      h(
        "p",
        { class: "muted", style: "margin:0;font-size:var(--fs-sm)" },
        "Indica tu nombre y correo para recibir respuesta, y elige un motivo o escribe tu propio asunto."
      )
    ),
    h(
      "div",
      { class: "row", style: "gap:var(--sp-3);flex-wrap:wrap" },
      h(
        "label",
        { class: "stack grow", style: "gap:var(--sp-1);min-width:180px" },
        h("span", { style: "font-size:var(--fs-xs);font-weight:600" }, "Tu nombre"),
        nameInput
      ),
      h(
        "label",
        { class: "stack grow", style: "gap:var(--sp-1);min-width:200px" },
        h("span", { style: "font-size:var(--fs-xs);font-weight:600" }, "Tu correo electrónico"),
        emailInput
      )
    ),
    chipsWrap,
    h(
      "label",
      { class: "stack", style: "gap:var(--sp-1)" },
      h("span", { style: "font-size:var(--fs-xs);font-weight:600" }, "Asunto (editable)"),
      subjectInput
    ),
    h(
      "label",
      { class: "stack", style: "gap:var(--sp-1)" },
      h("span", { style: "font-size:var(--fs-xs);font-weight:600" }, "Mensaje"),
      bodyArea
    ),
    h(
      "div",
      { class: "row between", style: "align-items:center;flex-wrap:wrap;gap:var(--sp-2)" },
      previewBadge,
      h("div", { class: "row", style: "gap:var(--sp-2)" }, copyBtn, sendBtn)
    )
  );
}
