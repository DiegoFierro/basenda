#!/usr/bin/env python3
"""Analiza colecciones estáticas (chunking, ratio de compresión, presupuesto de caché SW)
y genera un manifiesto de hashes incrementales para detectar cambios por idioma."""
from __future__ import annotations

import gzip
import hashlib
import json
import math
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
COLLECTIONS = ROOT / "static" / "collections"
STATE_FILE = ROOT / "collections-src" / ".state" / "build_hashes.json"

TARGET_CHUNK_BYTES = 64 * 1024  # 64 KB sin comprimir


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for block in iter(lambda: f.read(65536), b""):
            h.update(block)
    return h.hexdigest()[:16]


def main() -> int:
    if not COLLECTIONS.exists():
        print("No se encontró static/collections")
        return 1

    prev_hashes: dict[str, str] = {}
    if STATE_FILE.exists():
        try:
            prev_hashes = json.loads(STATE_FILE.read_text(encoding="utf-8"))
        except Exception:
            prev_hashes = {}

    new_hashes: dict[str, str] = {}
    total_raw = 0
    total_gz = 0
    chunk_count = 0
    largest: list[tuple[int, int, str]] = []
    changed_langs = 0

    for lang_dir in sorted(p for p in COLLECTIONS.iterdir() if p.is_dir()):
        lang = lang_dir.name
        lang_digest = hashlib.sha256()
        for f in sorted(lang_dir.rglob("*.json")):
            rel = f.relative_to(COLLECTIONS).as_posix()
            fh = sha256_file(f)
            lang_digest.update(f"{rel}:{fh}\n".encode("utf-8"))
            if f.name.startswith("chunk-"):
                raw = f.read_bytes()
                gz = gzip.compress(raw, compresslevel=9)
                total_raw += len(raw)
                total_gz += len(gz)
                chunk_count += 1
                largest.append((len(raw), len(gz), rel))

        hval = lang_digest.hexdigest()[:16]
        new_hashes[lang] = hval
        if prev_hashes.get(lang) != hval:
            changed_langs += 1

    STATE_FILE.parent.mkdir(parents=True, exist_ok=True)
    STATE_FILE.write_text(json.dumps(new_hashes, indent=2, sort_keys=True) + "\n", encoding="utf-8")

    largest.sort(reverse=True)
    ratio = (total_gz / total_raw) if total_raw else 0.0
    saving = (1.0 - ratio) * 100.0
    ideal_chunks = math.ceil(total_raw / TARGET_CHUNK_BYTES) if total_raw else 0

    print("=== Reporte de optimización de colecciones ===")
    print(f"Idiomas indexados: {len(new_hashes)} (modificados desde último estado: {changed_langs})")
    print(f"Chunks totales: {chunk_count} (ideal @ {TARGET_CHUNK_BYTES // 1024} KB: {ideal_chunks})")
    print(f"Tamaño raw: {total_raw / 1024:.1f} KB | gzip-9: {total_gz / 1024:.1f} KB | r = {ratio:.3f} (ahorro {saving:.1f}%)")
    print("\nTop 10 chunks más grandes:")
    for raw_b, gz_b, rel in largest[:10]:
        r = gz_b / raw_b if raw_b else 0
        print(f"  {rel:30s}  raw={raw_b / 1024:6.1f} KB  gz={gz_b / 1024:5.1f} KB  r={r:.2f}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
