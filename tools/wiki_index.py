#!/usr/bin/env python3
"""Genera static/wiki/index.json a partir de static/wiki/entries/*.json."""
import json
import os

root = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
entries_dir = os.path.join(root, "static", "wiki", "entries")
out_path = os.path.join(root, "static", "wiki", "index.json")

items = []
if os.path.isdir(entries_dir):
    for fn in sorted(os.listdir(entries_dir)):
        if not fn.endswith(".json") or fn.startswith("_"):
            continue
        p = os.path.join(entries_dir, fn)
        with open(p, encoding="utf-8") as f:
            e = json.load(f)
        items.append({
            "slug": e["slug"],
            "title": e["title"],
            "subtitle": e.get("subtitle"),
            "category": e["category"],
            "summary": e["summary"],
            "tags": e.get("tags", []),
            "author": e["author"],
            "publishedAt": e["publishedAt"],
            "updatedAt": e["updatedAt"],
        })

items.sort(key=lambda x: x.get("updatedAt") or x.get("publishedAt") or "", reverse=True)
os.makedirs(os.path.dirname(out_path), exist_ok=True)
with open(out_path, "w", encoding="utf-8") as f:
    json.dump(items, f, ensure_ascii=False, indent=2)
print(f"Generado {out_path} con {len(items)} ficha(s).")