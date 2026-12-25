# Arquitectura: clon de "10,000 sentences"

Entradas: `recon.md`, `features.csv`. Salida SQL: `schema.sql`.

## Supuestos (por confirmar)
Sigues sin elegir plataforma ni objetivo, así que propongo el camino por defecto más cercano al original: **PWA local-first** (el propio autor migró a PWA). Si prefieres Android nativo o fork, la sección "Variantes" lo cubre. No leí el código del original; que el progreso viva en el dispositivo es una inferencia de que la app funciona offline y descarga los puzzles de un almacenamiento en la nube.

## 1. Forma general

```
Importador (script, offline)  ->  JSON por colección en CDN (R2/Storage)
                                         |
Cliente PWA (Next.js + TS) <-- descarga una vez, cachea en IndexedDB
   |  quiz, estados, anotaciones, TTS  (todo funciona sin red)
   |
   +-- (opcional) cuenta -> sync de progreso y anotaciones -> Postgres (Supabase)
```
Principio: el servidor es casi estático. El contenido se genera una vez y se sirve como archivos; la cuenta solo sincroniza progreso entre dispositivos.

## 2. Stack
| capa | elección | por qué |
|---|---|---|
| app | Next.js (App Router) + TypeScript, PWA | web instalable y offline, un solo código |
| almacenamiento local | IndexedDB con Dexie | progreso y colecciones sin red, consultas indexadas |
| estilo | Tailwind | tokens luego desde replica-design |
| base de datos | Postgres en Supabase | contenido y sync en una sola base, RLS incluido |
| auth | Supabase Auth (opcional) | la app original no exige cuenta; sin login todo es local |
| archivos | Cloudflare R2 o Supabase Storage | colecciones como JSON estático, barato |
| importador | script Node/Python propio, uso de la exportación semanal de Tatoeba | genera pares, ordena por complejidad y tokeniza |
| TTS | Web Speech API | equivale al TTS de Android, depende del navegador/dispositivo |
| hosting | Vercel | despliegue simple |
No hay pagos, email ni jobs en el alcance. Se añaden solo si decides monetizar.

## 3. Esquema
6 tablas en `schema.sql`: `collections`, `sentence_pairs`, `user_sentence_progress`, `annotations`, `annotation_words`, `user_settings`.
- **TODO no se guarda:** es la ausencia de fila en progreso. Solo existen filas DONE, REPEAT e IGNORE.
- **Acceso:** RLS. Contenido de solo lectura pública; tablas de usuario con `user_id = auth.uid()`. El importador usa service role.
- **Tokens precalculados** (`target_tokens`): el cliente no tokeniza, lo que evita errores en idiomas sin espacios.
- **Atribución:** autores y IDs de Tatoeba guardados por oración (CC-BY 2.0).
- **Límite REPEAT:** `user_settings.repeat_limit` (supuesto 20). Regla: si el nº de filas REPEAT de la colección >= límite, no se sirven oraciones TODO nuevas.

## 4. API (11 rutas + 1 estática)
| método ruta | qué hace | quién | entrada | salida | flujo |
|---|---|---|---|---|---|
| GET /api/collections | lista colecciones | público | n/a | colecciones | F03 |
| GET /api/collections/:slug/manifest | versión, nº de oraciones, URLs de chunks | público | slug | manifest | F03 |
| GET /cdn/collections/:slug/v:n/chunk-:k.json | pares de oraciones (estático) | público | n/a | ~500 pares | F03 |
| GET /api/sync/progress?since= | progreso cambiado desde fecha | usuario | since | filas | F01 |
| PUT /api/sync/progress | upsert por lote | usuario | filas | ok | F01, F04 |
| GET /api/annotations?collection= | anotaciones y palabras | usuario | colección | lista | F02 |
| PUT /api/annotations/:id | crea/edita anotación | usuario | texto | anotación | F02 |
| DELETE /api/annotations/:id | borra anotación | usuario | id | ok | F02 |
| PUT /api/annotations/:id/words | fija palabras asociadas | usuario | lista | ok | F02 |
| GET, PUT /api/settings | ajustes | usuario | campos | ajustes | F01, F05 |
| GET /api/export/annotations.csv | CSV para Anki | usuario | colección | CSV | F02 |
| DELETE /api/account | borra todos los datos | usuario | n/a | ok | cumplimiento |

Sin webhooks. Un job opcional: regenerar colecciones al actualizar Tatoeba (manual, no programado).
Sin API privada del original: el contenido sale de Tatoeba, no de la app.

## 5. Lo que muerde
- **Tokenización:** chino, japonés y tailandés no separan palabras con espacios; el quiz de palabras exige un tokenizador por idioma. Es el mayor riesgo del modelo.
- **Sync y conflictos:** dos dispositivos pueden cambiar la misma oración. Regla: gana el `updated_at` más reciente; subidas idempotentes por (user_id, pair_id).
- **Límite REPEAT:** debe calcularse igual en local y servidor; fuente de verdad: el cliente, el servidor solo guarda.
- **TTS:** no todos los idiomas tienen voz; mostrar el botón solo si existe.
- **Tamaño de descarga:** 10.000 pares ≈ unos MB; troceado en chunks y versionado para actualizar sin redescargar todo.
- **Licencias:** mostrar atribución a Tatoeba en la app; no mezclar frases con licencias distintas a CC-BY sin revisar.
- **Borrado de datos (GDPR):** `on delete cascade` desde `auth.users` cubre el borrado completo.
- Sin multi-tenancy, realtime ni emails.

## 6. Orden de construcción
1. **Slice vertical:** importador para un par de idiomas, 200 oraciones en JSON, S03 (quiz) y S04 con estados guardados en IndexedDB. Sin cuenta ni servidor. Prueba: acertar, fallar y ver REPEAT.
2. **Must-haves:** S01-S02 (colecciones y descarga, F03), límite REPEAT, orden por complejidad, importador completo, atribución Tatoeba.
3. **Should-haves:** S05 anotaciones (F02), TTS, IGNORE y S06 lista de oraciones, S07 ajustes.
4. **Could-haves:** cuenta y sync, export a Anki, saltar fáciles, estadísticas, quiz de escucha.
5. **Mejoras** que encuentre replica-entrepreneur.

## Variantes
- **Fork Android:** el repo ya tiene app, modelos y importador; solo actualizar dependencias y sustituir lo que cambió en Play/Android. Sin Postgres.
- **Expo (React Native):** misma arquitectura; sustituir IndexedDB por SQLite y Web Speech por expo-speech.

## Resumen
- Stack: PWA Next.js local-first + Postgres (Supabase) opcional para sync + JSON en CDN.
- 6 tablas, 11 rutas más 1 estática.
- Tres partes de mayor riesgo: tokenización por idioma, sync/límite REPEAT, cobertura de TTS.
- Siguiente paso: `/replica-design`.

## Fuente de las colecciones (actualizado)
Pedido: descargarlas de donde las descarga la app original. Lo verificado en `download_files.sh` del repo es **de dónde salen los datos**, no el host del que la app los baja en tiempo de ejecución (eso no está en el README ni lo he confirmado).

| origen | qué aporta | licencia / nota |
|---|---|---|
| Tatoeba exports (`downloads.tatoeba.org/exports`: `links`, `sentences`, `sentences_detailed`) | frases, traducciones, autores | CC-BY 2.0: atribución obligatoria |
| OPUS OpenSubtitles2018 (TMX, solo en-sl, en-et, en-lv, en-sk, en-hr, en-sq) | seis idiomas que Tatoeba cubre poco | **revisar licencia antes de publicar**; los enlaces del script son antiguos (http, `download.php`) y pueden haber cambiado |

Decisión de arquitectura: el clon **no enlaza en directo al almacenamiento del autor**. Razones: no hay permiso ni garantía de que siga existiendo (proyecto discontinuado), el tráfico lo pagaría él y la app dejaría de funcionar si lo retira. En su lugar replica el mismo pipeline: `fetch_sources.sh` baja las exportaciones públicas, el importador (el módulo `tatoebaimporter` del repo, Apache-2.0, o uno propio) genera los JSON y se publican en tu R2/Storage. Resultado: mismas colecciones, sin dependencia.
Si aun así quieres usar el host del original, hay que sacar la URL del código de la app (público) y confirmar con el autor que no le importa; no lo recomiendo como dependencia de producción.

## Actualización tras /replica-backend
- El esquema vigente son las migraciones de `supabase/migrations/`; `schema.sql` (con tablas de contenido) queda como referencia histórica: el contenido se sirve como JSON estático y en la base solo hay datos de usuario (6 tablas `sync_*`).
- No hay rutas de servidor propias: el cliente habla con Supabase (Auth + PostgREST con RLS) y con una Edge Function (`delete-account`). Ver `backend.md`.

## Actualización v2 (hoja «Learning Langs»)
El modelo de frases (estados TODO/DONE/REPEAT) se sustituye por cursos → mazos de ≤ 20 tarjetas → tarjetas con estado SRS. El contenido sigue siendo JSON estático generado desde `collections-src/sheet/`; en la base solo hay datos de usuario (`sync_cards`, `sync_decks`, `sync_notes`, `sync_activity`, `sync_settings`, `sync_resets`). Ver `spec-v2.md` y `backend.md`.
