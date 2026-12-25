"""Prueba E2E de la app (Playwright + Chromium) con voz simulada. Recorre: descarga, ruta bloqueada, estudio completo de un mazo
con las tres pruebas, fallos y reintentos, repaso espaciado, práctica libre, notas, tarjetas, estadísticas, atajos y paleta."""
import functools, http.server, json, os, re, socketserver, sys, threading
from playwright.sync_api import sync_playwright

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
PUB = os.path.join(ROOT, "public"); PORT = int(os.environ.get("PORT", "8973")); BASE = f"http://127.0.0.1:{PORT}/"
OUT = os.environ.get("OUT", os.path.join(ROOT, "tests", "out")); os.makedirs(OUT, exist_ok=True)
hdrs = []
for line in open(os.path.join(PUB, "_headers"), encoding="utf-8").read().splitlines()[1:]:
    if ":" in line: k, v = line.strip().split(":", 1); hdrs.append((k.strip(), v.strip()))
class H(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
    def end_headers(self):
        for k, v in hdrs: self.send_header(k, v)
        super().end_headers()
socketserver.TCPServer.allow_reuse_address = True
threading.Thread(target=socketserver.TCPServer(("127.0.0.1", PORT), functools.partial(H, directory=PUB)).serve_forever, daemon=True).start()

def load(slug):
    out = []
    m = json.load(open(os.path.join(PUB, "collections", slug, "manifest.json"), encoding="utf-8"))
    for ch in m["chunks"]: out += json.load(open(os.path.join(PUB, "collections", slug, ch), encoding="utf-8"))
    return out
FR = load("fr"); BY_SRC = {" , ".join(c["s"][:2]).replace(" , ", ", "): c for c in FR}; BY_TGT = {c["t"][0]: c for c in FR}

results, errors, csp = [], [], []
def check(name, cond, extra=""): results.append(bool(cond)); print(("PASS " if cond else "FAIL ") + name + (f"  [{extra}]" if (extra and not cond) else ""))

MOCK = """(() => { const voices=[{lang:'fr-FR',name:'FR'},{lang:'en-US',name:'EN'},{lang:'pt-BR',name:'PT'},{lang:'it-IT',name:'IT'},{lang:'de-DE',name:'DE'}];
 window.__spoken=[]; window.__voices=!localStorage.getItem('novoice');
 const synth={getVoices:()=>window.__voices?voices:[],speak(u){window.__spoken.push(u.text);setTimeout(()=>u.onend&&u.onend({}),5)},cancel(){},addEventListener(){}};
 Object.defineProperty(window,'speechSynthesis',{value:synth,configurable:true}); })();"""

STATE = "() => ({go:!!document.getElementById('go'),next:!!document.getElementById('next'),summary:!!document.querySelector('.summary'),label:document.querySelector('.s-label')?.textContent||''})"
def wait_state(pg): pg.wait_for_function("() => document.getElementById('go') || document.getElementById('next') || document.getElementById('typed') || document.querySelector('.opt:not([disabled])') || document.querySelector('.summary')", timeout=15000)

def answer_current(pg, right=True):
    label = pg.locator(".s-label").inner_text().lower(); n = 0
    if "escritura" in label:
        c = BY_SRC[pg.locator(".q-word").inner_text()]
        pg.fill("#typed", c["t"][0] if right else "zzzz"); pg.keyboard.press("Enter")
    elif "audición" in label:
        spoken = pg.evaluate("window.__spoken[window.__spoken.length-1]"); c = BY_TGT[spoken]
        want = c["s"][0]
        opts = pg.locator(".opt"); texts = [re.sub(r"^\d\s*", "", t).strip() for t in opts.all_inner_texts()]
        i = texts.index(want) if right else next(k for k, t in enumerate(texts) if t != want); opts.nth(i).click()
    else:
        c = BY_SRC[pg.locator(".q-word").inner_text()]; want = c["t"][0]
        opts = pg.locator(".opt"); texts = [re.sub(r"^\d\s*", "", t).strip() for t in opts.all_inner_texts()]
        i = texts.index(want) if right else next(k for k, t in enumerate(texts) if t != want); opts.nth(i).click()
    pg.wait_for_selector("#next"); return label, c

def run_session(pg, wrong=None, done_text="completado"):
    """Responde todo hasta el resumen. `wrong(label, card, first)` devuelve True si se debe fallar esa respuesta."""
    asked = []; failed = set(); guard = 0; n_spoken = max(0, pg.evaluate("window.__spoken.length") - 1)
    while guard < 400:
        guard += 1; wait_state(pg); st = pg.evaluate(STATE)
        if st["summary"]: break
        if st["go"]: pg.keyboard.press("Enter"); pg.wait_for_selector("#go", state="detached"); continue
        if st["next"]: n_spoken = pg.evaluate("window.__spoken.length"); pg.keyboard.press("Enter"); pg.wait_for_function("() => !document.getElementById('next') || document.querySelector('.summary')", timeout=10000); continue
        label = pg.locator(".s-label").inner_text().lower()
        # decidir antes de responder
        if "escritura" in label: c = BY_SRC[pg.locator(".q-word").inner_text()]
        elif "audición" in label:
            pg.wait_for_function("n => window.__spoken.length > n", arg=n_spoken); c = BY_TGT[pg.evaluate("window.__spoken[window.__spoken.length-1]")]
        else: c = BY_SRC[pg.locator(".q-word").inner_text()]
        key = (c["p"], label.split("·")[1].strip().split(" ")[0]); first = key not in failed
        bad = bool(wrong and wrong(label, c, first)); 
        if bad: failed.add(key)
        asked.append((label.split("·")[1].strip().split(" ")[0].capitalize(), c["p"], bad, "otra vez" in label)); answer_current(pg, not bad)
    return asked

def idb(pg, store):
    return pg.evaluate("(s) => new Promise(r => { const q = indexedDB.open('frasario'); q.onsuccess = () => { const t = q.result.transaction(s).objectStore(s).getAll(); t.onsuccess = () => r(t.result); }; })", store)
def idb_put(pg, store, rows):
    pg.evaluate("([s, rows]) => new Promise(r => { const q = indexedDB.open('frasario'); q.onsuccess = () => { const tx = q.result.transaction(s, 'readwrite'); rows.forEach(x => tx.objectStore(s).put(x)); tx.oncomplete = () => r(); }; })", [store, rows])

with sync_playwright() as p:
    br = p.chromium.launch(); ctx = br.new_context(viewport={"width": 1440, "height": 900}, locale="es-AR"); ctx.add_init_script(MOCK); pg = ctx.new_page()
    def on_console(m):
        t = m.text
        if "Content Security Policy" in t or "Refused to" in t: csp.append(t)
        elif m.type == "error" and "fonts.g" not in t and "ERR_" not in t and "Failed to load resource" not in t: errors.append(t)
    pg.on("console", on_console); pg.on("pageerror", lambda e: errors.append(str(e)))
    pg.goto(BASE); pg.wait_for_selector(".deck")
    names = pg.locator(".pane-list .deck .title").all_inner_texts()
    check("hay un curso por idioma de la hoja, todos para hispanohablantes", sorted(names) == sorted(["Inglés", "Portugués", "Francés", "Italiano", "Alemán"]), names)
    check("no se ofrece el español como curso", "Español" not in names)
    pg.screenshot(path=f"{OUT}/S01-cursos-1440.png")
    pg.get_by_role("button", name=re.compile("Descargar curso de Francés")).click(); pg.wait_for_url(re.compile("#/c/fr$")); pg.wait_for_selector(".path")
    nodes = pg.locator(".node"); check("la ruta tiene 3 mazos (20, 20 y 10 tarjetas)", nodes.count() == 3)
    check("solo el primer mazo está disponible; los demás bloqueados", [nodes.nth(i).get_attribute("class").split()[-1] for i in range(3)] == ["available", "locked", "locked"])
    check("un mazo bloqueado no es un enlace", pg.locator(".node.locked a").count() == 0 and pg.locator(".node.locked [aria-disabled=true]").count() == 2)
    pg.screenshot(path=f"{OUT}/S02-ruta-1440.png")
    pg.goto(BASE + "#/c/fr/d/2/study"); pg.wait_for_selector(".banner")
    check("no se puede saltar a un mazo bloqueado ni por la dirección", "Completa el mazo anterior" in pg.locator(".banner").inner_text())
    sizes = []
    for n in (1, 2, 3):
        pg.goto(BASE + f"#/c/fr/d/{n}"); pg.wait_for_selector(".crow"); sizes.append(pg.locator(".crow").count())
    check("ningún mazo supera las 20 tarjetas", sizes == [20, 20, 10], sizes)
    # ---------- estudio del mazo 1 ----------
    pg.goto(BASE + "#/c/fr/d/1"); pg.get_by_role("link", name="Estudiar el mazo").click(); pg.wait_for_selector("#go")
    check("modo concentración: sin paneles laterales durante la sesión", pg.evaluate("document.body.classList.contains('focus')") and not pg.locator(".pane-list").is_visible())
    check("se presentan 5 tarjetas por lote", pg.locator(".pcard").count() == 5)
    pg.screenshot(path=f"{OUT}/S03-presentacion-1440.png")
    # nota en la presentación
    pg.locator(".pcard").first.get_by_role("button", name=re.compile("Nota sobre")).click(); pg.fill("#note-text", "se parece a «a propos»"); pg.get_by_role("button", name="Guardar").click(); pg.wait_for_selector(".pcard .sub:has-text('a propos')")
    check("se puede guardar una nota (mem) sobre una tarjeta", True)
    pg.keyboard.press("Enter"); pg.wait_for_selector(".opt")
    check("tras presentar vienen las pruebas: primero quiz", "quiz" in pg.locator(".s-label").inner_text().lower())
    pg.screenshot(path=f"{OUT}/S04-quiz-1440.png")
    # atajo numérico y reintento tras fallar
    c = BY_SRC[pg.locator(".q-word").inner_text()]; texts = [re.sub(r"^\d\s*", "", t).strip() for t in pg.locator(".opt").all_inner_texts()]
    pg.keyboard.press(str(texts.index(c["t"][0]) + 1)); pg.wait_for_selector("#next"); check("la tecla numérica elige la opción", pg.locator(".fb.ok").count() == 1)
    pg.keyboard.press("Enter"); pg.wait_for_selector(".opt:not([disabled])")
    c2 = BY_SRC[pg.locator(".q-word").inner_text()]; answer_current(pg, right=False)
    check("un fallo muestra la respuesta correcta", pg.locator(".fb.bad").count() == 1 and c2["t"][0] in pg.locator(".fb").inner_text())
    pg.screenshot(path=f"{OUT}/S05-fallo-1440.png")
    # deshacer
    pg.keyboard.press("u"); pg.wait_for_selector(".opt:not([disabled])")
    check("U deshace la última respuesta y vuelve a la pregunta", pg.locator(".fb").count() == 0 and BY_SRC[pg.locator(".q-word").inner_text()]["p"] == c2["p"])
    answer_current(pg, right=False); pg.keyboard.press("Enter")        # se falla de nuevo
    # salir con Esc y reanudar
    pg.keyboard.press("Escape"); pg.wait_for_url(re.compile("#/c/fr/d/1$")); pg.wait_for_selector(".hero-cta")
    check("Esc sale y la sesión queda guardada («En curso» en la ruta)", True)
    pg.goto(BASE + "#/c/fr"); pg.wait_for_selector(".path"); check("la ruta marca el mazo como en curso", "En curso" in pg.locator(".node.available").inner_text())
    pg.goto(BASE + "#/c/fr/d/1/study"); pg.wait_for_selector(".opt, #go"); pg.wait_for_selector(".toast:has-text('retomada')")
    check("la sesión se reanuda donde se dejó", True)
    # completar fallando una prueba de cada tipo una vez
    asked = run_session(pg, wrong=lambda label, c, first: first and c["p"] in (3, 4, 5) )
    skills = {a[0] for a in asked}
    check("el estudio incluyó pruebas de quiz, audición y escritura", {"Quiz", "Audición", "Escritura"} <= skills, skills)
    check("las respuestas falladas se repitieron hasta acertar", any(a[3] for a in asked))
    check("al terminar: mazo completado", "Mazo 1 completado" in pg.locator(".summary").inner_text())
    check("el resumen muestra las tarjetas difíciles, sin puntajes", pg.locator(".diff-list .chip-s").count() >= 1 and not re.search(r"puntos|XP|nivel", pg.locator(".summary").inner_text(), re.I))
    pg.screenshot(path=f"{OUT}/S06-resumen-1440.png")
    srs = idb(pg, "srs"); check("las 20 tarjetas entraron al calendario de repaso (SM-2)", len(srs) == 20 and all(s["ease"] <= 2.5 and s["due"] > 0 for s in srs), len(srs))
    check("las que fallaron durante el estudio vuelven antes que las perfectas", min(s["due"] for s in srs if s["pos"] in (3, 4, 5)) < min(s["due"] for s in srs if s["pos"] not in (3, 4, 5)))
    pg.get_by_role("link", name="Ir al mazo 2").click(); pg.wait_for_selector(".hero-cta")
    pg.goto(BASE + "#/c/fr"); pg.wait_for_selector(".path"); st = [pg.locator(".node").nth(i).get_attribute("class").split()[-1] for i in range(3)]
    check("completar el mazo 1 desbloquea el 2 (y el 3 sigue bloqueado)", st == ["completed", "available", "locked"], st)
    # ---------- repaso espaciado ----------
    check("aún no hay repasos vencidos", pg.locator("a:has-text('Repasar (')").count() == 0)
    now = pg.evaluate("Date.now()"); rows = idb(pg, "srs")
    for r in rows[:6]: r["due"] = now - 1000
    before = {r["pos"]: (r["interval"], r["ease"], r["reps"]) for r in rows[:6]}
    idb_put(pg, "srs", rows[:6]); pg.reload(); pg.wait_for_selector(".path")
    check("las tarjetas vencidas aparecen como repaso pendiente", pg.locator("a:has-text('Repasar (6)')").count() == 1)
    pg.get_by_role("link", name=re.compile("Repasar \\(6\\)")).click(); pg.wait_for_selector(".opt, #typed")
    asked = run_session(pg, wrong=lambda label, c, first: first and c["p"] == rows[0]["pos"])
    check("el repaso cubre las 6 tarjetas vencidas (la fallada se repite)", len({a[1] for a in asked}) == 6 and len(asked) == 7, len(asked))
    after = {r["pos"]: r for r in idb(pg, "srs")}
    failed_pos = rows[0]["pos"]
    check("acierto: el intervalo crece; fallo: vuelve a 0 y cuenta una caída", all(after[p]["interval"] >= before[p][0] for p in before if p != failed_pos) and after[failed_pos]["interval"] == 0 and after[failed_pos]["lapses"] == 1)
    check("la facilidad baja tras un fallo y se registra la prueba por tipo", after[failed_pos]["ease"] < before[failed_pos][1] and sum(sum(v) for v in after[failed_pos]["skills"].values()) >= 1)
    check("el repaso terminó con su resumen", "Repaso terminado" in pg.locator(".summary").inner_text())
    # ---------- práctica libre no cambia el calendario ----------
    snap = json.dumps(sorted(idb(pg, "srs"), key=lambda r: r["pos"]), sort_keys=True)
    pg.goto(BASE + "#/c/fr/d/1"); pg.get_by_role("link", name="Practicar este mazo").click(); pg.wait_for_selector(".opt, #typed")
    asked = run_session(pg); check("la práctica libre recorre las tarjetas del mazo", len({a[1] for a in asked}) == 20)
    check("la práctica libre no cambia el calendario de repaso", json.dumps(sorted(idb(pg, "srs"), key=lambda r: r["pos"]), sort_keys=True) == snap)
    # ---------- tarjetas, estadísticas, atajos ----------
    pg.goto(BASE + "#/c/fr/cards"); pg.wait_for_selector(".crow"); pg.fill("#card-search", "mot")
    pg.get_by_role("button", name="Dominadas").click(); check("el explorador filtra por estado", pg.locator(".crow").count() == 0 or pg.locator(".empty").count() == 1)
    pg.fill("#card-search", ""); pg.get_by_role("button", name="Todas").click(); pg.locator(".crow").first.get_by_role("button", name=re.compile("Suspender")).click()
    check("se puede suspender una tarjeta", any(r.get("suspended") for r in idb(pg, "srs")))
    pg.goto(BASE + "#/c/fr/stats"); pg.wait_for_selector(".chart")
    txt = pg.locator("body").inner_text()
    check("estadísticas: completitud (mazos y tarjetas) y práctica en el tiempo", "Mazos completados" in txt and "Tarjetas aprendidas" in txt and "Días practicados" in txt and pg.locator("svg.chart").count() >= 4)
    check("estadísticas: sin puntajes, XP ni niveles", not re.search(r"\bpuntos?\b|\bXP\b|puntaje|liga", txt, re.I))
    pg.screenshot(path=f"{OUT}/S07-estadisticas-1440.png")
    pg.keyboard.press("g"); pg.keyboard.press("a"); pg.wait_for_selector("#set-theme"); check("g a lleva a Ajustes", True)
    pg.keyboard.press("Control+k"); pg.wait_for_selector("dialog.palette"); pg.keyboard.type("estad"); pg.keyboard.press("Enter"); pg.wait_for_url(re.compile("#/stats$"))
    check("Ctrl+K abre la paleta y navega", True)
    pg.keyboard.press("?"); pg.wait_for_selector("dialog.help"); check("? muestra los atajos", "Comprobar" in pg.locator("dialog.help").inner_text()); pg.keyboard.press("Escape")
    # ---------- oscuro y móvil ----------
    pg.goto(BASE + "#/ajustes"); pg.wait_for_selector("#set-theme"); pg.select_option("#set-theme", "dark"); pg.goto(BASE + "#/c/fr"); pg.wait_for_selector(".path"); pg.screenshot(path=f"{OUT}/S02-ruta-oscuro-1440.png")
    # ---------- sin voz: la audición se omite ----------
    pg.evaluate("localStorage.setItem('novoice', '1')"); pg.goto(BASE + "#/c/fr"); pg.reload(); pg.wait_for_selector(".path"); pg.goto(BASE + "#/c/fr/d/2"); pg.get_by_role("link", name="Estudiar el mazo").click(); pg.wait_for_selector("#go")
    asked = run_session(pg); check("sin voz del dispositivo se omiten las pruebas de audición pero el mazo se completa", not any(a[0] == "Audición" for a in asked) and "Mazo 2 completado" in pg.locator(".summary").inner_text())
    m = br.new_context(viewport={"width": 390, "height": 844}, locale="es-AR", is_mobile=True, has_touch=True); m.add_init_script(MOCK); mp = m.new_page()
    mp.on("pageerror", lambda e: errors.append("móvil: " + str(e)))
    mp.goto(BASE); mp.wait_for_selector(".deck"); mp.screenshot(path=f"{OUT}/S01-cursos-390.png")
    mp.get_by_role("button", name=re.compile("Descargar curso de Inglés")).click(); mp.wait_for_url(re.compile("#/c/en$")); mp.wait_for_selector(".path"); mp.screenshot(path=f"{OUT}/S02-ruta-390.png")
    mp.get_by_role("link", name="Empezar mazo 1").click(); mp.get_by_role("link", name="Estudiar el mazo").click(); mp.wait_for_selector("#go"); mp.screenshot(path=f"{OUT}/S03-presentacion-390.png")
    mp.keyboard.press("Enter"); mp.wait_for_selector(".opt"); mp.screenshot(path=f"{OUT}/S04-quiz-390.png")
    check("móvil: sin desbordamiento horizontal", not mp.evaluate("document.documentElement.scrollWidth > document.documentElement.clientWidth"))
    br.close()
check("sin violaciones de la política de seguridad (CSP)", not csp, csp[:2]); check("sin errores de consola", not errors, errors[:3])
print(f"\n{sum(results)}/{len(results)} pruebas OK"); sys.exit(0 if all(results) else 1)
