"""Pruebas del lector de la hoja y del generador de cursos. Ejecutar: python3 -W error -m unittest tests/test_generate.py -v"""
import importlib.util, json, os, shutil, sys, tempfile, unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "tools"))
import sheet as sh  # noqa: E402
spec = importlib.util.spec_from_file_location("generate", os.path.join(HERE, "..", "tools", "generate.py"))
gen = importlib.util.module_from_spec(spec); spec.loader.exec_module(gen)

HEAD = "English (en),IPA,Definition,Category,Level,Spanish (es),French (fr),German (de)"
def csv_rows(n, start=1): return [f"w{i},ipa{i},def {i},,A1,palabra{i},mot{i},wort{i}" for i in range(start, start + n)]
def sheet_text(rows, head=HEAD): return head + "\n" + "\n".join(rows) + "\n"


class Celdas(unittest.TestCase):
    def v(self, s): return sh.variants(s)[0]
    def test_varias_traducciones(self): self.assertEqual(self.v("poder, ser capaz"), ["poder", "ser capaz"])
    def test_punto_y_coma_y_barra(self): self.assertEqual(self.v("essere capace di; potere / sapere"), ["essere capace di", "potere", "sapere"])
    def test_genero_entre_parentesis_se_descarta(self): self.assertEqual(self.v("accident (m)"), ["accident"]); self.assertEqual(self.v("Zeit (f/m)"), ["Zeit"]); self.assertEqual(self.v("olyckan (c)"), ["olyckan"])
    def test_romanizacion_es_variante_aceptada(self): self.assertEqual(self.v("事故 (jiko)"), ["事故", "jiko"])
    def test_articulo_opcional_en_ingles(self): self.assertEqual(self.v("a (an)"), ["a", "an"])
    def test_variante_toda_entre_parentesis(self): self.assertEqual(self.v("asustado; (tener miedo)"), ["asustado", "tener miedo"])
    def test_marca_de_traduccion_automatica(self):
        self.assertEqual(sh.variants("!kapab"), (["kapab"], True)); self.assertEqual(sh.variants("kapab"), (["kapab"], False))
    def test_celda_vacia_o_solo_signo(self): self.assertEqual(sh.variants("!"), ([], True)); self.assertEqual(sh.variants("  "), ([], False))
    def test_duplicados_y_limites(self):
        self.assertEqual(self.v("casa, Casa, casa"), ["casa"]); self.assertEqual(len(self.v(", ".join(f"p{i}" for i in range(20)))), 8)
        self.assertEqual(self.v("x" * 61), [])
    def test_anotaciones_con_punto_se_ignoran(self): self.assertEqual(self.v("Ongeluk (w. mik.)"), ["Ongeluk"])


class Encabezados(unittest.TestCase):
    def test_idiomas_reconocidos_universalmente_sin_codigo_iso(self):
        s = sh.parse_sheet("English (en),IPA,Definition,Category,Level,Neolatino,Spanish (es),Semitish (Palisri),Hindi (hi),Sarnami (hns-SR)\nx,,,,,,y,,z,w\n")
        self.assertEqual([c for _, c, _ in s.langs], ["en", "neolatino", "es", "semitish-palisri", "hi", "hns-sr"]); self.assertEqual(s.errors, [])
        self.assertEqual(sum("ignorada" in w for w in s.warnings), 0)
    def test_falta_espanol_o_ingles(self):
        self.assertTrue(any("Spanish" in e for e in sh.parse_sheet("English (en),French (fr)\na,b\n").errors))
        self.assertTrue(any("English" in e for e in sh.parse_sheet("Spanish (es),French (fr)\na,b\n").errors))
    def test_tsv_bom_y_vacio(self):
        s = sh.parse_sheet("\ufeffEnglish (en)\tSpanish (es)\tFrench (fr)\ncat\tgato\tchat\n"); self.assertEqual((s.errors, len(s.rows)), ([], 1))
        self.assertTrue(sh.parse_sheet("").errors)
    def test_idioma_repetido(self): self.assertTrue(any("repetida" in w for w in sh.parse_sheet("English (en),Spanish (es),Spanish (es)\na,b,c\n").warnings))


class Base(unittest.TestCase):
    def setUp(self):
        self.d = tempfile.mkdtemp(); self.src = os.path.join(self.d, "src"); self.out = os.path.join(self.d, "out"); os.makedirs(os.path.join(self.src, "sheet"))
    def tearDown(self): shutil.rmtree(self.d, ignore_errors=True)
    def put(self, text, name="hoja.csv", raw=False):
        with open(os.path.join(self.src, "sheet", name), "wb" if raw else "w", **({} if raw else {"encoding": "utf-8", "newline": ""})) as f: f.write(text)
    def cfg(self, **c): self.put(json.dumps(c), "sheet.json")
    def run_gen(self, **kw): return gen.generate(self.src, self.out, **kw)
    def manifest(self, s): 
        with open(os.path.join(self.out, s, "manifest.json"), encoding="utf-8") as f: return json.load(f)
    def cards(self, s):
        out = []
        for ch in self.manifest(s)["chunks"]:
            with open(os.path.join(self.out, s, ch), encoding="utf-8") as f: out += json.load(f)
        return out
    def index(self):
        with open(os.path.join(self.out, "index.json"), encoding="utf-8") as f: return json.load(f)
    def decks(self, s):
        d = {}
        for c in self.cards(s): d.setdefault(c["d"], []).append(c["p"])
        return d


class Cursos(Base):
    def test_un_curso_por_idioma_sin_el_espanol(self):
        self.put(sheet_text(csv_rows(25))); rep, errors = self.run_gen()
        self.assertEqual(errors, []); self.assertEqual(sorted(i["slug"] for i in self.index()), ["de", "en", "fr"])
        self.assertTrue(all(i["source_lang"] == "es" for i in self.index()))
    def test_tarjeta_es_palabra_en_espanol_a_idioma_destino(self):
        self.put(sheet_text(csv_rows(21))); self.run_gen(); c = self.cards("fr")[0]
        self.assertEqual((c["s"], c["t"], c["e"]), (["palabra1"], ["mot1"], "w1")); self.assertEqual(self.cards("en")[0]["t"], ["w1"])
    def test_ipa_y_definicion_solo_en_el_curso_de_ingles(self):
        self.put(sheet_text(csv_rows(21))); self.run_gen()
        en, fr = self.cards("en")[0], self.cards("fr")[0]
        self.assertEqual((en["i"], en["f"]), ("ipa1", "def 1")); self.assertNotIn("i", fr); self.assertNotIn("f", fr)
        self.assertTrue(self.manifest("en")["has_ipa"]); self.assertFalse(self.manifest("fr")["has_ipa"]); self.assertEqual(en["l"], "A1")
    def test_los_mazos_tienen_como_maximo_20_tarjetas_y_siguen_el_orden_de_la_hoja(self):
        self.put(sheet_text(csv_rows(45))); self.run_gen(); d = self.decks("fr")
        self.assertEqual([len(v) for _, v in sorted(d.items())], [20, 20, 5]); self.assertEqual(sorted(d), [1, 2, 3])
        self.assertEqual(d[1], list(range(1, 21))); self.assertEqual(self.manifest("fr")["deck_count"], 3)
    def test_exactamente_20_es_un_mazo_y_21_son_dos(self):
        self.put(sheet_text(csv_rows(20))); self.run_gen(); self.assertEqual(self.manifest("fr")["deck_count"], 1)
        self.put(sheet_text(csv_rows(21))); self.run_gen(); self.assertEqual(self.manifest("fr")["deck_count"], 2)
    def test_deck_size_configurable_pero_nunca_mayor_que_20(self):
        self.put(sheet_text(csv_rows(25))); self.cfg(deck_size=10); self.run_gen(); self.assertEqual([len(v) for _, v in sorted(self.decks("fr").items())], [10, 10, 5])
        self.cfg(deck_size=25); _, errors = self.run_gen(); self.assertTrue(any("20" in e for _, e in errors))
    def test_idiomas_con_pocas_tarjetas_se_omiten(self):
        rows = csv_rows(25); rows += ["x,,,,,hola,salut,"]; self.put(sheet_text(rows)); self.cfg(min_cards=25); rep, _ = self.run_gen()
        self.assertEqual(sorted(i["slug"] for i in self.index()), ["de", "en", "fr"])
        self.cfg(min_cards=26); self.run_gen(force=True); self.assertEqual(sorted(i["slug"] for i in self.index()), ["en", "fr"])
        self.cfg(min_cards=27); self.run_gen(force=True); self.assertEqual(self.index(), [])
    def test_filas_sin_traduccion_o_repetidas_se_omiten(self):
        rows = csv_rows(20) + ["sinfr,,,,,algo,,wort", "w1,,,,,palabra1,mot1,wort1"]; self.put(sheet_text(rows)); rep, _ = self.run_gen()
        self.assertEqual(len(self.cards("fr")), 20); self.assertEqual(len(self.cards("de")), 21)
    def test_celdas_con_signo_de_exclamacion_no_se_muestran_como_interactivas(self):
        rows = csv_rows(20) + ["auto,,,,,hola,!salut,hallo"]; self.put(sheet_text(rows)); self.run_gen()
        self.assertEqual(len(self.cards("fr")), 20)
        self.assertNotIn("!salut", [t for c in self.cards("fr") for t in c["t"]])
        self.assertEqual(len(self.cards("de")), 21)
    def test_include_exclude(self):
        self.put(sheet_text(csv_rows(21))); self.cfg(exclude=["de"]); self.run_gen(); self.assertEqual(sorted(i["slug"] for i in self.index()), ["en", "fr"])
        self.cfg(include=["fr"]); self.run_gen(force=True); self.assertEqual([i["slug"] for i in self.index()], ["fr"])
    def test_slug_valido_para_la_base_de_datos(self):
        import re
        self.put(sheet_text(csv_rows(20), head="English (en),Spanish (es),Sarnami (hns-SR)").replace("mot", "x"))
        self.put("English (en),Spanish (es),Sarnami (hns-SR)\n" + "\n".join(f"w{i},p{i},s{i}" for i in range(20)) + "\n"); self.run_gen()
        self.assertTrue(all(re.match(r"^[a-z0-9][a-z0-9-]{0,63}$", i["slug"]) for i in self.index()), self.index())


class Estabilidad(Base):
    def test_insertar_en_medio_no_mueve_las_existentes_y_va_al_ultimo_mazo(self):
        self.put(sheet_text(csv_rows(45))); self.run_gen(); before = {c["e"]: (c["p"], c["d"]) for c in self.cards("fr")}
        rows = csv_rows(45); rows.insert(5, "nueva,,,,,nuevap,nuevof,neuw"); self.put(sheet_text(rows)); self.run_gen()
        after = {c["e"]: (c["p"], c["d"]) for c in self.cards("fr")}
        self.assertTrue(all(after[k] == v for k, v in before.items())); self.assertEqual(after["nueva"], (46, 3))
        self.assertTrue(all(len(v) <= 20 for v in self.decks("fr").values()))
    def test_nunca_se_supera_el_maximo_al_anadir_muchas(self):
        self.put(sheet_text(csv_rows(18))); self.run_gen(); self.put(sheet_text(csv_rows(18) + csv_rows(30, 100))); self.run_gen()
        self.assertEqual([len(v) for _, v in sorted(self.decks("fr").items())], [20, 20, 8])
    def test_quitar_una_fila_deja_hueco_y_no_reutiliza_la_posicion(self):
        self.put(sheet_text(csv_rows(25))); self.run_gen()
        self.put(sheet_text(csv_rows(25)[1:])); self.run_gen(); self.assertNotIn(1, [c["p"] for c in self.cards("fr")])
        self.put(sheet_text(csv_rows(25)[1:] + ["z,,,,,zp,zf,zw"])); self.run_gen(); self.assertEqual(self.cards("fr")[-1]["p"], 26)
    def test_version_sube_solo_con_cambios(self):
        self.put(sheet_text(csv_rows(21))); self.run_gen(); self.assertEqual(self.manifest("fr")["version"], 1)
        rep, _ = self.run_gen(); self.assertEqual([s for c, s, n, _ in rep if c == "fr"], ["sin cambios"])
        self.run_gen(force=True); self.assertEqual(self.manifest("fr")["version"], 1)
        self.put(sheet_text(csv_rows(22))); self.run_gen(); self.assertEqual(self.manifest("fr")["version"], 2); self.assertEqual(self.index()[1]["version"], 2)
    def test_editar_una_traduccion_sube_la_version_sin_mover_nada(self):
        self.put(sheet_text(csv_rows(21))); self.run_gen(); r = csv_rows(21); r[0] = r[0].replace("mot1", "autre"); self.put(sheet_text(r)); self.run_gen()
        self.assertEqual((self.manifest("fr")["version"], self.cards("fr")[0]["t"], self.cards("fr")[0]["p"]), (2, ["autre"], 1))
    def test_idioma_que_desaparece_se_retira(self):
        self.put(sheet_text(csv_rows(21))); self.run_gen(); self.put(sheet_text(csv_rows(21), head="English (en),IPA,Definition,Category,Level,Spanish (es),French (fr)").replace(",wort", "")); self.run_gen()
        self.assertEqual(sorted(i["slug"] for i in self.index()), ["en", "fr"]); self.assertFalse(os.path.exists(os.path.join(self.out, "de")))


class Errores(Base):
    def test_error_conserva_lo_generado(self):
        self.put(sheet_text(csv_rows(21))); self.run_gen(); self.put("English (en),French (fr)\na,b\n")
        _, errors = self.run_gen(); self.assertTrue(errors); self.assertEqual(self.manifest("fr")["card_count"], 21)
    def test_no_utf8(self):
        self.put(sheet_text(csv_rows(3)).replace("palabra1", "acción").encode("latin-1"), raw=True); _, errors = self.run_gen(); self.assertTrue(any("UTF-8" in e for _, e in errors))
    def test_sin_hoja_avisa(self):
        rep, errors = self.run_gen(); self.assertEqual(errors, []); self.assertEqual(rep[0][1], "aviso")
    def test_check_no_escribe(self):
        self.put(sheet_text(csv_rows(21))); rep, errors = self.run_gen(check=True)
        self.assertEqual(errors, []); self.assertFalse(os.path.exists(self.out)); self.assertFalse(os.path.exists(os.path.join(self.src, ".state")))
    def test_mas_de_500_tarjetas_se_trocean(self):
        self.put(sheet_text(csv_rows(1100))); self.run_gen(); self.assertEqual(self.manifest("fr")["chunks"], ["chunk-0.json", "chunk-1.json", "chunk-2.json"])
        self.assertEqual(len(self.cards("fr")), 1100); self.assertEqual(self.manifest("fr")["deck_count"], 55)


class EjemploIncluido(unittest.TestCase):
    def test_el_ejemplo_del_proyecto_cumple_las_reglas(self):
        src = os.path.join(HERE, "..", "collections-src"); out = tempfile.mkdtemp(); st = tempfile.mkdtemp()
        try:
            shutil.copytree(os.path.join(src, "sheet"), os.path.join(st, "sheet"))
            rep, errors = gen.generate(st, out); self.assertEqual(errors, [])
            with open(os.path.join(out, "index.json"), encoding="utf-8") as f:
                index_items = json.load(f)
            for it in index_items:
                cards = []
                with open(os.path.join(out, it["slug"], "manifest.json"), encoding="utf-8") as f:
                    m = json.load(f)
                for ch in m["chunks"]:
                    with open(os.path.join(out, it["slug"], ch), encoding="utf-8") as f:
                        cards += json.load(f)
                sizes = {}
                for c in cards: sizes[c["d"]] = sizes.get(c["d"], 0) + 1
                self.assertTrue(all(n <= 20 for n in sizes.values()), (it["slug"], sizes)); self.assertEqual(it["source_lang"], "es")
        finally: shutil.rmtree(out, ignore_errors=True); shutil.rmtree(st, ignore_errors=True)


if __name__ == "__main__":
    unittest.main()
