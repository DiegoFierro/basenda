import { h, toast, relTime } from "./ui";
import * as sync from "./sync";
import { isTelegram, telegramInitData } from "./telegram";

/* Tarjeta «Cuenta y sincronización» de Ajustes. */
export function accountCard(): HTMLElement {
  const card = h("div", { class: "card stack", id: "account" });
  let mode: "in" | "up" | "recovery" = "in";
  let cooldownUntil = 0;
  const msg = h("p", { class: "muted", role: "status", style: "margin:0;min-height:1.25rem" });
  const say = (t: string, bad = false) => { msg.textContent = t; msg.style.color = bad ? "var(--c-danger)" : ""; };
  const cool = () => { cooldownUntil = Date.now() + 30_000; };
  const guard = () => { const w = Math.ceil((cooldownUntil - Date.now()) / 1000); if (w > 0) { say(`Espera ${w} s antes de pedir otro correo.`, true); return false; } return true; };

  async function draw() {
    const session = await sync.currentSession();
    say("");
    card.replaceChildren(h("h2", { class: "h2" }, "Cuenta y sincronización"));
    if (mode === "recovery" && session) return drawRecovery();
    if (!session) return drawSignedOut();
    drawSignedIn(session.user.email ?? "tu cuenta");
  }

  function field(id: string, label: string, type: string, extra: Record<string, unknown> = {}) {
    return h("div", { class: "field" }, h("label", { for: id }, label), h("input", { class: "input", id, type, required: true, ...extra }));
  }
  const val = (id: string) => (card.querySelector("#" + id) as HTMLInputElement).value.trim();

  function drawSignedOut() {
    const up = mode === "up";
    const email = field("acc-email", "Correo", "email", { autocomplete: "email", inputmode: "email" });
    const pass = field("acc-pass", up ? "Contraseña (mínimo 10 caracteres)" : "Contraseña", "password", { autocomplete: up ? "new-password" : "current-password", minlength: up ? 10 : 1 });
    const submit = h("button", { class: "btn btn-primary", type: "submit" }, up ? "Crear cuenta" : "Entrar");
    const form = h("form", { class: "stack", novalidate: true }, email, pass, h("div", { class: "row" }, submit,
      h("button", { class: "btn btn-ghost", type: "button", onClick: () => { mode = up ? "in" : "up"; say(""); void draw(); } }, up ? "Ya tengo cuenta" : "Crear una cuenta")));
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const em = val("acc-email"), pw = val("acc-pass");
      if (!/^\S+@\S+\.\S+$/.test(em)) return say("Escribe un correo válido.", true);
      if (up && pw.length < 10) return say("La contraseña necesita al menos 10 caracteres.", true);
      if (!pw) return say("Escribe tu contraseña.", true);
      if (up && !guard()) return;
      submit.disabled = true; say(up ? "Creando cuenta…" : "Entrando…");
      try {
        const r = up ? await sync.signUp(em, pw) : await sync.signIn(em, pw);
        if (r.error) throw r.error;
        if (up) { cool(); say("Te enviamos un correo para confirmar la cuenta. Ábrelo en este mismo dispositivo."); }
        else { toast("Sesión iniciada"); await draw(); }
      } catch (err) { say(sync.friendly(err), true); } finally { submit.disabled = false; }
    });
    const link = h("button", { class: "btn btn-ghost sm", type: "button", onClick: async () => {
      const em = val("acc-email");
      if (!/^\S+@\S+\.\S+$/.test(em)) return say("Escribe tu correo arriba primero.", true);
      if (!guard()) return;
      try { const r = await sync.magicLink(em); if (r.error) throw r.error; cool(); say("Si el correo es válido, recibirás un enlace para entrar."); } catch (err) { say(sync.friendly(err), true); }
    } }, "Enviarme un enlace de acceso");
    const forgot = h("button", { class: "btn btn-ghost sm", type: "button", onClick: async () => {
      const em = val("acc-email");
      if (!/^\S+@\S+\.\S+$/.test(em)) return say("Escribe tu correo arriba primero.", true);
      if (!guard()) return;
      try { const r = await sync.resetPassword(em); if (r.error) throw r.error; cool(); say("Si el correo existe, recibirás un enlace para cambiar la contraseña."); } catch (err) { say(sync.friendly(err), true); }
    } }, "Olvidé mi contraseña");
    const viaTelegram = isTelegram() && telegramInitData() ? h("button", { class: "btn btn-primary", type: "button", onClick: async (e: Event) => {
      const b = e.currentTarget as HTMLButtonElement; b.disabled = true; say("Entrando con Telegram…");
      try { const r = await sync.signInWithTelegram(telegramInitData()); if (r.error) throw r.error; toast("Sesión iniciada con Telegram"); await draw(); } catch (err) { say("No se pudo entrar con Telegram. Inténtalo de nuevo o usa tu correo.", true); } finally { b.disabled = false; }
    } }, "Continuar con Telegram") : null;
    if (viaTelegram) card.append(h("p", { class: "muted", style: "margin:0" }, "Entra con tu cuenta de Telegram: sin contraseña ni correos."), h("div", { class: "row" }, viaTelegram), h("p", { class: "muted", style: "margin:0;font-size:var(--fs-xs)" }, "O usa tu correo:"));
    card.append(h("p", { class: "muted", style: "margin:0" }, "Opcional. Con una cuenta tus frases, progreso y notas se sincronizan entre dispositivos. Los datos que ya tienes aquí se subirán a la cuenta."), form, h("div", { class: "row" }, link, forgot), msg);
  }

  function drawRecovery() {
    const pass = field("acc-new", "Nueva contraseña (mínimo 10 caracteres)", "password", { autocomplete: "new-password", minlength: 10 });
    const form = h("form", { class: "stack", novalidate: true }, pass, h("button", { class: "btn btn-primary", type: "submit", style: "align-self:flex-start" }, "Guardar contraseña"));
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const pw = val("acc-new");
      if (pw.length < 10) return say("La contraseña necesita al menos 10 caracteres.", true);
      try { const r = await sync.updatePassword(pw); if (r.error) throw r.error; mode = "in"; toast("Contraseña actualizada"); await draw(); } catch (err) { say(sync.friendly(err), true); }
    });
    card.append(h("p", { class: "muted", style: "margin:0" }, "Elige una contraseña nueva para tu cuenta."), form, msg);
  }

  function drawSignedIn(email: string) {
    const statusEl = h("p", { class: "muted", role: "status", id: "sync-status", style: "margin:0" });
    const paint = () => { const st = sync.getStatus(); statusEl.textContent = st.kind === "syncing" ? "Sincronizando…" : st.kind === "error" ? `Error: ${st.message ?? "no se pudo sincronizar"}` : st.at ? `Última sincronización: ${relTime(st.at)}` : "Aún no se ha sincronizado."; };
    paint();
    const onStatus = () => { if (!document.body.contains(card)) { window.removeEventListener("frasario:sync-status", onStatus); return; } paint(); };
    window.addEventListener("frasario:sync-status", onStatus);

    const confirmInput = h("input", { class: "input", id: "acc-del", type: "text", autocomplete: "off", placeholder: "ELIMINAR" });
    card.append(
      h("p", { style: "margin:0" }, "Sesión iniciada como ", h("strong", null, email)), statusEl,
      h("div", { class: "row" },
        h("button", { class: "btn btn-secondary", type: "button", onClick: () => void sync.syncNow() }, "Sincronizar ahora"),
        h("button", { class: "btn btn-secondary", type: "button", onClick: async () => { await sync.signOut(false); toast("Sesión cerrada en este dispositivo"); await draw(); } }, "Cerrar sesión"),
        h("button", { class: "btn btn-secondary", type: "button", onClick: async () => { await sync.signOut(true); toast("Sesión cerrada en todos los dispositivos"); await draw(); } }, "Cerrar sesión en todos")),
      h("div", { class: "setrow" }, h("strong", null, "Eliminar mi cuenta"),
        h("span", { class: "muted", style: "font-size:var(--fs-xs)" }, "Borra tu cuenta y todos tus datos en la nube. Los datos de este dispositivo se conservan. Escribe ELIMINAR para confirmar."),
        h("div", { class: "row" }, confirmInput, h("button", { class: "btn btn-danger", type: "button", onClick: async () => {
          if ((confirmInput as HTMLInputElement).value.trim() !== "ELIMINAR") return say("Escribe ELIMINAR para confirmar.", true);
          try { await sync.deleteAccount(); toast("Cuenta eliminada"); await draw(); } catch (err) { say(sync.friendly(err), true); }
        } }, "Eliminar cuenta"))), msg);
  }

  const onAuth = (e: Event) => {
    if (!document.body.contains(card)) { window.removeEventListener("frasario:auth", onAuth); return; }
    const ev = (e as CustomEvent).detail?.event;
    if (ev === "PASSWORD_RECOVERY") mode = "recovery";
    void draw();
  };
  window.addEventListener("frasario:auth", onAuth);
  void draw();
  return card;
}
