# Guía para escribir lecciones en Markdown

Las lecciones y ejercicios de cada idioma se escriben en **Markdown** dentro de `collections-src/lecciones/<idioma>/` y el sistema las traduce automáticamente a los archivos JSON que consume la aplicación (`static/collections/<idioma>/lecciones/`).

---

## 1. Dónde guardar las lecciones

Crea una carpeta con el código del idioma (`slug`, el mismo que aparece en `static/collections/index.json`, por ejemplo `arn`, `en`, `fr`, `pt`, `ar`) dentro de `collections-src/lecciones/`:

```text
collections-src/
  lecciones/
    arn/
      01-saludo-en-la-ruka.md
      02-la-familia.md
```

* El nombre del archivo puede llevar el número de lección como prefijo (`01-...md`, `02-...md`) o declararse en la cabecera (`lesson: 1`).
* Cada número de lección (`1..100`) se corresponde con el número de mazo del curso.

---

## 2. Estructura de un archivo `.md`

Cada archivo comienza con un bloque de metadatos entre `---` (*frontmatter*) seguido de secciones con encabezados `##`:

```markdown
---
lesson: 1
level: A1
title: Saludo y encuentro cotidiano
highlight: manual
---

## Lectura

Al llegar a casa de un amigo decimos [[مرحبا|hola|marḥabā|/marħabaː/]] o [[السلام عليكم|la paz sea contigo|as-salāmu ʿalaykum|/as.sa.laː.mu ʕa.laj.kum/]] y compartimos [[خبز|pan|jubz|/xubz/]] y té caliente.

Segundo párrafo opcional de la lectura.

## Quiz único

¿Cuál es el saludo más habitual para decir «hola»?

- [x] مرحبا
- [ ] خبز
- [ ] شكرا

## Quiz múltiple

Selecciona las palabras que aparecen en la lectura:

- [x] مرحبا
- [x] خبز
- [ ] شكرا

## Cloze

- Al entrar saludamos diciendo {{مرحبا}} con alegría. | Hola. | marḥabā | /marħabaː/
```

---

## 3. Referencia de campos y secciones

### Metadatos (`--- ... ---`)

| Campo | Obligatorio | Valores posibles | Descripción |
| :--- | :--- | :--- | :--- |
| `lesson` | Sí (si el archivo no empieza con número) | `1`, `2`, `3`… | Número de lección / mazo al que pertenece. |
| `level` | No | `A1`, `A2`, `B1`, `B2` | Nivel MCER. Si se omite, se calcula automáticamente (`1–25` A1, `26–50` A2, `51–75` B1, `76–100` B2). |
| `title` | No | Texto libre | Título visible en la pestaña de lecciones. Si se omite, usa `# Título` o `Lección N`. |
| `region` | No | Texto libre | Región o contexto opcional. |
| `highlight` | No | `manual`, `pending`, `all`, `none` | Modo de resaltado de vocabulario en la lectura (por defecto `manual`). |

### `## Lectura` (obligatoria)
* Escribe uno o más párrafos separados por una línea en blanco.
* Para marcar palabras interactivas en modo `manual`, enciérralas entre corchetes dobles (funcionen o no tengan tarjeta asociada en el curso):
  * `[[palabra]]`: busca su significado automáticamente en las tarjetas del curso.
  * `[[palabra|significado]]`: resalta la palabra y muestra el significado indicado.
  * `[[palabra|significado|transcripcion]]`: muestra significado y transcripción manual.
  * `[[palabra|significado|transcripcion|ipa]]`: muestra significado, transcripción y AFI/IPA manual (incluso si aún no existe tarjeta).

### `## Quiz único` (opcional)
* Primera(s) línea(s): enunciado de la pregunta.
* Lista con `- [x]` para la única opción correcta y `- [ ]` para las incorrectas.

### `## Quiz múltiple` (opcional)
* Primera(s) línea(s): enunciado de la pregunta.
* Lista con `- [x]` para todas las opciones correctas (puede haber más de una) y `- [ ]` para las incorrectas.

### `## Cloze` (opcional)
Cada ítem va en una línea de lista (`- ...`) separado por barras verticales `|`:

```markdown
- Oración con {{respuesta / variante2}} integrada. | Traducción al español. | transcripción opcional | /ipa opcional/
```

* También puedes escribir `___` en la oración y poner la respuesta como segunda columna:
  `- Oración con ___ integrada. | respuesta / variante2 | Traducción al español. | transcripción opcional | /ipa opcional/`
* Si hay más de una variante válida, sepáralas con `/` o `;`.

---

## 4. Cómo traducir a JSON y probar

Ejecuta cualquiera de estos comandos desde la raíz del proyecto:

```bash
# Traducir solo las lecciones Markdown -> JSON
npm run lessons

# O ejecutar el generador general (actualiza cursos + traduce lecciones sin borrarlas)
npm run collections -- --no-sync

# Verificar sintaxis de todas las lecciones sin escribir archivos
python3 tools/lessons_md.py --check
```

### Ejemplo incluido en el proyecto
Puedes revisar y editar el ejemplo en árabe en:
* **Fuente Markdown:** `collections-src/lecciones/ar/01-saludo-y-encuentro.md`
* **JSON generado:** `static/collections/ar/lecciones/01.json` e `static/collections/ar/lecciones/index.json`
