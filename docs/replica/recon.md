# Recon: "10,000 sentences" (Android)

Paquete: `info.puzz.a10000sentences` · versión analizada: 0.3.4 (2019-09-19) · autor original: Tomo Krajina (SCIO)
Método: solo fuentes públicas + README/HELP del repo oficial. El APK subido NO fue abierto ni decompilado. (Actualizado tras recibir el repo: https://github.com/tkrajina/10000sentences)

## 0. Alcance (propuesto, a confirmar)
1. App/plataforma: Android (cliente nativo). Backend estático: puzzles descargados de storage.googleapis.com.
2. Slice: el bucle central (ver oración en tu idioma → adivinar las palabras en el idioma objetivo; estados TODO/DONE/REPEAT/IGNORE; anotaciones). Fuera: estadísticas avanzadas, quiz de escucha, ranking social.
3. Para quién: por definir (propio / nicho / producto a vender).

## Aviso legal importante
- El código original es **Apache-2.0** y está en GitHub. Si el objetivo es una versión propia, **hacer un fork** es legal y mucho más barato que reconstruir (conservando licencia y avisos). La reconstrucción "limpia" solo tiene sentido si quieres otro stack (Flutter, RN, web).
- Las frases vienen de **Tatoeba (CC-BY 2.0)**: exige atribución a Tatoeba y a sus autores.
- Proyecto discontinuado. El README dice que el autor hizo una **versión PWA en https://10000sentences.com**: es el mejor material de referencia de UX actual y, si quieres web, el punto de partida.
- Estructura del repo (módulos Gradle): `10000sentencesapp` (app), `apimodels` (modelos compartidos), `tatoebaimporter` (generador de colecciones desde Tatoeba), scripts `run_importer.sh` y `download_files.sh`. El importador resuelve la parte difícil del corpus.
- Discrepancia: el README habla de 12 idiomas; F-Droid dice 24. Confirmar contra la colección publicada.

## 1. Fuentes
| fuente | URL | aporta |
|---|---|---|
| F-Droid | https://f-droid.org/packages/info.puzz.a10000sentences/ | descripción, 24 idiomas, TTS, "NonFreeNet" |
| README + HELP oficial (GitHub) | https://github.com/tkrajina/10000sentences | mecánica de estados, flujo, anotaciones, TTS, TODO, 8 capturas |
| Versión PWA del autor | https://10000sentences.com | UX actual (sin revisar aún) |
| Fork con HELP | https://zff.dev/coy-yote/10000sentences | anotaciones, roadmap (stats, otros quizzes) |
| AlternativeTo | https://alternativeto.net/software/10-000-sentences/about | descripción, estado "discontinued" |
| IzzyOnDroid | https://apt.izzysoft.de/fdroid/index/apk/info.puzz.a10000sentences?repo=main | versión 0.3.4 |
| Capturas oficiales | tkrajina.github.io/10000sentences/images/001..008.png | pantallas (pendiente guardarlas en `screens/`) |

## 2. Inventario de pantallas (inferido; confianza media: capturas no revisadas)
| ID | pantalla | acceso | propósito | componentes clave | estados |
|---|---|---|---|---|---|
| S01 | Selección de idioma/colección | inicio | elegir par (p.ej. "Francés para hispanohablantes") | lista de colecciones, estado de descarga | vacía, descargando, error de red |
| S02 | Detalle de colección | tocar colección | progreso y entrada al quiz | contadores (nuevas/repeat/ignoradas), botón "Entrenar" | sin progreso, con progreso |
| S03 | Quiz de oraciones | Entrenar | ver la oración en tu idioma y reconstruir las palabras de la oración en el idioma objetivo | oración objetivo, banco de palabras, zona de respuesta, TTS | correcto, incorrecto, límite de REPEAT alcanzado |
| S04 | Resultado/feedback | tras responder | mostrar acierto y pasar a la siguiente | oración correcta, botón siguiente | acierto, fallo |
| S05 | Anotación de palabra | tocar palabra | escribir anotación, abrir Google Translate/AnkiDroid | diálogo, campo de texto, enlaces externos | sin anotación, con anotación |
| S06 | Lista de oraciones | desde colección | ver/filtrar por estado (REPEAT, IGNORE, nuevas) | lista, filtros, estado por oración | vacía, filtrada |
| S07 | Ajustes | menú | opciones (TTS, saltar fáciles) | switches, selectores | por defecto |
| S08 | Ayuda/FAQ | menú | explicar el método | texto | n/a |

## 3. Flujos
- **F01 Entrenar una oración:** S01 → S02 → S03 → S04 → S03 (siguiente). Camino feliz: ~3 toques hasta el primer quiz. Acierto total → DONE; fallo → REPEAT hasta acertar.
  edge: sin conexión sin puzzles descargados; TTS sin voz instalada; límite de REPEAT bloquea oraciones nuevas.
- **F02 Anotar una palabra:** S03/S06 → S05 → (Google Translate | AnkiDroid).
  edge: Translate/AnkiDroid no instalados.
- **F03 Descargar un idioma:** S01 → descarga → S02. edge: fallo de red, almacenamiento.
- **F04 Ignorar una oración:** S03/S06 → marcar IGNORE.
- **F05 Saltar oraciones fáciles (usuario avanzado):** figura en el TODO del README como no implementado en su día; la ficha de Play lo cita en otra app homónima, no atribuir a esta. (confianza baja)

## 4. Componentes
Banco de palabras (chips arrastrables/tocables), zona de respuesta, botón TTS, tarjeta de colección, contador de estados, diálogo de anotación, filtro de lista, toast de acierto/fallo, menú de ajustes.

## 5. Modelo de datos inferido
- **Collection** id, idioma_objetivo, idioma_origen, total_oraciones. *(alta: "24 idiomas, 2 direcciones")*
- **Sentence** id, texto_objetivo, texto_origen, orden_complejidad, tatoeba_id, autor/licencia. *(alta: README)*
- **SentenceProgress** sentence_id, estado (TODO | DONE | REPEAT | IGNORE), intentos, última_vez. *(alta: README)*
- **Annotation** id, texto, colección_id. Texto libre, "gramaticalmente neutro" (ej. "walk" para camminare/cammino/camminerò). La app NO lematiza: lo decide el usuario. *(alta: HELP)*
- **WordAnnotationLink** annotation_id, sentence_id, índice_palabra. *(media: "varias palabras con la misma anotación")*
- **Settings** tts, saltar_fáciles, límite_REPEAT. *(media)*
- Backend: las colecciones se descargan ya generadas (el README no dice desde qué host; **no verificado**, corrijo mi nota anterior que daba un bucket de Google Cloud). Origen de los datos, verificado en `download_files.sh`: exportaciones de Tatoeba (`links`, `sentences`, `sentences_detailed`) y, para 6 idiomas (en-sl, en-et, en-lv, en-sk, en-hr, en-sq), archivos TMX de OPUS OpenSubtitles2018. *(alta para el origen, nula para el host de descarga)*

## 6. Lo que no se puede clonar
- Corpus Tatoeba: reutilizable con atribución CC-BY 2.0, no es "propio".
- Voces TTS: dependen del dispositivo; las comerciales requieren licencia.
- Google Translate / AnkiDroid: integraciones por intent, requieren las apps instaladas.
- Marca/icono originales: no reutilizar.

## 7. Tamaño
Pantallas: 8 · Flujos: 5 · Entidades: 6.
Tamaño: **S** (un fin de semana) con fork; **S–M** reconstruyendo.
Partes difíciles: (1) corpus por complejidad y colecciones (ya resuelto en `tatoebaimporter`), (2) lógica del límite de REPEAT, (3) integración de TTS/Translate/AnkiDroid por intents (en web: Web Speech API y enlaces).

## Notas de verdad
- Las capturas oficiales no se revisaron; pantallas y estados son inferencias del README/HELP.
- El roadmap incluye un quiz de escucha (oír la oración y adivinar sin verla), nunca implementado en la app.
- La app "Learn English Sentences" (com.hcstudios...) y "English Sentence Master Guide" son productos distintos, no confundir.
