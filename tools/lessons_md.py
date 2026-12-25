#!/usr/bin/env python3
"""Traduce lecciones escritas en Markdown (collections-src/lecciones/<slug>/*.md) a JSON para la app.

Estructura de entrada:
  collections-src/lecciones/<slug>/<nn>-<titulo>.md   (o cualquier .md con frontmatter `lesson: <num>`)

Estructura de salida:
  static/collections/<slug>/lecciones/<nn>.json      (p. ej. 01.json)
  static/collections/<slug>/lecciones/index.json     (índice rápido para evitar cientos de fetch 404)

Uso:
  python3 tools/lessons_md.py [--src collections-src/lecciones] [--out static/collections] [--check]
"""
import argparse
import json
import os
import re
import shutil
import sys

CEFR_LEVELS = ("A1", "A2", "B1", "B2")
HIGHLIGHT_MODES = ("manual", "pending", "all", "none")


def infer_level(lesson_num: int) -> str:
    if lesson_num <= 25:
        return "A1"
    if lesson_num <= 50:
        return "A2"
    if lesson_num <= 75:
        return "B1"
    return "B2"


def parse_frontmatter(text: str):
    lines = text.splitlines()
    if not lines or lines[0].strip() != "---":
        return {}, text
    end_idx = None
    for i in range(1, len(lines)):
        if lines[i].strip() == "---":
            end_idx = i
            break
    if end_idx is None:
        return {}, text
    meta = {}
    for raw in lines[1:end_idx]:
        line = raw.strip()
        if not line or line.startswith("#") or ":" not in line:
            continue
        k, v = line.split(":", 1)
        k = k.strip().lower()
        v = v.strip()
        if (v.startswith('"') and v.endswith('"')) or (v.startswith("'") and v.endswith("'")):
            v = v[1:-1]
        meta[k] = v
    body = "\n".join(lines[end_idx + 1 :])
    return meta, body


def split_sections(body: str):
    sections = {}
    current = "lectura"
    buf = []
    for line in body.splitlines():
        m = re.match(r"^##\s+(.+?)\s*$", line)
        if m:
            sections[current] = "\n".join(buf).strip()
            heading = m.group(1).strip().lower()
            if heading.startswith("lectura"):
                current = "lectura"
            elif "único" in heading or "unico" in heading or "single" in heading:
                current = "single"
            elif "múltiple" in heading or "multiple" in heading or "multi" in heading:
                current = "multi"
            elif "cloze" in heading or "completar" in heading:
                current = "cloze"
            else:
                current = heading
            buf = []
        else:
            buf.append(line)
    sections[current] = "\n".join(buf).strip()
    return sections



VOCAB_TOKEN_RE = re.compile(r"\[\[([^\]]+)\]\]")


def extract_lesson_vocabulary(paragraphs):
    seen = set()
    vocab = []
    for p in paragraphs:
        for m in VOCAB_TOKEN_RE.finditer(p):
            parts = [x.strip() for x in m.group(1).split("|")]
            word = parts[0] if len(parts) >= 1 else ""
            meaning = parts[1] if len(parts) >= 2 else ""
            translit = parts[2] if len(parts) >= 3 and parts[2] else None
            ipa = parts[3] if len(parts) >= 4 and parts[3] else None
            key = word.lower()
            if not word or not meaning or key in seen:
                continue
            seen.add(key)
            entry = {"word": word, "meaning": meaning}
            if translit:
                entry["transliteration"] = translit
            if ipa:
                entry["ipa"] = ipa
            vocab.append(entry)
    return vocab


def parse_paragraphs(sec_text: str):
    if not sec_text:
        return []
    blocks = re.split(r"\n\s*\n", sec_text.strip())
    out = []
    for b in blocks:
        cleaned = " ".join(line.strip() for line in b.splitlines() if line.strip() and not line.strip().startswith("#"))
        if cleaned:
            out.append(cleaned)
    return out


def _parse_quiz(sec_text: str, multi: bool = False):
    if not sec_text:
        return None
    prompt_lines, options, correct = [], [], []
    for raw in sec_text.splitlines():
        line = raw.strip()
        if not line:
            continue
        m_ok = re.match(r"^[-*]\s*\[(x|X)\]\s*(.+)$", line)
        m_no = re.match(r"^[-*]\s*\[\s*\]\s*(.+)$", line)
        if m_ok:
            opt = m_ok.group(2).strip()
            options.append(opt)
            correct.append(opt)
        elif m_no:
            options.append(m_no.group(1).strip())
        elif not options:
            prompt_lines.append(line)
    if not prompt_lines or len(options) < 2 or not correct:
        return None
    prompt = " ".join(prompt_lines)
    if multi:
        return {"prompt": prompt, "options": options, "correct": correct}
    return {"prompt": prompt, "options": options, "answer": correct[-1]}


def parse_single_quiz(sec_text: str):
    return _parse_quiz(sec_text, multi=False)


def parse_multi_quiz(sec_text: str):
    return _parse_quiz(sec_text, multi=True)


def parse_cloze(sec_text: str):
    if not sec_text:
        return []
    items = []
    for raw in sec_text.splitlines():
        line = raw.strip()
        if not line:
            continue
        line = re.sub(r"^(?:[-*]|\d+[.)])\s*", "", line)
        parts = [p.strip() for p in line.split("|")]
        if len(parts) < 2:
            continue
        sentence_raw = parts[0]
        m_inline = re.search(r"\{\{(.+?)\}\}", sentence_raw)
        if m_inline:
            ans_field = m_inline.group(1).strip()
            sentence = sentence_raw[: m_inline.start()] + "___" + sentence_raw[m_inline.end() :]
            translation = parts[1] if len(parts) >= 2 else ""
            translit = parts[2] if len(parts) >= 3 and parts[2] else None
            ipa = parts[3] if len(parts) >= 4 and parts[3] else None
        else:
            if len(parts) < 3:
                continue
            sentence = sentence_raw
            ans_field = parts[1]
            translation = parts[2]
            translit = parts[3] if len(parts) >= 4 and parts[3] else None
            ipa = parts[4] if len(parts) >= 5 and parts[4] else None

        variants = [v.strip() for v in re.split(r"\s*/\s*|\s*;\s*", ans_field) if v.strip()]
        if not variants:
            continue
        item = {
            "sentence": sentence,
            "answer": variants[0],
            "translation": translation,
        }
        if len(variants) > 1:
            item["accepted"] = variants
        if translit:
            item["transliteration"] = translit
        if ipa:
            item["ipa"] = ipa
        items.append(item)
    return items


def parse_markdown_lesson(text: str, filename: str = ""):
    meta, body = parse_frontmatter(text)
    lesson_num = None
    if "lesson" in meta and meta["lesson"].isdigit():
        lesson_num = int(meta["lesson"])
    elif "leccion" in meta and meta["leccion"].isdigit():
        lesson_num = int(meta["leccion"])
    elif filename:
        m = re.match(r"^(\d+)", os.path.basename(filename))
        if m:
            lesson_num = int(m.group(1))
    if not lesson_num or lesson_num < 1:
        raise ValueError(f"{filename or 'lección'}: falta el número de lección (`lesson: 1` en frontmatter o prefijo numérico como `01-titulo.md`).")

    title = meta.get("title") or meta.get("titulo")
    if not title:
        m_h1 = re.search(r"^#\s+(.+?)\s*$", body, flags=re.M)
        title = m_h1.group(1).strip() if m_h1 else f"Lección {lesson_num}"
    body_no_h1 = re.sub(r"^#\s+.+?\s*$", "", body, count=1, flags=re.M).strip()

    raw_lvl = (meta.get("level") or meta.get("nivel") or "").strip().upper()
    level = raw_lvl if raw_lvl in CEFR_LEVELS else infer_level(lesson_num)

    raw_hl = (meta.get("highlight") or meta.get("highlightmode") or "manual").strip().lower()
    highlight_mode = raw_hl if raw_hl in HIGHLIGHT_MODES else "manual"

    sections = split_sections(body_no_h1)
    paragraphs = parse_paragraphs(sections.get("lectura", ""))
    if not paragraphs:
        raise ValueError(f"{filename or f'Lección {lesson_num}'}: debe incluir al menos un párrafo bajo `## Lectura`.")

    spec = {
        "title": title,
        "level": level,
        "highlightMode": highlight_mode,
        "paragraphs": paragraphs,
    }
    category = (meta.get("category") or meta.get("categoria") or "").strip()
    if category:
        spec["category"] = category
    region = (meta.get("region") or "").strip()
    if region:
        spec["region"] = region
    vocab = extract_lesson_vocabulary(paragraphs)
    if vocab:
        spec["vocabulary"] = vocab

    single_q = parse_single_quiz(sections.get("single", ""))
    if single_q:
        spec["singleQuiz"] = single_q

    multi_q = parse_multi_quiz(sections.get("multi", ""))
    if multi_q:
        spec["multiQuiz"] = multi_q

    cloze = parse_cloze(sections.get("cloze", ""))
    if cloze:
        spec["cloze"] = cloze

    return lesson_num, spec


def compile_lessons(src_dir: str, out_dir: str, check: bool = False):
    report = []
    errors = []
    if not os.path.isdir(src_dir):
        return report, errors

    for slug in sorted(os.listdir(src_dir)):
        if slug.startswith((".", "_")):
            continue
        lang_src = os.path.join(src_dir, slug)
        if not os.path.isdir(lang_src):
            continue
        md_files = sorted(f for f in os.listdir(lang_src) if f.lower().endswith(".md") and not f.startswith((".", "_")))
        compiled = {}
        for fn in md_files:
            path = os.path.join(lang_src, fn)
            try:
                with open(path, encoding="utf-8") as f:
                    raw = f.read()
                num, spec = parse_markdown_lesson(raw, fn)
                if num in compiled:
                    errors.append((f"{slug}/{fn}", f"lección {num} duplicada en la carpeta"))
                    continue
                compiled[num] = spec
            except Exception as e:
                errors.append((f"{slug}/{fn}", str(e)))

        if errors:
            continue

        lang_out = os.path.join(out_dir, slug, "lecciones")
        if not compiled:
            if not check and os.path.isdir(lang_out):
                idx_file = os.path.join(lang_out, "index.json")
                if os.path.exists(idx_file):
                    shutil.rmtree(lang_out, ignore_errors=True)
            continue

        index_entries = []
        if not check:
            os.makedirs(lang_out, exist_ok=True)
            for old_fn in os.listdir(lang_out):
                if old_fn.endswith(".json"):
                    os.remove(os.path.join(lang_out, old_fn))

        for num in sorted(compiled):
            spec = compiled[num]
            fname = f"{num:02d}.json"
            if not check:
                with open(os.path.join(lang_out, fname), "w", encoding="utf-8") as f:
                    json.dump(spec, f, ensure_ascii=False, indent=2)
            idx_item = {
                "lessonNumber": num,
                "level": spec["level"],
                "title": spec["title"],
                "file": fname,
            }
            if "category" in spec:
                idx_item["category"] = spec["category"]
            index_entries.append(idx_item)

        if not check:
            with open(os.path.join(lang_out, "index.json"), "w", encoding="utf-8") as f:
                json.dump({"lessons": index_entries}, f, ensure_ascii=False, indent=2)

        report.append((slug, len(compiled)))

    return report, errors


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    root = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
    ap.add_argument("--src", default=os.path.join(root, "collections-src", "lecciones"))
    ap.add_argument("--out", default=os.path.join(root, "static", "collections"))
    ap.add_argument("--check", action="store_true")
    args = ap.parse_args()

    report, errors = compile_lessons(args.src, args.out, check=args.check)
    for slug, count in report:
        print(f"  [lecciones] {slug:<15} {count:>3} lección(es) traducida(s) de Markdown a JSON")
    for loc, err in errors:
        print(f"  ERROR en {loc}: {err}")
    if errors:
        sys.exit(1)


if __name__ == "__main__":
    main()
