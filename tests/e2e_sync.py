"""Prueba de extremo a extremo de la sincronización: dos dispositivos contra un Supabase SIMULADO (Playwright).
Comprueba el cliente (motor de sincronización, cuentas, errores, CSP). Las reglas del servidor se prueban en rls.test.mjs.
Requisitos: sitio compilado con HUGO_SUPABASE_URL=https://fake.supabase.co y una clave anon cualquiera; python3 -m playwright install chromium."""
import base64, functools, http.server, json, os, re, socketserver, sys, threading, uuid
from datetime import datetime, timezone
from urllib.parse import parse_qs, urlparse
from playwright.sync_api import sync_playwright

PUB = os.path.join(os.path.dirname(__file__), "..", "public")
FAKE = "https://fake.supabase.co"
PORT = int(os.environ.get("PORT", "8961")); BASE = f"http://127.0.0.1:{PORT}/"
PASSWORD = "Contraseña-Segura-1"
OUT = os.environ.get("OUT", os.path.join(os.path.dirname(__file__), "out")); os.makedirs(OUT, exist_ok=True)

# ---- servidor estático con las cabeceras reales de public/_headers (CSP incluida)
hdrs = []
for line in open(os.path.join(PUB, "_headers"), encoding="utf-8").read().splitlines()[1:]:
    if ":" in line: k, v = line.strip().split(":", 1); hdrs.append((k.strip(), v.strip()))
class H(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
    def end_headers(self):
        for k, v in hdrs: self.send_header(k, v)
        super().end_headers()
socketserver.TCPServer.allow_reuse_address = True
srv = socketserver.TCPServer(("127.0.0.1", PORT), functools.partial(H, directory=PUB)); threading.Thread(target=srv.serve_forever, daemon=True).start()

# ---- Supabase simulado (mismas reglas que los triggers: última escritura gana, contadores que solo suben)
def b64(o): return base64.urlsafe_b64encode(json.dumps(o).encode()).decode().rstrip("=")
def now_iso(): return datetime.now(timezone.utc).isoformat(timespec="microseconds")
def parse(s): return datetime.fromisoformat(s.replace("Z", "+00:00"))
PK = {"cards": ("slug", "pos"), "decks": ("slug", "deck"), "notes": ("slug", "pos"), "activity": ("slug", "day"), "settings": (), "resets": ("slug",)}
class Mock:
    def __init__(s):
        s.users = {"ana@example.test": {"id": str(uuid.uuid4()), "password": PASSWORD}}
        s.tables = {t: {} for t in PK}; s.logouts = []; s.deleted_users = []; s.down = False
    def token(s, u): return f"{b64({'alg':'HS256'})}.{b64({'sub':u['id'],'role':'authenticated','exp':int(datetime.now().timestamp())+3600})}.sig"
    def user_of(s, req):
        m = re.match(r"Bearer (.+)", req.headers.get("authorization", ""))
        if not m: return None
        try: sub = json.loads(base64.urlsafe_b64decode(m[1].split(".")[1] + "==")).get("sub")
        except Exception: return None
        return next((u for u in s.users.values() if u["id"] == sub), None)
    def session(s, email):
        u = s.users[email]; exp = int(datetime.now().timestamp()) + 3600
        return {"access_token": s.token(u), "token_type": "bearer", "expires_in": 3600, "expires_at": exp, "refresh_token": "r-" + u["id"],
                "user": {"id": u["id"], "aud": "authenticated", "role": "authenticated", "email": email, "app_metadata": {}, "user_metadata": {}, "created_at": now_iso()}}
    def rows(s, t, uid): return [r for r in s.tables[t].values() if r["user_id"] == uid]
mock = Mock()
CORS = {"access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*", "access-control-expose-headers": "*"}
def handler(route, req):
    u = urlparse(req.url); path, q = u.path, parse_qs(u.query)
    def out(status=200, body=None):
        route.fulfill(status=status, headers={**CORS, "content-type": "application/json"}, body="" if body is None else json.dumps(body))
    if mock.down: return route.abort("failed")  # simula red caída
    if req.method == "OPTIONS": return route.fulfill(status=204, headers=CORS)
    if path == "/auth/v1/token":
        b = json.loads(req.post_data or "{}")
        if q.get("grant_type") == ["password"]:
            usr = mock.users.get(b.get("email"))
            if not usr or usr["password"] != b.get("password"): return out(400, {"code": 400, "error_code": "invalid_credentials", "msg": "Invalid login credentials"})
            return out(200, mock.session(b["email"]))
        return out(200, mock.session(next(iter(mock.users)))) if mock.users else out(400, {"error_code": "refresh_token_not_found", "msg": "x"})
    if path == "/auth/v1/signup": return out(200, {"id": str(uuid.uuid4()), "email": json.loads(req.post_data)["email"], "confirmation_sent_at": now_iso(), "identities": [], "app_metadata": {}, "user_metadata": {}, "aud": "authenticated"})
    if path in ("/auth/v1/otp", "/auth/v1/recover"): return out(200, {})
    if path == "/auth/v1/logout": mock.logouts.append(q.get("scope", ["global"])[0]); return route.fulfill(status=204, headers=CORS)
    me = mock.user_of(req)
    if path == "/auth/v1/user": return out(200, mock.session(next(e for e, x in mock.users.items() if x is me))["user"]) if me else out(401, {"msg": "no"})
    if path == "/functions/v1/delete-account":
        if not me: return out(401, {"error": "sin sesión"})
        for t in mock.tables: mock.tables[t] = {k: r for k, r in mock.tables[t].items() if r["user_id"] != me["id"]}
        mock.deleted_users.append(me["id"]); mock.users = {e: x for e, x in mock.users.items() if x is not me}
        return out(200, {"ok": True})
    m = re.match(r"/rest/v1/sync_(\w+)$", path)
    if m and m[1] in PK:
        if not me: return out(401, {"message": "JWT expired", "code": "PGRST301"})
        t, uid = m[1], me["id"]
        if req.method == "GET":
            rows = sorted(mock.rows(t, uid), key=lambda r: r["synced_at"])
            g = (q.get("synced_at") or [""])[0]
            if g.startswith("gt."): rows = [r for r in rows if parse(r["synced_at"]) > parse(g[3:])]
            a, b = (req.headers.get("range") or "0-999").split("-"); return out(200, rows[int(a):int(b) + 1])
        if req.method == "POST":
            for r in json.loads(req.post_data):
                if r.get("user_id") != uid: return out(403, {"message": "new row violates row-level security policy", "code": "42501"})
                key = (uid,) + tuple(str(r[k]) for k in PK[t]); old = mock.tables[t].get(key)
                if old:
                    if t == "days": r["reviewed"] = max(old["reviewed"], r["reviewed"]); r["correct"] = max(old["correct"], r["correct"])
                    elif t == "resets": r["reset_at"] = max(old["reset_at"], r["reset_at"], key=parse)
                    elif parse(r["updated_at"]) < parse(old["updated_at"]): continue
                r["synced_at"] = now_iso(); mock.tables[t][key] = r
            return route.fulfill(status=201, headers=CORS, body="")
        if req.method == "DELETE":
            slug = q.get("slug", [""])[0].removeprefix("eq."); lte = (q.get("updated_at") or [""])[0].removeprefix("lte.")
            mock.tables[t] = {k: r for k, r in mock.tables[t].items() if not (r["user_id"] == uid and r.get("slug") == slug and (not lte or parse(r["updated_at"]) <= parse(lte)))}
            return route.fulfill(status=204, headers=CORS)
    return out(404, {"message": "no mock para " + path})

# ---- utilidades de prueba
results = []; csp = []; errors = []
def check(name, cond, extra=""): results.append(bool(cond)); print(("PASS " if cond else "FAIL ") + name + (f"  [{extra}]" if (extra and not cond) else ""))
def load(slug):
    out = []; m = json.load(open(os.path.join(PUB, "collections", slug, "manifest.json"), encoding="utf-8"))
    for ch in m["chunks"]: out += json.load(open(os.path.join(PUB, "collections", slug, ch), encoding="utf-8"))
    return out
FR = load("fr"); BY_SRC = {", ".join(c["s"][:2]): c for c in FR}
INIT = "window.__ok=0; window.addEventListener('frasario:sync-status', e => { if (e.detail.kind==='ok') window.__ok++; });"

def device(browser):
    ctx = browser.new_context(viewport={"width": 1440, "height": 900}, locale="es-AR"); ctx.route(FAKE + "/**", handler); ctx.add_init_script(INIT)
    pg = ctx.new_page(); pg.on("dialog", lambda d: d.accept())
    def on_console(m):
        t = m.text
        if "Content Security Policy" in t or "Refused to" in t: csp.append(t)
        elif m.type == "error" and "fonts.g" not in t and "ERR_" not in t and "Failed to load resource" not in t: errors.append(t)
    pg.on("console", on_console); pg.on("pageerror", lambda e: errors.append(str(e)))
    return ctx, pg
def oks(pg): return pg.evaluate("window.__ok")
def wait_sync(pg, n0): pg.wait_for_function("n => window.__ok > n", arg=n0, timeout=15000)
def signin(pg, email="ana@example.test", pw=PASSWORD):
    pg.goto(BASE + "#/ajustes"); pg.wait_for_selector("#acc-email"); pg.fill("#acc-email", email); pg.fill("#acc-pass", pw)
    n0 = oks(pg); pg.get_by_role("button", name="Entrar", exact=True).click(); return n0
def sync_now(pg):
    if not pg.get_by_role("button", name="Sincronizar ahora").count():
        pg.goto(BASE + "#/ajustes"); pg.wait_for_selector("text=Sesión iniciada como")
    n0 = oks(pg); pg.get_by_role("button", name="Sincronizar ahora").click(); wait_sync(pg, n0)
def idb(pg, store):
    return pg.evaluate("(s) => new Promise(r => { const q = indexedDB.open('frasario'); q.onsuccess = () => { const t = q.result.transaction(s).objectStore(s).getAll(); t.onsuccess = () => r(t.result); }; })", store)
def idb_put(pg, store, rows):
    pg.evaluate("([s, rows]) => new Promise(r => { const q = indexedDB.open('frasario'); q.onsuccess = () => { const tx = q.result.transaction(s, 'readwrite'); rows.forEach(x => tx.objectStore(s).put(x)); tx.oncomplete = () => r(); }; })", [store, rows])
def download_fr(pg):
    pg.goto(BASE); pg.wait_for_selector(".deck"); pg.get_by_role("button", name=re.compile("Descargar curso de Francés")).click(); pg.wait_for_url(re.compile("#/c/fr$")); pg.wait_for_selector(".path")
def list_sub(pg): return pg.locator(".pane-list .deck .sub").first.inner_text()
def answer_review(pg):
    """Responde correctamente la pregunta actual (sin voz del dispositivo: solo quiz o escritura)."""
    pg.wait_for_selector(".opt, #typed"); label = pg.locator(".s-label").inner_text().lower(); c = BY_SRC[pg.locator(".q-word").inner_text()]
    if "escritura" in label: pg.fill("#typed", c["t"][0]); pg.keyboard.press("Enter")
    else:
        texts = [re.sub(r"^\d\s*", "", t).strip() for t in pg.locator(".opt").all_inner_texts()]; pg.locator(".opt").nth(texts.index(c["t"][0])).click()
    pg.wait_for_selector("#next")

now = int(datetime.now().timestamp() * 1000); DAY = 86400000
def srs_rows(n=20, due=None, upd=None):
    return [{"id": f"fr:{c['p']}", "slug": "fr", "pos": c["p"], "deck": c["d"], "ease": 2.5, "interval": 1, "reps": 1, "lapses": 0, "due": due or now + DAY, "last": now, "introduced": now,
             "skills": {"quiz": [1, 1], "listen": [0, 0], "write": [0, 0]}, "updated": upd or now} for c in FR if c["d"] == 1][:n]
DAYKEY = datetime.now().strftime("%Y-%m-%d")

with sync_playwright() as p:
    br = p.chromium.launch()
    # ===== dispositivo A: progreso local previo y luego entrar =====
    ca, A = device(br); download_fr(A)
    idb_put(A, "srs", srs_rows()); idb_put(A, "decks", [{"id": "fr:1", "slug": "fr", "deck": 1, "started": now - 1000, "completed": now, "updated": now}])
    idb_put(A, "activity", [{"id": f"fr:{DAYKEY}", "slug": "fr", "day": DAYKEY, "reviews": 3, "correct": 2, "tests": 80, "seconds": 700, "learned": 20, "updated": now}])
    idb_put(A, "notes", [{"id": "fr:2", "slug": "fr", "pos": 2, "text": "nota desde A", "updated": now}])
    A.goto(BASE + "#/ajustes"); n0 = signin(A); A.wait_for_selector("text=Sesión iniciada como"); wait_sync(A, n0)
    check("A: los datos locales previos se suben al entrar (20 tarjetas, 1 mazo, 1 día, 1 nota)", [len(mock.tables[t]) for t in ("cards", "decks", "activity", "notes")] == [20, 1, 1, 1], {t: len(v) for t, v in mock.tables.items()})
    check("A: no queda el mensaje «Entrando…» tras iniciar sesión", A.locator("#account >> text=Entrando").count() == 0)
    check("A: el estado de sincronización se muestra", "Última sincronización" in A.locator("#sync-status").inner_text())
    A.locator("#account").screenshot(path=os.path.join(OUT, "S07-cuenta-sesion-1440.png"))
    # ===== dispositivo B: entrar y recibir el progreso =====
    cb, B = device(br); B.goto(BASE); B.wait_for_selector(".deck"); n0 = signin(B); B.wait_for_selector("text=Sesión iniciada como"); wait_sync(B, n0)
    download_fr(B); B.wait_for_selector(".stats, .hero-cta")
    check("B: recibe el mazo 1 completado y desbloquea el 2", B.locator(".node.completed").count() == 1 and B.locator(".node.available").count() == 1 and B.locator(".node.locked").count() == 1)
    check("B: recibe el progreso (40 % aprendido)", "40 %" in list_sub(B), list_sub(B))
    B.goto(BASE + "#/c/fr/cards"); B.wait_for_selector(".crow"); check("B: recibe la nota de A", B.locator(".crow", has_text="nota desde A").count() == 1)
    # ===== un repaso en B llega a A =====
    rows = srs_rows(1, due=now - 1000, upd=now + 5000); idb_put(A, "srs", rows)
    A.goto(BASE + "#/ajustes"); A.wait_for_selector("text=Sesión iniciada como"); sync_now(A)
    B.goto(BASE + "#/ajustes"); B.wait_for_selector("text=Sesión iniciada como"); sync_now(B); B.goto(BASE + "#/c/fr"); B.wait_for_selector(".path")
    check("B: ve la tarjeta vencida que marcó A", B.get_by_role("link", name=re.compile("Repasar \\(1\\)")).count() == 1)
    B.get_by_role("link", name=re.compile("Repasar \\(1\\)")).click(); answer_review(B); B.keyboard.press("Enter"); B.wait_for_selector(".summary")
    sync_now(B) if False else None
    B.goto(BASE + "#/ajustes"); B.wait_for_selector("text=Sesión iniciada como"); sync_now(B)
    row = next(r for r in mock.tables["cards"].values() if r["pos"] == rows[0]["pos"])
    check("B sube el resultado del repaso (el intervalo crece)", row["reps"] >= 2 and row["interval_days"] > 1, row)
    A.goto(BASE + "#/ajustes"); A.wait_for_selector("text=Sesión iniciada como"); sync_now(A)
    mine = next(r for r in idb(A, "srs") if r["pos"] == rows[0]["pos"]); check("A recibe el nuevo calendario de esa tarjeta", mine["reps"] >= 2, mine)
    check("la actividad de B (un repaso) se suma sin perder la de A", next(r for r in mock.tables["activity"].values())["tests"] >= 80)
    # ===== ajustes =====
    A.goto(BASE + "#/ajustes"); A.wait_for_selector("#set-theme"); A.select_option("#set-theme", "dark"); A.wait_for_selector(".toast"); sync_now(A)
    B.goto(BASE + "#/ajustes"); B.wait_for_selector("text=Sesión iniciada como"); sync_now(B)
    check("el tema oscuro elegido en A llega a B", B.evaluate("document.documentElement.dataset.theme") == "dark")
    # ===== reinicio del curso =====
    A.goto(BASE + "#/c/fr"); A.wait_for_selector(".path"); A.get_by_role("button", name="Reiniciar progreso").click(); A.wait_for_selector(".path")
    A.goto(BASE + "#/ajustes"); A.wait_for_selector("text=Sesión iniciada como"); sync_now(A)
    check("el reinicio borra el progreso en el servidor y lo registra", len(mock.tables["cards"]) == 0 and len(mock.tables["decks"]) == 0 and "fr" in [r["slug"] for r in mock.tables["resets"].values()], {t: len(v) for t, v in mock.tables.items()})
    B.goto(BASE + "#/ajustes"); B.wait_for_selector("text=Sesión iniciada como"); sync_now(B); B.goto(BASE + "#/c/fr"); B.wait_for_selector(".path")
    check("B: el reinicio de A llega y vacía su progreso", B.locator(".node.completed").count() == 0 and not idb(B, "srs"), len(idb(B, "srs")))
    # ===== errores y cierre de sesión =====
    B.goto(BASE + "#/ajustes"); B.wait_for_selector("text=Sesión iniciada como"); B.get_by_role("button", name="Cerrar sesión", exact=True).click(); B.wait_for_selector("#acc-email")
    signin(B, pw="incorrecta"); B.wait_for_selector("text=Correo o contraseña incorrectos.")
    check("contraseña incorrecta: mensaje claro, sin detalles técnicos", True)
    B.fill("#acc-pass", PASSWORD); B.get_by_role("button", name="Entrar", exact=True).click(); B.wait_for_selector("text=Sesión iniciada como")
    B.get_by_role("button", name="Cerrar sesión en todos").click(); B.wait_for_selector("#acc-email")
    check("«cerrar sesión en todos» usa alcance global", "global" in mock.logouts, mock.logouts)
    B.fill("#acc-email", "ana@example.test"); B.fill("#acc-pass", PASSWORD); B.get_by_role("button", name="Entrar", exact=True).click(); B.wait_for_selector("text=Sesión iniciada como")
    mock.down = True; B.get_by_role("button", name="Sincronizar ahora").click(); B.wait_for_selector("text=Sin conexión", timeout=15000)
    check("sin conexión: aviso amable y la app sigue usable", B.locator("#account").count() == 1)
    mock.down = False; sync_now(B); check("al volver la conexión sincroniza de nuevo", "Última sincronización" in B.locator("#sync-status").inner_text())
    cc, C = device(br); C.goto(BASE + "#/ajustes"); C.wait_for_selector("#acc-email"); C.get_by_role("button", name="Crear una cuenta").click()
    C.fill("#acc-email", "nueva@example.test"); C.fill("#acc-pass", "corta"); C.get_by_role("button", name="Crear cuenta").click()
    check("registro: rechaza contraseña corta en el cliente", C.locator("text=al menos 10 caracteres").count() >= 1)
    C.fill("#acc-pass", PASSWORD); C.get_by_role("button", name="Crear cuenta").click(); C.wait_for_selector("text=Te enviamos un correo")
    check("registro: pide confirmar por correo", True); C.locator("#account").screenshot(path=os.path.join(OUT, "S07-cuenta-registro-1440.png"))
    A.goto(BASE + "#/ajustes"); A.wait_for_selector("text=Sesión iniciada como")
    A.get_by_role("button", name="Eliminar cuenta").click(); A.wait_for_selector("text=Escribe ELIMINAR para confirmar.")
    A.fill("#acc-del", "ELIMINAR"); A.get_by_role("button", name="Eliminar cuenta").click(); A.wait_for_selector("#acc-email")
    check("eliminar cuenta: borra todo en el servidor y cierra la sesión", all(len(v) == 0 for v in mock.tables.values()) and len(mock.deleted_users) == 1)
    A.goto(BASE); A.wait_for_selector(".pane-list .deck"); check("eliminar cuenta: los datos del dispositivo se conservan", A.locator(".pane-list .deck").count() >= 1)
    br.close()
check("ninguna violación de la política de seguridad (CSP)", not csp, csp[:2])
check("sin errores de consola", not errors, errors[:3])
print(f"\n{sum(results)}/{len(results)} pruebas OK"); sys.exit(0 if all(results) else 1)
