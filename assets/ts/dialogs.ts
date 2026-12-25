/* Diálogos propios (confirmar / pedir texto). Sustituyen a window.confirm y window.prompt,
   que el WebView de Telegram bloquea o limita, y funcionan igual en cualquier navegador. */
import { h } from "./ui";

interface Base { title?: string; ok?: string; cancel?: string; danger?: boolean }
export interface ConfirmOptions extends Base {}
export interface PromptOptions extends Base { value?: string; secret?: boolean; placeholder?: string; maxLength?: number }

const supportsDialog = () => typeof HTMLDialogElement !== "undefined" && typeof HTMLDialogElement.prototype.showModal === "function";
let seq = 0;

function open<T>(message: string, opts: Base, cancelValue: T, field: HTMLInputElement | null, result: () => T): Promise<T> {
  return new Promise((resolve) => {
    const id = `dlg-${++seq}`;
    const previous = document.activeElement as HTMLElement | null;
    const ok = h("button", { class: `btn ${opts.danger ? "btn-danger" : "btn-primary"}`, type: "submit", value: "ok" }, opts.ok ?? "Aceptar");
    const cancel = h("button", { class: "btn btn-secondary", type: "button" }, opts.cancel ?? "Cancelar");
    const form = h("form", { method: "dialog", class: "dlg-form" },
      opts.title ? h("h2", { class: "dlg-title", id: `${id}-t` }, opts.title) : null,
      h("p", { class: "dlg-msg", id: `${id}-m` }, message),
      field ? h("div", { class: "field" }, field) : null,
      h("div", { class: "dlg-actions" }, cancel, ok));
    const dlg = h("dialog", { class: "dlg", role: field ? "dialog" : "alertdialog", "aria-labelledby": opts.title ? `${id}-t` : null, "aria-describedby": `${id}-m` }, form);

    let settled = false;
    const finish = (v: T) => {
      if (settled) return;
      settled = true;
      dlg.close();
      dlg.remove();
      previous?.focus?.({ preventScroll: true });
      resolve(v);
    };
    form.addEventListener("submit", (e) => { e.preventDefault(); finish(result()); });
    cancel.addEventListener("click", () => finish(cancelValue));
    dlg.addEventListener("cancel", (e) => { e.preventDefault(); finish(cancelValue); }); // Esc / botón Atrás del sistema
    dlg.addEventListener("click", (e) => { if (e.target === dlg) finish(cancelValue); }); // pulsar fuera
    document.body.append(dlg);
    dlg.showModal();
    (field ?? (opts.danger ? cancel : ok)).focus();
  });
}

export function confirmDialog(message: string, opts: ConfirmOptions = {}): Promise<boolean> {
  if (!supportsDialog()) return Promise.resolve(window.confirm(message));
  return open(message, opts, false, null, () => true);
}

/** Devuelve el texto escrito o `null` si se cancela. */
export function promptDialog(message: string, opts: PromptOptions = {}): Promise<string | null> {
  if (!supportsDialog()) return Promise.resolve(window.prompt(message, opts.value ?? ""));
  const input = h("input", {
    class: "input", type: opts.secret ? "password" : "text", value: opts.value ?? "", placeholder: opts.placeholder ?? null,
    maxlength: opts.maxLength ?? null, autocomplete: "off", "aria-label": message,
  });
  return open<string | null>(message, opts, null, input, () => input.value);
}
