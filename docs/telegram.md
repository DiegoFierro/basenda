# Basenda como Mini App de Telegram

La misma compilación (`public/`) funciona en la web, como PWA y como [Mini App de Telegram](https://core.telegram.org/bots/webapps).
Dentro de Telegram la app se adapta sola; fuera de Telegram no cambia nada (el SDK ni siquiera se descarga).

## 1. Puesta en marcha

1. **Hosting con HTTPS** (Cloudflare Pages, Netlify…). Compila con `npm run build` y sube `public/`.
   El archivo `public/_headers` ya permite que Telegram Web/Desktop incrusten la app (`frame-ancestors`) y carguen su SDK (`script-src https://telegram.org`).
   Si tu hosting no lee `_headers`, replica esas dos reglas en su configuración.
2. En **@BotFather**: `/newbot` (si aún no tienes bot) → `/newapp` → elige el bot, pon título, descripción, imagen 640×360 y la URL de tu sitio.
   El enlace resultante tiene la forma `https://t.me/TuBot/app`.
3. Opcional, botón de menú: `/mybots` → tu bot → *Bot Settings* → *Menu Button* → URL de tu sitio.
4. Opcional, compartir cursos con enlace directo: compila con `HUGO_TELEGRAM_APP_URL=https://t.me/TuBot/app`
   (o `[params.telegram] appUrl` en `hugo.toml`). El botón «Compartir en Telegram» del certificado usará ese enlace.

## 2. Enlaces directos (`?startapp=`)

| Parámetro | Abre |
|---|---|
| `c_fr` | el curso `fr` (`/c/fr`) |
| `r_fr` | el repaso del curso `fr` |
| `store`, `podcast`, `wiki`, `stats`, `settings`, `dictionary` | esa sección |

Ejemplo: `https://t.me/TuBot/app?startapp=c_fr`. Solo se admiten `A-Z a-z 0-9 _ -` y el enlace se aplica una vez por sesión.

## 3. Qué hace la app dentro de Telegram

- **Arranque limpio:** Telegram escribe sus parámetros en el hash (`#tgWebAppData=…`), justo donde enruta esta app; se eliminan antes de enrutar.
- **Perfil automático:** se abre (o crea) un perfil local con el nombre de Telegram. Si ese perfil tiene PIN, se pide como siempre.
- **Tema:** el modo «Sistema» sigue el tema de Telegram y la barra superior/inferior toma el color de fondo de la app.
- **Botón Atrás nativo** en lugar de la flecha propia, y **confirmación al cerrar** durante una sesión de estudio.
- **Vibración** al acertar/fallar y al terminar un curso.
- **Diálogos propios** (confirmar / pedir PIN) en vez de `confirm`/`prompt`, que el WebView de Telegram no soporta bien.
- **Enlaces externos** se abren con el navegador del sistema; la ventana se expande y se desactiva el gesto de cerrar deslizando hacia abajo.

### Limitaciones del WebView de Telegram

- **Sin Google Drive:** el inicio de sesión de Google no puede devolver el permiso al WebView. Se oculta; la copia de seguridad se hace con una cuenta de sincronización.
- **Sin descargas de archivos:** «Exportar copia» y «Descargar certificado» copian el contenido al portapapeles.
- **Sin correo:** el botón «Abrir cliente de correo» se sustituye por «Copiar texto».
- **Uso sin conexión:** en iOS el service worker no está disponible dentro de Telegram. Los cursos descargados siguen guardados en IndexedDB,
  pero la app necesita conexión para cargar sus archivos. En Android y escritorio funciona como en el navegador.

## 4. Cuenta con sincronización (opcional)

Con Supabase configurado, Ajustes → *Cuenta y sincronización* muestra **«Continuar con Telegram»**. Un enlace mágico por correo no sirve aquí
(se abre fuera de Telegram), así que la identidad se valida en el servidor:

```bash
supabase functions deploy telegram-auth --no-verify-jwt
supabase secrets set TELEGRAM_BOT_TOKEN=123456:ABC... ALLOWED_ORIGIN=https://tu-sitio.example
# opcionales: TELEGRAM_EMAIL_DOMAIN=telegram.invalid  TELEGRAM_MAX_AGE_SEC=86400
```

La función comprueba la firma HMAC del `initData` con el token del bot, rechaza datos caducados o manipulados, crea la cuenta
`tg_<id>@telegram.invalid` la primera vez y devuelve un token de un solo uso que el navegador canjea por una sesión normal.
El token del bot **nunca** va en el sitio: solo como secreto de Supabase. Si ya tienes una cuenta por correo, no se enlazan automáticamente:
son cuentas distintas.

## 5. Probar

- **Entorno de pruebas de Telegram:** crea el bot en el servidor de pruebas (Ajustes de Telegram Desktop → Shift+Alt+clic en *Add Account* → *Test Server*).
- **Depurar:** Telegram Desktop → Ajustes → Avanzado → *Enable WebView inspection*; en Android, `chrome://inspect` con depuración USB.
- Pruebas automáticas: `npm test` (incluye `tests/telegram.test.ts`: limpieza del hash, enlaces directos y validación de `initData`).
