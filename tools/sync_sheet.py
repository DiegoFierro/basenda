#!/usr/bin/env python3
"""Sincroniza la hoja de cálculo de Google Sheets con collections-src/sheet/learning-langs.csv.

Uso:
  python3 tools/sync_sheet.py [URL_O_ID]
"""
import os, re, sys, urllib.request, urllib.error

DEFAULT_SHEET_URL = "https://docs.google.com/spreadsheets/d/18fs50KVItoEVmCmOpMZLT8cZ3fpX8oXle2Ab9jqmeD4/edit"


def to_export_url(url_or_id: str) -> str:
    m = re.search(r"/spreadsheets/d/([a-zA-Z0-9-_]+)", url_or_id)
    sheet_id = m.group(1) if m else url_or_id.strip()
    gid_match = re.search(r"[#&?]gid=([0-9]+)", url_or_id)
    gid = f"&gid={gid_match.group(1)}" if gid_match else ""
    return f"https://docs.google.com/spreadsheets/d/{sheet_id}/export?format=csv{gid}"


def sync_sheet(sheet_dir: str, sheet_url: str = DEFAULT_SHEET_URL, timeout: int = 15) -> tuple[bool, str]:
    """Descarga la hoja de Google Sheets si hay cambios o si no existe localmente.

    Devuelve (actualizado: bool, mensaje: str).
    """
    export_url = to_export_url(sheet_url)
    target_path = os.path.join(sheet_dir, "learning-langs.csv")
    example_path = os.path.join(sheet_dir, "learning-langs.example.csv")

    try:
        req = urllib.request.Request(
            export_url,
            headers={"User-Agent": "Mozilla/5.0 (compatible; Frasario/1.0; +https://github.com/)"},
        )
        with urllib.request.urlopen(req, timeout=timeout) as response:
            content = response.read()

        if not content or len(content) < 100:
            return False, "La respuesta de Google Sheets está vacía o es demasiado corta."

        # Verificar si cambió respecto al archivo existente
        if os.path.exists(target_path):
            with open(target_path, "rb") as f:
                existing = f.read()
            if existing == content:
                return False, "La hoja local ya está actualizada con Google Sheets."

        os.makedirs(sheet_dir, exist_ok=True)
        with open(target_path, "wb") as f:
            f.write(content)

        # Eliminar el ejemplo para evitar colisiones de idiomas
        if os.path.exists(example_path):
            try:
                os.remove(example_path)
            except OSError:
                pass

        return True, f"Hoja descargada con éxito ({len(content):,} bytes)."
    except Exception as e:
        if os.path.exists(target_path):
            return False, f"Aviso: sin conexión a Google Sheets ({e}). Se usa la copia local."
        return False, f"Error: no se pudo descargar la hoja y no hay copia local: {e}"


def main():
    url = sys.argv[1] if len(sys.argv) > 1 else DEFAULT_SHEET_URL
    root = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
    sdir = os.path.join(root, "collections-src", "sheet")
    updated, msg = sync_sheet(sdir, url)
    print(f"[Google Sheets] {msg}")
    sys.exit(0 if (updated or "Aviso:" in msg or "actualizada" in msg) else 1)


if __name__ == "__main__":
    main()
