# Componentes (spec)

Sistema medido en capturas de Lingvist (tarjetas grises redondeadas, lista de mazos con barra de progreso, pestañas segmentadas, lista de palabras con serif para el idioma objetivo). Nada de su marca, iconos ni textos: iconos = Lucide (MIT), copy propio, acento placeholder.

**Interpretación de "estilo VK/Telegram" (a confirmar):** (1) *UI*: shell de dos paneles (lista a la izquierda, conversación a la derecha), burbujas, insignias de contador, barra inferior en móvil; (2) *código*: TypeScript vanilla con módulos pequeños y web components, sin framework, como Telegram Web K. Ambas encajan con Hugo.

## Layout
```
>=1280  [ lista 320 | conversación (max 720, centrada) | info 300 ]
>=1024  [ lista 320 | conversación ]
<1024   una sola vista + TabBar; la lista y la conversación se apilan (back = flecha)
```
Header 56px, TabBar 56px (solo móvil), contenido max 720px.

## AppShell
  variantes  2 paneles, 3 paneles, 1 panel (móvil)
  estados    cargando (skeleton), sin colecciones (EmptyState), offline (banner)
  a11y       landmarks `nav`, `main`, `aside`; skip link; foco no se pierde al cambiar de vista
  usado en   todas

## DeckListItem (equivalente a "chat" en Telegram)
  contenido  icono Lucide, título, subtítulo (idioma origen→objetivo), ProgressBar fina, Badge de REPEAT
  estados    default, hover, activo (accent-soft), foco-visible (2px accent), descargando (barra), error de red (reintentar)
  tokens     surface, radius md, sp-3/sp-4, text/text-muted
  a11y       `<a>`, `aria-current="page"` en el activo; el Badge tiene texto oculto "12 por repetir"
  usado en   S01

## Header
  contenido  atrás (móvil), título, acciones (buscar, ajustes)
  a11y       `<header>`, botones con `aria-label`
  usado en   S02-S08

## TabBar (móvil)
  items      Colecciones, Aprender, Palabras, Perfil
  estados    default, activo (accent), con Badge
  a11y       `<nav>`, `aria-current`, objetivo táctil >= 44px
  usado en   S01, S02, S06

## SegmentedControl (Aprendidas / Silenciadas)
  estados    default, seleccionado (invertido text/bg), hover, foco-visible, deshabilitado
  a11y       `role="tablist"`, flechas izquierda/derecha
  usado en   S06 (Silenciadas = estado IGNORE)

## Button
  variantes  primary, secondary, ghost, danger
  tamaños    sm 32, md 40, lg 48
  estados    default, hover, active, foco-visible (2px accent, offset 2), deshabilitado, cargando
  tokens     accent/on-accent, radius pill (primary) o md, fs-sm/600
  a11y       `<button>`, cargando mantiene la etiqueta y `aria-busy`
  usado en   S02, S04, S05, S07

## IconButton
  tamaños    36 y 44; `aria-label` obligatorio; mismos estados que Button
  usado en   TTS (altavoz), cerrar, volver, ajustes

## Bubble (mensaje de la conversación de estudio)
  tipos      entrante (frase del mazo / feedback), saliente (tu respuesta), sistema (progreso, racha)
  estados    default, correcta (borde success + icono), incorrecta (borde danger + icono), pendiente
  tokens     bubble-in/out, radius 18 con esquina 6 en el lado de la cola
  a11y       `role="log"` en el hilo con `aria-live="polite"`; el feedback no depende solo del color
  usado en   S03, S04

## QuizCard (modos de tarjeta)
  modos      ordenar palabras (original), escribir respuesta (Lingvist/Anki), opción múltiple (Memrise), escuchar y escribir
  estados    pregunta, respondida-correcta, respondida-incorrecta, límite REPEAT alcanzado, sin oraciones
  a11y       mismo flujo con teclado: Enter = comprobar, 1-4 = opción, Espacio = TTS
  usado en   S03

## WordChip (banco de palabras)
  estados    default, hover, pulsado, colocado (atenuado), foco-visible, deshabilitado
  tokens     surface, border, radius md, fs-md
  a11y       `<button>`; el área de respuesta es una lista, reordenable con teclado
  usado en   S03

## Input (respuesta escrita)
  estados    default, foco (borde accent), error, correcto, deshabilitado
  tokens     border-input (3:1), radius md, fs-md
  a11y       `<label>` visible u oculto, `aria-describedby` para el mensaje; `lang` del idioma objetivo
  usado en   S03, S05, S06 (búsqueda)

## ProgressBar / GoalRing
  ProgressBar  fina (6px), track surface, relleno success o accent, `role="progressbar"` con valor
  GoalRing     objetivo diario (frases hoy / meta), texto central
  usado en   S01, S02, perfil

## StatCard
  contenido  etiqueta + valor (por practicar, racha, aciertos, nuevas)
  estados    default, cargando, sin datos
  usado en   S02

## WordRow (lista de palabras)
  contenido  palabra en serif (target-text), traducción en sans, ejemplo en serif, "visto hace…", botón TTS, expandir
  estados    default, expandido, silenciada, con anotación
  a11y       expandir con `aria-expanded`
  usado en   S06

## Dialog / BottomSheet (anotación)
  estados    abierto, guardando, error; cierra con Esc y toque fuera
  a11y       `<dialog>`, foco atrapado y devuelto al abrir/cerrar
  usado en   S05

## Switch, Badge, Toast, EmptyState, Skeleton, Heatmap
  Switch     `role="switch"`; Badge numérico en accent (máx "99+"); Toast con `role="status"`
  EmptyState ilustración propia + frase propia + una acción
  Heatmap    actividad de 12 semanas (estilo Anki), con tabla accesible alternativa
  Skeleton   se desactiva con `prefers-reduced-motion`

## Modo oscuro
Claro por defecto en `:root`, oscuro por `prefers-color-scheme` o por `data-theme="dark"` (selector manual en Ajustes, se guarda en localStorage con try/catch). Sin colores crudos en componentes: solo `var(--c-*)`.
