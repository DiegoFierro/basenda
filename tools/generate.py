#!/usr/bin/env python3
"""Genera los cursos de la app a partir de la hoja de Google Sheets o de collections-src/sheet/ (código propio, biblioteca estándar).

  Hoja fuente: https://docs.google.com/spreadsheets/d/18fs50KVItoEVmCmOpMZLT8cZ3fpX8oXle2Ab9jqmeD4/edit
  collections-src/sheet/*.csv|tsv   la hoja «Learning Langs» descargada automáticamente
  collections-src/sheet/sheet.json  opciones (opcional): sheet_url, deck_size (máx. 20), min_cards, include, exclude, attribution
Salida: static/collections/<idioma>/ (manifest + trozos) y static/collections/index.json
Un curso por idioma, todos para hispanohablantes; mazos de como máximo 20 tarjetas, en el orden de la hoja.
Las posiciones y los mazos son estables entre ejecuciones (collections-src/.state/): editar la hoja no mueve tarjetas ya existentes.

Uso:  python3 tools/generate.py [--src collections-src] [--out static/collections] [--force] [--check] [--no-sync] [--sync-only]
Sale con código 1 si hay errores (se conserva lo generado antes).
"""
import argparse, hashlib, json, os, re, shutil, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from sheet import course_cards, parse_sheet
from sync_sheet import sync_sheet, DEFAULT_SHEET_URL
from lessons_md import compile_lessons

GEN_VERSION = 3
MAX_DECK = 20
CHUNK = 500
DEFAULTS = {
    "deck_size": MAX_DECK,
    "min_cards": 20,
    "include": [],
    "exclude": [],
    "attribution": "Hoja «Learning Langs»",
    "source": "es",
    "sheet_url": DEFAULT_SHEET_URL,
    "auto_sync": True,
    "include_under_construction": False,
}


def read_json(path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def write_json(path, data, **kw):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, **kw)


def load_config(sheet_dir):
    cfg, errors = dict(DEFAULTS), []
    p = os.path.join(sheet_dir, "sheet.json")
    if os.path.exists(p):
        try: cfg.update(read_json(p))
        except Exception as e: errors.append(f"sheet.json no es un JSON válido: {e}")
    try: cfg["deck_size"] = int(cfg["deck_size"])
    except Exception: errors.append("deck_size debe ser un número")
    if not errors and not 1 <= cfg["deck_size"] <= MAX_DECK: errors.append(f"deck_size debe estar entre 1 y {MAX_DECK} (los mazos tienen como máximo {MAX_DECK} tarjetas)")
    return cfg, errors


def assign(cards, st, deck_size):
    """Posición y mazo estables: lo ya conocido se conserva; lo nuevo va al último mazo con hueco o a uno nuevo."""
    present_by_deck = {}
    for c in cards:
        if c["key"] in st["deck"]: present_by_deck[st["deck"][c["key"]]] = present_by_deck.get(st["deck"][c["key"]], 0) + 1
    last = max(st["deck"].values(), default=1)
    for c in cards:
        k = c["key"]
        if k not in st["pos"]:
            st["pos"][k] = st["next"]; st["next"] += 1
            if present_by_deck.get(last, 0) >= deck_size: last += 1
            st["deck"][k] = last; present_by_deck[last] = present_by_deck.get(last, 0) + 1
        c["p"], c["d"] = st["pos"][k], st["deck"][k]
    return sorted(cards, key=lambda c: c["p"])


def write_course(out, slug, meta, cards):
    base = os.path.join(out, slug)
    preserved_lessons = None
    lessons_dir = os.path.join(base, "lecciones")
    if os.path.isdir(lessons_dir):
        preserved_lessons = os.path.join(out, f".tmp_lessons_{slug}")
        shutil.rmtree(preserved_lessons, ignore_errors=True)
        shutil.copytree(lessons_dir, preserved_lessons)
    shutil.rmtree(base, ignore_errors=True)
    os.makedirs(base)
    if preserved_lessons and os.path.isdir(preserved_lessons):
        shutil.move(preserved_lessons, os.path.join(base, "lecciones"))
    chunks = []
    for i in range(0, len(cards), CHUNK):
        name = f"chunk-{i // CHUNK}.json"
        write_json(os.path.join(base, name), [{k: v for k, v in c.items() if k != "key"} for c in cards[i:i + CHUNK]], separators=(",", ":"))
        chunks.append(name)
    manifest = {**meta, "slug": slug, "card_count": len(cards), "deck_count": len({c["d"] for c in cards}), "chunks": chunks}
    if meta.get("under_construction"):
        manifest["under_construction"] = True
    write_json(os.path.join(base, "manifest.json"), manifest, indent=1)
    path = os.path.join(out, "index.json")
    items = [i for i in (read_json(path) if os.path.exists(path) else []) if i["slug"] != slug]
    keys = ("slug", "title", "target_lang", "source_lang", "card_count", "deck_count", "version", "attribution", "has_ipa", "under_construction")
    items.append({k: manifest[k] for k in keys if k in manifest}); items.sort(key=lambda i: i["slug"])
    write_json(path, items, indent=1)


def remove_course(out, slug):
    shutil.rmtree(os.path.join(out, slug), ignore_errors=True)
    path = os.path.join(out, "index.json")
    if os.path.exists(path): write_json(path, [i for i in read_json(path) if i["slug"] != slug], indent=1)


def generate(src, out, force=False, check=False, sync=False):
    state_dir = os.path.join(src, ".state"); gen_path = os.path.join(state_dir, "generated.json")
    sheet_dir = os.path.join(src, "sheet")
    cfg, cfg_err = load_config(sheet_dir) if os.path.isdir(sheet_dir) else (dict(DEFAULTS), [])
    report, errors = [], []
    errors += [("sheet.json", e) for e in cfg_err]

    # Sincronización automática con Google Sheets si está habilitada
    if sync and cfg.get("auto_sync", True) and not check:
        s_url = cfg.get("sheet_url", DEFAULT_SHEET_URL)
        updated, msg = sync_sheet(sheet_dir, s_url)
        report.append(("(google-sheets)", "actualizado" if updated else "sincronizado", 0, msg))

    prev = set(read_json(gen_path).get("slugs", [])) if os.path.exists(gen_path) else set()
    files = sorted(f for f in os.listdir(sheet_dir) if f.lower().endswith((".csv", ".tsv")) and not f.startswith((".", "_"))) if os.path.isdir(sheet_dir) else []
    current, slugs_seen = set(), {}
    if not files and not errors: report.append(("(sin hoja)", "aviso", 0, "no hay ninguna hoja en collections-src/sheet/"))
    for fn in files if not cfg_err else []:
        path = os.path.join(sheet_dir, fn)
        with open(path, "rb") as f: raw = f.read()
        try: text = raw.decode("utf-8-sig")
        except UnicodeDecodeError: errors.append((fn, "el archivo no está en UTF-8: expórtalo de nuevo desde Google Sheets (CSV)")); continue
        sh = parse_sheet(text)
        for w in sh.warnings[:3]: report.append((fn, "aviso", 0, w))
        if len(sh.warnings) > 3: report.append((fn, "aviso", 0, f"… y {len(sh.warnings) - 3} columnas más ignoradas"))
        if sh.errors: errors += [(fn, e) for e in sh.errors]; continue
        for _, code, name in sh.langs:
            if code == cfg["source"]: continue
            if cfg["include"] and code not in cfg["include"]: continue
            if code in cfg["exclude"]: continue
            if code in slugs_seen: errors.append((fn, f"el idioma «{code}» ya viene de {slugs_seen[code]}")); continue
            slugs_seen[code] = fn
            cards, skipped = course_cards(sh, code)
            if len(cards) < cfg["min_cards"]:
                if cfg.get("include_under_construction"):
                    meta = {"title": name, "target_lang": code, "source_lang": cfg["source"], "has_ipa": code == "en", "deck_size": cfg["deck_size"], "under_construction": True}
                    if cfg.get("attribution"): meta["attribution"] = cfg["attribution"]
                    if not check:
                        write_course(out, code, {**meta, "version": 1}, [])
                    current.add(code)
                    report.append((code, "construcción", len(cards), "curso en construcción"))
                    continue
                report.append((code, "omitido", len(cards), f"solo {len(cards)} tarjetas completas (mínimo {cfg['min_cards']})"))
                continue
            current.add(code)
            sig = hashlib.sha1(raw + json.dumps([cfg, GEN_VERSION], sort_keys=True).encode()).hexdigest()
            st_path = os.path.join(state_dir, code + ".json")
            st = read_json(st_path) if os.path.exists(st_path) else {"next": 1, "pos": {}, "deck": {}, "version": 0, "hash": "", "sig": ""}
            if not force and not check and st.get("sig") == sig and os.path.exists(os.path.join(out, code, "manifest.json")):
                report.append((code, "sin cambios", st.get("count", 0), "")); continue
            if check: report.append((code, "válido", len(cards), f"{skipped} filas sin traducción" if skipped else "")); continue
            cards = assign(cards, st, cfg["deck_size"])
            meta = {"title": name, "target_lang": code, "source_lang": cfg["source"], "has_ipa": code == "en", "deck_size": cfg["deck_size"]}
            if cfg["attribution"]: meta["attribution"] = cfg["attribution"]
            h = hashlib.sha1(json.dumps([meta, [{k: v for k, v in c.items()} for c in cards]], sort_keys=True, ensure_ascii=False).encode()).hexdigest()
            if h != st.get("hash"): st["version"] = st.get("version", 0) + 1
            st.update({"hash": h, "sig": sig, "count": len(cards)})
            write_course(out, code, {**meta, "version": st["version"]}, cards); write_json(st_path, st)
            report.append((code, "nuevo" if st["version"] == 1 else "generado", len(cards), f"{skipped} filas sin traducción" if skipped else ""))
    if not check and not errors:
        for slug in sorted(prev - current): remove_course(out, slug); report.append((slug, "retirado", 0, "ya no está en la hoja"))
        os.makedirs(state_dir, exist_ok=True); write_json(gen_path, {"slugs": sorted(current)})
        if not os.path.exists(os.path.join(out, "index.json")): write_json(os.path.join(out, "index.json"), [])
    lessons_src = os.path.join(src, "lecciones")
    l_rep, l_err = compile_lessons(lessons_src, out, check=check)
    for l_slug, l_cnt in l_rep:
        report.append((f"{l_slug}/lecciones", "markdown->json", l_cnt, f"{l_cnt} lección(es)"))
    errors += l_err
    return report, errors


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    root = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
    ap.add_argument("--src", default=os.path.join(root, "collections-src"))
    ap.add_argument("--out", default=os.path.join(root, "static", "collections"))
    ap.add_argument("--force", action="store_true")
    ap.add_argument("--check", action="store_true")
    ap.add_argument("--no-sync", action="store_true", help="no sincronizar automáticamente con Google Sheets")
    ap.add_argument("--sync-only", action="store_true", help="solo sincronizar con Google Sheets sin generar cursos")
    a = ap.parse_args()

    if a.sync_only:
        sheet_dir = os.path.join(a.src, "sheet")
        cfg, _ = load_config(sheet_dir) if os.path.isdir(sheet_dir) else (dict(DEFAULTS), [])
        updated, msg = sync_sheet(sheet_dir, cfg.get("sheet_url", DEFAULT_SHEET_URL))
        print(f"[Google Sheets] {msg}")
        sys.exit(0)

    report, errors = generate(a.src, a.out, a.force, a.check, sync=not a.no_sync)
    print("\nCursos generados desde Google Sheets / collections-src/sheet/")
    for slug, state, n, note in report: print(f"  {state:<12} {slug:<15} {n:>6} tarjetas   {note}")
    for f, e in errors: print(f"  ERROR en {f}: {e}")
    if errors: print(f"\n{len(errors)} error(es): se conserva lo generado antes."); sys.exit(1)


if __name__ == "__main__":
    main()
