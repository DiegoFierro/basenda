import { app } from "./app";
import { getNotes, saveNote } from "./store";
import { h, toast } from "./ui";
import type { Card } from "./types";

/** «Mem»: una nota propia sobre una tarjeta (regla mnemotécnica, ejemplo…). */
export async function openNote(slug: string, card: Card, onSaved: (text: string) => void) {
  const prev = (await getNotes(slug)).find((n) => n.pos === card.pos)?.text ?? "";
  const dlg = h("dialog", { "aria-labelledby": "note-title" });
  const text = h("textarea", { class: "input", id: "note-text", rows: 4, maxlength: 500, value: prev, placeholder: "Escribe algo que te ayude a recordarla" });
  const close = () => { dlg.close(); dlg.remove(); };
  const save = async () => { await saveNote(slug, card.pos, (text as HTMLTextAreaElement).value); close(); toast("Nota guardada"); onSaved((text as HTMLTextAreaElement).value.trim()); app.refreshInfo(); };
  text.addEventListener("keydown", (e) => { if ((e as KeyboardEvent).key === "Enter" && ((e as KeyboardEvent).ctrlKey || (e as KeyboardEvent).metaKey)) { e.preventDefault(); void save(); } });
  dlg.append(h("div", { class: "stack" }, h("h2", { class: "h2", id: "note-title" }, "Nota: ", h("span", { class: "serif" }, card.tgt[0])),
    h("div", { class: "field" }, h("label", { for: "note-text" }, "Tu nota"), text, h("span", { class: "muted desktop-only", style: "font-size:var(--fs-xs)" }, "Ctrl + Enter para guardar")),
    h("div", { class: "row" }, h("button", { class: "btn btn-primary", type: "button", onClick: save }, "Guardar"), h("button", { class: "btn btn-ghost", type: "button", onClick: close }, "Cerrar"))));
  dlg.addEventListener("cancel", () => dlg.remove());
  dlg.addEventListener("click", (e) => { if (e.target === dlg) close(); });
  document.body.append(dlg); dlg.showModal(); (text as HTMLTextAreaElement).focus();
}
