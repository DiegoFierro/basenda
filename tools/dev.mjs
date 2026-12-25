// Modo desarrollo: genera los cursos, arranca `hugo server` y vuelve a generar cada vez que cambia collections-src/.
import { spawn, spawnSync } from "node:child_process";
import { readdirSync, statSync, existsSync } from "node:fs";
import { join } from "node:path";

const SRC = "collections-src";
const HUGO = process.env.HUGO_BIN || "hugo";
const PY = process.env.PYTHON || "python3";

const generate = () => spawnSync(PY, ["tools/generate.py"], { stdio: "inherit" });
// Firma = nombre, tamaño y fecha de cada archivo (sin mirar .state, que escribe el propio generador).
const signature = (dir = SRC) => {
  if (!existsSync(dir)) return "";
  return readdirSync(dir, { withFileTypes: true }).filter((e) => e.name !== ".state" && e.name !== "README.md").map((e) => {
    const p = join(dir, e.name);
    return e.isDirectory() ? e.name + "/" + signature(p) : `${e.name}:${statSync(p).size}:${statSync(p).mtimeMs}`;
  }).join("|");
};

generate();
const server = spawn(HUGO, ["server", ...process.argv.slice(2)], { stdio: "inherit" });
server.on("exit", (c) => process.exit(c ?? 0));
let last = signature(), timer = null;
setInterval(() => {
  const now = signature();
  if (now === last) return;
  last = now; clearTimeout(timer);
  timer = setTimeout(() => { console.log("\n[collections-src] cambios detectados: regenerando cursos…"); generate(); last = signature(); }, 600);
}, 1000);

// Comprueba periódicamente actualizaciones en Google Sheets en segundo plano
setInterval(() => {
  spawn(PY, ["tools/sync_sheet.py"], { stdio: "inherit" });
}, 60_000);

for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => { server.kill(sig); process.exit(0); });
