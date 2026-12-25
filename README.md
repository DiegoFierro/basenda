# Frasario

Aplicación web progresiva (PWA) de aprendizaje de idiomas **para hispanohablantes**, diseñada para operar bajo una arquitectura **offline-first** (100% local en el dispositivo del usuario, sin necesidad de registro ni cuentas en la nube) y con soporte multiplataforma (Web, Android APK y ejecutables de escritorio).

El contenido se genera de forma determinista y estricta a partir de la hoja curricular central «Learning Langs». Cada curso se estructura en **niveles CEFR (A1, A2, B1, B2)** divididos en **mazos cerrados de hasta 20 tarjetas**, acompañados de **unidades culturales integradas** (con Lector Inteligente y Práctica Cloze) y certificación de completitud para compartir en **LinkedIn**.

---

## 1. Visión General y Alcance del Producto

* **Naturaleza del proyecto**: PWA instalable, offline-first con sincronización automática en segundo plano al recuperar la conexión a internet.
* **Empaquetado multiplataforma**: Compatible con la generación de APK para Android (vía Capacitor o Bubblewrap TWA) y ejecutables de escritorio (Linux, Windows, macOS vía Tauri o Electron). Ver guía completa en [`docs/multiplataforma.md`](file:///home/tortuganegra/Escritorio/frasario/docs/multiplataforma.md).
* **Modelo de usuario**: Estudio puramente personal y local almacenado en IndexedDB. No requiere inicio de sesión obligatorio ni almacena perfiles en la nube para estudiar.
* **Certificación LinkedIn**: Al completar el 100% de los mazos de un curso, el sistema emite un certificado oficial con identificador único determinista (`FR-XXXXXXXX`), enlace de inserción directa a la sección de certificaciones de LinkedIn (*Add to Profile*), botón para compartir en el feed y exportación en formato SVG vectorial.
* **Estructura estricta de 4 niveles CEFR**: Los contenidos se organizan secuencialmente en **A1, A2, B1 y B2**, asignando cada mazo a su módulo correspondiente.

---

## 2. Gestión de Idiomas y Localización

* **Cobertura universal de idiomas**: Inclusión de cualquier idioma (natural, construido o regional) sin requerir código ISO formal; el sistema genera automáticamente identificadores canónicos (*slugs* estables) a partir del nombre del idioma.
* **Regla de validación del signo de exclamación (`!`)**:
  * Cualquier celda que contenga el signo `!` denota una traducción preliminar o pendiente de validación lingüística humana, por lo que **se excluye automáticamente de las tarjetas interactivas** de estudio.
  * Aquellos idiomas que no cuenten con tarjetas interactivas validadas se presentan en la interfaz con el indicador y estado **«Curso en construcción»**, informando al estudiante de manera clara.
* **Sistemas de entrada y teclados virtuales**:
  * **Teclados virtuales en pantalla**: Disponibles para idiomas con alfabetos y sistemas de escritura propios (Cirílico, Griego, Árabe, Hebreo).
  * **Barra de caracteres diacríticos y especiales**: Para idiomas que comparten alfabeto latino con signos adicionales (ej. `á, é, í, ó, ú, ñ, ü, ç, œ, æ, č, š, ž, ł, ø, å...`), con inserción directa en la posición actual del cursor.

---

## 3. Roles y Enfoque Metodológico

El sistema opera bajo la convergencia de tres perfiles especializados:
1. **Arquitecto de Software Educativo**: Diseña la navegación fluida, almacenamiento local de alto rendimiento (IndexedDB), accesibilidad (lectores de pantalla, contraste WCAG AAA, foco de teclado) y soporte multiplataforma.
2. **Experto en Lingüística Aplicada**: Gestiona la progresión de vocabulario, normalización ortográfica estricta, reglas de proximidad (distancia de Levenshtein para alertas «¡Muy cerca!») y atajos ergonómicos de verificación.
3. **Diseñador Instruccional**: Estructura los contenidos en unidades cerradas con lecturas de arraigo regional, lector inteligente de vocabulario coloreado y bancos de práctica por completamiento de oraciones contextuales (*cloze*).

---

## 4. Reglas Estrictas del Sistema

* **Mazos cerrados y predeterminados**: El estudio se basa estrictamente en el mazo oficial asignado a cada nivel y unidad. No se permite la creación arbitraria de mazos ni la adición libre de palabras sueltas desde los textos.
* **Progreso unidireccional**: Cada tarjeta y mazo transita por un ciclo de vida transparente:
  $$\text{No visto} \longrightarrow \text{En proceso} \longrightarrow \text{Dominado}$$
* **Contenido cultural con arraigo regional**: Cada unidad cuenta con textos adaptados al nivel que reflejan la geografía, tradiciones, historia o vida cotidiana de las comunidades donde se habla el idioma meta.

---

## 5. Estructura de la Unidad de Aprendizaje (Módulo Integrado)

Accesible para cada mazo desde la ruta `#/c/:slug/d/:deck/unit`:
1. **Texto Cultural (Lectura Adaptada)**: Breve lectura (3–5 párrafos) adaptada a la complejidad sintáctica del nivel CEFR.
2. **Lector Inteligente (Mapeo de Vocabulario)**:
   * **Palabras dominadas**: Texto regular sin resaltar.
   * **Palabras pendientes o nuevas**: Destacadas visualmente como fichas interactivas (*chips* resaltados) con popover de consulta rápida (traducción, contexto y estado).
3. **Banco de Frases de Práctica (*Cloze* / Completamiento)**:
   * Oraciones representativas del texto con la palabra clave oculta (`[...]`).
   * Verificación interactiva de escritura activa con alertas de proximidad en tiempo real.
4. **Acceso directo al Estudio Intensivo**: Enlace para ejercitar el mazo correspondiente mediante la sesión de 20 tarjetas (quiz, audición, escritura).

---

## 6. Lógica de Interacción y Accesibilidad (UI/UX)

* **Autoverificación instantánea**: Al escribir la respuesta exacta en el campo de texto, el sistema la valida automáticamente sin necesidad de pulsar botones adicionales (configurable por el usuario).
* **Alertas de proximidad**: Indicadores en tiempo real cuando la respuesta difiere por un margen mínimo (distancia Levenshtein $\le 1$, falta de acento o diacrítico).
* **Atajo contextual de la tecla `Enter`**:
  * Primer toque: verificar o evaluar la respuesta introducida.
  * Segundo toque: avanzar inmediatamente a la siguiente tarjeta o ejercicio.
* **Navegación y secuenciación**:
  * Modo secuencial estricto opcional (requiere dominar el mazo previo para desbloquear el siguiente).
  * Modo de libre exploración entre mazos y unidades.
* **Ajustes de apariencia y accesibilidad**:
  * Modos de color: Oscuro, Claro o determinado por el Sistema.
  * Tamaños de fuente: Pequeña (90%), Normal (100%), Grande (115%) y Muy Grande (130%).
  * Familias tipográficas: Sistema Sans-serif, Serif humanista y **Tipografía Disléxica / Accesible** (con mayor distinción visual entre caracteres).

---

## 7. Comandos y Desarrollo

```bash
# Desarrollo local con recarga y vigilancia continua de la hoja
npm run dev

# Generar compilación de producción optimizada en ./public
npm run build

# Comprobación de tipos TypeScript
npm run typecheck

# Suite completa de pruebas automatizadas
npm test
```

### Sincronización de Contenidos
Para descargar y actualizar manualmente los datos desde Google Sheets:
```bash
npm run collections:sync
```

### Empaquetado para Android y Escritorio
Consulta las instrucciones paso a paso en:
* [`docs/multiplataforma.md`](file:///home/tortuganegra/Escritorio/frasario/docs/multiplataforma.md): Creación de APK para Android (Capacitor / Bubblewrap TWA) y binarios nativos para Linux, Windows y macOS (Tauri / Electron).
* [`docs/telegram.md`](docs/telegram.md): Uso como Mini App de Telegram (BotFather, enlaces directos, login con Telegram y limitaciones del WebView).

---

## 8. Arquitectura del Código

```
assets/
  css/           tokens.css, components.css, app.css (estilos, variables, fuentes, teclados)
  ts/
    app.ts         Estado global, inicialización y aplicación de apariencia/temas
    certificate.ts Generación de certificados de completitud LinkedIn y exportación SVG
    cultural.ts    Textos culturales regionales, generador cloze y niveles CEFR
    grade.ts       Evaluación de respuestas, distancia de Levenshtein y alertas de proximidad
    keyboards.ts   Teclados virtuales en pantalla (Cirílico, Griego, Árabe, Hebreo) y diacríticos
    unit.ts        Unidad integrada (Lector inteligente con vocabulario coloreado y frases cloze)
    study.ts       Sesión de estudio de mazo (20 tarjetas, escritura, autoverificación, accesorios)
    courses.ts     Explorador de cursos (soporte de cursos en construcción y métricas)
    course.ts      Vista de curso agrupada por niveles CEFR (A1-B2), bloqueo secuencial y CTA
    settings.ts    Panel de configuración (apariencia, accesibilidad, autoverificación, nombre)
    store.ts       Capa de persistencia local en IndexedDB y caché offline
    main.ts        Enrutador SPA (#/), gestión de eventos online/offline y ciclo de vida
tools/
  generate.py    Compilador de cursos: CSV → JSON manifests, soporte de cursos en construcción
  sheet.py       Analizador universal de hojas de cálculo, regla '!' y slugs universales
docs/
  multiplataforma.md Guía de empaquetado para Android APK y ejecutables de escritorio
tests/
  logic.test.ts  Pruebas de algoritmos (distancia de edición, cloze, certificados, CEFR)
  test_generate.py Pruebas del generador de cursos y análisis universal de idiomas
```
