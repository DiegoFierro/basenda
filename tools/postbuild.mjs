// Tras `hugo`:
// (1) comprueba que no se filtró ninguna clave secreta,
// (2) genera public/_headers con CSP y reglas de caché óptimas (immutable / SWR),
// (3) mide presupuesto de assets y opcionalmente precomprime (.gz / .br) con --compress.
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { brotliCompressSync, constants as zlibConstants, gzipSync } from "node:zlib";

const args = process.argv.slice(2);
const compress = args.includes("--compress");
const dir = args.find((a) => !a.startsWith("-")) ?? "public";

const walk = (d) =>
  readdirSync(d).flatMap((f) => {
    const p = join(d, f);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });

let bad = 0;
let rawBytes = 0;
let gzBytes = 0;
let brBytes = 0;
let compressedFiles = 0;

for (const f of walk(dir)) {
  if (/\.(html|js|css|json|webmanifest|txt|map)$/.test(f)) {
    const t = readFileSync(f, "utf8");
    if (/sb_secret_[A-Za-z0-9_-]{10,}/.test(t)) {
      console.error("SECRETO en", f, ": clave sb_secret_");
      bad++;
    }
    for (const m of t.matchAll(/eyJ[A-Za-z0-9_-]{10,}\.([A-Za-z0-9_-]{10,})\.[A-Za-z0-9_-]{10,}/g)) {
      try {
        if (JSON.parse(Buffer.from(m[1], "base64url").toString()).role === "service_role") {
          console.error("SECRETO en", f, ": JWT service_role");
          bad++;
        }
      } catch {
        /* no es JSON */
      }
    }
  }

  if (compress && /\.(js|css|json|svg|html|webmanifest)$/.test(f) && !f.endsWith("sw.js")) {
    const buf = readFileSync(f);
    if (buf.length >= 1024) {
      const gz = gzipSync(buf, { level: 9 });
      const br = brotliCompressSync(buf, {
        params: { [zlibConstants.BROTLI_PARAM_QUALITY]: 6 },
      });
      rawBytes += buf.length;
      gzBytes += gz.length;
      brBytes += br.length;
      if (gz.length < buf.length * 0.95) writeFileSync(`${f}.gz`, gz);
      if (br.length < buf.length * 0.95) writeFileSync(`${f}.br`, br);
      compressedFiles++;
    }
  }
}

if (bad) {
  console.error(`\n${bad} secreto(s) en el sitio compilado. Abortando.`);
  process.exit(1);
}
console.log("Sin claves secretas en el sitio compilado.");

if (compress && rawBytes > 0) {
  const gzRatio = ((1 - gzBytes / rawBytes) * 100).toFixed(1);
  const brRatio = ((1 - brBytes / rawBytes) * 100).toFixed(1);
  console.log(
    `Precompresión (${compressedFiles} archivos): raw ${(rawBytes / 1024).toFixed(1)} KB | gz ${(gzBytes / 1024).toFixed(1)} KB (-${gzRatio}%) | br ${(brBytes / 1024).toFixed(1)} KB (-${brRatio}%)`
  );
}

// CSP: el único script en línea es el del tema; se permite por hash.
const html = readFileSync(join(dir, "index.html"), "utf8");
const inline = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(
  (m) => `'sha256-${createHash("sha256").update(m[1]).digest("base64")}'`
);
const csp = [
  "default-src 'self'",
  `script-src 'self' https://telegram.org ${inline.join(" ")}`.trim(),
  "style-src 'self' https://fonts.googleapis.com",
  "style-src-attr 'unsafe-inline'",
  "font-src https://fonts.gstatic.com",
  "img-src 'self' data:",
  "connect-src 'self' https://*.supabase.co",
  "worker-src 'self'",
  "frame-src https://www.openstreetmap.org",
  "manifest-src 'self'",
  "base-uri 'self'",
  "form-action 'self'",
  // Telegram Web/Desktop abren la Mini App dentro de un iframe; cualquier otro sitio sigue sin poder enmarcarla
  "frame-ancestors https://web.telegram.org https://*.telegram.org",
  "object-src 'none'",
].join("; ");

const headers = [
  "/*",
  `  Content-Security-Policy: ${csp}`,
  "  X-Content-Type-Options: nosniff",
  "  Referrer-Policy: strict-origin-when-cross-origin",
  "  Permissions-Policy: camera=(), microphone=(), geolocation=()",
  "  Cross-Origin-Opener-Policy: same-origin",
  "",
  "/ts/*",
  "  Cache-Control: public, max-age=31536000, immutable",
  "",
  "/css/*",
  "  Cache-Control: public, max-age=31536000, immutable",
  "",
  "/collections/*/chunk-*.json",
  "  Cache-Control: public, max-age=604800, stale-while-revalidate=86400",
  "",
  "/collections/index.json",
  "  Cache-Control: public, max-age=3600, stale-while-revalidate=86400",
  "",
  "/collections/*/manifest.json",
  "  Cache-Control: public, max-age=3600, stale-while-revalidate=86400",
  "",
  "/sw.js",
  "  Cache-Control: public, max-age=0, must-revalidate",
  "",
].join("\n");

writeFileSync(join(dir, "_headers"), headers);
console.log("Escrito", join(dir, "_headers"), "(CSP + Cache-Control immutable / SWR)");
