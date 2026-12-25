#!/usr/bin/env python3
"""tokens.json -> tokens.css (custom properties, claro/oscuro) + tailwind-theme.css"""
import json
t=json.load(open('tokens.json')); o=[]
def block(sel,mode):
    s=[f"{sel} {{"]
    s+= [f"  --c-{k}: {v};" for k,v in t['color'][mode].items()]
    s+= [f"  --shadow-{k}: {v};" for k,v in t['shadow'][mode].items()]
    s.append("  color-scheme: %s;\n}"%mode); return "\n".join(s)
o.append("/* generado por gen_css.py desde tokens.json: no editar a mano */")
r=[":root {"]
r+=[f"  --font-{k}: {v};" for k,v in t['font'].items()]
for k,(sz,lh,w) in t['type'].items(): r+= [f"  --fs-{k}: {sz/16}rem;",f"  --lh-{k}: {lh/16}rem;",f"  --fw-{k}: {w};"]
r+=[f"  --sp-{i}: {v/16}rem;" for i,v in enumerate(t['space'])]
r+=[f"  --r-{k}: {v}px;" for k,v in t['radius'].items()]
r+=[f"  --dur-{k}: {v};" for k,v in t['motion'].items() if k!='ease']+[f"  --ease: {t['motion']['ease']};"]
r+=[f"  --{k}: {v}px;" for k,v in t['layout'].items()]
r.append("}"); o.append("\n".join(r))
o.append(block(":root, :root[data-theme=\"light\"]",'light'))
o.append("@media (prefers-color-scheme: dark) {\n"+block(":root:not([data-theme=\"light\"])",'dark').replace("\n","\n  ")+"\n}")
o.append(block(":root[data-theme=\"dark\"]",'dark'))
o.append("@media (prefers-reduced-motion: reduce) { :root { --dur-fast: 0ms; --dur-base: 0ms; --dur-slow: 0ms; } }")
open('tokens.css','w').write("\n\n".join(o)+"\n")
tw=["/* Tailwind v4: mapea los roles a utilidades (bg-surface, text-muted...). Hugo: pipeline con Tailwind CLI. */","@theme inline {"]
tw+=[f"  --color-{k}: var(--c-{k});" for k in t['color']['light']]
tw+=["  --font-sans: var(--font-sans);","  --font-serif: var(--font-serif);","  --radius-sm: var(--r-sm);","  --radius-md: var(--r-md);","  --radius-lg: var(--r-lg);","}"]
open('tailwind-theme.css','w').write("\n".join(tw)+"\n")
