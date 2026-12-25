# Reconstrucción v2: especificación y trazabilidad

Pedido: reconstruir la app para que se ajuste a la hoja de cálculo «Learning Langs», con repetición espaciada, pruebas de escritura, audición y quiz en cada estudio por mazo, mazos de máximo 20 tarjetas, un curso por idioma para hispanohablantes, lo mejor de Memrise, Anki y Lingvist, ruta secuencial por mazos, sin puntajes, y el diseño ya propuesto con mejoras de UX/UI y atajos.

## Lo que se pudo leer de la hoja y lo que no
- **Visto**: encabezados (`English (en) | IPA | Definition | Category | Level | … | Spanish (es) | … | French (fr) …`) y las primeras ~100 filas, en una vista aplanada que pierde los límites entre celdas. También se vieron los nombres de otras pestañas («Stats», «EXTRA», «Links»), pero **no su contenido**.
- **No visto**: el resto de las filas, el contenido de las otras pestañas y cualquier regla que pudieran contener (por ejemplo, una definición propia del algoritmo de repetición en «Stats»).
- **Consecuencia**: el importador se escribió contra la estructura de los encabezados y se probó con un ejemplo propio de 50 palabras en 5 idiomas y con casos de borde (varias traducciones por celda, marcas de género, romanización, marca `!`). Falta cargar la hoja completa: **exporta la pestaña Dictionary como CSV** y colócala en `collections-src/sheet/`.
- **Supuestos sobre la hoja** (confírmalos): el `!` inicial marca una traducción automática; una celda con comas/barras contiene sinónimos aceptables; `Level` está sin ajustar y no se usa; las columnas sin código de idioma (lenguas inventadas o sin código) se ignoran.

## Requisitos → implementación → prueba
| Requisito | Dónde | Cómo se comprueba |
|---|---|---|
| Algoritmo de repetición espaciada | `assets/ts/srs.ts`: variante de SM-2 (1 d, 3 d, luego ×facilidad; fallo reinicia; facilidad 1,3–3,5; dispersión ±5 %; tope de 1 año; repaso tardío cuenta algo más) | 40 pruebas unitarias, con 3 mutaciones que se detectan; E2E: tras un repaso crece el intervalo y tras un fallo vuelve a 0 con una caída |
| Pruebas de escritura, audición y quiz en cada estudio por mazo | `session.ts` + `study.ts`: lotes de 5 → presentación → quiz → audición → escritura; al final un repaso del mazo con las tres mezcladas; lo fallado se repite hasta acertar | pruebas de sesión (cobertura de las tres pruebas por tarjeta, reintentos, progreso monótono, guardar/restaurar); E2E con voz simulada |
| Mazos de máximo 20 tarjetas | `tools/generate.py` (`deck_size` ≤ 20 se valida), asignación estable | 37 pruebas del generador (incluye 20/21 tarjetas, inserciones, 1100 tarjetas → 55 mazos); E2E: mazos de 20, 20 y 10 |
| Un curso por idioma, todos para hispanohablantes | un curso por columna `Nombre (código)`; la fuente siempre es `es`; no hay curso de español | pruebas del generador y E2E (5 cursos, sin «Español») |
| Mejores features de Memrise, Anki y Lingvist | ver tabla siguiente | E2E |
| Ruta: cada mazo primero que el siguiente | `course.ts`/`study.ts`: un mazo se desbloquea al completar el anterior; no se puede saltar ni por dirección | E2E: mazos bloqueados, redirección, desbloqueo al completar |
| Sin puntajes: solo completitud y práctica en el tiempo | `stats.ts`, `statsview.ts`: mazos y tarjetas completados, etapas, días practicados, tiempo, pruebas/día, aprendidas acumuladas, previsión, constancia | E2E: no aparecen «puntos», «XP», «liga» ni «nivel» en estadísticas ni en el resumen |
| Diseño propuesto + mejoras UX/UI y atajos | mismos tokens y componentes; ver más abajo | E2E y capturas |

## Mejores features adoptadas
| De | Qué se tomó | Qué se dejó fuera |
|---|---|---|
| **Anki** | SM-2 con facilidad por tarjeta; explorador de tarjetas con búsqueda y filtros; suspender; deshacer; previsión de repasos; mapa de constancia; atajos de teclado en todo | tarjetas de varios tipos de plantilla, complementos, estadísticas por intervalos |
| **Memrise** | aprender en lotes pequeños (presentar y probar); mezcla de tipos de prueba (elegir, escuchar, escribir); notas propias («mems»); lista de difíciles; audio nativo del navegador | puntos, rachas con recompensa, ligas, vídeos de hablantes |
| **Lingvist** | la escritura como prueba principal; tolerancia a acentos; elección adaptativa de la prueba más débil; avance como porcentaje de lo aprendido; interfaz mínima y concentrada | modelos de frecuencia de palabras y contexto en frases (la hoja trae palabras, no frases) |

## Mejoras de UX/UI sobre el diseño anterior
- **Modo concentración** en las sesiones: sin paneles, barra de avance fina arriba, tarjeta grande, opciones numeradas y la respuesta correcta siempre visible tras responder.
- **Ruta de mazos** con estados claros (completado, siguiente, bloqueado, en curso), conector entre mazos y bloqueo accesible (`aria-disabled`).
- **Sesiones reanudables**: se guarda cada respuesta; Esc sale sin perder nada y se retoma donde se dejó.
- **Deshacer** la última respuesta (U) con restauración del calendario y de la actividad.
- **Teclado completo**: Enter, 1–4, Espacio/R, H, N, U, S, Esc; atajos con Alt mientras se escribe; `g` + letra para moverse; `/` para buscar idioma; **Ctrl+K** abre una paleta de comandos; `?` muestra la ayuda de atajos desde cualquier pantalla.
- **Estadísticas** con gráficos SVG accesibles (cada gráfico tiene un resumen para lectores de pantalla) y rango de 30 o 90 días.
- Inicio con el **siguiente paso claro** (repasar o continuar la ruta), insignia de repasos pendientes en la barra inferior, movimiento reducido respetado, foco visible y objetivos táctiles de 44 px.

## Decisiones que tomé por ti
- **Qué significa «completar» un mazo**: haber pasado, en la misma sesión, el quiz, la audición y la escritura de todas sus tarjetas, más el repaso final (lo fallado se repite hasta acertar). No exige puntuación.
- **Calidad de la respuesta** (para SM-2): fallo, acierto con ayuda (pista o acento corregido), acierto, acierto rápido escribiendo. Reconocer nunca cuenta como «rápido».
- **Listening**: oyes la palabra y eliges su significado. La voz es la del navegador; sin voz para ese idioma, la audición se omite.
- **Tarjetas dominadas**: intervalo de 21 días o más (convención de Anki).
- **Retención** («aciertos en repasos») es una estadística de práctica, no un puntaje; si no la quieres, se quita de `statsview.ts`.
- **Mazos propios** se retiraron (no estaban en el pedido).

## Pendiente
- Cargar la hoja completa y confirmar los supuestos de arriba.
- Voz real en dispositivos (solo se probó con voz simulada); lectores de pantalla.
- Supabase real (Auth, correos, Edge Function); política de privacidad.
- Ajustar los niveles cuando estén listos: hoy la ruta ignora `Level` por indicación.
