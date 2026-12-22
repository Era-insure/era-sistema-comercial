# -*- coding: utf-8 -*-
"""Prueba de punta a punta del front contra los flujos REALES del ambiente de prueba (RC_…_Prueba y
listas «Com…Prueba»), sin registro de la aplicación en Microsoft Entra ID.

Cómo funciona:
  * Pide a Azure CLI un token con audiencia https://service.flow.microsoft.com/ (nunca lo imprime ni lo
    guarda en archivos).
  * Copia la página a una carpeta temporal fuera de OneDrive, con config/ambiente.js = "prueba" y una
    configuración de prueba que declara «autenticacion: "inyectada"». Sólo en esa copia, servida en
    127.0.0.1, el token se pone en window.__tokenPruebaLocal (src/auth.js se niega fuera de 127.0.0.1).
  * Recorre la página con Microsoft Edge sin ventana: lectura real, altas por el formulario, conflicto
    de versión, catálogo (rol Administra), descargas con marca de origen y cierre por inactividad.
  * Todos los datos que crea llevan el prefijo PRUEBA-SINT. Al final, aunque algo falle, los borra con
    la herramienta del ingeniero de flujos (Flujos_Power_Automate_v1/herramientas/pruebas/limpiar.py,
    que sólo borra títulos PRUEBA-SINT de las listas de datos y catálogos). La bitácora
    ComMovimientosPrueba no se borra (requisito R02): sus movimientos de prueba se conservan.

Uso (desde la raíz del repositorio):
  python -X utf8 pruebas/flujos_reales/prueba_front_flujos_reales.py --salida <carpeta> [--id-sitio 9]
--id-sitio: identificador de la persona del token en el sitio (para el alta semilla mientras RC_Consultar
no devuelva todas las personas permitidas; ver CONTRATO.md, sección 4).
"""
import argparse
import base64
import datetime as dt
import json
import re
import shutil
import subprocess
import sys
import tempfile
import time
import traceback
import urllib.error
import urllib.request
from pathlib import Path

from playwright.sync_api import sync_playwright

RAIZ = Path(__file__).resolve().parents[2]
VERSION_APP = re.search(r'VERSION = "([^"]+)"', (RAIZ / "src" / "version.js").read_text(encoding="utf-8")).group(1)
sys.path.insert(0, str(RAIZ / "pruebas" / "e2e"))
from servidor_local import ServidorLocal  # noqa: E402
import prueba_e2e as P  # noqa: E402  (formato es-MX y revisiones de pantalla compartidas con la prueba en demostración)

FLUJOS_DIR = RAIZ.parent / "Flujos_Power_Automate_v1"
AUD = "https://service.flow.microsoft.com/"
resultados, consola = [], []
CAP = None


def caso(clave, descripcion, esperado, obtenido, nota=""):
    ok = esperado == obtenido
    resultados.append({"caso": clave, "descripcion": descripcion, "esperado": esperado, "obtenido": obtenido, "ok": ok, "nota": nota})
    print(("OK    " if ok else "FALLA ") + f"{clave} {descripcion}" + ("" if ok else f" | esperado: {esperado} | obtenido: {obtenido}"), flush=True)
    return ok


def token():
    az = shutil.which("az") or r"C:\Program Files\Microsoft SDKs\Azure\CLI2\wbin\az.cmd"
    r = subprocess.run([az, "account", "get-access-token", "--resource", AUD, "--query", "accessToken", "-o", "tsv"], capture_output=True, text=True)
    t = r.stdout.strip()
    if r.returncode != 0 or not t:
        raise SystemExit("Azure CLI no entregó el token de Power Automate.")
    return t


def reclamos(t):
    p = t.split(".")[1]
    p += "=" * (-len(p) % 4)
    d = json.loads(base64.urlsafe_b64decode(p))
    return {k: d.get(k) for k in ("aud", "oid", "upn", "name", "tid")}


PAGINA = None


def llamar(url, cuerpo, tok=None, timeout=150):
    if PAGINA is not None:
        toque(PAGINA)
    enc = {"Content-Type": "application/json"}
    if tok:
        enc["Authorization"] = "Bearer " + tok
    req = urllib.request.Request(url, data=json.dumps(cuerpo, ensure_ascii=False).encode("utf-8"), method="POST", headers=enc)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.status, json.loads(r.read().decode("utf-8") or "null")
    except urllib.error.HTTPError as e:
        texto = e.read().decode("utf-8", "replace")
        try:
            return e.code, json.loads(texto)
        except ValueError:
            return e.code, {"texto": texto[:200]}


def copia_de_prueba(destino, inactividad_min):
    for n in ("index.html", "redirect.html", ".nojekyll"):
        shutil.copy2(RAIZ / n, destino / n)
    for d in ("config", "esquema", "src", "ui", "vendor"):
        shutil.copytree(RAIZ / d, destino / d)
    (destino / "config" / "ambiente.js").write_text('export const AMBIENTE = "prueba";\n', encoding="utf-8")
    original = (destino / "config" / "config.prueba.js").read_text(encoding="utf-8")
    ajuste = original.replace('  etiqueta: "Ambiente de prueba",',
                              '  etiqueta: "Ambiente de prueba (copia local con token de prueba)",\n'
                              '  autenticacion: "inyectada",\n  pruebaLocal: { roles: ["Administra"] },')
    ajuste = re.sub(r"sesion: \{ inactividadMin: [0-9.]+, avisoSegundos: 60 \}", f"sesion: {{ inactividadMin: {inactividad_min}, avisoSegundos: 60 }}", ajuste)
    assert "inyectada" in ajuste and f"inactividadMin: {inactividad_min}" in ajuste
    (destino / "config" / "config.prueba.js").write_text(ajuste, encoding="utf-8")


def esperar_listo(pg, valor="1", timeout=150000):
    pg.wait_for_selector(f"body[data-listo='{valor}']", state="attached", timeout=timeout)


def toque(pg):
    """Actividad de teclado (cuenta para el cierre por inactividad) mientras la prueba espera a los flujos. Si el aviso
    «¿Sigues ahí?» ya está en pantalla (flujos lentos con el plazo corto de la prueba), se pulsa «Seguir trabajando»."""
    if pg.locator("#btnSeguir").is_visible():
        pg.click("#btnSeguir")
    pg.keyboard.press("Shift")


def ir(pg, vista):
    toque(pg)
    pg.click(f"#menu-{vista}")
    pg.wait_for_selector(f"#v-{vista}:not([hidden])", timeout=20000)
    pg.mouse.move(1300, 880)
    pg.wait_for_timeout(300)


def guardar_formulario(pg):
    pg.click("#btnRevisar")
    pg.wait_for_selector("#confirmacion", timeout=10000)
    pg.click("#btnConfirmar")
    pg.wait_for_selector("#acuse, #errorFlujo", timeout=150000)
    # El acuse aparece después de la relectura (RC_Consultar tarda hasta 25 segundos)
    esperar_listo(pg)
    toque(pg)


def recorrido(pg, urls, tok, rc, marca, id_sitio):
    # ---- Semilla: una cuenta por el flujo directo, para que RC_Consultar devuelva a la persona
    st, r = llamar(urls["RC_Guardar"], {"lista": "Cuentas", "accion": "crear", "campos": {"Title": f"{marca} cuenta semilla", "Pais": "México", "TipoCuenta": "Aseguradora", "Relacion": "Prospecto", "ResponsableCuentaId": id_sitio, "SitioWeb": "https://www.example.com/semilla"}}, tok)
    caso("FR00", "Semilla por RC_Guardar real (persona del token como responsable)", 200, st, json.dumps({k: r.get(k) for k in ("id", "version", "movimiento", "codigo", "mensaje")}, ensure_ascii=False))
    id_semilla = r.get("id")
    # Un contrato y una oportunidad con monto, para que las cifras y las gráficas tengan valores que comprobar
    st1, r1 = llamar(urls["RC_Guardar"], {"lista": "Contratos", "accion": "crear", "campos": {"Title": f"{marca} contrato semilla", "CuentaId": id_semilla, "TipoIngreso": "Mensual recurrente", "Moneda": "Dólares", "Honorario": 12000, "FechaInicio": "2026-01-01", "FechaVencimiento": "2027-03-31", "EstadoContrato": "Vigente", "ResponsableCuentaId": id_sitio}}, tok)
    st2, r2 = llamar(urls["RC_Guardar"], {"lista": "Oportunidades", "accion": "crear", "campos": {"Title": f"{marca} oportunidad semilla", "CuentaId": id_semilla, "ResponsableId": id_sitio, "Etapa": "Propuesta enviada", "TipoIngreso": "Mensual recurrente", "Moneda": "Dólares", "HonorarioEsperado": 30000, "FechaEsperadaCierre": "2027-02-26", "ProximoPaso": "Presentar la propuesta", "FechaProximoPaso": "2026-12-20"}}, tok)
    st3, r3 = llamar(urls["RC_Guardar"], {"lista": "Contactos", "accion": "crear", "campos": {"Title": f"{marca} contacto semilla", "CuentaId": id_semilla, "Correo": "contacto.semilla@example.com", "Activo": True}}, tok)
    caso("FR00b", "Semilla de un contrato recurrente, una oportunidad con monto y un contacto (inventado) por RC_Guardar real", (200, 200, 200), (st1, st2, st3), json.dumps([r1.get("codigo") or r1.get("movimiento"), r2.get("codigo") or r2.get("movimiento"), r3.get("codigo") or r3.get("movimiento")], ensure_ascii=False))
    st, r = llamar(urls["RC_Consultar"], {}, tok)
    directo = r.get("listas", {}) if isinstance(r, dict) else {}
    # Hipervínculo (defecto del 1/12/2026: SharePoint exige {Url, Description} y la lectura lo devuelve como objeto)
    semilla = next((f for f in directo.get("Cuentas", []) if f.get("id") == id_semilla), {})
    caso("FR00c", "Hipervínculo «Sitio web»: RC_Guardar lo escribe y RC_Consultar lo devuelve como texto", "https://www.example.com/semilla", (semilla.get("campos") or {}).get("SitioWeb"))
    pg.goto(URL_COPIA + "index.html")
    t0 = time.time()
    esperar_listo(pg)
    caso("FR01", "La página lee las listas reales por RC_Consultar con el token inyectado y abre el tablero", (True, True),
         (pg.locator("#v-tablero").is_visible(), "Ambiente de prueba" in pg.inner_text("#franjaAmbiente")), f"{round(time.time() - t0, 1)} segundos")
    pg.screenshot(path=str(CAP / "FR01_tablero_real_1366.png"))
    n_op = len(directo.get("Oportunidades", []))
    caso("FR02", "El conteo de oportunidades de la página es el de RC_Consultar llamado directo", f"{n_op} de {n_op} " + ("oportunidad" if n_op == 1 else "oportunidades"), pg.inner_text("#conteo").replace("\u00a0", " "))
    caso("FR03", "La sesión es la persona del token con el rol de la copia (Administra)", (True, True), (rc["name"] in pg.inner_text("#sesionNombre"), "Administra" in pg.inner_text("#sesionRoles")))
    pantalla_real(pg, directo)

    # ---- Alta de cuenta por el formulario
    ir(pg, "registro")
    pg.click("button[data-tipo='Cuentas']"); pg.wait_for_selector("#formRegistro[data-lista='Cuentas']")
    pg.fill("#f-Title", f"{marca} cuenta del formulario")
    pg.select_option("#f-Pais", "México"); pg.select_option("#f-TipoCuenta", "Aseguradora"); pg.select_option("#f-Relacion", "Prospecto")
    guardar_formulario(pg)
    id_cuenta = int(pg.get_attribute("#acuse", "data-id")) if pg.locator("#acuse").count() else None
    caso("FR04", "Alta de cuenta por el formulario y RC_Guardar real: acuse con versión 1.0 y movimiento", ("1.0", f"Cuentas-{id_cuenta}-1.0"),
         (pg.get_attribute("#acuse", "data-version") if id_cuenta else pg.inner_text("#errorFlujo")[:200], pg.inner_text("#acuseMovimiento") if id_cuenta else None))
    pg.screenshot(path=str(CAP / "FR04_acuse_cuenta_real_1366.png"))

    # ---- Alta de oportunidad en «Identificado»
    pg.click("button[data-tipo='Oportunidades']"); pg.wait_for_selector("#formRegistro[data-lista='Oportunidades']")
    pg.fill("#f-Title", f"{marca} oportunidad del formulario")
    pg.select_option("#f-Cuenta", str(id_cuenta))
    pg.select_option("#f-Etapa", "Identificado")
    pg.fill("#f-ProximoPaso", "Llamar para presentar el servicio")
    pg.fill("#f-FechaProximoPaso", "2026-12-15")
    guardar_formulario(pg)
    id_op = int(pg.get_attribute("#acuse", "data-id")) if pg.locator("#acuse").count() else None
    caso("FR05", "Alta de oportunidad en «Identificado» por el formulario: acuse con versión 1.0", "1.0", pg.get_attribute("#acuse", "data-version") if id_op else pg.inner_text("#errorFlujo")[:200])

    # ---- Conflicto de versión: otra «sesión» guarda primero por el flujo directo
    if id_op:
        ir(pg, "registros")
        pg.locator("#tabla tbody .row-link", has_text=f"OP-{id_op:03d}").first.click(); pg.wait_for_selector("#drawer:not([hidden])")
        pg.click("#drCuerpo button:has-text('Editar oportunidad')"); pg.wait_for_selector("#formRegistro")
        # La etiqueta de versión la da la base (en SharePoint era «1»): se lee la vigente con la consulta real
        _, lect = llamar(urls["RC_Consultar"], {}, tok)
        etag_op = next((str(x.get("etag")) for x in (lect.get("listas", {}).get("Oportunidades", []) if isinstance(lect, dict) else []) if x.get("id") == id_op), "1")
        st, r = llamar(urls["RC_Guardar"], {"lista": "Oportunidades", "accion": "actualizar", "id": id_op, "etag": etag_op, "campos": {"Competidor": "Cambio de otra sesión"}}, tok)
        caso("FR06", "Otra sesión actualiza primero con la etiqueta vigente (RC_Guardar real)", (200, "2.0"), (st, r.get("version")))
        pg.fill("#f-ProximoPaso", "Enviar la propuesta ajustada")
        pg.click("#btnRevisar"); pg.wait_for_selector("#confirmacion"); pg.click("#btnConfirmar")
        pg.wait_for_selector("#errorFlujo", timeout=150000)
        toque(pg)
        caso("FR07", "Con la versión vieja el flujo real responde 409 y la página ofrece la versión vigente", ("409", 1), (pg.get_attribute("#errorFlujo", "data-estado"), pg.locator("#btnVersionVigente").count()))
        pg.screenshot(path=str(CAP / "FR07_conflicto_real_1366.png"))
        pg.click("#btnVersionVigente"); pg.wait_for_selector("#errorFlujo", state="detached", timeout=150000); pg.wait_for_selector("#formRegistro")
        esperar_listo(pg)
        pg.fill("#f-ProximoPaso", "Enviar la propuesta ajustada")
        guardar_formulario(pg)
        caso("FR08", "Con la versión vigente se guarda la versión 3.0", "3.0", pg.get_attribute("#acuse", "data-version") if pg.locator("#acuse").count() else pg.inner_text("#errorFlujo")[:200])

    # ---- Validación de la lista (criterios de salida) por el flujo real
    st, r = llamar(urls["RC_Guardar"], {"lista": "Oportunidades", "accion": "crear", "campos": {"Title": f"{marca} sin honorario", "CuentaId": id_cuenta, "ResponsableId": id_sitio, "Etapa": "Propuesta enviada", "ProximoPaso": "x", "FechaProximoPaso": "2026-12-20"}}, tok)
    caso("FR09", "«Propuesta enviada» sin honorario: 400 validacion con el mensaje del esquema", (400, "validacion", True), (st, r.get("codigo"), str(r.get("mensaje", "")).startswith("Faltan los datos que exige la etapa")))

    # ---- Catálogo por el rol Administra (requisito R21)
    ir(pg, "registro")
    pg.click("button[data-tipo='CatalogoServicios']"); pg.wait_for_selector("#formRegistro[data-lista='CatalogoServicios']")
    pg.fill("#f-Title", f"{marca} servicio del catálogo")
    guardar_formulario(pg)
    id_sv = pg.get_attribute("#acuse", "data-id") if pg.locator("#acuse").count() else None
    caso("FR10", "R21: Administra da de alta un servicio del catálogo por RC_Guardar real, con movimiento", (True, True),
         (bool(id_sv), (pg.inner_text("#acuseMovimiento") if id_sv else "") == f"CatalogoServicios-{id_sv}-1.0"))

    # ---- Descargas con marca de origen (R13) registradas por el flujo real
    ir(pg, "registros")
    pg.select_option("#selLista", "Oportunidades"); pg.wait_for_timeout(300)
    toque(pg)
    with pg.expect_download(timeout=150000) as d:
        pg.click("#btnCsv")
    filas = [l for l in Path(d.value.path()).read_text(encoding="utf-8-sig").splitlines() if l.strip()]
    mov = re.search(r"Movimiento en la bitácora: (Descarga-\d{14}-[0-9a-f]{8})", filas[-1])
    caso("FR11", "R13: CSV con los títulos arriba, la marca de origen en la última línea y el movimiento que devolvió RC_RegistrarDescarga real", (True, True, True, True),
         (filas[0].startswith("Identificador,Cuenta"), filas[-1].startswith('"Copia no controlada.'), bool(mov), bool(re.fullmatch(r"Sistema_comercial_Oportunidades_\d{4}-\d{2}-\d{2}_\d{6}_v" + re.escape(VERSION_APP) + r"\.csv", d.value.suggested_filename))))
    pg.select_option("#selLista", "Contactos"); pg.wait_for_timeout(300)
    toque(pg)
    with pg.expect_download(timeout=150000) as d2:
        pg.click("#btnCsv")
    fc = [l for l in Path(d2.value.path()).read_text(encoding="utf-8-sig").splitlines() if l.strip()]
    caso("FR12", "R06: Administra descarga Contactos (clase personal) por RC_RegistrarDescarga real, con correo y teléfono y la marca al final", (True, True, True),
         ("Correo" in fc[0] and "Teléfono" in fc[0], any("contacto.semilla@example.com" in l for l in fc), fc[-1].startswith('"Copia no controlada.')))

    # ---- Sin token: 401 de la plataforma
    st, r = llamar(urls["RC_Consultar"], {})
    caso("FR13", "Sin token la plataforma responde 401", (401, "DirectApiAuthorizationRequired"), (st, (r.get("error") or {}).get("code") if isinstance(r.get("error"), dict) else r.get("error")))

    # ---- Cierre por inactividad (R01) con el plazo corto de la copia: desde aquí la prueba ya no toca la página
    ir(pg, "tablero")
    global PAGINA
    PAGINA = None
    pg.wait_for_selector("body[data-aviso-inactividad='1']", state="attached", timeout=200000)
    pg.screenshot(path=str(CAP / "FR14_aviso_inactividad_real_1366.png"))
    esperar_listo(pg, "inactividad", 200000)
    vacias = pg.evaluate("[...document.querySelectorAll('.view')].every(v => v.childElementCount === 0)")
    caso("FR14", "R01: tras el plazo se cierra la sesión, se vacían las vistas y se borra el token inyectado", (True, True, "undefined"),
         (vacias, "se cerró por inactividad" in pg.inner_text("#accesoCaja"), pg.evaluate("typeof window.__tokenPruebaLocal")))
    return {"cuenta": id_cuenta, "oportunidad": id_op, "servicio": id_sv}


def esperadas_reales(L):
    """Las seis cifras calculadas por fuera, en Python, con lo que devolvió RC_Consultar llamado directo."""
    et = {e["campos"]["Title"]: e["campos"] for e in L.get("CatalogoEtapas", [])}
    dol = lambda m: (m or "Dólares") == "Dólares"
    anual = lambda tipo, m: None if m is None else (m * 12 if tipo == "Mensual recurrente" else m)
    act = [c["campos"] for c in L.get("Contratos", []) if c["campos"].get("EstadoContrato") != "Terminado"]
    rec = sum(c["Honorario"] or 0 for c in act if c.get("TipoIngreso") == "Mensual recurrente" and dol(c.get("Moneda")))
    una = sum(c["Honorario"] or 0 for c in act if c.get("TipoIngreso") != "Mensual recurrente" and dol(c.get("Moneda")))
    ab = [o["campos"] for o in L.get("Oportunidades", []) if et.get(o["campos"].get("Etapa"), {}).get("EsAbierta")]
    pond = sum(anual(o.get("TipoIngreso"), o.get("HonorarioEsperado")) * et[o["Etapa"]]["Probabilidad"] for o in ab
               if o.get("HonorarioEsperado") is not None and dol(o.get("Moneda")) and et[o["Etapa"]].get("Probabilidad") is not None)
    por_etapa = {}
    for o in L.get("Oportunidades", []):
        por_etapa[o["campos"]["Etapa"]] = por_etapa.get(o["campos"]["Etapa"], 0) + 1
    return {"activos": P.num(len(act)), "recurrente": P.miles0(rec), "unavez": P.miles0(una), "anualizada": P.miles0(rec * 12 + una),
            "abiertas": P.num(len(ab)), "ponderado": P.miles0(pond)}, por_etapa, len(L.get("Oportunidades", []))


def pantalla_real(pg, L):
    """Texto visible de cifras y gráficas contra la cuenta independiente, objetivos de 32 píxeles, desbordes a 390 y lenguaje."""
    cifras, por_etapa, total = esperadas_reales(L)
    vistas = {k: pg.inner_text(f"#kpis .kpi[data-kpi='{k}'] .val") for k in cifras}
    caso("FR17", "Texto visible de las seis cifras del tablero (sin decimales) contra la cuenta hecha en Python con RC_Consultar directo", cifras, vistas)
    T = pg.evaluate(P.JS_TEXTOS_GRAFICAS)
    orden = lambda xs: sorted(xs, key=lambda s: (float(s.replace(",", "").replace(" %", "")), s))
    caso("FR18", "Texto de las barras del embudo y del total del semáforo contra RC_Consultar directo", (orden([P.num(n) for n in por_etapa.values() if n]), [P.num(total)], []),
         (orden(T["embudo"]), T["semaforoTotal"], T["cortadas"]))
    # Versión 1.4.0 (C-04 y C-08): pipeline por tipo de cliente (relación de la cuenta) y meta, con los datos de la base de prueba
    et = {e["campos"]["Title"]: e["campos"] for e in L.get("CatalogoEtapas", [])}
    rel = {c["id"]: c["campos"].get("Relacion") for c in L.get("Cuentas", [])}
    grupo = lambda o: {"Cliente": "actuales", "Prospecto": "prospectos"}.get(rel.get(o.get("CuentaId", o.get("Cuenta"))), "aliados")
    anual = lambda tipo, m: None if m is None else (m * 12 if tipo == "Mensual recurrente" else m)
    G = {g: [0, 0] for g in ("actuales", "prospectos", "aliados")}
    for o in (x["campos"] for x in L.get("Oportunidades", [])):
        if not et.get(o.get("Etapa"), {}).get("EsAbierta"):
            continue
        G[grupo(o)][0] += 1
        a, p = anual(o.get("TipoIngreso"), o.get("HonorarioEsperado")), et[o["Etapa"]].get("Probabilidad")
        if a is not None and p is not None and (o.get("Moneda") or "Dólares") == "Dólares":
            G[grupo(o)][1] += a * p
    filas = {r[0]: r[1:] for r in pg.eval_on_selector_all("#pipelineGrupos tbody tr", "rs => rs.map(r => [r.dataset.tipoCliente, r.cells[1].textContent.trim(), r.cells[2].textContent.trim()])")}
    pie = pg.eval_on_selector("#pipelineGrupos tfoot tr", "r => [r.cells[1].textContent.trim(), r.cells[2].textContent.trim()]")
    caso("FR24", "Versión 1.4.0: pipeline por tipo de cliente contra la cuenta en Python con RC_Consultar directo (relación de la cuenta); el pie es la cifra del tablero",
         ({g: [P.num(n), P.miles0(v)] for g, (n, v) in G.items()}, [cifras["abiertas"], cifras["ponderado"]]), (filas, pie))
    meta = {k: v.split()[0] for k, v in pg.eval_on_selector_all("#t-meta .meta-c", "cs => cs.map(c => [c.dataset.meta, c.querySelector('.meta-v').innerText.trim()])")}
    caso("FR25", "Versión 1.4.0: el avance contra la meta usa la cartera anualizada y el pipeline ponderado de la base de prueba, y la meta de 1,500 miles de dólares",
         (cifras["anualizada"], cifras["ponderado"], True), (meta.get("asegurado"), meta.get("potencial"), "Meta anual: 1,500 miles de dólares" in pg.inner_text("#t-meta")))
    malos, abreviaturas = {}, {}
    for v in P.VISTAS:
        ir(pg, v)
        pg.screenshot(path=str(CAP / f"FR_vista_{v}_1366.png"))
        m = pg.evaluate(P.JS_OBJETIVOS)
        if m:
            malos[v] = m[:6]
        a = pg.evaluate(P.JS_ABREVIATURAS)
        if a:
            abreviaturas[v] = a
    caso("FR19", "Con los datos reales, todo control interactivo mide al menos 32 por 32 píxeles en 1366", {}, malos)
    caso("FR20", "Con los datos reales, sin abreviaturas propias en ninguna vista", {}, abreviaturas)
    pg.set_viewport_size({"width": 390, "height": 844})
    desbordes, malos390 = {}, {}
    try:
        for v in P.VISTAS:
            toque(pg)
            pg.evaluate("v => { location.hash = 'vista=' + v; }", v)
            pg.wait_for_selector(f"#v-{v}:not([hidden])", timeout=20000)
            pg.wait_for_timeout(400)
            sobra = pg.evaluate("document.documentElement.scrollWidth - window.innerWidth")
            if sobra > 1:
                desbordes[v] = sobra
            m = pg.evaluate(P.JS_OBJETIVOS)
            if m:
                malos390[v] = m[:6]
        pg.screenshot(path=str(CAP / "FR_reporte_390.png"), full_page=True)
    finally:
        pg.set_viewport_size({"width": 1366, "height": 900})
        pg.wait_for_timeout(300)
    caso("FR21", "Con los datos reales, a 390 píxeles sin desplazamiento horizontal y con objetivos de 32 píxeles", ({}, {}), (desbordes, malos390))


# Desde el 2 de diciembre de 2026 los datos de prueba viven en Azure SQL; el ayudante está fuera del repositorio (no se publica la estructura)
AYUDANTE_SQL = RAIZ.parent / "Base_SQL_v1" / "ayudante_prueba_front.py"


def ayudante(*args):
    r = subprocess.run([sys.executable, "-X", "utf8", str(AYUDANTE_SQL), *args], capture_output=True, text=True, encoding="utf-8", cwd=str(AYUDANTE_SQL.parent))
    return r, (json.loads(r.stdout.strip().splitlines()[-1]) if r.returncode == 0 and r.stdout.strip() else {})


def limpiar(urls, tok, marca):
    r, info = ayudante("limpiar", "PRUEBA-SINT")
    borrados = info.get("borrados", 0)
    st, d = llamar(urls["RC_Consultar"], {}, tok)
    quedan = sum(1 for l, items in (d.get("listas") or {}).items() for it in items if str(it["campos"].get("Title", "")).startswith("PRUEBA-SINT"))
    caso("FR15", "Limpieza: no queda ningún elemento PRUEBA-SINT en las listas de datos y catálogos (la bitácora se conserva)", (0, 0), (r.returncode, quedan), f"{borrados} elementos borrados")


def main():
    global CAP, URL_COPIA, PAGINA
    a = argparse.ArgumentParser()
    a.add_argument("--salida", required=True)
    a.add_argument("--id-sitio", type=int, default=9)
    a.add_argument("--inactividad-min", type=float, default=2.5)
    args = a.parse_args()
    salida = Path(args.salida).resolve()
    CAP = salida / "capturas"
    CAP.mkdir(parents=True, exist_ok=True)
    urls = dict(re.findall(r'(RC_\w+): "(https://[^"]+)"', (RAIZ / "config" / "flujos.prueba.js").read_text(encoding="utf-8")))
    if len(urls) != 4:
        raise SystemExit("config/flujos.prueba.js no tiene los cuatro URL: corre herramientas/configurar_flujos.py")
    tok = token()
    rc = reclamos(tok)
    caso("FR-token", "Token de Azure CLI con la audiencia exacta de Power Automate", AUD, rc["aud"])
    # Persona del token en la lista de usuarios del sistema (en la base, la tabla de personas; en SharePoint era el identificador del sitio)
    _, lect = llamar(urls["RC_Consultar"], {}, tok)
    correo_tok = (rc.get("upn") or rc.get("unique_name") or "").lower()
    args.id_sitio = next((int(x["id"]) for x in (lect.get("usuarios", []) if isinstance(lect, dict) else []) if (x.get("correo") or "").lower() == correo_tok), args.id_sitio)
    print("persona del token en el sistema:", args.id_sitio)
    marca = "PRUEBA-SINT front " + dt.datetime.now().strftime("%H%M%S")
    inicio = dt.datetime.now()
    temporal = Path(tempfile.mkdtemp(prefix="sistema_comercial_flujos_reales_"))
    ids = {}
    try:
        copia_de_prueba(temporal, args.inactividad_min)
        with ServidorLocal(temporal) as url, sync_playwright() as p:
            URL_COPIA = url
            nav = p.chromium.launch(channel="msedge", headless=True, args=["--disable-gpu", "--disable-extensions"])
            ctx = nav.new_context(viewport={"width": 1366, "height": 900}, accept_downloads=True, reduced_motion="reduce")
            ctx.add_init_script("window.__tokenPruebaLocal = " + json.dumps(tok) + ";")
            pg = ctx.new_page()
            # Contrato 1.4: se guarda el cuerpo de cada solicitud de la página a los flujos (sin el token)
            pg.on("request", lambda rq: SOLICITUDES.append((rq.url.split("/workflows/")[1].split("/")[0] if "/workflows/" in rq.url else "", rq.post_data)) if rq.method == "POST" and "powerplatform.com" in rq.url else None)
            pg.on("console", lambda m: consola.append({"tipo": m.type, "texto": m.text[:300]}) if m.type in ("error", "warning") else None)
            pg.on("pageerror", lambda e: consola.append({"tipo": "pageerror", "texto": str(e)[:300]}))
            pg.set_default_timeout(60000)
            PAGINA = pg
            try:
                ids = recorrido(pg, urls, tok, rc, marca, args.id_sitio)
            except Exception as e:
                caso("FR-excepcion", "El recorrido terminó sin excepción", "sin excepción", f"{type(e).__name__}: {str(e)[:300]}")
                traceback.print_exc()
                try:
                    pg.screenshot(path=str(CAP / "FR_excepcion.png"))
                except Exception:
                    pass
            PAGINA = None
            ctx.close(); nav.close()
    finally:
        limpiar(urls, tok, marca)
        shutil.rmtree(temporal, ignore_errors=True)
    version = re.search(r'VERSION = "([^"]+)"', (RAIZ / "src" / "version.js").read_text(encoding="utf-8")).group(1)
    versiones = []
    for _, cuerpo in SOLICITUDES:
        try:
            versiones.append(json.loads(cuerpo or "{}").get("versionApp"))
        except ValueError:
            versiones.append("cuerpo no JSON")
    flujos_vistos = {u for u, _ in SOLICITUDES}
    caso("FR22", "Contratos 1.4 y 1.5: versionApp viaja en todas las solicitudes de la página a los cuatro flujos reales, y los flujos la aceptan",
         (4, [version]), (len(flujos_vistos), sorted({str(v) for v in versiones})), f"{len(SOLICITUDES)} solicitudes")
    # Contrato 1.5: el flujo guardó la versión del front y el código de actividad en el evento del alta hecha desde la página
    if ids.get("cuenta"):
        r, ev = ayudante("evento", f"Cuentas-{ids['cuenta']}-1.0")
        caso("FR23", "Contrato 1.5: el evento del alta de cuenta hecha desde la página guarda VersionApp y el código de actividad COM-C01 (bitácora de la base, sólo lectura)",
             (0, version, "COM-C01"), (r.returncode, ev.get("VersionApp"), ev.get("CodigoActividad")), r.stderr[-300:])
    # El navegador anota en la consola cada respuesta 4xx; las de 409 (FR07) y 400 (FR12) las provoca la prueba a propósito
    provocados = [c for c in consola if re.fullmatch(r"Failed to load resource: the server responded with a status of 409 \(\)", c["texto"])]
    caso("FR16", "Consola sin errores fuera del rechazo provocado (409 de FR07)", ([], 1), ([c for c in consola if c["tipo"] in ("error", "pageerror") and c not in provocados], len(provocados)))
    ok = sum(1 for r in resultados if r["ok"])
    fin = dt.datetime.now()
    (salida / "resultados_flujos_reales.json").write_text(json.dumps({"inicio": inicio.isoformat(timespec="seconds"), "fin": fin.isoformat(timespec="seconds"), "marca": marca, "identificadores": ids, "aprobados": ok, "total": len(resultados), "casos": resultados, "consola": consola}, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"\nAprobados: {ok} de {len(resultados)} ({inicio:%H:%M:%S} a {fin:%H:%M:%S})")
    sys.exit(0 if ok == len(resultados) else 1)


URL_COPIA = None
SOLICITUDES = []
if __name__ == "__main__":
    main()
