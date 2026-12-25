#!/usr/bin/env python3
"""Contraste WCAG para cada par de tokens.json, en claro y oscuro. Sale con 1 si hay fallos AA."""
import json, sys
def lin(c):
    c/=255; return c/12.92 if c<=.03928 else ((c+.055)/1.055)**2.4
def lum(h):
    h=h.lstrip('#'); r,g,b=[int(h[i:i+2],16) for i in (0,2,4)]
    return .2126*lin(r)+.7152*lin(g)+.0722*lin(b)
def ratio(a,b):
    la,lb=sorted((lum(a),lum(b)),reverse=True); return (la+.05)/(lb+.05)
t=json.load(open(sys.argv[1] if len(sys.argv)>1 else 'tokens.json'))
fails=0
for mode in ('light','dark'):
    print(f'== {mode} ==')
    for fg,bg,need in t['pairs']:
        r=ratio(t['color'][mode][fg],t['color'][mode][bg]); ok=r>=need; fails+=not ok
        print(f"{'OK  ' if ok else 'FAIL'} {fg:15} on {bg:12} {r:5.2f} (min {need})")
print(f'\nFallos AA: {fails}'); sys.exit(1 if fails else 0)
