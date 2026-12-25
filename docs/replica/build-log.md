# Registro de construcción

Fecha: 2026-11-05. Stack: Hugo 0.147 extended + TypeScript vanilla. Capa de datos local-first (IndexedDB con respaldo en memoria); sin servidor.

| ID | pantalla | estado | falta / notas |
|---|---|---|---|
| S01 | Colecciones (lista, descargar, crear mazo) | hecho | sin buscador de colecciones |
| S02 | Detalle de colección (estadísticas, meta, mapa de actividad) | hecho | |
| S03 | Quiz (ordenar, escribir, mixto) | hecho | sin opción múltiple ni escucha |
| S04 | Feedback en el hilo | hecho | integrado en S03 como burbuja |
| S05 | Notas sobre palabras | hecho | |
| S06 | Palabras (aprendidas, silenciadas, notas) | hecho | |
| S07 | Ajustes (tema, ejercicio, límite, meta, voz, copias) | hecho | |
| S08 | Ayuda y acerca de | hecho | páginas Hugo prerenderizadas, fuera del router de la app |

## Más difícil de lo previsto
- Atajos: Enter debe comprobar aunque el foco esté en una ficha; Espacio activa fichas. Se resolvió con una regla explícita.
- Sincronización de pruebas: el hilo recorta burbujas antiguas, lo que rompía conteos en los tests.
- La app no usa Tailwind: se descartó para no añadir un paso de compilación a Hugo.

## Pendiente honesto
- Cuentas y sincronización entre dispositivos (`/replica-backend`).
- Tokenizador para chino, japonés y tailandés.
- Probar el importador con las exportaciones reales de Tatoeba (aquí no hay acceso a ese dominio).
- Voces TTS: dependen del navegador; no verificadas en este entorno.
- No se probaron lectores de pantalla; sí teclado y ARIA básico.

## /replica-backend (2026-11-05)
Alcance: cuentas y sincronización opcionales con Supabase. Sin pagos, correo propio ni jobs (no aplican).
- Migración con 6 tablas, RLS, triggers (última escritura gana, fechas futuras recortadas, contadores que solo suben) y cuotas. 11 pruebas en Postgres real (PGlite) + prueba de mutación.
- Cliente: motor de sincronización (pull con cursor del servidor, push por lotes, reinicios y borrados lógicos), cuenta (alta, entrada, enlace mágico, recuperación, cerrar sesión en todos, eliminar cuenta). 9 pruebas de fusión + 21 e2e con 2 dispositivos y Supabase simulado, bajo CSP real.
- Seguridad: guardián de secretos en la compilación y en ejecución, CSP, borrado de cuenta por Edge Function.
- Regresión: 18/18 en la compilación sin sincronización.
- Defectos encontrados y corregidos: «Quitar descarga» borraba progreso que ahora vive en la nube; `location.reload()` tras reiniciar progreso (carrera); mensaje «Entrando…» residual; el guardián no detectaba claves de firma cortas en las pruebas.
- Pendiente: probar contra un Supabase real; política de privacidad; SMTP propio; verificar copias de seguridad del plan.

## Carpeta de cursos `collections-src/` (2026-11-05)
Pedido: una carpeta donde soltar los archivos y que los cursos se generen solos.
- `tools/generate.py` (solo biblioteca estándar): lee listas de frases (`.tsv/.txt/.csv`, cabeceras opcionales) y cursos de Tatoeba (`courses.json`); valida con mensajes por línea; escribe `static/collections/`.
- Posiciones estables entre ejecuciones (`collections-src/.state/`): editar o reordenar un archivo no descuadra el progreso. La versión sube sola y el cliente ofrece «Actualizar» conservando el progreso.
- Limpieza de cursos retirados sin borrar nada que no haya generado el propio generador; un archivo con errores conserva la última versión buena.
- Cliente: aviso de versión nueva, colecciones retiradas siguen usables, idiomas sin espacios (siempre «escribir»), service worker con red primero para `/collections/`.
- Pruebas: 32 del generador (con prueba de mutación), 11 e2e de «soltar → estudiar → editar → actualizar → retirar», 5 del modo desarrollo; regresión 18/18 y 21/21.
- Defecto encontrado: con «stale-while-revalidate» los cursos nuevos tardaban una carga extra en aparecer; corregido en el service worker.
- Sin probar: el importador con exportaciones reales de Tatoeba (tamaño y tiempos) y Windows.

## Reconstrucción v2 sobre la hoja «Learning Langs» (2026-11-08)
- Nuevo modelo: cursos por idioma → mazos de ≤ 20 tarjetas → tarjetas; estado SRS por tarjeta; sesiones de estudio/repaso/práctica; estadísticas sin puntajes.
- Generador de cursos reescrito (`tools/sheet.py`, `tools/generate.py`): 37 pruebas; el ejemplo incluido cumple las reglas.
- Núcleo con pruebas: SRS, corrección, sesiones, estadísticas (40 pruebas, 3 mutaciones detectadas; una prueba que faltaba se añadió al detectar que una mutación del suelo de facilidad pasaba).
- Sincronización adaptada: nueva migración de 6 tablas (12 pruebas en Postgres real, 2 mutaciones detectadas), fusión (11 pruebas), motor y E2E con dos dispositivos (23 pruebas).
- E2E de la app en Chromium con voz simulada: 43 pruebas (descarga, ruta bloqueada, estudio completo con las tres pruebas, fallos, deshacer, reanudar, repaso, práctica sin tocar el calendario, notas, tarjetas, estadísticas, atajos, paleta, sin voz, móvil, CSP).
- Defectos encontrados y corregidos en el camino: error al asignar la voz en algunos navegadores; caché de voces vacía que no se reintentaba; gráficos distorsionados; enlaces con aspecto de texto subrayado; atajos dentro de botones ilegibles; el test de sin-voz reactivaba la voz en cada carga.
- Sin probar: hoja completa, voz real, Supabase real, lectores de pantalla, Windows.
