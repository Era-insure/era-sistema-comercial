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
from urllib.parse import urlparse, parse_qs, parse_qsl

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


# Formatos de la versión 2 (defecto 10): cifras y totales sin decimales; un decimal en montos
# individuales, y sin él cuando son enteros (1.9.0)
def miles0(x):
    return f"{(Decimal(str(x)) / 1000).quantize(Decimal('1'), rounding=ROUND_HALF_UP):,}"


def miles1(x):
    return miles(x)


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
        "corte": corte, "ops": {o["id"]: o for o in ops}, "contratos": {c["id"]: c for c in cts}, "probabilidad": {e: et[e].get("Probabilidad") for e in et},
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
    pg.wait_for_selector(f"body[data-listo='{valor}']", state="attached", timeout=timeout)


# Los cinco filtros van en el botón «Filtrar» del encabezado (1.9.0). Se quedan abiertos al elegir, para poner varios
def abrir_filtros(pg):
    if not pg.locator("#filtros").is_visible():
        pg.click("#btnFiltros"); pg.wait_for_selector("#filtros:not([hidden])")


def filtrar(pg, clave, *valor, **k):
    """Un filtro como lo pone una persona: abre «Filtrar», si está cerrado, y elige."""
    abrir_filtros(pg); pg.select_option(f"select[data-f='{clave}']", *valor, **k)


# La cifra de lo asegurado y la de lo que puede entrar van en el marco; las demás, en su parte de «Cómo va»
CIFRAS = ("activos", "recurrente", "unavez", "anualizada", "abiertas", "ponderado")
EN_PARTE = {"activos": "cartera", "recurrente": "cartera", "unavez": "cartera", "abiertas": "oportunidades"}
DEL_ANIO = {"anualizada": "[aria-label^='Asegurado:']", "ponderado": ":is([aria-label^='Puede entrar:'], [aria-label^='Podía entrar:'])"}  # en otro día, en pasado


def control_kpi(pg, k):
    """El control que enseña esa cifra en el tablero, a la vista."""
    if k in EN_PARTE:
        parte(pg, EN_PARTE[k]); return pg.locator(f"#comoVa [data-kpi='{k}']")
    return pg.locator(f"#anio {DEL_ANIO[k]}, #v-tablero .casa-respuesta [data-kpi='{k}']").first


def kpi(pg, k):
    """Cuánto dice esa cifra. En el año va como porcentaje de la meta: sus miles están en su nombre accesible o, en la frase, en su dato."""
    c = control_kpi(pg, k)
    if not c.count():
        return "0"  # sin nada que sumar, la frase lo dice con palabras
    if k in EN_PARTE:
        return re.search(r"[\d,]+", c.inner_text()).group()
    valor = c.get_attribute("data-valor")
    return miles0(valor) if valor else re.search(r"([\d,]+) miles de dólares al año", c.get_attribute("aria-label")).group(1)


def barras(pg, id_):
    """Lo que dice cada barra: su clave y el valor escrito."""
    return dict(pg.eval_on_selector_all(f"#{id_} .casa-barra", "L => L.map(b => [b.dataset.k, b.querySelector('.barra-valor').textContent.trim()])"))


def largos_mal(pg, id_):
    """Las barras cuyo largo no es su cantidad: la mayor llena su lugar y las demás van en proporción; una cantidad que no es cero mide al menos dos píxeles."""
    return pg.evaluate("""id => { const L = [...document.querySelectorAll(`#${id} .casa-barra`)].map(b => [b.dataset.k, Number(b.dataset.v), b.querySelector('.casa-barra-linea i')?.getBoundingClientRect().width || 0]);
      const mayor = Math.max(...L.map(x => x[1])), largo = Math.max(...L.map(x => x[2])); return Object.fromEntries(L.filter(([, v, w]) => largo < 40 || Math.abs(w - (v ? Math.max(2, largo * v / mayor) : 0)) > 1).map(([k, v, w]) => [k, [v, w]])); }""", id_)


def tipo(pg, lista):
    """Qué se registra: junto al título; en una ventana angosta, en su lista. Los catálogos son una sola opción y dentro se elige cuál."""
    if pg.locator("#selTipo").is_visible():
        pg.select_option("#selTipo", lista)
    elif lista.startswith("Catalogo"):
        if not pg.locator("#avisoCatalogo").is_visible():
            pg.click("#secciones [data-tipo='Catalogos']"); pg.wait_for_selector("#avisoCatalogo")
        pg.click(f"#avisoCatalogo [data-tipo='{lista}']")
    else:
        pg.click(f"#secciones [data-tipo='{lista}']")
    pg.wait_for_selector(f"#formRegistro[data-lista='{lista}']")


def exige(pg, campo):
    """Un campo a la vista que es obligatorio: no dice «opcional» y el lector de pantalla lo oye."""
    return pg.eval_on_selector(f"[data-campo='{campo}']", "c => c.checkVisibility() && !c.querySelector('.casa-opcional').checkVisibility() && !!c.querySelector('[aria-required=true]')")


def con_conteos(destino, contratos=9, abiertas=65, sin_monto=27, primera=53):
    """La demostración con otros conteos: los del sistema real cuando empieza, o los que se pidan (pruebas/e2e/conteos.js)."""
    mas = f"\nconst CONTEOS = {json.dumps(dict(contratos=contratos, abiertas=abiertas, sinMonto=sin_monto, primera=primera))};\n" + Path(__file__).with_name("conteos.js").read_text(encoding="utf-8")

    def servir(ruta):
        original = ruta.fetch().text(); assert original.count("export function planDeCarga(") == 1
        ruta.fulfill(body=original.replace("export function planDeCarga(", "function planOriginal(") + mas, content_type="text/javascript")
    destino.route("**/src/simulado/datos_sinteticos.js", servir)


def lo_que_suma(pg):
    """Lo que el formulario dice que suma mientras se escribe: cómo se forma y cuánto es."""
    c = pg.locator("#anioFormulario .casa-anio-arriba .casa-anio-cifra")
    return re.sub(r"\s+", " ", c.locator("span").first.inner_text()).strip(), c.locator(".casa-cifra").inner_text().strip()


def quitar_filtros(pg):
    abrir_filtros(pg); pg.click("#btnQuitar")


def parte(pg, cual):
    """Una de las tres partes de «Cómo va» del tablero: oportunidades, cartera o seguimiento."""
    if pg.get_attribute("#comoVaZona", "data-parte") != cual:
        pg.click(f"#va-{cual}"); pg.wait_for_selector(f"#comoVaZona[data-parte='{cual}']"); reposo(pg)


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
    if (el.classList.contains('casa-saltar')) continue;
    // La lista que sólo guarda el valor del buscador de cuentas no la alcanza nadie: ni el cursor, ni el tabulador, ni el lector de pantalla (BUS-04)
    if (el.getAttribute('aria-hidden') === 'true' && el.tabIndex < 0 && getComputedStyle(el).pointerEvents === 'none') continue;
    let w = r.width, h = r.height;
    if (el.type === 'checkbox') { const l = el.closest('label'); if (l) { const q = l.getBoundingClientRect(); w = q.width; h = q.height; } }
    // Un nombre abre todo su renglón y un número entre lo escrito responde más allá de su letra: se mide hasta dónde recibe el clic
    if (w < 31.5 || h < 31.5) { el.scrollIntoView({ block: 'center', behavior: 'instant' }); const q = el.getBoundingClientRect(), cx = q.left + Math.min(q.width, 40) / 2, cy = q.top + Math.min(q.height, 28) / 2, llega = (x, y) => { const t = document.elementFromPoint(x, y); return !!t && (t === el || el.contains(t)); };
      if (llega(cx, cy)) { let a = 0, b = 0, i = 0, d = 0; while (a < 32 && llega(cx, cy - a - 1)) a++; while (b < 32 && llega(cx, cy + b + 1)) b++; while (i < 32 && llega(cx - i - 1, cy)) i++; while (d < 32 && llega(cx + d + 1, cy)) d++; h = Math.max(h, a + b + 1); w = Math.max(w, i + d + 1); } }
    // Un mes de la figura responde en toda su columna, no sólo en su nombre (AN-05b)
    if (el.matches('#anio .casa-mes')) h = Math.max(h, el.closest('.casa-anio').getBoundingClientRect().height);
    // Dentro de una frase, dos números en renglones seguidos se reparten el espacio: ahí el mínimo es el de WCAG 2.2, 24 píxeles (criterio 2.5.8)
    const minimo = el.closest('p, h3') && el.matches('.casa-num, .casa-liga') ? 23.5 : 31.5;
    if (w < minimo || h < minimo) malos.push(`${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}.${String(el.className).split(' ')[0]} ${Math.round(w)}x${Math.round(h)} «${(el.textContent || el.value || '').trim().slice(0, 30)}»`);
  }
  return malos;
}"""
JS_IMPORTES_FUERA = """() => {
  const fuera = [];
  for (const el of document.querySelectorAll('td.casa-n, .barra-valor, .rep-cifra .val, tfoot td, .plazo b, .casa-num, [data-total]')) {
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
    caso("A01", "Abre en modo de demostración con la franja de datos inventados", True, "Los datos son inventados y nada se guarda." in pg.inner_text("#franjaAmbiente"))
    caso("A02", "Seis personas en el selector; la cuenta dueña de los flujos no aparece", (6, 0), (pg.locator("#selRol option").count(), pg.locator("#selRol option[value='demo-oid-propietario-flujos']").count()))
    esperadas = {"demo-oid-registra": VISTAS, "demo-oid-consulta": [v for v in VISTAS if v != "registro"], "demo-oid-administra": VISTAS}
    for oid, vs in esperadas.items():
        como(pg, oid)
        caso(f"A03-{oid}", f"Menú lateral del rol de {oid}", vs, pg.eval_on_selector_all("#menu .casa-menu-opcion", "t => t.map(x => x.dataset.v)"))
        vacias = []
        for v in vs:
            ir(pg, v)
            if len(pg.inner_text(f"#v-{v}").strip()) < 40:
                vacias.append(v)
        caso(f"A04-{oid}", f"Cada vista de {oid} muestra contenido", [], vacias)
    como(pg, "demo-oid-sin-rol", "sinrol")
    caso("A05", "Sin rol: estado «no tiene un rol» y menú vacío", (True, 0), ("no tiene un rol" in pg.inner_text("#v-estado"), pg.locator("#menu .casa-menu-opcion").count()))
    captura(pg, "A05_sin_rol_1366_claro")
    como(pg, "demo-oid-registra")


def b_lateral(pg):
    pg.set_viewport_size({"width": 1366, "height": 900})
    ir(pg, "tablero")
    pg.evaluate("document.activeElement && document.activeElement.blur()")
    lejos(pg); reposo(pg, 300)
    ancho = lambda: round(pg.eval_on_selector("#lateral", "e => e.getBoundingClientRect().width"))
    opacidad = lambda: pg.eval_on_selector("#menu .casa-menu-texto", "e => getComputedStyle(e).opacity")
    margen = lambda: round(pg.eval_on_selector("#cuerpo", "e => parseFloat(getComputedStyle(e).marginLeft)"))
    caso("B01", "Desde 1280 de ancho el menú está abierto y con nombres (224 píxeles), y el contenido empieza donde termina", (224, "1", 224), (ancho(), opacidad(), margen()))
    captura(pg, "B01_menu_abierto_1366_claro")
    pg.click("#btnFijar"); lejos(pg); pg.evaluate("document.activeElement && document.activeElement.blur()"); reposo(pg, 400)
    caso("B02", "«Plegar el menú» lo deja en íconos (72 píxeles, sin nombres) y el contenido toma ese lugar; el botón ofrece dejarlo abierto", (72, "0", 72, "Dejar el menú abierto"), (ancho(), opacidad(), margen(), pg.inner_text("#btnFijar .casa-menu-texto")))
    captura(pg, "B02_menu_plegado_1366_claro")
    pg.hover("#menu-cuentas"); reposo(pg, 300)
    caso("B03", "Plegado, al pasar el puntero se abre con los nombres encima de la página, sin mover el contenido", (224, "1", 72), (ancho(), opacidad(), margen()))
    pg.reload(); esperar_listo(pg); lejos(pg); reposo(pg, 300)
    caso("B04", "La página recuerda que se plegó", 72, ancho())
    pg.keyboard.press("Tab"); pg.focus("#menu-cuentas"); reposo(pg, 300)
    caso("B05", "Con el teclado (foco en el menú) también se abre", 224, ancho())
    pg.evaluate("document.activeElement.blur()"); pg.click("#btnFijar"); lejos(pg); reposo(pg, 300)
    pg.set_viewport_size({"width": 1024, "height": 768}); reposo(pg, 400)
    caso("B07", "A 1024 es un riel de íconos que se abre encima, y no se ofrece plegarlo", (72, False), (ancho(), pg.locator("#btnFijar").is_visible()))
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
        caso(f"C01-{k}", f"Lo que dice la cifra «{k}» contra la cuenta independiente", v, kpi(pg, k))
    parte(pg, "oportunidades")
    caso("C02", "Barras por etapa: cada una con su cantidad escrita, también las que están en cero", {e: num(n) for e, n in X["por_etapa"].items()}, barras(pg, "g-embudo"))
    malos = largos_mal(pg, "g-embudo")
    parte(pg, "cartera"); malos.update(largos_mal(pg, "g-cartera"))
    diez = sorted(X["cartera"].items(), key=lambda x: -x[1])[:10]
    caso("C05", "Cartera por cliente: cada cliente contra la cuenta independiente (monto de una cuenta: un decimal fijo)", {k: miles1(v) for k, v in diez}, barras(pg, "g-cartera"))
    caso("C06", "Suma de la cartera por cliente igual a la cifra de lo asegurado", kpi(pg, "anualizada"), miles0(sum(X["cartera"].values())))
    parte(pg, "cartera")
    otros = Decimal(re.search(r"suman? ([\d,.]+)", pg.inner_text("#otrosClientes")).group(1).replace(",", "")) if pg.locator("#otrosClientes").count() else Decimal(0)
    a_la_vista = sum(Decimal(x.replace(",", "")) for x in barras(pg, "g-cartera").values()) + otros
    caso("C07", "Las barras de la cartera y los demás clientes suman lo asegurado (diferencia menor que el redondeo)", True, abs(float(a_la_vista) - sum(X["cartera"].values()) / 1000) <= 0.05 * (len(diez) + 1) + 1e-9)
    parte(pg, "seguimiento"); malos.update(largos_mal(pg, "g-semaforo")); malos.update(largos_mal(pg, "g-tipos"))
    caso("C04", "Semáforo de seguimiento: cuántas oportunidades hay en cada color", {s: num(n) for s, n in X["semaforo"].items()}, barras(pg, "g-semaforo"))
    caso("C03", "El largo de cada barra es su cantidad: la mayor llena su lugar y las demás van en proporción (etapas, cartera, semáforo y actividades)", {}, malos)
    quienes = {f[0]: f[1:] for f in pg.eval_on_selector_all("#porResponsable tbody tr", "rs => rs.map(r => [...r.cells].map(c => c.textContent.trim()))")}
    caso("C08", "Actividades de los últimos 30 días por responsable", {k: num(v) for k, v in X["actividad"].items()}, {k: v[0] for k, v in quienes.items() if v[0] != "0"})
    caso("C09", "Próximos pasos vencidos por responsable", {k: num(v) for k, v in X["vencidos"].items()}, {k: v[1] for k, v in quienes.items() if v[1] != "0"})
    corte, cuentas = X["corte"], {c["id"]: c["campos"]["Title"] for c in L["Cuentas"]}
    siguen = sorted((c for c in L["Contratos"] if c["campos"]["EstadoContrato"] != "Terminado" and c["campos"].get("FechaVencimiento")), key=lambda c: (dia(c["campos"]["FechaVencimiento"]), cuentas[c["campos"]["Cuenta"]]))[:5]
    por_renovar = pg.eval_on_selector_all("#porRenovarLista tr", "rs => rs.map(r => [Number(r.dataset.id), Number(r.dataset.dias)])")  # como abre la página, sin pedir «De todos»
    if pg.locator("#mover-todos").count():
        pg.click("#mover-todos"); reposo(pg, 200)
    caso("C10", "Contratos por renovar: los cinco que vencen primero, cada uno con los días que le quedan o que lleva vencido", [[c["id"], dia(c["campos"]["FechaVencimiento"]) - corte] for c in siguen], por_renovar)
    # Los filtros afectan todo el tablero
    responsable = sorted(X["usuarios"][u] for u in {o["campos"]["Responsable"] for o in L["Oportunidades"]})[0]
    filtrar(pg, "responsable", label=responsable); reposo(pg, 400)
    parte(pg, "oportunidades")
    suyas = [o for o in L["Oportunidades"] if X["usuarios"][o["campos"]["Responsable"]] == responsable]
    caso("C11", f"El filtro de responsable cambia las barras por etapa ({responsable})", {e: num(sum(1 for o in suyas if o["campos"]["Etapa"] == e)) for e in X["por_etapa"]}, barras(pg, "g-embudo"))
    caso("C12", "El filtro también cambia la cifra de oportunidades abiertas", num(sum(1 for o in suyas if o["campos"]["Etapa"] in X["etapas_abiertas"])), kpi(pg, "abiertas"))
    quitar_filtros(pg); reposo(pg, 300)
    # Ficha de una cifra
    control_kpi(pg, "ponderado").click(); pg.wait_for_selector("#drTot")
    caso("C13", "Lo que puede entrar abre su detalle con el mismo total", (X["cifras"]["abiertas"], X["cifras"]["ponderado"]), tuple(pg.locator("#drTot b").all_inner_texts()))
    captura(pg, "C13_ficha_cifra_1366_claro")
    cerrar_panel(pg)
    # Clic en una barra por etapa: filtra
    pg.locator("#g-embudo button.casa-barra").first.click(); reposo(pg, 400)
    primera = next(e for e, n in X["por_etapa"].items() if n)
    caso("C14", "Pulsar una barra por etapa filtra todo el tablero, y lo puesto se lee debajo del título", (primera, f"Etapa: {primera}"), (pg.eval_on_selector("select[data-f='etapa']", "s => s.value"), espacios(pg.inner_text("#puesto-etapa > span"))))
    quitar_filtros(pg); reposo(pg, 300)
    return X



def b_graficas(pg, X):
    """Lo que dicen las barras además de su cantidad, contra la cuenta independiente."""
    como(pg, "demo-oid-registra")
    ir(pg, "tablero"); reposo(pg, 300)
    L = listas(pg)
    pulsables = lambda g: pg.eval_on_selector_all(f"#{g} .casa-barra", "L => L.map(b => [b.dataset.k, b.tagName === 'BUTTON'])")  # noqa: E731
    parte(pg, "oportunidades"); etapas = dict(pulsables("g-embudo"))
    apoyos = dict(pg.eval_on_selector_all("#g-embudo .casa-barra", "L => L.map(b => [b.dataset.k, b.querySelector('small')?.textContent.trim() ?? null])"))
    parte(pg, "seguimiento"); colores = dict(pulsables("g-semaforo"))
    caso("T01", "Una barra se pulsa si tiene algo que enseñar; la que está en cero, no", ({e: n > 0 for e, n in X["por_etapa"].items()}, {s: n > 0 for s, n in X["semaforo"].items()}), (etapas, colores))
    caso("T02", "Los cuatro colores del semáforo suman todas las oportunidades", X["total_ops"], sum(entero(v) for v in barras(pg, "g-semaforo").values()))
    anual = {}
    for o in X["ops"].values():
        if o["dol"] and o["anual"] is not None:
            anual[o["campos"]["Etapa"]] = anual.get(o["campos"]["Etapa"], 0) + o["anual"]
    caso("T03", "Cada etapa dice además cuánto vale al año; si nada tiene monto, lo dice", {e: None if not n else f"{miles0(anual[e])} al año" if e in anual else "sin monto" for e, n in X["por_etapa"].items()}, apoyos)
    cuentas = {c["id"]: c["campos"]["Title"] for c in L["Cuentas"]}
    partes = {}
    for c in L["Contratos"]:
        f = c["campos"]
        if f["EstadoContrato"] == "Terminado" or (f.get("Moneda") or "Dólares") != "Dólares" or f.get("Honorario") is None:
            continue
        p = partes.setdefault(cuentas[f["Cuenta"]], [0, 0])
        p[0 if f["TipoIngreso"] == "Mensual recurrente" else 1] += f["Honorario"]
    total = sum(m * 12 + u for m, u in partes.values())
    fijo = lambda x: f"{(Decimal(str(x)) * 100 / Decimal(str(total))).quantize(Decimal('0.1'), rounding=ROUND_HALF_UP)} %"  # noqa: E731
    esperado = {k: f"{fijo(m * 12 + u)}{(f'{miles1(u)} no se repite' if m and u else f'{miles1(m)} al mes' if m else 'de una sola vez')}" for k, (m, u) in sorted(partes.items(), key=lambda x: -(x[1][0] * 12 + x[1][1]))[:10]}
    parte(pg, "cartera")
    caso("T04", "Cada cliente dice qué parte de la cartera es, con un decimal fijo, y si se repite: cuánto al mes, cuánto no se repite o si es de una sola vez", esperado,
         dict(pg.eval_on_selector_all("#g-cartera .casa-barra", "L => L.map(b => [b.dataset.k, b.querySelector('small').textContent.trim()])")))
    parte(pg, "seguimiento")
    caso("T06", "Actividades de los últimos 30 días por tipo: cada barra y su total", ({k: num(v) for k, v in X["act_tipo"].items()}, num(sum(X["act_tipo"].values()))), (barras(pg, "g-tipos"), re.search(r"[\d,]+", pg.inner_text("#comoVaZona .casa-dos > div:nth-child(2) h3")).group()))
    cortados = {}
    for ancho, alto in ((1366, 900), (390, 844)):
        pg.set_viewport_size({"width": ancho, "height": alto}); reposo(pg, 300)
        for cual in ("oportunidades", "cartera", "seguimiento"):
            parte(pg, cual)
            x = pg.evaluate("[...document.querySelectorAll('#comoVaZona .casa-barra :is(.barra-nombre, .barra-valor, small)')].filter(e => { const r = e.getBoundingClientRect(), b = e.closest('.casa-barra').getBoundingClientRect(); return e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline' || r.right > b.right + 1 || r.left < b.left - 1; }).map(e => e.textContent)")
            if x:
                cortados[f"{ancho}: {cual}"] = x
    pg.set_viewport_size({"width": 1366, "height": 900}); reposo(pg, 300)
    caso("T08", "Ningún nombre, valor ni apoyo de una barra queda cortado, a 1366 y a 390", {}, cortados)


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
      if (!el || el.closest('[data-capturado], .texto-capturado, script, style')) continue;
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
            for cual in ("oportunidades", "cartera", "seguimiento") if v == "tablero" else ():
                parte(pg, cual); x = pg.evaluate(JS_ABREVIATURAS)
                if x:
                    hallazgos[f"{oid}/{v}/{cual}"] = x
            for d in pg.locator(f"#v-{v} details:not([open]) summary").all()[:12]:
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
    k = {x: kpi(pg, x) for x in CIFRAS}
    crudo = {x: float(control_kpi(pg, x).get_attribute("data-valor")) for x in ("recurrente", "unavez")}
    ir(pg, "oportunidades")
    pie = lambda g, col: pg.inner_text(f"#e-tabla tfoot tr[data-grupo='{g}'] > :nth-child({col})")  # noqa: E731
    cuantas = lambda g: pg.inner_text(f"#e-tabla tfoot tr[data-grupo='{g}'] th .casa-num")  # noqa: E731
    emb = {"abiertas": cuantas("abiertas"), "ponderado": pie("abiertas", 4), "total": cuantas("total"), "cartera_n": cuantas("cartera"), "cartera": pie("cartera", 3),
           "ponderado_cerradas": pie("cerradas", 4), "ponderado_total": pie("total", 4), "ponderado_etapas": "".join(pg.locator("#e-tabla tbody tr[data-etapa^='Cerrado'] > :nth-child(4)").all_inner_texts()).strip()}
    pg.click("#sub-tablero"); reposo(pg, 500)
    cols = pg.eval_on_selector_all(".col", "cs => cs.map(c => [c.dataset.etapa, Number(c.dataset.n)])")
    tablero_abiertas = sum(n for e, n in cols if e in X["etapas_abiertas"])
    ir(pg, "cuentas")
    mensual = sum(float(a.get_attribute("data-mensual")) for a in pg.locator("#cuentas .acc").all())
    unavez = sum(float(a.get_attribute("data-unavez")) for a in pg.locator("#cuentas .acc").all())
    textos_mes = pg.eval_on_selector_all("#cuentas .acc .c-mes", "L => L.map(e => e.firstChild.textContent)")
    ir(pg, "renovaciones")
    plazos = sum(entero(x) for x in pg.locator("#ren .plazo b").all_inner_texts())
    ir(pg, "registros")
    reg_n = int(pg.get_attribute("#tabla", "data-n"))
    ir(pg, "reporte")
    rep = {x: pg.inner_text(f"#repKpis .rep-cifra[data-cifra='{x}'] .val") for x in ("activos", "abiertas", "ponderado", "anualizada")}
    cruces = [
        ("X01", "Oportunidades abiertas: tablero general, pie del embudo, columnas abiertas del tablero por etapa y reporte", [k["abiertas"]] * 4, [k["abiertas"], emb["abiertas"], num(tablero_abiertas), rep["abiertas"]]),
        ("X02", "Lo que puede entrar: tablero general, pie del embudo y reporte", [k["ponderado"]] * 3, [k["ponderado"], emb["ponderado"], rep["ponderado"]]),
        ("X02b", "En Oportunidades hay un solo «Puede entrar»: lo que ya cerró, y el total que lo incluye, no lo dicen", ["", "", ""], [emb["ponderado_cerradas"], emb["ponderado_total"], emb["ponderado_etapas"]]),
        ("X03", "Total de oportunidades: pie del embudo, tablero por etapa y registros", [num(X["total_ops"])] * 3, [emb["total"], num(sum(n for _, n in cols)), num(reg_n)]),
        ("X04", "Contratos activos: tablero general, pie del embudo, plazos de renovación y reporte", [k["activos"]] * 4, [k["activos"], emb["cartera_n"], num(plazos), rep["activos"]]),
        ("X05", "Lo asegurado: tablero general, pie del embudo y reporte", [k["anualizada"]] * 3, [k["anualizada"], emb["cartera"], rep["anualizada"]]),
        ("X06", "Ingreso mensual de Cuentas (sólo recurrente) igual al del tablero general (cuarta auditoría, N8)", crudo["recurrente"], mensual),
        ("X07", "De una sola vez o porcentaje en Cuentas igual al del tablero general (N8)", crudo["unavez"], unavez),
        ("X08", "La suma de los importes al mes que se leen en Cuentas es el ingreso recurrente", k["recurrente"], num(sum(Decimal(x.strip().replace(",", "")) for x in textos_mes))),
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
    caso("D02", "«Cerrado perdido» muestra y exige el motivo y oculta el próximo paso", (True, True, False), (pg.locator("[data-campo='MotivoPerdida']").is_visible(), exige(pg, "MotivoPerdida"), pg.locator("[data-campo='ProximoPaso']").is_visible()))
    pg.select_option("#f-Etapa", "Propuesta enviada"); reposo(pg, 150)
    exigidos = all(exige(pg, c) for c in ("HonorarioEsperado", "TipoIngreso", "FechaEsperadaCierre", "ProximoPaso", "FechaProximoPaso"))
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
    caso("D05", "Monto completo con su equivalente en miles; la figura dice en vivo la probabilidad, el anualizado por 12 y lo que suma, aunque falte la fecha", ("Equivale a 30 miles", "50 % de 360 al año, sin fecha de cierre", "+180", False),
         (pg.inner_text("#m-HonorarioEsperado"), *lo_que_suma(pg), pg.locator("#formCalculos").is_visible()))
    pg.select_option("#f-TipoIngreso", "Una sola vez"); reposo(pg, 150)
    caso("D06", "Con «Una sola vez» el anualizado es el mismo monto (un decimal fijo por ser menor de 100 miles)", ("50 % de 30 al año, sin fecha de cierre", "+15"), lo_que_suma(pg))
    pg.select_option("#f-TipoIngreso", "Mensual recurrente")
    pg.click("#btnRevisar"); reposo(pg, 200)
    caso("D07", "Revisar sin los datos que exige la etapa: resumen de errores y mensajes por campo", (True, "La etapa «Propuesta enviada» lo exige."), (pg.locator("#resumenErrores").is_visible(), pg.inner_text("#msg-FechaEsperadaCierre")))
    captura(pg, "D07_formulario_validacion_1366_claro", completa=True)
    pg.fill("#f-FechaEsperadaCierre", "2027-02-26")
    pg.fill("#f-ProximoPaso", "Presentar la propuesta al comité")
    pg.fill("#f-FechaProximoPaso", "2026-12-10")
    pg.click("#btnRevisar"); pg.wait_for_selector("#confirmacion")
    caso("D08", "Confirmación antes de guardar con los datos capturados", (True, True), (pg.locator("#btnConfirmar").is_visible(), "30 miles (30,000 en unidades completas)" in pg.inner_text("#tablaConfirmacion")))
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
    tipo(pg, "Contactos")
    pg.fill("#f-Correo", "sin arroba"); reposo(pg, 150)
    caso("D11", "El correo sin «@» se marca en vivo con la misma fórmula del esquema", "El correo necesita «@».", pg.inner_text("#msg-Correo"))
    aviso = pg.inner_text("#avisoPrivacidad") if pg.locator("#avisoPrivacidad").count() else ""
    caso("D12", "R15: el formulario de Contactos muestra el aviso de privacidad con la finalidad, dónde se guardan y quién ve los datos", (True, True, True, True),
         (aviso.startswith("Aviso de privacidad."), "relación comercial de ERA" in aviso, "Se guardan en una lista de SharePoint de ERA" in aviso, "no quienes sólo consultan" in aviso))
    captura(pg, "D12_aviso_privacidad_1366_claro")
    caso("D13", "R21: Registra no tiene los catálogos entre los tipos de registro", (5, 0), (pg.locator("#secciones a").count(), pg.locator("#secciones [data-tipo='Catalogos']").count()))
    return id_nuevo


def b_edicion_conflicto(pg, id_op):
    como(pg, "demo-oid-registra")
    ir(pg, "registros")
    pg.locator("#tabla tbody .casa-abre", has_text=f"OP-{id_op:03d}").first.click()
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
    pg.locator("#tabla tbody .casa-abre").first.click(); pg.wait_for_selector("#drawer:not([hidden])")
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
    filtrar(pg, "etapa", "Negociación"); reposo(pg, 300)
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
    # El filtro de responsable guarda a la persona: en el archivo se lee su nombre y la bitácora dice además quién es
    persona = pg.eval_on_selector("select[data-f='responsable']", "s => [s.options[1].value, s.options[1].textContent]")
    filtrar(pg, "responsable", persona[0]); reposo(pg, 300)
    with pg.expect_download() as d4:
        pg.click("#btnCsv")
    marca = Path(copia_local(d4.value)).read_text(encoding="utf-8-sig")
    mov = [m for m in listas(pg)["Movimientos"] if m["campos"]["Accion"] == "Descargar"]
    caso("G04b", "La descarga con el filtro de responsable dice su nombre en el archivo, y en la bitácora su nombre y su identificador", ({"etapa": "Negociación", "responsable": persona[1], "responsableId": int(persona[0])}, True),
         (json.loads(mov[-1]["campos"]["CamposCambiados"])["filtros"], f"Responsable: {persona[1]}" in marca))
    quitar_filtros(pg); reposo(pg, 200)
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
         (0, 0, 0, True, "Ningún registro coincide con la búsqueda."),
         (pg.locator("#tabla").count(), pg.locator("#leyendaColumnas:visible").count(), pg.locator("#mensajeDescarga").count(), pg.locator("#vacioRegistros").is_visible(), pg.inner_text("#vacioRegistros p")))
    caso("W02", "Búsqueda sin resultados: las dos descargas deshabilitadas y la razón escrita", (False, False, True),
         (pg.is_enabled("#btnCsv"), pg.is_enabled("#btnExcel"), "No hay registros que descargar" in pg.inner_text("#notaClase")))
    captura(pg, "W01_registros_sin_resultados_1366_claro")
    pg.click("#btnBorrarBusqueda"); reposo(pg, 300)
    caso("W03", "«Borrar la búsqueda» vuelve a mostrar la tabla y habilita las descargas", (1, True, ""), (pg.locator("#tabla").count(), pg.is_enabled("#btnCsv"), pg.input_value("#buscaRegistros")))


def b_resumen_errores(pg):
    """Defecto 3: el resumen de errores se actualiza al corregir los campos y desaparece al no quedar ninguno."""
    como(pg, "demo-oid-registra")
    ir(pg, "registro")
    tipo(pg, "Oportunidades")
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
        vistas_rol = [v for v in VISTAS if not (v == "registro" and oid.endswith("consulta"))]
        for v in vistas_rol:
            # Navegación por la dirección: no depende del menú lateral (con la franja abierta y el equipo cargado)
            pg.evaluate("v => { location.hash = 'vista=' + v; }", v)
            pg.wait_for_selector(f"#v-{v}:not([hidden])", timeout=20000); reposo(pg, 250)
            if v == "registro":
                tipo(pg, "Oportunidades")
                pg.select_option("#f-Etapa", "Propuesta enviada"); reposo(pg, 150)
            for _ in range(10):
                pendiente = pg.locator(f"#v-{v} details:not([open]) summary")
                if not pendiente.count():
                    break
                pendiente.first.click()
            x = pg.evaluate(JS_TERMINOS, TERMINOS)
            if x:
                hallazgos[f"{oid}/{v}"] = x
    caso("U02", "Defecto 5: cero «flujo», «SharePoint», «RC_», «JSON», «token» o «Power Automate» en los textos visibles de Registra y Consulta", {}, hallazgos)


def b_teclado_graficas(pg):
    """Defecto 6: las gráficas se operan con el teclado. Cada barra es un botón: el tabulador llega a ella e Intro hace lo mismo que el clic."""
    como(pg, "demo-oid-registra")
    ir(pg, "tablero"); hecho = {}
    for cual, g, desde in (("oportunidades", "g-embudo", "#comoVa [data-kpi='abiertas']"), ("cartera", "g-cartera", "#comoVa [data-kpi='unavez']"), ("seguimiento", "g-semaforo", "#va-seguimiento"), ("seguimiento", "g-tipos", "#ayudaSemaforo summary")):
        parte(pg, cual); pg.focus(desde); llega = None
        for _ in range(3):
            pg.keyboard.press("Tab"); llega = pg.evaluate("g => { const e = document.activeElement; return e.closest('#' + g) ? [e.dataset.k, e.id] : null; }", g)
            if llega:
                break
        pg.keyboard.press("Enter"); reposo(pg, 400)
        if g == "g-embudo":
            efecto = (pg.eval_on_selector("select[data-f='etapa']", "s => s.value") == llega[0], pg.evaluate("document.activeElement.id") == llega[1]); quitar_filtros(pg); pg.keyboard.press("Escape"); reposo(pg, 300)
        else:
            efecto = (llega[0] in pg.inner_text("#drTitulo"), pg.locator("#drawer").is_visible()); pg.keyboard.press("Escape"); reposo(pg, 200)
            efecto = (*efecto, pg.evaluate("document.activeElement.id") == llega[1])
        hecho[g] = bool(llega) and all(efecto)
    parte(pg, "seguimiento"); quien = pg.locator("#porResponsable tbody th button").first; nombre = quien.inner_text(); quien.focus(); pg.keyboard.press("Enter"); reposo(pg, 400)
    hecho["porResponsable"] = pg.eval_on_selector("select[data-f='responsable']", "s => s.selectedOptions[0].textContent") == nombre and pg.evaluate("document.activeElement.textContent.trim()") == nombre
    quitar_filtros(pg); pg.keyboard.press("Escape"); reposo(pg, 300)
    caso("V01", "Defecto 6: el tabulador llega a las barras y la tecla Intro hace lo mismo que pulsarlas; al filtrar o al cerrar lo que abrió, el foco sigue en la misma barra", {g: True for g in hecho}, hecho)


def b_foco_inicial(navegador, url):
    """Defecto 8: al cargar, el foco no salta al contenido; el primer Tabulador es «Saltar al contenido» y luego el menú y los filtros."""
    c = navegador.new_context(viewport={"width": 1366, "height": 900}, reduced_motion="reduce")
    p = nueva_pagina(c, "foco")
    p.goto(url + "index.html"); esperar_listo(p)
    activo = p.evaluate("document.activeElement === document.body || document.activeElement === null")
    orden_t = []
    for _ in range(30):
        p.keyboard.press("Tab")
        orden_t.append(p.evaluate("(() => { const e = document.activeElement; return e.closest('#lateral') ? 'menu' : e.id === 'btnFiltros' ? 'filtros' : e.closest('#v-tablero') ? 'cifras' : e.classList.contains('casa-saltar') ? 'saltar' : (e.id || e.tagName); })()"))
    primero_cifra = orden_t.index("cifras") if "cifras" in orden_t else 99
    caso("A06", "Defecto 8: tras cargar, el foco no está en el contenido; el orden empieza en «Saltar al contenido» y pasa por el menú y los filtros antes de las cifras",
         (True, "saltar", True, True, True), (activo, orden_t[0], "menu" in orden_t[:primero_cifra], "filtros" in orden_t[:primero_cifra], primero_cifra < 99))
    c.close()


JS_MEDIDAS_V2 = """() => {
  const sonda = document.createElement('span'); document.body.append(sonda);
  const T = Object.fromEntries(['--casa-marca', '--casa-control', '--casa-mal', '--casa-ojo-marca', '--casa-bien', '--casa-naranja'].map(v => { sonda.style.backgroundColor = `var(${v})`; return [getComputedStyle(sonda).backgroundColor, v.replace('--casa-', '')]; })); sonda.remove();
  const barras = Object.fromEntries([...document.querySelectorAll('.casa-barras')].map(u => [u.id, [...new Set([...u.querySelectorAll('.casa-barra i')].map(i => T[getComputedStyle(i).backgroundColor] || 'otro'))].sort()]));
  const cifras = [...document.querySelectorAll('#v-tablero .casa-num')].filter(e => { const s = getComputedStyle(e); return s.backgroundColor !== 'rgba(0, 0, 0, 0)' || s.boxShadow !== 'none' || ['Top', 'Right', 'Left'].some(l => parseFloat(s[`border${l}Width`]) > 0); }).length;
  const franja = document.querySelector('#franjaAmbiente').getBoundingClientRect().height;
  const q = document.querySelector('#btnQuitar');
  const lum = c => { const m = c.match(/\\d+(\\.\\d+)?/g).map(Number).slice(0, 3).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * m[0] + 0.7152 * m[1] + 0.0722 * m[2]; };
  const a = lum(getComputedStyle(q).color), b = lum(getComputedStyle(document.querySelector('#filtros')).backgroundColor);
  return { barras, cifras, franja, quitar: { deshabilitado: q.disabled, opacidad: getComputedStyle(q).opacity, contraste: (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) } };
}"""
JS_TEXTO_CHICO = """() => {
  const chicos = [];
  for (const el of document.querySelectorAll('.view:not([hidden]) *, header *, #filtros *')) {
    if (el.closest('[hidden], details:not([open]) > :not(summary), .casa-oculto')) continue;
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
    colores, con_caja = {}, 0
    for cual in ("oportunidades", "cartera", "seguimiento"):
        parte(pg, cual); m = pg.evaluate(JS_MEDIDAS_V2); colores.update(m["barras"]); con_caja += m["cifras"]
    caso("Z01", "Defecto 7: las cifras del tablero no llevan tarjeta: ni borde, ni fondo, ni sombra", 0, con_caja)
    control_kpi(pg, "recurrente").click(); pg.wait_for_selector("#drTot"); cerrar_panel(pg); pg.wait_for_selector("#drawer", state="hidden"); reposo(pg, 100)
    caso("Z02", "Defecto 7: al cerrar el detalle de una cifra, el foco regresa a ella", "recurrente", pg.evaluate("document.activeElement.dataset.kpi"))
    caso("Z03", "Defecto 7: sin naranja en ninguna gráfica (es la señal de la acción); lo medido va en el color de la marca, lo cerrado en gris y sólo el semáforo lleva los colores del estado",
         {"g-embudo": ["control", "marca"], "g-cartera": ["marca"], "g-semaforo": ["bien", "control", "mal", "ojo-marca"], "g-tipos": ["marca"]}, colores)
    caso("Z04", "Defecto 11: la franja de demostración ocupa una sola línea de 40 píxeles o menos", True, m["franja"] <= 41)
    caso("Z05", "Defecto 12: «Quitar filtros» deshabilitado sin opacidad y con contraste de al menos 3 a 1", (True, "1", True), (m["quitar"]["deshabilitado"], m["quitar"]["opacidad"], m["quitar"]["contraste"] >= 3))
    chicos = {}
    for v in VISTAS:
        ir(pg, v)
        for cual in ("oportunidades", "cartera", "seguimiento") if v == "tablero" else (None,):
            if cual:
                parte(pg, cual)
            x = pg.evaluate(JS_TEXTO_CHICO)
            if x:
                chicos[f"{v} {cual or ''}".strip()] = x
    caso("Z06", "Defecto 13: ningún texto visible de menos de 12 píxeles en las ocho vistas", {}, chicos)
    # Defecto 10: mismas cifras con y sin filtro, siempre sin decimales
    ir(pg, "tablero")
    entero = re.compile(r"^\d{1,3}(,\d{3})*$")
    sin = {k: kpi(pg, k) for k in CIFRAS}
    L = listas(pg)
    usuarios = {u["id"]: u["campos"]["Title"] for u in L["UsuariosSitio"]}
    resp = sorted({usuarios[o["campos"]["Responsable"]] for o in L["Oportunidades"]})[0]
    filtrar(pg, "responsable", label=resp); reposo(pg, 400)
    con = {k: kpi(pg, k) for k in CIFRAS}
    quitar_filtros(pg); reposo(pg, 300)
    caso("Z07", "Defecto 10: las seis cifras sin decimales, sin filtro y con el filtro de responsable", {}, {k: v for k, v in {**{f"sin/{a}": b for a, b in sin.items()}, **{f"con/{a}": b for a, b in con.items()}}.items() if not entero.match(v)})
    # Las sumas van sin decimales; lo de cada contrato, con uno sólo si lo tiene: «22.5» y «45», nunca «45.0» (revisión de la 1.9.0)
    columnas_mal, vistas_ = {}, 0
    for v, sel in (("tablero", "#pipelineGrupos"), ("reporte", "#repEmbudo, #repRenovaciones"), ("oportunidades", "#e-tabla")):
        ir(pg, v)
        if v == "tablero":
            parte(pg, "oportunidades")
        if v == "oportunidades":
            pg.click("#sub-embudo"); reposo(pg)  # en la corrida completa, un caso anterior deja abierto el tablero por etapa
        for tabla in pg.locator(sel).all():
            celdas = tabla.evaluate("t => { const cols = {}; for (const r of t.tBodies[0].rows) [...r.cells].forEach((c, i) => { if (!c.classList.contains('casa-n')) return; const s = c.textContent.trim(); if (!/^[\\d,.]+$/.test(s)) return; (cols[i] = cols[i] || new Set()).add(s.split('.')[1] ?? ''); }); return Object.fromEntries(Object.entries(cols).map(([i, s]) => [i, [...s]])); }")
            vistas_ += len(celdas)
            for i, dec in celdas.items():
                if any(d == "0" or len(d) > (tabla.get_attribute("id") == "repRenovaciones") for d in dec):
                    columnas_mal[f"{v}{tabla.get_attribute('id')}:{i}"] = dec
    caso("Z08", "Defecto 10: las columnas de sumas van sin decimales (tablero, embudo y reporte) y las de cada contrato, con uno sólo si lo tienen", ({}, True), (columnas_mal, vistas_ >= 9))
    # Paleta homologada: el naranja es la acción de la pantalla (en el tablero, la meta por alcanzar); nunca texto ni dos a la vez
    esperado = {"tablero": ["meta"], "oportunidades": ["btnNuevaOportunidad"], "cuentas": ["btnNuevaCuenta"], "actividades": ["btnRegistrarActividad"], "renovaciones": [], "registro": ["btnRevisar"], "registros": ["btnExcel"], "reporte": ["btnImprimir"]}
    for tema in ("light", "dark"):
        pg.evaluate("t => { if (document.documentElement.dataset.bsTheme !== t) document.querySelector('#btnTema').click(); }", tema); reposo(pg, 300)
        visto = {}
        for v in VISTAS:
            ir(pg, v)
            visto[v] = ["meta" if v == "tablero" and "meta" in x else x for x in pg.evaluate(JS_NARANJA)]
        caso(f"PAL-01-{tema}", f"Paleta homologada, tema {'oscuro' if tema == 'dark' else 'claro'}: cada pantalla trae a lo más una señal naranja y es su acción", esperado, visto)
    # Se imprime desde el tema oscuro y la hoja sale clara
    ir(pg, "reporte"); pg.emulate_media(media="print")
    hoja = pg.evaluate("(() => { const c = s => { const e = document.querySelector(s), k = getComputedStyle(e); return [k.color, k.backgroundColor]; }; return [getComputedStyle(document.body).backgroundColor, c('.rep-h h2')[0], c('#repPasos td')[0]]; })()")
    pg.emulate_media(media="null")  # con "screen" el navegador se queda en ese modo y lo que se imprime después sale con el formato de la pantalla
    pg.evaluate("document.querySelector('#btnTema').click()"); reposo(pg, 300)
    caso("PAL-02", "El reporte impreso desde el tema oscuro sale con texto índigo sobre papel blanco", ["rgb(255, 255, 255)", "rgb(20, 13, 86)", "rgb(20, 13, 86)"], hoja)


def b_cruce_total(pg):
    """Cruce de todas las cifras repetidas entre vistas y sus detalles (el pie de cada panel es la cifra pulsada; no existe «Total 399»)."""
    como(pg, "demo-oid-registra")
    ir(pg, "tablero")
    k = {x: kpi(pg, x) for x in CIFRAS}
    pies = {}
    for x in k:
        control_kpi(pg, x).click(); pg.wait_for_selector("#drTot")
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
    parte(pg, "seguimiento"); sem_tab = barras(pg, "g-semaforo")
    venc_tab = sum(entero(x) for x in pg.eval_on_selector_all("#porResponsable tbody tr", "rs => rs.map(r => r.cells[2].textContent.trim())"))
    parte(pg, "oportunidades"); emb_tab = {e: n for e, n in barras(pg, "g-embudo").items() if n != "0"}
    ir(pg, "reporte")
    rep = {x: pg.inner_text(f"#repKpis .rep-cifra[data-cifra='{x}'] .val") for x in k}
    sem_rep = dict(re.findall(r"(Rojo|Amarillo|Verde|Cerrado): (\d+)", pg.inner_text("#repGraficaSemaforo")))
    venc_rep = re.search(r"(\d+) de (\d+) próximos pasos", pg.inner_text("#rep")).groups()
    abiertas_rep = pg.eval_on_selector("#repEmbudo tfoot tr[data-grupo='abiertas']", "r => [r.cells[1].textContent.trim(), r.cells[3].textContent.trim()]")
    por_etapa = pg.eval_on_selector_all("#repGraficaEmbudo .rep-fila", "fs => fs.map(f => [f.querySelector('.rep-etq').textContent, f.querySelector('.rep-num').textContent])")
    caso("Y05", "Las seis cifras del Reporte son las del Tablero", k, rep)
    caso("Y06", "Semáforo: la gráfica del Reporte dice los mismos conteos que el Tablero", sem_tab, sem_rep)
    caso("Y07", "Vencidos: «N de M» del Reporte igual a la suma de vencidos del Tablero", str(venc_tab), venc_rep[0])
    caso("Y08", "Embudo del Reporte: abiertas y su ponderado iguales a las cifras del Tablero", [k["abiertas"], k["ponderado"]], abiertas_rep)
    caso("Y09", "Gráfica del embudo del Reporte con los mismos conteos por etapa que el Tablero", emb_tab, dict(por_etapa))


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
    colores = p2.evaluate("[getComputedStyle(document.querySelector('.rep-h h2')).color, getComputedStyle(document.querySelector('#repKpis .rep-cifra[data-cifra=\"ponderado\"] .val')).color, getComputedStyle(document.querySelector('.rep-tramo.tramo-actuales')).backgroundColor]")
    p2.close()
    caso("J14", "Defecto 9b: en la hoja impresa el título y las cifras van en índigo y los tramos de clientes actuales del embudo en morado", ["rgb(20, 13, 86)", "rgb(20, 13, 86)", "rgb(75, 34, 243)"], colores)
    anchos = pg.evaluate("(() => { const t = document.querySelector('#repPasos'); const th = [...t.querySelectorAll('thead th')]; return th.map(x => Math.round(x.getBoundingClientRect().width)); })()")
    caso("J15", "Defecto 9a: en próximos pasos, Paso es la columna más ancha y Responsable cabe sin partir el nombre más largo en tres renglones", (True, True),
         (anchos[2] == max(anchos), max(pg.evaluate("[...document.querySelectorAll('#repPasos tbody tr')].filter(r => r.cells.length === 5).map(r => Math.round(r.cells[3].getBoundingClientRect().height))")) <= 64))


# Qué se ve en naranja: por su fondo, la señal de la pantalla; como texto, trazo o borde no va nunca
JS_NARANJA = """() => { const N = 'rgb(252, 111, 55)', r = []; for (const e of document.querySelectorAll('body *')) { if (!e.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue; const s = getComputedStyle(e);
  if (s.backgroundColor === N) r.push(e.id || e.className); if ([s.color, s.fill, s.stroke].includes(N) || (s.borderTopColor === N && parseFloat(s.borderTopWidth))) r.push('no va: ' + (e.id || e.className || e.tagName)); } return r; }"""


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
      if (e !== el && e.matches('.casa-anio-meta')) continue; // el letrero de la meta cuelga de su raya: no la tiene detrás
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
      if (el.closest("[hidden], svg, .casa-oculto, details:not([open]) > :not(summary)")) continue;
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
    caso("N5-01", "N5: para Consulta la sección se llama «Registros», en el menú y en el encabezado, sin la promesa de descargas", ("Registros", "Registros"), (pg.inner_text("#tituloVista"), pg.inner_text("#menu-registros")))
    ir(pg, "reporte")
    caso("N11-01", "N11 (decisión del coordinador): Consulta sí puede imprimir o guardar el reporte para Dirección", True, pg.locator("#btnImprimir").is_visible())
    como(pg, "demo-oid-registra")


def b_foco_tras_filtrar(pg):
    """N2: el foco vuelve al control que filtró o a un destino visible; nunca a BODY."""
    como(pg, "demo-oid-registra")
    ir(pg, "tablero")
    activo = "(() => { const e = document.activeElement; return e === document.body || !e ? 'BODY' : (e.id || e.className.split(' ')[0]) + '|' + e.textContent.trim().slice(0, 40); })()"
    res = {}
    for cual, sel in (("oportunidades", "#g-embudo button.casa-barra"), ("seguimiento", "#porResponsable tbody th button")):
        parte(pg, cual); pg.locator(sel).first.focus(); antes = pg.evaluate(activo).split("|")[1][:12]
        for paso in ("al filtrar", "al quitarlo"):
            pg.keyboard.press("Enter"); reposo(pg, 400); res[f"{cual}, {paso}"] = (pg.evaluate(activo).split("|")[1][:12] == antes, pg.evaluate("document.activeElement.checkVisibility()"))
    caso("N2-01", "N2: tras filtrar con Intro desde una barra por etapa o desde un responsable, el foco sigue en el mismo control, también al quitar el filtro", {k: (True, True) for k in res}, res)
    filtrar(pg, "etapa", "Negociación"); reposo(pg, 300)
    pg.focus("#btnQuitar"); pg.keyboard.press("Enter"); reposo(pg, 400)
    caso("N2-02", "N2: «Quitar filtros» con Intro deja el foco en el primer filtro, visible", "responsable", pg.evaluate("document.activeElement?.dataset?.f || document.activeElement?.tagName"))
    pg.focus("select[data-f='responsable']")
    filtrar(pg, "responsable", index=1); reposo(pg, 300)
    caso("N2-03", "N2: al elegir un filtro, el foco queda en ese filtro", "responsable", pg.evaluate("document.activeElement?.dataset?.f || document.activeElement?.tagName"))
    # Lo puesto se quita debajo del título: el foco pasa al siguiente que queda y, con el último, a «Filtrar»
    filtrar(pg, "etapa", index=1); reposo(pg, 300); pg.keyboard.press("Escape"); foco = []
    for k in ("responsable", "etapa"):
        pg.focus(f"[data-quitar='{k}']"); pg.keyboard.press("Enter"); reposo(pg, 400); foco.append(pg.evaluate("document.activeElement.dataset.quitar || document.activeElement.id"))
    caso("N2-04", "Al quitar uno de los filtros puestos el foco pasa al que queda y, con el último, a «Filtrar»", ["etapa", "btnFiltros"], foco)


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
UNO = r"^\d{1,3}(,\d{3})*(\.[1-9])?$"  # un decimal, y sin él cuando es entero


def b_decimales(pg):
    """N4: una sola regla de decimales por tipo de cifra en todas las vistas."""
    como(pg, "demo-oid-registra")
    mal, vistos = {}, {}
    def revisar(clave, textos, patron):
        vistos[clave] = len(textos)
        x = [s for s in textos if not re.match(patron, s)]
        if x:
            mal[clave] = x[:6]
    ir(pg, "tablero")
    revisar("tablero/cifras", [kpi(pg, k) for k in ("recurrente", "unavez", "anualizada", "ponderado")], ENTERO)
    parte(pg, "cartera"); revisar("tablero/cartera", list(barras(pg, "g-cartera").values()), UNO)
    pesos = pg.locator("#g-cartera .peso").all_inner_texts()
    ir(pg, "renovaciones")
    revisar("renovaciones/plazos", [x.split()[0] for x in pg.locator("#ren .plazo small").all_inner_texts() if x.strip()], ENTERO)
    revisar("renovaciones/tabla", [x for x in pg.locator("#renTabla tbody td.casa-n").all_inner_texts() if x], UNO)
    revisar("renovaciones/pie", [x.split()[0] for x in pg.locator("#renTabla tfoot td.casa-n").all_inner_texts() if x], ENTERO)
    ir(pg, "cuentas")
    revisar("cuentas/montos", [x for x in pg.eval_on_selector_all("#cuentas .acc :is(.c-mes, .c-vez)", "L => L.map(e => e.firstChild.textContent.trim())") if x != "0"], UNO)
    ir(pg, "oportunidades"); pg.click("#sub-embudo"); reposo(pg)  # la página recuerda la forma de ver que dejó un caso anterior
    revisar("oportunidades/embudo", [x for x in pg.locator("#e-tabla tbody td.casa-n:not(.e-prob)").all_inner_texts() if x.strip() not in ("", "sin monto")], ENTERO)
    pg.click("#sub-tablero"); reposo(pg, 400)
    revisar("oportunidades/tarjetas", [x.split()[0] for x in pg.locator(".tcard .tm").all_inner_texts()], UNO)
    revisar("oportunidades/encabezados", [x.split()[0] for x in pg.locator(".col-head .casa-nota").all_inner_texts() if "miles" in x], ENTERO)
    pg.click("#sub-embudo"); reposo(pg, 200)
    ir(pg, "reporte")
    revisar("reporte/cifras", [pg.inner_text(f"#repKpis .rep-cifra[data-cifra='{k}'] .val") for k in ("recurrente", "unavez", "anualizada", "ponderado")], ENTERO)
    # Porcentajes: un decimal sólo si no son enteros; en la cartera por cliente se comparan entre sí y llevan todos el mismo
    porcentajes = {}
    for v in VISTAS:
        ir(pg, v)
        x = pg.evaluate("v => [...document.querySelectorAll('#v-' + v + ' *')].filter(e => !['STYLE', 'SCRIPT'].includes(e.tagName) && !e.closest('.peso, #otrosClientes')).flatMap(e => [...e.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent)).join(' ').match(/\\d[\\d,.]*\\s?%/g) || []", v)
        malos = [s for s in x if not re.match(r"^\d{1,3}(,\d{3})*(\.\d)?\s?%$", s) or re.search(r"\.0\s?%$", s)]
        if malos:
            porcentajes[v] = malos[:6]
    caso("N4-01", "N4: cifras, plazos y sumas sin decimales; montos de un elemento o de una cuenta con un decimal fijo, en todas las vistas", ({}, []), (mal, [k for k, n in vistos.items() if not n]))
    caso("N4-02", "N4 y N18: porcentajes con un decimal sólo cuando no son enteros (sin «.0»)", {}, porcentajes)
    caso("N18-01", "N18: la parte que cada cliente es de la cartera lleva el decimal fijo", ([], True), ([x for x in pesos if not re.match(r"^\d{1,3}\.\d\s%$", x)], len(pesos) > 3))


def b_menores_v3(pg):
    """N6 a N10 y N12."""
    como(pg, "demo-oid-registra")
    ir(pg, "registros")
    pg.fill("#buscaRegistros", "zzzz"); reposo(pg, 300)
    caso("N6-01", "N6 y parcial 4: con la búsqueda vacía, las descargas deshabilitadas dicen por qué (información emergente y descripción accesible)", (False, True, "notaClase"),
         (pg.is_enabled("#btnCsv"), "No hay registros que descargar" in (pg.get_attribute("#btnCsv", "title") or ""), pg.get_attribute("#btnCsv", "aria-describedby")))
    pg.fill("#buscaRegistros", ""); reposo(pg, 300)
    caso("N10-01", "N10: el botón dice qué es CSV: un archivo de texto", ("Descargar en texto (CSV)", True), (pg.inner_text("#btnCsv").strip(), "texto separado por comas" in (pg.get_attribute("#btnCsv", "title") or "")))
    L = listas(pg)
    malas = [a["campos"]["Title"] for a in L["Actividades"] if str(a["campos"]["Title"]).split(":")[0] != str(a["campos"].get("TipoActividad"))]
    caso("N12-01", "N12: en los datos de demostración el resumen de cada actividad empieza con su propio tipo", [], malas[:5])
    pg.set_viewport_size({"width": 390, "height": 844})
    try:
        alturas = {}
        for v in ("registro", "reporte", "tablero"):
            ir(pg, v)
            alturas[v] = round(pg.eval_on_selector("#cabecera", "e => e.getBoundingClientRect().height"))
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
    tipo(p, "Cuentas")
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



def b_v4(pg, salida):
    """N13 a N17: contraste de las gráficas, renglones del reporte contra sus cifras, franja del teléfono y pies sin decimales."""
    como(pg, "demo-oid-registra")
    fallas = {}
    for tema in ("light", "dark"):
        pg.evaluate("t => { document.documentElement.dataset.bsTheme = t; }", tema)
        ir(pg, "registros"); ir(pg, "tablero"); reposo(pg, 300)
        for cual in ("oportunidades", "cartera", "seguimiento"):
            parte(pg, cual); lejos(pg)
            f = pg.evaluate(JS_CONTRASTE)
            if f:
                fallas[f"{tema}/{cual}"] = f
    pg.evaluate("() => { document.documentElement.dataset.bsTheme = 'light'; }")
    caso("N13-01", "N13: todo el texto de las gráficas del tablero, en sus tres partes, con contraste de al menos 4.5 a 1 en claro y en oscuro", {}, fallas)
    # N14: renglones de cada tabla del reporte contra su cifra, en pantalla y en la hoja impresa
    ir(pg, "tablero")
    activos = int(kpi(pg, "activos").replace(",", ""))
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
        control_kpi(pg, k).click(); pg.wait_for_selector("#drTot")
        pies[k] = [r.split("\t")[-1].strip() for r in pg.locator("#drCuerpo tfoot tr").all_inner_texts()]
        cerrar_panel(pg)
    malos = {k: v for k, v in pies.items() if not v or any(re.search(r"\d\.\d", x) for x in v)}
    caso("N17-01", "N17: los pies de los paneles que repiten una cifra del Tablero van sin decimales («244», no «244.0»)", {}, malos)
    # N15: franja de demostración a 390 píxeles
    pg.set_viewport_size({"width": 390, "height": 844}); reposo(pg, 300)  # el menú se desliza fuera de la pantalla y mientras tanto parece a la vista
    try:
        ir(pg, "tablero"); reposo(pg, 300)
        alto = round(pg.eval_on_selector("#franjaAmbiente", "e => e.getBoundingClientRect().height"))
        nombre = pg.eval_on_selector("#selRol", "s => s.getAttribute('aria-label') || s.labels[0]?.textContent.trim()")
        caso("N15-01", "N15: a 390 píxeles la franja de demostración mide 80 o menos y el selector conserva su nombre accesible", (True, True), (alto <= 80, nombre.startswith("Ver como (demostración)")))
    finally:
        pg.set_viewport_size({"width": 1366, "height": 900}); reposo(pg, 300)


def b_impresion_con_ficha(pg):
    """Imprimir con una ficha: mientras se abre, abierta, mientras se cierra y al pasar de una a otra."""
    try:
        import fitz
    except ImportError:
        caso("N14-04", "N14: lectura del PDF del reporte (requiere PyMuPDF)", "PyMuPDF instalado", "PyMuPDF no está instalado")
        return
    ABRIR, CERRAR, OTRA = "document.querySelector('#anio .casa-cifra').click()", "document.querySelector('#drCerrar').click()", "document.querySelector('#drCuerpo .casa-abre').click()"
    sale = {}
    for nombre, antes, cambio, espera in (("al abrirla", None, ABRIR, 60), ("abierta", None, ABRIR, 700), ("al cerrarla", ABRIR, CERRAR, 60), ("de una a otra", ABRIR, OTRA, 60)):
        ir(pg, "tablero")
        if antes:
            pg.evaluate(antes); pg.wait_for_selector("#drawer:not([hidden])"); reposo(pg, 100)
        pg.evaluate(cambio); pg.wait_for_timeout(espera)
        hoja = fitz.open(stream=pg.pdf(prefer_css_page_size=True, print_background=True), filetype="pdf")
        sale[nombre] = (len(hoja), "Pipeline comercial de ERA" in hoja[0].get_text(), "De dónde sale" in "".join(p.get_text() for p in hoja))
        reposo(pg, 300); cerrar_panel(pg)
    caso("N14-04", "N14: con una ficha abierta, o mientras se abre, se cierra o cambia, sale sólo el reporte y en una hoja", {k: (1, True, False) for k in sale}, sale)


def b_impresion_sin_propiedad(navegador, url):
    """Un navegador que no dice qué cambio sigue en curso, como el de GitHub: el reporte también sale en una hoja."""
    try:
        import fitz
    except ImportError:
        caso("N14-05", "N14: lectura del PDF del reporte (requiere PyMuPDF)", "PyMuPDF instalado", "PyMuPDF no está instalado")
        return
    c = navegador.new_context(viewport={"width": 1366, "height": 768}, locale="es-MX")
    c.add_init_script("delete Element.prototype.activeViewTransition; delete Document.prototype.activeViewTransition;")
    p = nueva_pagina(c, "impresion_sin_propiedad"); p.goto(url + "index.html"); esperar_listo(p)
    hojas = {"la propiedad existe": p.evaluate("'activeViewTransition' in Element.prototype || 'activeViewTransition' in Document.prototype")}
    for espera in (0, 80, 200, 330, 600):
        ir(p, "tablero"); p.evaluate("document.querySelector('#menu-reporte').click()"); p.wait_for_timeout(espera)
        hoja = fitz.open(stream=p.pdf(prefer_css_page_size=True, print_background=True), filetype="pdf")
        hojas[espera] = (len(hoja), "Pipeline comercial de ERA" in hoja[0].get_text())
    caso("N14-05", "N14: lo mismo en un navegador que no dice qué cambio sigue en curso", {"la propiedad existe": False, **{e: (1, True) for e in (0, 80, 200, 330, 600)}}, hojas)
    c.close()


def b_v5(pg):
    """N19 a N21 de la cuarta auditoría: importes de la cartera por cliente, «nada se guarda» a 390 y celdas y conteos rotulados."""
    como(pg, "demo-oid-registra")
    ir(pg, "tablero"); parte(pg, "cartera"); suyos = barras(pg, "g-cartera")
    ir(pg, "cuentas"); en_cuentas = {c: (m, u) for c, m, u in pg.eval_on_selector_all("#cuentas .acc", "L => L.map(r => [r.querySelector('.casa-abre').textContent.trim(), Number(r.dataset.mensual), Number(r.dataset.unavez)])")}
    caso("N19-01", "N19: cada cliente dice en el tablero lo mismo que suman sus contratos en Cuentas: doce meses más lo que no se repite", {k: miles1(en_cuentas[k][0] * 12 + en_cuentas[k][1]) for k in suyos}, suyos)
    ir(pg, "registros")
    pg.select_option("#selLista", "Oportunidades"); reposo(pg, 300)
    vacias = pg.evaluate("(() => { const ths = [...document.querySelectorAll('#tabla thead th')]; const cols = ths.map((th, i) => th.querySelector('small') ? i : -1).filter(i => i >= 0); let n = 0, sin = 0; for (const r of document.querySelectorAll('#tabla tbody tr')) for (const i of cols) { const s = r.cells[i].textContent.trim(); if (!s) n++; if (s === 'Sin monto') sin++; } return [n, sin]; })()")
    caso("N21-01", "N21: en Registros ninguna celda de monto queda vacía; las oportunidades sin monto dicen «Sin monto»", (0, True), (vacias[0], vacias[1] > 0))
    pg.select_option("#selLista", "Contratos"); reposo(pg, 300)
    ir(pg, "tablero")
    activos = kpi(pg, "activos")
    ir(pg, "registros")
    conteo = pg.inner_text("#regConteo")
    n = pg.get_attribute("#tabla", "data-n")
    no_suman = pg.locator("#tabla tbody td", has_text="no suma a la cartera").count()
    m = re.fullmatch(r"(\d+) contratos?(?:; (\d+) ya terminó y no cuenta en la cartera|; (\d+) ya terminaron y no cuentan en la cartera)?", conteo.strip()); fuera_ = int(n) - int(activos)
    caso("N21-02", "N21: en Contratos el conteo dice cuántos ya no cuentan en la cartera y cada contrato que no suma lo dice en su estado",
         (n, fuera_, fuera_), (m and m.group(1), m and int(m.group(2) or m.group(3) or 0), no_suman))
    pg.select_option("#selLista", "Oportunidades"); reposo(pg, 200)
    pg.set_viewport_size({"width": 390, "height": 844}); reposo(pg, 300)  # el menú se desliza fuera de la pantalla y mientras tanto parece a la vista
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
    vistos = sorted(p.eval_on_selector_all("#tabla tbody tr", "rs => rs.map(r => r.cells[0].querySelector('.casa-abre').textContent.trim())"))
    caso("CD02", "El filtro «Sólo por completar» muestra exactamente las oportunidades marcadas, sin repetir en cada una la insignia que ya dice el filtro (Z21)", (ids, 0), (vistos, p.locator("#tabla tbody .completar").count()))
    p.select_option("#selCompletar", ""); reposo(p, 300)
    caso("CD03", "Con «Todos» vuelve la lista completa y las insignias sólo en las marcadas", (str(len(L["Oportunidades"])), len(ids)), (p.get_attribute("#tabla", "data-n"), p.locator("#tabla tbody .completar").count()))
    # Editar una oportunidad marcada: el formulario lo avisa y, al guardar, el flujo la deja en No
    objetivo = marcados["Oportunidades"][0]["id"]
    p.select_option("#selCompletar", "1"); reposo(p, 200)
    p.locator("#tabla tbody .casa-abre", has_text=f"OP-{objetivo:03d}").first.click(); p.wait_for_selector("#drawer:not([hidden])")
    ficha = p.locator("#fichaCompletar").count()
    p.click("#drCuerpo button:has-text('Editar oportunidad')"); p.wait_for_selector("#formRegistro")
    aviso = p.locator("#formCompletar").is_visible()
    # La demostración trae los huecos del libro: a ésta le falta el próximo paso con su fecha
    p.fill("#f-ProximoPaso", "Completar los datos que faltan"); p.fill("#f-FechaProximoPaso", (dt.date.today() + dt.timedelta(days=7)).isoformat())
    p.click("#btnRevisar"); p.wait_for_selector("#confirmacion, #resumenErrores", timeout=10000)
    if p.locator("#resumenErrores").count():
        caso("CD04", "Al editar una oportunidad por completar se puede guardar tras completar lo que exige la etapa", "confirmación", p.inner_text("#resumenErrores"))
    else:
        p.click("#btnConfirmar"); p.wait_for_selector("#acuse", timeout=20000)
        L2 = p.evaluate("window.sistemaComercialDemo.exportarListas()")
        despues = next(x for x in L2["Oportunidades"] if x["id"] == objetivo)["campos"].get("CompletarDatos")
        p.evaluate("v => { location.hash = 'vista=' + v; }", "tablero"); p.wait_for_selector("#v-tablero:not([hidden])"); reposo(p, 300)
        caso("CD04", "La ficha dice qué falta y el formulario lo avisa; al guardar, el flujo la deja en No y el contador baja en uno", (1, True, False, str(n - 1)),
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


def insignia_esperada(o, corte, frase=False):
    """Lo que se lee en la insignia del semáforo: su color y sus días o, en las tarjetas, que son días sin seguimiento."""
    if not o["abierta"]:
        return "Cerrado"
    if not o["seg"]:
        return "Sin fecha de seguimiento" if frase else f"{o['sem']}, sin fecha"
    d = corte - o["seg"][0]
    dias = "hoy" if d == 0 else f"{num(d)} {'día' if d == 1 else 'días'}"  # 1.4.1 (n3)
    return f"{o['sem']}, {dias}" if not frase else f"Con seguimiento {dias}" if d == 0 else f"{dias} sin seguimiento"


JS_INSIGNIA = "e => (e.querySelector('[aria-hidden]') || e).textContent.trim()"


def abrir_ficha(pg, id_op):
    ir(pg, "oportunidades")
    pg.click("#sub-tablero"); reposo(pg, 300); tarjeta = pg.locator(f".tcard[data-id='{id_op}']")
    while not tarjeta.count():  # cada columna enseña cinco; las demás se abren ahí mismo
        pg.locator(".ver-tarjetas[aria-expanded='false']").first.click(); reposo(pg, 100)
    tarjeta.first.click()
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


# Lo que dice la meta en la frase del tablero y en el reporte
def frases_meta(a, p, meta, anio):
    """La frase y su apoyo: lo asegurado se compara con la meta; con lo que puede entrar se dice cuánto falta o cuánto sobra (C-08, M1)."""
    dicha = miles0(meta)
    frase = f"La cartera asegurada cubre el {pct(a / meta)} de la meta de {anio}" if a > 0 else f"No hay cartera asegurada con estos filtros para la meta de {anio}"
    if a + p >= meta:
        return frase, f"Con lo que puede entrar son {miles0(p)} más: {miles0(a + p - meta)} miles de dólares por encima de {dicha}."
    return frase, f"Con los {miles0(p)} que pueden entrar faltarían {miles0(meta - a - p)} miles de dólares para llegar a {dicha}." if p > 0 else f"Tampoco hay nada por entrar: faltan {miles0(meta - a - p)} miles de dólares."


META_DEMO = Decimal(re.search(r"metaAnualMilesDolares: (\d+)", (RAIZ / "config/config.demo.js").read_text(encoding="utf-8")).group(1)) * 1000


def con_meta(pagina, meta):
    """La misma demostración con otra meta en su configuración, o sin ella."""
    texto = re.sub(r"metaAnualMilesDolares: \d+", f"metaAnualMilesDolares: {meta}", (RAIZ / "config/config.demo.js").read_text(encoding="utf-8"))
    pagina.route("**/config/config.demo.js", lambda r: r.fulfill(content_type="text/javascript", body=texto))


def b_v14(pg):
    como(pg, "demo-oid-registra")
    ir(pg, "tablero")
    L = listas(pg)
    X = independiente(L, pg.evaluate("window.sistemaComercialDemo.corte()"))
    corte, usuarios = X["corte"], X["usuarios"]
    abiertas = sorted((o for o in X["ops"].values() if o["abierta"]), key=lambda o: o["id"])
    # S01: motivo con los días y el tipo de seguimiento, y la probabilidad junto al semáforo en la ficha
    porTipo = {}
    for o in abiertas:
        if o["seg"]:
            porTipo.setdefault(o["seg"][1], o)
    res = {}
    for t, o in porTipo.items():
        abrir_ficha(pg, o["id"])
        motivo, cab, cuerpo = pg.inner_text("#fichaMotivo"), pg.inner_text("#fichaSemaforo"), pg.inner_text("#drCuerpo")
        d = corte - o["seg"][0]
        dias_txt = "es de hoy" if d == 0 else "Pasó 1 día" if d == 1 else f"Pasaron {d} días"
        p = X["probabilidad"][o["campos"]["Etapa"]]
        res[t] = (f"({o['sem'].lower()}: " in motivo, dias_txt in motivo, ORIGEN[t] in motivo and fecha_es(o["seg"][0]) in motivo,
                  cab.startswith("Seguimiento:") and pg.eval_on_selector("#fichaSemaforo .casa-estado", JS_INSIGNIA) == insignia_esperada(o, corte) and "probabilidad" not in cab
                  and (p is None or f"Probabilidad de la etapa\n{pct(p)}" in cuerpo or f"Probabilidad de la etapa\t{pct(p)}" in cuerpo))
        cerrar_panel(pg)
    caso("S01", "C-03 y M9: la ficha dice el color, los días y el tipo de seguimiento; «Seguimiento:» con la insignia «Color, N días» y la probabilidad una sola vez, en su renglón",
         ({t: (True, True, True, True) for t in res}, True), (res, {"actividad", "cuenta", "etapa"} <= set(res)))
    # S02: el próximo paso vencido ya no pone rojo
    venc = [o for o in abiertas if dia(o["campos"].get("FechaProximoPaso")) is not None and dia(o["campos"]["FechaProximoPaso"]) < corte and o["sem"] != "Rojo"]
    ok = None
    if venc:
        abrir_ficha(pg, venc[0]["id"])
        m = pg.inner_text("#fichaMotivo")
        ok = (f"({venc[0]['sem'].lower()}: " in m, "venció" not in m, "no cambia el color" in pg.text_content("#fichaReglaSemaforo"))
        cerrar_panel(pg)
    caso("S02", "C-03: una oportunidad con el próximo paso vencido y seguimiento reciente no queda en rojo; la ficha lo explica", (True, (True, True, True)), (bool(venc), ok))
    # S03: tarjetas del tablero por etapa con la probabilidad de la etapa junto al semáforo
    ir(pg, "oportunidades"); pg.click("#sub-tablero"); reposo(pg, 300)
    for _ in range(pg.locator(".ver-tarjetas[aria-expanded='false']").count()):
        pg.locator(".ver-tarjetas[aria-expanded='false']").first.click(); reposo(pg, 100)
    tarjetas = pg.eval_on_selector_all(".tcard", "cs => cs.map(c => { const s = c.querySelector('.casa-estado'); return [Number(c.dataset.id), [(s.querySelector('[aria-hidden]') || s).textContent.trim(), (s.querySelector('.casa-oculto')?.textContent.match(/^Seguimiento en (\\w+)/) || [])[1] ?? null], /probabilidad/i.test(c.textContent)]; })")
    cabezas = dict(pg.eval_on_selector_all(".col", "cs => cs.map(c => [c.dataset.etapa, c.querySelector('.col-head .col-prob')?.textContent.trim() ?? null])"))
    esperado, esperado_cab = {}, {}
    for o in X["ops"].values():
        p = X["probabilidad"][o["campos"]["Etapa"]]
        esperado[o["id"]] = [[insignia_esperada(o, corte, frase=True), o["sem"].lower() if o["abierta"] else None], False]
        if o["abierta"]:
            esperado_cab[o["campos"]["Etapa"]] = f"{pct(p)} de probabilidad" if p is not None else "Sin probabilidad en el catálogo"
        else:
            esperado_cab.setdefault(o["campos"]["Etapa"], "Etapa cerrada")
    # 1.4.1 (m1, visto bueno de Leonardo): la probabilidad va una vez en el encabezado de la columna y no en cada tarjeta
    caso("S03", "C-03, M9 y m1: cada tarjeta del tablero por etapa dice cuántos días lleva sin seguimiento, con su color también para el lector de pantalla; la probabilidad de la etapa va una vez en el encabezado de su columna y las cerradas dicen «Etapa cerrada»",
         (esperado, esperado_cab, True), ({i: [s, p] for i, s, p in tarjetas}, cabezas, all(x in pg.inner_text("#leyendaSemaforo") for x in ("verde", "amarillo", "rojo"))))
    pg.click("#sub-embudo"); reposo(pg, 200)
    # S04: leyendas y ayuda del semáforo
    ir(pg, "tablero"); parte(pg, "seguimiento")
    sub = pg.inner_text("#g-semaforo + .casa-nota")
    pg.click("#ayudaSemaforo summary"); reposo(pg, 100)
    reglas = pg.locator("#ayudaSemaforo li").all_inner_texts()
    caso("S04", "C-03: el semáforo dice los umbrales y su ayuda explica las seis reglas (seguimiento, cambio de etapa y próximo paso vencido)",
         (True, 6, True, True, True), ("verde de 0 a 15, amarillo de 16 a 30 y rojo más de 30" in sub.lower(), len(reglas), any("no cambia el color" in r for r in reglas),
                                       any("mover de etapa reinicia el semáforo" in r for r in reglas), "Amarillo: de 16 a 30 días sin seguimiento." in reglas))
    # R01, R04 y R06: lo que se hizo y lo que venció, una sola vez cada cosa
    caso("R06", "M6: «Seguimiento» trae el semáforo, las actividades por tipo y, por persona, sus actividades y sus pasos vencidos; nada se repite en otra parte", (["g-semaforo", "g-tipos", "porResponsable"], 0),
         (pg.eval_on_selector_all("#comoVaZona :is(.casa-barras, table)", "L => L.map(e => e.id)"), pg.locator("#v-tablero :is(.casa-barras, table)[id='g-tipos'] ~ [id='g-tipos']").count()))
    abre = {}
    for nombre, sel in (("actividades", "#comoVaZona .casa-dos > div:nth-child(2) h3 .casa-num"), ("la primera barra por tipo", "#g-tipos .casa-barra >> nth=0"), ("actividades de una persona", "#porResponsable tbody td:nth-child(2) .casa-num >> nth=0"), ("vencidos de una persona", "#porResponsable tbody td:nth-child(3) .casa-num >> nth=0")):
        dice = re.search(r"[\d,]+", pg.inner_text(f"{sel} >> .barra-valor") if "barra" in nombre else pg.inner_text(sel)).group(); abre[nombre] = dice == panel(pg, sel)[0]
    caso("R05", "C-04: cada número de «Seguimiento» abre su detalle con el mismo número de elementos", {k: True for k in abre}, abre)
    # G01 a G03: lo que puede entrar por tipo de cliente, conectado y cuadrado
    parte(pg, "oportunidades")
    filas = pg.eval_on_selector_all("#pipelineGrupos tbody tr", "rs => rs.map(r => [r.dataset.tipoCliente, ...[...r.cells].map(c => c.textContent.trim()), Number(r.dataset.n), Number(r.dataset.ponderado)])")
    pie = pg.eval_on_selector("#pipelineGrupos tfoot tr", "r => [...[...r.cells].slice(1).map(c => c.textContent.trim()), Number(r.dataset.n), Number(r.dataset.ponderado)]")
    caso("G01", "C-04: oportunidades abiertas, lo que puede entrar y pasos vencidos de clientes actuales, prospectos y aliados contra la cuenta independiente (relación de la cuenta)",
         {g: [NOMBRE_GRUPO[g], num(n), miles0(p), num(X["vencidos_grupo"][g])] for g, (n, p) in X["grupos"].items()}, {f[0]: f[1:5] for f in filas})
    caso("G02", "C-04: el pie es la cifra del tablero y la suma sin redondear de los grupos es igual al pie",
         (X["cifras"]["abiertas"], X["cifras"]["ponderado"], num(sum(X["vencidos"].values())), True, True), (*pie[:3], sum(f[5] for f in filas) == pie[3], abs(sum(f[6] for f in filas) - pie[4]) < 1e-6))
    det, esp = {}, {}
    for g, (n, p) in X["grupos"].items():
        if not n:
            continue
        fila, v = f"#pipelineGrupos tbody tr[data-tipo-cliente='{g}']", X["vencidos_grupo"][g]
        det[g] = [cifra(pg, f"{fila} > :nth-child({i})") for i in (2, 3, 4)]
        esp[g] = [[num(n)], [num(n), miles0(p)] if miles0(p) != "0" else ["no se pulsa", "0"], [num(v)] if v else ["no se pulsa", "0"]]
    det["total"] = [cifra(pg, f"#pipelineGrupos tfoot tr > :nth-child({i})") for i in (2, 3, 4)]
    esp["total"] = [[X["cifras"]["abiertas"]], [X["cifras"]["abiertas"], X["cifras"]["ponderado"]], [num(sum(X["vencidos"].values()))]]
    det = {k: [x[:len(y)] for x, y in zip(v, esp[k])] for k, v in det.items()}
    caso("G03", "C-04: cada número por tipo de cliente abre su detalle con el mismo conteo y el mismo total; un cero no se pulsa (Z22)", esp, det)
    parte(pg, "cartera"); n = X["cartera_no_cliente"]
    caso("G04", "C-04: si algún contrato activo es de una cuenta que no está marcada como cliente, la cartera lo dice y los enseña; si no, no dice nada", None if not n else (True, num(n)),
         (pg.inner_text("#notaCartera").startswith(f"{num(n)} contrato"), panel(pg, "#notaCartera button")[0]) if pg.locator("#notaCartera").count() else None)
    caso("B2", "B2: la hora de la lectura se ve una sola vez, en el encabezado (Z04)", (1, False),
         (pg.eval_on_selector_all("[data-hora]", "es => es.filter(e => e.getBoundingClientRect().width && /^Datos de las \\d{2}:\\d{2}$/.test(e.textContent)).length"), bool(re.search(r"leídos|Datos de las", pg.inner_text("#v-tablero")))))
    # E01: cambios de etapa recientes
    ir(pg, "renovaciones")
    sin_anio = lambda d: fecha_es(d).rsplit(" de ", 1)[0]  # noqa: E731
    lis = pg.eval_on_selector_all("#cambiosLista tr", "ls => ls.map(l => [Number(l.dataset.id), l.innerText])")
    bien = all(X["ops"][i]["campos"]["Etapa"] in t and sin_anio(dia(X["ops"][i]["campos"]["FechaEntradaEtapa"])) in t and usuarios.get(X["ops"][i]["campos"]["Responsable"], "") in t for i, t in lis)
    n, nota = len(X["cambios"]), pg.inner_text("#cambiosEtapa .casa-nota >> nth=0")
    caso("E01", "C-03 y m4: «Cambios de etapa» tiene las oportunidades que entraron a su etapa en los últimos 7 días, con cuenta, etapa nueva, fecha y responsable, y dice cuántas de ellas enseña",
         (n, min(10, n), True, True, True), (int(pg.get_attribute("#cambiosLista", "data-n")), len(lis), all(i in X["cambios"] for i, _ in lis), bien, "últimos 7 días" in nota and (n <= 10 or f"los 10 más recientes de {num(n)}" in nota)))
    # J16 a J19: reporte para Dirección separado por tipo de cliente y con la meta
    ir(pg, "reporte")
    rep = {r[0]: r[1:] for r in pg.eval_on_selector_all("#repGrupos tbody tr", "rs => rs.map(r => [r.dataset.tipoCliente, r.cells[1].textContent.trim(), r.cells[2].textContent.trim()])")}
    lectura = pg.inner_text("#repLecturaPipeline")
    caso("J16", "C-04: el reporte trae el pipeline por tipo de cliente igual al tablero y la lectura lo separa en clientes actuales y prospectos",
         ({f[0]: [f[2], f[3]] for f in filas}, True, True), (rep, f"{miles0(X['grupos']['actuales'][1])} en {num(X['grupos']['actuales'][0])} de clientes actuales" in lectura,
                                                              f"{miles0(X['grupos']['prospectos'][1])} en {num(X['grupos']['prospectos'][0])} de prospectos" in lectura))
    tramos = pg.eval_on_selector_all("#repGraficaEmbudo .rep-fila", "fs => fs.map(f => [f.dataset.etapa, Number(f.querySelector('.rep-num').textContent), Object.fromEntries([...f.querySelectorAll('.rep-tramo')].map(t => [t.dataset.grupo, Number(t.dataset.n)]))])")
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
         ({e: t for e, _, t in tramos}, all(sum(t.values()) == n for _, n, t in tramos), leyenda))
    a, p, anio = Decimal(str(X["asegurado"])), Decimal(str(X["potencial"])), (dt.date(1970, 1, 1) + dt.timedelta(days=corte)).year
    caso("J18", "C-08, M1 y M2: el reporte trae la meta con las cifras del tablero: su frase, lo que falta y las tres partes de la barra",
         (*frases_meta(a, p, META_DEMO, anio), {"asegurado": pct(a / META_DEMO), "potencial": pct(p / META_DEMO), "meta": miles0(META_DEMO)}),
         (espacios(pg.inner_text("#repMeta-t")), espacios(pg.inner_text("#repMeta .casa-nota"))[:len(frases_meta(a, p, META_DEMO, anio)[1])], {k: espacios(v) for k, v in pg.eval_on_selector_all("#repMeta .meta-parte", "L => L.map(e => [e.dataset.meta, e.querySelector('b').textContent])")}))
    filas_pasos = pg.eval_on_selector_all("#repPasos tbody tr", "rs => rs.filter(r => r.cells.length === 5).map(r => [r.cells[0].textContent, r.cells[0].querySelector('.rep-vencido')?.textContent === 'Vencido'])")
    def dia_de(texto):
        m_ = re.match(r"(\d{1,2}) de ([a-z]+) de (\d{4})", texto)
        return (dt.date(int(m_.group(3)), MESES_ES.index(m_.group(2)) + 1, int(m_.group(1))) - dt.date(1970, 1, 1)).days
    caso("J19", "M7: en el reporte cada próximo paso con fecha antes de hoy dice «Vencido» y la columna se llama «Días sin seguimiento»",
         ([dia_de(f) < corte for f, _ in filas_pasos], "Días sin seguimiento"), ([v for _, v in filas_pasos], pg.eval_on_selector("#repPasos thead th:last-child", "e => e.textContent")))


def b_meta_en_frase(navegador, url):
    """Si el archivo de la figura no carga, el tablero contesta lo mismo con una frase y una barra: la meta, lo que falta y cómo se forma."""
    c = navegador.new_context(viewport={"width": 1366, "height": 900}, reduced_motion="reduce"); p = nueva_pagina(c, "meta-en-frase", registrar=False)
    p.route("**/vendor/diseno/figuras.js", lambda r: r.abort()); p.goto(url + "index.html"); esperar_listo(p); reposo(p)
    X = independiente(listas(p), p.evaluate("window.sistemaComercialDemo.corte()")); meta, dicha = META_DEMO, miles0(META_DEMO)
    a, q, anio = Decimal(str(X["asegurado"])), Decimal(str(X["potencial"])), (dt.date(1970, 1, 1) + dt.timedelta(days=X["corte"])).year
    dice = lambda: (espacios(p.inner_text("#v-tablero .casa-frase")), espacios(p.inner_text("#v-tablero .casa-apoyo")))  # noqa: E731
    partes = lambda: {k: espacios(v) for k, v in p.eval_on_selector_all("#metaBarraCaja .meta-parte", "L => L.map(e => [e.dataset.meta, e.querySelector('b').textContent])")}  # noqa: E731
    frase, apoyo = frases_meta(a, q, meta, anio)
    caso("M01", "C-08, M1 y M2: la frase dice qué parte de la meta está asegurada y el apoyo cuánto falta con lo que puede entrar; lo firme y lo probable no se suman en un solo porcentaje",
         ((frase, True), {"asegurado": pct(a / meta), "potencial": pct(q / meta), "meta": dicha}, False), ((dice()[0], dice()[1].startswith(apoyo)), partes(), pct((a + q) / meta) in p.inner_text("#v-tablero .casa-respuesta")))
    m = p.evaluate("() => { const b = document.querySelector('#metaBarra').getBoundingClientRect(), x = s => document.querySelector('#metaBarra ' + s).getBoundingClientRect(); return [x('.meta-asegurado').width / b.width, x('.meta-potencial').width / b.width, (x('.meta-raya').right - b.left) / b.width]; }")
    escala = max(meta, a + q)
    caso("M04", "M3 y m7: la barra mide lo que dice y la raya naranja está en la meta", [True, True, True], [abs(x - float(y / escala)) < 0.01 for x, y in zip(m, (a, q, meta))])
    resto, texto = abs(a + q - meta), p.get_attribute("#metaBarra", "aria-label")
    caso("M02", "C-08: lo asegurado y lo que puede entrar abren su detalle con el mismo total que la cuenta independiente y la barra se oye completa",
         (X["cifras"]["anualizada"], X["cifras"]["ponderado"], True), (panel(p, "#v-tablero .casa-respuesta [data-kpi='anualizada']")[-1], panel(p, "#v-tablero .casa-respuesta [data-kpi='ponderado']")[-1] if p.locator("#v-tablero .casa-respuesta [data-kpi='ponderado']").count() else X["cifras"]["ponderado"], f"asegurado {miles0(a)}" in texto and f"puede entrar {miles0(q)}" in texto))
    total = panel(p, "#v-tablero [data-meta='resto']"); p.click("#v-tablero [data-meta='resto']"); p.wait_for_selector("#metaOperacion"); operacion, cuerpo = p.inner_text("#metaOperacion"), p.inner_text("#drCuerpo"); cerrar_panel(p)
    caso("B1", "B1: lo que falta se pulsa y abre su formación: meta, asegurado y lo que puede entrar (enlazados), operación escrita y filtros", ([miles0(resto)], True, True),
         (total, (f"{miles0(a)} + {miles0(q)} − {dicha}" if a + q >= meta else f"{dicha} − {miles0(a)} − {miles0(q)}") in operacion, "Filtros" in cuerpo and "Meta anual" in cuerpo))
    # Lo que no entra en estas cifras no desaparece: se cuenta aparte, por contratos y oportunidades, y cada número abre los suyos
    def fuera(regla):
        k, o = (sum(1 for x in X[c].values() if x[vive] and regla(x)) for c, vive in (("contratos", "activo"), ("ops", "abierta")))
        return " y ".join(f"{num(n)} {uno if n == 1 else varios}" for n, uno, varios in ((k, "contrato", "contratos"), (o, "oportunidad", "oportunidades")) if n), [num(k + o)]
    caso("M05", "Lo que todavía no tiene monto y lo que está en otra moneda se cuenta junto a lo que puede entrar, y cada número abre los suyos",
         [fuera(lambda x: x["anual"] is None), fuera(lambda x: x["anual"] is not None and not x["dol"])], [(p.inner_text(s), panel(p, s)[:1]) for s in ("#v-tablero [data-sin-monto]", "#v-tablero [data-otra-moneda]")])
    resp = sorted({X["usuarios"][o["campos"]["Responsable"]] for o in X["ops"].values()})[-1]; filtrar(p, "responsable", label=resp); reposo(p, 300)
    F = p.evaluate("Object.fromEntries(['asegurado', 'potencial'].map(k => [k, document.querySelector('#metaBarraCaja').dataset[k]]))"); fa, fq = Decimal(F["asegurado"]), Decimal(F["potencial"]); frase, apoyo = frases_meta(fa, fq, meta, anio)
    caso("M03", f"C-08: con el filtro de responsable ({resp}) la frase y lo que falta siguen a lo filtrado y se avisa que la meta es de toda ERA", (frase, True, True), (dice()[0], dice()[1].startswith(apoyo), "La meta es de toda ERA." in dice()[1]))
    c.close()


# ---------- El año por delante: la figura del tablero y del formulario ----------
def lugares_del_anio(X, corte):
    """Dónde cae cada contrato y cada oportunidad, contado aparte: un mes, antes, después, o por qué no se puede dibujar. Cada uno, una vez."""
    y, m = divmod((dt.date(1970, 1, 1) + dt.timedelta(days=corte)).year * 12 + (dt.date(1970, 1, 1) + dt.timedelta(days=corte)).month - 1, 12); meses = [f"{(y * 12 + m + i) // 12}-{(y * 12 + m + i) % 12 + 1:02d}" for i in range(12)]
    L = {k: {"contratos": [], "ops": [], "sin": []} for k in [*meses, "antes", "despues", "sin-monto", "sin-fecha", "sin-sumar"]}
    donde = lambda f, sin_dia: sin_dia if not f else "antes" if f[:7] < meses[0] else "despues" if f[:7] > meses[-1] else f[:7]
    for cual, vivos, vale, fecha, sin_dia in (("contratos", [c for c in X["contratos"].values() if c["activo"]], "anual", "FechaVencimiento", "despues"), ("ops", [o for o in X["ops"].values() if o["abierta"]], "pond", "FechaEsperadaCierre", "sin-fecha")):
        for x in vivos:
            suyo = donde(x["campos"].get(fecha), sin_dia)
            L["sin-monto" if x["anual"] is None else suyo if x["dol"] and x[vale] else "sin-sumar"][cual].append(x)
            if x["anual"] is None and suyo != "sin-fecha":
                L[suyo]["sin"].append(x)
    return meses, L


JS_ANIO = """() => { const q = s => [...document.querySelectorAll('#anio ' + s)], t = e => e ? e.textContent.replace(/\\s+/g, ' ').trim() : null;
  return { meses: Object.fromEntries(q('.casa-mes').map(b => [b.dataset.clave, b.getAttribute('aria-label')])), puesto: q('.casa-mes[aria-pressed="true"], .casa-falta [aria-pressed="true"]').map(b => b.dataset.clave), losas: q('.casa-losa').map(e => e.dataset.clave).sort(),
    falta: t(q('.casa-falta')[0]), grupos: Object.fromEntries(q('.casa-falta .casa-num').map(b => [b.dataset.clave, t(b)])), meta: q('.casa-anio-meta').length, arriba: t(q('.casa-anio-arriba .casa-cifra')[0]), abajo: t(q('.casa-anio-abajo .casa-cifra')[0]), aviso: t(q('.casa-anio-aviso')[0]), nombres: q('.casa-anio-cifra > span').map(t), de: t(q('.casa-anio-abajo .casa-anio-cifra > span > .casa-num')[0]),
    cuadros: q('.casa-cuadro').length, sin: q('.casa-cuadro--sin').length, etapas: Object.fromEntries(q('.casa-etapa').map(e => [e.dataset.clave, Number(t(e.querySelector('.casa-area-nombre b')))])), prendidos: q('.casa-cuadro[data-si]').length }; }"""
JS_CIFRAS_DENTRO = """() => { const a = document.querySelector('#anio').getBoundingClientRect(), margen = parseFloat(getComputedStyle(document.querySelector('.casa-hoja')).paddingLeft);
  return [...document.querySelectorAll('#anio .casa-cifra, #anio .casa-anio-cifra > span, #anio .casa-falta, #anio .casa-clave')].filter(e => { const g = document.createRange(); g.selectNodeContents(e); const r = g.getBoundingClientRect(), aire = -parseFloat(e.style.getPropertyValue('--aire')) * parseFloat(getComputedStyle(e).fontSize) || 0; // lo que la letra trae en blanco a la izquierda del dígito: la figura lo quita para que la tinta quede en el margen
    return r.width && (r.right > a.right - margen + 1.5 || r.left < a.left + margen - aire - 1.5); }).map(e => e.textContent.trim().slice(0, 40)); }"""
IDS_DEL_MES = "() => Object.fromEntries(['mesContratos', 'mesOportunidades'].map(t => [t, [...document.querySelectorAll(`#${t} tbody tr[data-id]`)].map(f => Number(f.dataset.id)).sort((a, b) => a - b)]))"


# Lo que se lee en cada columna de una tabla: el lugar que le queda, el de su palabra más larga y si trae una frase. Lo que se corta con puntos a propósito, con su
# texto completo al pasar el cursor, no cuenta
JS_COLUMNAS = """() => { const c2 = document.createElement('canvas').getContext('2d'), malas = {};
  for (const t of document.querySelectorAll('.view:not([hidden]) table, #drawer:not([hidden]) table')) for (const f of t.rows) for (const c of f.cells) {
    if (c.colSpan > 1 || !c.checkVisibility()) continue;
    const s = getComputedStyle(c), ancho = c.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight), w = document.createTreeWalker(c, NodeFilter.SHOW_TEXT); let n, larga = 0, palabras = 0, entera = 0;
    while ((n = w.nextNode())) { const e = n.parentElement, se = getComputedStyle(e); if (!n.textContent.trim() || e.closest('.casa-oculto, .casa-estado') || !e.checkVisibility() || se.textOverflow === 'ellipsis' || se.whiteSpace === 'nowrap') continue;
      c2.font = `${se.fontWeight} ${se.fontSize} ${se.fontFamily}`; entera = Math.max(entera, c2.measureText(n.textContent.trim()).width); for (const p of n.textContent.trim().split(/\\s+/)) { larga = Math.max(larga, c2.measureText(p).width); palabras++; } }
    if (palabras && (ancho < larga - 1 || (palabras >= 3 && ancho < Math.min(88, entera)))) malas[`${t.id || t.className}: ${t.tHead?.rows[0]?.cells[c.cellIndex]?.textContent.trim() || 'columna ' + (c.cellIndex + 1)}`] ??= [Math.round(ancho), Math.round(larga), c.textContent.trim().slice(0, 40)];
  }
  return malas; }"""


def b_columnas(navegador, url):
    """Ninguna columna con texto se queda sin lugar: su palabra más larga cabe completa y una frase tiene al menos 88 píxeles. En las ocho secciones, con cada rol y con lo que se elige en ellas."""
    malas = {}
    for rol, oid in (("Registra", "demo-oid-registra"), ("Consulta", "demo-oid-consulta"), ("Administra", "demo-oid-administra")):
        c = navegador.new_context(viewport={"width": 1366, "height": 900}, reduced_motion="reduce", locale="es-MX"); p = nueva_pagina(c, f"columnas-{rol}", registrar=False); p.goto(url + "index.html"); esperar_listo(p)
        if rol != "Registra":
            como(p, oid)

        def mide(donde):
            for ancho, alto in ((1440, 900), (1366, 768), (1180, 800), (1024, 768)):
                p.set_viewport_size({"width": ancho, "height": alto}); reposo(p, 60); r = p.evaluate(JS_COLUMNAS)
                if r:
                    malas[f"{rol}, {donde}, {ancho}"] = r
            p.set_viewport_size({"width": 1366, "height": 900}); reposo(p, 60)
        for v in VISTAS:
            if not p.locator(f"#menu-{v}").count():
                continue
            ir(p, v); reposo(p, 60)
            for cual, elige in {"tablero": (("lo mío", None), ("de todos", lambda: p.click("#mover-todos") if p.locator("#mover-todos").count() else None), ("un mes", lambda: p.click("#anio .casa-mes[aria-label*='Vence'][aria-label*='entrar']")), ("sin monto", lambda: p.click("#anio .casa-falta [data-clave='sin-monto']"))),
                                "oportunidades": (("embudo", None), ("una etapa", lambda: p.click("#e-tabla .casa-barra[data-k='Negociación']"))), "renovaciones": (("todos", None), ("un plazo", lambda: p.click("#ren .plazo[data-b='0a30']")))}.get(v, (("", None),)):
                if elige:
                    elige(); reposo(p, 100)
                mide(f"{v} {cual}".strip())
            if v == "oportunidades":
                quitar_filtros(p); reposo(p, 60)
        c.close()
    caso("COL-01", "En las ocho secciones, con cada rol y con lo que se elige en ellas, ninguna columna con texto se queda sin lugar para leerse, de 1024 a 1440", {}, malas)


def b_otra_moneda(navegador, url):
    """Un importe que no va en dólares dice en qué va, donde quiera que salga, y lo que vino vacío del libro no se lee «null»."""
    import fitz

    def servir(ruta):
        t = ruta.fetch().text(); viejo = 'TipoIngreso: tipo, Moneda: "Dólares", Honorario: honorario,'; assert t.count(viejo) == 1
        marca = "if (k === 2) campos.CompletarDatos = true;"; assert t.count(marca) == 1  # sólo lo marcado «Completar datos» puede venir sin lo obligatorio
        t = t.replace(viejo, 'TipoIngreso: k === 3 ? null : tipo, Moneda: k === 2 ? "Pesos colombianos" : "Dólares", Honorario: k === 4 ? null : honorario,').replace(marca, "if (k === 2 || k === 3) campos.CompletarDatos = true;")
        ruta.fulfill(body=t, content_type="text/javascript")
    c = navegador.new_context(viewport={"width": 1366, "height": 900}, reduced_motion="reduce", locale="es-MX"); c.route("**/src/simulado/datos_sinteticos.js", servir)
    p = nueva_pagina(c, "otra moneda", registrar=False); p.goto(url + "index.html"); esperar_listo(p); L = listas(p)
    cual = lambda lista, k, v: next(x["id"] for x in L[lista] if x["campos"].get(k) == v)  # noqa: E731
    pesos, sin_tipo, sin_monto, euros = cual("Contratos", "Moneda", "Pesos colombianos"), cual("Contratos", "TipoIngreso", None), cual("Contratos", "Honorario", None), cual("Oportunidades", "Moneda", "Euros")
    dice = lambda s: espacios(p.locator(s).first.inner_text())  # noqa: E731
    dato = lambda t: espacios(p.evaluate("t => [...document.querySelectorAll('#drCuerpo dt')].find(d => d.textContent.trim() === t)?.nextElementSibling.textContent ?? ''", t))  # noqa: E731
    lee = {}; p.click("#mover-todos") if p.locator("#mover-todos").count() else None; reposo(p, 100)
    lee["tablero"] = [dice(f"#porRenovarLista tr[data-id='{i}'] small") for i in (pesos, sin_tipo)]
    ir(p, "renovaciones"); fila = lambda i, que: dice(f"#renTabla tr[data-id='{i}'] {que}")  # noqa: E731
    lee["renovaciones"] = [fila(pesos, ".v-monto"), fila(sin_monto, ".v-monto"), fila(sin_tipo, ".v-cuenta small"), dice("#renZona .unidad")]
    p.click(f"#renTabla tr[data-id='{pesos}'] .casa-abre"); p.wait_for_selector("#drawer:not([hidden])"); reposo(p, 150); lee["contrato"] = dato("Honorario anualizado")
    p.locator("#drCuerpo button", has_text="Editar contrato").click(); p.wait_for_selector("#formRegistro"); reposo(p, 150); lee["formulario"] = lo_que_suma(p)[0]
    abrir_ficha(p, euros); lee["oportunidad"] = [dato("Honorario anualizado"), dato("Honorario ponderado").split(" ", 1)[1]]; cerrar_panel(p)
    ir(p, "reporte"); lee["reporte"] = sorted(t for t in map(espacios, p.locator("#repRenovaciones tbody td:last-child").all_inner_texts()) if not re.fullmatch(r"[\d,.]+", t))
    lee["hojas"] = len(fitz.open(stream=p.pdf(prefer_css_page_size=True, print_background=True), filetype="pdf"))
    caso("MON-01", "Lo que no va en dólares dice en qué va: en el tablero, en Renovaciones, en las fichas, en el formulario y en el reporte, que sigue en una hoja",
         {"tablero": ["35 miles de pesos colombianos al mes", "22.5, sin tipo de ingreso"], "renovaciones": ["35 miles de pesos colombianos", "Sin monto", "Sin tipo de ingreso, vigente", "Miles de dólares; lo que va en otra moneda no se suma."], "contrato": "420 miles de pesos colombianos",
          "formulario": "No suma en miles de dólares", "oportunidad": ["40 miles de euros", "miles de euros"], "reporte": ["35 miles de pesos colombianos", "Sin monto"], "hojas": 1}, lee)
    vacios = {}
    for v in VISTAS:
        ir(p, v); reposo(p, 100); x = p.evaluate("() => [...document.querySelectorAll('#principal, #cabecera')].map(e => e.innerText).join(' ').match(/\\b(null|undefined|NaN|Invalid Date)\\b/g)")
        if x:
            vacios[v] = x
    caso("MON-02", "Un contrato sin tipo de ingreso o sin monto no deja «null» en ninguna de las ocho secciones", {}, vacios)
    fuera = {}
    for ancho, alto in ((1440, 900), (1366, 768), (1024, 768), (390, 844)):
        p.set_viewport_size({"width": ancho, "height": alto}); ir(p, "renovaciones"); reposo(p, 100)
        x = p.evaluate("() => [Math.max(0, document.documentElement.scrollWidth - innerWidth), [...document.querySelectorAll('#renTabla small')].filter(s => { const a = s.getBoundingClientRect(), t = s.closest('td').getBoundingClientRect(); return a.width && (a.right > t.right + 1 || a.left < t.left - 1 || s.scrollWidth > s.clientWidth + 1); }).map(s => s.textContent)]")
        if x != [0, []]:
            fuera[ancho] = x
    caso("MON-03", "La moneda más larga cabe en su columna: no tapa lo de junto ni ensancha la página, a 1440, 1366, 1024 y 390", {}, fuera)
    c.close()


def b_paso_sin_texto(navegador, url):
    """Un próximo paso con fecha y sin texto, como vinieron algunos del libro: se dice que falta y se escribe desde donde se vio. Uno venció hace dos meses y otro es para hoy."""
    def servir(ruta):
        t = ruta.fetch().text(); viejo = "if (no === 4 || no === 22) campos.ProximoPaso = campos.FechaProximoPaso = null;"; assert t.count(viejo) == 1
        ruta.fulfill(body=t.replace(viejo, "if (no === 4 || no === 22) { campos.ProximoPaso = null; campos.FechaProximoPaso = iso(hoyDia - (no === 4 ? 60 : 0)); }"), content_type="text/javascript")
    c = navegador.new_context(viewport={"width": 1366, "height": 900}, reduced_motion="reduce", locale="es-MX"); c.route("**/src/simulado/datos_sinteticos.js", servir)
    p = nueva_pagina(c, "paso sin texto", registrar=False); p.goto(url + "index.html"); esperar_listo(p)
    son = [(o["id"], o["campos"]["Etapa"]) for o in listas(p)["Oportunidades"] if not o["campos"].get("ProximoPaso") and o["campos"].get("FechaProximoPaso")]
    FALTA, ESCRIBE = "Sin próximo paso escrito", "Sin próximo paso escrito Escribirlo"

    def lee():
        x = {}; ir(p, "tablero")
        for b in ("#mover-todos", "#btnMoverTodo[aria-expanded='false']"):
            if p.locator(b).count():
                p.click(b); reposo(p, 100)
        dice = lambda sel: sorted({espacios(t).split(ESCRIBE)[0] + ESCRIBE if ESCRIBE in espacios(t) else espacios(t)[:len(FALTA)] for t in p.locator(sel).all_inner_texts()})  # noqa: E731
        x["tablero"] = dice(", ".join(f"#moverLista tr[data-id='{i}'] .p-paso" for i, _ in son)); ir(p, "renovaciones"); x["renovaciones"] = dice(", ".join(f"#pasosLista tr[data-id='{i}'] .p-paso" for i, _ in son))
        ir(p, "oportunidades"); p.click("#sub-embudo"); reposo(p); p.click(f"#e-tabla .casa-barra[data-k='{son[0][1]}']"); reposo(p, 150); x["etapa"] = dice(f"#deLaEtapaLista tr[data-id='{son[0][0]}'] .p-paso"); quitar_filtros(p); reposo(p, 100)
        ir(p, "reporte"); x["reporte"] = [t for t in map(espacios, p.locator("#repPasos tbody td:nth-child(3)").all_inner_texts()) if len(t) < 3 or FALTA in t][:1]
        abrir_ficha(p, son[0][0]); f = espacios(p.inner_text("#fichaProximo")); x["ficha"] = (FALTA in f, f.endswith("Escribirlo")); cerrar_panel(p); p.click("#sub-embudo"); reposo(p); return x
    ve = {"Registra": lee()}; como(p, "demo-oid-consulta"); ve["Consulta"] = lee(); como(p, "demo-oid-registra")
    con = {"tablero": [ESCRIBE], "renovaciones": [ESCRIBE], "etapa": [ESCRIBE], "reporte": [FALTA], "ficha": (True, True)}
    caso("PASO-01", "Un próximo paso con fecha y sin texto dice que falta en el tablero, Renovaciones, la etapa, la ficha y el reporte; quien registra lo escribe desde ahí y quien consulta no lo ve como acción",
         ({"Registra": con, "Consulta": {**{k: [FALTA] for k in ("tablero", "renovaciones", "etapa", "reporte")}, "ficha": (True, False)}}, 2), (ve, len(son)))
    ir(p, "tablero"); p.click("#mover-todos") if p.locator("#mover-todos").count() else None; reposo(p, 100); i = son[0][0]; p.click(f"#moverLista tr[data-id='{i}'] .escribir"); p.wait_for_selector("#formRegistro[data-intencion='paso']"); reposo(p, 150)
    pide = p.evaluate("[...document.querySelectorAll('#formRegistro .campo')].filter(d => d.getBoundingClientRect().height).map(d => d.querySelector('[id^=\"f-\"]')?.id)"); figura = p.locator("#anioFormulario").count()
    p.click("#btnRevisar"); reposo(p, 100); mal = p.evaluate("document.activeElement.id"); p.fill("#f-ProximoPaso", "Llamar para cerrar"); p.click("#btnRevisar"); p.wait_for_selector("#btnConfirmar:not([aria-disabled='true'])"); p.click("#btnConfirmar")
    p.wait_for_selector(f"#moverLista tr[data-id='{i}'] .p-paso >> text=Llamar para cerrar"); queda = next(o["campos"]["ProximoPaso"] for o in listas(p)["Oportunidades"] if o["id"] == i)
    caso("PASO-02", "Escribirlo pide sólo el paso y su fecha, sin la figura del año; vacío no se guarda, y al guardar se regresa a la lista con el paso ya escrito", (["f-ProximoPaso", "f-FechaProximoPaso"], 0, "f-ProximoPaso", "Llamar para cerrar"), (pide, figura, mal, queda))
    c.close()


def b_contratos_de_todos(navegador, url):
    """Los contratos por renovar son los de todos, aunque se vea «Lo mío»: los tres que vencen antes están a cargo de otra persona y quien mira tiene los demás."""
    def servir(ruta):
        t = ruta.fetch().text().replace("\r\n", "\n"); viejo = ": null, ResponsableCuenta: c.autor\n"; assert t.count(viejo) == 1
        ruta.fulfill(body=t.replace(viejo, ": null, ResponsableCuenta: [2, 3, 7].includes(k) ? R2 : R1\n"), content_type="text/javascript")
    c = navegador.new_context(viewport={"width": 1366, "height": 900}, reduced_motion="reduce", locale="es-MX"); c.route("**/src/simulado/datos_sinteticos.js", servir)
    p = nueva_pagina(c, "contratos de todos", registrar=False); p.goto(url + "index.html"); esperar_listo(p); L = listas(p)
    nombre = {u["id"]: u["campos"]["Title"] for u in L["UsuariosSitio"]}; de = {x["id"]: x["campos"]["ResponsableCuenta"] for x in L["Contratos"]}; pais = {x["id"]: x["campos"]["Pais"] for x in L["Cuentas"]}
    primero = min((x for x in L["Contratos"] if x["campos"]["EstadoContrato"] != "Terminado" and x["campos"].get("FechaVencimiento")), key=lambda x: x["campos"]["FechaVencimiento"]); esperado, ve = {}, {}
    for rol, oid, yo in (("Registra", "demo-oid-registra", 11), ("Consulta", "demo-oid-consulta", 14), ("Administra", "demo-oid-administra", 15)):
        como(p, oid)
        for filtro in (None, pais[primero["campos"]["Cuenta"]]):
            if filtro:
                filtrar(p, "pais", filtro); reposo(p, 100)
            ir(p, "renovaciones"); todos = p.eval_on_selector_all("#renTabla tbody tr", "L => L.map(r => Number(r.dataset.id))"); ir(p, "tablero"); reposo(p, 100); clave = f"{rol}, {filtro or 'sin filtro'}"
            filas = p.eval_on_selector_all("#porRenovarLista tr", "L => L.map(r => [Number(r.dataset.id), r.querySelector('.k-quien')?.textContent ?? null])"); nota = p.inner_text("#porRenovar-n") if p.locator("#porRenovar-n").count() else None
            mio = p.get_attribute("#mover-mio", "aria-pressed") if p.locator("#mover-mio").count() else None
            esperado[clave] = ([[i, None if de[i] == yo else nombre[de[i]]] for i in todos[:5]], f"Los 5 que siguen, de {len(todos)}" if len(todos) > 5 else None, primero["id"], "true" if rol == "Registra" and not filtro else mio); ve[clave] = (filas, nota, filas[0][0] if filas else None, mio)
            if filtro:
                quitar_filtros(p); reposo(p, 100)
    caso("MOV-06", "Los contratos por renovar no siguen a «Lo mío»: con cada rol, con y sin filtro, son los primeros de Renovaciones y en su orden, su cifra es la de esa sección y el que no está a cargo de quien mira dice de quién es", esperado, ve)
    c.close()


def panel_texto(p, k):
    """La ficha de una cifra y, desde ella, cómo se forma lo que falta para la meta."""
    control_kpi(p, k).click(); p.wait_for_selector("#fichaMeta"); reposo(p, 60); dice = espacios(p.inner_text("#fichaMeta")); p.click("#btnContraMeta"); p.wait_for_selector("#metaOperacion"); reposo(p, 60); suma = p.inner_text("#metaOperacion"); cerrar_panel(p)
    return dice, suma


def sin_montos(p):
    """Como empieza una carga real: a lo que todavía no lo exige su etapa se le quita el monto. Queda más de la mitad sin él."""
    for i, v in p.evaluate("""() => sistemaComercialDemo.exportarListas().Oportunidades.filter(o => ['Identificado', 'Primer contacto', 'Reunión agendada', 'Reunión realizada'].includes(o.campos.Etapa) && o.campos.HonorarioEsperado != null && !o.campos.CompletarDatos).map(o => [o.id, String(o.version).split('.')[0]])"""):
        r = flujo(p, "RC_Guardar", {"lista": "Oportunidades", "accion": "actualizar", "id": i, "etag": v, "campos": {"HonorarioEsperado": None}, "claveEnvio": p.evaluate("crypto.randomUUID()")})
        if r["estado"] != 200:
            raise AssertionError(f"OP-{i:03d}: {r}")
    p.evaluate("document.body.dataset.listo = 'esperando'"); p.click("#btnActualizar"); esperar_listo(p); reposo(p, 200)


def b_anio(navegador, url):
    """La figura del tablero contra una cuenta hecha aparte: cada mes, cada orilla y lo que no se puede dibujar; lo dibujado más lo que falta es el total. Casi todo se comprueba sin meta, que es como está el sistema real."""
    def abrir(ancho=1366, alto=900, meta=None, tema="light"):
        c = navegador.new_context(viewport={"width": ancho, "height": alto}, reduced_motion="reduce", color_scheme=tema, locale="es-MX"); p = nueva_pagina(c, f"anio-{ancho}-{'con' if meta else 'sin'}-meta", registrar=False)
        con_meta(p, meta or "null"); p.goto(url + "index.html"); esperar_listo(p); reposo(p); return c, p
    c, p = abrir(); X = independiente(listas(p), p.evaluate("window.sistemaComercialDemo.corte()")); meses, L = lugares_del_anio(X, X["corte"]); A = p.evaluate(JS_ANIO); suma = lambda xs, k: miles0(sum((Decimal(str(x[k])) for x in xs), Decimal(0)))
    fuera = [k for k in ("sin-monto", "sin-fecha", "sin-sumar") if L[k]["contratos"] or L[k]["ops"]]; dibuja = [x for k in [*meses, "antes", "despues"] for x in L[k]["ops"]]; abiertas = sum(o["abierta"] for o in X["ops"].values())
    # Cada mes dice cuánto vence y cuánto se espera cerrar; las orillas salen sólo si tienen algo
    def dice(texto):
        n = lambda r: (re.search(r, texto) or [None, "0"])[1]
        return (n(r"(?:Vencen|Vencieron|vigentes) ([\d,]+) en"), n(r" en ([\d,]+) contratos?"), n(r"entrar ([\d,]+) en"), n(r"en ([\d,]+) oportunidad"), n(r"y ([\d,]+) sin monto|cerrar ([\d,]+) oportunidad(?:es)? sin monto") or re.search(r"cerrar ([\d,]+) oportunidad", texto)[1])
    debe = lambda k: (suma(L[k]["contratos"], "anual"), num(len(L[k]["contratos"])), suma(L[k]["ops"], "pond"), num(len(L[k]["ops"])), num(sum(1 for x in L[k]["sin"] if "etapa" in x or "Etapa" in x["campos"])))
    orillas = [k for k in ("antes", "despues") if any(L[k].values())]
    caso("AN-01", "Cada mes de la figura, y lo de antes y lo de después, dice lo mismo que una cuenta hecha aparte: qué vence, qué se espera cerrar y cuántas no tienen monto", {k: debe(k) for k in [*orillas[:1], *meses, *orillas[1:]] if k in A["meses"] or any(L[k].values())}, {k: dice(t) for k, t in A["meses"].items()})
    n = lambda k: int(re.search(r"\d+", A["grupos"][k])[0])
    caso("AN-02", "Se dibuja un plano por contrato con importe, y al pie dice cuántas oportunidades se dibujan y cuántas no y por qué: lo dibujado más lo que falta es el total", (sorted(f"CT-{x['id']:03d}" for k in [*meses, "antes", "despues"] for x in L[k]["contratos"]), True, {k: len(L[k]["ops"]) for k in fuera}, abiertas),
         (A["losas"], f"{num(len(dibuja))} de {num(abiertas)} oportunidades" in A["falta"], {k: n(k) for k in A["grupos"]}, len(dibuja) + sum(n(k) for k in A["grupos"])))
    caso("AN-03", "Sin meta: las dos cifras van en miles de dólares, sin raya, sin la palabra «meta» y sin naranja; ninguna se sale de su margen", (X["cifras"]["anualizada"], X["cifras"]["ponderado"], 0, False, []), (A["arriba"], A["abajo"], A["meta"], "meta" in p.inner_text("#v-tablero").lower(), p.evaluate(JS_CIFRAS_DENTRO)))
    # Cada lugar abre lo suyo
    malos = {}
    for k in [*A["meses"], *A["grupos"]]:
        p.click(f"#anio [data-clave='{k}'].casa-mes, #anio .casa-falta [data-clave='{k}']"); reposo(p, 60); ids = p.evaluate(IDS_DEL_MES); todas = p.locator("#btnMesTodo")
        if todas.count():
            todas.click(); reposo(p, 60); ids = p.evaluate(IDS_DEL_MES)
        es_op = lambda x: "Etapa" in x["campos"]
        bien = {"mesContratos": sorted(x["id"] for x in L[k]["contratos"] + [x for x in L[k]["sin"] if not es_op(x)]), "mesOportunidades": sorted(x["id"] for x in L[k]["ops"] + [x for x in L[k]["sin"] if es_op(x)])}
        if ids != bien or p.evaluate(JS_ANIO)["puesto"] != [k]:
            malos[k] = (ids, bien, p.evaluate(JS_ANIO)["puesto"])
    caso("AN-04", "Cada mes, cada orilla y cada grupo que falta abre abajo exactamente lo suyo y queda marcado", {}, malos)
    p.click("#btnVolverAlDia"); reposo(p, 60); hoy_otra = p.locator("#moverHoy").is_visible(), p.evaluate(JS_ANIO)["puesto"]
    con = next(k for k in meses if L[k]["contratos"]); p.focus(f"#anio .casa-mes[data-clave='{con}']"); foco = lambda: p.evaluate("document.activeElement.dataset.clave")  # noqa: E731
    p.keyboard.press("Enter"); reposo(p, 60); a = foco(), p.locator("#delMes").count(); p.keyboard.press("ArrowRight"); b = foco(); p.keyboard.press("ArrowLeft"); p.keyboard.press("Enter"); reposo(p, 60)
    caso("AN-05", "«Volver a lo de hoy» regresa; con el teclado, Entrar abre el mes y lo cierra sin perder el foco, y las flechas pasan al de junto", ((True, []), (con, 1), meses[meses.index(con) + 1], (con, 0)), (hoy_otra, a, b, (foco(), p.locator("#delMes").count())))
    # Arriba de los contratos no hay nada dibujado: ahí responde el mes de esa columna
    z = p.eval_on_selector("#anio", "e => { const r = e.getBoundingClientRect(); return [r.left, r.top]; }"); columna = p.eval_on_selector(f"#anio .casa-mes[data-clave='{meses[6]}']", "e => { const r = e.getBoundingClientRect(); return r.left + r.width / 2; }")
    p.mouse.click(columna, z[1] + 8); reposo(p, 60); elegido = p.evaluate(JS_ANIO)["puesto"]; p.click("#btnVolverAlDia"); reposo(p, 60)
    caso("AN-05b", "El mes responde en toda su columna, no sólo en su nombre", [meses[6]], elegido)
    # Ponerle el monto a una que no lo tiene: sin esperar la relectura, deja el grupo y aparece en su mes
    p.click("#anio .casa-falta [data-clave='sin-monto']"); reposo(p, 60); antes = n("sin-monto"); fila = p.locator("#mesOportunidades tr.mover").first; i = int(fila.get_attribute("data-id")); fila.locator("button:has-text('Poner el monto')").click(); p.wait_for_selector("#formRegistro[data-intencion='monto']"); reposo(p, 60)
    p.fill("#f-HonorarioEsperado", "90000"); p.select_option("#f-TipoIngreso", "Una sola vez"); p.fill("#f-FechaEsperadaCierre", f"{meses[6]}-15")
    for k, v in (("ProximoPaso", "Enviar presentación"), ("FechaProximoPaso", f"{meses[1]}-15")):
        if p.locator(f"#f-{k}").is_visible() and not p.input_value(f"#f-{k}"):
            p.fill(f"#f-{k}", v)
    p.evaluate("""() => { window.retenidas = []; const R = window.__Response ??= window.Response; window.Response = class extends R { constructor(c, i) { super(c, i); if (String(c).startsWith('{"ok":true,"leidoEn"')) this.then = si => { window.retenidas.push(() => si(new R(c, i))); }; } }; }""")
    p.click("#btnRevisar"); p.wait_for_selector("#btnConfirmar"); p.click("#btnConfirmar:not([aria-disabled='true'])"); p.wait_for_selector("#acuse"); reposo(p, 200); B = p.evaluate(JS_ANIO); lista = p.evaluate(IDS_DEL_MES)["mesOportunidades"]; prob = Decimal(str(X["probabilidad"][X["ops"][i]["campos"]["Etapa"]]))
    llega = lambda A_: int(dice(A_["meses"][meses[6]])[3])  # noqa: E731
    caso("AN-06", "«Poner el monto» desde la lista: al guardar se regresa a ella con una menos, sin esperar a que se lea todo otra vez, y la oportunidad aparece en su mes", (antes - 1, False, llega(A) + 1, True, B["abajo"]),
         (int(re.search(r"\d+", B["grupos"]["sin-monto"])[0]), i in lista, llega(B), p.locator("#actualizando").is_visible(), miles0(sum((Decimal(str(x["pond"])) for x in X["ops"].values() if x["abierta"] and x["dol"] and x["pond"] is not None), Decimal(0)) + 90000 * prob)))
    p.evaluate("() => { window.Response = window.__Response; for (const f of window.retenidas.splice(0)) f(); }"); esperar_listo(p); reposo(p, 100); caso("AN-06b", "Cuando llega la lectura completa, la figura no cambia", B, p.evaluate(JS_ANIO))
    c.close()
    # Con meta, y con un filtro, que la quita
    c, p = abrir(meta=int(META_DEMO / 1000)); A = p.evaluate(JS_ANIO); todo = listas(p); X = independiente(todo, p.evaluate("window.sistemaComercialDemo.corte()")); a, q, anio = Decimal(str(X["asegurado"])), Decimal(str(X["potencial"])), (dt.date(1970, 1, 1) + dt.timedelta(days=X["corte"])).year
    entero = lambda v: f"{int((v / META_DEMO * 100).quantize(Decimal(1), rounding=ROUND_HALF_UP))} %"; letrero = espacios(p.inner_text("#anio .casa-anio-meta > span")); resto = f"faltarían {miles0(META_DEMO - a - q)}" if a + q < META_DEMO else "se alcanza"  # noqa: E731
    clientes = {x["id"] for x in todo["Cuentas"] if x["campos"].get("Relacion") == "Cliente"}; de = lambda xs, k: miles0(sum((Decimal(str(x[k])) for x in xs if x["campos"].get("Cuenta") in clientes and x["dol"] and x[k] is not None), Decimal(0)))  # noqa: E731
    filtrar(p, "relacion", label="Cliente"); reposo(p, 200); F = p.evaluate(JS_ANIO)
    caso("AN-07", "Con meta, las dos cifras van en porcentaje de ella y su letrero dice cuánto faltaría; con un filtro van en miles y la meta, que es de toda ERA, no se dibuja",
         ((entero(a), entero(q), 1, True), (de((x for x in X["contratos"].values() if x["activo"]), "anual"), de((x for x in X["ops"].values() if x["abierta"]), "pond"), 0)),
         ((espacios(A["arriba"]), espacios(A["abajo"]), A["meta"], letrero.startswith(f"Meta de {anio}: {miles0(META_DEMO)} miles de dólares al año.") and resto in letrero), (F["arriba"], F["abajo"], F["meta"])))
    # Lo que queda fuera del filtro sigue en su lugar, apagado, y la escala no brinca; tampoco con un filtro que no tiene ningún contrato
    alto = "() => { const e = document.querySelector('#anio .casa-losa:not(.casa-apagada)'), t = document.querySelector('#anio'); return [e ? Math.round(e.getBoundingClientRect().height) : 0, t.getBoundingClientRect().height < 620, document.querySelectorAll('#anio .casa-losa:not(.casa-apagada)').length, document.querySelectorAll('#anio .casa-losa').length]; }"
    con = p.evaluate(alto); filtrar(p, "relacion", label="Prospecto"); reposo(p, 200); sin = p.evaluate(alto); quitar_filtros(p); reposo(p, 200); todos = p.evaluate(alto); activos = [x for x in X["contratos"].values() if x["activo"] and x["dol"] and x["anual"]]
    n = lambda rel: sum(x["campos"].get("Cuenta") in {k["id"] for k in todo["Cuentas"] if k["campos"].get("Relacion") == rel} for x in activos)  # noqa: E731
    caso("AN-07b", "Con un filtro, los contratos que quedan fuera conservan su lugar, apagados, y la figura mide lo mismo; también si ninguno lo cumple", ([n("Cliente"), len(activos)], [n("Prospecto"), len(activos)], [len(activos)] * 2, True), (con[2:], sin[2:], todos[2:], con[1] and sin[1] and todos[1]))
    # La cifra dice lo que sí hay: sin contratos, lo que puede entrar y cuántas son; sin nada, sólo el aviso
    de_prospecto = [x for x in X["ops"].values() if x["abierta"] and x["campos"].get("Cuenta") in {k["id"] for k in todo["Cuentas"] if k["campos"].get("Relacion") == "Prospecto"}]
    filtrar(p, "relacion", label="Prospecto"); reposo(p, 200); F = p.evaluate(JS_ANIO); quitar_filtros(p); filtrar(p, "etapa", label="Cerrado ganado"); reposo(p, 200); N = p.evaluate(JS_ANIO); quitar_filtros(p); reposo(p, 200)
    caso("AN-07d", "Un filtro sin contratos: la cifra es lo que puede entrar, abajo va cuántas oportunidades son y un aviso lo dice; sin oportunidades abiertas tampoco, no queda ninguna cifra",
         ((miles0(sum((Decimal(str(x["pond"])) for x in de_prospecto if x["dol"] and x["pond"] is not None), Decimal(0))), num(len(de_prospecto)), "Ningún contrato activo con estos filtros"), ("", None, "Ningún contrato activo ni oportunidad abierta con estos filtros")),
         ((F["arriba"], F["abajo"], F["aviso"]), (N["arriba"], N["abajo"], N["aviso"])))
    # Sin nada que cumpla los filtros la figura se queda, toda apagada, y lo dice; en las demás secciones, qué hay y cómo volver a verlo
    filtrar(p, "relacion", label="Aliado"); p.eval_on_selector("select[data-f='etapa']", "s => { if (![...s.options].some(o => o.value === 'Negociación')) s.add(new Option('Negociación', 'Negociación')); }"); filtrar(p, "etapa", "Negociación"); reposo(p, 200)
    N = p.evaluate(JS_ANIO); nada = N["aviso"], N["arriba"], N["abajo"], p.locator("#anio .casa-losa:not(.casa-apagada), #anio .casa-pieza:not(.casa-apagada)").count(), p.locator("#vacio").is_visible(); p.keyboard.press("Escape"); p.click("#menu-oportunidades"); p.wait_for_selector("#vacio:not([hidden])"); reposo(p, 100)
    abiertas_, activos_ = len(todo["Oportunidades"]), sum(x["activo"] for x in X["contratos"].values()); vacio = p.inner_text("#vacio h2"), p.inner_text("#vacio p"), p.inner_text("#btnQuitarVacio"); p.click("#btnQuitarVacio"); reposo(p, 200); ir(p, "tablero"); reposo(p, 200)
    caso("AN-07e", "Con filtros que nada cumple, en el tablero la figura se queda apagada y lo dice; en las demás secciones se dice cuánto hay y cómo volver a verlo", (("Ningún contrato ni oportunidad con estos filtros", "", None, 0, False), ("Nada cumple estos filtros", f"Hay {num(abiertas_)} oportunidades y {num(activos_)} contratos activos. Quita un filtro para verlos.", "Quitar todos")), (nada, vacio))
    pg_ficha = panel_texto(p, "anualizada"); caso("AN-07c", "La ficha de lo asegurado dice qué parte de la meta es y lleva a cómo se forma lo que falta (B1)", (True, True), (f"{pct(a / META_DEMO)} de {miles0(META_DEMO)} miles de dólares, la meta de {anio}." in pg_ficha[0], miles0(abs(META_DEMO - a - q)) in pg_ficha[1]))
    c.close()
    # Casi todo empezando
    c, p = abrir(1440, 900); sin_montos(p); X = independiente(listas(p), p.evaluate("window.sistemaComercialDemo.corte()")); meses, L = lugares_del_anio(X, X["corte"]); A = p.evaluate(JS_ANIO); ab = [o for o in X["ops"].values() if o["abierta"]]; por = {e: sum(o["campos"]["Etapa"] == e for o in ab) for e in X["probabilidad"]}
    caso("AN-08", "Si más de la mitad no tiene monto, abajo va un cuadro por oportunidad abierta, junto a los de su etapa; los que no tienen monto sólo llevan contorno, la cifra dice cuánto puede entrar y de cuántas, y nada se sale de su margen",
         (len(ab), len(L["sin-monto"]["ops"]), {e: k for e, k in por.items() if k}, X["cifras"]["ponderado"], f"{num(len(ab))} oportunidades", []), (A["cuadros"], A["sin"], A["etapas"], A["abajo"], A["de"], p.evaluate(JS_CIFRAS_DENTRO)))
    malas = {}
    for e in A["etapas"]:
        p.click(f"#anio .casa-etapa[data-clave='{e}'] .casa-area-nombre"); reposo(p, 60)
        if p.locator("#btnMesTodo").count():
            p.click("#btnMesTodo"); reposo(p, 60)
        ids = p.evaluate(IDS_DEL_MES)["mesOportunidades"]
        if ids != sorted(o["id"] for o in ab if o["campos"]["Etapa"] == e):
            malas[e] = ids
    k = next(x for x in meses if sum((o["campos"].get("FechaEsperadaCierre") or "")[:7] == x for o in ab)); p.click(f"#anio .casa-mes[data-clave='{k}']"); reposo(p, 60); prendidos = p.evaluate(JS_ANIO)["prendidos"]
    uno = p.locator("#anio .casa-cuadro").nth(3); clave_ = uno.get_attribute("data-clave"); uno.click(); p.wait_for_selector("#drawer:not([hidden])"); reposo(p, 60)
    caso("AN-09", "Cada etapa abre su lista, un mes prende las que se espera cerrar en él y un cuadro abre su oportunidad", ({}, sum((o["campos"].get("FechaEsperadaCierre") or "")[:7] == k for o in ab), True), (malas, prendidos, p.inner_text("#drSub").startswith(clave_))); cerrar_panel(p)
    for ancho, alto in ((1920, 1000), (1366, 768), (390, 844)):
        p.set_viewport_size({"width": ancho, "height": alto}); p.wait_for_timeout(350); reposo(p, 100); caso(f"AN-10-{ancho}", f"A {ancho} píxeles la figura cabe: ninguna cifra ni letrero se sale y la página no se desplaza a lo ancho", ([], 0), (p.evaluate(JS_CIFRAS_DENTRO), p.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")))
    c.close()
    # La forma del sistema real cuando empieza: casi todo en la primera etapa, muchas sin monto y sin meta. Y lo que se ve antes de tener contratos, oportunidades o nada
    def con(ancho, alto, **k):
        c = navegador.new_context(viewport={"width": ancho, "height": alto}, reduced_motion="reduce", color_scheme="light", locale="es-MX"); p = nueva_pagina(c, f"conteos-{ancho}-{len(k)}", registrar=False); con_meta(p, "null"); con_conteos(p, **k); p.goto(url + "index.html"); esperar_listo(p); reposo(p); return c, p
    a_la_vista = lambda p: p.eval_on_selector_all("#moverHoy tr.mover", "L => L.filter(f => { const r = f.getBoundingClientRect(); return r.height && r.bottom <= innerHeight; }).length")  # noqa: E731
    c, p = con(1366, 768); A = p.evaluate(JS_ANIO); pond = independiente(listas(p), p.evaluate("window.sistemaComercialDemo.corte()"))["cifras"]["ponderado"]
    caso("AN-13", "Con 9 contratos y 65 oportunidades abiertas, 27 sin monto y 53 en la primera etapa, sin meta: un plano por contrato, un cuadro por oportunidad, y a 1366 por 768 se ven completos los primeros pasos por mover",
         (9, 65, 27, 53, pond, "65 oportunidades", 0, True, []), (len(A["losas"]), A["cuadros"], A["sin"], A["etapas"]["Identificado"], A["abajo"], A["de"], A["meta"], a_la_vista(p) >= 2, p.evaluate(JS_CIFRAS_DENTRO)))
    p.click("#anio .casa-anio-abajo .casa-anio-cifra > span > .casa-num"); p.wait_for_selector("#drTot"); reposo(p, 60); caso("AN-13c", "De cuántas oportunidades sale lo que puede entrar también se abre", ("Oportunidades abiertas", "65"), (p.inner_text("#drTitulo"), p.get_attribute("#drTot", "data-n"))); cerrar_panel(p)
    # Al ponerle el monto a una, su cuadro deja de ser punteado: sigue siendo la misma cartera, con una menos sin monto y, si no se dijo cuándo, una más sin fecha
    p.click("#anio .casa-falta [data-clave='sin-monto']"); reposo(p, 60); fila = p.locator("#mesOportunidades tr.mover").first; i = int(fila.get_attribute("data-id")); cuadro = f"#anio .casa-cuadro[data-clave='OP-{i:03d}']"; punteado = p.locator(f"{cuadro}.casa-cuadro--sin").count()
    fila.locator("button:has-text('Poner el monto')").click(); p.wait_for_selector("#formRegistro[data-intencion='monto']"); reposo(p, 60); p.fill("#f-HonorarioEsperado", "10000"); p.select_option("#f-TipoIngreso", "Mensual recurrente")
    p.click("#btnRevisar"); p.wait_for_selector("#btnConfirmar"); p.click("#btnConfirmar:not([aria-disabled='true'])"); p.wait_for_selector("#acuse"); reposo(p, 200); B = p.evaluate(JS_ANIO); cuantas = lambda A_, k: int(re.search(r"\d+", A_["grupos"][k])[0])  # noqa: E731
    caso("AN-13b", "Con la figura de cuadros, «Poner el monto» llena el suyo: siguen siendo 65, con una menos sin monto y una más sin fecha, y ya no sale en la lista",
         (1, 0, 65, 26, cuantas(A, "sin-monto") - 1, cuantas(A, "sin-fecha") + 1, False), (punteado, p.locator(f"{cuadro}.casa-cuadro--sin").count(), B["cuadros"], B["sin"], cuantas(B, "sin-monto"), cuantas(B, "sin-fecha"), i in p.evaluate(IDS_DEL_MES)["mesOportunidades"])); c.close()
    cortadas, cifra = {}, "#anio .casa-anio-arriba .casa-cifra"  # con el recorte de más, la coma se leía como un punto
    for ancho, alto in ((1920, 1000), (1440, 900), (1366, 768), (390, 844)):
        c, p = con(ancho, alto); zona = p.eval_on_selector(cifra, "e => { const r = e.getBoundingClientRect(), b = parseFloat(getComputedStyle(e).fontSize) * .2, x = Math.max(0, r.left - b); return { x, y: r.top - b, width: Math.min(innerWidth, r.right + b) - x, height: r.height + 2 * b }; }")
        ve = p.screenshot(clip=zona); p.eval_on_selector(cifra, "e => { e.style.clipPath = 'none'; }"); reposo(p, 60)
        if p.screenshot(clip=zona) != ve or "," not in p.inner_text(cifra):
            cortadas[ancho] = p.inner_text(cifra)
        c.close()
    caso("AN-16", "La coma de los miles se lee completa a 1920, 1440, 1366 y 390: quitarle el recorte a la cifra no cambia nada", {}, cortadas)
    c, p = con(1366, 768, contratos=0); A = p.evaluate(JS_ANIO); c.close(); c, p = con(1366, 768, contratos=3, abiertas=0, sin_monto=0, primera=0); B = p.evaluate(JS_ANIO); c.close()
    caso("AN-14", "Antes de tener contratos, la cifra es lo que puede entrar y se dice que no hay; antes de tener oportunidades, es lo asegurado y abajo no va un cero", (("Puede entrar, en miles de dólares al año", "65", "No hay contratos activos"), ("Asegurado, en miles de dólares al año", None, None, "Ninguna oportunidad abierta")),
         ((A["nombres"][0], A["abajo"], A["aviso"]), (B["nombres"][0], B["abajo"], B["aviso"], B["nombres"][1])))
    c, p = con(1366, 768, contratos=0, abiertas=0, sin_monto=0, primera=0); A = p.evaluate(JS_ANIO); hoy = p.inner_text("#nadaQueMover"), p.inner_text("#porRenovar .casa-nota"); p.click("#btnPrimera"); p.wait_for_selector("#formRegistro[data-lista='Oportunidades']"); reposo(p, 60)
    caso("AN-15", "Al estrenarlo, sin contratos ni oportunidades, no se dibuja ninguna cifra, cada parte dice que todavía no hay y el botón lleva a registrar la primera", ("", None, "No hay contratos activos ni oportunidades abiertas", ("Todavía no hay oportunidades.", "Todavía no hay contratos."), "Oportunidad", ("Faltan 3 datos para ponerla en su mes", "")),
         (A["arriba"], A["abajo"], A["aviso"], hoy, p.inner_text("#secciones [aria-current='page']"), lo_que_suma(p))); c.close()
    # El formulario: lo que se escribe se dibuja con su contorno antes de guardar
    c, p = abrir(); ir(p, "registro"); tipo(p, "Oportunidades"); reposo(p, 100); nombre = lambda: espacios(p.inner_text("#anioFormulario .casa-anio-cifra > span"))  # noqa: E731
    pieza = lambda s: p.eval_on_selector_all(f"#anioFormulario {s}", "L => L.map(e => [e.dataset.clave, Math.round(e.getBoundingClientRect().height * 10) / 10])")  # noqa: E731
    falta = lo_que_suma(p), pieza(".casa-pieza--boceto"); p.select_option("#f-Etapa", "Negociación"); p.fill("#f-HonorarioEsperado", "20000"); p.select_option("#f-TipoIngreso", "Mensual recurrente"); reposo(p, 60); sin_fecha = nombre(); p.fill("#f-FechaEsperadaCierre", f"{meses[4]}-10"); reposo(p, 60); lleno = nombre(), pieza(".casa-pieza--boceto")
    p.select_option("#f-Etapa", "Propuesta enviada"); reposo(p, 60); menos = pieza(".casa-pieza--boceto"); mes = MESES_ES[int(meses[4][5:]) - 1]
    caso("AN-11", "Al registrar una oportunidad la figura dice qué falta para ponerla en su mes; con monto y fecha la dibuja con su contorno, y con una etapa de menos probabilidad se hace más chica", ((("Faltan 3 datos para ponerla en su mes", ""), []), "75 % de 240 al año, sin fecha de cierre", f"Puede entrar en {mes}: 75 % de 240 al año", 1, True, 0),
         (falta, sin_fecha, lleno[0], len(lleno[1]), menos[0][1] <= lleno[1][0][1], p.locator("#anioFormulario .casa-anio-meta").count()))
    tipo(p, "Contratos"); reposo(p, 100); p.fill("#f-Honorario", "10000"); p.select_option("#f-TipoIngreso", "Mensual recurrente"); p.fill("#f-FechaVencimiento", f"{meses[8]}-20"); reposo(p, 60); caso("AN-12", "Un contrato que se está registrando se dibuja con su contorno hasta su vencimiento", (1, True), (len(pieza(".casa-losa--boceto")), nombre().startswith("Asegurado hasta el 20 de")))
    c.close()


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
    p.click("#btnVerFicha, #acuse [data-aviso='accion']"); p.wait_for_selector("#drawer:not([hidden])"); reposo(p, 200)  # editada desde una lista, se regresa a ella y el acuse es un renglón
    despues = p.inner_text("#fichaMotivo")
    cerrar_panel(p)
    p.evaluate("v => { location.hash = 'vista=' + v; }", "renovaciones"); p.wait_for_selector("#v-renovaciones:not([hidden])"); reposo(p, 300)
    li = p.locator(f"#cambiosLista tr[data-id='{o['id']}']")
    texto = li.inner_text() if li.count() else ""
    caso("S05", f"C-03: al mover OP-{o['id']:03d} de «{o['campos']['Etapa']}» a «{nueva}» el semáforo pasa de {o['sem'].lower()} a verde con el cambio de etapa de hoy y el cambio aparece primero en «Cambios de etapa recientes»",
         (True, True, True, True), (f"({o['sem'].lower()}: " in antes, despues.startswith("El último seguimiento es de hoy: la entrada a la etapa actual") and "(verde: " in despues,
                                    f"Entró a {nueva}" in texto and fecha_es(X["corte"]).rsplit(" de ", 1)[0] in texto, p.eval_on_selector("#cambiosLista tr", "l => Number(l.dataset.id)") == o["id"]))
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
    """Capturas del tablero, los cambios de etapa, el tablero por etapa, una ficha y el reporte (1366 y 390 píxeles, claro y oscuro)."""
    como(pg, "demo-oid-registra")
    n = 0
    for tema in ("light", "dark"):
        for ancho, alto in ((1366, 900), (390, 844)):
            pg.set_viewport_size({"width": ancho, "height": alto})
            pg.evaluate("t => { document.documentElement.dataset.bsTheme = t; }", tema)
            sufijo = f"{ancho}_{'claro' if tema == 'light' else 'oscuro'}"
            reposo(pg, 300)
            ir(pg, "tablero"); reposo(pg, 300); captura(pg, f"V14_tablero_{sufijo}", completa=True); n += 1
            for cual in ("oportunidades", "cartera", "seguimiento"):
                parte(pg, cual); capturar_elemento(pg, "#comoVa", f"V14_como_va_{cual}_{sufijo}"); n += 1
            ir(pg, "renovaciones"); capturar_elemento(pg, "#cambiosEtapa", f"V14_cambios_de_etapa_{sufijo}"); n += 1
            ir(pg, "oportunidades"); pg.click("#sub-tablero"); reposo(pg, 300)
            captura(pg, f"V14_tablero_por_etapa_{sufijo}"); n += 1
            pg.locator(".tcard").first.click(); pg.wait_for_selector("#drawer:not([hidden])"); reposo(pg, 200)
            captura(pg, f"V14_ficha_oportunidad_{sufijo}"); n += 1
            cerrar_panel(pg); pg.click("#sub-embudo"); reposo(pg, 200)
            ir(pg, "reporte"); reposo(pg, 200)
            captura(pg, f"V14_reporte_{sufijo}", completa=True); n += 1
    pg.set_viewport_size({"width": 1366, "height": 900})
    pg.evaluate("() => { document.documentElement.dataset.bsTheme = 'light'; }")
    caso("K05", "Capturas del tablero y sus tres partes, cambios de etapa, tablero por etapa, ficha y reporte en 1366 y 390, claro y oscuro", 32, n)


def b_textos_codigo(pg):
    pg.goto(re.sub(r"index\.html.*", "index.html?codigo=1", pg.url)); esperar_listo(pg)  # el texto con código sólo sale con esa dirección
    como(pg, "demo-oid-registra")
    for v in ["tablero", "oportunidades", "cuentas", "actividades", "renovaciones", "registros"]:
        ir(pg, v)
    L = listas(pg)
    op = next(o for o in L["Oportunidades"] if "<img" in (o["campos"].get("ProximoPaso") or ""))
    ir(pg, "registros")
    pg.locator("#tabla tbody .casa-abre", has_text=f"OP-{op['id']:03d}").first.click(); pg.wait_for_selector("#drawer:not([hidden])")
    caso("H01", "El texto con código se ve literal en la ficha", True, '<img src=x onerror="window.__inyeccion=1">' in pg.inner_text("#drCuerpo"))
    cerrar_panel(pg)
    ir(pg, "registro")
    tipo(pg, "Cuentas")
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
    columnas = pg.eval_on_selector_all(".col", "cs => cs.map(c => [c.dataset.etapa, Number(c.dataset.n), c.querySelectorAll('.tcard').length, c.querySelector('.ver-tarjetas')?.textContent ?? null, [...c.querySelectorAll('*')].some(e => e.scrollHeight > e.clientHeight + 1 && ['auto', 'scroll'].includes(getComputedStyle(e).overflowY))])")
    cortas = [(e, n) for e, n, *_ in columnas if n > 5]
    caso("J02", "Cada columna enseña hasta cinco tarjetas y dice cuántas faltan", ([[min(n, 5), None if n <= 5 else "Ver la que falta" if n == 6 else f"Ver las {n - 5} que faltan"] for _, n, *_ in columnas], True), ([[v, t] for _, _, v, t, _ in columnas], bool(cortas)))
    caso("J03", "Ninguna columna tiene su propia barra: la página se recorre con una sola", [False] * len(columnas), [x[4] for x in columnas])
    captura(pg, "J03_tablero_por_etapa_1366_claro")
    if cortas:
        etapa, n = cortas[0]; col = pg.locator(f".col[data-etapa='{etapa}']"); col.locator(".ver-tarjetas").click(); reposo(pg, 300)
        completa = col.locator(".tcard").count(), col.locator(".ver-tarjetas").inner_text(), pg.evaluate("document.activeElement.classList.contains('ver-tarjetas')"); col.locator(".ver-tarjetas").click(); reposo(pg, 300)
        caso("J04", "Las que faltan se ven ahí mismo, sin perder el foco, y «Ver menos» regresa a cinco", ((n, "Ver menos", True), 5), (completa, col.locator(".tcard").count()))
    ir(pg, "registros")
    alturas = pg.evaluate("[...document.querySelectorAll('#tabla tbody tr')].map(r => Math.round(r.getBoundingClientRect().height))")
    caso("J05", "Registros: todos los renglones miden 44 píxeles", [44], sorted(set(alturas)))
    fuera = int(pg.get_attribute("#leyendaColumnas", "data-fuera") or 0)
    caso("J06", "Registros: leyenda con las columnas fuera de la vista y sombra a la derecha", (True, True), (fuera > 0 and f"{fuera} columnas más a la derecha" in pg.inner_text("#leyendaColumnas"), pg.evaluate("document.querySelector('#regEnvoltura').classList.contains('mas-derecha')")))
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
    permitidas = {"sistemaComercialERA.tema", "sistemaComercialERA.menuPlegado"}
    caso("L01", "Nada de datos de negocio en el navegador: sólo las preferencias de tema y menú", (True, [], []), (set(claves["local"]) <= permitidas, claves["sesion"], bases))


def b_bibliotecas(pg, ctx_nav, url):
    huellas = json.loads((RAIZ / "vendor" / "huellas.json").read_text(encoding="utf-8"))["archivos"]
    malas = [f for f, x in huellas.items() if "sha384-" + base64.b64encode(hashlib.sha384((RAIZ / f).read_bytes()).digest()).decode() != x["sha384"]]
    caso("M01", "Huellas SHA-384 de las bibliotecas (también la de movimiento, la máquina del tiempo y la casa común) iguales a vendor/huellas.json", [], malas)
    html = (RAIZ / "index.html").read_text(encoding="utf-8") + (RAIZ / "redirect.html").read_text(encoding="utf-8")
    caso("M02", "index.html y redirect.html declaran esas huellas como integridad de subrecursos; la letra, que la pide la hoja, dice por qué no", [], [f for f, x in huellas.items() if f'integrity="{x["sha384"]}"' not in html and not x.get("sin_integridad")])
    caso("M03", "El navegador aceptó MSAL 5.30.0 y SheetJS por su integridad", ("5.30.0", "0.18.5"), tuple(pg.evaluate("[window.msal?.version, window.XLSX?.version]")))
    archivos = sorted(f.relative_to(RAIZ).as_posix() for f in (RAIZ / "vendor").rglob("*") if f.is_file() and f.suffix in (".js", ".css", ".woff2"))
    caso("M04", "En vendor no hay más programas, hojas ni letras que los que tienen huella, y la página ya no trae Tabler ni ApexCharts", ([], "undefined", False), ([f for f in archivos if f not in huellas], pg.evaluate("typeof window.ApexCharts"), bool(re.search(r"tabler\.min|apexcharts", html, re.I))))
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
    copia(d1, {"vendor/sheetjs/xlsx.mini.min.js": lambda t: t + "\n/* alterado */"})
    with ServidorLocal(d1) as u:
        c = navegador.new_context()
        p = nueva_pagina(c, "alterado", registrar=False)
        p.goto(u + "index.html"); esperar_listo(p)
        sigue = p.locator("#moverHoy").is_visible(); ir(p, "registros"); p.click("#btnExcel"); p.wait_for_selector("#mensajeDescarga")
        caso("N01", "Con la biblioteca de Excel alterada el navegador no la ejecuta: el sistema sigue y la descarga dice que no se hizo", ("undefined", True, True, True),
             (p.evaluate("typeof window.XLSX"), any("integrity" in x["texto"].lower() for x in provocados if x["pagina"] == "alterado"), sigue, p.inner_text("#mensajeDescarga").startswith("No se descargó. No se cargó la biblioteca de Excel.")))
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
          return { app: document.querySelector('#app').hidden, lateral: !!document.querySelector('#lateral').offsetParent,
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
    hora = p.inner_text("#cabecera [data-hora]")
    p.click("#btnActualizar"); p.wait_for_selector("#avisoLectura:not([hidden])", timeout=60000); esperar_listo(p)
    caso("O02", "SharePoint no disponible: dos reintentos de lectura (2 y 5 segundos); los datos siguen a la vista con su hora y un aviso con botón (Z02)", (True, True, hora, True, True),
         (time.time() - t0 >= 6, p.locator("#v-tablero").is_visible(), p.inner_text("#cabecera [data-hora]"), "No se pudieron actualizar los datos" in p.inner_text("#avisoLectura"), p.locator("#btnReintentar").is_visible()))
    p.screenshot(path=str(CAP / "O02_error_de_lectura_1366_claro.png"))
    p.evaluate("window.sistemaComercialDemo.limitar({ solicitudes: 0 })")
    p.evaluate("document.body.dataset.listo = 'esperando'"); p.click("#btnReintentar"); esperar_listo(p); reposo(p)
    caso("O03", "«Volver a intentar» recupera la lectura y quita el aviso", (True, False), (p.locator("#v-tablero").is_visible(), p.locator("#avisoLectura").is_visible()))
    p.evaluate("window.sistemaComercialDemo.limitar({ solicitudes: 200, retryAfter: 0, estado: 503 })")
    como(p, "demo-oid-consulta", "error")
    sin_datos = (p.inner_text("#v-estado h2") == "Sin conexión con el sistema", p.locator(".view:not([hidden])").count(), p.inner_text("#cabecera [data-hora]"))
    p.evaluate("window.sistemaComercialDemo.limitar({ solicitudes: 0 })"); p.click("#v-estado button"); esperar_listo(p); reposo(p)
    caso("O03b", "Si falla la primera lectura de otra persona no queda ningún dato de la anterior: estado claro con botón, que la recupera", ((True, 0, ""), True), (sin_datos, p.locator("#v-tablero").is_visible()))
    como(p, "demo-oid-registra")
    L = p.evaluate("window.sistemaComercialDemo.exportarListas()")
    usuarios = {u["id"]: u["campos"]["Title"] for u in L["UsuariosSitio"]}
    vacia = next(((e, r) for e in ["Cerrado ganado", "Negociación", "Propuesta enviada"] for r in sorted(set(usuarios.values())) if not any(o["campos"]["Etapa"] == e and usuarios.get(o["campos"]["Responsable"]) == r for o in L["Oportunidades"]) and any(usuarios.get(o["campos"]["Responsable"]) == r for o in L["Oportunidades"])), None)
    if vacia:
        p.goto(url + f"index.html#vista=registros&etapa={vacia[0]}&responsable={vacia[1]}"); esperar_listo(p); reposo(p, 300)
        caso("O04", "Filtros desde la dirección y combinación sin resultados: aviso «Nada cumple estos filtros»", (vacia[0], True), (p.eval_on_selector("select[data-f='etapa']", "s => s.value"), p.locator("#vacio").is_visible()))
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
    seis = p.locator("#secciones a").all_inner_texts(); tipo(p, "CatalogoEtapas")
    caso("R21-02", "Administra ve «Catálogos» entre los tipos de registro y, dentro, los dos", ("Catálogos", 6, ["CatalogoEtapas", "CatalogoServicios"]), (seis[-1], len(seis), p.eval_on_selector_all("#avisoCatalogo [data-tipo]", "L => L.map(b => b.dataset.tipo)")))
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
        tipo(p, "CatalogoEtapas"); p.wait_for_selector("#selCatalogo"); p.select_option("#selCatalogo", label=etapa); reposo(p)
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
    tipo(p, "CatalogoServicios"); p.wait_for_selector("#selCatalogo"); p.select_option("#selCatalogo", label=servicio); reposo(p)
    p.uncheck("#f-Activo"); p.click("#btnRevisar"); p.wait_for_selector("#btnConfirmar"); p.click("#btnConfirmar"); p.wait_for_selector("#acuse", timeout=15000)
    tipo(p, "Oportunidades"); p.wait_for_selector("#f-Servicio"); reposo(p)
    nueva = p.locator("#f-Servicio option").all_inner_texts()
    ir(p, "registros"); reposo(p); p.select_option("#selLista", "Oportunidades"); reposo(p)
    p.fill("#buscaRegistros", f"OP-{int(usado['id']):03d}"); reposo(p); p.locator("#tabla .casa-abre").first.click(); p.wait_for_selector("#drawer:not([hidden])")
    p.locator("#drawer button", has_text="Editar oportunidad").click(); p.wait_for_selector("#f-Servicio"); reposo(p)
    suyo = p.locator("#f-Servicio option:checked").inner_text()
    caso("R21-07", "Un servicio desactivado ya no se ofrece en una oportunidad nueva, y la que ya lo tenía lo conserva", (False, servicio), (servicio in nueva, suyo))
    c.close()


# El pie del menú como se ve, con el identificador de cada renglón
JS_PIE = "[...document.querySelectorAll('.casa-menu-pie .casa-menu-opcion')].filter(e => e.checkVisibility()).map(e => [e.id, e.textContent])"
PIE = [["ligaManual", "Manual de uso"], ["btnReportar", "Reportar un problema"], ["btnFijar", "Plegar el menú"]]


def b_incidencias(navegador, url):
    """R22 (versión 1.6.0): «Reportar un problema» prepara un correo con lo escrito y los datos técnicos. La demostración sólo lo enseña;
    para probar el camino real sin salir a ningún lado, la página cree que no es demostración y el clic del correo se anota y se detiene."""
    c = navegador.new_context(viewport={"width": 1366, "height": 900}, reduced_motion="reduce")
    p = nueva_pagina(c, "incidencias")
    p.goto(url + "index.html#vista=cuentas"); esperar_listo(p)
    caso("R22-01", "Al pie del menú están el manual y el reporte, una sola vez y para todos los roles", (PIE, "manual.html"), (p.evaluate(JS_PIE), p.get_attribute("#ligaManual", "href")))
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

    # Con la dirección de la mesa de servicio, el mismo renglón la abre; con una que no es segura queda el correo. Las dos formas dicen la misma falla,
    # aquí una lectura que no llega y se repite sola
    config, version = (RAIZ / "config/config.demo.js").read_text(encoding="utf-8"), re.search(r'"([\d.]+)"', (RAIZ / "src/version.js").read_text(encoding="utf-8"))[1]
    assert config.count('mesaUrl: ""') == 1
    dice = {}
    for mesa in ("https://mesa.ejemplo.invalid/mesa/", "http://mesa.ejemplo.invalid/mesa/"):
        c = navegador.new_context(viewport={"width": 1366, "height": 900}, reduced_motion="reduce"); p = nueva_pagina(c, "incidencias-mesa", registrar=False)
        con_mesa = config.replace('mesaUrl: ""', f'mesaUrl: "{mesa}"'); p.route("**/config/config.demo.js", lambda r: r.fulfill(content_type="text/javascript", body=con_mesa))
        p.goto(url + "index.html#vista=cuentas"); esperar_listo(p); pie = p.evaluate(JS_PIE)
        p.evaluate("window.sistemaComercialDemo.limitar({ solicitudes: 1, retryAfter: 0, estado: 503 }); document.body.dataset.listo = 'esperando'"); p.click("#btnActualizar"); esperar_listo(p); reposo(p)
        if mesa.startswith("https"):
            liga = p.eval_on_selector("#ligaReportar", "e => { e.addEventListener('click', v => v.preventDefault(), { once: true }); e.click(); return [e.href, e.target, e.rel]; }")
            base, _, datos = liga[0].partition("#/reportar?"); q = dict(parse_qsl(datos)); hora = q.pop("hora", "")
            dice["mesa"] = (pie, base, q, bool(re.fullmatch(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ", hora)), liga[1:], p.locator("#drawer").is_visible())
        else:
            p.click("#btnReportar"); p.wait_for_selector("#formIncidencia"); reposo(p)
            dice["correo"] = (pie, p.get_attribute("#ligaReportar", "href"), dict(zip(p.locator(".inc-tecnicos dt").all_inner_texts(), p.locator(".inc-tecnicos dd").all_inner_texts())).get("Último error"))
        c.close()
    caso("R22-11", "Con la dirección de la mesa de servicio, «Reportar un problema» sale una sola vez y la abre con la última falla; con una dirección que no es segura queda el correo, con la misma falla",
         {"mesa": ([PIE[0], ["ligaReportar", "Reportar un problema"], PIE[2]], "https://mesa.ejemplo.invalid/mesa/", {"sistema": "comercial", "ambiente": "pruebas", "version": version, "pantalla": "cuentas", "error": "red-RC_Consultar"}, True, ["_blank", "noopener noreferrer"], False),
          "correo": (PIE, None, "red · RC_Consultar")}, dice)


def b_sin_meta(navegador, url):
    """R23 (versión 1.6.0): sin meta en la configuración, como en producción, ni el tablero ni el reporte la mencionan; y la demostración no
    enseña el texto de la prueba de seguridad."""
    for ancho, alto in ((1366, 900), (390, 844)):
        c = navegador.new_context(viewport={"width": ancho, "height": alto}, reduced_motion="reduce"); p = nueva_pagina(c, f"sin-meta-{ancho}")
        con_meta(p, "null")
        p.goto(url + "index.html"); esperar_listo(p); reposo(p); tablero = p.inner_text("#v-tablero"); X = independiente(listas(p), p.evaluate("window.sistemaComercialDemo.corte()"))
        naranja = p.evaluate(JS_NARANJA); cifras = {k: kpi(p, k) for k in CIFRAS}; captura(p, f"R23_sin_meta_{ancho}_claro")
        ir(p, "reporte"); p.wait_for_selector("#repKpis"); reporte = p.inner_text("#v-reporte")
        caso("R23-01", f"Sin meta, el tablero y el reporte conservan sus seis cifras, no hablan de ella ni traen su señal naranja ({ancho} píxeles)", (0, X["cifras"], [], [], False),
             (p.locator("#metaBarra, #repMeta").count(), cifras, naranja, [n for n, t in (("tablero", tablero), ("reporte", reporte)) if re.search(r"\bmeta\b", t, re.I)], p.evaluate("document.documentElement.scrollWidth > innerWidth")))
        c.close()
    # La meta de la demostración queda por cubrir (M01 a B1); aquí, una que ya se rebasó
    c = navegador.new_context(viewport={"width": 1366, "height": 900}, reduced_motion="reduce"); p = nueva_pagina(c, "meta-cubierta", registrar=False)
    con_meta(p, 1000); p.route("**/vendor/diseno/figuras.js", lambda r: r.abort())
    p.goto(url + "index.html"); esperar_listo(p); d = p.eval_on_selector("#metaBarraCaja", "e => ({ ...e.dataset })"); resto = miles0(Decimal(d["asegurado"]) + Decimal(d["potencial"]) - 1000000)
    dicho = espacios(p.inner_text("#v-tablero .casa-apoyo")); numero = panel(p, "#v-tablero [data-meta='resto']"); p.click("#v-tablero [data-meta='resto']"); p.wait_for_selector("#metaOperacion")
    caso("R23-03", "Con la meta rebasada, el tablero dice por cuánto y la cifra abre su operación", (True, resto, True), (f": {resto} miles de dólares por encima de 1,000." in dicho, numero[0], f"− 1,000 = {resto}" in p.inner_text("#metaOperacion")))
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
         ("se cerró por inactividad" in p.inner_text("#accesoCaja") and p.locator("#app").is_hidden(), vistas_con_algo, p.locator("#menu .casa-menu-opcion").count(), p.locator("#filtros").is_hidden(), p.evaluate("location.hash")))
    caso("R01-04", "El token se borró: la siguiente llamada al flujo ya no tiene sesión", "No hay sesión iniciada.", token)
    caso("R01-05", "El cierre ocurrió al vencer el plazo y no antes", True, 5 <= transcurrido <= 12)
    captura(p, "R01_sesion_cerrada_1366_claro")
    p.click("#btnVolverEntrar"); esperar_listo(p)
    caso("R01-06", "«Volver a entrar» abre de nuevo el sistema", True, p.locator("#v-tablero, #v-oportunidades").first.is_visible())
    # El equipo se suspende: la hora avanza de golpe, y lo primero que llega al despertar se adelanta a la revisión de cada medio segundo
    quedan = {}
    for i, que in enumerate(("keydown", "pointerdown", "wheel")):
        p.goto(url + f"index.html?inactividad={600 + i}#vista=oportunidades"); esperar_listo(p)
        p.evaluate("""que => { const hora = Date.now.bind(Date); Date.now = () => hora() + 3600000;
          document.querySelector("#v-oportunidades button").dispatchEvent(new Event(que, { bubbles: true, cancelable: true })); }""", que)
        reposo(p, 1200)
        quedan[que] = (p.get_attribute("body", "data-listo"), p.locator("#app").is_hidden(), p.evaluate("document.querySelector('#v-oportunidades').childElementCount"))
    caso("R01-07", "Si el equipo se suspendió más del plazo, la primera tecla, clic o desplazamiento al despertar cierra la sesión en lugar de dejarla abierta", dict.fromkeys(quedan, ("inactividad", True, 0)), quedan)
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
                bloque("AN", b_anio, nav, url)
                bloque("COL", b_columnas, nav, url)
                bloque("MON", b_otra_moneda, nav, url)
                bloque("PASO", b_paso_sin_texto, nav, url)
                bloque("MOV", b_contratos_de_todos, nav, url)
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
                bloque("N14", b_impresion_con_ficha, pg)
                bloque("N14S", b_impresion_sin_propiedad, nav, url)
                bloque("V5", b_v5, pg)
                bloque("V14", b_v14, pg)
                bloque("M", b_meta_en_frase, nav, url)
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
