// Botones de las páginas de idioma (en archivo aparte: la CSP no admite código en línea).
function copiar(texto) {
  if (navigator.clipboard) return navigator.clipboard.writeText(texto);
  const t = Object.assign(document.createElement("textarea"), { value: texto });
  document.querySelector("#share").append(t);
  t.select();
  const ok = document.execCommand("copy");
  t.remove();
  return ok ? Promise.resolve() : Promise.reject(new Error("copy"));
}
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-act]");
  if (!b) return;
  const act = b.dataset.act;
  const dlg = document.getElementById("share");
  if (act === "open") dlg.showModal();
  else if (act === "close") dlg.close();
  else if (act === "share") {
    const url = location.href;
    if (navigator.share) navigator.share({ title: document.title, url }).catch(() => {});
    else copiar(url).then(() => (b.textContent = "Enlace copiado"), () => (b.textContent = "Copia la dirección del navegador"));
  } else if (act === "theme") {
    const r = document.documentElement;
    const dark = r.dataset.theme ? r.dataset.theme === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
    r.dataset.theme = dark ? "light" : "dark";
    try { localStorage.setItem("basenda:theme", r.dataset.theme); } catch { /* sin almacenamiento */ }
  }
});
