# -*- coding: utf-8 -*-
"""Prueba de punta a punta del sistema comercial en modo de demostración, con Playwright de Python y
Microsoft Edge sin ventana. La política de seguridad de contenido queda ACTIVA (no se usa bypass_csp):
por eso las esperas son por selector y no con wait_for_function.

Cubre: roles y menú; barra lateral plegada, desplegada, fija y móvil; cuadre de cada cifra y de las
tablas y etiquetas de las gráficas contra una cuenta independiente hecha en Python; cruce de cifras
repetidas entre vistas; formulario con sus dependencias, confirmación y acuse; conflicto de versión;
rechazos de los flujos (403, 400, 409) y de SharePoint ante escrituras directas; descargas a CSV y
Excel registradas en Movimientos; textos con código; obligatorios de las auditorías del director;
reporte en una hoja A4; capturas en 1366 y 390 píxeles, claro y oscuro; huellas e integridad de las
bibliotecas; modo SharePoint sin registro (configuración incompleta e inicio de sesión interceptado);
estados de lectura; almacenamiento del navegador; datos reales del pipeline; consola sin errores; y los
requisitos de la matriz de controles del libro de auditoría operativa que se ven en el navegador: R01
(cierre por inactividad), R06 (clasificación en las descargas), R13 (marca de origen), R15 (aviso de
privacidad) y R21 (catálogos sólo por Administra, con movimiento).

Uso (desde la raíz del repositorio):
  python -X utf8 pruebas/e2e/prueba_e2e.py --salida <carpeta de resultados> [--libro <.xlsb para buscar datos reales>] [--parte 1|2|3|4]
Las mejoras y el movimiento de la versión 1.5.0 se prueban en prueba_diseno_movimiento.py; correr_partes.py corre las dos más rápido.
"""
import argparse
import base64
import datetime as dt
import hashlib
import json
import re
import shutil
import subprocess
import sys
import tempfile
import time
import traceback
import zipfile
from decimal import Decimal, ROUND_HALF_UP
from pathlib import Path
from urllib.parse import urlparse, parse_qs

from playwright.sync_api import sync_playwright
VERSION_APP = re.search(r'VERSION = "([^"]+)"', (Path(__file__).resolve().parents[2] / 'src' / 'version.js').read_text(encoding='utf-8')).group(1)

sys.path.insert(0, str(Path(__file__).resolve().parent))
from grabadora_movimiento import GRABADORA  # noqa: E402
from servidor_local import ServidorLocal  # noqa: E402

RAIZ = Path(__file__).resolve().parents[2]
resultados, consola, provocados = [], [], []
CAP = None
VISTAS = ["tablero", "oportunidades", "cuentas", "actividades", "renovaciones", "registro", "registros", "reporte"]


def caso(clave, descripcion, esperado, obtenido):
    ok = esperado == obtenido
    resultados.append({"caso": clave, "descripcion": descripcion, "esperado": esperado, "obtenido": obtenido, "ok": ok})
    print(("OK    " if ok else "FALLA ") + f"{clave} {descripcion}" + ("" if ok else f" | esperado: {esperado} | obtenido: {obtenido}"), flush=True)
    return ok


def bloque(nombre, fn, *a):
    try:
        fn(*a)
    except Exception as e:  # una falla no detiene las demás pruebas
        caso(f"{nombre}-excepcion", f"El bloque «{nombre}» terminó sin excepción", "sin excepción", f"{type(e).__name__}: {str(e)[:300]}")
        traceback.print_exc()


# ---------- Formato es-MX como el front ----------
def num(x):
    d = Decimal(str(x)).quantize(Decimal("0.1"), rounding=ROUND_HALF_UP)
    s = f"{d:,.1f}"
    return s[:-2] if s.endswith(".0") else s


def miles(x):
    return num(Decimal(str(x)) / 1000)


# Formatos de la versión 2 (defecto 10): cifras y totales sin decimales; un decimal fijo en montos
# individuales menores de 100 miles; una columna con un solo formato
def miles0(x):
    return f"{(Decimal(str(x)) / 1000).quantize(Decimal('1'), rounding=ROUND_HALF_UP):,}"


def miles1(x):
    return f"{(Decimal(str(x)) / 1000).quantize(Decimal('0.1'), rounding=ROUND_HALF_UP):,}"


def igual_num(texto, cifra):
    """El primer número del texto, redondeado a entero, es la cifra (pie con un decimal contra cifra sin decimales)."""
    m = re.search(r"\d{1,3}(?:,\d{3})*(?:\.\d+)?", texto.split(":")[-1])
    return bool(m) and miles0(Decimal(m.group(0).replace(",", "")) * 1000) == cifra


def col_miles(valores):
    return miles1 if any(v is not None and abs(v) < 100000 for v in valores) else miles0


def entero(s):
    return int(str(s).replace(",", "").split()[0])


def dia(iso):
    return None if not iso else (dt.date.fromisoformat(str(iso)[:10]) - dt.date(1970, 1, 1)).days


def dia_mexico(iso):
    """Día de México de una fecha y hora en UTC (México no tiene horario de verano desde 2022: UTC menos 6 horas)."""
    if not iso:
        return None
    s = str(iso)
    if len(s) == 10:
        return dia(s)
    t = dt.datetime.fromisoformat(s.replace("Z", "+00:00")).astimezone(dt.timezone(dt.timedelta(hours=-6)))
    return (t.date() - dt.date(1970, 1, 1)).days


def pct(x):
    """Porcentaje como el front: un decimal sólo si no es entero («5 %», «46.7 %»)."""
    return num(Decimal(str(x)) * 100) + " %"


# ---------- Cuenta independiente desde las listas del servidor simulado ----------
def independiente(L, corte_iso):
    corte = dia(corte_iso)
    et = {e["campos"]["Title"]: e["campos"] for e in L["CatalogoEtapas"]}
    usuarios = {u["id"]: u["campos"]["Title"] for u in L["UsuariosSitio"]}
    cuentas = {c["id"]: c["campos"] for c in L["Cuentas"]}
    dol = lambda m: (m or "Dólares") == "Dólares"
    anual = lambda tipo, m: None if m is None else (m * 12 if tipo == "Mensual recurrente" else m)
    ult, ultc = {}, {}
    for a in L["Actividades"]:
        o, d = a["campos"].get("Oportunidad"), dia(a["campos"].get("Fecha"))
        if d is None or d > corte:
            continue
        if o is not None:
            ult[o] = max(ult.get(o, -10**9), d)
        elif a["campos"].get("Cuenta") is not None:
            ultc[a["campos"]["Cuenta"]] = max(ultc.get(a["campos"]["Cuenta"], -10**9), d)
    # Versión 1.4.0 (C-03): semáforo de seguimiento propio. Último seguimiento = la fecha más reciente entre la última
    # actividad de la oportunidad, la última de su cuenta sin oportunidad y la entrada a la etapa; si no hay, el alta
    # (día de México: UTC menos 6 horas). Verde de 0 a 15 días, amarillo de 16 a 30 y rojo más de 30; el próximo
    # paso vencido ya no cuenta. Sustituye a propósito la regla del libro de la versión 1.3.0
    def seguimiento(o):
        f = o["campos"]
        mejor = None
        for tipo, d in (("actividad", ult.get(o["id"])), ("cuenta", ultc.get(f.get("Cuenta"))), ("etapa", dia(f.get("FechaEntradaEtapa")))):
            if d is not None and d <= corte and (mejor is None or d > mejor[0]):
                mejor = (d, tipo)
        if mejor is None and dia_mexico(o.get("creado")) is not None and dia_mexico(o.get("creado")) <= corte:
            mejor = (dia_mexico(o.get("creado")), "alta")
        return mejor
    def sem(o):
        if not et[o["campos"]["Etapa"]]["EsAbierta"]: return "Cerrado"
        s = seguimiento(o)
        if s is None: return "Rojo"
        d = corte - s[0]
        return "Rojo" if d > 30 else "Amarillo" if d > 15 else "Verde"
    grupo = lambda cid: {"Cliente": "actuales", "Prospecto": "prospectos"}.get((cuentas.get(cid) or {}).get("Relacion"), "aliados")
    ops = [{**o, "abierta": et[o["campos"]["Etapa"]]["EsAbierta"], "sem": sem(o), "seg": seguimiento(o), "grupo": grupo(o["campos"].get("Cuenta")),
            "anual": anual(o["campos"].get("TipoIngreso"), o["campos"].get("HonorarioEsperado")), "dol": dol(o["campos"].get("Moneda"))} for o in L["Oportunidades"]]
    for o in ops:
        p = et[o["campos"]["Etapa"]].get("Probabilidad")
        o["pond"] = None if o["anual"] is None or p is None else o["anual"] * p
    cts = [{**c, "activo": c["campos"]["EstadoContrato"] != "Terminado", "anual": anual(c["campos"].get("TipoIngreso"), c["campos"].get("Honorario")), "dol": dol(c["campos"].get("Moneda"))} for c in L["Contratos"]]
    act = [c for c in cts if c["activo"]]
    rec = sum(c["campos"]["Honorario"] for c in act if c["campos"]["TipoIngreso"] == "Mensual recurrente" and c["dol"])
    una = sum(c["campos"]["Honorario"] for c in act if c["campos"]["TipoIngreso"] != "Mensual recurrente" and c["dol"])
    ab = [o for o in ops if o["abierta"]]
    etapas = sorted(et, key=lambda e: et[e]["Orden"])
    cartera = {}
    for c in act:
        if not c["dol"]: continue
        n = cuentas[c["campos"]["Cuenta"]]["Title"]
        cartera[n] = cartera.get(n, 0) + c["anual"]
    actividad = {}
    for a in L["Actividades"]:
        d = dia(a["campos"]["Fecha"])
        if d is not None and corte - 30 <= d <= corte:
            r = usuarios.get(a["campos"]["Responsable"], "(Sin responsable)")
            actividad[r] = actividad.get(r, 0) + 1
    act_tipo = {}
    for a in L["Actividades"]:
        d = dia(a["campos"]["Fecha"])
        if d is not None and corte - 30 <= d <= corte:
            k = a["campos"].get("TipoActividad") or "(Sin tipo)"
            act_tipo[k] = act_tipo.get(k, 0) + 1
    vencidos = {}
    for o in ab:
        fp = dia(o["campos"].get("FechaProximoPaso"))
        if fp is not None and fp < corte:
            r = usuarios.get(o["campos"]["Responsable"], "(Sin responsable)")
            vencidos[r] = vencidos.get(r, 0) + 1
    plazos = {"vencidos": 0, "0a30": 0, "31a60": 0, "61a90": 0, "mas90": 0}
    for c in act:
        v = dia(c["campos"].get("FechaVencimiento"))
        if v is None: continue
        d = v - corte
        plazos["vencidos" if d < 0 else "0a30" if d <= 30 else "31a60" if d <= 60 else "61a90" if d <= 90 else "mas90"] += 1
    return {
        "cifras": {"activos": num(len(act)), "recurrente": miles0(rec), "unavez": miles0(una), "anualizada": miles0(sum(c["anual"] for c in act if c["dol"])),
                   "abiertas": num(len(ab)), "ponderado": miles0(sum(o["pond"] for o in ab if o["dol"] and o["pond"] is not None))},
        "recurrente_crudo": rec, "unavez_crudo": una, "total_ops": len(ops),
        "por_etapa": {e: sum(1 for o in ops if o["campos"]["Etapa"] == e) for e in etapas},
        "semaforo": {s: sum(1 for o in ops if o["sem"] == s) for s in ("Rojo", "Amarillo", "Verde", "Cerrado")},
        "cartera": cartera, "actividad": actividad, "vencidos": vencidos, "plazos": plazos, "etapas_abiertas": {e for e in et if et[e]["EsAbierta"]}, "usuarios": usuarios,
        # Versión 1.4.0: semáforo de seguimiento, grupos de cliente, resumen del seguimiento, cambios de etapa y meta
        "corte": corte, "ops": {o["id"]: o for o in ops}, "probabilidad": {e: et[e].get("Probabilidad") for e in et},
        "grupos": {g: (sum(1 for o in ab if o["grupo"] == g), sum(o["pond"] for o in ab if o["grupo"] == g and o["dol"] and o["pond"] is not None)) for g in ("actuales", "prospectos", "aliados")},
        "grupos_todas": {g: sum(1 for o in ops if o["grupo"] == g) for g in ("actuales", "prospectos", "aliados")},
        "embudo_grupos": {e: {g: sum(1 for o in ops if o["campos"]["Etapa"] == e and o["grupo"] == g) for g in ("actuales", "prospectos", "aliados")} for e in etapas},
        "act_tipo": act_tipo, "sem_abiertas": {s: sum(1 for o in ab if o["sem"] == s) for s in ("Rojo", "Amarillo", "Verde")},
        "vencidos_grupo": {g: sum(1 for o in ab if o["grupo"] == g and dia(o["campos"].get("FechaProximoPaso")) is not None and dia(o["campos"].get("FechaProximoPaso")) < corte) for g in ("actuales", "prospectos", "aliados")},
        "cambios": sorted(o["id"] for o in ops if dia(o["campos"].get("FechaEntradaEtapa")) is not None and corte - 7 <= dia(o["campos"].get("FechaEntradaEtapa")) <= corte),
        "asegurado": sum(c["anual"] for c in act if c["dol"]), "potencial": sum(o["pond"] for o in ab if o["dol"] and o["pond"] is not None),
        "cartera_no_cliente": sum(1 for c in act if grupo(c["campos"].get("Cuenta")) != "actuales")
    }


# ---------- Ayudas de página ----------
def reposo(pg, ms=0):
    """Espera a que no quede ninguna transición en curso y después el tiempo indicado: desde la versión 1.5.0 el contenido cambia en el
    cuadro siguiente al clic."""
    pg.evaluate("async () => { await window.__mov?.quieto(); window.__mov?.limpiar(); }")
    pg.wait_for_timeout(ms)


def esperar_listo(pg, valor="1", timeout=30000):
    """Con datos y el tablero a la vista, espera también a que estén dibujadas todas sus gráficas (se dibujan en varios turnos)."""
    pg.wait_for_selector(f"body[data-listo='{valor}']", state="attached", timeout=timeout)
    pg.evaluate("""async () => { const t0 = performance.now(), falta = () => !window.__sinMarca && document.body.dataset.listo === '1' && document.querySelector('.view:not([hidden])')?.id === 'v-tablero' && !('graficas' in document.body.dataset);
      while (falta() && performance.now() - t0 < 9000) await new Promise(r => setTimeout(r, 10)); }""")


def como(pg, oid, esperado="1"):
    pg.evaluate("document.body.dataset.listo = 'esperando'")
    pg.select_option("#selRol", oid)
    esperar_listo(pg, esperado)
    reposo(pg, 150)


def lejos(pg):
    ancho = pg.viewport_size["width"]
    pg.mouse.move(ancho - 10, pg.viewport_size["height"] - 10)


def ir(pg, vista):
    # En el teléfono el menú está fuera de la pantalla (desplazado a la izquierda): se navega por la dirección
    if pg.locator(f"#menu-{vista}").is_visible() and pg.eval_on_selector(f"#menu-{vista}", "e => e.getBoundingClientRect().right > 0"):
        pg.click(f"#menu-{vista}")
    else:
        pg.evaluate("v => { location.hash = 'vista=' + v; }", vista)
    pg.wait_for_selector(f"#v-{vista}:not([hidden])", timeout=10000)
    lejos(pg)
    reposo(pg, 250)


def listas(pg):
    return pg.evaluate("window.sistemaComercialDemo.exportarListas()")


def flujo(pg, nombre, cuerpo):
    return pg.evaluate("([n, c]) => window.sistemaComercialDemo.flujo(n, c)", [nombre, cuerpo])


def captura(pg, nombre, completa=False):
    pg.screenshot(path=str(CAP / f"{nombre}.png"), full_page=completa)


def cerrar_panel(pg):
    if pg.locator("#drawer").is_visible():
        pg.click("#drCerrar")
        reposo(pg, 100)


def copia_local(descarga):
    """Copia del archivo descargado; sirve igual si el navegador es el de esta prueba o el que comparte correr_partes.py."""
    destino = Path(tempfile.mkdtemp(prefix="descarga_e2e_")) / descarga.suggested_filename
    descarga.save_as(str(destino))
    return destino


def nueva_pagina(ctx_nav, etiqueta, registrar=True):
    pg = ctx_nav.new_page()
    pg.add_init_script(GRABADORA)
    destino = consola if registrar else provocados
    pg.on("console", lambda m: destino.append({"pagina": etiqueta, "tipo": m.type, "texto": m.text[:400]}) if m.type in ("error", "warning") else None)
    pg.on("pageerror", lambda e: destino.append({"pagina": etiqueta, "tipo": "pageerror", "texto": str(e)[:400]}))
    return pg


def textos_tabla(pg, sel, col=1):
    return {r[0]: r[col] for r in pg.eval_on_selector_all(f"{sel} tbody tr", "rs => rs.map(r => [...r.cells].map(c => c.textContent.trim()))")}


JS_OBJETIVOS = """() => {
  const sel = 'button, a[href], input:not([type=hidden]), select, textarea, summary, [role=tab]';
  const malos = [];
  for (const el of document.querySelectorAll(sel)) {
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height || el.closest('[hidden]') || getComputedStyle(el).visibility === 'hidden') continue;
    if (el.classList.contains('skip') || el.closest('.apexcharts-canvas')) continue;
    let w = r.width, h = r.height;
    if (el.type === 'checkbox') { const l = el.closest('label'); if (l) { const q = l.getBoundingClientRect(); w = q.width; h = q.height; } }
    if (w < 31.5 || h < 31.5) malos.push(`${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}.${String(el.className).split(' ')[0]} ${Math.round(w)}x${Math.round(h)} «${(el.textContent || el.value || '').trim().slice(0, 30)}»`);
  }
  return malos;
}"""
JS_IMPORTES_FUERA = """() => {
  const fuera = [];
  for (const el of document.querySelectorAll('td.r, .bv, .kpi .val, tfoot td, .ren-b .val, [data-total]')) {
    if (el.closest('#regWrap, #board, [hidden], details:not([open])')) continue;
    if (el.tagName === 'TABLE') continue;  // el atributo data-total de una tabla es un conteo, no un importe; sus celdas se revisan una por una
    const r = el.getBoundingClientRect();
    if (!r.width || !el.textContent.trim()) continue;
    if (r.right > innerWidth + 0.5 || r.left < -0.5) fuera.push(`${el.closest('[id]')?.id || ''} «${el.textContent.trim().slice(0, 24)}» ${Math.round(r.left)}-${Math.round(r.right)}`);
  }
  return fuera.slice(0, 6);
}"""


# ---------- Bloques ----------
def b_roles(pg, url):
    pg.goto(url + "index.html")
    esperar_listo(pg)
    caso("A01", "Abre en modo de demostración con la franja de datos inventados", True, "Demostración con datos inventados" in pg.inner_text("#franjaAmbiente"))
    caso("A02", "Seis personas en el selector; la cuenta dueña de los flujos no aparece", (6, 0), (pg.locator("#selRol option").count(), pg.locator("#selRol option[value='demo-oid-propietario-flujos']").count()))
    esperadas = {"demo-oid-registra": VISTAS, "demo-oid-consulta": [v for v in VISTAS if v != "registro"], "demo-oid-administra": VISTAS}
    for oid, vs in esperadas.items():
        como(pg, oid)
        caso(f"A03-{oid}", f"Menú lateral del rol de {oid}", vs, pg.eval_on_selector_all("#menu .sc-item", "t => t.map(x => x.dataset.v)"))
        vacias = []
        for v in vs:
            ir(pg, v)
            if len(pg.inner_text(f"#v-{v}").strip()) < 40:
                vacias.append(v)
        caso(f"A04-{oid}", f"Cada vista de {oid} muestra contenido", [], vacias)
    como(pg, "demo-oid-sin-rol", "sinrol")
    caso("A05", "Sin rol: estado «no tiene un rol» y menú vacío", (True, 0), ("no tiene un rol" in pg.inner_text("#v-estado"), pg.locator("#menu .sc-item").count()))
    captura(pg, "A05_sin_rol_1366_claro")
    como(pg, "demo-oid-registra")


def b_lateral(pg):
    pg.set_viewport_size({"width": 1366, "height": 900})
    ir(pg, "tablero")
    pg.evaluate("document.activeElement && document.activeElement.blur()")
    lejos(pg); reposo(pg, 300)
    ancho = lambda: round(pg.eval_on_selector("#lateral", "e => e.getBoundingClientRect().width"))
    opacidad = lambda: pg.eval_on_selector("#menu .sc-etq", "e => getComputedStyle(e).opacity")
    caso("B01", "Barra lateral plegada: sólo íconos (72 píxeles, etiquetas transparentes)", (72, "0"), (ancho(), opacidad()))
    captura(pg, "B01_lateral_plegada_1366_claro")
    pg.hover("#menu-cuentas"); reposo(pg, 300)
    caso("B02", "Al pasar el puntero se despliega con las etiquetas", (252, "1"), (ancho(), opacidad()))
    captura(pg, "B02_lateral_desplegada_1366_claro")
    pg.click("#btnFijar"); lejos(pg); reposo(pg, 400)
    margen = round(pg.eval_on_selector(".sc-cuerpo", "e => parseFloat(getComputedStyle(e).marginLeft)"))
    caso("B03", "Fijar el menú lo deja abierto y recorre el contenido", (252, 252, "true"), (ancho(), margen, pg.get_attribute("#btnFijar", "aria-pressed")))
    captura(pg, "B03_lateral_fija_1366_claro")
    pg.click("#btnFijar"); lejos(pg); pg.evaluate("document.activeElement && document.activeElement.blur()"); reposo(pg, 400)
    caso("B04", "Plegar el menú lo regresa a íconos", 72, ancho())
    pg.keyboard.press("Tab"); pg.focus("#menu-cuentas"); reposo(pg, 300)
    caso("B05", "Con el teclado (foco en el menú) también se despliega", 252, ancho())
    pg.evaluate("document.activeElement.blur()")
    pg.set_viewport_size({"width": 390, "height": 844}); reposo(pg, 400)
    oculta = pg.eval_on_selector("#lateral", "e => e.getBoundingClientRect().right <= 0")
    pg.click("#btnMenu"); reposo(pg, 350)
    visible = pg.eval_on_selector("#lateral", "e => e.getBoundingClientRect().left >= 0")
    captura(pg, "B06_menu_movil_390_claro")
    try:
        # Se toca el velo a la derecha del menú abierto (en el centro lo cubre el propio menú)
        pg.click("#velo", position={"x": 375, "y": 600}); reposo(pg, 350)
        caso("B06", "En el teléfono el menú está oculto, se abre con el botón y se cierra al tocar fuera", (True, True, True), (oculta, visible, pg.eval_on_selector("#lateral", "e => e.getBoundingClientRect().right <= 0")))
    finally:
        pg.set_viewport_size({"width": 1366, "height": 900}); reposo(pg, 300)


def b_cuadre(pg):
    como(pg, "demo-oid-registra")
    ir(pg, "tablero")
    L = listas(pg)
    X = independiente(L, pg.evaluate("window.sistemaComercialDemo.corte()"))
    for k, v in X["cifras"].items():
        caso(f"C01-{k}", f"Texto visible de la cifra «{k}» contra la cuenta independiente", v, pg.inner_text(f"#kpis .kpi[data-kpi='{k}'] .val"))
    emb = textos_tabla(pg, "#d-embudo")
    caso("C02", "Tabla de datos del embudo: oportunidades por etapa", {e: num(n) for e, n in X["por_etapa"].items()}, emb)
    etiquetas = sorted(int(t) for t in pg.eval_on_selector_all("#g-embudo .apexcharts-datalabel, #g-embudo .apexcharts-data-labels text", "ts => ts.map(t => t.textContent.trim()).filter(Boolean)") if t.isdigit())
    caso("C03", "Etiquetas visibles de las barras del embudo (texto en la gráfica)", sorted(n for n in X["por_etapa"].values() if n), etiquetas)
    caso("C04", "Tabla de datos del semáforo", {s: num(n) for s, n in X["semaforo"].items()}, textos_tabla(pg, "#d-semaforo"))
    cart = textos_tabla(pg, "#d-cartera", 3)
    diez = sorted(X["cartera"].items(), key=lambda x: -x[1])[:10]
    caso("C05", "Cartera por cliente: cada cliente contra la cuenta independiente (monto de una cuenta: un decimal fijo)", {k: miles1(v) for k, v in diez}, cart)
    caso("C06", "Suma de la cartera por cliente igual a la cifra «Cartera anualizada»", X["cifras"]["anualizada"], miles0(sum(X["cartera"].values())))
    conc = pg.eval_on_selector_all("#d-concentracion tbody tr", "rs => rs.map(r => r.cells[2].textContent.trim())")
    anual_crudo = sum(X["cartera"].values()) / 1000
    caso("C07", "Concentración: la suma de sus partes es la cartera anualizada (diferencia menor que el redondeo)", True, abs(float(sum(Decimal(x.replace(",", "")) for x in conc)) - anual_crudo) <= 0.05 * len(conc) + 1e-9)
    caso("C08", "Actividad por responsable (últimos 30 días)", {k: num(v) for k, v in X["actividad"].items()}, textos_tabla(pg, "#d-actividad"))
    caso("C09", "Próximos pasos vencidos por responsable", {k: num(v) for k, v in X["vencidos"].items()}, textos_tabla(pg, "#d-vencidos"))
    ren = pg.eval_on_selector_all("#d-renovaciones tbody tr", "rs => rs.map(r => r.cells[1].textContent.trim())")
    caso("C10", "Renovaciones de los próximos 12 meses: 12 meses y contratos con vencimiento en ese plazo", 12, len(ren))
    # Los filtros afectan todas las gráficas
    responsable = sorted(X["usuarios"][u] for u in {o["campos"]["Responsable"] for o in L["Oportunidades"]})[0]
    pg.select_option("select[data-f='responsable']", responsable); reposo(pg, 400)
    esperado = {e: num(sum(1 for o in L["Oportunidades"] if o["campos"]["Etapa"] == e and X["usuarios"][o["campos"]["Responsable"]] == responsable)) for e in X["por_etapa"]}
    caso("C11", f"El filtro de responsable cambia el embudo de la gráfica ({responsable})", esperado, textos_tabla(pg, "#d-embudo"))
    caso("C12", "El filtro también cambia la cifra de oportunidades abiertas", num(sum(1 for o in L["Oportunidades"] if o["campos"]["Etapa"] in X["etapas_abiertas"] and X["usuarios"][o["campos"]["Responsable"]] == responsable)), pg.inner_text("#kpis .kpi[data-kpi='abiertas'] .val"))
    pg.click("#btnQuitar"); reposo(pg, 300)
    # Ficha de una cifra
    pg.click("#kpis .kpi[data-kpi='ponderado']"); pg.wait_for_selector("#drTot")
    caso("C13", "La cifra «Pipeline ponderado» abre su detalle con el mismo total", (X["cifras"]["abiertas"], X["cifras"]["ponderado"]), tuple(pg.locator("#drTot b").all_inner_texts()))
    captura(pg, "C13_ficha_cifra_1366_claro")
    cerrar_panel(pg)
    # Clic en una barra del embudo filtra
    pg.locator("#g-embudo .apexcharts-bar-area").first.click(); reposo(pg, 400)
    caso("C14", "Pulsar una barra del embudo filtra todo el tablero por esa etapa", list(X["por_etapa"])[0], pg.eval_on_selector("select[data-f='etapa']", "s => s.value"))
    pg.click("#btnQuitar"); reposo(pg, 300)
    return X


JS_TEXTOS_GRAFICAS = """() => {
  const t = (g, sel) => [...document.querySelectorAll(`#g-${g} ${sel}`)].map(x => x.textContent.trim()).filter(Boolean);
  const exacta = (g, clase) => [...document.querySelectorAll(`#g-${g} text`)].filter(x => (x.getAttribute('class') || '').trim() === clase).map(x => x.textContent.trim()).filter(Boolean);
  const cortadas = [...document.querySelectorAll('.grafica .apexcharts-yaxis-label, .grafica .apexcharts-xaxis-label')].map(x => x.textContent.trim()).filter(x => /(\\.\\.\\.|…)$/.test(x));
  return {
    embudo: t('embudo', 'text.apexcharts-datalabel'),
    semaforo: t('semaforo', '.apexcharts-pie-label'), semaforoTotal: t('semaforo', '.apexcharts-datalabel-value'),
    cartera: exacta('cartera', 'apexcharts-text'),
    concentracion: t('concentracion', '.apexcharts-pie-label'), concentracionTotal: t('concentracion', '.apexcharts-datalabel-value'), concentracionLeyenda: t('concentracion', '.apexcharts-legend-text'),
    renovaciones: t('renovaciones', 'text.apexcharts-datalabel'),
    vencidos: t('vencidos', 'text.apexcharts-datalabel'), actividad: t('actividad', 'text.apexcharts-datalabel'),
    cortadas
  };
}"""


def r1(x):
    """Redondeo a un decimal como el `toFixed(1)` de las series de las gráficas."""
    return Decimal(str(x)).quantize(Decimal("0.1"), rounding=ROUND_HALF_UP)


def b_graficas(pg, X):
    """Lee el TEXTO visible de cada barra, sector y total de las siete gráficas y lo compara con la cuenta independiente."""
    como(pg, "demo-oid-registra")
    ir(pg, "tablero")
    reposo(pg, 500)
    L = listas(pg)
    corte = dia(pg.evaluate("window.sistemaComercialDemo.corte()"))
    T = pg.evaluate(JS_TEXTOS_GRAFICAS)
    orden = lambda xs: sorted(xs, key=lambda s: (Decimal(s.replace(",", "").replace(" %", "")), s))
    caso("T01", "Texto de las barras del embudo: oportunidades por etapa (sin ceros)", orden([num(n) for n in X["por_etapa"].values() if n]), orden(T["embudo"]))
    caso("T02", "Texto de los sectores del semáforo y su total al centro", (orden([num(n) for n in X["semaforo"].values() if n]), [num(X["total_ops"])]), (orden(T["semaforo"]), T["semaforoTotal"]))
    cuentas = {c["id"]: c["campos"]["Title"] for c in L["Cuentas"]}
    partes = {}
    for c in L["Contratos"]:
        f = c["campos"]
        if f["EstadoContrato"] == "Terminado" or (f.get("Moneda") or "Dólares") != "Dólares" or f.get("Honorario") is None:
            continue
        p = partes.setdefault(cuentas[f["Cuenta"]], [0, 0])
        p[0 if f["TipoIngreso"] == "Mensual recurrente" else 1] += f["Honorario"]
    mayores = sorted(partes.items(), key=lambda x: -(x[1][0] * 12 + x[1][1]))[:10]
    caso("T03", "Texto del total de cada barra de la cartera por cliente (recurrente por 12 más una sola vez)", orden([miles0((r1(m * 12 / 1000) + r1(u / 1000)) * 1000) for _, (m, u) in mayores]), orden(T["cartera"]))
    anuales = sorted((m * 12 + u for m, u in partes.values()), reverse=True)
    total = sum(anuales)
    serie = [r1(a / 1000) for a in anuales[:5]] + ([r1(sum(anuales[5:]) / 1000)] if sum(anuales[5:]) > 0 else [])
    pct = [Decimal(a) * 100 / Decimal(total) for a in anuales[:5]] + ([Decimal(sum(anuales[5:])) * 100 / Decimal(total)] if sum(anuales[5:]) > 0 else [])
    leyenda = sorted(re.sub(r"^.*: ", "", x) for x in T["concentracionLeyenda"])
    caso("T04", "Concentración (N8): sin etiquetas en el anillo; porcentajes con un decimal fijo en la leyenda y total al centro", ([], sorted(f"{x.quantize(Decimal('0.1'), rounding=ROUND_HALF_UP)} %" for x in pct), [miles0(total)]),
         (T["concentracion"], leyenda, T["concentracionTotal"]))
    d0 = dt.date(1970, 1, 1) + dt.timedelta(days=corte)
    meses = [(d0.year + (d0.month - 1 + i) // 12, (d0.month - 1 + i) % 12 + 1) for i in range(12)]
    porMes = {m: [0, 0] for m in meses}
    for c in L["Contratos"]:
        f = c["campos"]
        if f["EstadoContrato"] == "Terminado" or not f.get("FechaVencimiento"):
            continue
        k = (int(str(f["FechaVencimiento"])[:4]), int(str(f["FechaVencimiento"])[5:7]))
        if k in porMes:
            porMes[k][0] += 1
            if (f.get("Moneda") or "Dólares") == "Dólares" and f.get("Honorario") is not None:
                porMes[k][1] += f["Honorario"] * 12 if f["TipoIngreso"] == "Mensual recurrente" else f["Honorario"]
    caso("T05", "Texto de las columnas de renovaciones: cartera anualizada que vence cada mes con contratos", orden([miles0(a) for n, a in porMes.values() if n]), orden(T["renovaciones"]))
    caso("T06", "Texto de las barras de próximos pasos vencidos por responsable", orden([num(v) for v in X["vencidos"].values()]), orden(T["vencidos"]))
    caso("T07", "Texto de las barras de actividad por responsable (últimos 30 días)", orden([num(v) for v in X["actividad"].values()]), orden(T["actividad"]))
    caso("T08", "Ningún nombre de eje queda cortado con puntos suspensivos", [], T["cortadas"])


JS_ABREVIATURAS = """() => {
  const patrones = [
    [/\\b(ene|feb|mar|abr|may|jun|jul|ago|sep|sept|oct|nov|dic)\\.?\\s+(de\\s+)?\\d{2,4}\\b/i, 'mes abreviado'],
    [/\\b\\d{1,2}\\s+(ene|feb|mar|abr|may|jun|jul|ago|sep|sept|oct|nov|dic)\\b/i, 'mes abreviado'],
    [/\\b(Jan|Feb|Apr|Aug|Oct|Nov|Dec)\\b/, 'mes en inglés'],
    [/\\b(USD|MXN|COP|EUR|MDD|MDP)\\b/, 'moneda abreviada'],
    [/\\d\\s?(K|k|M)\\b/, 'miles o millones abreviados'],
    [/\\b(ID|Id|PDF|KPI|CRM|N\\/A|n\\/a|OK)\\b/, 'sigla propia'],
    [/(^|[\\s(])(No|Núm|núm|Num|num|aprox|etc|pág|Tel|tel|Sr|Sra|Lic|Ing|hrs|seg|máx|mín|prom|tot|cant|Prob|prob|Resp|resp)\\./, 'abreviatura con punto'],
    [/\\b[ap]\\.\\s?m\\./, 'a. m. o p. m.'],
    [/\\bvs\\.?(\\s|$)/i, 'vs'],
  ];
  const raiz = [document.querySelector('header'), document.querySelector('#lateral'), document.querySelector('.view:not([hidden])'), document.querySelector('#filtros')].filter(Boolean);
  const hallazgos = [];
  for (const r of raiz) {
    const w = document.createTreeWalker(r, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = w.nextNode())) {
      const el = n.parentElement;
      if (!el || el.closest('[data-capturado], .texto-capturado, .apexcharts-tooltip, script, style')) continue;
      const texto = n.textContent.replace(/Microsoft Entra ID|Entra ID/g, '');
      for (const [re, tipo] of patrones) { const m = texto.match(re); if (m) hallazgos.push(`${tipo}: «${texto.trim().slice(0, 60)}»`); }
    }
    for (const el of r.querySelectorAll('[aria-label], [title], [placeholder]')) {
      if (el.closest('[data-capturado]')) continue;
      for (const a of ['aria-label', 'title', 'placeholder']) {
        const texto = (el.getAttribute(a) || '').replace(/Microsoft Entra ID|Entra ID/g, '');
        for (const [re, tipo] of patrones) if (re.test(texto)) hallazgos.push(`${tipo} en ${a}: «${texto.slice(0, 60)}»`);
      }
    }
  }
  return [...new Set(hallazgos)].slice(0, 12);
}"""


def b_abreviaturas(pg):
    """Lenguaje: ningún texto propio (visible, nombre accesible, título o ejemplo) con meses abreviados, siglas propias ni abreviaturas."""
    hallazgos = {}
    for oid in ("demo-oid-registra", "demo-oid-administra"):
        como(pg, oid)
        for v in VISTAS:
            ir(pg, v)
            for sel in ("details.datos-grafica", "details"):
                for d in pg.locator(f"#v-{v} {sel}:not([open]) summary").all()[:12]:
                    try:
                        d.click(timeout=1000)
                    except Exception:
                        pass
            h = pg.evaluate(JS_ABREVIATURAS)
            if h:
                hallazgos[f"{oid}/{v}"] = h
    caso("U01", "Sin abreviaturas propias en ninguna vista (textos, nombres accesibles, títulos y ejemplos de los campos)", {}, hallazgos)


def b_cruce(pg, X):
    como(pg, "demo-oid-registra")
    ir(pg, "tablero")
    k = {x: pg.inner_text(f"#kpis .kpi[data-kpi='{x}'] .val") for x in ("activos", "recurrente", "unavez", "anualizada", "abiertas", "ponderado")}
    crudo = {x: float(pg.get_attribute(f"#kpis .kpi[data-kpi='{x}']", "data-valor")) for x in ("recurrente", "unavez")}
    ir(pg, "oportunidades")
    pie = lambda g, col: pg.inner_text(f"#e-tabla tfoot tr[data-grupo='{g}'] td:nth-child({col})")
    emb = {"abiertas": pie("abiertas", 2), "ponderado": pie("abiertas", 5), "total": pie("total", 2), "cartera_n": pie("cartera", 2), "cartera": pie("cartera", 4)}
    pg.click("#sub-tablero"); reposo(pg, 500)
    cols = pg.eval_on_selector_all(".col", "cs => cs.map(c => [c.dataset.etapa, Number(c.dataset.n)])")
    tablero_abiertas = sum(n for e, n in cols if e in X["etapas_abiertas"])
    ir(pg, "cuentas")
    mensual = sum(float(a.get_attribute("data-mensual")) for a in pg.locator("#cuentas .acc").all())
    unavez = sum(float(a.get_attribute("data-unavez")) for a in pg.locator("#cuentas .acc").all())
    textos_mes = pg.locator("#cuentas .acc-mensual").all_inner_texts()
    ir(pg, "renovaciones")
    plazos = sum(entero(x) for x in pg.locator("#ren .ren-b .val").all_inner_texts())
    ir(pg, "registros")
    reg_n = int(pg.get_attribute("#tabla", "data-n"))
    ir(pg, "reporte")
    rep = {x: pg.inner_text(f"#repKpis .kpi[data-kpi='{x}'] .val") for x in ("activos", "abiertas", "ponderado", "anualizada")}
    cruces = [
        ("X01", "Oportunidades abiertas: tablero general, pie del embudo, columnas abiertas del tablero por etapa y reporte", [k["abiertas"]] * 4, [k["abiertas"], emb["abiertas"], num(tablero_abiertas), rep["abiertas"]]),
        ("X02", "Pipeline ponderado: tablero general, pie del embudo y reporte", [k["ponderado"]] * 3, [k["ponderado"], emb["ponderado"], rep["ponderado"]]),
        ("X03", "Total de oportunidades: pie del embudo, tablero por etapa y registros", [num(X["total_ops"])] * 3, [emb["total"], num(sum(n for _, n in cols)), num(reg_n)]),
        ("X04", "Contratos activos: tablero general, pie del embudo, plazos de renovación y reporte", [k["activos"]] * 4, [k["activos"], emb["cartera_n"], num(plazos), rep["activos"]]),
        ("X05", "Cartera anualizada: tablero general, pie del embudo y reporte", [k["anualizada"]] * 3, [k["anualizada"], emb["cartera"], rep["anualizada"]]),
        ("X06", "Ingreso mensual de Cuentas (sólo recurrente) igual al del tablero general (cuarta auditoría, N8)", crudo["recurrente"], mensual),
        ("X07", "De una sola vez o porcentaje en Cuentas igual al del tablero general (N8)", crudo["unavez"], unavez),
        ("X08", "La suma de los textos «al mes» visibles en Cuentas es el ingreso recurrente", k["recurrente"], num(sum(Decimal(x.split()[0].replace(",", "")) for x in textos_mes))),
    ]
    for c in cruces:
        caso(*c)
    (Path(CAP).parent / "cruce_cifras.json").write_text(json.dumps([{"caso": a, "descripcion": b, "esperado": e, "obtenido": o} for a, b, e, o in cruces], ensure_ascii=False, indent=2), encoding="utf-8")


def b_formulario(pg):
    como(pg, "demo-oid-registra")
    ir(pg, "registro")
    L = listas(pg)
    cuenta = next(c for c in L["Cuentas"] if sum(1 for k in L["Contactos"] if k["campos"]["Cuenta"] == c["id"]) >= 2)
    pg.fill("#f-Title", "Oportunidad del recorrido de punta a punta")
    pg.select_option("#f-Cuenta", str(cuenta["id"]))
    reposo(pg, 150)
    n_contactos = pg.locator("#f-ContactoPrincipal option").count() - 1
    caso("D01", "Al elegir la cuenta, el contacto principal sólo ofrece los de esa cuenta", sum(1 for k in L["Contactos"] if k["campos"]["Cuenta"] == cuenta["id"]), n_contactos)
    pg.select_option("#f-Etapa", "Cerrado perdido"); reposo(pg, 150)
    caso("D02", "«Cerrado perdido» muestra y exige el motivo y oculta el próximo paso", (True, True, False), (pg.locator("[data-campo='MotivoPerdida']").is_visible(), pg.locator("[data-campo='MotivoPerdida'] .req").is_visible(), pg.locator("[data-campo='ProximoPaso']").is_visible()))
    pg.select_option("#f-Etapa", "Propuesta enviada"); reposo(pg, 150)
    exigidos = all(pg.locator(f"[data-campo='{c}'] .req").is_visible() for c in ("HonorarioEsperado", "TipoIngreso", "FechaEsperadaCierre", "ProximoPaso", "FechaProximoPaso"))
    caso("D03", "«Propuesta enviada» exige honorario, tipo de ingreso, fecha esperada y próximo paso con fecha, y lo explica", (True, False, True), (exigidos, pg.locator("[data-campo='MotivoPerdida']").is_visible(), "honorario esperado de era" in pg.inner_text("#formCriterio").lower()))
    # Defecto 2: se lee el TEXTO visible del criterio en las tres etapas que exigen el honorario
    textos = {}
    for etapa in ("Propuesta enviada", "Negociación", "Cerrado ganado"):
        pg.select_option("#f-Etapa", etapa); reposo(pg, 150)
        textos[etapa] = pg.inner_text("#formCriterio")
    caso("D03b", "Defecto 2: el criterio visible dice «honorario esperado de ERA» en Propuesta enviada, Negociación y Cerrado ganado, sin «era» en minúsculas ni «SharePoint»",
         {e: (True, False, False) for e in textos}, {e: ("honorario esperado de ERA" in x, bool(re.search(r"\bera\b", x)), "SharePoint" in x) for e, x in textos.items()})
    pg.select_option("#f-Etapa", "Propuesta enviada"); reposo(pg, 150)
    servicio = next(s for s in L["CatalogoServicios"] if s["campos"].get("TipoIngresoHabitual") == "Mensual recurrente")
    pg.select_option("#f-Servicio", str(servicio["id"])); reposo(pg, 150)
    caso("D04", "El servicio sugiere su tipo de ingreso habitual", ("Mensual recurrente", True), (pg.eval_on_selector("#f-TipoIngreso", "s => s.value"), "Sugerido por el servicio" in pg.inner_text("#sugerenciaTipo")))
    pg.fill("#f-HonorarioEsperado", "30000"); reposo(pg, 150)
    caso("D05", "Monto completo con su equivalente en miles y cálculos en vivo (probabilidad, anualizado por 12 y ponderado)", ("Equivale a 30.0 miles", "50 %", "360.0 miles", "180.0 miles"),
         (pg.inner_text("#m-HonorarioEsperado"), pg.inner_text("#calcProbabilidad"), pg.inner_text("#calcAnualizado"), pg.inner_text("#calcPonderado")))
    pg.select_option("#f-TipoIngreso", "Una sola vez"); reposo(pg, 150)
    caso("D06", "Con «Una sola vez» el anualizado es el mismo monto (un decimal fijo por ser menor de 100 miles)", "30.0 miles", pg.inner_text("#calcAnualizado"))
    pg.select_option("#f-TipoIngreso", "Mensual recurrente")
    pg.click("#btnRevisar"); reposo(pg, 200)
    caso("D07", "Revisar sin los datos que exige la etapa: resumen de errores y mensajes por campo", (True, "La etapa «Propuesta enviada» lo exige."), (pg.locator("#resumenErrores").is_visible(), pg.inner_text("#msg-FechaEsperadaCierre")))
    captura(pg, "D07_formulario_validacion_1366_claro", completa=True)
    pg.fill("#f-FechaEsperadaCierre", "2027-02-26")
    pg.fill("#f-ProximoPaso", "Presentar la propuesta al comité")
    pg.fill("#f-FechaProximoPaso", "2026-12-10")
    pg.click("#btnRevisar"); pg.wait_for_selector("#confirmacion")
    caso("D08", "Confirmación antes de guardar con los datos capturados", (True, True), (pg.locator("#btnConfirmar").is_visible(), "30.0 miles (30,000 en unidades completas)" in pg.inner_text("#tablaConfirmacion")))
    captura(pg, "D08_confirmacion_1366_claro")
    pg.click("#btnConfirmar"); pg.wait_for_selector("#acuse", timeout=20000)
    ident = pg.inner_text("#acuseIdentificador")
    id_nuevo = int(pg.get_attribute("#acuse", "data-id"))
    caso("D09", "Acuse con el identificador asignado, versión y movimiento en la bitácora", (f"OP-{id_nuevo:03d}", True), (ident, pg.inner_text("#acuseMovimiento") == f"Oportunidades-{id_nuevo}-1.0"))
    captura(pg, "D09_acuse_1366_claro")
    L2 = listas(pg)
    op = next(o for o in L2["Oportunidades"] if o["id"] == id_nuevo)
    mov = next(m for m in L2["Movimientos"] if m["campos"]["Title"] == f"Oportunidades-{id_nuevo}-1.0")
    caso("D10", "Se guardó en unidades completas, por el dueño del flujo, con la identidad de quien llamó y su movimiento", (30000, "demo-oid-propietario-flujos", "demo-oid-registra", "demo-oid-registra", "Crear"),
         (op["campos"]["HonorarioEsperado"], op["creadoPorOid"], op["campos"]["RegistradoPorOid"], mov["campos"]["RealizadoPorOid"], mov["campos"]["Accion"]))
    # Contacto con correo inválido: la validación de la columna se muestra en vivo
    # Se espera el formulario de esa lista y no un campo: «Nombre» también está en el que estaba abierto, y en una máquina lenta se llenaba el viejo
    pg.click("button[data-tipo='Contactos']"); pg.wait_for_selector("#formRegistro[data-lista='Contactos']")
    pg.fill("#f-Correo", "sin arroba"); reposo(pg, 150)
    caso("D11", "El correo sin «@» se marca en vivo con la misma fórmula del esquema", "El correo necesita «@».", pg.inner_text("#msg-Correo"))
    aviso = pg.inner_text("#avisoPrivacidad") if pg.locator("#avisoPrivacidad").count() else ""
    caso("D12", "R15: el formulario de Contactos muestra el aviso de privacidad con la finalidad y quién ve los datos", (True, True, True),
         (aviso.startswith("Aviso de privacidad."), "relación comercial de ERA" in aviso, "no quienes sólo consultan" in aviso))
    captura(pg, "D12_aviso_privacidad_1366_claro")
    caso("D13", "R21: Registra no tiene los catálogos entre los tipos de registro", (5, 0), (pg.locator(".form-tipos button").count(), pg.locator(".form-tipos button[data-tipo^='Catalogo']").count()))
    return id_nuevo


def b_edicion_conflicto(pg, id_op):
    como(pg, "demo-oid-registra")
    ir(pg, "registros")
    pg.locator("#tabla tbody .row-link", has_text=f"OP-{id_op:03d}").first.click()
    pg.wait_for_selector("#drawer:not([hidden])")
    pg.click("#drCuerpo button:has-text('Editar oportunidad')")
    pg.wait_for_selector("#formRegistro")
    L = listas(pg)
    op = next(o for o in L["Oportunidades"] if o["id"] == id_op)
    otro = flujo(pg, "RC_Guardar", {"lista": "Oportunidades", "accion": "actualizar", "id": id_op, "etag": op["version"].split(".")[0], "campos": {"Competidor": "Cambio de otra sesión"}})
    caso("E01", "Otra sesión guarda primero con la etiqueta vigente", 200, otro["estado"])
    pg.fill("#f-ProximoPaso", "Enviar la propuesta ajustada")
    pg.click("#btnRevisar"); pg.wait_for_selector("#confirmacion")
    caso("E02", "La confirmación muestra el antes y el ahora del campo cambiado", True, "Enviar la propuesta ajustada" in pg.inner_text("#tablaConfirmacion") and "Presentar la propuesta al comité" in pg.inner_text("#tablaConfirmacion"))
    pg.click("#btnConfirmar"); pg.wait_for_selector("#errorFlujo", timeout=20000)
    caso("E03", "Con la versión vieja el flujo responde 409 y la interfaz ofrece la versión vigente", ("409", True, 1), (pg.get_attribute("#errorFlujo", "data-estado"), "Alguien más modificó" in pg.inner_text("#errorFlujo"), pg.locator("#btnVersionVigente").count()))
    captura(pg, "E03_conflicto_1366_claro")
    pg.click("#btnVersionVigente"); pg.wait_for_selector("#errorFlujo", state="detached"); pg.wait_for_selector("#formRegistro")
    pg.fill("#f-ProximoPaso", "Enviar la propuesta ajustada")
    pg.click("#btnRevisar"); pg.wait_for_selector("#confirmacion"); pg.click("#btnConfirmar"); pg.wait_for_selector("#acuse", timeout=20000)
    caso("E04", "Con la versión vigente se guarda la versión 3.0", "3.0", pg.get_attribute("#acuse", "data-version"))


def b_rechazos(pg):
    como(pg, "demo-oid-consulta")
    caso("F01", "Consulta no tiene «Nuevo registro» en el menú", 0, pg.locator("#menu-registro").count())
    r = flujo(pg, "RC_Guardar", {"lista": "Cuentas", "accion": "crear", "campos": {"Title": "Intento"}})
    caso("F02", "Consulta llama a RC_Guardar manipulando la página: 403 «noAutorizado» de la guardia del flujo", (403, "noAutorizado"), (r["estado"], r["cuerpo"].get("codigo")))
    r = flujo(pg, "RC_ConsultarContactos", {})
    caso("F03", "Consulta pide los contactos: 403", 403, r["estado"])
    ir(pg, "cuentas")
    L = listas(pg)
    caso("F04", "Consulta no ve ningún nombre de contacto en Cuentas", [], [k["campos"]["Title"] for k in L["Contactos"] if k["campos"]["Title"] in pg.inner_text("#v-cuentas")])
    ir(pg, "registros")
    caso("F05", "Consulta no puede elegir Contactos en Registros", 0, pg.locator("#selLista option[value='Contactos']").count())
    pg.locator("#tabla tbody .row-link").first.click(); pg.wait_for_selector("#drawer:not([hidden])")
    caso("F06", "Las fichas no ofrecen editar a Consulta", 0, pg.locator("#drCuerpo button", has_text="Editar").count())
    cerrar_panel(pg)
    como(pg, "demo-oid-registra")
    cuenta = L["Cuentas"][0]["id"]
    r = flujo(pg, "RC_Guardar", {"lista": "Oportunidades", "accion": "crear", "campos": {"Title": "P", "CuentaId": cuenta, "ResponsableId": 11, "Etapa": "Negociación", "ProximoPaso": "x", "FechaProximoPaso": "2026-12-05"}})
    caso("F07", "RC_Guardar rechaza «Negociación» sin los datos de la etapa: 400 de la validación de la lista", (400, "validacion"), (r["estado"], r["cuerpo"]["codigo"]))
    r = flujo(pg, "RC_Guardar", {"lista": "Movimientos", "accion": "crear", "campos": {}})
    caso("F08", "RC_Guardar no escribe en Movimientos: 400 lista no permitida", (400, "listaNoPermitida"), (r["estado"], r["cuerpo"]["codigo"]))
    r = flujo(pg, "RC_Guardar", {"lista": "Cuentas", "accion": "crear", "campos": {"Title": "Suplantación", "RegistradoPorOid": "otra-persona"}})
    caso("F09", "Nadie puede escribir la identidad de quien registra: 400 columna no permitida", (400, "columnaNoPermitida"), (r["estado"], r["cuerpo"]["codigo"]))
    op = L["Oportunidades"][0]
    r = flujo(pg, "RC_Guardar", {"lista": "Oportunidades", "accion": "actualizar", "id": op["id"], "etag": "999", "campos": {"Prioridad": "Alta"}})
    caso("F10", "RC_Guardar con etiqueta que no coincide: 409", (409, "conflicto"), (r["estado"], r["cuerpo"]["codigo"]))
    r = pg.evaluate("() => window.sistemaComercialDemo.graphDirecto('POST', '/sites/{sitio}/lists/Oportunidades/items', { fields: { Title: 'Directo' } })")
    caso("F11", "Escribir directo en SharePoint por Graph, sin el flujo: acceso denegado", (403, "accessDenied"), (r["estado"], r["cuerpo"]["error"]["code"]))
    r = pg.evaluate("() => window.sistemaComercialDemo.graphDirecto('DELETE', '/sites/{sitio}/lists/Movimientos/items/1')")
    caso("F12", "Borrar un movimiento de la bitácora directo en SharePoint: acceso denegado", 403, r["estado"])


def b_descargas(pg, ctx_nav):
    # Decisión 15: Consulta sólo visualiza
    como(pg, "demo-oid-consulta")
    ir(pg, "registros")
    r = flujo(pg, "RC_RegistrarDescarga", {"lista": "Oportunidades", "formato": "csv", "filas": 1})
    caso("G10", "Decisión 15: Consulta ve Registros sin botones de descarga y el flujo de descargas la rechaza con 403", (0, 0, "1", 403),
         (pg.locator("#btnCsv").count(), pg.locator("#btnExcel").count(), pg.get_attribute("#notaClase", "data-sin-descarga"), r["estado"]))
    como(pg, "demo-oid-registra")
    ir(pg, "registros")
    n = int(pg.get_attribute("#tabla", "data-n"))
    with pg.expect_download() as d:
        pg.click("#btnCsv")
    texto = Path(copia_local(d.value)).read_text(encoding="utf-8-sig")
    filas = [l for l in texto.splitlines() if l.strip()]
    pg.wait_for_selector("#mensajeDescarga")
    caso("G01", "Descarga CSV de lo filtrado: títulos en la primera línea, una fila por registro y la marca al final (defecto 14)", (True, n), (filas[0].startswith("Identificador,Cuenta"), len(filas) - 2))
    mov = [m for m in listas(pg)["Movimientos"] if m["campos"]["Accion"] == "Descargar"]
    caso("G02", "La descarga quedó en Movimientos con la identidad de Registra", (1, "demo-oid-registra", n), (len(mov), mov[-1]["campos"]["RealizadoPorOid"] if mov else None, json.loads(mov[-1]["campos"]["CamposCambiados"])["filas"] if mov else None))
    marca = filas[-1]
    det = json.loads(mov[-1]["campos"]["CamposCambiados"]) if mov else {}
    caso("G05", "R13: la última línea del CSV es la marca de origen (leyenda, persona, fecha y hora de 24 horas sin «p. m.» ni punto doble, filtros, versión y movimiento)", (True, True, True, True, True, True, False),
         (marca.startswith('"Copia no controlada.'), "Descargó: Registra de demostración (registra@example.com)" in marca, bool(re.search(r"Fecha y hora: \d{1,2} de \w+ de \d{4} a las \d{2}:\d{2}:\d{2}\.", marca)), "Filtros: Ninguno" in marca,
          f"versión {VERSION_APP}" in marca, mov[-1]["campos"]["Title"] in marca if mov else False, bool(re.search(r"\.\.|[ap]\.\s?m\.", marca))))
    caso("G06", "R13: el nombre del archivo lleva fecha y hora y versión, y es el que quedó en la bitácora", (True, True),
         (bool(re.fullmatch(r"Sistema_comercial_Oportunidades_\d{4}-\d{2}-\d{2}_\d{6}_v" + re.escape(VERSION_APP) + r"\.csv", d.value.suggested_filename)), det.get("archivo") == d.value.suggested_filename))
    caso("G07", "R06: la descarga de Registra incluye la columna personal «Última escritura por» y lo dice en pantalla", (True, "0", "comercial confidencial"),
         ("Última escritura por" in filas[0], pg.get_attribute("#notaClase", "data-omitidas"), pg.get_attribute("#notaClase", "data-clase")))
    pg.select_option("select[data-f='etapa']", "Negociación"); reposo(pg, 300)
    caso("G11", "Defecto 4: al cambiar un filtro desaparece el mensaje de la descarga anterior", 0, pg.locator("#mensajeDescarga").count())
    n2 = int(pg.get_attribute("#tabla", "data-n"))
    with pg.expect_download() as d2:
        pg.click("#btnExcel")
    contenido = Path(copia_local(d2.value)).read_bytes()
    caso("G03", "Descarga a Excel (archivo xlsx) de lo filtrado y registrada", (True, True), (contenido[:2] == b"PK", d2.value.suggested_filename.endswith(".xlsx")))
    with zipfile.ZipFile(Path(copia_local(d2.value))) as z:
        libro_xml = z.read("xl/workbook.xml").decode("utf-8")
        hojas = re.findall(r'<sheet [^>]*name="([^"]+)"', libro_xml)
        xmls = {n: z.read(n).decode("utf-8") for n in z.namelist() if n.endswith(".xml")}
    hoja1 = xmls.get("xl/worksheets/sheet1.xml", "")
    todo = " ".join(xmls.values())
    caso("G08", "R13: en Excel la hoja de datos empieza con la marca de origen y la hoja «Origen» la detalla", (["Oportunidades", "Origen"], True, True, True),
         (hojas, "Copia no controlada" in hoja1, "Registra de demostración" in todo, "Etapa: Negociación" in todo))
    mov = [m for m in listas(pg)["Movimientos"] if m["campos"]["Accion"] == "Descargar"]
    caso("G04", "La segunda descarga registra sus filtros y filas", ({"etapa": "Negociación"}, n2, "xlsx"), (json.loads(mov[-1]["campos"]["CamposCambiados"])["filtros"], json.loads(mov[-1]["campos"]["CamposCambiados"])["filas"], json.loads(mov[-1]["campos"]["CamposCambiados"])["formato"]))
    pg.click("#btnQuitar"); reposo(pg, 200)
    captura(pg, "G04_registros_1366_claro")
    pg.select_option("#selLista", "Contactos"); reposo(pg, 200)
    habilitado = pg.is_enabled("#btnCsv")
    with pg.expect_download() as d3:
        pg.click("#btnCsv")
    t3 = [l for l in Path(copia_local(d3.value)).read_text(encoding="utf-8-sig").splitlines() if l.strip()]
    caso("G09", "R06: Registra descarga Contactos (clase personal) con correo y teléfono", (True, "personal", True), (habilitado, pg.get_attribute("#notaClase", "data-clase"), "Correo" in t3[0] and "Teléfono" in t3[0]))
    pg.select_option("#selLista", "Oportunidades"); reposo(pg, 200)


def b_registros_vacio(pg):
    """Defecto 4: búsqueda sin resultados con estado vacío, sin mensaje obsoleto y sin descargas."""
    como(pg, "demo-oid-registra")
    ir(pg, "registros")
    with pg.expect_download():
        pg.click("#btnCsv")
    pg.wait_for_selector("#mensajeDescarga")
    pg.fill("#buscaRegistros", "zzzz"); reposo(pg, 300)
    caso("W01", "Búsqueda sin resultados: sin tabla, sin leyenda de columnas, sin el mensaje de la descarga anterior y con el estado vacío",
         (0, 0, 0, True, "Ningún registro coincide con la búsqueda. Borra la búsqueda o quita los filtros."),
         (pg.locator("#tabla").count(), pg.locator("#leyendaColumnas").count(), pg.locator("#mensajeDescarga").count(), pg.locator("#vacioRegistros").is_visible(), pg.inner_text("#vacioRegistros p")))
    caso("W02", "Búsqueda sin resultados: las dos descargas deshabilitadas y la razón escrita", (False, False, True),
         (pg.is_enabled("#btnCsv"), pg.is_enabled("#btnExcel"), "No hay registros que descargar" in pg.inner_text("#notaClase")))
    captura(pg, "W01_registros_sin_resultados_1366_claro")
    pg.click("#btnBorrarBusqueda"); reposo(pg, 300)
    caso("W03", "«Borrar la búsqueda» vuelve a mostrar la tabla y habilita las descargas", (1, True, ""), (pg.locator("#tabla").count(), pg.is_enabled("#btnCsv"), pg.input_value("#buscaRegistros")))


def b_resumen_errores(pg):
    """Defecto 3: el resumen de errores se actualiza al corregir los campos y desaparece al no quedar ninguno."""
    como(pg, "demo-oid-registra")
    ir(pg, "registro")
    pg.click("button[data-tipo='Oportunidades']"); pg.wait_for_selector("#formRegistro[data-lista='Oportunidades']")
    pg.click("#btnRevisar"); reposo(pg, 200)
    antes = pg.inner_text("#resumenErrores")
    L = listas(pg)
    pg.fill("#f-Title", "Oportunidad para el resumen de errores"); reposo(pg, 100)
    tras_titulo = pg.inner_text("#resumenErrores") if pg.locator("#resumenErrores").count() else ""
    pg.select_option("#f-Cuenta", str(L["Cuentas"][0]["id"]))
    pg.select_option("#f-Etapa", "Identificado")
    pg.fill("#f-ProximoPaso", "Llamar"); pg.fill("#f-FechaProximoPaso", "2026-12-20")
    if pg.locator("#f-Responsable").count():
        pg.select_option("#f-Responsable", index=1)
    reposo(pg, 200)
    caso("D14", "Defecto 3: el resumen dice los campos que faltan, deja de nombrar los corregidos y desaparece al no quedar ninguno",
         (True, True, False, 0), ("Oportunidad" in antes and "Cuenta" in antes, "Cuenta" in tras_titulo, "Oportunidad," in tras_titulo or "Oportunidad y" in tras_titulo, pg.locator("#resumenErrores").count()))


TERMINOS = r"\bflujos?\b|SharePoint|RC_|JSON|\btoken\b|Power Automate"
JS_TERMINOS = """re => {
  const r = new RegExp(re, 'i');
  const out = [];
  const raiz = [document.querySelector('header'), document.querySelector('#franjaAmbiente'), document.querySelector('#filtros'), document.querySelector('.view:not([hidden])'), document.querySelector('#v-estado:not([hidden])'), document.querySelector('#drawer:not([hidden])')].filter(Boolean);
  for (const z of raiz) {
    const w = document.createTreeWalker(z, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = w.nextNode())) {
      const el = n.parentElement;
      if (!el || el.closest('[data-capturado], script, style, [hidden]')) continue;
      if (r.test(n.textContent)) out.push(n.textContent.trim().slice(0, 80));
    }
  }
  return [...new Set(out)];
}"""


def b_terminos(pg):
    """Defecto 5: ningún término técnico en los textos visibles para Registra y Consulta."""
    hallazgos = {}
    for oid in ("demo-oid-registra", "demo-oid-consulta"):
        como(pg, oid)
        if pg.locator("#btnFranjaMas").count():
            pg.click("#btnFranjaMas")
        vistas_rol = [v for v in VISTAS if not (v == "registro" and oid.endswith("consulta"))]
        for v in vistas_rol:
            # Navegación por la dirección: no depende del menú lateral (con la franja abierta y el equipo cargado)
            pg.evaluate("v => { location.hash = 'vista=' + v; }", v)
            pg.wait_for_selector(f"#v-{v}:not([hidden])", timeout=20000); reposo(pg, 250)
            if v == "registro":
                pg.click("button[data-tipo='Oportunidades']"); pg.wait_for_selector("#formRegistro[data-lista='Oportunidades']")
                pg.select_option("#f-Etapa", "Propuesta enviada"); reposo(pg, 150)
            for _ in range(10):
                pendiente = pg.locator(f"#v-{v} details:not([open]) summary")
                if not pendiente.count():
                    break
                pendiente.first.click()
            x = pg.evaluate(JS_TERMINOS, TERMINOS)
            if x:
                hallazgos[f"{oid}/{v}"] = x
        # «Más información» se cierra siempre, para no cambiar la altura de la franja en las pruebas siguientes
        if pg.locator("#btnFranjaMas[aria-expanded='true']").count():
            pg.click("#btnFranjaMas")
    caso("U02", "Defecto 5: cero «flujo», «SharePoint», «RC_», «JSON», «token» o «Power Automate» en los textos visibles de Registra y Consulta", {}, hallazgos)


def b_teclado_graficas(pg):
    """Defecto 6: cada gráfica se opera con el teclado desde su tabla de datos (Tabulador e Intro)."""
    como(pg, "demo-oid-registra")
    ir(pg, "tablero")
    resultados_t = {}
    for g, tarjeta in (("embudo", "t-embudo"), ("semaforo", "t-semaforo"), ("cartera", "t-cartera"), ("concentracion", "t-concentracion"), ("renovaciones", "t-renovaciones"), ("vencidos", "t-vencidos"), ("actividad", "t-actividad")):
        pg.focus(f"#{tarjeta} details summary")
        pg.keyboard.press("Enter"); reposo(pg, 150)
        pg.keyboard.press("Tab"); reposo(pg, 100)
        enfocado = pg.evaluate("[document.activeElement.className, document.activeElement.textContent.trim()]")
        n = pg.locator(f"#d-{g} .fila-grafica").count()
        pg.keyboard.press("Enter"); reposo(pg, 400)
        if g in ("embudo", "actividad"):
            f = "etapa" if g == "embudo" else "responsable"
            efecto = pg.eval_on_selector(f"select[data-f='{f}']", "s => s.value") == enfocado[1]
            pg.click("#btnQuitar"); reposo(pg, 300)
        else:
            efecto = pg.locator("#drawer").is_visible()
            if efecto:
                pg.keyboard.press("Escape"); reposo(pg, 200)
                if pg.locator("#drawer").is_visible():
                    cerrar_panel(pg)
        resultados_t[g] = ("fila-grafica" in enfocado[0], n > 0, efecto)
        ir(pg, "tablero")
    caso("V01", "Defecto 6: en las siete gráficas el Tabulador llega a un renglón de la tabla de datos y la tecla Intro hace lo mismo que pulsar la barra o el sector",
         {g: (True, True, True) for g in resultados_t}, resultados_t)


def b_foco_inicial(navegador, url):
    """Defecto 8: al cargar, el foco no salta al contenido; el primer Tabulador es «Saltar al contenido» y luego el menú y los filtros."""
    c = navegador.new_context(viewport={"width": 1366, "height": 900}, reduced_motion="reduce")
    p = nueva_pagina(c, "foco")
    p.goto(url + "index.html"); esperar_listo(p)
    activo = p.evaluate("document.activeElement === document.body || document.activeElement === null")
    orden_t = []
    for _ in range(30):
        p.keyboard.press("Tab")
        orden_t.append(p.evaluate("(() => { const e = document.activeElement; return e.closest('#lateral') ? 'menu' : e.closest('#filtros') ? 'filtros' : e.closest('#kpis') ? 'cifras' : e.classList.contains('skip') ? 'saltar' : (e.id || e.tagName); })()"))
    primero_cifra = orden_t.index("cifras") if "cifras" in orden_t else 99
    caso("A06", "Defecto 8: tras cargar, el foco no está en el contenido; el orden empieza en «Saltar al contenido» y pasa por el menú y los filtros antes de las cifras",
         (True, "saltar", True, True), (activo, orden_t[0], "menu" in orden_t[:primero_cifra], "filtros" in orden_t[:primero_cifra]))
    c.close()


JS_MEDIDAS_V2 = """() => {
  const kpis = [...document.querySelectorAll('#kpis .kpi')].map(k => getComputedStyle(k).borderTopColor);
  const fills = {};
  for (const g of document.querySelectorAll('.grafica')) fills[g.id] = [...new Set([...g.querySelectorAll('path.apexcharts-bar-area, path.apexcharts-pie-area')].map(x => (x.getAttribute('fill') || '').toLowerCase()))];
  const franja = document.querySelector('#franjaAmbiente').getBoundingClientRect().height;
  const q = document.querySelector('#btnQuitar');
  const lum = c => { const m = c.match(/\\d+(\\.\\d+)?/g).map(Number).slice(0, 3).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * m[0] + 0.7152 * m[1] + 0.0722 * m[2]; };
  const fondo = getComputedStyle(document.querySelector('#filtros')).backgroundColor;
  const a = lum(getComputedStyle(q).color), b = lum(fondo);
  const contraste = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  return { kpis, fills, franja, quitar: { deshabilitado: q.disabled, opacidad: getComputedStyle(q).opacity, contraste } };
}"""
JS_TEXTO_CHICO = """() => {
  const chicos = [];
  for (const el of document.querySelectorAll('.view:not([hidden]) *, header *, #filtros *')) {
    if (el.closest('[hidden], details:not([open]) > :not(summary), .apexcharts-tooltip, .sr-only')) continue;
    const propio = [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim());
    if (!propio) continue;
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    const fs = parseFloat(getComputedStyle(el).fontSize);
    if (fs < 11.95) chicos.push(`${el.tagName.toLowerCase()}.${String(el.getAttribute('class') || '').split(' ')[0]} ${fs} «${el.textContent.trim().slice(0, 24)}»`);
  }
  return [...new Set(chicos)].slice(0, 8);
}"""


def b_color_y_formato(pg):
    """Defectos 7, 10, 11, 12 y 13 medidos en la página."""
    como(pg, "demo-oid-registra")
    pg.set_viewport_size({"width": 1366, "height": 900})
    ir(pg, "tablero")
    m = pg.evaluate(JS_MEDIDAS_V2)
    morado, indigo = "#4b22f3", "#140d56"
    caso("Z01", "Defecto 7: las seis cifras con el mismo borde superior neutro", (6, 1), (len(m["kpis"]), len(set(m["kpis"]))))
    # Versión 1.5.0 (CM-14 del director): el morado dura lo que dura abierto el detalle; antes quedaba después de cerrarlo
    borde = lambda: pg.eval_on_selector("#kpis .kpi[data-kpi='recurrente']", "e => getComputedStyle(e).borderTopColor")
    neutro = borde()
    pg.click("#kpis .kpi[data-kpi='recurrente']"); pg.wait_for_selector("#drTot")
    activa = borde()
    cerrar_panel(pg); pg.wait_for_selector("#drawer", state="hidden")
    caso("Z02", "Defecto 7: la cifra pulsada se marca en morado mientras su detalle está abierto y la marca se quita al cerrarlo", ("rgb(75, 34, 243)", True, 0),
         (activa, borde() == neutro != activa, pg.locator("#kpis .kpi.activa").count()))
    def hexa(c):
        x = re.findall(r"\d+", c) if c.startswith("rgb") else None
        return "#%02x%02x%02x" % tuple(int(v) for v in x[:3]) if x else c.lower()
    fills = {g: sorted({hexa(f) for f in v}) for g, v in m["fills"].items()}
    todos = {f for v in fills.values() for f in v}
    caso("Z03", "Defecto 7: sin naranja en ninguna gráfica (es la señal de la acción); cartera en morado e índigo; actividad en morado; vencidos en índigo y no en rojo",
         (False, sorted([morado, indigo]), [morado], [indigo]), ("#fc6f37" in todos, fills["g-cartera"], fills["g-actividad"], fills["g-vencidos"]))
    caso("Z04", "Defecto 11: la franja de demostración ocupa una sola línea de 40 píxeles o menos", True, m["franja"] <= 41)
    caso("Z05", "Defecto 12: «Quitar filtros» deshabilitado sin opacidad y con contraste de al menos 3 a 1", (True, "1", True), (m["quitar"]["deshabilitado"], m["quitar"]["opacidad"], m["quitar"]["contraste"] >= 3))
    chicos = {}
    for v in VISTAS:
        ir(pg, v)
        x = pg.evaluate(JS_TEXTO_CHICO)
        if x:
            chicos[v] = x
    caso("Z06", "Defecto 13: ningún texto visible de menos de 12 píxeles en las ocho vistas", {}, chicos)
    # Defecto 10: mismas cifras con y sin filtro, siempre sin decimales
    ir(pg, "tablero")
    entero = re.compile(r"^\d{1,3}(,\d{3})*$")
    sin = {k: pg.inner_text(f"#kpis .kpi[data-kpi='{k}'] .val") for k in ("activos", "recurrente", "unavez", "anualizada", "abiertas", "ponderado")}
    L = listas(pg)
    usuarios = {u["id"]: u["campos"]["Title"] for u in L["UsuariosSitio"]}
    resp = sorted({usuarios[o["campos"]["Responsable"]] for o in L["Oportunidades"]})[0]
    pg.select_option("select[data-f='responsable']", resp); reposo(pg, 400)
    con = {k: pg.inner_text(f"#kpis .kpi[data-kpi='{k}'] .val") for k in sin}
    pg.click("#btnQuitar"); reposo(pg, 300)
    caso("Z07", "Defecto 10: las seis cifras sin decimales, sin filtro y con el filtro de responsable", {}, {k: v for k, v in {**{f"sin/{a}": b for a, b in sin.items()}, **{f"con/{a}": b for a, b in con.items()}}.items() if not entero.match(v)})
    # Una sola cantidad de decimales por columna en las tablas de datos y en el reporte
    columnas_mal = {}
    for v, sel in (("tablero", "#d-embudo, #d-cartera, #d-concentracion, #d-renovaciones"), ("reporte", "#repEmbudo, #repRenovaciones"), ("oportunidades", "#e-tabla")):
        ir(pg, v)
        for tabla in pg.locator(sel).all():
            celdas = tabla.evaluate("t => { const cols = {}; for (const r of t.tBodies[0].rows) [...r.cells].forEach((c, i) => { if (!c.classList.contains('r')) return; const s = c.textContent.trim(); if (!/^[\\d,.]+$/.test(s)) return; (cols[i] = cols[i] || new Set()).add((s.split('.')[1] || '').length); }); return Object.fromEntries(Object.entries(cols).map(([k, v]) => [k, [...v]])); }")
            for i, dec in celdas.items():
                if len(dec) > 1:
                    columnas_mal[f"{v}{tabla.get_attribute('id')}:{i}"] = dec
    caso("Z08", "Defecto 10: cada columna de montos usa una sola cantidad de decimales (tablas de datos, embudo y reporte)", {}, columnas_mal)
    # 1.7.0, paleta homologada: el naranja es la acción de la pantalla (en el tablero, la meta por alcanzar); nunca texto ni dos a la vez
    esperado = {"tablero": ["meta-marca"], "oportunidades": [], "cuentas": ["btnNuevaCuenta"], "actividades": ["btnRegistrarActividad"], "renovaciones": [], "registro": ["btnRevisar"], "registros": ["btnExcel"], "reporte": ["btnImprimir"]}
    for tema in ("light", "dark"):
        pg.evaluate("t => { if (document.documentElement.dataset.bsTheme !== t) document.querySelector('#btnTema').click(); }", tema); reposo(pg, 300)
        visto = {}
        for v in VISTAS:
            ir(pg, v)
            visto[v] = pg.evaluate("""() => { const N = 'rgb(252, 111, 55)', r = []; for (const e of document.querySelectorAll('body *')) { if (!e.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue; const s = getComputedStyle(e);
              if (s.backgroundColor === N) r.push(e.id || e.className); if ([s.color, s.fill, s.stroke].includes(N) || (s.borderTopColor === N && parseFloat(s.borderTopWidth))) r.push('no va: ' + (e.id || e.className || e.tagName)); } return r; }""")
        caso(f"PAL-01-{tema}", f"Paleta homologada, tema {'oscuro' if tema == 'dark' else 'claro'}: cada pantalla trae a lo más una señal naranja y es su acción", esperado, visto)
    # Se imprime desde el tema oscuro y la hoja sale clara
    ir(pg, "reporte"); pg.emulate_media(media="print")
    hoja = pg.evaluate("(() => { const c = s => { const e = document.querySelector(s), k = getComputedStyle(e); return [k.color, k.backgroundColor]; }; return [getComputedStyle(document.body).backgroundColor, c('.rep-h h2')[0], c('.rep')[1], c('#repPasos td')[0]]; })()")
    pg.emulate_media(media="null")  # con "screen" el navegador se queda en ese modo y lo que se imprime después sale con el formato de la pantalla
    pg.evaluate("document.querySelector('#btnTema').click()"); reposo(pg, 300)
    caso("PAL-02", "El reporte impreso desde el tema oscuro sale con texto índigo sobre papel blanco", ["rgb(255, 255, 255)", "rgb(20, 13, 86)", "rgb(255, 255, 255)", "rgb(20, 13, 86)"], hoja)


def b_cruce_total(pg):
    """Cruce de todas las cifras repetidas entre vistas y sus detalles (el pie de cada panel es la cifra pulsada; no existe «Total 399»)."""
    como(pg, "demo-oid-registra")
    ir(pg, "tablero")
    k = {x: pg.inner_text(f"#kpis .kpi[data-kpi='{x}'] .val") for x in ("activos", "recurrente", "unavez", "anualizada", "abiertas", "ponderado")}
    pies = {}
    for x in k:
        pg.click(f"#kpis .kpi[data-kpi='{x}']"); pg.wait_for_selector("#drTot")
        b = pg.locator("#drTot b").all_inner_texts()
        pie = [r.strip() for r in pg.locator("#drCuerpo tfoot tr").all_inner_texts()]
        pies[x] = (b, pie, pg.inner_text("#drCuerpo"))
        cerrar_panel(pg)
    b_act, pie_act, cuerpo_act = pies["activos"]
    caso("Y01", "Defecto 1: el detalle de «Contratos activos» tiene los mismos contratos y su pie da recurrente y una sola vez por separado, iguales a sus cifras, sin «Total»",
         ([k["activos"]], 2, True, True, False, True),
         (b_act, len(pie_act), any(r.startswith("Mensual recurrente") and "miles de dólares al mes" in r and igual_num(r, k["recurrente"]) for r in pie_act), any(r.startswith("Una sola vez o porcentaje") and igual_num(r, k["unavez"]) for r in pie_act),
          any(r.startswith("Total") for r in pie_act), "Honorario (mensual o de una sola vez)" in cuerpo_act))
    ir(pg, "renovaciones")
    pie_ren = [r.strip() for r in pg.locator("#renTabla tfoot tr").all_inner_texts()]
    ir(pg, "tablero")
    caso("Y02", "Ningún panel ni la tabla de Renovaciones suma mensualidades con pagos de una sola vez (sin «Total 399»; pie separado por tipo de ingreso)", (False, False, True),
         (any("399" in v[2] for v in pies.values()), any(r.startswith("Total") for r in pie_ren), all(r.startswith(("Mensual recurrente", "Una sola vez o porcentaje")) for r in pie_ren) and bool(pie_ren)))
    for clave in ("recurrente", "unavez", "anualizada", "ponderado"):
        b, pie, _ = pies[clave]
        caso(f"Y03-{clave}", f"El total del panel de «{clave}» y el pie de su tabla son iguales a la cifra pulsada", (k[clave], True), (b[1] if len(b) > 1 else None, any(igual_num(r, k[clave]) for r in pie)))
    caso("Y04", "El panel de «Oportunidades abiertas» tiene tantos elementos como la cifra", k["abiertas"], pies["abiertas"][0][0])
    sem_tab = {r[0]: r[1] for r in pg.eval_on_selector_all("#d-semaforo tbody tr", "rs => rs.map(r => [r.dataset.clave, r.cells[1].textContent.trim()])")}
    venc_tab = sum(int(x) for x in pg.eval_on_selector_all("#d-vencidos tbody tr", "rs => rs.map(r => r.cells[1].textContent.trim())"))
    ir(pg, "reporte")
    rep = {x: pg.inner_text(f"#repKpis .kpi[data-kpi='{x}'] .val") for x in k}
    sem_rep = dict(re.findall(r"(Rojo|Amarillo|Verde|Cerrado): (\d+)", pg.inner_text("#repGraficaSemaforo")))
    venc_rep = re.search(r"(\d+) de (\d+) próximos pasos", pg.inner_text("#rep")).groups()
    abiertas_rep = pg.eval_on_selector("#repEmbudo tfoot tr[data-grupo='abiertas']", "r => [r.cells[1].textContent.trim(), r.cells[3].textContent.trim()]")
    barras = pg.eval_on_selector_all("#repGraficaEmbudo .rep-fila", "fs => fs.map(f => [f.querySelector('.rep-etq').textContent, f.querySelector('.rep-num').textContent])")
    ir(pg, "tablero")
    emb_tab = {r[0]: r[1] for r in pg.eval_on_selector_all("#d-embudo tbody tr", "rs => rs.map(r => [r.dataset.clave, r.cells[1].textContent.trim()])") if r[1] != "0"}
    caso("Y05", "Las seis cifras del Reporte son las del Tablero", k, rep)
    caso("Y06", "Semáforo: la gráfica del Reporte dice los mismos conteos que la tabla del Tablero", sem_tab, sem_rep)
    caso("Y07", "Vencidos: «N de M» del Reporte igual a la suma de vencidos del Tablero y M igual a las abiertas con fecha", str(venc_tab), venc_rep[0])
    caso("Y08", "Embudo del Reporte: abiertas y su ponderado iguales a las cifras del Tablero", [k["abiertas"], k["ponderado"]], abiertas_rep)
    caso("Y09", "Gráfica del embudo del Reporte con los mismos conteos por etapa que el Tablero", emb_tab, dict(barras))


def b_reporte_v2(pg, salida, url):
    """Defecto 9: nota condicionada, gráficas del reporte y colores en la hoja impresa."""
    como(pg, "demo-oid-registra")
    ir(pg, "reporte")
    guiones = "—" in pg.inner_text("#repEmbudo tbody")
    caso("J12", "Defecto 9a: la nota «—» aparece sólo si alguna etapa no tiene monto", guiones, pg.locator("#repNotaSinMonto").count() == 1)
    caso("J13", "Defecto 9b: el reporte trae la gráfica del embudo por etapa y el semáforo en una barra apilada con el texto de cada estado", (True, True, 4),
         (pg.locator("#repGraficaEmbudo .rep-fila").count() > 0, pg.locator("#repGraficaSemaforo .rep-apilada .rep-seg").count() > 0, pg.locator("#repGraficaSemaforo .rep-ley").count()))
    # La comprobación de la hoja impresa va en una página aparte para no dejar la emulación activa
    p2 = pg.context.new_page()
    p2.goto(url + "index.html#vista=reporte"); esperar_listo(p2); p2.wait_for_selector("#repKpis")
    p2.emulate_media(media="print")
    colores = p2.evaluate("[getComputedStyle(document.querySelector('.rep-h h2')).color, getComputedStyle(document.querySelector('#repKpis .kpi[data-kpi=\"ponderado\"] .val')).color, getComputedStyle(document.querySelector('.rep-tramo.tramo-actuales')).backgroundColor]")
    p2.close()
    caso("J14", "Defecto 9b: en la hoja impresa el título va en índigo, y la cifra principal y los tramos de clientes actuales del embudo en morado", ["rgb(20, 13, 86)", "rgb(75, 34, 243)", "rgb(75, 34, 243)"], colores)
    anchos = pg.evaluate("(() => { const t = document.querySelector('#repPasos'); const th = [...t.querySelectorAll('thead th')]; return th.map(x => Math.round(x.getBoundingClientRect().width)); })()")
    caso("J15", "Defecto 9a: en próximos pasos, Paso es la columna más ancha y Responsable cabe sin partir el nombre más largo en tres renglones", (True, True),
         (anchos[2] == max(anchos), max(pg.evaluate("[...document.querySelectorAll('#repPasos tbody tr')].filter(r => r.cells.length === 5).map(r => Math.round(r.cells[3].getBoundingClientRect().height))")) <= 64))


JS_CONTRASTE = """() => {
  // Contraste medido de todo texto visible propio (WCAG 2.2: 4.5 a 1). El fondo efectivo se busca
  // subiendo por los ancestros hasta un color no transparente; los colores (también oklch) se
  // convierten con un lienzo de 1 por 1 píxel.
  const lienzo = document.createElement("canvas"); lienzo.width = lienzo.height = 1;
  const c2 = lienzo.getContext("2d", { willReadFrequently: true });
  const rgba = color => { c2.clearRect(0, 0, 1, 1); c2.fillStyle = "#000"; c2.fillStyle = color; c2.fillRect(0, 0, 1, 1); const d = c2.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
  const lum = ([r, g, b]) => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const mezcla = (a, b) => [0, 1, 2].map(i => a[i] * a[3] + b[i] * (1 - a[3]));
  const fondoDe = el => {
    const capas = [];
    for (let e = el; e; e = e.parentElement) {
      const cs = getComputedStyle(e);
      if (cs.backgroundImage && cs.backgroundImage !== "none" && !cs.backgroundImage.startsWith("url")) return null; // degradado: no se mide
      const c = rgba(cs.backgroundColor);
      if (c[3] > 0) { capas.push(c); if (c[3] >= 0.99) break; }
    }
    let base = [255, 255, 255];
    if (!capas.length || capas[capas.length - 1][3] < 0.99) base = rgba(getComputedStyle(document.body).backgroundColor).slice(0, 3);
    for (let i = capas.length - 1; i >= 0; i--) base = mezcla(capas[i], base);
    return base;
  };
  const fallas = [];
  const raices = [document.querySelector("header"), document.querySelector("#franjaAmbiente"), document.querySelector("#filtros"), document.querySelector(".view:not([hidden])"), document.querySelector("#v-estado:not([hidden])"), document.querySelector("#drawer:not([hidden])")].filter(Boolean);
  for (const raiz of raices) {
    for (const el of raiz.querySelectorAll("*")) {
      if (el.closest("[hidden], svg, .apexcharts-canvas, .sr-only, details:not([open]) > :not(summary)")) continue;
      if (![...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())) continue;
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      const cs = getComputedStyle(el);
      if (cs.visibility === "hidden" || Number(cs.opacity) === 0) continue;
      const fondo = fondoDe(el);
      if (!fondo) continue;
      const t = rgba(cs.color);
      const texto = mezcla(t, fondo);
      const a = lum(texto), b = lum(fondo);
      const k = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      if (k < 4.5) fallas.push(`${el.tagName.toLowerCase()}${el.id ? "#" + el.id : ""}.${String(el.getAttribute("class") || "").split(" ")[0]} ${k.toFixed(2)} «${el.textContent.trim().slice(0, 30)}»`);
    }
  }
  return [...new Set(fallas)].slice(0, 15);
}"""


def b_enrutador_rol(pg):
    """N1: la compuerta por rol está en el enrutador: Consulta escribe #vista=registro y no ve el formulario."""
    como(pg, "demo-oid-consulta")
    # Como al llegar por la dirección: nada tiene el foco antes de cambiarla
    pg.evaluate("() => { document.activeElement && document.activeElement.blur(); location.hash = 'vista=registro'; }")
    pg.wait_for_selector("#noPermitida", timeout=10000)
    caso("N1-01", "N1: Consulta con la dirección #vista=registro ve «Esta sección no está disponible para tu rol» y no se pinta el formulario",
         (True, 0, 0, True), (pg.inner_text("#noPermitida") == "Esta sección no está disponible para tu rol", pg.locator("#formRegistro").count(), pg.locator("#v-registro:not([hidden])").count(), pg.locator("#btnIrTablero").is_visible()))
    caso("N16-01", "N16: al llegar a «Sección no disponible» el foco queda en el contenido, no en el cuerpo de la página", "principal", pg.evaluate("document.activeElement?.id || document.activeElement?.tagName"))
    captura(pg, "N1_seccion_no_disponible_1366_claro")
    pg.click("#btnIrTablero"); pg.wait_for_selector("#v-tablero:not([hidden])")
    caso("N1-02", "N1: «Ir al tablero general» vuelve a una sección permitida", "tablero", pg.evaluate("new URLSearchParams(location.hash.slice(1)).get('vista')"))
    r = flujo(pg, "RC_Guardar", {"lista": "Cuentas", "accion": "crear", "campos": {"Title": "Intento"}})
    caso("N1-03", "N1: el rechazo del flujo a Consulta no menciona «flujo»", (403, False), (r["estado"], "flujo" in (r["cuerpo"].get("mensaje") or "").lower()))
    ir(pg, "registros")
    caso("N5-01", "N5: para Consulta la sección se llama «Registros» y su subtítulo no promete descargas", ("Registros", "Búsqueda y orden de los registros"),
         (pg.evaluate("document.querySelector('#tituloVista').firstChild.textContent"), pg.inner_text("#subtituloVista")))
    ir(pg, "reporte")
    caso("N11-01", "N11 (decisión del coordinador): Consulta sí puede imprimir o guardar el reporte para Dirección", True, pg.locator("#btnImprimir").is_visible())
    como(pg, "demo-oid-registra")


def b_foco_tras_filtrar(pg):
    """N2: el foco vuelve al control que filtró o a un destino visible; nunca a BODY."""
    como(pg, "demo-oid-registra")
    ir(pg, "tablero")
    activo = "(() => { const e = document.activeElement; return e === document.body || !e ? 'BODY' : (e.id || e.className.split(' ')[0]) + '|' + e.textContent.trim().slice(0, 40); })()"
    res = {}
    for g, tarjeta in (("embudo", "t-embudo"), ("actividad", "t-actividad")):
        pg.focus(f"#{tarjeta} details summary"); pg.keyboard.press("Enter"); reposo(pg, 150)
        pg.keyboard.press("Tab"); antes = pg.evaluate(activo)
        pg.keyboard.press("Enter"); reposo(pg, 400)
        despues = pg.evaluate(activo)
        res[g] = (despues == antes, despues != "BODY")
        pg.keyboard.press("Enter"); reposo(pg, 400)
        res[g + "-de-nuevo"] = (pg.evaluate(activo) == antes,)
    caso("N2-01", "N2: tras filtrar con Intro desde la tabla de datos del embudo y de la actividad, el foco sigue en el mismo renglón (también al quitar el filtro)",
         {"embudo": (True, True), "embudo-de-nuevo": (True,), "actividad": (True, True), "actividad-de-nuevo": (True,)}, res)
    pg.select_option("select[data-f='etapa']", "Negociación"); reposo(pg, 300)
    pg.focus("#btnQuitar"); pg.keyboard.press("Enter"); reposo(pg, 400)
    caso("N2-02", "N2: «Quitar filtros» con Intro deja el foco en el primer filtro, visible", "responsable", pg.evaluate("document.activeElement?.dataset?.f || document.activeElement?.tagName"))
    pg.focus("select[data-f='responsable']")
    pg.select_option("select[data-f='responsable']", index=1); reposo(pg, 300)
    caso("N2-03", "N2: al elegir un filtro, el foco queda en ese filtro", "responsable", pg.evaluate("document.activeElement?.dataset?.f || document.activeElement?.tagName"))
    pg.click("#btnQuitar"); reposo(pg, 300)


def b_contraste(pg):
    """N3: contraste medido de todo el texto visible propio, al menos 4.5 a 1, en claro y en oscuro."""
    fallas = {}
    for oid in ("demo-oid-registra", "demo-oid-consulta"):
        como(pg, oid)
        for tema in ("light", "dark"):
            pg.evaluate("t => { document.documentElement.dataset.bsTheme = t; }", tema)
            for v in VISTAS:
                if v == "registro" and oid.endswith("consulta"):
                    continue
                ir(pg, v)
                f = pg.evaluate(JS_CONTRASTE)
                if f:
                    fallas[f"{oid}/{tema}/{v}"] = f
    pg.evaluate("() => { document.documentElement.dataset.bsTheme = 'light'; }")
    caso("N3-01", "N3: todo texto visible propio con contraste de al menos 4.5 a 1 en claro y en oscuro (ocho vistas, Registra y Consulta)", {}, fallas)


ENTERO = r"^\d{1,3}(,\d{3})*$"
UNO = r"^\d{1,3}(,\d{3})*\.\d$"


def b_decimales(pg):
    """N4: una sola regla de decimales por tipo de cifra en todas las vistas."""
    como(pg, "demo-oid-registra")
    mal = {}
    def revisar(clave, textos, patron):
        x = [s for s in textos if not re.match(patron, s)]
        if x:
            mal[clave] = x[:6]
    ir(pg, "tablero")
    revisar("tablero/cifras", [pg.inner_text(f"#kpis .kpi[data-kpi='{k}'] .val") for k in ("recurrente", "unavez", "anualizada", "ponderado")], ENTERO)
    ir(pg, "renovaciones")
    revisar("renovaciones/plazos", [x.split()[0] for x in pg.locator("#ren .ren-b .det").all_inner_texts() if "miles" in x], ENTERO)
    revisar("renovaciones/tabla", [x for x in pg.locator("#renTabla tbody td.r").all_inner_texts() if x], UNO)
    revisar("renovaciones/pie", [x.split()[0] for x in pg.locator("#renTabla tfoot td.r").all_inner_texts() if x], ENTERO)
    ir(pg, "cuentas")
    revisar("cuentas/montos", [x.split()[0] for x in pg.locator("#cuentas .acc-mensual, #cuentas .acc-unavez, #cuentas .acc-opp .num").all_inner_texts()], UNO)
    ir(pg, "oportunidades")
    pg.click("#sub-tablero"); reposo(pg, 400)
    revisar("oportunidades/tarjetas", [x.split()[0] for x in pg.locator(".col .tc.num").all_inner_texts()], UNO)
    revisar("oportunidades/encabezados", [x.split()[0] for x in pg.locator(".col-head .sub").all_inner_texts() if "miles" in x], ENTERO)
    ir(pg, "reporte")
    revisar("reporte/cifras", [pg.inner_text(f"#repKpis .kpi[data-kpi='{k}'] .val") for k in ("recurrente", "unavez", "anualizada", "ponderado")], ENTERO)
    # Porcentajes: un decimal fijo en todas las vistas (también la leyenda de la dona)
    porcentajes = {}
    for v in VISTAS:
        ir(pg, v)
        x = pg.evaluate("v => [...document.querySelectorAll('#v-' + v + ' *')].filter(e => !['STYLE', 'SCRIPT'].includes(e.tagName) && !e.closest('#g-concentracion, #d-concentracion')).flatMap(e => [...e.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent)).join(' ').match(/\\d[\\d,.]*\\s?%/g) || []", v)
        malos = [s for s in x if not re.match(r"^\d{1,3}(,\d{3})*(\.\d)?\s?%$", s) or re.search(r"\.0\s?%$", s)]
        if malos:
            porcentajes[v] = malos[:6]
    caso("N4-01", "N4: cifras, plazos y sumas sin decimales; montos de un elemento o de una cuenta con un decimal fijo, en todas las vistas", {}, mal)
    caso("N4-02", "N4 y N18: porcentajes con un decimal sólo cuando no son enteros (sin «.0»)", {}, porcentajes)
    ir(pg, "tablero")
    leyenda = [re.sub(r"^.*: ", "", x) for x in pg.locator("#g-concentracion .apexcharts-legend-text").all_inner_texts()]
    caso("N18-01", "N18: la dona de concentración conserva el decimal fijo en todos sus porcentajes", [], [x for x in leyenda if not re.match(r"^\d{1,3}\.\d %$", x)])


def b_menores_v3(pg):
    """N6 a N10 y N12."""
    como(pg, "demo-oid-registra")
    ir(pg, "registros")
    pg.fill("#buscaRegistros", "zzzz"); reposo(pg, 300)
    caso("N6-01", "N6 y parcial 4: con la búsqueda vacía, las descargas deshabilitadas dicen por qué (información emergente y descripción accesible)", (False, True, "notaClase"),
         (pg.is_enabled("#btnCsv"), "No hay registros que descargar" in (pg.get_attribute("#btnCsv", "title") or ""), pg.get_attribute("#btnCsv", "aria-describedby")))
    pg.fill("#buscaRegistros", ""); reposo(pg, 300)
    caso("N10-01", "N10: el botón explica la sigla CSV", True, "texto separado por comas" in pg.inner_text("#btnCsv"))
    ir(pg, "tablero")
    d = pg.evaluate("(() => { const s = document.querySelector('#g-concentracion svg .apexcharts-pie'); const r = s ? s.getBoundingClientRect() : null; return [r ? Math.round(Math.min(r.width, r.height)) : 0, document.querySelectorAll('#g-concentracion .apexcharts-pie-label').length]; })()")
    caso("N8-01", "N8: la dona de concentración mide al menos 200 píxeles y no lleva etiquetas en el anillo", (True, 0), (d[0] >= 200, d[1]))
    L = listas(pg)
    malas = [a["campos"]["Title"] for a in L["Actividades"] if str(a["campos"]["Title"]).split(":")[0] != str(a["campos"].get("TipoActividad"))]
    caso("N12-01", "N12: en los datos de demostración el resumen de cada actividad empieza con su propio tipo", [], malas[:5])
    pg.set_viewport_size({"width": 390, "height": 844})
    try:
        alturas = {}
        for v in ("registro", "reporte", "tablero"):
            ir(pg, v)
            alturas[v] = round(pg.eval_on_selector(".sc-cabecera", "e => e.getBoundingClientRect().height"))
        sel = pg.evaluate("(() => { const s = document.querySelector('#selRol'); const r = s.getBoundingClientRect(); return [Math.round(r.width), s.scrollWidth <= s.clientWidth + 1]; })()")
        caso("N7-01", "N7: a 390 píxeles el encabezado mide 80 o menos en Nuevo registro, Reporte y Tablero", {v: True for v in alturas}, {v: h <= 80 for v, h in alturas.items()})
        caso("N9-01", "N9: a 390 píxeles el selector de persona va en su propio renglón a lo ancho", True, sel[0] >= 330)
    finally:
        pg.set_viewport_size({"width": 1366, "height": 900}); reposo(pg, 300)


def b_version_app(navegador, url):
    """Contrato 1.4: cada solicitud del front a los flujos lleva VersionApp (la versión de src/version.js)."""
    version = re.search(r'VERSION = "([^"]+)"', (RAIZ / "src" / "version.js").read_text(encoding="utf-8")).group(1)
    c = navegador.new_context(viewport={"width": 1366, "height": 900}, accept_downloads=True, reduced_motion="reduce")
    p = nueva_pagina(c, "version_app")
    p.goto(url + "index.html#vista=registro"); esperar_listo(p)
    p.click("button[data-tipo='Cuentas']"); p.wait_for_selector("#formRegistro[data-lista='Cuentas']")
    p.fill("#f-Title", "Cuenta para comprobar la versión"); p.select_option("#f-Pais", "México"); p.select_option("#f-TipoCuenta", "Aseguradora"); p.select_option("#f-Relacion", "Prospecto")
    p.click("#btnRevisar"); p.wait_for_selector("#confirmacion"); p.click("#btnConfirmar"); p.wait_for_selector("#acuse", timeout=20000)
    p.evaluate("v => { location.hash = 'vista=' + v; }", "registros"); p.wait_for_selector("#btnCsv")
    with p.expect_download():
        p.click("#btnCsv")
    p.wait_for_selector("#mensajeDescarga")
    ej = p.evaluate("window.sistemaComercialDemo.ejecuciones()")
    flujos = sorted({e["flujo"] for e in ej})
    caso("VA01", "Contratos 1.4 y 1.5: versionApp viaja en todas las solicitudes del front (consultar, contactos, guardar y registrar descarga)",
         (["RC_Consultar", "RC_ConsultarContactos", "RC_Guardar", "RC_RegistrarDescarga"], [version]), (flujos, sorted({e["versionApp"] for e in ej})))
    c.close()


JS_CONTRASTE_GRAFICAS = """() => {
  // N13: contraste de TODAS las etiquetas dentro de las gráficas (texto SVG y leyendas) contra el color
  // compuesto que hay debajo de su centro: el sector o la barra (con su opacidad) o el fondo de la tarjeta
  const lienzo = document.createElement("canvas"); lienzo.width = lienzo.height = 1;
  const c2 = lienzo.getContext("2d", { willReadFrequently: true });
  const rgba = color => { c2.clearRect(0, 0, 1, 1); c2.fillStyle = "#000"; c2.fillStyle = color; c2.fillRect(0, 0, 1, 1); const d = c2.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
  const lum = ([r, g, b]) => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const sobre = (a, b, alfa = a[3]) => [0, 1, 2].map(i => a[i] * alfa + b[i] * (1 - alfa));
  const fondoTarjeta = el => {
    for (let e = el; e; e = e.parentElement) { const c = rgba(getComputedStyle(e).backgroundColor); if (c[3] > 0.99) return c.slice(0, 3); }
    return [255, 255, 255];
  };
  const fallas = [];
  for (const g of document.querySelectorAll(".grafica")) {
    // elementsFromPoint sólo ve lo que está en la ventana: cada gráfica se trae a la vista antes de medir
    g.scrollIntoView({ block: "center", behavior: "instant" });
    const base = fondoTarjeta(g);
    const textos = [...g.querySelectorAll("text, .apexcharts-legend-text")].filter(t => t.textContent.trim() && !t.querySelector("tspan, text"));
    for (const t of textos) {
      const r = t.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      const cs = getComputedStyle(t);
      if (cs.visibility === "hidden" || cs.display === "none" || Number(cs.opacity) === 0) continue;
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      let fondo = base;
      for (const e of document.elementsFromPoint(cx, cy)) {
        if (!g.contains(e) || e === t || t.contains(e) || e.closest("text")) continue;
        if (e instanceof SVGPathElement || e instanceof SVGRectElement || e instanceof SVGCircleElement) {
          const ce = getComputedStyle(e);
          const relleno = ce.fill;
          if (!relleno || relleno === "none" || relleno.startsWith("url")) continue;
          const c = rgba(relleno);
          const alfa = c[3] * Number(ce.fillOpacity || 1) * Number(ce.opacity || 1);
          if (alfa < 0.05) continue;
          fondo = sobre(c, base, alfa);
          break;
        }
        if (e === g) break;
      }
      const colorTexto = rgba(t instanceof SVGElement ? (cs.fill && cs.fill !== "none" ? cs.fill : cs.color) : cs.color);
      const texto = sobre(colorTexto, fondo);
      const a = lum(texto), b = lum(fondo);
      const k = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      if (k < 4.5) fallas.push(`${g.id} ${k.toFixed(2)} «${t.textContent.trim().slice(0, 24)}»`);
    }
  }
  return [...new Set(fallas)].slice(0, 15);
}"""


def b_v4(pg, salida):
    """N13 a N17: contraste de las etiquetas de las gráficas, renglones del reporte contra sus cifras, franja del teléfono y pies sin decimales."""
    como(pg, "demo-oid-registra")
    fallas = {}
    for tema in ("light", "dark"):
        pg.evaluate("t => { document.documentElement.dataset.bsTheme = t; }", tema)
        ir(pg, "registros"); ir(pg, "tablero"); reposo(pg, 600)
        f = pg.evaluate(JS_CONTRASTE_GRAFICAS)
        if f:
            fallas[tema] = f
    pg.evaluate("() => { document.documentElement.dataset.bsTheme = 'light'; }")
    caso("N13-01", "N13: toda etiqueta dentro de las siete gráficas (texto y leyendas) con contraste de al menos 4.5 a 1 contra el color compuesto que tiene debajo, en claro y en oscuro", {}, fallas)
    # N14: renglones de cada tabla del reporte contra su cifra, en pantalla y en la hoja impresa
    ir(pg, "tablero")
    activos = int(pg.inner_text("#kpis .kpi[data-kpi='activos'] .val").replace(",", ""))
    ir(pg, "reporte")
    def mas(sel):
        if not pg.locator(sel).count():
            return 0
        m = re.search(r"Y (\d+)", pg.inner_text(sel))
        return int(m.group(1)) if m else 0
    ren = pg.locator("#repRenovaciones tbody tr").count()
    pasos = pg.locator("#repPasos tbody tr").filter(has=pg.locator("td:nth-child(5)")).count()
    pasos_mas = int(re.search(r"Y (\d+) pasos? más", pg.inner_text("#repPasos")).group(1)) if re.search(r"Y (\d+) pasos? más", pg.inner_text("#repPasos")) else 0
    m = re.search(r"(\d+) de (\d+) próximos pasos", pg.inner_text("#rep"))
    emb = sum(int(x) for x in pg.eval_on_selector_all("#repEmbudo tbody tr", "rs => rs.map(r => r.cells[1].textContent.trim().replace(',', ''))"))
    total_ops = int(pg.eval_on_selector("#repEmbudo tfoot tr[data-grupo='total']", "r => r.cells[1].textContent.trim().replace(',', '')"))
    caso("N14-01", "N14: renglones de cada tabla del reporte contra su cifra (renovaciones más «Y N contratos más» igual a contratos activos; próximos pasos más «Y N pasos más» igual a los pasos con fecha; embudo igual al total de oportunidades)",
         (activos, int(m.group(2)), total_ops), (ren + mas("#repRenMas"), pasos + pasos_mas, emb))
    cuentas = pg.eval_on_selector_all("#repRenovaciones tbody tr", "rs => rs.map(r => r.cells[0].textContent.trim() + '|' + r.cells[1].textContent.trim())")
    pdf = pg.pdf(prefer_css_page_size=True, print_background=True)
    try:
        import fitz
        texto_pdf = " ".join(pagina.get_text() for pagina in fitz.open(stream=pdf, filetype="pdf")).replace("\n", " ")
        faltan = [c for c in cuentas if c.split("|")[1] not in texto_pdf or c.split("|")[0] not in texto_pdf]
        caso("N14-02", "N14: la hoja impresa trae los mismos renglones de renovaciones que la pantalla, en una sola página", ([], 1), (faltan, len(fitz.open(stream=pdf, filetype="pdf"))))
        # Imprimir con el cambio de sección en curso: el navegador imprimía también la imagen de la sección anterior
        hojas = {}
        for espera in (0, 80, 200):
            ir(pg, "tablero")
            pg.evaluate("() => document.querySelector('#menu-reporte').click()")
            pg.wait_for_timeout(espera)
            hoja = fitz.open(stream=pg.pdf(prefer_css_page_size=True, print_background=True), filetype="pdf")
            hojas[espera] = (len(hoja), "Pipeline comercial de ERA" in hoja[0].get_text())
        ir(pg, "reporte")
        print("Navegador", pg.context.browser.version, "· dice el cambio en curso de una zona:", pg.evaluate("'activeViewTransition' in Element.prototype"))
        caso("N14-03", "N14: el reporte sale en una sola hoja aunque se imprima mientras se pasa a él", {0: (1, True), 80: (1, True), 200: (1, True)}, hojas)
    except ImportError:
        caso("N14-02", "N14: lectura del PDF del reporte (requiere PyMuPDF)", "PyMuPDF instalado", "PyMuPDF no está instalado")
    # N17: los pies que repiten una cifra del Tablero van sin decimales
    ir(pg, "tablero")
    pies = {}
    for k in ("activos", "recurrente", "unavez", "anualizada", "ponderado"):
        pg.click(f"#kpis .kpi[data-kpi='{k}']"); pg.wait_for_selector("#drTot")
        pies[k] = [r.split("\t")[-1].strip() for r in pg.locator("#drCuerpo tfoot tr").all_inner_texts()]
        cerrar_panel(pg)
    malos = {k: v for k, v in pies.items() if any(re.search(r"\d\.\d", x) for x in v)}
    caso("N17-01", "N17: los pies de los paneles que repiten una cifra del Tablero van sin decimales («244», no «244.0»)", {}, malos)
    # N15: franja de demostración a 390 píxeles
    pg.set_viewport_size({"width": 390, "height": 844})
    try:
        ir(pg, "tablero"); reposo(pg, 300)
        alto = round(pg.eval_on_selector("#franjaAmbiente", "e => e.getBoundingClientRect().height"))
        nombre = pg.get_attribute("#selRol", "aria-label")
        caso("N15-01", "N15: a 390 píxeles la franja de demostración mide 80 o menos y el selector conserva su nombre accesible", (True, "Ver como (demostración)"), (alto <= 80, nombre))
    finally:
        pg.set_viewport_size({"width": 1366, "height": 900}); reposo(pg, 300)


def b_v5(pg):
    """N19 a N21 de la cuarta auditoría: etiquetas de cartera sin decimales, «nada se guarda» a 390 y celdas y conteos rotulados."""
    como(pg, "demo-oid-registra")
    ir(pg, "tablero"); reposo(pg, 400)
    T = pg.evaluate(JS_TEXTOS_GRAFICAS)
    caso("N19-01", "N19: las etiquetas de la gráfica de cartera por cliente van sin decimales, como el eje y la cifra de cartera", [], [x for x in T["cartera"] if not re.match(r"^\d{1,3}(,\d{3})*$", x)])
    ir(pg, "registros")
    pg.select_option("#selLista", "Oportunidades"); reposo(pg, 300)
    vacias = pg.evaluate("(() => { const ths = [...document.querySelectorAll('#tabla thead th')]; const cols = ths.map((th, i) => th.querySelector('small') ? i : -1).filter(i => i >= 0); let n = 0, sin = 0; for (const r of document.querySelectorAll('#tabla tbody tr')) for (const i of cols) { const s = r.cells[i].textContent.trim(); if (!s) n++; if (s === 'Sin monto') sin++; } return [n, sin]; })()")
    caso("N21-01", "N21: en Registros ninguna celda de monto queda vacía; las oportunidades sin monto dicen «Sin monto»", (0, True), (vacias[0], vacias[1] > 0))
    pg.select_option("#selLista", "Contratos"); reposo(pg, 300)
    ir(pg, "tablero")
    activos = pg.inner_text("#kpis .kpi[data-kpi='activos'] .val")
    ir(pg, "registros")
    conteo = pg.inner_text("#regConteo")
    n = pg.get_attribute("#tabla", "data-n")
    no_suman = pg.locator("#tabla tbody td", has_text="no suma a la cartera").count()
    m = re.search(r"(\d+) registros? con los filtros aplicados; (\d+) activos?", conteo)
    caso("N21-02", "N21: en Contratos el conteo dice cuántos son activos (los que cuenta la cartera) y cada contrato que no suma lo dice en su estado",
         (True, activos, int(n) - int(activos)), (bool(m) and m.group(1) == n, m.group(2) if m else None, no_suman))
    pg.select_option("#selLista", "Oportunidades"); reposo(pg, 200)
    pg.set_viewport_size({"width": 390, "height": 844})
    try:
        ir(pg, "tablero"); reposo(pg, 300)
        texto = pg.inner_text("#franjaAmbiente")
        alto = round(pg.eval_on_selector("#franjaAmbiente", "e => e.getBoundingClientRect().height"))
        caso("N20-01", "N20: a 390 píxeles la franja dice que nada se guarda y mide 80 o menos", (True, True), ("nada se guarda" in texto.lower(), alto <= 80))
    finally:
        pg.set_viewport_size({"width": 1366, "height": 900}); reposo(pg, 300)


def b_completar_datos(navegador, url):
    """Contrato 1.5: «Completar datos» (insignia, filtro, contador para quien registra) y edición que lo quita."""
    c = navegador.new_context(viewport={"width": 1366, "height": 900}, reduced_motion="reduce")
    p = nueva_pagina(c, "completar_datos")
    p.goto(url + "index.html"); esperar_listo(p)
    L = p.evaluate("window.sistemaComercialDemo.exportarListas()")
    marcados = {k: [x for x in L[k] if x["campos"].get("CompletarDatos") is True] for k in ("Cuentas", "Oportunidades", "Contratos", "Actividades", "Contactos")}
    n = sum(len(v) for v in marcados.values())
    caso("CD01", "Contador del Tablero para quien registra igual a los registros con «Completar datos» en Sí", (True, str(n)), (n > 0, p.get_attribute("#avisoCompletar", "data-n") if p.locator("#avisoCompletar").count() else None))
    p.click("#avisoCompletar button[data-lista='Oportunidades']"); p.wait_for_selector("#v-registros:not([hidden])"); reposo(p, 300)
    ids = sorted(f"OP-{x['id']:03d}" for x in marcados["Oportunidades"])
    vistos = sorted(p.eval_on_selector_all("#tabla tbody tr", "rs => rs.map(r => r.cells[0].querySelector('.row-link').textContent.trim())"))
    caso("CD02", "El filtro «Sólo por completar» muestra exactamente las oportunidades marcadas, sin repetir en cada una la insignia que ya dice el filtro (Z21)", (ids, 0), (vistos, p.locator("#tabla tbody .chip-completar").count()))
    p.select_option("#selCompletar", ""); reposo(p, 300)
    caso("CD03", "Con «Todos» vuelve la lista completa y las insignias sólo en las marcadas", (str(len(L["Oportunidades"])), len(ids)), (p.get_attribute("#tabla", "data-n"), p.locator("#tabla tbody .chip-completar").count()))
    # Editar una oportunidad marcada: el formulario lo avisa y, al guardar, el flujo la deja en No
    objetivo = marcados["Oportunidades"][0]["id"]
    p.select_option("#selCompletar", "1"); reposo(p, 200)
    p.locator("#tabla tbody .row-link", has_text=f"OP-{objetivo:03d}").first.click(); p.wait_for_selector("#drawer:not([hidden])")
    ficha = p.locator("#drCuerpo .chip-completar").count()
    p.click("#drCuerpo button:has-text('Editar oportunidad')"); p.wait_for_selector("#formRegistro")
    aviso = p.locator("#formCompletar").is_visible()
    p.fill("#f-ProximoPaso", "Completar los datos que faltan")
    p.click("#btnRevisar"); p.wait_for_selector("#confirmacion, #resumenErrores", timeout=10000)
    if p.locator("#resumenErrores").count():
        caso("CD04", "Al editar una oportunidad por completar se puede guardar tras completar lo que exige la etapa", "confirmación", p.inner_text("#resumenErrores"))
    else:
        p.click("#btnConfirmar"); p.wait_for_selector("#acuse", timeout=20000)
        L2 = p.evaluate("window.sistemaComercialDemo.exportarListas()")
        despues = next(x for x in L2["Oportunidades"] if x["id"] == objetivo)["campos"].get("CompletarDatos")
        p.evaluate("v => { location.hash = 'vista=' + v; }", "tablero"); p.wait_for_selector("#v-tablero:not([hidden])"); reposo(p, 300)
        caso("CD04", "Ficha con insignia y formulario con aviso; al guardar, el flujo la deja en No y el contador baja en uno", (1, True, False, str(n - 1)),
             (ficha, aviso, despues, p.get_attribute("#avisoCompletar", "data-n") if p.locator("#avisoCompletar").count() else "0"))
    # Consulta no ve el contador (sólo quien registra)
    p.select_option("#selRol", "demo-oid-consulta"); p.wait_for_selector("body[data-listo='1']", state="attached"); reposo(p, 300)
    p.evaluate("v => { location.hash = 'vista=' + v; }", "tablero"); p.wait_for_selector("#v-tablero:not([hidden])")
    caso("CD05", "Consulta no ve el contador de registros por completar", 0, p.locator("#avisoCompletar").count())
    # RC_Guardar rechaza una cuenta sin las obligatorias que ya no exige SharePoint, con su mensaje
    p.select_option("#selRol", "demo-oid-registra"); p.wait_for_selector("body[data-listo='1']", state="attached"); reposo(p, 300)
    r = flujo(p, "RC_Guardar", {"lista": "Cuentas", "accion": "crear", "campos": {"Title": "Cuenta sin obligatorias"}})
    caso("CD06", "RC_Guardar rechaza una cuenta sin país, tipo ni responsable con 400 y un mensaje claro (sin términos técnicos)", (400, True), (r["estado"], bool(r["cuerpo"].get("mensaje")) and not re.search(TERMINOS, r["cuerpo"].get("mensaje", ""), re.I)))
    r = flujo(p, "RC_Guardar", {"lista": "Cuentas", "accion": "crear", "campos": {"Title": "Intento", "Pais": "México", "TipoCuenta": "Aseguradora", "Relacion": "Prospecto", "ResponsableCuentaId": 11, "CompletarDatos": True}})
    caso("CD07", "El front no puede marcar «Completar datos»: 400 columna no permitida", (400, "columnaNoPermitida"), (r["estado"], r["cuerpo"].get("codigo")))
    c.close()


# ---------- Versión 1.4.0: semáforo de seguimiento propio (C-03), clientes actuales y prospectos (C-04) y meta (C-08) ----------
ORIGEN = {"actividad": "la última actividad registrada con la oportunidad", "cuenta": "la última actividad registrada con su cuenta sin oportunidad",
          "etapa": "la entrada a la etapa actual", "alta": "el alta de la oportunidad"}
MESES_ES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"]
NOMBRE_GRUPO = {"actuales": "Clientes actuales", "prospectos": "Prospectos", "aliados": "Aliados y cuentas sin relación"}


def fecha_es(d):
    f = dt.date(1970, 1, 1) + dt.timedelta(days=d)
    return f"{f.day} de {MESES_ES[f.month - 1]} de {f.year}"


def insignia_esperada(o, corte):
    if not o["abierta"]:
        return "Cerrado"
    if not o["seg"]:
        return f"{o['sem']} · sin fecha"
    d = corte - o["seg"][0]
    if d == 0:  # 1.4.1 (n3)
        return f"{o['sem']} · hoy"
    return f"{o['sem']} · {num(d)} {'día' if d == 1 else 'días'}"


JS_INSIGNIA = "e => (e.querySelector('[aria-hidden]') || e).textContent.trim()"


def abrir_ficha(pg, id_op):
    ir(pg, "oportunidades")
    pg.click("#sub-tablero"); reposo(pg, 300)
    pg.locator(f".tcard[data-id='{id_op}']").first.click()
    pg.wait_for_selector("#drawer:not([hidden])"); reposo(pg, 150)


def panel(pg, selector):
    pg.click(selector); pg.wait_for_selector("#drTot")
    b = pg.locator("#drTot b").all_inner_texts()
    cerrar_panel(pg)
    return b


def cifra(pg, celda):
    """Lo que abre una cifra. Un cero no se pulsa (Z22 del director, 22 de diciembre de 2026)."""
    return panel(pg, f"{celda} button") if pg.locator(f"{celda} button").count() else ["no se pulsa", pg.inner_text(celda).strip()]


def espacios(s):
    return re.sub(r"\s+", " ", s).strip()


def b_v14(pg):
    como(pg, "demo-oid-registra")
    ir(pg, "tablero")
    L = listas(pg)
    X = independiente(L, pg.evaluate("window.sistemaComercialDemo.corte()"))
    corte = X["corte"]
    abiertas = sorted((o for o in X["ops"].values() if o["abierta"]), key=lambda o: o["id"])
    # S01: motivo con los días y el tipo de seguimiento, y la probabilidad junto al semáforo en la ficha
    porTipo = {}
    for o in abiertas:
        if o["seg"]:
            porTipo.setdefault(o["seg"][1], o)
    res = {}
    for tipo, o in porTipo.items():
        abrir_ficha(pg, o["id"])
        motivo, cab, cuerpo = pg.inner_text("#fichaMotivo"), pg.inner_text("#fichaSemaforo"), pg.inner_text("#drCuerpo")
        d = corte - o["seg"][0]
        dias_txt = "es de hoy" if d == 0 else "Pasó 1 día" if d == 1 else f"Pasaron {d} días"
        p = X["probabilidad"][o["campos"]["Etapa"]]
        res[tipo] = (motivo.startswith(o["sem"] + ":"), dias_txt in motivo, ORIGEN[tipo] in motivo and fecha_es(o["seg"][0]) in motivo,
                     cab.startswith("Seguimiento:") and pg.eval_on_selector("#fichaSemaforo .st", JS_INSIGNIA) == insignia_esperada(o, corte) and "probabilidad" not in cab
                     and (p is None or f"Probabilidad de la etapa\n{pct(p)}" in cuerpo or f"Probabilidad de la etapa\t{pct(p)}" in cuerpo))
        cerrar_panel(pg)
    caso("S01", "C-03 y M9: la ficha dice el color, los días y el tipo de seguimiento; «Seguimiento:» con la insignia «Color · N días» y la probabilidad una sola vez, en su renglón",
         ({t: (True, True, True, True) for t in res}, True), (res, {"actividad", "cuenta", "etapa"} <= set(res)))
    # S02: el próximo paso vencido ya no pone rojo
    venc = [o for o in abiertas if dia(o["campos"].get("FechaProximoPaso")) is not None and dia(o["campos"]["FechaProximoPaso"]) < corte and o["sem"] != "Rojo"]
    ok = None
    if venc:
        abrir_ficha(pg, venc[0]["id"])
        m = pg.inner_text("#fichaMotivo")
        ok = (m.startswith(venc[0]["sem"] + ":"), "venció" not in m, "no cambia el color" in pg.inner_text("#fichaReglaSemaforo"))
        cerrar_panel(pg)
    caso("S02", "C-03: una oportunidad con el próximo paso vencido y seguimiento reciente no queda en rojo; la ficha lo explica", (True, (True, True, True)), (bool(venc), ok))
    # S03: tarjetas del tablero por etapa con la probabilidad de la etapa junto al semáforo
    ir(pg, "oportunidades"); pg.click("#sub-tablero"); reposo(pg, 300)
    tarjetas = pg.eval_on_selector_all(".tcard", "cs => cs.map(c => { const s = c.querySelector('.tsem .st'); return [Number(c.dataset.id), (s.querySelector('[aria-hidden]') || s).textContent.trim(), c.querySelector('.prob') ? c.querySelector('.prob').textContent.trim() : null]; })")
    cabezas = dict(pg.eval_on_selector_all(".col", "cs => cs.map(c => [c.dataset.etapa, c.querySelector('.col-head .col-prob')?.textContent.trim() ?? null])"))
    esperado, esperado_cab = {}, {}
    for o in X["ops"].values():
        p = X["probabilidad"][o["campos"]["Etapa"]]
        esperado[o["id"]] = [insignia_esperada(o, corte), None]
        if o["abierta"]:
            esperado_cab[o["campos"]["Etapa"]] = f"{pct(p)} de probabilidad" if p is not None else "Sin probabilidad en el catálogo"
        else:
            esperado_cab.setdefault(o["campos"]["Etapa"], "Etapa cerrada")
    # 1.4.1 (m1, visto bueno de Leonardo): la probabilidad va una vez en el encabezado de la columna y no en cada tarjeta
    caso("S03", "C-03, M9 y m1: cada tarjeta del tablero por etapa muestra sólo «Color · N días» (o «hoy»); la probabilidad de la etapa va una vez en el encabezado de su columna y las cerradas dicen «Etapa cerrada»",
         (esperado, esperado_cab), ({i: [s, p] for i, s, p in tarjetas}, cabezas))
    # S04: leyendas y ayuda del semáforo
    ir(pg, "tablero")
    sub = pg.inner_text("#t-semaforo .tarjeta-cab .sub")
    pg.click("#ayudaSemaforo summary"); reposo(pg, 100)
    reglas = pg.locator("#ayudaSemaforo li").all_inner_texts()
    caso("S04", "C-03: la tarjeta del semáforo dice los umbrales y su ayuda explica las seis reglas (seguimiento, cambio de etapa y próximo paso vencido)",
         (True, 6, True, True, True), ("verde de 0 a 15, amarillo de 16 a 30 y rojo más de 30" in sub, len(reglas), any("no cambia el color" in r for r in reglas),
                                       any("mover de etapa reinicia el semáforo" in r for r in reglas), "Amarillo: de 16 a 30 días sin seguimiento." in reglas))
    # G01 a G03: pipeline por tipo de cliente, conectado y cuadrado
    filas = pg.eval_on_selector_all("#pipelineGrupos tbody tr", "rs => rs.map(r => [r.dataset.tipoCliente, r.cells[0].textContent.trim(), r.cells[1].textContent.trim(), r.cells[2].textContent.trim(), Number(r.dataset.n), Number(r.dataset.ponderado)])")
    pie = pg.eval_on_selector("#pipelineGrupos tfoot tr", "r => [r.cells[1].textContent.trim(), r.cells[2].textContent.trim(), Number(r.dataset.n), Number(r.dataset.ponderado)]")
    caso("G01", "C-04: texto de oportunidades abiertas y pipeline ponderado de clientes actuales, prospectos y aliados contra la cuenta independiente (relación de la cuenta)",
         {g: [NOMBRE_GRUPO[g], num(n), miles0(p)] for g, (n, p) in X["grupos"].items()}, {f[0]: f[1:4] for f in filas})
    caso("G02", "C-04: el pie es la cifra del tablero y la suma sin redondear de los grupos es igual al pie",
         (X["cifras"]["abiertas"], X["cifras"]["ponderado"], True, True), (pie[0], pie[1], sum(f[4] for f in filas) == pie[2], abs(sum(f[5] for f in filas) - pie[3]) < 1e-6))
    det, esp = {}, {}
    for g, (n, p) in X["grupos"].items():
        if not n:
            continue
        det[f"{g}/abiertas"] = panel(pg, f"#pipelineGrupos tbody tr[data-tipo-cliente='{g}'] td:nth-child(2) button")[:1]
        det[f"{g}/ponderado"] = cifra(pg, f"#pipelineGrupos tbody tr[data-tipo-cliente='{g}'] td:nth-child(3)")
        esp[f"{g}/abiertas"], esp[f"{g}/ponderado"] = [num(n)], [num(n), miles0(p)] if miles0(p) != "0" else ["no se pulsa", "0"]
    det["total/abiertas"] = panel(pg, "#pipelineGrupos tfoot td:nth-child(2) button")
    det["total/ponderado"] = panel(pg, "#pipelineGrupos tfoot td:nth-child(3) button")
    esp["total/abiertas"], esp["total/ponderado"] = [X["cifras"]["abiertas"]], [X["cifras"]["abiertas"], X["cifras"]["ponderado"]]
    caso("G03", "C-04: cada número del pipeline por tipo de cliente abre su detalle con el mismo conteo y el mismo total; un cero no se pulsa (Z22)", esp, det)
    nota = pg.inner_text("#notaCartera")
    caso("G04", "C-04: la nota de la cartera dice que es de clientes actuales (o cuántos contratos activos no lo son)", True,
         nota == "La cartera (contratos activos) es de clientes actuales." if not X["cartera_no_cliente"] else nota.startswith(f"La cartera es de clientes actuales; {X['cartera_no_cliente']} contrato"))
    # R01 a R05: resumen del seguimiento comercial
    def bloque_res(id_):
        return ({r[0]: r[1] for r in pg.eval_on_selector_all(f"#{id_} tbody tr[data-clave]", "rs => rs.map(r => [r.dataset.clave, r.cells[1].textContent.trim()])")},
                pg.inner_text(f"#{id_} tfoot td:nth-child(2)"))
    caso("R01", "C-04: actividades de los últimos 30 días por tipo y su total contra la cuenta independiente", ({k: num(v) for k, v in X["act_tipo"].items()}, num(sum(X["act_tipo"].values()))), bloque_res("resTipos"))
    # R02 y R03 se retiraron a propósito (M6 de la auditoría de la 1.4.0): el resumen ya no repite la gráfica de actividad
    # por responsable ni la dona del semáforo, cuyos números se comprueban en C04, C08, T02 y T07
    # 1.5.0: el tablero se ordena en Oportunidades, Cartera y Seguimiento, y el resumen va en su sección (antes, en la fila de la meta)
    caso("R06", "M6: el resumen tiene sólo «Actividades por tipo» y «Próximos pasos vencidos» y va en la sección «Seguimiento»",
         (["resTipos", "resVencidos"], "Seguimiento"), (pg.eval_on_selector_all("#t-resumen .res-bloque", "bs => bs.map(b => b.id)"),
                                                pg.eval_on_selector("#t-resumen", "e => [...document.querySelectorAll('h2.seccion')].filter(t => t.compareDocumentPosition(e) & Node.DOCUMENT_POSITION_FOLLOWING).at(-1)?.textContent")))
    caso("R04", "C-04: próximos pasos vencidos por tipo de cliente; el total es el de la gráfica de vencidos", ({k: num(v) for k, v in X["vencidos_grupo"].items()}, num(sum(X["vencidos"].values()))), bloque_res("resVencidos"))
    abre = {}
    for id_ in ("resTipos", "resVencidos"):
        r = pg.locator(f"#{id_} tbody tr[data-clave] button").first
        if r.count():
            abre[id_] = (r.inner_text().strip() == panel(pg, f"#{id_} tbody tr[data-clave] button >> nth=0")[0])
        abre[id_ + "/total"] = pg.inner_text(f"#{id_} tfoot td:nth-child(2)").strip() == panel(pg, f"#{id_} tfoot button")[0]
    caso("R05", "C-04: cada número del resumen abre su detalle con el mismo número de elementos (primer renglón y total de cada bloque)", {k: True for k in abre}, abre)
    # M01 a M04: meta anual
    meta = Decimal(re.search(r"metaAnualMilesDolares: (\d+)", (RAIZ / "config/config.demo.js").read_text(encoding="utf-8")).group(1)) * 1000; dicha = miles0(meta)
    a, p = Decimal(str(X["asegurado"])), Decimal(str(X["potencial"]))
    resto = "excedente" if a + p >= meta else "faltante"
    esperado = {"asegurado": f"{miles0(a)} miles de dólares · {pct(a / meta)} de la meta", "potencial": f"{miles0(p)} miles de dólares · {pct(p / meta)} de la meta",
                resto: f"{miles0(abs(a + p - meta))} miles de dólares"}
    anio = (dt.date(1970, 1, 1) + dt.timedelta(days=corte)).year
    def frases(a_, p_):
        if a_ + p_ >= meta:
            return (f"La cartera asegurada cubre el {pct(a_ / meta)} de la meta de {anio}", f"Con el pipeline ponderado, {miles0(a_ + p_)} miles de dólares: {miles0(a_ + p_ - meta)} por encima de {dicha}.")
        # 1.4.1 (n1): el titular sólo habla de lo asegurado; el faltante con el pipeline va en la línea secundaria
        if a_ <= 0:  # 1.4.1 (p3)
            return (f"No hay cartera asegurada con estos filtros para la meta de {anio}",
                    f"Con el pipeline ponderado faltarían {miles0(meta - a_ - p_)} miles de dólares para llegar a {dicha}." if p_ > 0 else f"Tampoco hay pipeline ponderado; la meta de {dicha} miles de dólares está por cubrir.")
        return (f"La cartera asegurada cubre el {pct(a_ / meta)} de la meta de {anio}", f"Con el pipeline ponderado faltarían {miles0(meta - a_ - p_)} miles de dólares para llegar a {dicha}.")
    tab = {k: espacios(v) for k, v in pg.eval_on_selector_all("#t-meta .meta-c", "cs => cs.map(c => [c.dataset.meta, c.querySelector('.meta-v').innerText])")}
    caso("M01", "C-08, M1 y M2: titular de estado y línea secundaria; asegurado y potencial con su porcentaje y faltante o excedente sin porcentaje combinado",
         (esperado, frases(a, p), True, False), (tab, (espacios(pg.inner_text("#metaTitular")), espacios(pg.inner_text("#metaSecundaria"))), f"Meta anual: {dicha} miles de dólares, inventada para la demostración." in pg.inner_text("#t-meta"),
                                                 pct((a + p) / meta) in pg.inner_text("#t-meta") or "Avance" in pg.inner_text("#t-meta")))
    caso("M04", "M3 y m7: la marca de la meta lleva su nombre «Meta: N», tiene contorno para verse sobre cualquier tramo y la leyenda no usa la raya para el excedente",
         (f"Meta: {dicha}", True, 0), (pg.inner_text("#metaBarra .meta-marca-etq"), pg.eval_on_selector("#metaBarra .meta-marca", "e => getComputedStyle(e).boxShadow !== 'none'"),
                                     pg.locator("#t-meta .meta-ley.meta-excedente").count()))
    b1 = panel(pg, f"#t-meta .meta-c[data-meta='{resto}'] button")
    pg.click(f"#t-meta .meta-c[data-meta='{resto}'] button"); pg.wait_for_selector("#metaOperacion")
    operacion = pg.inner_text("#metaOperacion")
    filtros_txt = pg.inner_text("#drCuerpo")
    cerrar_panel(pg)
    caso("B1", f"B1: «{'Por encima de la meta' if resto == 'excedente' else 'Faltante'}» se pulsa y abre su formación: meta, asegurado y potencial (enlazados), operación escrita y filtros",
         ([miles0(abs(a + p - meta))], True, True),
         (b1, (f"{miles0(a)} + {miles0(p)} − {dicha}" if resto == "excedente" else f"{dicha} − {miles0(a)} − {miles0(p)}") in operacion, "Filtros" in filtros_txt and "Meta anual" in filtros_txt))
    caso("B2", "B2: el tablero dice de qué día son sus cifras, y la hora de la lectura se ve una sola vez, en el encabezado (Z04)", (True, 1, False),
         (bool(re.match(r"^Cifras al \d{1,2} de [a-z]+ de \d{4}\.", pg.inner_text("#horaLectura"))), pg.eval_on_selector_all("[data-hora]", "es => es.filter(e => e.getBoundingClientRect().width && /^Datos leídos a las \\d{2}:\\d{2}$/.test(e.textContent)).length"), "leídos" in pg.inner_text("#v-tablero")))
    aria = pg.get_attribute("#metaBarra", "aria-label")
    caso("M02", "C-08: el asegurado y el potencial son las cifras del tablero, abren su detalle con el mismo total y la barra tiene nombre accesible con las cifras",
         (X["cifras"]["anualizada"], X["cifras"]["ponderado"], X["cifras"]["anualizada"], X["cifras"]["ponderado"], True),
         (tab["asegurado"].split()[0], tab["potencial"].split()[0], panel(pg, "#t-meta .meta-c[data-meta='asegurado'] button")[-1], panel(pg, "#t-meta .meta-c[data-meta='potencial'] button")[-1],
          f"asegurado {miles0(a)}" in aria and f"potencial {miles0(p)}" in aria))
    usuarios = X["usuarios"]
    resp = sorted({usuarios[o["campos"]["Responsable"]] for o in L["Oportunidades"]})[-1]
    pg.select_option("select[data-f='responsable']", resp); reposo(pg, 400)
    fa, fp_ = Decimal(pg.get_attribute("#kpis .kpi[data-kpi='anualizada']", "data-valor")), Decimal(pg.get_attribute("#kpis .kpi[data-kpi='ponderado']", "data-valor"))
    tab_f = {k: espacios(v) for k, v in pg.eval_on_selector_all("#t-meta .meta-c", "cs => cs.map(c => [c.dataset.meta, c.querySelector('.meta-v').innerText])")}
    resto_f = "excedente" if fa + fp_ >= meta else "faltante"
    caso("M03", f"C-08: con el filtro de responsable ({resp}) el avance sigue a las cifras filtradas, el titular y el {resto_f} cuadran y se avisa que la meta es de toda ERA",
         (miles0(fa), miles0(fp_), f"{miles0(abs(fa + fp_ - meta))} miles de dólares", frases(fa, fp_), True),
         (tab_f["asegurado"].split()[0], tab_f["potencial"].split()[0], tab_f.get(resto_f), (espacios(pg.inner_text("#metaTitular")), espacios(pg.inner_text("#metaSecundaria"))), "la meta es de toda ERA" in pg.inner_text("#t-meta")))
    pg.click("#btnQuitar"); reposo(pg, 300)
    # E01: cambios de etapa recientes
    ir(pg, "renovaciones")
    n = int(pg.get_attribute("#cambiosEtapa", "data-n"))
    lis = pg.eval_on_selector_all("#cambiosEtapa li", "ls => ls.map(l => [Number(l.dataset.id), l.innerText])")
    bien = all(f"«{X['ops'][i]['campos']['Etapa']}» el {fecha_es(dia(X['ops'][i]['campos']['FechaEntradaEtapa']))}" in t and usuarios.get(X["ops"][i]["campos"]["Responsable"], "") in t for i, t in lis)
    caso("E01", "C-03 y m4: «Cambios de etapa recientes» tiene las oportunidades que entraron a su etapa en los últimos 7 días, con cuenta, etapa nueva, fecha y responsable; el conteo es un párrafo que cuenta oportunidades",
         (len(X["cambios"]), min(10, len(X["cambios"])), True, True, 0, True),
         (n, len(lis), all(i in X["cambios"] for i, _ in lis), bien, pg.locator("#cambiosEtapa h3").count(),
          pg.inner_text("#cambiosEtapa .cambios-conteo").startswith("1 oportunidad cambió" if n == 1 else f"{num(n)} oportunidades cambiaron de etapa desde el")))
    # J16 a J18: reporte para Dirección separado por tipo de cliente y con la meta
    ir(pg, "reporte")
    rep = {r[0]: r[1:] for r in pg.eval_on_selector_all("#repGrupos tbody tr", "rs => rs.map(r => [r.dataset.tipoCliente, r.cells[1].textContent.trim(), r.cells[2].textContent.trim()])")}
    lectura = pg.inner_text("#repLecturaPipeline")
    caso("J16", "C-04: el reporte trae el pipeline por tipo de cliente igual al tablero y la lectura lo separa en clientes actuales y prospectos",
         ({f[0]: [f[2], f[3]] for f in filas}, True, True), (rep, f"{miles0(X['grupos']['actuales'][1])} en {num(X['grupos']['actuales'][0])} de clientes actuales" in lectura,
                                                              f"{miles0(X['grupos']['prospectos'][1])} en {num(X['grupos']['prospectos'][0])} de prospectos" in lectura))
    barras = pg.eval_on_selector_all("#repGraficaEmbudo .rep-fila", "fs => fs.map(f => [f.dataset.etapa, Number(f.querySelector('.rep-num').textContent), Object.fromEntries([...f.querySelectorAll('.rep-tramo')].map(t => [t.dataset.grupo, Number(t.dataset.n)]))])")
    leyenda = pg.locator("#repLeyendaGrupos .rep-ley-g").all_inner_texts()
    # 1.4.1 (n4 y p2): el número de cada tramo se ve si el tramo mide 14 píxeles o más, en pantalla y en la hoja impresa
    JS_TRAMOS = "() => [...document.querySelectorAll('#repGraficaEmbudo .rep-tramo')].map(t => [t.getBoundingClientRect().width >= 14, getComputedStyle(t.querySelector('.tramo-num')).visibility === 'visible'])"
    tramos_pantalla = pg.evaluate(JS_TRAMOS)
    pg.emulate_media(media="print"); reposo(pg, 200)
    tramos_hoja = pg.evaluate(JS_TRAMOS)
    # En Python, media="null" quita la emulación (None no cambia nada y «screen» haría que page.pdf imprima con estilos de pantalla)
    pg.emulate_media(media="null"); reposo(pg, 200)
    caso("J21", "n4 y p2: cada tramo del embudo del reporte muestra su número si mide 14 píxeles o más y lo oculta si mide menos, en pantalla y en la hoja impresa",
         (True, True, True), (bool(tramos_pantalla), all(w == v for w, v in tramos_pantalla), all(w == v for w, v in tramos_hoja)))
    caso("J17", "C-04 y M5: el embudo del reporte se divide por tipo de cliente; cada tramo cuadra con la cuenta independiente y suma el total de su etapa; la leyenda da el total de cada grupo y cuántas están abiertas",
         ({e: {g: n for g, n in v.items() if n} for e, v in X["embudo_grupos"].items() if sum(v.values())}, True, [f"{NOMBRE_GRUPO[g]}: {num(n)} ({num(X['grupos'][g][0])} {'abierta' if X['grupos'][g][0] == 1 else 'abiertas'})" for g, n in X["grupos_todas"].items() if g != "aliados" or n]),
         ({e: t for e, _, t in barras}, all(sum(t.values()) == n for _, n, t in barras), leyenda))
    rm = {k: espacios(v) for k, v in pg.eval_on_selector_all("#repMeta .meta-c", "cs => cs.map(c => [c.dataset.meta, c.querySelector('.meta-v').innerText])")}
    caso("J18", "C-08, M1 y M2: el reporte trae la meta con las mismas cifras y el mismo titular que el tablero", (esperado, frases(a, p)[0]), (rm, espacios(pg.inner_text("#repMeta-t"))))
    filas_pasos = pg.eval_on_selector_all("#repPasos tbody tr", "rs => rs.filter(r => r.cells.length === 5).map(r => [r.cells[0].textContent, !!r.cells[0].querySelector('.dato-fecha.tarde')])")
    def dia_de(texto):
        m_ = re.match(r"(\d{1,2}) de ([a-z]+) de (\d{4})", texto)
        return (dt.date(int(m_.group(3)), MESES_ES.index(m_.group(2)) + 1, int(m_.group(1))) - dt.date(1970, 1, 1)).days
    caso("J19", "M7: en el reporte cada próximo paso con fecha antes de hoy dice «Vencido» y la columna se llama «Seguimiento»",
         ([dia_de(f) < corte for f, _ in filas_pasos], "Seguimiento"), ([v for _, v in filas_pasos], pg.eval_on_selector("#repPasos thead th:last-child", "e => e.textContent")))


def b_v14_cambio_etapa(navegador, url):
    """C-03: mover de etapa reinicia el semáforo y aparece en «Cambios de etapa recientes» (contexto aparte: escribe en la demostración)."""
    c = navegador.new_context(viewport={"width": 1366, "height": 900}, reduced_motion="reduce")
    p = nueva_pagina(c, "cambio_etapa")
    p.goto(url + "index.html"); esperar_listo(p)
    L = p.evaluate("window.sistemaComercialDemo.exportarListas()")
    X = independiente(L, p.evaluate("window.sistemaComercialDemo.corte()"))
    siguiente = {"Identificado": "Primer contacto", "Primer contacto": "Reunión agendada", "Reunión agendada": "Reunión realizada"}
    cand = [o for o in sorted(X["ops"].values(), key=lambda o: o["id"]) if o["abierta"] and o["sem"] in ("Rojo", "Amarillo") and o["campos"]["Etapa"] in siguiente and not o["campos"].get("CompletarDatos")]
    if not cand:
        caso("S05", "C-03: hay una oportunidad en rojo o amarillo para moverla de etapa", True, False); c.close(); return
    o = cand[0]
    nueva = siguiente[o["campos"]["Etapa"]]
    abrir_ficha(p, o["id"])
    antes = p.inner_text("#fichaMotivo")
    p.click("#drCuerpo button:has-text('Editar oportunidad')"); p.wait_for_selector("#formRegistro")
    p.select_option("#f-Etapa", nueva); reposo(p, 150)
    p.click("#btnRevisar"); p.wait_for_selector("#confirmacion, #resumenErrores", timeout=10000)
    if p.locator("#resumenErrores").count():
        caso("S05", "C-03: el cambio de etapa se guarda", "confirmación", p.inner_text("#resumenErrores")); c.close(); return
    p.click("#btnConfirmar"); p.wait_for_selector("#acuse", timeout=20000)
    p.click("#btnVerFicha"); p.wait_for_selector("#drawer:not([hidden])"); reposo(p, 200)
    despues = p.inner_text("#fichaMotivo")
    cerrar_panel(p)
    p.evaluate("v => { location.hash = 'vista=' + v; }", "renovaciones"); p.wait_for_selector("#v-renovaciones:not([hidden])"); reposo(p, 300)
    li = p.locator(f"#cambiosEtapa li[data-id='{o['id']}']")
    texto = li.inner_text() if li.count() else ""
    caso("S05", f"C-03: al mover OP-{o['id']:03d} de «{o['campos']['Etapa']}» a «{nueva}» el semáforo pasa de {o['sem'].lower()} a verde con el cambio de etapa de hoy y el cambio aparece primero en «Cambios de etapa recientes»",
         (True, True, True, True), (antes.startswith(o["sem"] + ":"), despues.startswith("Verde: El último seguimiento es de hoy: la entrada a la etapa actual"),
                                    f"entró a «{nueva}» el {fecha_es(X['corte'])}" in texto, p.eval_on_selector("#cambiosEtapa li", "l => Number(l.dataset.id)") == o["id"]))
    c.close()


def capturar_elemento(pg, selector, nombre):
    """Captura de un elemento como recorte de la página completa: la captura de un elemento más alto que la ventana
    cambia el tamaño de la ventana un momento y el tablero se vuelve a pintar (el elemento se reemplaza)."""
    # La captura de página completa también cambia el tamaño un momento: se espera el repintado (250 milisegundos) antes y después
    for _ in range(3):
        reposo(pg, 700)
        # Con la página arriba, la cabecera fija queda en su lugar y no tapa el elemento en la captura completa
        caja = pg.eval_on_selector(selector, "e => { scrollTo(0, 0); const r = e.getBoundingClientRect(); return { x: r.left + scrollX, y: r.top + scrollY, width: r.width, height: r.height }; }")
        if caja["width"] > 0 and caja["height"] > 0:
            break
    pg.screenshot(path=str(CAP / f"{nombre}.png"), full_page=True, clip=caja)
    reposo(pg, 700)


def b_v14_capturas(pg):
    """Capturas de lo nuevo de la versión 1.4.0 para la revisión del director de diseño (1366 y 390 píxeles, claro y oscuro)."""
    como(pg, "demo-oid-registra")
    n = 0
    for tema in ("light", "dark"):
        for ancho, alto in ((1366, 900), (390, 844)):
            pg.set_viewport_size({"width": ancho, "height": alto})
            pg.evaluate("t => { document.documentElement.dataset.bsTheme = t; }", tema)
            sufijo = f"{ancho}_{'claro' if tema == 'light' else 'oscuro'}"
            # Al cambiar el ancho, el tablero se vuelve a pintar 250 milisegundos después (repinta las gráficas): se espera
            # a que termine para no capturar un elemento que se está reemplazando
            reposo(pg, 700)
            ir(pg, "tablero"); reposo(pg, 700)
            pg.evaluate("() => { const d = document.querySelector('#ayudaSemaforo'); if (d) d.open = true; }")
            for sel, nombre in (("#t-meta", "meta"), ("#t-grupos", "pipeline_por_tipo_de_cliente"), ("#t-resumen", "resumen_seguimiento"), ("#t-semaforo", "semaforo")):
                if nombre == "semaforo":
                    pg.evaluate("() => { const d = document.querySelector('#ayudaSemaforo'); if (d) d.open = true; }")
                capturar_elemento(pg, sel, f"V14_{nombre}_{sufijo}"); n += 1
            ir(pg, "renovaciones")
            pg.evaluate("() => { document.querySelector('#cambiosEtapa').closest('.tarjeta-sc').id = 'tarjetaCambiosEtapa'; }")
            capturar_elemento(pg, "#tarjetaCambiosEtapa", f"V14_cambios_de_etapa_{sufijo}"); n += 1
            ir(pg, "oportunidades"); pg.click("#sub-tablero"); reposo(pg, 300)
            captura(pg, f"V14_tablero_por_etapa_{sufijo}"); n += 1
            pg.locator(".tcard").first.click(); pg.wait_for_selector("#drawer:not([hidden])"); reposo(pg, 200)
            captura(pg, f"V14_ficha_oportunidad_{sufijo}"); n += 1
            cerrar_panel(pg)
            ir(pg, "reporte"); reposo(pg, 200)
            captura(pg, f"V14_reporte_{sufijo}", completa=True); n += 1
    pg.set_viewport_size({"width": 1366, "height": 900})
    pg.evaluate("() => { document.documentElement.dataset.bsTheme = 'light'; }")
    caso("K05", "Capturas de lo nuevo de la versión 1.4.0 (meta, pipeline por tipo de cliente, resumen, semáforo, cambios de etapa, tablero por etapa, ficha y reporte) en 1366 y 390, claro y oscuro", 32, n)


def b_textos_codigo(pg):
    pg.goto(re.sub(r"index\.html.*", "index.html?codigo=1", pg.url)); esperar_listo(pg)  # el texto con código sólo sale con esa dirección
    como(pg, "demo-oid-registra")
    for v in ["tablero", "oportunidades", "cuentas", "actividades", "renovaciones", "registros"]:
        ir(pg, v)
    L = listas(pg)
    op = next(o for o in L["Oportunidades"] if "<img" in (o["campos"].get("ProximoPaso") or ""))
    ir(pg, "registros")
    pg.locator("#tabla tbody .row-link", has_text=f"OP-{op['id']:03d}").first.click(); pg.wait_for_selector("#drawer:not([hidden])")
    caso("H01", "El texto con código se ve literal en la ficha", True, '<img src=x onerror="window.__inyeccion=1">' in pg.inner_text("#drCuerpo"))
    cerrar_panel(pg)
    ir(pg, "registro")
    pg.click("button[data-tipo='Cuentas']"); pg.wait_for_selector("#formRegistro[data-lista='Cuentas']")
    pg.fill("#f-Title", "<img src=x onerror=window.__inyeccion=2><script>window.__inyeccion=3</script>")
    pg.select_option("#f-Pais", "México"); pg.select_option("#f-TipoCuenta", "Aseguradora"); pg.select_option("#f-Relacion", "Prospecto")
    pg.click("#btnRevisar"); pg.wait_for_selector("#confirmacion"); pg.click("#btnConfirmar"); pg.wait_for_selector("#acuse", timeout=20000)
    pg.click("#btnVerFicha"); pg.wait_for_selector("#drawer:not([hidden])")
    caso("H02", "El nombre con código se guarda y se muestra como texto", True, "<script>window.__inyeccion=3</script>" in pg.inner_text("#drTitulo"))
    cerrar_panel(pg)
    caso("H03", "Ningún texto capturado se ejecutó", None, pg.evaluate("window.__inyeccion ?? null"))
    antes = len(consola)
    pg.evaluate("() => { const s = document.createElement('script'); s.textContent = 'window.__csp = 1'; document.body.append(s); }")
    reposo(pg, 300)
    prov = [c for c in consola[antes:] if "Content Security Policy" in c["texto"]]
    caso("H04", "La política de seguridad de contenido bloquea scripts en línea y el navegador lo informa", (None, True), (pg.evaluate("window.__csp ?? null"), len(prov) >= 1))
    provocados.extend(prov)
    consola[:] = consola[:antes] + [c for c in consola[antes:] if c not in prov]
    fuente = "\n".join(p.read_text(encoding="utf-8") for p in list((RAIZ / "src").rglob("*.js")) + [RAIZ / "index.html", RAIZ / "redirect.html"])
    caso("H05", "El código no usa innerHTML, outerHTML, insertAdjacentHTML, document.write ni eval", [], re.findall(r"innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\(", re.sub(r"//.*", "", fuente)))
    csp = (RAIZ / "index.html").read_text(encoding="utf-8")
    caso("H06", "La política sólo permite scripts propios (estilos en línea sí, por ApexCharts)", True, "script-src 'self';" in csp and "'unsafe-eval'" not in csp and not re.search(r"script-src[^;]*unsafe-inline", csp))


def b_auditoria(pg, salida):
    como(pg, "demo-oid-registra")
    pg.set_viewport_size({"width": 1366, "height": 900})
    ir(pg, "oportunidades")
    pg.click("#sub-tablero"); reposo(pg, 500); lejos(pg)
    tops = pg.evaluate("[...document.querySelectorAll('.col')].map(c => Math.round(c.querySelector('.tcard').getBoundingClientRect().top))")
    caso("J01", "Tablero por etapa: la primera tarjeta de cada columna empieza a la misma altura (N1)", 0, max(tops) - min(tops))
    cortas = pg.eval_on_selector_all(".col.corta", "cs => cs.map(c => [c.dataset.etapa, Number(c.dataset.n), c.querySelector('.col-aviso').innerText])")
    caso("J02", "Columnas con más tarjetas de las que se ven: aviso al pie con su enlace", True, bool(cortas) and all(re.search(r"A la vista, \d+ de \d+", a) and f"Ver las {n} en Registros" in a for _, n, a in cortas))
    caso("J03", "Cada columna es una región desplazable con nombre (N4)", True, pg.eval_on_selector_all(".col-body", "bs => bs.every(b => b.getAttribute('role') === 'region' && b.tabIndex === 0 && /desplaza con las flechas/.test(b.getAttribute('aria-label')))"))
    captura(pg, "J03_tablero_por_etapa_1366_claro")
    if cortas:
        etapa, n, _ = cortas[0]
        pg.locator(f".col[data-etapa='{etapa}'] [data-ver-registros]").click(); pg.wait_for_selector("#v-registros:not([hidden])"); reposo(pg, 300)
        caso("J04", "«Ver las N en Registros» abre los registros filtrados por la etapa", (str(n), etapa), (pg.get_attribute("#tabla", "data-n"), pg.eval_on_selector("select[data-f='etapa']", "s => s.value")))
        pg.click("#btnQuitar"); reposo(pg, 300)
    ir(pg, "registros")
    alturas = pg.evaluate("[...document.querySelectorAll('#tabla tbody tr')].map(r => Math.round(r.getBoundingClientRect().height))")
    caso("J05", "Registros: todos los renglones miden 44 píxeles", [44], sorted(set(alturas)))
    fuera = int(pg.get_attribute("#leyendaColumnas", "data-fuera") or 0)
    caso("J06", "Registros: leyenda con las columnas fuera de la vista y sombra a la derecha", (True, True), (fuera > 0 and f"las {fuera} columnas restantes" in pg.inner_text("#leyendaColumnas"), pg.evaluate("document.querySelector('#regEnvoltura').classList.contains('mas-derecha')")))
    pg.locator("#regWrap").focus()
    for _ in range(5):
        pg.keyboard.press("ArrowRight")
    reposo(pg, 300)
    movido = pg.evaluate("document.querySelector('#regWrap').scrollLeft > 0")
    pg.evaluate("document.querySelector('#regWrap').scrollLeft = 99999"); reposo(pg, 300)
    caso("J07", "Registros: región que se desplaza con el teclado y, al final, sin leyenda ni sombra", (True, True, False), (movido, pg.locator("#leyendaColumnas").is_hidden(), pg.evaluate("document.querySelector('#regEnvoltura').classList.contains('mas-derecha')")))
    ir(pg, "reporte")
    paso = pg.evaluate("(() => { const t = document.querySelector('#repPasos'); const th = [...t.querySelectorAll('thead th')].find(x => x.textContent === 'Paso'); return [Math.round(th.getBoundingClientRect().width), Math.max(...[...t.querySelectorAll('tbody tr')].map(r => r.getBoundingClientRect().height)), getComputedStyle(t).tableLayout]; })()")
    caso("J08", "Reporte: «Paso» de al menos 260 píxeles, renglones de hasta 80 y table-layout fixed (N2)", (True, True, "fixed"), (paso[0] >= 260, paso[1] <= 80, paso[2]))
    caso("J09", "Reporte: fila «Total de oportunidades» en su embudo (N5)", 1, pg.locator("#rep tfoot tr[data-grupo='total']").count())
    pdf = pg.pdf(prefer_css_page_size=True, print_background=True)
    (Path(salida) / "Reporte_para_Direccion_demostracion.pdf").write_bytes(pdf)
    caso("J10", "El reporte se imprime en una sola hoja A4 con el margen de su hoja de estilo (N7)", 1, len(re.findall(rb"/Type\s*/Page(?!s)", pdf)))
    malos = {}
    for v in VISTAS:
        ir(pg, v)
        m = pg.evaluate(JS_OBJETIVOS)
        if m:
            malos[v] = m[:6]
    caso("J11", "Todo control interactivo mide al menos 32 por 32 píxeles en 1366 (N3 y N10)", {}, malos)


def b_capturas(pg):
    desbordes, malos, importes = {}, {}, {}
    n = 0
    como(pg, "demo-oid-registra")
    for tema in ("light", "dark"):
        for ancho, alto in ((1366, 900), (390, 844)):
            pg.set_viewport_size({"width": ancho, "height": alto})
            pg.evaluate("t => { document.documentElement.dataset.bsTheme = t; }", tema)
            for v in VISTAS:
                ir(pg, v)
                reposo(pg, 200)
                captura(pg, f"K_{v}_{ancho}_{'claro' if tema == 'light' else 'oscuro'}", completa=(ancho == 390))
                n += 1
                if ancho == 390 and tema == "light":
                    sobra = pg.evaluate("document.documentElement.scrollWidth - window.innerWidth")
                    if sobra > 1:
                        desbordes[v] = sobra
                    m = pg.evaluate(JS_OBJETIVOS)
                    if m:
                        malos[v] = m[:6]
                    f = pg.evaluate(JS_IMPORTES_FUERA)
                    if f:
                        importes[v] = f
    pg.set_viewport_size({"width": 1366, "height": 900})
    pg.evaluate("() => { document.documentElement.dataset.bsTheme = 'light'; }")
    caso("K01", "Capturas de las ocho vistas en 1366 y 390 píxeles, claro y oscuro", 32, n)
    caso("K02", "Sin desplazamiento horizontal de la página a 390 píxeles", {}, desbordes)
    caso("K03", "Controles de al menos 32 por 32 píxeles también a 390", {}, malos)
    caso("K04", "A 390 píxeles ningún importe ni total queda fuera de la pantalla (N9)", {}, importes)


def b_almacenamiento(pg):
    claves = pg.evaluate("({ local: Object.keys(localStorage).sort(), sesion: Object.keys(sessionStorage) })")
    bases = pg.evaluate("indexedDB.databases ? indexedDB.databases().then(d => d.map(x => x.name)) : []")
    permitidas = {"sistemaComercialERA.tema", "sistemaComercialERA.menuFijo"}
    caso("L01", "Nada de datos de negocio en el navegador: sólo las preferencias de tema y menú", (True, [], []), (set(claves["local"]) <= permitidas, claves["sesion"], bases))


def b_bibliotecas(pg, ctx_nav, url):
    huellas = json.loads((RAIZ / "vendor" / "huellas.json").read_text(encoding="utf-8"))["archivos"]
    malas = [f for f, x in huellas.items() if "sha384-" + base64.b64encode(hashlib.sha384((RAIZ / f).read_bytes()).digest()).decode() != x["sha384"]]
    caso("M01", "Huellas SHA-384 de las bibliotecas (también la de movimiento) iguales a vendor/huellas.json", [], malas)
    html = (RAIZ / "index.html").read_text(encoding="utf-8") + (RAIZ / "redirect.html").read_text(encoding="utf-8")
    caso("M02", "index.html y redirect.html declaran esas huellas como integridad de subrecursos", [], [f for f, x in huellas.items() if f'integrity="{x["sha384"]}"' not in html])
    caso("M03", "El navegador aceptó MSAL 5.30.0, ApexCharts y SheetJS por su integridad", ("5.30.0", "function", "0.18.5"), tuple(pg.evaluate("[window.msal?.version, typeof window.ApexCharts, window.XLSX?.version]")))
    caso("M04", "ApexCharts es la 4.7.0 con licencia MIT (sin la licencia dual de la 5.1.0 en adelante)", ("4.7.0", "MIT"), (huellas["vendor/apexcharts/apexcharts.min.js"]["version"], huellas["vendor/apexcharts/apexcharts.min.js"]["licencia"]))
    p2 = nueva_pagina(ctx_nav, "redirect.html", registrar=False)
    p2.goto(url + "redirect.html"); reposo(p2, 800)
    caso("M05", "La página puente carga el puente de MSAL y, sin respuesta de Entra ID, avisa sin romperse", ("function", True), (p2.evaluate("typeof window.msalRedirectBridge?.broadcastResponseToMainFrame"), "No se pudo completar el inicio de sesión" in p2.inner_text("body")))
    p2.close()


def copia(destino, ajustes):
    shutil.copytree(RAIZ, destino, ignore=shutil.ignore_patterns(".git", "pruebas", "herramientas", "*.md", "__pycache__"))
    for ruta, fn in ajustes.items():
        p = Path(destino) / ruta
        p.write_text(fn(p.read_text(encoding="utf-8")), encoding="utf-8")


INQUILINO, CLIENTE = "00000000-0000-4000-8000-0000000000aa", "00000000-0000-4000-8000-0000000000bb"


def copia_prueba(destino):
    """Copia de la página en el ambiente «prueba» con un registro de Entra ID inventado: al abrirla pide iniciar sesión. Devuelve la carpeta."""
    def llenar_flujos(t):
        return re.sub(r'"<URL del flujo (\w+) de prueba>"', lambda m: f'"https://prueba.environment.api.powerplatform.com/{m.group(1)}"', t)
    copia(destino, {"config/ambiente.js": lambda t: t.replace('"demo"', '"prueba"'),
                    "config/config.prueba.js": lambda t: re.sub(r'cliente: "[^"]*"', f'cliente: "{CLIENTE}"', re.sub(r'inquilino: "[^"]*"', f'inquilino: "{INQUILINO}"', t)),
                    "config/flujos.prueba.js": llenar_flujos})
    return destino


def sin_internet(c):
    """Contesta en el equipo lo que MSAL pide a Microsoft: nada sale a internet. Devuelve las direcciones pedidas y las de autorización."""
    externas, autorizacion = [], []

    def ruta(route):
        r = route.request
        externas.append(r.url.split("?")[0])
        if "/oauth2/v2.0/authorize" in r.url:
            autorizacion.append(r.url)
            return route.abort()
        base = f"https://login.microsoftonline.com/{INQUILINO}"
        if "openid-configuration" in r.url:
            return route.fulfill(status=200, content_type="application/json", body=json.dumps({"authorization_endpoint": f"{base}/oauth2/v2.0/authorize", "token_endpoint": f"{base}/oauth2/v2.0/token", "end_session_endpoint": f"{base}/oauth2/v2.0/logout", "issuer": f"{base}/v2.0", "jwks_uri": f"{base}/discovery/v2.0/keys", "response_types_supported": ["code"], "scopes_supported": ["openid"]}))
        if "discovery/instance" in r.url:
            return route.fulfill(status=200, content_type="application/json", body=json.dumps({"tenant_discovery_endpoint": f"{base}/v2.0/.well-known/openid-configuration", "api-version": "1.1", "metadata": [{"preferred_network": "login.microsoftonline.com", "preferred_cache": "login.windows.net", "aliases": ["login.microsoftonline.com", "login.windows.net", "login.microsoft.com", "sts.windows.net"]}]}))
        return route.abort()
    c.route(re.compile(r"^https://(login\.microsoftonline\.com|[^/]*\.powerplatform\.com|[^/]*\.logic\.azure\.com)/.*"), ruta)
    return externas, autorizacion


def b_copias(navegador, temporal):
    d1 = Path(temporal) / "alterado"
    copia(d1, {"vendor/apexcharts/apexcharts.min.js": lambda t: t + "\n/* alterado */"})
    with ServidorLocal(d1) as u:
        c = navegador.new_context()
        p = nueva_pagina(c, "alterado", registrar=False)
        p.goto(u + "index.html"); esperar_listo(p)
        caso("N01", "Con ApexCharts alterado el navegador no lo ejecuta y el tablero sigue con sus tablas de datos", ("undefined", True, True),
             (p.evaluate("typeof window.ApexCharts"), any("integrity" in x["texto"].lower() for x in provocados if x["pagina"] == "alterado"), "No se cargó la biblioteca de gráficas" in p.inner_text("#v-tablero")))
        c.close()
    d2 = Path(temporal) / "prueba_sin_llenar"
    # El registro de Entra ID ya está en la configuración; la copia lo vacía para comprobar que la guardia sigue
    copia(d2, {"config/ambiente.js": lambda t: t.replace('"demo"', '"prueba"'),
               "config/config.prueba.js": lambda t: re.sub(r'cliente: "[^"]*"', 'cliente: "<identificador de la aplicación (cliente) de prueba>"', t)})
    with ServidorLocal(d2) as u:
        c = navegador.new_context()
        p = nueva_pagina(c, "prueba_sin_llenar", registrar=False)
        p.goto(u + "index.html"); esperar_listo(p, "configuracion")
        txt = p.inner_text("#accesoCaja")
        # Los URL de prueba ya están configurados (herramientas/configurar_flujos.py); falta el registro de la aplicación
        caso("N02", "Modo SharePoint sin registro de la aplicación: «Configuración incompleta» pide el inquilino y la aplicación, no los URL ya configurados", (True, True, False), ("Configuración incompleta" in txt, "entra.cliente" in txt, "flujos.urls.RC_Guardar" in txt))
        p.screenshot(path=str(CAP / "N02_configuracion_incompleta_1366_claro.png"))
        c.close()
    d3 = Path(temporal) / "prueba_llena"
    copia_prueba(d3)
    with ServidorLocal(d3) as u:
        c = navegador.new_context()
        p = nueva_pagina(c, "prueba_llena", registrar=False)
        externas, autorizacion = sin_internet(c)
        p.goto(u + "index.html"); esperar_listo(p, "sesion")
        caso("N03", "Modo SharePoint: MSAL inicia y pide iniciar sesión", True, "Inicia sesión" in p.inner_text("#accesoCaja"))
        # Pantalla de acceso separada del sistema y botón según la guía de marca de Microsoft
        acceso = p.evaluate("""() => {
          const b = document.querySelector('#btnMicrosoft'), r = b.getBoundingClientRect(), cs = getComputedStyle(b);
          const visible = document.querySelector('#acceso').innerText;
          return { app: document.querySelector('#app').hidden, lateral: !!document.querySelector('.sc-lateral').offsetParent,
                   texto: b.innerText.trim(), alto: Math.round(r.height), cuadros: b.querySelectorAll('svg rect').length,
                   fondo: cs.backgroundColor, color: cs.color, entra: /Entra ID|Azure|Active Directory/.test(visible),
                   ambiente: document.querySelector('#accesoAmbiente').innerText, desborde: document.documentElement.scrollWidth > innerWidth };
        }""")
        caso("N03-01", "Sin sesión la pantalla de acceso es independiente: el sistema y la barra lateral no se muestran", (True, False), (acceso["app"], acceso["lateral"]))
        caso("N03-02", "Botón «Iniciar sesión con Microsoft» de 41 píxeles con el logotipo de cuatro cuadros, tema claro #FFFFFF y texto #5E5E5E", ("Iniciar sesión con Microsoft", 41, 4, "rgb(255, 255, 255)", "rgb(94, 94, 94)"),
             (acceso["texto"], acceso["alto"], acceso["cuadros"], acceso["fondo"], acceso["color"]))
        caso("N03-03", "Al usuario no se le nombran Entra ID, Azure ni Active Directory (guía de marca de Microsoft) y se ve el ambiente", (False, "Ambiente de prueba", False), (acceso["entra"], acceso["ambiente"], acceso["desborde"]))
        msal_local = p.evaluate("Object.keys(localStorage).filter(k => k.toLowerCase().includes('msal')).length")
        p.screenshot(path=str(CAP / "N03_inicio_de_sesion_1366_claro.png"))
        for ancho, alto in ((390, 844), (768, 1024), (1920, 1080)):
            p.set_viewport_size({"width": ancho, "height": alto}); reposo(p, 200)
            m = p.evaluate("""() => { const c = document.querySelector('#accesoCaja').getBoundingClientRect(), b = document.querySelector('#btnMicrosoft').getBoundingClientRect();
              return { desborde: document.documentElement.scrollWidth > innerWidth, dentro: c.left >= 0 && c.right <= innerWidth && b.right <= innerWidth && b.bottom <= innerHeight }; }""")
            caso(f"N03-{ancho}", f"Pantalla de acceso a {ancho} por {alto}: sin desborde horizontal y con el botón a la vista sin desplazarse", (False, True), (m["desborde"], m["dentro"]))
            p.screenshot(path=str(CAP / f"N03_inicio_de_sesion_{ancho}_claro.png"))
        p.evaluate("document.documentElement.dataset.bsTheme = 'dark'"); p.set_viewport_size({"width": 1366, "height": 900}); reposo(p, 200)
        caso("N03-oscuro", "Tema oscuro: botón de Microsoft #2F2F2F con texto blanco", ("rgb(47, 47, 47)", "rgb(255, 255, 255)"),
             tuple(p.evaluate("(() => { const cs = getComputedStyle(document.querySelector('#btnMicrosoft')); return [cs.backgroundColor, cs.color]; })()")))
        p.screenshot(path=str(CAP / "N03_inicio_de_sesion_1366_oscuro.png"))
        p.evaluate("document.documentElement.dataset.bsTheme = 'light'")
        p.click("#btnMicrosoft"); reposo(p, 2500)
        caso("N04", "Al iniciar sesión MSAL va al punto de autorización de Entra ID del inquilino", True, bool(autorizacion))
        if autorizacion:
            q = parse_qs(urlparse(autorizacion[0]).query)
            g = lambda k: (q.get(k) or [None])[0]
            caso("N05", "Código de autorización con PKCE (S256)", ("code", "S256", True), (g("response_type"), g("code_challenge_method"), bool(g("code_challenge"))))
            caso("N06", "URI de redirección: la página puente, absoluta y exacta", u + "redirect.html", g("redirect_uri"))
            caso("N07", "Pide el alcance de Power Automate (audiencia de los flujos) y no el de Graph", (CLIENTE, True, False), (g("client_id"), "service.flow.microsoft.com" in (g("scope") or ""), "graph.microsoft.com" in (g("scope") or "")))
            caso("N08", "Autoridad del inquilino (no «common»)", True, urlparse(autorizacion[0]).path.startswith(f"/{INQUILINO}/oauth2/v2.0/authorize"))
        caso("N09", "Ninguna solicitud salió a internet: todas se interceptaron en el equipo", True, all(x.startswith("https://login.microsoftonline.com") for x in externas))
        caso("N10", "MSAL no dejó nada en localStorage (la caché está en sessionStorage)", 0, msal_local)
        c.close()


def b_estados(navegador, url):
    c = navegador.new_context(viewport={"width": 1366, "height": 900})
    p = nueva_pagina(c, "estados", registrar=False)
    p.goto(url + "index.html?latencia=900"); esperar_listo(p)
    p.evaluate("document.body.dataset.listo = 'esperando'")
    p.click("#btnActualizar"); reposo(p, 250)
    caso("O01", "Al actualizar se ve la barra «actualizando» sin perder la vista", (True, True), (p.locator("#actualizando").is_visible(), p.locator("#v-tablero").is_visible()))
    p.screenshot(path=str(CAP / "O01_actualizando_1366_claro.png"))
    esperar_listo(p)
    p.evaluate("window.sistemaComercialDemo.limitar({ solicitudes: 200, retryAfter: 1, estado: 503 })")
    p.evaluate("document.body.dataset.listo = 'esperando'")
    t0 = time.time()
    hora = p.inner_text(".sc-cabecera [data-hora]")
    p.click("#btnActualizar"); p.wait_for_selector("#avisoLectura:not([hidden])", timeout=60000); esperar_listo(p)
    caso("O02", "SharePoint no disponible: dos reintentos de lectura (2 y 5 segundos); los datos siguen a la vista con su hora y un aviso con botón (Z02)", (True, True, hora, True, True),
         (time.time() - t0 >= 6, p.locator("#v-tablero").is_visible(), p.inner_text(".sc-cabecera [data-hora]"), "No se pudieron actualizar los datos" in p.inner_text("#avisoLectura"), p.locator("#btnReintentar").is_visible()))
    p.screenshot(path=str(CAP / "O02_error_de_lectura_1366_claro.png"))
    p.evaluate("window.sistemaComercialDemo.limitar({ solicitudes: 0 })")
    p.evaluate("document.body.dataset.listo = 'esperando'"); p.click("#btnReintentar"); esperar_listo(p); reposo(p)
    caso("O03", "«Volver a intentar» recupera la lectura y quita el aviso", (True, False), (p.locator("#v-tablero").is_visible(), p.locator("#avisoLectura").is_visible()))
    p.evaluate("window.sistemaComercialDemo.limitar({ solicitudes: 200, retryAfter: 0, estado: 503 })")
    como(p, "demo-oid-consulta", "error")
    sin_datos = (p.inner_text("#v-estado h2") == "Sin conexión con el sistema", p.locator(".view:not([hidden])").count(), p.inner_text(".sc-cabecera [data-hora]"))
    p.evaluate("window.sistemaComercialDemo.limitar({ solicitudes: 0 })"); p.click("#v-estado button"); esperar_listo(p); reposo(p)
    caso("O03b", "Si falla la primera lectura de otra persona no queda ningún dato de la anterior: estado claro con botón, que la recupera", ((True, 0, ""), True), (sin_datos, p.locator("#v-tablero").is_visible()))
    como(p, "demo-oid-registra")
    L = p.evaluate("window.sistemaComercialDemo.exportarListas()")
    usuarios = {u["id"]: u["campos"]["Title"] for u in L["UsuariosSitio"]}
    vacia = next(((e, r) for e in ["Cerrado ganado", "Negociación", "Propuesta enviada"] for r in sorted(set(usuarios.values())) if not any(o["campos"]["Etapa"] == e and usuarios.get(o["campos"]["Responsable"]) == r for o in L["Oportunidades"]) and any(usuarios.get(o["campos"]["Responsable"]) == r for o in L["Oportunidades"])), None)
    if vacia:
        p.goto(url + f"index.html#vista=registros&etapa={vacia[0]}&responsable={vacia[1]}"); esperar_listo(p); reposo(p, 300)
        caso("O04", "Filtros desde la dirección y combinación sin resultados: aviso «Ningún elemento cumple estos filtros»", (vacia[0], True), (p.eval_on_selector("select[data-f='etapa']", "s => s.value"), p.locator("#vacio").is_visible()))
        p.screenshot(path=str(CAP / "O04_sin_resultados_1366_claro.png"))
    c.close()


def b_catalogos(navegador, url):
    """R21: los catálogos se cambian sólo con Administra, por RC_Guardar, y quedan en Movimientos."""
    c = navegador.new_context(viewport={"width": 1366, "height": 900}, reduced_motion="reduce")
    p = nueva_pagina(c, "catalogos")
    p.goto(url + "index.html#vista=registro"); esperar_listo(p)
    r = flujo(p, "RC_Guardar", {"lista": "CatalogoEtapas", "accion": "crear", "campos": {"Title": "Etapa inventada", "Orden": 99}})
    caso("R21-01", "Registra pide cambiar un catálogo al flujo: 403 sinPermisoCatalogo", (403, "sinPermisoCatalogo"), (r["estado"], r["cuerpo"].get("codigo")))
    como(p, "demo-oid-administra")
    ir(p, "registro")
    caso("R21-02", "Administra ve los dos catálogos entre los tipos de registro", 2, p.locator(".form-tipos button[data-tipo^='Catalogo']").count())
    p.click(".form-tipos button[data-tipo='CatalogoEtapas']")
    p.wait_for_selector("#selCatalogo"); p.select_option("#selCatalogo", label="Propuesta enviada"); reposo(p)
    antes = p.input_value("#f-Probabilidad")
    p.fill("#f-Probabilidad", "0.55")
    p.click("#btnRevisar"); p.wait_for_selector("#btnConfirmar")
    confirmacion = p.inner_text("#tablaConfirmacion")
    captura(p, "R21_confirmacion_catalogo_1366_claro")
    p.click("#btnConfirmar"); p.wait_for_selector("#acuse", timeout=15000)
    L = listas(p)
    mov = [m for m in L["Movimientos"] if m["campos"]["ListaElemento"] == "CatalogoEtapas"]
    cambio = json.loads(mov[-1]["campos"]["CamposCambiados"]) if mov else {}
    caso("R21-03", "Administra cambia la probabilidad de «Propuesta enviada»: confirmación con antes y ahora, versión 2.0 y movimiento", (True, "2.0", 1, "demo-oid-administra", {"antes": float(antes), "despues": 0.55}),
         ("55 %" in confirmacion and f"{float(antes) * 100:g} %" in confirmacion, p.get_attribute("#acuse", "data-version"), len(mov), mov[-1]["campos"]["RealizadoPorOid"] if mov else None, cambio.get("Probabilidad")))
    etapa = next(e for e in L["CatalogoEtapas"] if e["campos"]["Title"] == "Propuesta enviada")
    caso("R21-04", "El catálogo quedó con 0.55 y el dueño de los flujos como autor en SharePoint", (0.55, "demo-oid-propietario-flujos"), (etapa["campos"]["Probabilidad"], etapa["modificadoPorOid"]))
    captura(p, "R21_acuse_catalogo_1366_claro")

    # El 23 de diciembre de 2026 se desmarcó sin querer «Es abierta» de «Identificado» y el tablero de producción bajó de 65 a 12 abiertas
    def revisar(etapa, cambio):
        ir(p, "tablero"); reposo(p); ir(p, "registro")
        p.click(".form-tipos button[data-tipo='CatalogoEtapas']"); p.wait_for_selector("#selCatalogo"); p.select_option("#selCatalogo", label=etapa); reposo(p)
        cambio(); p.click("#btnRevisar"); p.wait_for_selector("#btnConfirmar"); reposo(p)
    abiertas = [o for o in L["Oportunidades"] if o["campos"]["Etapa"] not in ("Cerrado ganado", "Cerrado perdido")]
    pierde = sum(o["campos"]["Etapa"] == "Identificado" for o in abiertas)
    revisar("Identificado", lambda: p.uncheck("#f-EsAbierta"))
    fila = p.locator("#tablaEfecto tbody tr").first.locator("td").all_inner_texts()
    caso("R21-05", "Desmarcar «Es abierta» dice, antes de guardar, cuántas oportunidades dejan de contarse", (True, ["Oportunidades abiertas", str(len(abiertas)), str(len(abiertas) - pierde)], "avisoEfecto"),
         (f"{pierde} oportunidades dejarán de contarse como abiertas." in p.inner_text("#avisoEfecto"), fila, p.get_attribute("#btnConfirmar", "aria-describedby")))
    captura(p, "R21_aviso_efecto_1366_claro")
    p.click("#btnVolverEditar"); p.wait_for_selector("#f-EsAbierta"); p.check("#f-EsAbierta"); p.fill("#f-Orden", "7"); p.click("#btnRevisar"); p.wait_for_selector("#btnConfirmar"); reposo(p)
    caso("R21-06", "Un cambio que no mueve las cifras lo dice y no alarma", ("Las cifras del tablero no cambian.", 0), (p.inner_text("#sinEfecto"), p.locator("#avisoEfecto").count()))
    p.click("#btnVolverEditar"); p.wait_for_selector("#btnVaciar"); p.click("#btnVaciar"); reposo(p)

    # Un servicio desmarcado en «Activo» se seguía ofreciendo en oportunidades y contratos
    usado = next(o for o in L["Oportunidades"] if o["campos"].get("Servicio"))
    servicio = next(s["campos"]["Title"] for s in L["CatalogoServicios"] if int(s["id"]) == int(usado["campos"]["Servicio"]))
    ir(p, "tablero"); reposo(p); ir(p, "registro")
    p.click(".form-tipos button[data-tipo='CatalogoServicios']"); p.wait_for_selector("#selCatalogo"); p.select_option("#selCatalogo", label=servicio); reposo(p)
    p.uncheck("#f-Activo"); p.click("#btnRevisar"); p.wait_for_selector("#btnConfirmar"); p.click("#btnConfirmar"); p.wait_for_selector("#acuse", timeout=15000)
    p.click(".form-tipos button[data-tipo='Oportunidades']"); p.wait_for_selector("#f-Servicio"); reposo(p)
    nueva = p.locator("#f-Servicio option").all_inner_texts()
    ir(p, "registros"); reposo(p); p.select_option("#selLista", "Oportunidades"); reposo(p)
    p.fill("#buscaRegistros", f"OP-{int(usado['id']):03d}"); reposo(p); p.locator("#tabla .row-link").first.click(); p.wait_for_selector("#drawer:not([hidden])")
    p.locator("#drawer button", has_text="Editar oportunidad").click(); p.wait_for_selector("#f-Servicio"); reposo(p)
    suyo = p.locator("#f-Servicio option:checked").inner_text()
    caso("R21-07", "Un servicio desactivado ya no se ofrece en una oportunidad nueva, y la que ya lo tenía lo conserva", (False, servicio), (servicio in nueva, suyo))
    c.close()


def b_incidencias(navegador, url):
    """R22 (versión 1.6.0): «Reportar un problema» prepara un correo con lo escrito y los datos técnicos. La demostración sólo lo enseña;
    para probar el camino real sin salir a ningún lado, la página cree que no es demostración y el clic del correo se anota y se detiene."""
    c = navegador.new_context(viewport={"width": 1366, "height": 900}, reduced_motion="reduce")
    p = nueva_pagina(c, "incidencias")
    p.goto(url + "index.html#vista=cuentas"); esperar_listo(p)
    pie = p.eval_on_selector_all(".sc-pie-lateral .sc-item", "l => l.map(e => e.textContent)")
    caso("R22-01", "Al pie del menú están el manual y el reporte, para todos los roles", (["Manual de uso", "Reportar un problema"], "manual.html"), (pie[:2], p.get_attribute("#ligaManual", "href")))
    p.click("#btnReportar"); p.wait_for_selector("#formIncidencia"); reposo(p)
    tecnicos = dict(zip(p.locator(".inc-tecnicos dt").all_inner_texts(), p.locator(".inc-tecnicos dd").all_inner_texts()))
    caso("R22-02", "El panel dice quién lo atiende y qué datos se agregan solos", ("Lo atiende Administración de demostración", "Cuentas", "Ninguno"), (p.inner_text("#drSub"), tecnicos.get("Sección"), tecnicos.get("Último error")))
    captura(p, "R22_reportar_1366_claro")
    p.click("#btnPrepararReporte"); p.wait_for_selector("#inc_quePaso_msg"); reposo(p)
    caso("R22-03", "Vacío no se prepara: marca las cuatro respuestas que faltan y lleva a la primera", (4, "inc_quePaso", "true"), (p.locator("#formIncidencia .msg").count(), p.evaluate("document.activeElement.id"), p.get_attribute("#inc_quePaso", "aria-invalid")))
    p.fill("#inc_quePaso", "La página no guarda. Sale un aviso."); p.fill("#inc_queHacia", "Registraba una cuenta & su contacto"); p.select_option("#inc_afecta", label="A una persona o una función"); p.select_option("#inc_cuando", label="Hoy")
    p.click("#drCerrar"); p.wait_for_selector("#drawer", state="hidden"); p.click("#btnReportar"); p.wait_for_selector("#formIncidencia")
    caso("R22-04", "Cerrar el panel no pierde lo escrito", "La página no guarda. Sale un aviso.", p.input_value("#inc_quePaso"))
    p.click("#btnPrepararReporte"); p.wait_for_selector("#incTexto"); reposo(p); texto = p.inner_text("#incTexto")
    caso("R22-05", "La demostración enseña el reporte y dice que no se manda", (True, "En la demostración no se manda nada", 0),
         (all(x in texto for x in ("Sistema comercial: algo falla. La página no guarda", "Registraba una cuenta & su contacto", "Para cuándo hace falta: Hoy", "Sección: Cuentas")), p.inner_text("#drSub"), p.locator("#btnAbrirCorreo").count()))
    captura(p, "R22_reporte_listo_1366_claro")
    p.click("#btnCorregirReporte"); p.wait_for_selector("#formIncidencia")
    caso("R22-06", "«Corregir» regresa con las respuestas puestas", ("medio", "alta"), (p.input_value("#inc_afecta"), p.input_value("#inc_cuando")))
    p.click("#btnPrepararReporte"); p.wait_for_selector("#incTexto"); p.click("#drCerrar"); p.wait_for_selector("#drawer", state="hidden"); p.click("#btnReportar"); p.wait_for_selector("#formIncidencia")
    caso("R22-10", "Lo que ya se preparó no reaparece en el siguiente reporte", ("falla", "", ""), (p.input_value("#inc_tipo"), p.input_value("#inc_quePaso"), p.input_value("#inc_afecta")))
    c.close()

    c = navegador.new_context(viewport={"width": 390, "height": 844}, reduced_motion="reduce")
    p = nueva_pagina(c, "incidencias-correo")
    p.route("**/src/vistas/incidencia.js", lambda r: r.fulfill(content_type="text/javascript", body=(Path(__file__).resolve().parents[2] / "src/vistas/incidencia.js").read_text(encoding="utf-8").replace('S.config.modo === "demo"', "false")))
    p.add_init_script("window.correos = []; addEventListener('click', e => { const a = e.target.closest?.('a[href^=\"mailto:\"]'); if (a) { window.correos.push(a.href); e.preventDefault(); } }, true);")
    p.goto(url + "index.html#vista=tablero"); esperar_listo(p); p.click("#btnMenu"); p.click("#btnReportar"); p.wait_for_selector("#formIncidencia"); reposo(p)
    caso("R22-07", "En el teléfono el panel abre desde el menú y no desborda", (False, True), (p.evaluate("document.documentElement.scrollWidth > innerWidth || document.querySelector('#drawer').scrollWidth > innerWidth"), p.locator("#btnMenu").get_attribute("aria-expanded") == "false"))
    captura(p, "R22_reportar_390_claro")
    p.fill("#inc_quePaso", "No abre."); p.fill("#inc_queHacia", "Entraba."); p.select_option("#inc_afecta", "bajo"); p.select_option("#inc_cuando", "baja"); p.click("#btnPrepararReporte"); p.wait_for_selector("#btnAbrirCorreo"); reposo(p)
    correos = p.evaluate("window.correos")
    caso("R22-08", "Fuera de la demostración abre un solo correo, dirigido a quien atiende, y dice que falta enviarlo", (1, True, "Falta enviarlo desde tu correo"),
         (len(correos), correos and correos[0].startswith("mailto:administra@example.com?subject=Sistema%20comercial"), p.inner_text("#drTitulo")))
    captura(p, "R22_falta_enviarlo_390_claro")
    p.click("#btnCorregirReporte"); p.wait_for_selector("#formIncidencia"); p.fill("#inc_quePaso", "á" * 2000); p.click("#btnPrepararReporte"); p.wait_for_selector("#btnAbrirCorreo"); reposo(p)
    correos = p.evaluate("window.correos")
    caso("R22-09", "Un reporte que no cabe en el enlace se avisa y el correo pide pegarlo", (True, True), (len(correos[-1]) < 2048 and "p%C3%A9galo" in correos[-1], "ya está copiado" in p.inner_text("#incAviso")))
    c.close()


def b_sin_meta(navegador, url):
    """R23 (versión 1.6.0): sin meta en la configuración, como en producción, ni el tablero ni el reporte la mencionan; y la demostración no
    enseña el texto de la prueba de seguridad."""
    for ancho, alto in ((1366, 900), (390, 844)):
        c = navegador.new_context(viewport={"width": ancho, "height": alto}, reduced_motion="reduce"); p = nueva_pagina(c, f"sin-meta-{ancho}")
        p.route("**/config/config.demo.js", lambda r: r.fulfill(content_type="text/javascript", body=re.sub(r"metaAnualMilesDolares: \d+", "metaAnualMilesDolares: null", (RAIZ / "config/config.demo.js").read_text(encoding="utf-8"))))
        p.goto(url + "index.html"); esperar_listo(p); reposo(p); tablero = p.inner_text("#v-tablero"); cifras = p.locator("#kpis .kpi").count(); captura(p, f"R23_sin_meta_{ancho}_claro")
        ir(p, "reporte"); p.wait_for_selector("#repKpis"); reporte = p.inner_text("#v-reporte")
        caso("R23-01", f"Sin meta, el tablero y el reporte conservan sus cifras y no hablan de ella ({ancho} píxeles)", (0, 6, [], False),
             (p.locator("#t-meta, #repMeta").count(), cifras, [n for n, t in (("tablero", tablero), ("reporte", reporte)) if re.search(r"\bmeta\b", t, re.I)], p.evaluate("document.documentElement.scrollWidth > innerWidth")))
        c.close()
    # La meta de la demostración queda por cubrir (M01 a B1); aquí, una que ya se rebasó
    c = navegador.new_context(viewport={"width": 1366, "height": 900}, reduced_motion="reduce"); p = nueva_pagina(c, "meta-cubierta")
    p.route("**/config/config.demo.js", lambda r: r.fulfill(content_type="text/javascript", body=re.sub(r"metaAnualMilesDolares: \d+", "metaAnualMilesDolares: 1000", (RAIZ / "config/config.demo.js").read_text(encoding="utf-8"))))
    p.goto(url + "index.html"); esperar_listo(p); d = p.eval_on_selector("#t-meta", "e => ({ ...e.dataset })"); resto = miles0(Decimal(d["asegurado"]) + Decimal(d["potencial"]) - 1000000)
    dicho = espacios(p.inner_text("#metaSecundaria")); numero = panel(p, "#t-meta .meta-c[data-meta='excedente'] button"); p.click("#t-meta .meta-c[data-meta='excedente'] button"); p.wait_for_selector("#metaOperacion")
    caso("R23-03", "Con la meta rebasada, el tablero dice por cuánto y la cifra abre su operación", (True, resto, True), (dicho.endswith(f": {resto} por encima de 1,000."), numero[0], f"− 1,000 = {resto}" in p.inner_text("#metaOperacion")))
    c.close()
    c = navegador.new_context(viewport={"width": 1366, "height": 900}, reduced_motion="reduce"); p = nueva_pagina(c, "sin-codigo"); p.goto(url + "index.html"); esperar_listo(p)
    caso("R23-02", "La demostración pública no trae el texto de la prueba de seguridad en ningún registro", False, "__inyeccion" in p.evaluate("JSON.stringify(window.sistemaComercialDemo.exportarListas())"))
    c.close()


def b_inactividad(navegador, url):
    """R01: aviso un minuto antes (aquí acortado con ?inactividad=) y cierre que borra datos y token."""
    c = navegador.new_context(viewport={"width": 1366, "height": 900}, reduced_motion="reduce")
    p = nueva_pagina(c, "inactividad")
    p.goto(url + "index.html?inactividad=8#vista=oportunidades"); esperar_listo(p)
    p.wait_for_selector("body[data-aviso-inactividad='1']", state="attached", timeout=15000)
    caso("R01-01", "Antes del cierre aparece el aviso con cuenta regresiva y el botón «Seguir trabajando»", (True, True, True),
         (p.locator("#avisoSesion").is_visible(), bool(re.search(r"\d+ segundos?", p.inner_text("#avisoCuenta"))), p.evaluate("document.activeElement?.id") == "btnSeguir"))
    captura(p, "R01_aviso_inactividad_1366_claro")
    p.click("#btnSeguir"); reposo(p, 300)
    caso("R01-02", "«Seguir trabajando» cierra el aviso y la sesión sigue con sus datos", (True, "1", True), (p.locator("#avisoSesion").is_hidden(), p.get_attribute("body", "data-listo"), p.locator("#v-oportunidades").is_visible()))
    t0 = time.time()
    p.wait_for_selector("body[data-listo='inactividad']", state="attached", timeout=20000)
    transcurrido = time.time() - t0
    vistas_con_algo = p.evaluate("[...document.querySelectorAll('.view')].filter(v => v.childElementCount > 0).map(v => v.id)")
    token = p.evaluate("window.sistemaComercialDemo.flujo('RC_Consultar', {}).then(() => 'respondió').catch(e => String(e.message))")
    caso("R01-03", "Sin actividad se cierra la sesión: estado claro, vistas, menú y filtros vacíos, y la dirección sin filtros", (True, [], 0, True, ""),
         ("se cerró por inactividad" in p.inner_text("#accesoCaja") and p.locator("#app").is_hidden(), vistas_con_algo, p.locator("#menu .sc-item").count(), p.locator("#filtros").is_hidden(), p.evaluate("location.hash")))
    caso("R01-04", "El token se borró: la siguiente llamada al flujo ya no tiene sesión", "No hay sesión iniciada.", token)
    caso("R01-05", "El cierre ocurrió al vencer el plazo y no antes", True, 5 <= transcurrido <= 12)
    captura(p, "R01_sesion_cerrada_1366_claro")
    p.click("#btnVolverEntrar"); esperar_listo(p)
    caso("R01-06", "«Volver a entrar» abre de nuevo el sistema", True, p.locator("#v-tablero, #v-oportunidades").first.is_visible())
    c.close()


def b_datos_reales(salida, libro):
    if not libro:
        # Sin el libro (GitHub Actions): revisión genérica de correos fuera de los dominios de ejemplo y secretos
        subprocess.run([sys.executable, "-X", "utf8", "-I", str(RAIZ / "pruebas" / "buscar_datos_reales.py"), "--raiz", str(RAIZ), "--extra", str(salida), "--salida", str(Path(salida) / "busqueda_datos_reales.json")], capture_output=True, text=True, encoding="utf-8")
        res = json.loads((Path(salida) / "busqueda_datos_reales.json").read_text(encoding="utf-8"))
        caso("P01", "Revisión genérica sin el libro: cero correos reales, tokens, llaves o secretos en el repositorio y los resultados", 0, res["hallazgos"])
        return
    subprocess.run([sys.executable, "-X", "utf8", str(RAIZ / "pruebas" / "buscar_datos_reales.py"), "--raiz", str(RAIZ), "--libro", libro, "--extra", str(salida), "--salida", str(Path(salida) / "busqueda_datos_reales.json")], capture_output=True, text=True, encoding="utf-8")
    res = json.loads((Path(salida) / "busqueda_datos_reales.json").read_text(encoding="utf-8"))
    caso("P01", "Cero correos, teléfonos, nombres de personas o de empresas del pipeline en el repositorio y en los resultados", 0, res["hallazgos"])
    caso("P02", "La búsqueda comparó contra los cuatro tipos de valores del libro", True, all(res["valores_buscados"].get(k, 0) > 0 for k in ("correo", "telefono", "persona", "empresa")))


def main():
    global CAP
    a = argparse.ArgumentParser()
    a.add_argument("--salida", required=True)
    a.add_argument("--libro")
    a.add_argument("--parte", type=int, choices=(1, 2, 3, 4), help="sólo una de las cuatro partes, que no dependen entre sí (las corre a la vez correr_partes.py)")
    a.add_argument("--navegador", help="dirección de un servidor de Playwright con el navegador ya abierto (la usa correr_partes.py)")
    args = a.parse_args()
    salida = Path(args.salida).resolve()
    CAP = salida / "capturas"
    CAP.mkdir(parents=True, exist_ok=True)
    inicio = dt.datetime.now()
    temporal = tempfile.mkdtemp(prefix="sistema_comercial_e2e_")
    try:
        with ServidorLocal(RAIZ) as url, sync_playwright() as p:
            nav = p.chromium.connect(args.navegador) if args.navegador else p.chromium.launch(channel="msedge", headless=True, args=["--disable-gpu", "--disable-extensions"])
            ctx = nav.new_context(viewport={"width": 1366, "height": 900}, accept_downloads=True, reduced_motion="reduce")
            pg = nueva_pagina(ctx, "principal")
            toca = lambda n: args.parte in (None, n)
            if toca(1):
                bloque("A", b_roles, pg, url)
                bloque("B", b_lateral, pg)
                X = None
                try:
                    X = b_cuadre(pg)
                except Exception as e:
                    caso("C-excepcion", "El bloque de cuadre terminó sin excepción", "sin excepción", f"{type(e).__name__}: {str(e)[:300]}"); traceback.print_exc()
                if X:
                    bloque("T", b_graficas, pg, X)
                    bloque("X", b_cruce, pg, X)
                bloque("U", b_abreviaturas, pg)
            else:
                pg.goto(url + "index.html"); esperar_listo(pg)
            if toca(2):
                id_op = None
                try:
                    id_op = b_formulario(pg)
                except Exception as e:
                    caso("D-excepcion", "El bloque del formulario terminó sin excepción", "sin excepción", f"{type(e).__name__}: {str(e)[:300]}"); traceback.print_exc()
                if id_op:
                    bloque("E", b_edicion_conflicto, pg, id_op)
                bloque("F", b_rechazos, pg)
                bloque("G", b_descargas, pg, ctx)
                bloque("W", b_registros_vacio, pg)
                bloque("D14", b_resumen_errores, pg)
                bloque("U02", b_terminos, pg)
                bloque("V", b_teclado_graficas, pg)
                bloque("Y", b_cruce_total, pg)
                bloque("Z", b_color_y_formato, pg)
                bloque("J2", b_reporte_v2, pg, salida, url)
                bloque("N1", b_enrutador_rol, pg)
                bloque("N2", b_foco_tras_filtrar, pg)
            if toca(3):
                bloque("N3", b_contraste, pg)
                bloque("N4", b_decimales, pg)
                bloque("N6", b_menores_v3, pg)
                bloque("V4", b_v4, pg, salida)
                bloque("V5", b_v5, pg)
                bloque("V14", b_v14, pg)
                bloque("V14C", b_v14_capturas, pg)
                bloque("H", b_textos_codigo, pg)
            if toca(4):
                bloque("J", b_auditoria, pg, salida)
                bloque("K", b_capturas, pg)
                bloque("L", b_almacenamiento, pg)
                bloque("M", b_bibliotecas, pg, ctx, url)
                bloque("A06", b_foco_inicial, nav, url)
                bloque("VA", b_version_app, nav, url)
                bloque("CD", b_completar_datos, nav, url)
                bloque("S05", b_v14_cambio_etapa, nav, url)
                bloque("O", b_estados, nav, url)
                bloque("R21", b_catalogos, nav, url)
                bloque("R22", b_incidencias, nav, url)
                bloque("R23", b_sin_meta, nav, url)
                bloque("R01", b_inactividad, nav, url)
                bloque("N", b_copias, nav, temporal)
            ctx.close()
            nav.close()
        if args.parte in (None, 4):
            bloque("P", b_datos_reales, salida, args.libro)
    finally:
        shutil.rmtree(temporal, ignore_errors=True)
    caso("Q01", "Consola sin errores en el recorrido principal", [], [c for c in consola if c["tipo"] in ("error", "pageerror")])
    caso("Q02", "Consola sin advertencias en el recorrido principal", [], [c for c in consola if c["tipo"] == "warning"])
    ok = sum(1 for r in resultados if r["ok"])
    fin = dt.datetime.now()
    (salida / "resultados.json").write_text(json.dumps({"inicio": inicio.isoformat(timespec="seconds"), "fin": fin.isoformat(timespec="seconds"), "aprobados": ok, "total": len(resultados), "casos": resultados}, ensure_ascii=False, indent=2), encoding="utf-8")
    (salida / "bitacora_consola.json").write_text(json.dumps({"recorrido_principal": consola, "provocados_en_pruebas_aisladas": provocados}, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"\nAprobados: {ok} de {len(resultados)} ({inicio:%H:%M:%S} a {fin:%H:%M:%S})")
    sys.exit(0 if ok == len(resultados) else 1)


if __name__ == "__main__":
    main()
