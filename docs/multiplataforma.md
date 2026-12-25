# Guía de Empaquetado Multiplataforma (APK y Escritorio)

Frasario está construido como una Aplicación Web Progresiva (PWA) de arquitectura estática y local-first (`public/`). Esta estructura desacoplada permite generar binarios nativos para Android y todos los sistemas operativos de escritorio sin modificar la lógica interna.

---

## 1. Generación de APK para Android

### Opción A: Mediante Capacitor (Recomendada para tienda y depuración nativa)
Capacitor envuelve el directorio compilado `./public` en un proyecto nativo de Android Studio:

```bash
# 1. Compilar el proyecto
npm run build

# 2. Instalar Capacitor (si no está instalado globalmente)
npm install @capacitor/core @capacitor/cli @capacitor/android

# 3. Inicializar Capacitor
npx cap init "Frasario" "com.frasario.app" --web-dir public

# 4. Añadir la plataforma Android
npx cap add android

# 5. Sincronizar los archivos compilados
npx cap sync android

# 6. Abrir en Android Studio para generar el APK firmado o de prueba
npx cap open android
```
En Android Studio: `Build` → `Build Bundle(s) / APK(s)` → `Build APK(s)`. El archivo resultante se genera en `android/app/build/outputs/apk/debug/app-debug.apk`.

### Opción B: Mediante Bubblewrap (Trusted Web Activity - TWA)
Ideal si se hospeda en un dominio HTTPS (Cloudflare Pages, Netlify, etc.):
```bash
npm install -g @bubblewrap/cli
bubblewrap init --manifest=https://tu-dominio.com/manifest.webmanifest
bubblewrap build
```

---

## 2. Generación de Ejecutables de Escritorio (Linux, Windows, macOS)

### Opción A: Mediante Tauri (Ligero, rápido y seguro en Rust)
Tauri utiliza el motor web nativo del sistema operativo (WebKitGTK en Linux, WebView2 en Windows, WebKit en macOS), produciendo instaladores de menos de 10 MB:

```bash
# 1. Instalar Tauri CLI
npm install -D @tauri-apps/cli

# 2. Inicializar configuración de Tauri
npx tauri init --app-name "Frasario" --window-title "Frasario" --dist-dir "../public" --dev-path "http://localhost:1313"

# 3. Compilar ejecutables nativos para el sistema actual
npm run build
npx tauri build
```
Salidas generadas:
* **Linux**: `src-tauri/target/release/bundle/deb/` (.deb) y `bundle/appimage/` (.AppImage).
* **Windows**: `src-tauri/target/release/bundle/msi/` (.msi) o (.exe).
* **macOS**: `src-tauri/target/release/bundle/dmg/` (.dmg).

### Opción B: Mediante Electron-Builder
Si se requiere compatibilidad homogénea con Chromium en todas las plataformas:
```bash
npm install -D electron electron-builder
# Ejecutar empaquetado apuntando a public/
npx electron-builder --linux --win --mac
```

---

## 3. Modelo Offline-First y Persistencia

1. **Sin servidor ni login**: Todos los datos de usuario residen en `IndexedDB` en el dispositivo local.
2. **Caché Completa**: El Service Worker (`sw.js`) cachea estáticamente todos los manifiestos, assets CSS/JS y colecciones descargadas.
3. **Respaldo Portátil**: En **Ajustes**, el usuario puede exportar un archivo JSON unificado con todo su progreso para restaurarlo en cualquier otro dispositivo.
