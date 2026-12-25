"""Pruebas del generador del índice de la wiki. Ejecutar: python3 -W error -m unittest tests/test_wiki_index.py -v"""
import json
import os
import shutil
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
WIKI_INDEX_PATH = os.path.join(HERE, "..", "tools", "wiki_index.py")


class WikiIndexTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.mkdtemp(prefix="wiki_idx_test_")
        self.entries_dir = os.path.join(self.tmp, "static", "wiki", "entries")
        self.out_file = os.path.join(self.tmp, "static", "wiki", "index.json")
        os.makedirs(self.entries_dir, exist_ok=True)
        os.makedirs(os.path.join(self.tmp, "tools"), exist_ok=True)

    def tearDown(self):
        shutil.rmtree(self.tmp, ignore_errors=True)

    def _write_entry(self, filename, data):
        with open(os.path.join(self.entries_dir, filename), "w", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False, indent=2)

    def test_genera_indice_ordenado_por_actualizacion_y_ignora_guiones(self):
        self._write_entry("_borrador.json", {
            "slug": "borrador",
            "title": "Borrador ignorado",
            "category": "articles",
            "summary": "No debe incluirse",
            "tags": [],
            "author": "Autor",
            "publishedAt": "2026-11-01",
            "updatedAt": "2026-11-25",
            "sections": [],
            "references": [],
        })
        self._write_entry("ficha-antigua.json", {
            "slug": "ficha-antigua",
            "title": "Ficha antigua",
            "subtitle": "Subtítulo antiguo",
            "category": "territories",
            "summary": "Resumen antiguo",
            "tags": ["territorio"],
            "author": "Autor",
            "publishedAt": "2026-11-01",
            "updatedAt": "2026-11-05",
            "sections": [{"id": "s1", "heading": "Sec", "body": ["Texto"]}],
            "references": [],
        })
        self._write_entry("ficha-nueva.json", {
            "slug": "ficha-nueva",
            "title": "Ficha nueva",
            "category": "languages",
            "summary": "Resumen nuevo",
            "tags": ["lengua", "arn"],
            "author": "Autor",
            "publishedAt": "2026-11-10",
            "updatedAt": "2026-11-20",
            "sections": [{"id": "s1", "heading": "Sec", "body": ["Texto"]}],
            "references": [],
        })

        with open(WIKI_INDEX_PATH, encoding="utf-8") as f:
            src = f.read()
        patched = src.replace(
            'root = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")',
            f"root = {self.tmp!r}",
        )
        ns = {}
        exec(compile(patched, WIKI_INDEX_PATH, "exec"), ns)

        self.assertTrue(os.path.exists(self.out_file))
        with open(self.out_file, encoding="utf-8") as f:
            items = json.load(f)

        self.assertEqual([i["slug"] for i in items], ["ficha-nueva", "ficha-antigua"])
        self.assertEqual(items[0]["category"], "languages")
        self.assertEqual(items[1]["subtitle"], "Subtítulo antiguo")


if __name__ == "__main__":
    unittest.main()