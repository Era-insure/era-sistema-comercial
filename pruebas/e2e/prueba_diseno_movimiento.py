# -*- coding: utf-8 -*-
"""Prueba de las mejoras (CM-01 a CM-21), de las tres decisiones de Leonardo Ramírez (P-01 a P-03) y del mapa de movimiento del
director de diseño (MV-01 a MV-33), en modo de demostración, con Microsoft Edge sin ventana y datos inventados. Especificación:
`Comercial/Analisis/03_Arquitectura/Diseno_Comercial_movimiento_v1_2026-12-21.md`, en la carpeta del proyecto. La parte «revision»
comprueba lo que encontró la revisión de código del 21 de diciembre de 2026 (R1, R5, R7, R8, R10 y R14).

Cada caso se comprueba como dice la columna «Cómo se comprueba». Las duraciones y las curvas se leen de `document.getAnimations()`
mientras la transición corre (grabadora_movimiento.py), nunca de la hoja de estilos.

Uso (desde comercial/sistema-comercial, con el entorno del backend):
  python -X utf8 pruebas/e2e/prueba_diseno_movimiento.py --salida <carpeta> [--parte mejoras|mejoras2|anchos|mapa|fichas|reducido|fichas-reducido|ampliacion|criterios|revision|zonas|rendimiento]
Sin --parte corre todas. Las partes no dependen entre sí: pruebas/e2e/correr_partes.py las corre a la vez en un solo navegador.
"""
import argparse
import datetime as dt
import json
import re
import sys
import tempfile
import threading
import time
from pathlib import Path

from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parent))
import prueba_e2e as E  # noqa: E402
from grabadora_movimiento import ENTRAR, GRABADORA, SALIR, SUAVE, esperado, mover  # noqa: E402
from servidor_local import ServidorLocal  # noqa: E402

RAIZ = Path(__file__).resolve().parents[2]
caso, bloque, esperar_listo = E.caso, E.bloque, E.esperar_listo
CON_CIFRAS = ["tablero", "oportunidades", "cuentas", "actividades", "renovaciones", "registros", "reporte"]
KPIS = ["activos", "recurrente", "unavez", "anualizada", "abiertas", "ponderado"]
MORADO, NARANJA = "rgb(75, 34, 243)", "rgb(252, 111, 55)"  # paleta homologada (1.7.0)
HORA = dt.datetime(2026, 12, 21, 19, 20)


# ---------- Ayudas ----------
class Paginas:
    """Páginas de la prueba, cada una en su contexto; anota errores y advertencias de consola en E.consola."""

    def __init__(self, nav, url):
        self.nav, self.url, self.abiertos = nav, url, []

    def abrir(self, vista="tablero", ancho=1366, alto=768, reducido=False, tema=None, consulta="", listo="1", hora=False, url=None, guion=None, registrar=True, toque=False):
        c = self.nav.new_context(viewport={"width": ancho, "height": alto}, locale="es-MX", has_touch=toque, reduced_motion="reduce" if reducido else "no-preference", accept_downloads=True)
        c.add_init_script(GRABADORA)
        if guion:
            c.add_init_script(guion)
        if tema:
            c.add_init_script(f"try {{ localStorage.setItem('sistemaComercialERA.tema', '{tema}'); }} catch {{}}")
        pg = E.nueva_pagina(c, f"{vista}-{ancho}", registrar)
        pg.set_default_timeout(15000)
        if hora:
            pg.clock.set_fixed_time(HORA)
        pg.goto(f"{url or self.url}index.html{consulta}#vista={vista}")
        if listo:
            esperar_listo(pg, listo)
            pg.evaluate("window.__mov.quieto()")
        self.abiertos.append(c)
        return pg

    def cerrar(self):
        for c in self.abiertos:
            c.close()
        self.abiertos = []


def ir(pg, vista):
    """Sin movimiento (por la dirección): para llegar a la sección que se va a medir."""
    pg.evaluate("v => { location.hash = 'vista=' + v; }", vista)
    pg.wait_for_selector(f"#v-{vista}:not([hidden])")
    lejos(pg)
    quieto(pg)


def quieto(pg):
    pg.evaluate("window.__mov.quieto()")


def lejos(pg):
    pg.mouse.move(pg.viewport_size["width"] - 6, 4)


def activo(pg):
    return pg.evaluate("""() => { const e = document.activeElement; if (!e || e === document.body) return 'body';
      return e.id ? '#' + e.id : (String(e.className).split(' ')[0] || e.tagName) + ':' + (e.dataset.tipo || e.dataset.kpi || e.dataset.b || e.dataset.k || e.closest('[data-id]')?.dataset.id || e.textContent.trim().slice(0, 30)); }""")


def abierta(pg):
    return pg.evaluate("!document.querySelector('#drawer').hidden")


def cerrar(pg):
    if abierta(pg):
        pg.keyboard.press("Escape")
        quieto(pg)


def filas(pg, sel):
    return pg.locator(f"{sel} tbody tr").count()


def rect(pg, sel):
    return pg.eval_on_selector(sel, "e => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom].map(x => Math.round(x * 10) / 10); }")


def estilo(pg, sel, *props, pseudo=None):
    return tuple(pg.eval_on_selector(sel, "(e, [ps, p]) => ps.map(x => getComputedStyle(e, p).getPropertyValue(x))", [list(props), pseudo]))


JS_LUZ = """const lienzo = document.createElement('canvas'); lienzo.width = lienzo.height = 1; const c2 = lienzo.getContext('2d', { willReadFrequently: true });
  const rgba = c => { c2.clearRect(0, 0, 1, 1); c2.fillStyle = c; c2.fillRect(0, 0, 1, 1); const d = c2.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
  const lum = c => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
  const sobre = (a, b) => [0, 1, 2].map(i => a[i] * a[3] + b[i] * (1 - a[3]));
  const fondo = e => { const capas = []; for (; e; e = e.parentElement) { const c = rgba(getComputedStyle(e).backgroundColor); if (c[3] > 0) capas.push(c); if (c[3] > 0.99) break; } return capas.reverse().reduce((b, a) => sobre(a, b), [255, 255, 255]); };
  const contraste = e => { const f = fondo(e), t = sobre(rgba(getComputedStyle(e).color), f), a = lum(t), b = lum(f); return Math.round((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) * 100) / 100; };"""


def contraste(pg, sel):
    return pg.eval_on_selector(sel, "e => { " + JS_LUZ + " return contraste(e); }")


# Lo que dice el centro de una dona: el nombre o el porcentaje, y el número
JS_CENTRO = "g => ['label', 'value'].map(k => document.querySelector(`${g} .apexcharts-datalabel-${k}`)?.textContent ?? null)"


def renglon(pg, g, j):
    """Las dos últimas celdas del renglón de esa marca en «Ver los datos de la gráfica»."""
    return pg.eval_on_selector(f"#d-{g} tbody tr:nth-child({j + 1})", "r => [...r.cells].slice(-2).map(c => c.textContent.trim())")


# Textos de tabla que se salen de su celda (criterio 4). Registros corta a propósito con «…» y el texto completo en el título
JS_FUERA_DE_CELDA = """() => { const malos = [];
  for (const td of document.querySelectorAll('.view:not([hidden]) td, .view:not([hidden]) th')) {
    if (td.closest('#regWrap, .sr-only')) continue; const r = td.getBoundingClientRect(); if (!r.width || !r.height) continue;
    const w = document.createTreeWalker(td, NodeFilter.SHOW_TEXT); let n;
    while ((n = w.nextNode())) { if (!n.textContent.trim() || n.parentElement.closest('.sr-only')) continue; const g = document.createRange(); g.selectNodeContents(n);
      for (const q of g.getClientRects()) if (q.width && (q.right > r.right + 0.6 || q.left < r.left - 0.6)) { malos.push(`${td.closest('table').id || td.closest('table').className} «${n.textContent.trim().slice(0, 28)}» ${Math.round(Math.max(q.right - r.right, r.left - q.left))}`); break; } } }
  return malos.slice(0, 5); }"""


# ---------- Mejoras CM-01 a CM-21 y decisiones P-01 a P-03 ----------
def cm01(P):
    malas, alto = {}, None
    for ancho in (1366, 390):
        pg = P.abrir(ancho=ancho, hora=True)
        for v in CON_CIFRAS:
            ir(pg, v)
            horas = pg.eval_on_selector_all("[data-hora]", "es => es.filter(e => e.offsetParent && e.getBoundingClientRect().width).map(e => e.textContent)")
            if horas != ["Datos leídos a las 19:20"]:
                malas[f"{v}-{ancho}"] = horas
        if ancho == 390:
            alto = round(pg.eval_on_selector(".sc-cabecera", "e => e.getBoundingClientRect().height"))
    caso("CM-01a", "En las siete vistas con cifras, a 1366 y a 390, hay una sola hora visible, con hora y minuto", {}, malas)
    pg = P.abrir("cuentas", hora=True)
    pg.clock.set_fixed_time(HORA + dt.timedelta(minutes=7))
    r = mover(pg, lambda: (pg.evaluate("document.body.dataset.listo = 'esperando'"), pg.click("#btnActualizar"), esperar_listo(pg)))
    t = r["vivas"][0]
    caso("CM-01b", "La hora cambia con «Actualizar», en la misma transición que los datos", (1, "Datos leídos a las 19:20", "Datos leídos a las 19:27"), (r["n"], t["antes"]["hora"], t["despues"]["hora"]))
    claro = contraste(pg, ".sc-cabecera [data-hora]")
    pg.click("#btnTema"); quieto(pg)
    caso("CM-01c", "Contraste de la hora de 4.5 a 1 o más en claro y en oscuro; el encabezado del teléfono mide 80 píxeles o menos", (True, True, True), (claro >= 4.5, contraste(pg, ".sc-cabecera [data-hora]") >= 4.5, alto <= 80))


def cm02_03(P):
    pg = P.abrir("oportunidades")
    malos, probados = {}, 0
    for g in ("abiertas", "cerradas", "total", "cartera"):
        n = int(pg.get_attribute(f"#e-tabla tfoot tr[data-grupo='{g}']", "data-n"))
        for i in range(pg.locator(f"#e-tabla tfoot tr[data-grupo='{g}'] .num-link").count()):
            b = pg.locator(f"#e-tabla tfoot tr[data-grupo='{g}'] .num-link").nth(i)
            texto = b.inner_text().strip()
            b.click(); pg.wait_for_selector("#drawer:not([hidden])"); quieto(pg)
            totales = [x.strip() for x in pg.locator("#drTot b").all_inner_texts()]
            renglones = filas(pg, "#drCuerpo .tabla-ficha")
            probados += 1
            if renglones != n or texto not in totales or (i == 0 and int(texto.replace(",", "")) != renglones):
                malos[f"{g}-{i}"] = (texto, totales, renglones)
            cerrar(pg)
    caso("CM-02a", "Cada número del pie del embudo abre una lista con esa cantidad de renglones y ese total", ({}, 11), (malos, probados))
    ceros = {}
    for e in [o.get_attribute("value") for o in pg.locator("select[data-f='responsable'] option").all() if o.get_attribute("value")][:2] + [None]:
        if e is None:
            pg.select_option("select[data-f='responsable']", ""); pg.select_option("select[data-f='pais']", index=1)
        else:
            pg.select_option("select[data-f='responsable']", e)
        quieto(pg)
        pulsables = [t for t in pg.locator("#e-tabla tfoot button").all_inner_texts() if t.strip() == "0"]
        ceros[str(e)] = pulsables
    # Una combinación con cero elementos garantizada: una relación sin oportunidades cerradas o sin contratos
    pg.select_option("select[data-f='pais']", ""); pg.select_option("select[data-f='relacion']", "Aliado"); quieto(pg)
    vacios = pg.eval_on_selector_all("#e-tabla tfoot tr", "rs => rs.filter(r => r.dataset.n === '0').map(r => [r.querySelectorAll('button').length, r.querySelectorAll('.num-cero').length > 0])")
    ceros["aliado"] = [t for t in pg.locator("#e-tabla tfoot button").all_inner_texts() if t.strip() == "0"]
    caso("CM-02b", "Ningún cero del pie es botón, y con cero elementos el número va como texto", ({}, True), ({k: v for k, v in ceros.items() if v}, bool(vacios) and all(v == [0, True] for v in vacios)))
    ir(pg, "renovaciones")
    todos = filas(pg, "#renTabla")
    sel = "#ren .ren-b[data-b='mas90']"
    n = int(pg.get_attribute(sel, "data-n"))
    cuentas = []
    for _ in range(2):
        pg.click(sel); quieto(pg); cuentas.append((filas(pg, "#renTabla"), pg.get_attribute(sel, "aria-pressed")))
    pg.focus("#btnTodosPlazos"); pg.keyboard.press("Enter"); quieto(pg)
    caso("CM-03", "Pulsar dos veces un plazo deja la misma tabla; «Ver todos los plazos» la completa y el foco vuelve a la tarjeta",
         ([(n, "true")] * 2, todos, "ren-b:mas90", 0), (cuentas, filas(pg, "#renTabla"), activo(pg), pg.locator("#btnTodosPlazos").count()))


def cm05_06(P):
    pg = P.abrir()
    pg.evaluate("scrollTo(0, 2200)")
    bajo = pg.evaluate("scrollY")
    pg.click("#menu-cuentas"); quieto(pg)
    por_menu = pg.evaluate("scrollY")
    ir(pg, "tablero"); pg.evaluate("scrollTo(0, 2200)"); ir(pg, "actividades")
    por_direccion = pg.evaluate("scrollY")
    ir(pg, "tablero"); pg.locator("#t-proximos .tarjeta-pie .lnk").click(); quieto(pg)
    caso("CM-05", "Con la página desplazada, cambiar de sección deja el desplazamiento en 0 (menú, dirección y enlace)", (True, 0, 0, 0), (bajo > 1500, por_menu, por_direccion, pg.evaluate("scrollY")))
    ir(pg, "tablero")
    malos = {}
    for g, tarjeta in (("embudo", "#t-embudo"), ("actividad", "#t-actividad")):
        for i in range(pg.locator(f"#g-{g} path.apexcharts-bar-area").count()):
            b = pg.locator(f"#g-{g} path.apexcharts-bar-area").nth(i)
            b.scroll_into_view_if_needed(); quieto(pg)
            antes = rect(pg, tarjeta)[1]
            b.click(); quieto(pg)
            despues, filtro = rect(pg, tarjeta)[1], pg.evaluate("[...document.querySelectorAll('#filtros select')].filter(s => s.value).length")
            if abs(antes - despues) > 1 or filtro != 1:
                malos[f"{g}-{i}"] = (antes, despues, filtro)
            pg.click("#btnQuitar"); lejos(pg); quieto(pg)
    caso("CM-06", "Al filtrar desde cada barra del embudo y de la actividad, su tarjeta queda a la misma altura de la ventana", {}, malos)


def cm07_08(P):
    pg = P.abrir()
    pg.focus("#kpis .kpi[data-kpi='abiertas']"); pg.keyboard.press("Enter"); quieto(pg)
    pg.locator("#drCuerpo .row-link").first.focus(); pg.keyboard.press("Enter"); quieto(pg)
    segunda = pg.inner_text("#drTitulo")
    pg.keyboard.press("Escape"); quieto(pg)
    caso("CM-07a", "Cifra, renglón y Escape con el teclado: el foco está en la cifra", (True, "kpi:abiertas"), (segunda != "Oportunidades abiertas", activo(pg)))
    ir(pg, "registros"); pg.locator("#tabla tbody .row-link").first.click(); quieto(pg)
    pg.click("#drCuerpo button:has-text('Editar oportunidad')"); quieto(pg)
    pg.click(".form-pie button:has-text('Cancelar')"); quieto(pg)
    pg.keyboard.press("Escape"); quieto(pg)
    caso("CM-07b", "Si lo que abrió la ficha ya no existe, el foco va al contenido y no se pierde", "#principal", activo(pg))
    r = {}
    ir(pg, "oportunidades")
    for k in ("tablero", "embudo"):
        pg.focus(f"#sub-{k}"); pg.keyboard.press("Enter"); quieto(pg); r[f"sub-{k}"] = activo(pg)
    for g in ("e-conteo", "e-valor"):
        pg.focus(f"#{g} .bar-row[data-k='Negociación']"); pg.keyboard.press("Enter"); quieto(pg)
        r[g] = (activo(pg), pg.evaluate("document.activeElement.parentElement.id"))
        pg.keyboard.press("Enter"); quieto(pg)
    ir(pg, "actividades")
    pg.focus("#filtroTipoActividad"); pg.select_option("#filtroTipoActividad", index=1); quieto(pg); r["tipo de actividad"] = activo(pg)
    ir(pg, "registros")
    pg.focus("#selLista"); pg.select_option("#selLista", "Cuentas"); quieto(pg); r["lista"] = activo(pg)
    alta(pg)
    pg.focus(".form-tipos [data-tipo='Contratos']"); pg.keyboard.press("Enter"); quieto(pg); pg.focus(".form-tipos [data-tipo='Cuentas']"); pg.keyboard.press("Enter"); quieto(pg); r["tipo de registro"] = activo(pg)
    llenar_cuenta(pg, "Cuenta del foco")
    pg.focus("#btnRevisar"); pg.keyboard.press("Enter"); quieto(pg); r["revisar"] = activo(pg)
    pg.focus("#btnVolverEditar"); pg.keyboard.press("Enter"); quieto(pg); r["volver a editar"] = activo(pg)
    r["botón a la vista"] = pg.eval_on_selector("#btnRevisar", "e => { const b = e.getBoundingClientRect(); return b.top >= 0 && b.bottom <= innerHeight; }")
    caso("CM-08", "Cada control conserva el foco con el teclado; «Revisar y guardar» lleva a confirmar y «Volver a editar», a «Revisar y guardar», a la vista",
         {"sub-tablero": "#sub-tablero", "sub-embudo": "#sub-embudo", "e-conteo": ("bar-row:Negociación", "e-conteo"), "e-valor": ("bar-row:Negociación", "e-valor"), "tipo de actividad": "#filtroTipoActividad",
          "lista": "#selLista", "tipo de registro": "btn:Cuentas", "revisar": "#btnConfirmar", "volver a editar": "#btnRevisar", "botón a la vista": True}, r)
    ir(pg, "registros"); pg.select_option("#selLista", "Cuentas"); quieto(pg); pg.locator("#tabla tbody .row-link").last.click(); quieto(pg)
    pg.click("#drCuerpo button:has-text('Editar cuenta')"); quieto(pg)
    pg.focus("#btnRevisar"); pg.keyboard.press("Enter"); quieto(pg)
    caso("CM-08b", "Sin cambios que guardar no hay botón de confirmar y el foco va a «Volver a editar», nunca a la página", ("No hay cambios que guardar.", "#btnVolverEditar"), (pg.inner_text("#confirmacion .form-ok"), activo(pg)))


def alta(pg):
    """Nuevo registro en blanco (la sección conserva lo último que se editó)."""
    ir(pg, "cuentas")
    pg.click("#btnNuevaCuenta"); lejos(pg); quieto(pg)


def llenar_cuenta(pg, nombre):
    pg.fill("#f-Title", nombre); pg.select_option("#f-Pais", "México"); pg.select_option("#f-TipoCuenta", "Aseguradora"); pg.select_option("#f-Relacion", "Prospecto")


def revisar(pg):
    pg.click("#btnRevisar"); pg.wait_for_selector("#btnConfirmar"); quieto(pg)


def cm09_11(P):
    pg = P.abrir(tema="dark")
    colores = lambda: pg.eval_on_selector_all("#g-concentracion path.apexcharts-pie-area", "ps => ps.map(p => { const m = getComputedStyle(p).fill.match(/\\d+/g).slice(0, 3); return '#' + m.map(v => (+v).toString(16).padStart(2, '0')).join('').toUpperCase(); })")
    caso("CM-09", "En oscuro, «Concentración de la cartera» lleva seis colores distintos, los de la paleta homologada y en su orden", ["#6556FD", "#A99FFF", "#F3F2FB", "#8F84FF", "#D3CCFF", "#6B6790"], colores())
    for tema in ("dark", "light"):
        if tema == "light":
            pg.click("#btnTema"); quieto(pg)
            caso("CM-09-claro", "En claro, sus seis colores de la paleta homologada, distintos y en su orden", ["#4B22F3", "#A99FFF", "#140D56", "#6556FD", "#BDB8DA", "#6B6790"], colores())
        fondo = estilo(pg, "#t-semaforo", "background-color")[0]
        trazos = pg.eval_on_selector_all("#g-semaforo path.apexcharts-pie-area, #g-concentracion path.apexcharts-pie-area", "ps => [...new Set(ps.map(p => getComputedStyle(p).stroke))]")
        leyenda = pg.eval_on_selector_all("#g-semaforo .apexcharts-legend-marker, #g-concentracion .apexcharts-legend-marker", "ms => [...new Set(ms.map(m => [Math.max(...[...m.querySelectorAll('path')].map(p => Number(p.getAttribute('stroke-width') || 0)), 0), getComputedStyle(m).marginRight].join()))]")
        pg.locator("#g-semaforo").scroll_into_view_if_needed()
        x, y = pg.evaluate(JS_PUNTO, ["#g-semaforo", 1]); pg.mouse.move(x, y); quieto(pg)
        centro = pg.evaluate("[document.querySelector('#g-semaforo .apexcharts-datalabel-label').textContent, getComputedStyle(document.querySelector('#g-semaforo .apexcharts-datalabel-label')).fill]")
        pg.locator("#g-concentracion").scroll_into_view_if_needed(); conc, partes = [], []
        for j in (0, 1):
            x, y = pg.evaluate(JS_PUNTO, ["#g-concentracion", j]); pg.mouse.move(x, y); quieto(pg)
            conc.append(pg.evaluate(JS_CENTRO, "#g-concentracion")); partes.append(renglon(pg, "concentracion", j))
        lejos(pg)
        gris = "rgb(189, 184, 218)" if tema == "dark" else "rgb(74, 69, 128)"
        caso(f"CM-10-{tema}", f"Donas en {tema}: contorno del color de la tarjeta, leyenda sin contorno y a 6 píxeles, y el centro en gris con el estado o con el porcentaje y el importe del cliente, escritos igual que en su tabla (uno de cuatro cifras)",
             ([fondo], ["0,6px"], ["Amarillo", gris], partes, True), (trazos, leyenda, centro, conc, "," in partes[0][1]))
    pg.locator("#g-semaforo").scroll_into_view_if_needed()
    x, y = pg.evaluate(JS_PUNTO, ["#g-semaforo", 2]); pg.mouse.click(x, y); quieto(pg)
    si = abierta(pg); lejos(pg); cerrar(pg)
    iguales = pg.eval_on_selector_all("#g-semaforo path.apexcharts-pie-area", "ps => [...new Set(ps.map(p => [getComputedStyle(p).opacity, getComputedStyle(p).filter, p.getAttribute('filter')].join()))].length")
    caso("CM-10-pulsar", "Pulsar un sector y cerrar su ficha deja todos los sectores iguales", (True, 1), (si, iguales))
    gruesas, tocan, vistos = {}, {}, set()
    for ancho in (1366, 390):
        pg = P.abrir(ancho=ancho)
        # Cada tipo de cuenta y cada país: cambian el eje, y en alguno la barra más larga llega a su final
        opciones = [(f, i) for f in ("tipo", "pais") for i in range(1, pg.locator(f"select[data-f='{f}'] option").count())]
        for filtro in [None, ("responsable", 1)] + opciones:
            if filtro:
                pg.eval_on_selector(f"select[data-f='{filtro[0]}']", "(s, i) => { s.selectedIndex = i; s.dispatchEvent(new Event('change', { bubbles: true })); }", filtro[1]); quieto(pg)
            m = pg.evaluate(JS_BARRAS)
            for g, x in m.items():
                vistos.add(x["n"])
                if x["grueso"] > 24:
                    gruesas[f"{g}-{ancho}-{filtro}"] = x
                if x["toca"]:
                    tocan[f"{g}-{ancho}-{filtro}"] = x["toca"]
            if filtro:
                pg.eval_on_selector("#btnQuitar", "b => b.click()"); quieto(pg)
    caso("CM-11a", "Ninguna barra del tablero pasa de 24 píxeles de grueso con 1, 2 y 8 renglones, a 1366 y a 390", ({}, True), (gruesas, {1, 2, 8} <= vistos))
    caso("CM-11b", "Ninguna etiqueta de cartera ni de renovaciones toca su barra (el total a 6 píxeles y el mes a 8, más el margen de la letra) ni sale del dibujo, con cada tipo de cuenta y cada país", {}, tocan)


JS_PUNTO = """([g, j]) => { const p = document.querySelector(`${g} path[j="${j}"]`);
  // Un punto dentro de la marca: se busca en una malla sobre su caja
  const r = p.getBoundingClientRect();
  for (let k = 0; k < 400; k++) { const x = r.left + r.width * ((k * 7) % 20 + 0.5) / 20, y = r.top + r.height * (Math.floor(k / 20) + 0.5) / 20; if (document.elementFromPoint(x, y) === p) return [x, y]; }
  return [r.left + r.width / 2, r.top + r.height / 2]; }"""
JS_BARRAS = """() => { const out = {};
  for (const g of ['embudo', 'cartera', 'renovaciones', 'vencidos', 'actividad']) { const c = document.querySelector('#g-' + g); if (!c?.querySelector('svg')) continue;
    const bs = [...c.querySelectorAll('path.apexcharts-bar-area')], fin = {}, grueso = [];
    for (const b of bs) { const r = b.getBoundingClientRect(), j = b.getAttribute('j'); if (r.width < 0.5) continue; fin[j] = Math.max(fin[j] ?? -1e9, r.right); grueso.push(r.height); }
    const columnas = g === 'renovaciones' && c.clientWidth >= 900; const toca = [];
    if (['cartera', 'renovaciones'].includes(g) && !columnas) { const ts = g === 'cartera' ? [...c.querySelectorAll('text.apexcharts-text')].filter(t => t.getAttribute('class').trim() === 'apexcharts-text') : [...c.querySelectorAll('text.apexcharts-datalabel')];
      const orilla = c.querySelector('svg').getBoundingClientRect().right;
      ts.forEach((t, i) => { if (!t.textContent.trim() || fin[i] == null) return; if (t.getBoundingClientRect().right > orilla + 0.5) toca.push(`${t.textContent} fuera del dibujo`); const d = t.getBoundingClientRect().left - fin[i]; if (d < 4.5 || d > 9) toca.push(`${t.textContent} a ${Math.round(d * 10) / 10}`); }); }
    out[g] = { n: new Set(bs.map(b => b.getAttribute('j'))).size, grueso: columnas ? 0 : Math.round(Math.max(0, ...grueso) * 10) / 10, toca }; }
  return out; }"""
# Diferencia de altura entre la primera línea del enlace y la del texto vecino, en los renglones con enlace
JS_ALINEADO = """raiz => { const linea = el => { const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode())) if (n.textContent.trim() && !n.parentElement.closest('.sr-only')) { const g = document.createRange(); g.selectNodeContents(n); const r = g.getClientRects()[0]; if (r) return r.top + r.height / 2; } return null; };
  const dif = [], altos = new Set(), areas = [];
  for (const tr of document.querySelectorAll(raiz + ' tr')) { const b = tr.querySelector('td:first-child .row-link, td .num-link, td .fila-grafica'); if (!b) continue; const a = linea(b), otra = [...tr.cells].find(c => !c.contains(b) && c.textContent.trim()); if (!otra) continue;
    dif.push(Math.abs(a - linea(otra))); areas.push(b.getBoundingClientRect().height); if (tr.getBoundingClientRect().height < 50) altos.add(Math.round(tr.getBoundingClientRect().height)); }
  for (const dd of document.querySelectorAll(raiz + ' .ficha dd')) { const b = dd.querySelector(':scope > .lnk'); if (b) { dif.push(Math.abs(linea(b) - linea(dd.previousElementSibling))); areas.push(b.getBoundingClientRect().height); } }
  return { n: dif.length, peor: Math.round(Math.max(...dif) * 100) / 100, area: Math.min(...areas), altos: [...altos] }; }"""


def cm12_20(P):
    pg = P.abrir()
    r = {}
    pg.click("#kpis .kpi[data-kpi='ponderado']"); quieto(pg); r["ficha de cifra"] = pg.evaluate(JS_ALINEADO, "#drCuerpo")
    pg.locator("#drCuerpo .row-link").first.click(); quieto(pg); r["ficha de oportunidad"] = pg.evaluate(JS_ALINEADO, "#drCuerpo"); cerrar(pg)
    ir(pg, "actividades"); r["actividades"] = pg.evaluate(JS_ALINEADO, "#tablaActividades")
    ir(pg, "renovaciones"); r["renovaciones"] = pg.evaluate(JS_ALINEADO, "#renTabla")
    ir(pg, "oportunidades"); r["pie del embudo"] = pg.evaluate(JS_ALINEADO, "#e-tabla")
    caso("CM-12", "El enlace y el texto de su renglón van a la misma altura (0.5 píxeles o menos) y el área que responde mide 32; un renglón de una línea mide 41", ({}, [41]),
         ({k: v for k, v in r.items() if not v["n"] or v["peor"] > 0.5 or v["area"] < 32}, r["ficha de cifra"]["altos"]))
    dobles = {}
    for v in E.VISTAS:
        ir(pg, v)
        t = pg.inner_text("#tituloVista").split("\n")[0].strip()
        n = pg.evaluate("t => [...document.querySelectorAll('.view:not([hidden]) h2')].filter(e => e.getBoundingClientRect().width > 2 && e.textContent.trim() === t).length", t)
        lector = pg.evaluate("[...document.querySelectorAll('.view:not([hidden])')].every(s => document.getElementById(s.getAttribute('aria-labelledby')))")
        if n or not lector:
            dobles[v] = (n, lector)
    caso("CM-13a", "Un solo título visible por sección; el segundo queda para el lector de pantalla", {}, dobles)
    ir(pg, "registros"); pg.locator("#tabla tbody .row-link").first.click(); quieto(pg); pg.click("#drCuerpo button:has-text('Editar oportunidad')"); quieto(pg)
    caso("CM-13b", "Al editar, el encabezado y la pestaña dicen «Editar registro» y el título visible, qué se edita", ("Editar registro", "Editar registro · Sistema comercial ERA", "Editar oportunidad OP-001", True),
         (pg.inner_text("#tituloVista").split("\n")[0].strip(), pg.title(), pg.inner_text("#t-registro"), rect(pg, "#t-registro")[2] - rect(pg, "#t-registro")[0] > 100))
    ir(pg, "tablero")
    neutro = {estilo(pg, f"#kpis .kpi[data-kpi='{k}']", "border-top-color", "border-top-width", "box-shadow") for k in KPIS}
    pg.click("#kpis .kpi[data-kpi='activos']"); quieto(pg)
    con = estilo(pg, "#kpis .kpi[data-kpi='activos']", "border-top-color", "box-shadow"); n_activas = pg.locator("#kpis .kpi.activa").count()
    cerrar(pg)
    caso("CM-14", "Las seis cifras con borde neutro de un píxel; con la ficha abierta, anillo morado en esa cifra; al cerrar, ninguna marcada", (1, "1px", MORADO, True, 1, 0, True),
         (len(neutro), list(neutro)[0][1], con[0], MORADO in con[1] and "inset" in con[1], n_activas, pg.locator("#kpis .kpi.activa").count(), {estilo(pg, f"#kpis .kpi[data-kpi='{k}']", "border-top-color", "border-top-width", "box-shadow") for k in KPIS} == neutro))
    chip = {}
    for tema in ("light", "dark"):
        if tema == "dark":
            pg.click("#btnTema"); quieto(pg)
        ir(pg, "registros")
        chip[tema] = (estilo(pg, "#tabla .chip-completar", "color")[0], contraste(pg, "#tabla .chip-completar") >= 4.5)
    pg.click("#btnTema"); quieto(pg)
    caso("CM-17", "«Completar datos» en amarillo (#7A5900 en claro) y con contraste de 4.5 a 1 o más en claro y en oscuro", (("rgb(122, 89, 0)", True), True), (chip["light"], chip["dark"][1]))
    tam = {"nota": estilo(pg, "#notaClase", "font-size", "line-height")}
    alta(pg); boton = estilo(pg, "#btnRevisar", "background-image", "box-shadow")
    boton_contraste = contraste(pg, "#btnRevisar") >= 4.5
    pg.click(".form-tipos [data-tipo='Contactos']"); quieto(pg)
    tam["privacidad"] = estilo(pg, "#avisoPrivacidad", "font-size", "line-height")
    borde = estilo(pg, "#avisoPrivacidad", "border-left-width", "border-top-width", "border-right-width", "border-bottom-width")
    pg.select_option("#selRol", "demo-oid-administra"); esperar_listo(pg); quieto(pg)
    pg.click(".form-tipos [data-tipo='CatalogoEtapas']"); quieto(pg)
    tam["catálogos"] = estilo(pg, "#avisoCatalogo p", "font-size", "line-height")
    punto = P.abrir(ancho=390, alto=844).evaluate("getComputedStyle(document.querySelector('#accesoAmbiente'), '::before').content")
    caso("CM-18", "Botón principal plano y con contraste, aviso de privacidad con borde completo de un píxel, sin punto decorativo y los tres textos en 13/20",
         (("none", "none"), True, ("1px",) * 4, "none", {("13px", "20px")}), (boton, boton_contraste, borde, punto, set(tam.values())))
    pg = P.abrir("cuentas")
    pg.locator("#cuentas .acc-h .lnk").first.click(); quieto(pg)
    m = pg.evaluate("""() => { const h = [...document.querySelectorAll('#drCuerpo h3')].find(x => x.textContent === 'Contratos'); const t = h.previousElementSibling.getBoundingClientRect(), s = h.nextElementSibling.getBoundingClientRect(), r = h.getBoundingClientRect();
      return [Math.round(r.top - t.bottom), Math.round(s.top - r.bottom), getComputedStyle(document.querySelector('#drCuerpo')).overscrollBehaviorY]; }""")
    y = pg.evaluate("scrollY")
    pg.mouse.move(1000, 400)
    pg.evaluate("document.querySelector('#drCuerpo').scrollTop = 99999")
    for _ in range(4):
        pg.mouse.wheel(0, 600); pg.wait_for_timeout(60)
    caso("CM-19", "En la ficha, 20 píxeles sobre cada título y 8 debajo; la rueda al final de la ficha no desplaza la página", ([20, 8, "contain"], y), (m, pg.evaluate("scrollY")))
    ir(pg, "renovaciones"); cerrar(pg)
    moneda = pg.locator("#ren .ren-b .det").all_inner_texts()
    ir(pg, "reporte")
    barra = pg.evaluate("Math.round(document.querySelector('.rep-semaforo').getBoundingClientRect().top - document.querySelector('.rep-semaforo').previousElementSibling.getBoundingClientRect().bottom)")
    pg = P.abrir("oportunidades", consulta="?inactividad=4")
    pg.wait_for_selector("body[data-aviso-inactividad='1']", state="attached"); quieto(pg)
    cuenta = pg.evaluate("Math.round(document.querySelector('#avisoCuenta').getBoundingClientRect().height)")
    esperar_listo(pg, "inactividad")
    titulo = pg.evaluate("[document.activeElement.tagName, getComputedStyle(document.activeElement).outlineStyle]")
    caso("CM-20", "Moneda completa en los plazos, 8 píxeles sobre la barra del semáforo, cuenta regresiva en un renglón de 36 y título del acceso con el foco y sin rectángulo", (True, 8, 36, ["H1", "none"]),
         (all(x.endswith("miles de dólares al año") or x == "Sin contratos" for x in moneda), barra, cuenta, titulo))


def cm21_p02(P):
    """La barra lateral no anima ancho ni margen y se pliega al elegir una sección."""
    pg = P.abrir()
    ancho = "Math.round(document.querySelector('#lateral').getBoundingClientRect().width)"
    pg.evaluate("""() => { window.__anchos = []; const l = document.querySelector('#lateral'); const paso = () => { window.__anchos.push(Math.round(l.getBoundingClientRect().width)); if (window.__anchos.length < 40) requestAnimationFrame(paso); }; requestAnimationFrame(paso); }""")
    r = mover(pg, lambda: pg.mouse.move(36, 330))
    anchos = pg.evaluate("[...new Set(window.__anchos)]")
    etq = {(c["propiedad"], c["ms"], c["curva"]) for c in r["css"] if "sc-" in c["de"]}
    caso("CM-21", "La barra lateral cambia de ancho de una vez y sus etiquetas aparecen con opacidad en 200 milisegundos; nada anima ancho ni margen",
         (True, 252, {("opacity", 200, SUAVE)}, []), (set(anchos) <= {72, 252}, anchos[-1], etq, [c for c in r["css"] if c["propiedad"] in ("width", "margin-left", "box-shadow", "left")]))
    pasos = []
    pg.click("#menu-cuentas", position={"x": 120, "y": 20}); quieto(pg); pasos.append(pg.evaluate(ancho))
    pg.mouse.move(140, 260); pg.mouse.move(60, 330, steps=4); quieto(pg); pasos.append(pg.evaluate(ancho))
    pg.mouse.move(700, 330, steps=4); quieto(pg); pasos.append(pg.evaluate(ancho))
    caso("P-02a", "El cursor pulsa la etiqueta y la barra se pliega; al regresar sobre ella vuelve a abrirse y al salir se pliega", [72, 252, 72], pasos)
    pasos = []
    pg.mouse.move(36, 200, steps=3); quieto(pg); pg.click("#menu-actividades", position={"x": 36, "y": 20}); quieto(pg); pasos.append(pg.evaluate(ancho))
    pg.mouse.move(40, 420, steps=4); quieto(pg); pasos.append(pg.evaluate(ancho))
    tapa = pg.evaluate("(() => { const r = document.querySelector('#tituloVista').getBoundingClientRect(); return document.elementFromPoint(r.left + 4, r.top + 12).id; })()")
    pg.mouse.move(500, 420, steps=3); pg.mouse.move(40, 420, steps=3); quieto(pg); pasos.append(pg.evaluate(ancho))
    caso("P-02b", "El cursor pulsa el icono y se queda encima: la barra sigue plegada y no tapa el título hasta que el cursor sale y regresa", ([72, 72, 252], "tituloVista"), (pasos, tapa))
    lejos(pg); quieto(pg)
    pg.keyboard.press("Tab"); pg.focus("#menu-renovaciones"); quieto(pg); antes = pg.evaluate(ancho)
    pg.keyboard.press("Enter"); quieto(pg)
    caso("P-02c", "Con el teclado, elegir una sección lleva el foco a su título y la barra no se queda abierta; al volver al menú se abre", (252, "#tituloVista", "Renovaciones y alertas", 72, 252),
         (antes, activo(pg), pg.inner_text("#tituloVista").split("\n")[0].strip(), pg.evaluate(ancho), (pg.focus("#menu-cuentas"), quieto(pg), pg.evaluate(ancho))[2]))
    pg.click("#btnFijar"); quieto(pg); pg.click("#menu-registros"); quieto(pg)
    fijo = pg.evaluate(ancho); lejos(pg); quieto(pg)
    caso("P-02d", "«Fijar el menú» no cambia: fijo, no se pliega al elegir una sección", (252, 252, "true"), (fijo, pg.evaluate(ancho), pg.get_attribute("#btnFijar", "aria-pressed")))


def p03(P):
    lugares = {}
    for ancho in (1366, 768, 390):
        pg = P.abrir("cuentas", ancho=ancho)
        a = rect(pg, "#btnNuevaCuenta"); ir(pg, "actividades"); b = rect(pg, "#btnRegistrarActividad")
        izquierda = pg.evaluate("document.querySelector('#v-actividades').getBoundingClientRect().left")
        lugares[ancho] = {"altura": abs(a[1] - b[1]) <= 0.5, "orilla": abs(a[2] - b[2]) <= 0.5 if ancho > 500 else abs(a[0] - b[0]) <= 0.5 and abs(a[0] - izquierda) <= 0.5}
    caso("P-03", "«Nueva cuenta» está en el mismo lugar que «Registrar actividad»: a la derecha en 1366 y en 768, y en el mismo renglón y orilla a 390", {a: {"altura": True, "orilla": True} for a in (1366, 768, 390)}, lugares)


def p01(P):
    """Pantalla de acceso en todos sus estados: índigo liso y contraste de cada texto."""
    import importlib.util
    spec = importlib.util.spec_from_file_location("abrir_local", RAIZ / "herramientas" / "abrir_local.py")
    abrir_local = importlib.util.module_from_spec(spec); spec.loader.exec_module(abrir_local)
    s = abrir_local.crear_servidor("local", 0)
    threading.Thread(target=s.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{s.server_address[1]}/"
    js = """() => { """ + JS_LUZ + """ const m = getComputedStyle(document.querySelector('.ac-marca')); const malos = [];
      for (const e of document.querySelectorAll('#acceso *')) { if (!e.offsetParent || ![...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()) || Number(getComputedStyle(e).opacity) === 0) continue; const k = contraste(e); if (k < 4.5) malos.push(`${e.textContent.trim().slice(0, 30)} ${k}`); }
      return [m.backgroundImage, m.backgroundColor, malos, document.querySelector('#acceso').dataset.estado || 'abriendo']; }"""
    no_carga = lambda ruta: lambda c: c.route(ruta, lambda x: x.abort())
    try:
        with tempfile.TemporaryDirectory(prefix="comercial_entrar_") as tmp, ServidorLocal(E.copia_prueba(Path(tmp) / "pagina")) as con_sesion:
            r, estados = {}, set()
            for tema in ("light", "dark"):
                for ancho in (1366, 390):
                    hechas = [("sinrol", P.abrir(ancho=ancho, tema=tema, consulta="?persona=sinrol", listo="sinrol", url=base)),
                              ("inactividad", P.abrir("cuentas", ancho=ancho, tema=tema, consulta="?inactividad=4", listo="inactividad"))]
                    for nombre, donde, preparar, listo in (("error", P.url, no_carga("**/esquema/listas.json"), "body[data-listo='error']"), ("abriendo", P.url, no_carga("**/src/app.js"), "#accesoCaja h1"),
                                                           ("entrar", con_sesion, E.sin_internet, "body[data-listo='sesion']")):
                        c = P.nav.new_context(viewport={"width": ancho, "height": 768}); P.abiertos.append(c)
                        c.add_init_script(f"try {{ localStorage.setItem('sistemaComercialERA.tema', '{tema}'); }} catch {{}}"); preparar(c)
                        pg = c.new_page(); pg.goto(donde + "index.html"); pg.wait_for_selector(listo, state="attached")
                        if nombre == "abriendo":
                            pg.evaluate("t => { document.documentElement.dataset.bsTheme = t; }", tema)
                        hechas.append((nombre, pg))
                    for nombre, pg in hechas:
                        fondo, color, malos, estado = pg.evaluate(js)
                        estados.add(estado)
                        if (fondo, color, malos) != ("none", "rgb(20, 13, 86)", []):
                            r[f"{nombre}-{tema}-{ancho}"] = (fondo, color, malos)
            caso("P-01", "Pantalla de acceso en índigo liso, sin resplandor, y todos sus textos con 4.5 a 1 o más: abriendo, entrar, error, sin rol y sesión cerrada, en claro y en oscuro, a 1366 y a 390",
                 ({}, {"abriendo", "entrar", "error", "sinrol", "inactividad"}), (r, estados))
    finally:
        s.shutdown(); s.server_close()


def parte_mejoras(P):
    for f in (cm01, cm02_03, cm05_06, cm07_08):
        bloque(f.__name__, f, P); P.cerrar()


def parte_mejoras2(P):
    for f in (cm09_11, cm12_20, cm21_p02, p03, p01):
        bloque(f.__name__, f, P); P.cerrar()


def parte_anchos(P):
    """Criterio 4, CM-04, CM-15 y CM-16: ocho secciones en nueve anchos, con los desplegables abiertos."""
    def correr(P):
        celdas, desborde, franja, reporte = {}, {}, {}, {}
        for ancho in (390, 768, 1024, 1101, 1141, 1281, 1366, 1440, 1920):
            pg = P.abrir(ancho=ancho, reducido=True)
            for v in E.VISTAS:
                ir(pg, v)
                pg.evaluate("for (const d of document.querySelectorAll('.view:not([hidden]) details')) d.open = true")
                m = pg.evaluate(JS_FUERA_DE_CELDA)
                if m:
                    celdas[f"{v}-{ancho}"] = m
                s = pg.evaluate("document.documentElement.scrollWidth - innerWidth")
                if s > 0:
                    desborde[f"{v}-{ancho}"] = s
                if v in CON_CIFRAS and ancho in (1366, 1440, 1920):
                    franja[f"{v}-{ancho}"] = round(pg.eval_on_selector("#filtros", "e => e.getBoundingClientRect().height"))
                if v == "reporte":
                    reporte[ancho] = pg.evaluate("(() => { const t = document.querySelector('#repPasos'), c = t.parentElement; return [Math.round(t.getBoundingClientRect().width) >= 840 || innerWidth > 1100, c.scrollWidth > c.clientWidth + 1]; })()")
            P.cerrar()
        caso("CM-04", "Próximos pasos del reporte: ningún texto pasa de su celda a 768, 1024, 1101 y 1141; donde no caben 840 píxeles la tabla se desplaza dentro de su caja y en el teléfono, que es una lista, no se desplaza (Z25)", ({}, True),
             ({k: v for k, v in celdas.items() if k.startswith("reporte")}, reporte[768][1] and not reporte[390][1] and not reporte[1366][1]))
        caso("CM-15", "La franja de filtros mide 61 píxeles en las siete vistas a 1366, 1440 y 1920 (una sola línea desde la 1.5.0; antes, 85)", {61}, set(franja.values()))
        caso("CM-16", "Actividades a 390: ningún texto pasa de su celda", {}, {k: v for k, v in celdas.items() if k == "actividades-390"})
        caso("C-04", "Criterio 4: ocho secciones en nueve anchos, con los desplegables abiertos, sin textos fuera de su celda ni desplazamiento a lo ancho", ({}, {}), (celdas, desborde))
    bloque("anchos", correr, P)


# ---------- Mapa de movimiento ----------
def mapa(P, red):
    """MV-01 a MV-13, con movimiento normal (red=False) o reducido. Cada caso comprueba una sola transición, su tipo, su duración, su curva
    y lo que pide su renglón."""
    s = "-reducido" if red else ""
    F, C = esperado("fundido", red), esperado("compartido", red)
    Z = lambda zona, rumbo=None: esperado("fundido", red, zona, rumbo)  # sólo la zona que cambia, y hacia dónde; F es la página
    S = lambda rumbo: Z("#principal", rumbo)  # de una sección a otra: la que está más abajo en el menú llega de abajo

    def rev(clave, texto, r, tipo, que=None, da=None):
        ok = [tipo], que, 0
        caso(f"{clave}{s}", texto, ok, (r["resumen"], da, r["restos"]))

    pg = P.abrir(reducido=red)
    # MV-10: la primera transición de la página, de «Leyendo los datos» al tablero
    prim = pg.evaluate("window.__mov.transiciones")
    from grabadora_movimiento import resumen
    caso(f"MV-10{s}", "Termina la primera lectura: el aviso se funde con los datos y la página queda lista después de pintar", ([F], True, "v-tablero", "cargando"),
         ([resumen(t) for t in prim], "Leyendo los datos" in prim[0]["antes"]["texto"], prim[0]["despues"]["vista"], prim[0]["despues"]["listo"]))

    # MV-01: menú
    res, pie = [], []
    for v in ("oportunidades", "cuentas", "actividades", "renovaciones", "registro", "registros", "reporte", "tablero"):
        pg.evaluate("scrollTo(0, 400)")
        r = mover(pg, lambda: pg.click(f"#menu-{v}")); lejos(pg)
        res += r["resumen"]; pie.append((r["n"], r["vivas"][0]["despues"]["vista"] == f"v-{v}", pg.evaluate("scrollY"), activo(pg), r["restos"]))
    caso(f"MV-01{s}", "Cada sección del menú: un solo cambio, que llega de abajo si la sección está más abajo y de arriba si está más arriba; desplazamiento en 0 y foco en el contenido", ([S("baja")] * 7 + [S("sube")], {(1, True, 0, "#principal", 0)}), (res, set(pie)))

    # MV-02: enlaces a otra sección, también con la ficha abierta
    res, hechos = [], []

    def enlace(nombre, hacer, destino):
        r = mover(pg, hacer); res.extend(r["resumen"])
        hechos.append((nombre, r["n"], pg.evaluate("document.querySelector('.view:not([hidden])')?.id"), abierta(pg)) if (r["n"], pg.evaluate("document.querySelector('.view:not([hidden])')?.id"), abierta(pg)) != (1, destino, False) else None)
    enlace("todos los pasos", lambda: pg.locator("#t-proximos .tarjeta-pie .lnk").click(), "v-renovaciones")
    ir(pg, "tablero"); enlace("por completar", lambda: pg.locator("#avisoCompletar .btn").first.click(), "v-registros")
    ir(pg, "oportunidades"); pg.click("#sub-tablero"); quieto(pg); enlace("ver en registros", lambda: pg.locator("[data-ver-registros]").first.click(), "v-registros")
    pg.click("#btnQuitar"); quieto(pg); pg.select_option("#selCompletar", ""); quieto(pg)
    ir(pg, "cuentas"); enlace("nueva cuenta", lambda: pg.click("#btnNuevaCuenta"), "v-registro")
    ir(pg, "actividades"); enlace("registrar actividad", lambda: pg.click("#btnRegistrarActividad"), "v-registro")
    ir(pg, "registros"); pg.locator("#tabla tbody .row-link").first.click(); quieto(pg); enlace("editar desde la ficha", lambda: pg.click("#drCuerpo button:has-text('Editar')"), "v-registro")
    pg.select_option("#selRol", "demo-oid-consulta"); esperar_listo(pg); quieto(pg)
    pg.evaluate("location.hash = 'vista=registro'"); pg.wait_for_selector("#btnIrTablero"); quieto(pg); enlace("ir al tablero", lambda: pg.click("#btnIrTablero"), "v-tablero")
    pg.select_option("#selRol", "demo-oid-registra"); esperar_listo(pg); quieto(pg)
    caso(f"MV-02{s}", "Siete enlaces a otra sección: el mismo cambio que con el menú o, desde una ficha, un fundido de la página; una sola transición y la ficha cerrada", ([S("baja")] * 5 + [F, S("sube")], []), (res, [h for h in hechos if h]))
    ir(pg, "registros"); pg.select_option("#selLista", "Oportunidades"); quieto(pg); pg.locator("#tabla tbody .row-link").first.click(); quieto(pg); pg.click("#drCuerpo button:has-text('Editar')"); quieto(pg)
    r = mover(pg, lambda: pg.click(".form-pie button:has-text('Cancelar')"))
    rev("MV-02-cancelar", "«Cancelar» regresa a Registros y abre la ficha en una sola transición", r, F, (1, "v-registros", True), (r["n"], r["vivas"][0]["despues"]["vista"], abierta(pg)))
    cerrar(pg)

    # MV-03: filtros
    ir(pg, "tablero"); res, pie = [], []
    for f in ("responsable", "pais", "relacion", "tipo", "etapa"):
        pg.focus(f"select[data-f='{f}']")
        r = mover(pg, lambda: pg.select_option(f"select[data-f='{f}']", index=1)); res += r["resumen"]; pie.append((r["n"], pg.evaluate("document.activeElement.dataset.f") == f))
        r = mover(pg, lambda: pg.click("#btnQuitar")); res += r["resumen"]; pie.append((r["n"], pg.evaluate("document.activeElement.dataset.f") == "responsable"))
    caso(f"MV-03a{s}", "Cambiar cada filtro y quitarlo: un fundido de la zona del tablero y el foco en un filtro", ([Z("#v-tablero .zona")] * 10, {(1, True)}), (res, set(pie)))
    # Los desplegables no ofrecen opciones que dejen la vista sin elementos: a ese estado se llega con una dirección compartida o porque los
    # datos cambiaron. Se toma un país, la primera etapa que deja de ofrecerse con él, y se agrega otra vez para poder elegirla
    texto = "«Ningún elemento cumple estos filtros» entra con el mismo fundido, en todo el contenido, y se quita con otro; el foco queda en un filtro"
    opciones = lambda f: pg.eval_on_selector_all(f"select[data-f='{f}'] option", "L => L.map(o => o.value).filter(Boolean)")
    etapas, falta = opciones("etapa"), None
    for pais in opciones("pais"):
        pg.select_option("select[data-f='pais']", pais); quieto(pg)
        falta = next((e for e in etapas if e not in opciones("etapa")), None)
        if falta:
            break
    if falta:
        pg.eval_on_selector("select[data-f='etapa']", "(s, e) => s.add(new Option(e, e))", falta); pg.focus("select[data-f='etapa']")
        en = lambda: (pg.locator("#vacio").is_visible(), pg.evaluate("document.activeElement.dataset.f"))
        r1 = mover(pg, lambda: pg.select_option("select[data-f='etapa']", falta)); con = en()
        r2 = mover(pg, lambda: pg.click("#btnQuitarVacio"))
        caso(f"MV-03b{s}", texto, ([Z("#principal")] * 2, (True, "etapa"), (False, "responsable")), (r1["resumen"] + r2["resumen"], con, en()))
    else:
        caso(f"MV-03b{s}", texto, "un país y una etapa sin elementos en común", "los datos de la demostración no tienen ninguno: no se pudo probar")
    ir(pg, "registros"); pg.select_option("select[data-f='etapa']", index=1); quieto(pg); pg.fill("#buscaRegistros", "zzz"); quieto(pg)
    r = mover(pg, lambda: pg.click("#btnQuitarDesdeVacio"))
    rev("MV-03c", "«Quitar los filtros» desde la tabla vacía de Registros", r, Z("#v-registros .zona"), "", pg.input_value("select[data-f='etapa']"))
    pg.fill("#buscaRegistros", ""); quieto(pg)

    # MV-04: barras que filtran, con el cursor y con el teclado
    res, pie = [], []
    ir(pg, "tablero")
    for g, t in (("embudo", "#t-embudo"), ("actividad", "#t-actividad")):
        pg.locator(f"#g-{g} path[j='0']").scroll_into_view_if_needed(); quieto(pg); y = rect(pg, t)[1]
        r = mover(pg, lambda: pg.locator(f"#g-{g} path[j='0']").click()); res += r["resumen"]; pie.append((r["n"], abs(rect(pg, t)[1] - y) <= 1)); pg.click("#btnQuitar"); lejos(pg); quieto(pg)
        pg.eval_on_selector(f"#d-{g}", "t => { t.closest('details').open = true; }"); pg.focus(f"#d-{g} tr:nth-child(1) .fila-grafica"); y = rect(pg, t)[1]
        r = mover(pg, lambda: pg.keyboard.press("Enter")); res += r["resumen"]; pie.append((r["n"], abs(rect(pg, t)[1] - y) <= 1)); pg.click("#btnQuitar"); quieto(pg)
    ir(pg, "oportunidades"); pg.click("#sub-embudo"); quieto(pg)
    for g in ("e-conteo", "e-valor"):
        t = f".tarjeta-sc:has(#{g})"; y = rect(pg, t)[1]
        r = mover(pg, lambda: pg.click(f"#{g} .bar-row[data-k='Negociación']")); res += r["resumen"]; pie.append((r["n"], abs(rect(pg, t)[1] - y) <= 1)); pg.click("#btnQuitar"); quieto(pg)
    caso(f"MV-04{s}", "Las seis gráficas y tablas que filtran: un fundido de su zona (en Oportunidades, sólo la tabla) y la tarjeta pulsada no se mueve de la ventana", ([Z("#v-tablero .zona")] * 4 + [Z("#opTabla")] * 2, {(1, True)}), (res, set(pie)))

    # MV-05 a MV-08: el mismo lugar con otra forma, otro plazo, otra lista u otro tipo
    r = mover(pg, lambda: pg.click("#sub-tablero")); f1 = activo(pg); r2 = mover(pg, lambda: pg.click("#sub-embudo"))
    caso(f"MV-05{s}", "Cambiar de pestaña en Oportunidades: un fundido de lo que está debajo y el foco en la pestaña pulsada", ([Z("#opCuerpo")] * 2, 2, "#sub-tablero", "#sub-embudo"), (r["resumen"] + r2["resumen"], r["n"] + r2["n"], f1, activo(pg)))
    ir(pg, "renovaciones"); n = int(pg.get_attribute("#ren .ren-b[data-b='mas90']", "data-n"))
    r = mover(pg, lambda: pg.click("#ren .ren-b[data-b='mas90']")); n1 = filas(pg, "#renTabla"); pg.locator("#btnTodosPlazos").scroll_into_view_if_needed(); quieto(pg)
    # «Ver todos los plazos» está al final de la lista. Si con ella los plazos quedaron arriba de la ventana, la página regresa a ellos y se funde completa (Z35)
    arriba = pg.evaluate("document.querySelector('#ren').getBoundingClientRect().bottom <= document.querySelector('.sc-cabecera').getBoundingClientRect().bottom")
    r2 = mover(pg, lambda: pg.click("#btnTodosPlazos")); y = rect(pg, "#ren"); vuelve = y[1] >= rect(pg, ".sc-cabecera")[3] and y[3] <= 768
    caso(f"MV-06{s}", "Elegir un plazo funde sólo la zona, con los renglones del número de la tarjeta; «Ver todos los plazos» los muestra todos en otro fundido y deja los plazos a la vista", ([Z("#v-renovaciones .zona"), F if arriba else Z("#v-renovaciones .zona")], 2, n, True, True), (r["resumen"] + r2["resumen"], r["n"] + r2["n"], n1, filas(pg, "#renTabla") > n, vuelve))
    ir(pg, "registros"); res, pie = [], []
    for sel, val in (("#selLista", "Contratos"), ("#selCompletar", "1"), ("#selCompletar", ""), ("#selLista", "Oportunidades")):
        pg.focus(sel); r = mover(pg, lambda: pg.select_option(sel, val)); res += r["resumen"]; pie.append((r["n"], activo(pg) == sel))
    caso(f"MV-07{s}", "Cambiar la lista y «Completar datos»: un fundido de la tabla y el foco en el desplegable", ([Z("#v-registros .zona")] * 4, {(1, True)}), (res, set(pie)))
    ir(pg, "actividades"); a = filas(pg, "#tablaActividades"); pg.focus("#filtroTipoActividad"); r = mover(pg, lambda: pg.select_option("#filtroTipoActividad", index=1))
    rev("MV-08", "Cambiar el tipo de actividad: un fundido de la tabla, menos renglones y el foco en el desplegable", r, Z("#v-actividades .zona"), (1, True, "#filtroTipoActividad"), (r["n"], filas(pg, "#tablaActividades") < a, activo(pg)))
    pg.select_option("#filtroTipoActividad", ""); quieto(pg)

    # MV-09: los pasos del registro; el acuse llega en un solo fundido con los datos ya releídos
    alta(pg); pg.click(".form-tipos [data-tipo='Contratos']"); quieto(pg); r1 = mover(pg, lambda: pg.click(".form-tipos [data-tipo='Cuentas']")); f = [activo(pg)]
    llenar_cuenta(pg, f"Cuenta del mapa{s}")
    r2 = mover(pg, lambda: pg.click("#btnRevisar")); f.append(activo(pg)); r3 = mover(pg, lambda: pg.click("#btnVolverEditar")); f.append(activo(pg)); r4 = mover(pg, lambda: pg.click("#btnRevisar"))
    r5 = mover(pg, lambda: (pg.click("#btnConfirmar"), pg.wait_for_selector("#acuse"), esperar_listo(pg))); f.append(activo(pg)); t = r5["vivas"][0]
    caso(f"MV-09a{s}", "Tipo, confirmación, volver a editar y acuse: un cambio del formulario cada uno, que avanza, regresa o se queda, y el foco en su control", ([Z("#zonaRegistro", x) for x in (None, "sigue", "regresa", "sigue", "queda")], 5, ["btn:Cuentas", "#btnConfirmar", "#btnRevisar", "#btnOtro"]),
         (r1["resumen"] + r2["resumen"] + r3["resumen"] + r4["resumen"] + r5["resumen"], sum(x["n"] for x in (r1, r2, r3, r4, r5)), f))
    caso(f"MV-09b{s}", "El fundido del acuse sale de la confirmación y llega al acuse (no de una imagen igual a la otra)", (True, True), ("Guardando…" in t["antes"]["texto"] and "Registro guardado" not in t["antes"]["texto"], "Registro guardado" in t["despues"]["texto"]))
    # Rechazo: alguien más cambió el registro (conflicto de versión)
    pg.click("#btnVerFicha"); quieto(pg); ident = pg.get_attribute("#acuse", "data-id"); pg.click("#drCuerpo button:has-text('Editar cuenta')"); quieto(pg)
    pg.fill("#f-Title", f"Cuenta del mapa{s} dos"); pg.click("#btnRevisar"); quieto(pg)
    pg.evaluate("""async id => { const L = window.sistemaComercialDemo.exportarListas(), c = L.Cuentas.find(x => String(x.id) === String(id)); const r = await window.sistemaComercialDemo.flujo('RC_Guardar', { lista: 'Cuentas', accion: 'actualizar', id: Number(id), etag: String(c.version).split('.')[0], campos: { GrupoEmpresarial: 'Cambio de otra sesión' } }); if (r.estado !== 200) throw new Error(JSON.stringify(r)); }""", ident)
    r = mover(pg, lambda: (pg.click("#btnConfirmar"), pg.wait_for_selector("#errorFlujo")))
    rev("MV-09c", "Si el sistema rechaza el cambio, se regresa al formulario con un fundido, el motivo a la vista y el foco en el control que lo resuelve", r, Z("#zonaRegistro", "regresa"), (1, True, True),
        (r["n"], "Conflicto de versión" in pg.inner_text("#errorFlujo"), activo(pg) == "#btnVersionVigente"))
    alta(pg); llenar_cuenta(pg, f"Cuenta del mapa{s} tres"); revisar(pg); confirmar(pg); r = mover(pg, lambda: pg.click("#btnOtro")); f = [activo(pg)]
    pg.select_option("#selRol", "demo-oid-administra"); esperar_listo(pg); quieto(pg); pg.click(".form-tipos [data-tipo='CatalogoEtapas']"); quieto(pg); pg.focus("#selCatalogo")
    r2 = mover(pg, lambda: pg.select_option("#selCatalogo", index=2)); f.append(activo(pg)); pg.select_option("#selRol", "demo-oid-registra"); esperar_listo(pg); quieto(pg)
    caso(f"MV-09d{s}", "«Registrar otra» y el elemento del catálogo: un fundido del formulario cada uno; el foco va al primer campo y se queda en el desplegable", ([Z("#zonaRegistro", "regresa"), Z("#zonaRegistro")], 2, ["#f-Title", "#selCatalogo"]), (r["resumen"] + r2["resumen"], r["n"] + r2["n"], f))

    # MV-11 a MV-13
    ir(pg, "cuentas"); alturas = [rect(pg, "#v-cuentas")[1]]
    r = mover(pg, lambda: (pg.evaluate("document.body.dataset.listo = 'esperando'"), pg.click("#btnActualizar"), pg.wait_for_selector("#actualizando:not([hidden])"), alturas.append(rect(pg, "#v-cuentas")[1]), esperar_listo(pg)))
    alturas.append(rect(pg, "#v-cuentas")[1])
    rev("MV-11", "«Actualizar»: un fundido cuando los datos ya están leídos; la barra de lectura se quita en él y nunca mueve el contenido", r, Z("#v-cuentas .zona"), (1, "v-cuentas", False, 1),
        (r["n"], r["vivas"][0]["despues"]["vista"], pg.locator("#actualizando").is_visible(), len(set(alturas))))
    ir(pg, "tablero"); r = mover(pg, lambda: pg.click("#btnTema")); r2 = mover(pg, lambda: pg.click("#btnTema")); lejos(pg)
    caso(f"MV-12{s}", "Cambiar de tema y regresar: una transición cada vez, del tema viejo al nuevo", ([F, F], 2, [("light", "dark"), ("dark", "light")]),
         (r["resumen"] + r2["resumen"], r["n"] + r2["n"], [(x["vivas"][0]["antes"]["tema"], x["vivas"][0]["despues"]["tema"]) for x in (r, r2)]))
    r = mover(pg, lambda: pg.click("#btnFijar")); m = pg.evaluate("getComputedStyle(document.querySelector('.sc-cuerpo')).marginLeft"); r2 = mover(pg, lambda: pg.click("#btnFijar")); lejos(pg)
    caso(f"MV-13{s}", "Fijar y plegar el menú: sin transición, y nada anima ancho ni margen", ([], 0, "252px", []), (r["resumen"] + r2["resumen"], r["n"] + r2["n"], m, [c for c in r["css"] + r2["css"] if c["propiedad"] in ("width", "margin-left")]))

    P.cerrar()


def mapa_fichas(P, red):
    """MV-14 a MV-22: lo que abre y cierra fichas, con movimiento normal o reducido."""
    s = "-reducido" if red else ""
    F, C = esperado("fundido", red), esperado("compartido", red)
    pg = P.abrir(reducido=red)

    # MV-14: de una ficha a otra
    pg.click("#kpis .kpi[data-kpi='abiertas']"); quieto(pg); p0 = rect(pg, "#drawer")
    r = mover(pg, lambda: pg.locator("#drCuerpo .row-link").first.click()); p1 = rect(pg, "#drawer"); r2 = mover(pg, lambda: pg.locator("#drCuerpo .ficha .lnk").first.click())
    caso(f"MV-14{s}", "De una ficha a otra: un fundido, el panel no se mueve y el velo no parpadea", ([esperado("fundido", red, rumbo="otra")] * 2, 2, True, [], "1"),
         (r["resumen"] + r2["resumen"], r["n"] + r2["n"], p0 == p1 == rect(pg, "#drawer"), [c for c in r["css"] + r2["css"] if "scrim" in c["de"]], estilo(pg, "#scrim", "opacity")[0]))
    cerrar(pg)

    # MV-15: fichas cuyo título no está escrito en lo que se pulsó
    res, n = [], 0
    for g, j in (("semaforo", 1), ("cartera", 0), ("concentracion", 0), ("renovaciones", 1), ("vencidos", 0)):
        pg.locator(f"#g-{g}").scroll_into_view_if_needed(); quieto(pg); x, y = pg.evaluate(JS_PUNTO, [f"#g-{g}", j])
        for h in (lambda: pg.mouse.click(x, y), lambda: pg.keyboard.press("Escape")):
            r = mover(pg, h); res += r["resumen"]; n += r["n"]
        lejos(pg)
    ir(pg, "cuentas")
    for h in (lambda: pg.locator(".acc-opp").first.click(), lambda: pg.click("#drCerrar")):
        r = mover(pg, h); res += r["resumen"]; n += r["n"]
    alta(pg); llenar_cuenta(pg, f"Cuenta con ficha{s}"); revisar(pg); pg.click("#btnConfirmar"); pg.wait_for_selector("#acuse"); esperar_listo(pg); quieto(pg); titulos = []
    for h in (lambda: pg.click("#btnVerFicha"), lambda: pg.keyboard.press("Escape")):
        r = mover(pg, h); res += r["resumen"]; n += r["n"]; titulos.append(pg.inner_text("#drTitulo") if abierta(pg) else activo(pg))
    caso(f"MV-15{s}", "Sectores, barras, renglones y «Ver la ficha», cuyo texto no es el título: abren y cierran con fundido, sin elemento compartido", ([F] * 14, 14, [f"Cuenta con ficha{s}", "#btnVerFicha"]), (res, n, titulos))

    # MV-16 a MV-22: elemento compartido, de ida y de regreso
    def viaje(clave, texto, vista, origenes, preparar=None, que=C):
        ir(pg, vista)
        if preparar:
            preparar()
        malos, hechos = {}, 0
        for o in origenes:
            for como, hacer_cierre in ((o, "tecla"),):
                loc = pg.locator(como).first
                loc.scroll_into_view_if_needed(); quieto(pg)
                ida = mover(pg, lambda: loc.click()); foco_dentro = activo(pg)
                vuelta = mover(pg, lambda: pg.keyboard.press("Escape"))
                hechos += 1
                a, b = (ida["vivas"] or [{}])[0], (vuelta["vivas"] or [{}])[0]
                txt = lambda t: (t.get("origen") or [[None]])[0][0] == (t.get("destino") or [[0]])[0][0] and bool((t.get("origen") or [[None]])[0][0]) if que == C else (t.get("origen"), t.get("destino")) == ([], [])
                regreso = loc.evaluate("(e) => document.activeElement === e")
                da = (ida["resumen"], vuelta["resumen"], ida["n"], vuelta["n"], txt(a), txt(b), foco_dentro, regreso, ida["restos"] + vuelta["restos"])
                if da != ([que], [que], 1, 1, True, True, "#drCerrar", True, 0):
                    malos[o] = da
        caso(f"{clave}{s}", texto, ({}, len(origenes)), (malos, hechos))
    viaje("MV-16", "Las seis cifras viajan al total de la ficha y regresan: el mismo texto y el foco otra vez en la cifra", "tablero", [f"#kpis .kpi[data-kpi='{k}']" for k in KPIS])
    ir(pg, "tablero")
    metas = [f"#t-meta .meta-c:is({k}) .num-link" for k in ("[data-meta='asegurado']", "[data-meta='potencial']", "[data-meta='excedente'],[data-meta='faltante']")]
    grupos = [f"#pipelineGrupos tr[data-tipo-cliente='{k}'] td:nth-child({c}) .num-link" for k in ("actuales", "prospectos", "total") for c in (2, 3)]
    resumenes = ["#resTipos tfoot .num-link", "#resVencidos tfoot .num-link", "#resTipos tbody .num-link"]
    viaje("MV-17a", "Doce números del tablero (meta, pipeline por tipo de cliente y resumen) viajan al total y regresan", "tablero", metas + grupos + resumenes)
    viaje("MV-17b", "Los números del pie del embudo viajan al total y regresan", "oportunidades", [f"#e-tabla tfoot tr[data-grupo='{g}'] td:nth-child({c}) .num-link" for g, c in (("abiertas", 2), ("abiertas", 4), ("abiertas", 5), ("cerradas", 2), ("total", 4), ("cartera", 2), ("cartera", 4))])
    viaje("MV-18", "La tarjeta por etapa abre y cierra su ficha con un fundido: su nombre pasa de dos renglones a uno y en el camino se leería doble (Z12)", "oportunidades", [".col:nth-child(1) .tcard:nth-child(1)", ".col:nth-child(3) .tcard:nth-child(2)"], lambda: (pg.click("#sub-tablero"), quieto(pg)), F)
    viaje("MV-19", "El nombre de la cuenta viaja al título de la ficha y regresa", "cuentas", ["#cuentas .acc:nth-child(1) .acc-h .lnk", "#cuentas .acc:nth-child(4) .acc-h .lnk"])
    viaje("MV-20a", "El nombre del próximo paso del tablero viaja al título y regresa", "tablero", ["#r-agenda .ag:nth-child(1)", "#r-agenda .ag:nth-child(3)"])
    viaje("MV-20b", "El nombre del próximo paso de Renovaciones viaja al título y regresa", "renovaciones", ["#agenda .ag:nth-child(1)", "#agenda .ag:nth-child(4)"])
    for lista in ("Oportunidades", "Cuentas", "Actividades", "Contratos", "Contactos"):
        viaje(f"MV-21-{lista}", f"Registros, {lista}: el nombre del renglón viaja al título de la ficha y regresa al identificador", "registros", ["#tabla tbody tr:nth-child(2) .row-link"], lambda: (pg.select_option("#selLista", lista), quieto(pg)))
    viaje("MV-22a", "Tabla de actividades: el nombre viaja al título y regresa", "actividades", ["#tablaActividades tbody tr:nth-child(1) .row-link"])
    viaje("MV-22b", "Renovaciones: la tabla y las alertas de hoy viajan al título y regresan", "renovaciones", ["#renTabla tbody tr:nth-child(1) .row-link", "#alertasVencidos li:nth-child(1) .lnk", "#cambiosEtapa li:nth-child(1) .lnk"])
    P.cerrar()


def velos(P, red):
    """MV-31 a MV-33: los tres velos."""
    s, ms = ("-reducido", 100) if red else ("", 200)
    dato = lambda pg, sel: estilo(pg, sel, "opacity", "pointer-events", "backdrop-filter")
    pg = P.abrir(reducido=red)
    r = mover(pg, lambda: pg.click("#kpis .kpi")); con = dato(pg, "#scrim"); a = pg.get_attribute("#scrim", "aria-hidden")
    r2 = mover(pg, lambda: pg.mouse.click(300, 600)); sin = dato(pg, "#scrim")
    css = lambda r, q: {(c["propiedad"], c["ms"], c["curva"]) for c in r["css"] if q in c["de"]}
    caso(f"MV-31{s}", "Velo de la ficha: opacidad de 0 a 1, radio fijo de 8 píxeles; al tocar afuera vuelve a 0 y deja pasar clics", (("1", "auto", "blur(8px)"), "false", ("0", "none", "blur(8px)"), {("opacity", ms, SUAVE)}, {("opacity", ms, SUAVE)}, False),
         (con, a, sin, css(r, "#scrim"), css(r2, "#scrim"), abierta(pg)))
    pg = P.abrir("cuentas", reducido=red, consulta="?inactividad=5")
    pg.evaluate("window.__mov.limpiar()"); pg.wait_for_selector("body[data-aviso-inactividad='1']", state="attached"); r = pg.evaluate("window.__mov.quieto()"); con = dato(pg, "#avisoVelo"); foco = activo(pg)
    r2 = mover(pg, lambda: pg.click("#btnSeguir")); sin = dato(pg, "#avisoVelo")
    pg.locator("#cuentas .acc-h .lnk").first.click(); quieto(pg)
    nombre = pg.inner_text("#drTitulo")
    pg.evaluate("window.__mov.limpiar()"); esperar_listo(pg, "inactividad"); fin = pg.evaluate("window.__mov.quieto()")
    queda = pg.evaluate("""n => ({ velos: ['#velo', '#scrim', '#avisoVelo'].map(x => getComputedStyle(document.querySelector(x)).opacity), datos: document.documentElement.innerHTML.includes(n),
      restos: [...document.querySelectorAll('#drCuerpo, #drTitulo, #drSub, #filtros select, #conteo, #menu, .view, [data-hora]')].filter(e => e.childNodes.length).map(e => e.id || e.className) })""", nombre)
    caso(f"MV-32a{s}", "Velo del aviso de inactividad: igual que el de la ficha; «Seguir trabajando» lo quita", (("1", "auto", "blur(8px)"), "#btnSeguir", {("opacity", ms, SUAVE)}, ("0", "none", "blur(8px)"), {("opacity", ms, SUAVE)}), (con, foco, css({"css": r["css"]}, "#avisoVelo"), sin, css(r2, "#avisoVelo")))
    caso(f"MV-32b{s}", "Al cerrarse la sesión no queda ningún velo ni datos en la página (tampoco en la ficha que estaba abierta), y los datos se borran sin transición", ({"velos": ["0", "0", "0"], "datos": False, "restos": []}, 0), (queda, len(fin["transiciones"])))
    pg = P.abrir("cuentas", ancho=390, alto=844, reducido=red)
    r = mover(pg, lambda: pg.click("#btnMenu")); con = dato(pg, "#velo"); dentro = rect(pg, "#lateral")[0]; lat = css(r, "#lateral")
    mover(pg, lambda: pg.mouse.click(375, 600)); fuera, sin = rect(pg, "#lateral")[2] <= 0, dato(pg, "#velo")
    pg.click("#btnMenu"); quieto(pg); r3 = mover(pg, lambda: pg.keyboard.press("Escape")); esc = rect(pg, "#lateral")[2] <= 0
    pg.click("#btnMenu"); quieto(pg); r4 = mover(pg, lambda: pg.click("#menu-actividades")); elegir = rect(pg, "#lateral")[2] <= 0
    caso(f"MV-33{s}", "Velo del menú en el teléfono: igual; se cierra al tocar afuera, con Escape y al elegir una sección. El menú se desliza sólo con transformación, también al elegir, y al terminar se oculta de golpe (visibility, sin duración): la sección cambia en su zona y no lo funde (Z10)",
         (("1", "auto", "blur(8px)"), 0, set() if red else {("transform", 200, SUAVE)}, True, ("0", "none", "blur(8px)"), True, True, [esperado("fundido", red, "#principal", "baja")], set() if red else {("transform", 200, SUAVE), ("visibility", 0, "ease")}), (con, dentro, lat, fuera, sin, esc, elegir, r4["resumen"], css(r4, "#lateral")))
    P.cerrar()


# ---------- Ampliación ----------
JS_MARCAS = """g => [...document.querySelectorAll(g + ' .era-marca')].map(m => { const r = m.getBoundingClientRect(); return { j: m.getAttribute('j') ?? m.closest('.bar-row')?.dataset.k, w: r.width, h: r.height, op: Number(getComputedStyle(m).opacity), ampliada: m.classList.contains('era-ampliado') }; })"""


def ampliacion(P, red):
    s = "-reducido" if red else ""
    curvas_ida = set() if red else {("transform", 250, ENTRAR), ("opacity", 250, SUAVE)}
    curvas_vuelta = set() if red else {("transform", 250, SALIR), ("opacity", 250, SUAVE)}
    pg = P.abrir(reducido=red)
    ancha = P.abrir(ancho=1920, alto=1000, reducido=red)
    media = P.abrir(ancho=1024, reducido=red)  # 1.5.0: las renovaciones ocupan todo el renglón y a 1366 ya son columnas; en filas se ven a 1024
    graficas = [("MV-23", pg, "embudo", "fila", 0), ("MV-24", pg, "cartera", "fila", 1), ("MV-25", media, "renovaciones", "fila", 1), ("MV-25-columnas", ancha, "renovaciones", "columna", 1),
                ("MV-26", pg, "vencidos", "fila", 0), ("MV-27", pg, "actividad", "fila", 1), ("MV-28", pg, "semaforo", "sector", 1), ("MV-29", pg, "concentracion", "sector", 1)]
    # Al abrir los datos, la tarjeta cambia de alto y ApexCharts redibuja un momento después: se espera a que termine antes de medir
    for p in (pg, ancha, media):
        p.evaluate("for (const d of document.querySelectorAll('details.datos-grafica')) d.open = true"); p.wait_for_timeout(700); quieto(p)
    for clave, p, g, forma, j in graficas:
        sel = f"#g-{g}"
        lejos(p); p.eval_on_selector(sel, "e => e.scrollIntoView({ block: 'center' })"); quieto(p)
        centro = lambda: p.evaluate(JS_CENTRO, sel) if forma == "sector" else None
        # Si ApexCharts redibujó la gráfica a media medición, las marcas medidas ya no están en la página: se mide otra vez. Si la
        # redibuja siempre (lo haría la ampliación misma), o si el dato cambia en una marca que sigue en la página, el caso falla.
        for _ in range(3):
            centros = [centro()]
            antes = p.evaluate(JS_MARCAS, sel)
            p.evaluate("g => { window.__medidas = [...document.querySelectorAll(g + ' .era-marca')]; }", sel)
            x, y = p.evaluate(JS_PUNTO, [sel, j])
            # Muestras en cada cuadro mientras la marca engruesa: el largo (el dato) no cambia nunca
            # Cada grabación guarda en su propia lista: con el equipo ocupado, la de la gráfica anterior sigue viva y anotaría aquí su marca
            p.evaluate("""([g, j]) => { const largos = window.__largos = []; const ms = [...document.querySelectorAll(`${g} .era-marca[j="${j}"]`)]; const paso = () => { largos.push(ms.map(m => { const r = m.getBoundingClientRect(); return [r.width, r.height, m.isConnected]; })); if (largos.length < 24) requestAnimationFrame(paso); }; requestAnimationFrame(paso); }""", [sel, j])
            ida = mover(p, lambda: p.mouse.move(x, y))
            p.wait_for_timeout(60)
            con = p.evaluate(JS_MARCAS, sel); largos = p.evaluate("window.__largos")
            centros.append(centro())
            if all(m[2] for paso in largos for m in paso) and p.evaluate("window.__medidas.every(m => m.isConnected)"):
                break
            lejos(p); quieto(p)
        vuelta = mover(p, lambda: lejos(p)); sin = p.evaluate(JS_MARCAS, sel)
        p.focus(f"#d-{g} tbody tr:nth-child({j + 1}) .fila-grafica"); quieto(p); foco = p.evaluate(JS_MARCAS, sel); centros.append(centro())
        p.evaluate("document.activeElement.blur()"); quieto(p); centros.append(centro())
        mias = [k for k, m in enumerate(antes) if m["j"] == str(j) and m["w"] > 0.5]
        dato, grueso = ("w", "h") if forma != "columna" else ("h", "w")
        eje = 0 if forma != "columna" else 1
        veces = {"fila": 1.2, "columna": 1.2, "sector": 1.0}[forma] if not red else 1.0
        razones = {round(con[k][grueso] / antes[k][grueso], 2) for k in mias}
        quietos = all(abs(paso[n][eje] - antes[k][dato]) < 0.6 for paso in largos for n, k in enumerate([i for i, m in enumerate(antes) if m["j"] == str(j)]) if k in mias) and all(abs(con[k][dato] - antes[k][dato]) < 0.6 for k in mias)
        if not quietos:
            quietos = {"antes": [(antes[k]["w"], antes[k]["h"]) for k in mias], "cuadros": [list(x) for x in dict.fromkeys(tuple(tuple(m) for m in paso) for paso in largos)]}  # para saber qué cambió
        frente = {m["op"] for m in con if m["j"] == str(j)}; demas = {round(m["op"], 2) for m in con if m["j"] != str(j)}
        css = {(c["propiedad"], c["ms"], c["curva"]) for c in ida["css"] if "era-marca" in c["de"]}
        css2 = {(c["propiedad"], c["ms"], c["curva"]) for c in vuelta["css"] if "era-marca" in c["de"]}
        if forma == "sector":  # escala 1: el sector no se transforma, sólo se atenúan los demás
            css, css2 = {c for c in css if c[0] != "transform"}, {c for c in css2 if c[0] != "transform"}
        ce, cv = ({c for c in q if forma != "sector" or c[0] != "transform"} for q in (curvas_ida, curvas_vuelta))
        caso(f"{clave}{s}", f"Ampliación de #g-{g} con el cursor y con el foco: el dato no cambia en ningún cuadro, la marca {'engruesa 1.2 veces' if veces > 1 else 'no crece'} y las demás bajan a 45 por ciento{'; el centro dice lo mismo que su renglón y después vuelve al total' if forma == 'gajo' else ''}",
             ({veces}, True, {1.0}, {0.45}, ce, cv, True, True, [centros[0], renglon(p, g, j), renglon(p, g, j), centros[0]] if forma == "sector" else [None] * 4),
             (razones, quietos, frente, demas, css, css2, {(m["op"], m["ampliada"]) for m in sin} == {(1.0, False)}, [m["ampliada"] for m in foco] == [m["j"] == str(j) for m in foco] and {round(m["op"], 2) for m in foco if m["j"] != str(j)} == {0.45}, centros))
    # MV-30: la misma etapa en las dos gráficas de Oportunidades
    ir(pg, "oportunidades")
    a0, b0 = pg.evaluate(JS_MARCAS, "#e-conteo"), pg.evaluate(JS_MARCAS, "#e-valor")
    r = mover(pg, lambda: pg.hover("#e-conteo .bar-row[data-k='Propuesta enviada'] .bl"))
    a1, b1 = pg.evaluate(JS_MARCAS, "#e-conteo"), pg.evaluate(JS_MARCAS, "#e-valor")
    solo = lambda ms: [m["j"] for m in ms if m["ampliada"]]
    razon = lambda x, y: {round(n["h"] / v["h"], 2) for v, n in zip(x, y) if n["ampliada"]} | {round(n["w"] / v["w"], 2) for v, n in zip(x, y)}
    lejos(pg); quieto(pg); libres = solo(pg.evaluate(JS_MARCAS, "#opCuerpo"))
    pg.focus("#e-valor .bar-row[data-k='Negociación']"); quieto(pg); con_foco = solo(pg.evaluate(JS_MARCAS, "#opCuerpo"))
    caso(f"MV-30{s}", "La misma etapa engruesa a la vez en las dos gráficas de Oportunidades, con el cursor en cualquier parte del renglón o con el foco", (["Propuesta enviada"], ["Propuesta enviada"], {1.0} if red else {1.0, 1.2}, {0.45}, curvas_ida, [], ["Negociación"] * 2),
         (solo(a1), solo(b1), razon(a0, a1) | razon(b0, b1), {round(m["op"], 2) for m in a1 + b1 if not m["ampliada"]}, {(c["propiedad"], c["ms"], c["curva"]) for c in r["css"] if "era-marca" in c["de"]}, libres, con_foco))
    pg.hover("#e-conteo .bar-row[data-k='Identificado']"); quieto(pg)
    una = solo(pg.evaluate(JS_MARCAS, "#opCuerpo"))
    pg.click("#e-conteo .bar-row[data-k='Identificado']"); quieto(pg); pg.mouse.move(700, 740); quieto(pg)
    caso(f"MV-30-una{s}", "Una sola etapa ampliada a la vez aunque haya foco y cursor, y al irse el cursor después de un clic ninguna queda atenuada", (["Identificado"] * 2, []), (una, solo(pg.evaluate(JS_MARCAS, "#opCuerpo"))))
    P.cerrar()


# ---------- Criterios que no son de un solo renglón ----------
def criterios(P):
    # 3.4 Dónde no va movimiento
    pg = P.abrir("cuentas")
    r = mover(pg, lambda: pg.locator("#buscaCuenta").press_sequentially("mesa"))
    ir(pg, "registros"); r2 = mover(pg, lambda: pg.locator("#buscaRegistros").press_sequentially("sol")); pg.fill("#buscaRegistros", ""); r3 = mover(pg, lambda: pg.click("#tabla th button[data-k='cuenta']"))
    r4 = mover(pg, lambda: pg.evaluate("location.hash = 'vista=reporte'")); r5 = mover(pg, lambda: (pg.set_viewport_size({"width": 1200, "height": 768}), pg.wait_for_timeout(320))); pg.set_viewport_size({"width": 1366, "height": 768}); pg.wait_for_timeout(320)
    r6 = mover(pg, lambda: (pg.select_option("#selRol", "demo-oid-consulta"), esperar_listo(pg)))
    pg.select_option("#selRol", "demo-oid-registra"); esperar_listo(pg); quieto(pg)
    caso("M-3.4a", "Sin movimiento al buscar, ordenar, cambiar la dirección a mano, cambiar el tamaño de la ventana y cambiar de persona", [0] * 6, [x["n"] for x in (r, r2, r3, r4, r5, r6)])
    ir(pg, "tablero"); escala = {}
    for sel in ("#kpis .kpi", ".sc-item"):
        a = rect(pg, sel); pg.hover(sel); quieto(pg); b = rect(pg, sel); escala[sel] = (round(b[3] - b[1]) == round(a[3] - a[1]), estilo(pg, sel, "transform")[0]); lejos(pg); quieto(pg)
    for v, sel in (("cuentas", ".acc"), ("renovaciones", ".ren-b")):
        ir(pg, v); pg.hover(sel); quieto(pg); escala[sel] = (True, estilo(pg, sel, "transform")[0])
    ir(pg, "oportunidades"); pg.click("#sub-tablero"); quieto(pg); pg.hover(".tcard"); quieto(pg); escala[".tcard"] = (True, estilo(pg, ".tcard", "transform")[0])
    caso("M-3.4b", "Las tarjetas, las cuentas, los plazos y el menú no crecen al pasar el cursor", {(True, "none")}, set(escala.values()))
    # Criterio 15
    ir(pg, "tablero"); n0 = len(E.consola)
    r = mover(pg, lambda: pg.evaluate("() => { for (const v of ['cuentas', 'actividades', 'renovaciones']) document.querySelector('#menu-' + v).click(); }"))
    v1 = pg.evaluate("document.querySelector('.view:not([hidden])').id")
    ir(pg, "tablero"); r2 = mover(pg, lambda: pg.evaluate("() => { const k = document.querySelector('#kpis .kpi'); k.click(); k.click(); }")); ab = abierta(pg)
    r3 = mover(pg, lambda: (pg.keyboard.press("Escape"), pg.keyboard.press("Escape")))
    caso("C-15", "Tres clics seguidos en el menú, dos en una cifra y dos Escape: sin errores de consola, sin nombres de transición pegados y con el último cambio a la vista", ("v-renovaciones", True, False, 0, 0),
         (v1, ab, abierta(pg), r["restos"] + r2["restos"] + r3["restos"], len(E.consola) - n0))
    # Criterio 17
    pg.evaluate("window.__mov.limpiar()")
    texto = pg.evaluate("() => { dispatchEvent(new Event('beforeprint')); return [document.querySelector('.view:not([hidden])').id, document.querySelector('#rep')?.innerText.length > 500, window.__mov.transiciones.length]; }")
    pdf = pg.pdf(prefer_css_page_size=True, print_background=True)
    caso("C-17", "Imprimir desde el tablero deja el reporte pintado en el mismo instante, sin transición, y en una hoja", (["v-reporte", True, 0], 1), (texto, len(re.findall(rb"/Type\s*/Page(?!s)", pdf))))
    # Sin soporte del navegador y sin la biblioteca, el cambio se aplica igual
    for nombre, guion, ruta in (("sin transiciones de vista", "delete Document.prototype.startViewTransition;", None), ("sin la biblioteca", None, "**/vendor/movimiento/movimiento.js")):
        c = P.nav.new_context(viewport={"width": 1366, "height": 768}); P.abiertos.append(c)
        if guion:
            c.add_init_script(guion)
        p = E.nueva_pagina(c, nombre, registrar=ruta is None)
        if ruta:
            p.route(ruta, lambda x: x.abort())
        p.goto(P.url + "index.html"); esperar_listo(p)
        p.click("#menu-cuentas"); p.wait_for_selector("#v-cuentas:not([hidden])"); lejos(p)
        p.locator("#cuentas .acc-h .lnk").first.click(); p.wait_for_selector("#drawer:not([hidden])"); p.wait_for_timeout(260)
        velo = p.evaluate("getComputedStyle(document.querySelector('#scrim')).opacity"); p.mouse.click(300, 600); p.wait_for_selector("#drawer", state="hidden")
        p.click("#menu-tablero"); p.wait_for_selector("#v-tablero:not([hidden])"); p.locator("#g-embudo path[j='1']").click(); p.wait_for_timeout(300)
        caso(f"C-{nombre.replace(' ', '-')}", f"El sistema funciona igual {nombre}: menú, ficha con su velo, cierre y filtro desde una barra", ("1", "Primer contacto"), (velo, p.input_value("select[data-f='etapa']")))
    P.cerrar()


# ---------- Revisión de código del 21 de diciembre de 2026 ----------
# R6 va en CM-10; R10, en MV-28 y MV-29 y aquí cuando la dona se redibuja; R11, en P-01, MV-03b y MV-15
RAPIDO = "?latencia=0"  # las esperas que importan las controla cada prueba con RETENER y PERDER
RETENER = "sistemaComercialDemo.alGuardar(() => new Promise(r => { window.soltar = r; }))"
PERDER = "sistemaComercialDemo.alGuardar(() => { throw new TypeError('Se perdió la respuesta.'); })"


def actividad(pg, nombre):
    """Una actividad lista para confirmar. Ninguna de sus columnas es única: guardarla dos veces haría dos registros."""
    pg.click(".form-tipos [data-tipo='Actividades']"); quieto(pg)
    pg.fill("#f-Title", nombre)
    pg.select_option("#f-Cuenta", pg.evaluate("String(sistemaComercialDemo.exportarListas().Contactos[0].campos.Cuenta)"))
    pg.select_option("#f-Contacto", index=1); pg.select_option("#f-TipoActividad", "Llamada")
    revisar(pg)


def confirmar(pg, espera="#acuse"):
    pg.click("#btnConfirmar"); pg.wait_for_selector(espera)
    if espera == "#acuse":
        esperar_listo(pg)
    quieto(pg)


def guardados(pg, lista, nombre):
    """Registros con ese nombre y movimientos que dejaron."""
    return pg.evaluate("""([l, t]) => { const L = sistemaComercialDemo.exportarListas(), ids = L[l].filter(x => x.campos.Title === t).map(x => x.id);
      return [ids.length, L.Movimientos.filter(m => m.campos.ListaElemento === l && ids.includes(m.campos.IdElemento)).length]; }""", [lista, nombre])


def acuse(pg):
    return [pg.get_attribute("#acuse", "data-id"), pg.get_attribute("#acuse", "data-version")]


def editar_cuenta(pg):
    ir(pg, "cuentas"); pg.locator("#cuentas .acc-h .lnk").first.click(); quieto(pg)
    pg.click("#drCuerpo button:has-text('Editar cuenta')"); quieto(pg)


def r1_en_curso(P):
    pg = P.abrir("registro", consulta=RAPIDO); actividad(pg, "Envío en curso"); pg.evaluate(RETENER)
    visto = {}

    def mirar(paso):
        quieto(pg)
        visto[paso] = pg.evaluate("[document.querySelector('#btnConfirmar')?.textContent, [...document.querySelectorAll('#v-registro button')].filter(b => !b.disabled).length]")
        pg.evaluate("document.querySelector('#btnConfirmar')?.click()")
    pg.dblclick("#btnConfirmar"); mirar("doble clic")
    pg.click("#btnTema"); mirar("cambiar el tema")
    pg.click("#menu-cuentas"); quieto(pg); pg.click("#menu-registro"); mirar("ir a otra sección y volver")
    pg.click("#btnFijar"); mirar("fijar el menú"); pg.click("#btnFijar"); pg.click("#menu-registro"); mirar("pulsar «Nuevo registro»"); pg.click("#btnActualizar"); mirar("actualizar")
    pg.evaluate("soltar()"); pg.wait_for_selector("#acuse"); esperar_listo(pg); quieto(pg)
    caso("R1a", "Mientras se guarda, cualquier repintado dice «Guardando…» y no deja pulsar nada en el formulario; queda un registro con un movimiento",
         ({k: ["Guardando…", 0] for k in ("doble clic", "cambiar el tema", "ir a otra sección y volver", "fijar el menú", "pulsar «Nuevo registro»", "actualizar")}, [1, 1], "#btnOtro"), (visto, guardados(pg, "Actividades", "Envío en curso"), activo(pg)))


def r1_respuesta_perdida(P):
    pg = P.abrir("registro", consulta=RAPIDO); actividad(pg, "Respuesta perdida"); pg.evaluate(PERDER); confirmar(pg, "#errorFlujo")
    tras = guardados(pg, "Actividades", "Respuesta perdida"); aviso = pg.inner_text("#errorFlujo")
    revisar(pg); confirmar(pg)
    primero = pg.evaluate("String(sistemaComercialDemo.exportarListas().Actividades.find(x => x.campos.Title === 'Respuesta perdida').id)")
    caso("R1b", "Si se pierde la respuesta de un alta, el aviso dice que no se sabe si se guardó y que se busque en Registros (D-01 b); confirmar otra vez entrega el acuse de lo que ya se guardó, sin otro registro ni otro movimiento", ((True, True, False), [1, 1], [1, 1], [primero, "1.0"]),
         ((aviso.startswith("No sabemos si se guardó"), "búscalo en Registros" in aviso, "No se guardó" in aviso), tras, guardados(pg, "Actividades", "Respuesta perdida"), acuse(pg)))
    editar_cuenta(pg); v = pg.inner_text("#formRegistro .sub").split()[2].rstrip(".").split(".")[0]
    pg.fill("#f-GrupoEmpresarial", "Grupo de la revisión"); revisar(pg); pg.evaluate(PERDER); confirmar(pg, "#errorFlujo"); revisar(pg); confirmar(pg, "#acuse, #btnVersionVigente")
    caso("R1c", "Lo mismo en una edición: reintentar no se toma por un cambio de «alguien más»", (1, f"{int(v) + 1}.0"), (pg.locator("#acuse").count(), pg.locator("#acuse").count() and acuse(pg)[1]))


def r1_cambiado(P):
    pg = P.abrir("registro", consulta=RAPIDO); actividad(pg, "Antes del cambio"); pg.evaluate(PERDER); confirmar(pg, "#errorFlujo")
    pg.fill("#f-Title", "Después del cambio"); revisar(pg); confirmar(pg, "#acuse, #btnVersionVigente")
    aviso = pg.locator("#errorFlujo").count() and pg.inner_text("#errorFlujo"); foco = activo(pg)
    if aviso:
        pg.click("#btnVersionVigente"); pg.wait_for_selector("#formRegistro .sub:has-text('Versión vigente')"); quieto(pg); vigente = pg.input_value("#f-Title")
        pg.fill("#f-Title", "Después del cambio"); revisar(pg); confirmar(pg)
    caso("R1d", "Si después de una respuesta perdida la persona cambia un dato, el sistema dice que ya se había guardado y el cambio se hace sobre ese registro", (True, "#btnVersionVigente", "Antes del cambio", [0, 0], [1, 2], "2.0"),
         ("Ya se había guardado" in str(aviso), foco, aviso and vigente, guardados(pg, "Actividades", "Antes del cambio"), guardados(pg, "Actividades", "Después del cambio"), acuse(pg)[1]))


def r1_sesion_cerrada(P):
    antes = len(E.consola)
    pg = P.abrir("registro", consulta=RAPIDO + "&inactividad=5"); actividad(pg, "Dato de la sesión cerrada"); pg.evaluate(RETENER); pg.click("#btnConfirmar"); pg.wait_for_selector("#btnConfirmar[disabled]")
    esperar_listo(pg, "inactividad"); pg.evaluate("soltar()"); pg.wait_for_timeout(400); quieto(pg)
    caso("R1e", "Si la sesión se cierra mientras se guarda, la respuesta no vuelve a poner datos en la página", ("inactividad", False, [], 0),
         (pg.get_attribute("body", "data-listo"), "Dato de la sesión cerrada" in pg.content(), pg.eval_on_selector_all(".view, #anuncio, [data-hora]", "es => es.filter(e => e.childNodes.length).map(e => e.id)"), len(E.consola) - antes))


def r1_catalogo(P):
    pg = P.abrir("registro", consulta=RAPIDO); pg.select_option("#selRol", "demo-oid-administra"); esperar_listo(pg); quieto(pg)
    pg.click(".form-tipos [data-tipo='CatalogoEtapas']"); quieto(pg); pg.select_option("#selCatalogo", label="Propuesta enviada"); quieto(pg)
    pg.evaluate("""async () => { const e = sistemaComercialDemo.exportarListas().CatalogoEtapas.find(x => x.campos.Title === 'Propuesta enviada');
      const r = await sistemaComercialDemo.flujo('RC_Guardar', { lista: 'CatalogoEtapas', accion: 'actualizar', id: e.id, etag: String(e.version).split('.')[0], campos: { PlazoDias: 21 } }); if (r.estado !== 200) throw new Error(JSON.stringify(r)); }""")
    pg.fill("#f-Probabilidad", "0.55"); revisar(pg); confirmar(pg, "#btnVersionVigente")
    pg.click("#btnVersionVigente"); pg.wait_for_selector("#errorFlujo", state="detached"); quieto(pg)
    caso("R1f", "En un catálogo, «Cargar la versión vigente» trae lo que guardó la otra persona", "21", pg.input_value("#f-PlazoDias"))
    pg.fill("#f-PlazoDias", "22"); revisar(pg); confirmar(pg); pg.keyboard.press("Enter"); quieto(pg)
    caso("R14a", "«Volver al catálogo» deja el foco en el elemento del catálogo", "#selCatalogo", activo(pg))


def r5(P):
    pg = P.abrir()
    dibujo = lambda g: pg.evaluate("""g => [...document.querySelectorAll(`#${g} path.apexcharts-bar-area, #${g} path.apexcharts-pie-area`)].map(m => { const r = m.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)].join(' por '); })
      .concat([...document.querySelectorAll(`#${g} svg text`)].map(t => t.textContent))""", g)
    con = pg.eval_on_selector_all(".grafica", "gs => gs.filter(g => [...g.querySelectorAll('.apexcharts-legend-series')].some(x => x.offsetParent)).map(g => g.id)")
    cambian, abren = {}, {}
    for g in con:
        leyenda = pg.locator(f"#{g} .apexcharts-legend-series")
        leyenda.first.scroll_into_view_if_needed(); lejos(pg); quieto(pg); antes = dibujo(g)
        for i in range(leyenda.count()):
            leyenda.nth(i).click(); quieto(pg); abren.setdefault(g, set()).add(abierta(pg)); cerrar(pg); lejos(pg); quieto(pg)
            if dibujo(g) != antes:
                cambian[f"{g}-{i}"] = dibujo(g)[-2:]
    caso("R5", "Pulsar cada nombre de las tres leyendas no cambia el dibujo ni sus totales; en las donas abre la ficha del sector", ({"g-semaforo": {True}, "g-cartera": {False}, "g-concentracion": {True}}, {}), (abren, cambian))


def otra_ficha(pg):
    """Mientras se guarda, la persona va a «Cuentas» y abre una ficha."""
    ir(pg, "cuentas"); pg.locator("#cuentas .acc-h .lnk").first.click(); quieto(pg)
    return abierta(pg)


def r7_ficha(P):
    pg = P.abrir("registro", consulta=RAPIDO); actividad(pg, "Con una ficha abierta"); pg.evaluate(RETENER); pg.click("#btnConfirmar"); pg.wait_for_selector("#btnConfirmar[disabled]")
    antes = otra_ficha(pg), pg.inner_text("#drTitulo"), activo(pg); pg.evaluate("soltar()"); pg.wait_for_selector("#avisoTardio:not([hidden])"); esperar_listo(pg); quieto(pg)
    caso("R7b", "Si mientras se guardaba la persona abrió una ficha en otra sección, la ficha sigue abierta con su foco y un aviso dice qué se guardó", (antes, 0, True),
         ((abierta(pg), pg.inner_text("#drTitulo"), activo(pg)), pg.locator("#acuse").count(), "Se guardó la actividad «Con una ficha abierta» (AC-" in pg.inner_text("#avisoTardio")))


def r7_r8(P):
    previos = len(E.provocados)  # al correr todas las partes en un proceso, la lista ya trae los avisos de las anteriores
    pg = P.abrir("registro", consulta=RAPIDO, registrar=False); actividad(pg, "Relectura fallida"); pg.evaluate(RETENER); pg.click("#btnConfirmar"); pg.wait_for_selector("#btnConfirmar[disabled]")
    horas = lambda: sorted(set(pg.eval_on_selector_all("[data-hora]", "es => es.map(e => e.textContent.slice(0, 18))")))
    con_datos = horas()
    ficha, titulo, foco = otra_ficha(pg), pg.inner_text("#tituloVista").split("\n")[0].strip(), activo(pg); pg.evaluate("sistemaComercialDemo.limitar({ solicitudes: 500, retryAfter: 0, estado: 503 })")
    pg.evaluate("soltar()"); pg.wait_for_selector("#avisoLectura:not([hidden])"); esperar_listo(pg); quieto(pg)
    fallo = (ficha, abierta(pg), pg.inner_text("#tituloVista").split("\n")[0].strip(), pg.get_attribute("#menu [aria-current='page']", "data-v"), activo(pg), pg.locator("#acuse").count(), re.sub(r"\([A-Z]+-\d+\)", "(AC-N)", pg.inner_text("#avisoLecturaTexto").split(".")[0])); con_aviso = horas(); cerrar(pg)
    pg.evaluate("sistemaComercialDemo.limitar({ solicitudes: 0 })"); pg.click("#btnReintentar"); pg.wait_for_selector("#avisoLectura", state="hidden"); esperar_listo(pg); quieto(pg)
    caso("R7a", "Si falla la relectura después de guardar y la persona ya estaba en otra sección con una ficha abierta, sigue ahí y un aviso le dice qué se guardó; «Volver a intentar» lee los datos sin sacarla de la sección",
         (["Lectura por el flujo de consulta: red"], (True, True, titulo, "cuentas", foco, 0, "Se guardó la actividad «Relectura fallida» (AC-N), pero los datos no se pudieron volver a leer"), "v-cuentas", "#tituloVista", [1, 1]),
         ([x["texto"] for x in E.provocados[previos:]], fallo, pg.evaluate("document.querySelector('.view:not([hidden])').id"), activo(pg), guardados(pg, "Actividades", "Relectura fallida")))
    otra_vez = horas(); pg.select_option("#selRol", "demo-oid-sin-rol"); esperar_listo(pg, "sinrol"); quieto(pg); sin_rol = horas()
    pg.evaluate("sistemaComercialDemo.limitar({ solicitudes: 500, retryAfter: 0, estado: 503 })"); pg.select_option("#selRol", "demo-oid-registra"); esperar_listo(pg, "error"); quieto(pg); sin_datos = horas()
    pg.evaluate("sistemaComercialDemo.limitar({ solicitudes: 0 })"); pg.click("#v-estado button"); esperar_listo(pg); quieto(pg)
    caso("R8", "La hora de lectura acompaña a los datos: sigue si se conservan después de una relectura fallida y no está si no hay datos (sin rol o con el error de la primera lectura)", [["Datos leídos a las"]] * 3 + [[""], [""], ["Datos leídos a las"]], [con_datos, con_aviso, otra_vez, sin_rol, sin_datos, horas()])


def r10(P):
    pg = P.abrir(); malos = {}
    for g in ("semaforo", "concentracion"):
        # Con el teclado, «Ver los datos de la gráfica» y enseguida su primer renglón: la dona se redibuja con el foco ya puesto
        pg.locator(f"details:has(#d-{g}) summary").focus(); pg.evaluate("g => { window.__svg = document.querySelector(`#g-${g} svg.apexcharts-svg`); }", g)
        pg.keyboard.press("Enter"); pg.keyboard.press("Tab"); pg.wait_for_timeout(700); quieto(pg)
        ver = lambda: (pg.evaluate("g => window.__svg !== document.querySelector(`#g-${g} svg.apexcharts-svg`)", g), pg.evaluate(JS_CENTRO, f"#g-{g}"), [m["j"] for m in pg.evaluate(JS_MARCAS, f"#g-{g}") if m["ampliada"]], activo(pg).split(":")[0])
        bien = (True, renglon(pg, g, 0), ["0"], "lnk"); pasos = [ver()]
        pg.set_viewport_size({"width": 1280, "height": 768}); pg.wait_for_timeout(700); quieto(pg); pasos.append(ver()); pg.set_viewport_size({"width": 1366, "height": 768}); pg.wait_for_timeout(700); quieto(pg)
        if pasos != [bien, bien]:
            malos[g] = pasos
    caso("R10", "Si la dona se redibuja con el foco en un renglón (al abrir su tabla o al cambiar el ancho), el centro y el sector siguen con ese renglón", {}, malos)


def r14(P):
    vistos, focos = {}, {}
    for ancho, alto in ((1366, 768), (390, 844)):
        pg = P.abrir("registro", ancho=ancho, alto=alto, consulta=RAPIDO); actividad(pg, f"Foco a {ancho}"); confirmar(pg)
        r = mover(pg, lambda: pg.keyboard.press("Enter"))
        vistos[ancho] = (activo(pg), r["n"], pg.evaluate("() => { const e = document.activeElement, r = e.getBoundingClientRect(); return e.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)); }"))
    caso("R14b", "«Registrar otra» deja el foco en el primer campo, a la vista y con un solo fundido, a 1366 y a 390", {a: ("#f-Title", 1, True) for a in (1366, 390)}, vistos)
    pg = P.abrir("cuentas", ancho=390, alto=844)
    for como, quitar in (("Escape", lambda: pg.keyboard.press("Escape")), ("tocar afuera", lambda: pg.mouse.click(375, 600))):
        pg.click("#btnMenu"); quieto(pg); dentro = activo(pg); quitar(); quieto(pg); focos[como] = (dentro, activo(pg), pg.get_attribute("#btnMenu", "aria-expanded"))
    caso("R14c", "Cerrar el menú del teléfono con Escape o tocando afuera devuelve el foco al botón que lo abrió", {k: ("#menu-tablero", "#btnMenu", "false") for k in ("Escape", "tocar afuera")}, focos)


def parte_revision(P):
    for f in (r1_en_curso, r1_respuesta_perdida, r1_cambiado, r1_sesion_cerrada, r1_catalogo, r5, r7_r8, r7_ficha, r10, r14):
        bloque(f.__name__, f, P); P.cerrar()


# ---------- Zonas del fundido (biblioteca 1.2.0): los controles y las cifras siguen recibiendo clics ----------
OIR = """() => { window.__clics = []; if (window.__oye) return; window.__oye = true;
  addEventListener('click', e => { const c = e.target.closest?.('button, select'); window.__clics.push([e.timeStamp, c ? c.id || c.dataset.k || c.dataset.b || c.dataset.kpi || c.dataset.tipo : e.target.id || e.target.tagName]); }, true); }"""


def seguidos(pg, controles, preparar, cada=60, tope=100):
    """Clics reales del ratón en el centro de cada control, uno tras otro: uno cada «cada» milisegundos y con menos de «tope» entre uno y
    otro. Los lugares se toman antes del primero: son los que ve la persona. Si el equipo no alcanzó ese ritmo, se repite. Devuelve qué
    recibió cada clic."""
    for _ in range(5):
        preparar(); quieto(pg); pg.evaluate(OIR)
        puntos = [pg.evaluate("s => { const r = document.querySelector(s).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }", c) for c in controles]
        for i, (x, y) in enumerate(puntos):
            if i:
                pg.wait_for_timeout(max(1, cada - (time.perf_counter() - t) * 1000))
            t = time.perf_counter()
            pg.mouse.click(x, y)
        quieto(pg)
        clics = pg.evaluate("window.__clics")
        if len(clics) == len(controles) and all(b[0] - a[0] < tope for a, b in zip(clics, clics[1:])):
            break
    else:
        raise RuntimeError(f"el equipo no alcanzó menos de {tope} milisegundos entre clics: {clics}")
    return [c[1] for c in clics]


def tres_clics(P):
    """Tres clics seguidos: cuentan los tres y queda el último. Con el fundido de la página completa sólo contaba el primero."""
    pg = P.abrir("oportunidades"); etapa = lambda: pg.input_value("select[data-f='etapa']")
    presas = lambda s: pg.eval_on_selector_all(f"{s}[aria-pressed='true']", "bs => bs.map(b => b.dataset.k || b.dataset.b || b.dataset.tipo || b.id)")
    for g in ("e-conteo", "e-valor"):
        barra = lambda k: f"#{g} .bar-row[data-k='{k}']"
        ks = ["Identificado", "Negociación", "Reunión agendada"]
        r = seguidos(pg, [barra(k) for k in ks], lambda: ir(pg, "oportunidades"))
        caso(f"Z-01-{g}", "Tres etapas seguidas en las barras de Oportunidades, desde la vista sin filtro", (ks, ks[-1], [ks[-1]] * 2), (r, etapa(), presas("#opCuerpo .bar-row")))
        r = seguidos(pg, [barra(ks[1])] * 3, lambda: ir(pg, "oportunidades"))
        caso(f"Z-02-{g}", "Tres clics en la misma barra sin mover el cursor: pone el filtro, lo quita y lo vuelve a poner", ([ks[1]] * 3, ks[1]), (r, etapa()))
    r = seguidos(pg, ["#sub-tablero", "#sub-embudo", "#sub-tablero"], lambda: (ir(pg, "oportunidades"), pg.click("#sub-embudo"), lejos(pg)))
    caso("Z-03", "Tres pestañas seguidas en Oportunidades", (["sub-tablero", "sub-embudo", "sub-tablero"], ["sub-tablero"], True), (r, presas(".pestanas-vista .btn"), pg.locator("#board").is_visible()))
    ir(pg, "renovaciones"); todos = pg.eval_on_selector_all("#ren .ren-b", "bs => bs.map(b => b.dataset.b)"); plazos = [todos[-1], todos[0], todos[2]]
    r = seguidos(pg, [f"#ren .ren-b[data-b='{b}']" for b in plazos], lambda: ir(pg, "renovaciones"))
    caso("Z-04", "Tres plazos seguidos en Renovaciones: la tabla es la del último", (plazos, [plazos[-1]], pg.get_attribute(f"#ren .ren-b[data-b='{plazos[-1]}']", "data-n")), (r, presas("#ren .ren-b"), str(filas(pg, "#renTabla")) if pg.locator("#renTabla").count() else "0"))
    tipos = ["Contratos", "Cuentas", "Contactos"]
    r = seguidos(pg, [f".form-tipos [data-tipo='{t}']" for t in tipos], lambda: ir(pg, "registro"))
    caso("Z-05", "Tres tipos seguidos en Nuevo registro: el formulario es el del último", (tipos, [tipos[-1]], tipos[-1]), (r, presas(".form-tipos .btn"), pg.get_attribute("#formRegistro", "data-lista")))
    r = seguidos(pg, ["#ren .ren-b:nth-child(2)", "#ren .ren-b:nth-child(5)", "#menu-cuentas"], lambda: ir(pg, "renovaciones"))
    caso("Z-06", "Dos plazos y una sección del menú: el menú también recibe el clic mientras la zona se funde", ("menu-cuentas", "v-cuentas"), (r[-1], pg.evaluate("document.querySelector('.view:not([hidden])').id")))


def ritmos(P):
    """La prueba del director: con el fundido de la página, a un clic cada 100 a 250 milisegundos llegaban dos de cuatro."""
    pg = P.abrir("oportunidades")
    barra = lambda k: f"#e-conteo .bar-row[data-k='{k}']"
    series = {"barras": ("oportunidades", [barra(k) for k in ("Identificado", "Negociación", "Reunión agendada", "Primer contacto")], ["Identificado", "Negociación", "Reunión agendada", "Primer contacto"]),
              "una barra y «Quitar filtros»": ("oportunidades", [barra("Negociación"), "#btnQuitar"] * 2, ["Negociación", "btnQuitar"] * 2),
              "pestañas": ("oportunidades", ["#sub-tablero", "#sub-embudo"] * 2, ["sub-tablero", "sub-embudo"] * 2),
              "plazos": ("renovaciones", [f"#ren .ren-b:nth-child({i})" for i in (2, 5, 3, 4)], None)}
    malos = {}
    for nombre, (vista, controles, recibe) in series.items():
        for cada in (100, 150, 200, 250):
            r = seguidos(pg, controles, lambda: (ir(pg, vista), pg.evaluate("document.querySelector('#sub-embudo[aria-pressed=\"false\"]')?.click()"), quieto(pg)), cada, cada + 90)
            if (r != recibe) if recibe else ("HTML" in r or len(set(r)) != 4):
                malos[f"{nombre} cada {cada}"] = r
    caso("Z-07", "Cuatro clics, uno cada 100, 150, 200 y 250 milisegundos, en barras, «Quitar filtros», pestañas y plazos: llegan todos", {}, malos)


def a_la_mitad(pg, hacer, leer):
    """Detiene la transición a la mitad, lee y la deja seguir."""
    pg.evaluate("window.__mov.limpiar(); window.__mov.pausarEn = 0.5"); hacer()
    pg.evaluate("async () => { const t0 = performance.now(); while (!window.__mov.pausadas.length && performance.now() - t0 < 5000) await new Promise(r => setTimeout(r, 10)); }")
    r = leer(); pg.evaluate("window.__mov.seguir()"); quieto(pg)
    return r


# De estos controles, los que en ese instante no recibirían el clic
JS_TAPADOS = """ss => ss.filter(s => { const e = document.querySelector(s); if (e.disabled) return false; const r = e.getBoundingClientRect(), t = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !(t && (t === e || e.contains(t))); })"""
FRANJA = [f"select[data-f='{f}']" for f in ("responsable", "pais", "relacion", "tipo", "etapa")] + ["#btnQuitar", "#menu-cuentas"]


def zonas(P):
    pg = P.abrir()
    filtro = lambda i=1: pg.select_option("select[data-f='responsable']", index=i)
    casos = {"tablero": (filtro, [f"#kpis .kpi[data-kpi='{k}']" for k in KPIS]), "oportunidades": (lambda: pg.click("#e-conteo .bar-row[data-k='Negociación']"), ["#sub-tablero", "#e-conteo .bar-row[data-k='Identificado']", "#e-valor .bar-row[data-k='Identificado']"]),
             "cuentas": (filtro, ["#buscaCuenta", "#btnNuevaCuenta"]), "actividades": (lambda: pg.select_option("#filtroTipoActividad", index=1), ["#filtroTipoActividad", "#btnRegistrarActividad"]),
             "renovaciones": (lambda: pg.click("#ren .ren-b:nth-child(2)"), [f"#ren .ren-b:nth-child({i})" for i in range(1, 6)]), "registros": (lambda: pg.select_option("#selLista", "Contratos"), ["#selLista", "#buscaRegistros", "#selCompletar", "#btnExcel"]),
             "registro": (lambda: pg.click(".form-tipos [data-tipo='Contratos']"), [f".form-tipos [data-tipo='{t}']" for t in ("Oportunidades", "Cuentas", "Contactos", "Actividades")])}
    tapados, otros, malas = {}, {}, {}
    marcar = "ss => { window.__suyos = ss.map(s => document.querySelector(s)); window.__zonas = [...document.querySelectorAll('.view:not([hidden]) .zona')].filter(z => !z.parentElement.closest('.zona')); }"
    for v, (hacer, controles) in casos.items():
        ir(pg, v); todos = controles + (FRANJA if v != "registro" else ["#menu-cuentas"]); pg.evaluate(marcar, controles)
        r = a_la_mitad(pg, hacer, lambda: pg.evaluate(JS_TAPADOS, todos)); tapados.update({v: r} if r else {})
        r = pg.evaluate("ss => [ss.filter((s, i) => document.querySelector(s) !== window.__suyos[i]), window.__zonas.length > 0 && window.__zonas.every(z => z.isConnected)]", controles); otros.update({v: r} if r != [[], True] else {})
        # Una zona se aísla mientras dura el fundido: con algo fijo o con márgenes que se salen, el contenido brincaría
        r = pg.evaluate("() => [...document.querySelectorAll('.view:not([hidden]) .zona')].flatMap(z => [getComputedStyle(z).display === 'flow-root' ? null : 'margen', ...[...z.querySelectorAll('*')].map(e => (getComputedStyle(e).position === 'fixed' ? e.tagName : null))]).filter(Boolean)")
        malas.update({v: r} if r else {})
        if pg.locator("#btnQuitar:not([disabled])").count() and pg.locator("#btnQuitar").is_visible():
            pg.click("#btnQuitar"); quieto(pg)
    caso("Z-08", "A la mitad del fundido, los filtros, el menú, las cifras y los demás controles de siete secciones siguen bajo el cursor", {}, tapados)
    caso("Z-09", "Después del cambio, la zona y los controles son los mismos elementos: no se cambian por otros a medio clic", {}, otros)
    caso("Z-10", "Ninguna zona contiene algo con posición fija ni deja salir sus márgenes", {}, malas)
    # CM-06 dentro del fundido: la tarjeta pulsada no se mueve y la imagen de antes se queda donde la persona la veía
    ir(pg, "tablero"); pg.locator("#g-actividad path[j='0']").scroll_into_view_if_needed(); quieto(pg); y = rect(pg, "#t-actividad")[1]; z0 = rect(pg, "#v-tablero .zona")[1]
    medio = a_la_mitad(pg, lambda: pg.locator("#g-actividad path[j='0']").click(), lambda: (rect(pg, "#t-actividad")[1], rect(pg, "#v-tablero .zona")[1], pg.evaluate("parseFloat(getComputedStyle(document.querySelector('#v-tablero .zona'), '::view-transition-old(root)').translate.split(' ')[1])")))
    caso("Z-11", "Al filtrar desde una barra con la página desplazada, a la mitad del fundido la tarjeta sigue en su lugar y la imagen de antes también", (True, True), (abs(medio[0] - y) <= 1, abs(medio[1] + medio[2] - z0) <= 1))
    # Un navegador con transiciones de la página pero no de un elemento
    pg = P.abrir(guion="delete Element.prototype.startViewTransition;"); r = mover(pg, lambda: pg.select_option("select[data-f='responsable']", index=1))
    caso("Z-12", "Si el navegador no tiene transiciones por elemento, el filtro funde la página", ([esperado("fundido", False)], True), (r["resumen"], pg.locator("#btnQuitar").is_enabled()))


def parte_zonas(P):
    for f in (tres_clics, ritmos, zonas):
        bloque(f.__name__, f, P); P.cerrar()


# Cuenta las gráficas que se crean y anota las tareas que detienen la página más de 50 milisegundos
CONTAR = """{ let A; Object.defineProperty(window, 'ApexCharts', { configurable: true, get: () => A, set: v => { A = new Proxy(v, { construct(t, a, n) { window.__creadas = (window.__creadas || 0) + 1; return Reflect.construct(t, a, n); } }); } });
  window.__tareas = []; new PerformanceObserver(l => window.__tareas.push(...l.getEntries().map(e => Math.round(e.duration)))).observe({ type: 'longtask' }); }"""


def carga_del_equipo():
    try:
        import psutil  # lo trae PyMuPDF
    except ImportError:
        return "sin medir: falta psutil"
    m = psutil.virtual_memory()
    return {"procesador_por_ciento": psutil.cpu_percent(interval=0.5), "memoria_libre_gb": round(m.available / 2**30, 1), "memoria_total_gb": round(m.total / 2**30, 1)}


def medir_tablero(pg, cambios=20):
    """Pone y quita filtros en el tablero, de uno en uno. De cada cambio: lo que espera la persona antes de verlo empezar, lo que la página se
    detiene para repintar y lo que tarda en terminar todo, con las siete gráficas. Los dos primeros no cuentan en las medianas."""
    cdp = pg.context.new_cdp_session(pg); cdp.send("Performance.enable")
    cuenta = lambda: {x["name"]: x["value"] for x in cdp.send("Performance.getMetrics")["metrics"]}
    mediana = lambda xs: sorted(xs)[len(xs) // 2]
    carga, antes, t = carga_del_equipo(), cuenta(), []
    pg.evaluate("window.__tareas = []")
    for i in range(cambios):
        f, idx = (("responsable", 1), ("pais", 1), ("etapa", 2))[i % 3] if i % 2 == 0 else (None, 0)
        t.append(pg.evaluate("""async ([f, i]) => { window.__mov.limpiar(); const t0 = performance.now();
          const todo = window.__sinMarca ? null : new Promise(r => { const o = new MutationObserver(() => { if ('graficas' in document.body.dataset) { o.disconnect(); r(performance.now() - t0); } }); o.observe(document.body, { attributes: true, attributeFilter: ['data-graficas'] }); });
          if (f) { const s = document.querySelector(`select[data-f="${f}"]`); s.selectedIndex = i; s.dispatchEvent(new Event('change', { bubbles: true })); } else document.querySelector('#btnQuitar').click();
          const r = (await window.__mov.quieto()).transiciones[0]; return [r.pinta - t0, r.pintado - r.pinta, Math.max((await todo) || 0, r.terminada - t0)].map(Math.round); }""", [f, idx]))
    despues = cuenta(); espera, repinta, termina = zip(*t)
    return {"espera_ms": espera, "repintar_ms": repinta, "termina_ms": termina, "mediana_espera": mediana(espera[2:]), "mediana_repintar": mediana(repinta[2:]), "mediana_termina": mediana(termina[2:]),
            "tarea_mas_larga_ms": max(pg.evaluate("window.__tareas") or [0]), "trabajo_por_cambio": {k: round((despues[k] - antes[k]) / cambios) for k in ("LayoutCount", "RecalcStyleCount")}, "carga_antes": carga, "carga_despues": carga_del_equipo()}


def rendimiento(P):
    """Límites de la sección 3.4 del director. Corre sola: con otras partes a la vez los tiempos no valen. El límite de 200 milisegundos se exige:
    si la mediana del repintado lo pasa, la prueba falla (sección 15 de su segunda auditoría). Como también depende de lo ocupado que esté
    el equipo, se guarda la carga del momento y se cuenta aparte el trabajo del navegador en cada cambio, que no depende de ella: con el
    movimiento no debe crecer respecto de la versión anterior (216 acomodos y 320 recálculos de estilo por cambio de filtro en 34a96d5)."""
    pg = P.abrir(guion=CONTAR); creadas = pg.evaluate("window.__creadas"), pg.evaluate("document.body.dataset.graficas")
    r = medir_tablero(pg); trabajo = r["trabajo_por_cambio"]
    E.resultados.append({"caso": "medidas", "descripcion": "Rendimiento", "esperado": None, "obtenido": r, "ok": True})
    print("Medidas del tablero al filtrar:", json.dumps(r, ensure_ascii=False), flush=True)
    caso("R-01", f"La mediana de lo que se detiene la página para repintar el tablero al filtrar no pasa de 200 milisegundos (fue de {r['mediana_repintar']})", True, r["mediana_repintar"] <= 200)
    caso("R-02", "Repintar el tablero al filtrar no le cuesta más trabajo al navegador que antes del movimiento (10 por ciento de margen)", (True, True), (trabajo["LayoutCount"] <= 238, trabajo["RecalcStyleCount"] <= 352))
    caso("R-03", "Z03 y D-07: al abrir, el tablero dibuja sus siete gráficas una sola vez y dice cuando terminó", (7, "7"), creadas)
    P.cerrar()


PARTES = {
    "mejoras": parte_mejoras, "mejoras2": parte_mejoras2, "anchos": parte_anchos,
    "mapa": lambda P: bloque("mapa", mapa, P, False), "fichas": lambda P: bloque("mapa-fichas", mapa_fichas, P, False),
    "reducido": lambda P: bloque("mapa-reducido", mapa, P, True), "fichas-reducido": lambda P: bloque("mapa-fichas-reducido", mapa_fichas, P, True),
    "ampliacion": lambda P: [bloque(f"{f.__name__}{r}", f, P, r) for f in (ampliacion, velos) for r in (False, True)],
    "criterios": lambda P: bloque("criterios", criterios, P), "revision": parte_revision, "zonas": parte_zonas, "rendimiento": lambda P: bloque("rendimiento", rendimiento, P)
}


def main(PARTES=PARTES, prueba="diseno_movimiento", doc=__doc__):
    a = argparse.ArgumentParser(description=doc, formatter_class=argparse.RawDescriptionHelpFormatter)
    a.add_argument("--salida", required=True)
    a.add_argument("--parte", choices=list(PARTES), action="append")
    a.add_argument("--navegador", help="dirección de un servidor de Playwright con el navegador ya abierto (la usa correr_partes.py)")
    args = a.parse_args()
    salida = Path(args.salida).resolve(); salida.mkdir(parents=True, exist_ok=True)
    partes = args.parte or list(PARTES)
    inicio = time.time()
    with ServidorLocal(RAIZ) as url, sync_playwright() as p:
        nav = p.chromium.connect(args.navegador) if args.navegador else p.chromium.launch(channel="msedge", headless=True, args=["--disable-extensions"])
        P = Paginas(nav, url)
        for n in partes:
            PARTES[n](P); P.cerrar()
        nav.close()
    nombre = "-".join(partes) if len(partes) < 3 else "todas"
    caso(f"Q-{nombre}", "Consola sin errores ni advertencias", [], E.consola)
    ok = sum(1 for r in E.resultados if r["ok"])
    (salida / f"{prueba}_{nombre}.json").write_text(json.dumps({"partes": partes, "aprobados": ok, "total": len(E.resultados), "segundos": round(time.time() - inicio), "casos": E.resultados}, ensure_ascii=False, indent=2, default=lambda x: sorted(x, key=str) if isinstance(x, (set, frozenset)) else str(x)), encoding="utf-8")
    print(f"\nAprobados: {ok} de {len(E.resultados)} en {time.time() - inicio:.0f} segundos ({nombre})")
    sys.exit(0 if ok == len(E.resultados) else 1)


if __name__ == "__main__":
    main()
