# Cambio de arquitectura: Hugo en lugar de Next.js

Sustituye la sección 2 de `architecture.md` (stack) y recorta la API. Sin Next.js, Hugo genera solo HTML estático, que encaja con el diseño local-first.

| capa | antes | ahora |
|---|---|---|
| sitio | Next.js (App Router) | **Hugo** (extended): páginas de colecciones, ayuda, atribución y la shell de la app, generadas desde `data/collections/*.json` |
| lógica de la app | React | **TypeScript vanilla** con módulos pequeños y web components (estilo Telegram Web K), empaquetado con esbuild vía Hugo Pipes (`js.Build`) |
| estilos | Tailwind | `tokens.css` + `components.css` (Hugo Pipes); `tailwind-theme.css` solo si se prefiere Tailwind CLI |
| datos locales | IndexedDB (Dexie) | igual |
| PWA | next-pwa | `manifest.webmanifest` + service worker propio (Workbox) que cachea shell y chunks |
| API | 11 rutas Next | **0 rutas de servidor**: `supabase-js` directo con RLS para sync (progreso, anotaciones, ajustes); export CSV y borrado de cuenta en el cliente (borrado vía función Supabase) |
| contenido | JSON en CDN | igual (R2/Storage); Hugo solo genera el índice |
| hosting | Vercel | Cloudflare Pages, Netlify o GitHub Pages |

Consecuencias:
- Cada pantalla de la app es una página Hugo con un `<div id="app">` y una isla TypeScript; la navegación entre S01-S08 la hace un router en cliente (history API) para que parezca una app, no un sitio.
- SEO y velocidad: las páginas públicas (colecciones, ayuda) salen prerenderizadas.
- Límite: sin servidor propio no hay lugar para secretos; todo lo sensible vive en políticas RLS y en el service role del importador (fuera del cliente).
- Multi-idioma de la interfaz: `i18n/*.yaml` de Hugo para textos fijos y ficheros JSON para la isla.

## Esquema: migración propuesta (SRS)
Anki y Lingvist programan repasos por intervalos. Añade a `user_sentence_progress`:

Ver `migrations_002_srs.sql` (campos `due_at`, `interval_days`, `ease`, `lapses`, tabla `daily_activity`, ajustes `daily_goal` y `theme`). Las fechas siguen en `timestamptz`.
