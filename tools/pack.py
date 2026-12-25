#!/usr/bin/env python3
"""Empaqueta el proyecto Basenda en un ZIP limpio sin node_modules/, public/ ni archivos temporales."""
from pathlib import Path
import sys
import zipfile

ROOT = Path(__file__).resolve().parent.parent
PROJECT_NAME = ROOT.name

EXCLUDE_DIRS = {
    "node_modules",
    "public",
    "resources",
    "__pycache__",
    ".git",
    "out",  # tests/out
    ".temp",  # supabase/.temp
}

EXCLUDE_FILES = {
    ".hugo_build.lock",
    ".DS_Store",
}

EXCLUDE_SUFFIXES = {
    ".zip",
    ".pyc",
}


def should_exclude(rel_path: Path) -> bool:
    if any(part in EXCLUDE_DIRS for part in rel_path.parts):
        return True
    if rel_path.name in EXCLUDE_FILES:
        return True
    if rel_path.name == ".env" or (rel_path.name.startswith(".env.") and rel_path.name != ".env.example"):
        return True
    if rel_path.suffix.lower() in EXCLUDE_SUFFIXES:
        return True
    return False


def main() -> int:
    out_name = sys.argv[1] if len(sys.argv) > 1 else f"{PROJECT_NAME}-clean.zip"
    out_path = Path(out_name).resolve()
    count = 0
    total_raw = 0

    with zipfile.ZipFile(out_path, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
        for file_path in sorted(ROOT.rglob("*")):
            if not file_path.is_file():
                continue
            rel = file_path.relative_to(ROOT)
            if should_exclude(rel):
                continue
            arcname = Path(PROJECT_NAME) / rel
            zf.write(file_path, arcname.as_posix())
            count += 1
            total_raw += file_path.stat().st_size

    comp_size = out_path.stat().st_size
    print(f"ZIP generado: {out_path.name}")
    print(f"Archivos incluidos: {count}")
    print(f"Tamaño descomprimido: {total_raw / (1024 * 1024):.2f} MB")
    print(f"Tamaño comprimido: {comp_size / (1024 * 1024):.2f} MB")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
