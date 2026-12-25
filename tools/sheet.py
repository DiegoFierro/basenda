"""Lectura de la hoja «Learning Langs» exportada a CSV/TSV (código propio, solo biblioteca estándar).

Estructura esperada (fila 1 = encabezados):
  English (en) | IPA | Definition | Category | Level | <Idioma (código)> | <Idioma (código)> | …
Cada fila es una palabra en inglés con su traducción a cada idioma. Una celda puede traer varias traducciones
(separadas por coma, punto y coma o barra), marcas de género entre paréntesis y un «!» delante (traducción automática).
"""
import csv, hashlib, io, re

HEAD_LANG = re.compile(r"^(.*?)\s*\(\s*([A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})?)\s*\)\s*$")
MARKERS = {"m", "f", "n", "c", "mf", "pl", "sg", "s", "w", "sl", "pf", "impf", "inf", "adj", "adv", "v", "nm", "nf", "fm"}
MAX_VARIANTS, MAX_LEN = 8, 60
RESERVED_COLS = {"ipa", "definition", "category", "level"}


def slugify(name: str) -> str:
    s = name.lower()
    for o, r in [("á", "a"), ("à", "a"), ("ä", "a"), ("â", "a"), ("é", "e"), ("è", "e"), ("ë", "e"), ("ê", "e"),
                 ("í", "i"), ("ì", "i"), ("ï", "i"), ("î", "i"), ("ó", "o"), ("ò", "o"), ("ö", "o"), ("ô", "o"),
                 ("ú", "u"), ("ù", "u"), ("ü", "u"), ("û", "u"), ("ñ", "n"), ("ç", "c")]:
        s = s.replace(o, r)
    s = re.sub(r"[^a-z0-9]+", "-", s).strip("-")
    return s[:64] or "lang"


def clean(s: str) -> str:
    return re.sub(r"\s+", " ", re.sub(r"[\x00-\x08\x0b-\x1f\x7f]", "", s or "")).strip()


def is_marker(inner: str) -> bool:
    """«m», «f/m», «pl»…: marcas gramaticales que no son traducciones."""
    toks = [t for t in re.split(r"[/,.\s]+", inner.casefold()) if t]
    return bool(toks) and all(t in MARKERS for t in toks)


def split_outside_parens(text: str) -> list[str]:
    """Separa por coma, punto y coma o barra, pero no dentro de paréntesis (p. ej. «Zeit (f/m)»)."""
    out, depth, cur = [], 0, []
    for ch in text:
        if ch == "(": depth += 1
        elif ch == ")": depth = max(0, depth - 1)
        if ch in ",;/" and depth == 0: out.append("".join(cur)); cur = []
        else: cur.append(ch)
    out.append("".join(cur))
    return [x.strip() for x in out]


def variants(cell: str) -> tuple[list[str], bool]:
    """Devuelve (variantes aceptadas, es_automática). La primera variante es la que se muestra."""
    raw = clean(cell)
    auto = raw.startswith("!")
    raw = raw.lstrip("! ").strip()
    out: list[str] = []
    def add(v):
        v = clean(v).strip(" .;,:·!")
        if v and len(v) <= MAX_LEN and v.casefold() not in {x.casefold() for x in out}: out.append(v)
    for piece in split_outside_parens(raw):
        piece = piece.strip()
        if not piece: continue
        m = re.fullmatch(r"\(([^()]*)\)", piece)           # «(tener miedo)»: toda la variante entre paréntesis
        if m: add(m.group(1)); continue
        m = re.fullmatch(r"(.*?)\s*\(([^()]*)\)\s*(.*)", piece)   # «事故 (jiko)», «a (an)», «Zeit (f)»
        if m:
            main = clean(m.group(1) + " " + m.group(3)); inner = clean(m.group(2))
            add(main)
            if inner and not is_marker(inner) and "." not in inner and len(inner.split()) <= 3: add(inner)
            continue
        add(piece)
    return out[:MAX_VARIANTS], auto


def read_table(text: str) -> list[list[str]]:
    text = text.lstrip("\ufeff")
    first = text.split("\n", 1)[0]
    delim = "\t" if first.count("\t") > first.count(",") else ","
    return list(csv.reader(io.StringIO(text, newline=""), delimiter=delim))


class Sheet:
    def __init__(self):
        self.errors, self.warnings = [], []
        self.cols = {}            # headword, ipa, definition, category, level -> índice
        self.langs = []           # [(índice, código, nombre)]
        self.rows = []            # lista de listas

    def lang_index(self, code): return next((i for i, c, _ in self.langs if c == code), None)


def parse_sheet(text: str) -> Sheet:
    s = Sheet()
    table = read_table(text)
    if not table: s.errors.append("el archivo está vacío"); return s
    head, s.rows = [clean(h) for h in table[0]], [r for r in table[1:] if any(clean(c) for c in r)]
    seen = set()
    for i, h in enumerate(head):
        key = h.casefold()
        if key in RESERVED_COLS: s.cols[key if key != "definition" else "definition"] = i; continue
        if not h.strip(): continue
        m = HEAD_LANG.match(h)
        if m:
            code = m.group(2).lower()
            name = m.group(1).strip() or code
        else:
            name = clean(h)
            code = slugify(name)
            if code in ("spanish", "espanol"): code = "es"
            elif code in ("english", "ingles"): code = "en"
        if code in seen: s.warnings.append(f"columna repetida «{h}»: se usa la primera"); continue
        seen.add(code); s.langs.append((i, code, name))
        if code == "en" and "headword" not in s.cols: s.cols["headword"] = i
    if "headword" not in s.cols: s.errors.append("falta la columna «English (en)»")
    if s.lang_index("es") is None: s.errors.append("falta la columna «Spanish (es)»: todos los cursos son para hispanohablantes")
    if not s.rows and not s.errors: s.errors.append("la hoja no tiene filas")
    return s


def cell(row, idx):
    return clean(row[idx]) if idx is not None and idx < len(row) else ""


def course_cards(s: Sheet, target: str) -> tuple[list[dict], int]:
    """Tarjetas de un idioma: palabra en español → palabra del idioma. Devuelve (tarjetas, filas_omitidas).
    Regla estricta: Las celdas con el signo ! (validación pendiente) se excluyen de las tarjetas interactivas.
    """
    ti, si, hi = s.lang_index(target), s.lang_index("es"), s.cols["headword"]
    cards, skipped, seen, occ = [], 0, set(), {}
    for row in s.rows:
        raw_es = cell(row, si)
        raw_t = cell(row, ti)
        if "!" in raw_es or "!" in raw_t:
            skipped += 1
            continue
        es, _ = variants(raw_es)
        tv, _ = variants(raw_t)
        en = clean(cell(row, hi))
        if not es or not tv or not en: skipped += 1; continue
        pair = (es[0].casefold(), tv[0].casefold())
        if pair in seen: skipped += 1; continue
        seen.add(pair)
        definition = cell(row, s.cols.get("definition"))
        base = hashlib.sha1((en + "|" + definition).encode()).hexdigest()[:16]
        occ[base] = occ.get(base, 0) + 1
        key = base if occ[base] == 1 else f"{base}-{occ[base]}"
        card = {"key": key, "s": es[:3], "t": tv, "e": en}
        if target == "en":
            for k, f in (("i", "ipa"), ("f", "definition")):
                v = cell(row, s.cols.get(f)); 
                if v: card[k] = v
        for k, f in (("c", "category"),):
            v = cell(row, s.cols.get(f))
            if v: card[k] = v
        lvl_val = cell(row, s.cols.get("level")).upper().strip()
        card["l"] = lvl_val if lvl_val in ("A1", "A2", "B1", "B2") else "A1"
        cards.append(card)
    return cards, skipped
