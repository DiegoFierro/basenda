# Backend de Frasario

Alcance real: **cuentas y sincronización opcionales** con Supabase (Auth + Postgres + una Edge Function). No hay pagos, correo propio ni trabajos programados: la app no los necesita (ver `architecture.md`). Sin configuración, el sitio se compila **sin** código de cuentas (38 KB) y todo funciona en local.

## Qué hay
| pieza | archivo | estado |
|---|---|---|
| Esquema y reglas de acceso | `supabase/migrations/20261106000100_sync.sql` | probado en Postgres real (PGlite): 12 pruebas y 2 mutaciones |
| Datos ficticios locales | `supabase/seed.sql` | sin probar contra Supabase real |
| Configuración de Auth local | `supabase/config.toml` | sin probar (CLI de Supabase no disponible aquí) |
| Borrado de cuenta | `supabase/functions/delete-account/index.ts` | escrita, **sin ejecutar** (no hay Deno ni proyecto) |
| Motor de sincronización | `assets/ts/sync.ts`, `merge.ts` | merge: 9 pruebas; flujo: prueba de 2 dispositivos con Supabase **simulado** |
| Interfaz de cuenta | `assets/ts/account.ts` (Ajustes) | probada con el servidor simulado |
| Cabeceras (CSP) y guardián de secretos | `tools/postbuild.mjs` | probado |

## Pasos que haces tú (yo no creo cuentas ni manejo claves)
1. Crea un proyecto en Supabase.
2. Aplica la migración: `supabase link --project-ref <ref>` y `supabase db push` (o pega el SQL en el editor SQL).
3. Panel → Authentication → URL Configuration: pon tu dominio como *Site URL* y añade `https://tu-dominio/` a *Redirect URLs* (el flujo PKCE vuelve ahí tras confirmar el correo o recuperar la contraseña).
4. Panel → Authentication: activa confirmación de correo, contraseña mínima de 10 caracteres con mayúsculas, minúsculas y números (ver `supabase/config.toml`).
5. Despliega la función: `supabase functions deploy delete-account` y `supabase secrets set ALLOWED_ORIGIN=https://tu-dominio`.
6. Copia `.env.example` a `.env.local`, pon `HUGO_SUPABASE_URL` y `HUGO_SUPABASE_ANON_KEY` (clave **pública**), y compila: `set -a; . ./.env.local; set +a; npm run build`.
7. Correo de producción: el correo integrado de Supabase tiene un límite muy bajo y solo es para pruebas. Para producción configura SMTP propio (Resend, Postmark, etc.) en Authentication → SMTP, con un dominio tuyo. **Es la parte más probable de dar problemas al lanzar.**

## Modelo de sincronización
- Contenido (cursos, mazos, tarjetas) = JSON estático. En la base solo hay datos de usuario, en 6 tablas `sync_*`: `sync_cards` (estado de repaso de cada tarjeta: facilidad, intervalo, repeticiones, caídas, vencimiento, aciertos por tipo de prueba, suspendida), `sync_decks` (mazos iniciados y completados), `sync_notes`, `sync_activity` (actividad por curso y día), `sync_settings` y `sync_resets`.
- Última escritura gana por fila (`updated_at` del cliente). El servidor ignora una escritura más antigua que la guardada y recorta fechas futuras (5 min) para evitar que un reloj mal puesto «gane» siempre.
- La descarga usa `synced_at` (hora del servidor) como cursor, con 2 s de solapamiento. Es idempotente.
- Actividad diaria: los contadores solo suben (si dos dispositivos estudian el mismo día se conserva el mayor de cada contador, no la suma: limitación conocida).
- Borrados: las notas usan borrado lógico; el reinicio de progreso de un curso es una fila `sync_resets` que invalida todo lo anterior a ese momento (tarjetas, mazos, actividad y notas).
- El estado de repaso se sincroniza por tarjeta; la sesión en curso (preguntas pendientes) **no** se sincroniza: es local.
- Al entrar por primera vez, los datos locales se suben a la cuenta. Si el dispositivo tenía datos de **otra** cuenta, se pregunta antes.
- «Quitar descarga» conserva el progreso y las notas (se quitan solo las tarjetas).

## Seguridad: checklist
- [x] Secretos solo en variables de entorno; `.env*` en `.gitignore`. Solo se incrusta la clave pública. `tools/postbuild.mjs` **aborta** la compilación si encuentra `service_role` o `sb_secret_` en el sitio, y `sync.ts` se niega a arrancar con una (probado con claves falsas).
- [x] Validación en servidor: no hay rutas propias, así que se valida en la base con restricciones `check` (estado, slug, rangos, tamaños de texto y JSON) y cuotas por usuario. Probado. La función de borrado valida el JWT y el origen.
- [x] Autorización en cada lectura y escritura: RLS en las 6 tablas, `to authenticated`, `anon` sin permisos. Probado con un segundo usuario (no ve, no modifica, no borra ni inserta como otro) y con una prueba de mutación que confirma que los tests detectan una política rota.
- [~] Límites de frecuencia: los de autenticación son los de Supabase (`config.toml` los fija en local; en alojado hay que revisarlos en el panel). El cliente añade 30 s de espera entre correos. **No hay límite propio de escrituras a las tablas**: un usuario autenticado podría llenar `sync_progress` (acotado por restricciones de slug y posición, pero no por cantidad). Riesgo residual bajo, mitigado por los límites del plan de Supabase.
- [n/a] Webhooks: no hay.
- [n/a] Subidas de archivos: no hay.
- [x] Sin datos de usuario en URLs ni registros propios: las consultas filtran por fecha y slug de colección; el contenido va en el cuerpo. La app no envía el correo a ningún tercero salvo Supabase.
- [x] Dependencias: `npm audit` sin vulnerabilidades conocidas en el momento de la compilación. Repetir antes de desplegar.
- [ ] **Política de privacidad**: pendiente. Debe listar a Supabase como procesador (cuenta, correo, datos sincronizados), al proveedor SMTP y al hosting. Los textos legales los redacta quien publica la app.
- [x] Eliminar cuenta elimina de verdad (cascada desde `auth.users`, probado en la base). La función que la dispara no se ha ejecutado.
- [x] Cabeceras: CSP estricta (scripts solo propios + hash del script de tema), sin `unsafe-inline` en scripts, `frame-ancestors 'none'`. La app corre completa bajo ella en las pruebas.

## Desviaciones respecto a la regla «sesiones en cookies http-only»
El sitio es estático (Hugo) y no tiene servidor que fije cookies, así que `supabase-js` guarda el token en `localStorage`. Un XSS podría leerlo. Mitigaciones aplicadas: CSP estricta sin scripts de terceros, sin `innerHTML` con datos de usuario, tokens de 1 h con rotación de refresco. Si esto no es aceptable, hay que añadir un servidor (por ejemplo, una función en el borde que gestione la sesión en cookies).

## Copias de seguridad
Las copias diarias dependen del plan de Supabase (las automáticas no están en el plan gratuito). **Verifica que estén activas** en Database → Backups antes de aceptar usuarios. La exportación JSON de Ajustes sigue disponible como copia manual del usuario.

## Lo que NO está verificado
- Nada se ha ejecutado contra un proyecto Supabase real: ni Auth (correos, PKCE, recuperación de contraseña), ni PostgREST, ni la Edge Function, ni `config.toml`. Las pruebas de dos dispositivos usan un servidor simulado que reproduce las reglas, no el servicio real.
- La recuperación de contraseña y el enlace mágico dependen de la configuración de redirecciones y del correo; solo se probó la interfaz.
- Rendimiento con colecciones de 10.000 frases sincronizando: no medido.
- Lectores de pantalla: no probados.

## Integraciones
Ninguna en la matriz de funciones requiere API de terceros salvo el enlace externo a un traductor (sin API ni claves). No hay verificación OAuth de Google ni de Apple: no se ofrece inicio de sesión social. Si se añade, Google exige verificación de la app antes del lanzamiento público y puede tardar semanas.
