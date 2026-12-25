# Carpeta de cursos

Los cursos se generan y actualizan automáticamente a partir de la hoja de cálculo «Learning Langs» de Google Sheets:
**https://docs.google.com/spreadsheets/d/18fs50KVItoEVmCmOpMZLT8cZ3fpX8oXle2Ab9jqmeD4/edit**

```
collections-src/
  sheet/       learning-langs.csv (sincronizada automáticamente) y sheet.json
  .state/      lo escribe el generador: NO lo borres (guarda posiciones y mazos de cada tarjeta)
```

## 1. Sincronización automática con Google Sheets

El generador descarga la hoja directamente desde Google Sheets (pestaña Dictionary).
- Se sincroniza de forma automática en cada compilación (`npm run build`, `npm run collections`) y al arrancar el modo de desarrollo (`npm run dev`).
- En desarrollo (`npm run dev`), revisa periódicamente cada 60 segundos si hubo cambios en la hoja y regenera los cursos al detectarlos.
- Si no hay conexión a internet, se usa la copia local en caché (`collections-src/sheet/learning-langs.csv`).
- Puedes forzar la sincronización manual en cualquier momento con:
  ```bash
  npm run collections:sync
  ```

Estructura que se espera (fila 1 = encabezados):

| English (en) | IPA | Definition | Category | Level | … idiomas … |
|---|---|---|---|---|---|

- **`English (en)`** y **`Spanish (es)`** son obligatorias. Todos los cursos son para hispanohablantes: la tarjeta muestra la palabra en español y se responde en el idioma del curso.
- Cada otra columna con el formato **`Nombre (código)`** crea **un curso por idioma** (`French (fr)` → curso `fr`). Las columnas sin código entre paréntesis se ignoran con un aviso.
- **`English (en)`** también crea el curso de inglés, con su IPA y definición.
- **`Category`** y **`Level`** se guardan, pero **la ruta no usa el nivel** (todavía no está ajustado): los mazos se recorren en el orden de la hoja.
- Una celda puede tener varias traducciones separadas por coma, punto y coma o barra: todas se aceptan al escribir, se muestra la primera. Las marcas de género entre paréntesis, como `(m)` o `(f/m)`, se descartan; una romanización como `事故 (jiko)` se acepta como respuesta alternativa. Un `!` al inicio marca una traducción automática.

## 2. Mazos

Cada curso se divide en **mazos de como máximo 20 tarjetas**, en el orden de la hoja (filas 1–20 → mazo 1, 21–40 → mazo 2…). Las filas sin traducción en ese idioma, o con el mismo par español-traducción repetido, se omiten.

## 3. Opciones (`sheet/sheet.json`, opcional)

```json
{ "min_cards": 20, "deck_size": 20, "include": ["fr", "pt"], "exclude": ["la", "ia"], "attribution": "Hoja «Learning Langs» de …" }
```

- `min_cards` (20): un idioma con menos tarjetas completas no genera curso.
- `deck_size` (1–20): nunca puede superar 20.
- `include` / `exclude`: lista de códigos de idioma.
- `attribution`: se muestra en la app junto al curso.

## 4. Generar

```bash
npm run build               # genera los cursos y compila el sitio
npm run dev                 # servidor de desarrollo; regenera cuando cambias la hoja
npm run collections:check   # solo valida, sin escribir nada
python3 tools/generate.py --force   # regenera aunque no haya cambios
```

## Qué pasa al actualizar la hoja

- **Las posiciones y los mazos son estables**: una tarjeta que ya existía conserva su número y su mazo aunque cambies el orden de las filas. Las filas nuevas se añaden al último mazo que tenga hueco (o a uno nuevo). Así no se descuadra el progreso de nadie.
- La versión del curso sube sola cuando cambia algo; quien ya lo tenga verá un botón «Actualizar» y conservará su progreso.
- Si una fila desaparece, deja un hueco (su número no se reutiliza).
- Si quitas un idioma de la hoja, su curso se retira de la lista (quien ya lo descargó puede seguir usándolo).
- Si el archivo tiene errores, se conserva la última versión buena de los cursos.
- Guarda `collections-src/.state/` en tu control de versiones junto a la hoja.
- `learning-langs.example.csv` es un ejemplo con 50 palabras en 5 idiomas, escrito para probar la aplicación. Bórralo cuando pongas tu hoja real (si no, sus idiomas se mezclarían con los de tu hoja).
