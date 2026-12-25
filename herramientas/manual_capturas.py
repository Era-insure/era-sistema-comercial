# -*- coding: utf-8 -*-
"""Toma las capturas del manual de uso en la demostración, con datos inventados, y las deja en manual/ como WebP.

Cada escena lleva la página a un estado y dice qué parte se captura. La prueba del manual (pruebas/e2e/prueba_manual.py) recorre las
mismas escenas para comprobar que cada botón y cada campo que cita el manual existe en pantalla con ese texto.

Uso (desde la raíz del repositorio; Microsoft Edge sin ventana, servidor local, nada sale del equipo):
  python -X utf8 herramientas/manual_capturas.py                     todas
  python -X utf8 herramientas/manual_capturas.py --parte registro    una parte
  python -X utf8 herramientas/manual_capturas.py --solo tablero acuse   algunas, por nombre
  python -X utf8 herramientas/manual_capturas.py --lista             qué escenas hay en cada parte

Al terminar escribe en manual/casos.json el ancho y el alto de cada imagen; después hay que correr herramientas/manual_construir.py. Las capturas del tablero y del reporte van sin la meta anual,
como en el sistema real; la escena «meta» sólo sirve a la prueba, que busca ahí el nombre que cita el manual.
"""
import argparse
import datetime as dt
import io
import json
import re
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

RAIZ = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(RAIZ / "pruebas" / "e2e"))
sys.dont_write_bytecode = True
import prueba_e2e as E  # noqa: E402
from servidor_local import ServidorLocal  # noqa: E402

DESTINO = RAIZ / "manual"
ESCALA = 1.5
ESCENAS = {}


def escena(nombre, parte, rol="registra", vista="tablero", ancho=1280, alto=800, tema="light", consulta="", ambiente="demo", meta=False, imagen=True, hoy=None):
    """Una escena de la demostración. Con imagen=False sólo la usa la prueba, para comprobar los textos que el manual cita. «hoy» fija la fecha de la página."""
    def registrar(fn):
        ESCENAS[nombre] = dict(nombre=nombre, parte=parte, rol=rol, vista=vista, ancho=ancho, alto=alto, tema=tema, consulta=consulta, ambiente=ambiente, meta=meta, imagen=imagen, hoy=hoy, fn=fn)
        return fn
    return registrar


# ---------- Ayudas ----------
def recorte(pg, *selectores, margen=0, hasta=None):
    """Rectángulo que abarca los selectores, con margen, en coordenadas de la página; «hasta» limita el alto."""
    cajas = [pg.locator(s).first.bounding_box() for s in selectores]
    x0, y0 = min(c["x"] for c in cajas) - margen, min(c["y"] for c in cajas) - margen
    x1, y1 = max(c["x"] + c["width"] for c in cajas) + margen, max(c["y"] + c["height"] for c in cajas) + margen
    if hasta:
        y1 = min(y1, y0 + hasta)
    return {"x": max(0, x0), "y": max(0, y0), "width": x1 - max(0, x0), "height": y1 - max(0, y0)}


def arriba(pg, selector, bloque="start", aire=16):
    """Coloca el elemento bajo la cabecera fija."""
    pg.eval_on_selector(selector, "(e, [b, aire]) => { if (b !== 'start') { e.scrollIntoView({ block: b }); return; } const cab = document.querySelector('#cabecera').getBoundingClientRect().height; scrollTo(0, e.getBoundingClientRect().top + scrollY - cab - aire); }", [bloque, aire])
    E.reposo(pg, 150)


def tipo(pg, lista):
    E.tipo(pg, lista)
    E.reposo(pg, 150)


def intencion(pg, texto):
    """De la ficha abierta al formulario, por el botón que dice lo que se va a hacer."""
    pg.click(f"#drCuerpo button:has-text('{texto}')"); pg.wait_for_selector("#formRegistro"); E.reposo(pg, 300)


def elegir(pg, campo, etiqueta=None, indice=None):
    pg.select_option(f"#f-{campo}", **({"label": etiqueta} if etiqueta else {"index": indice}))


def revisar(pg):
    pg.click("#btnRevisar")
    pg.wait_for_selector("#btnConfirmar")
    E.reposo(pg, 750)


def confirmar(pg, espera="#acuse"):
    pg.click("#btnConfirmar")
    pg.wait_for_selector(espera, timeout=20000)
    E.reposo(pg, 300)


def abrir_oportunidad(pg, etapa="Primer contacto"):
    """Abre el formulario de una oportunidad de la demostración que está en la etapa indicada."""
    op = next(o for o in E.listas(pg)["Oportunidades"] if o["campos"].get("Etapa") == etapa and not o["campos"].get("CompletarDatos"))
    E.ir(pg, "registros")
    pg.fill("#buscaRegistros", f"OP-{int(op['id']):03d}")
    E.reposo(pg, 400)
    pg.locator("#tabla tbody .casa-abre").first.click()
    pg.wait_for_selector("#drawer:not([hidden])")
    E.reposo(pg, 250)
    return op


def cuenta_nueva(pg, nombre="Seguros Valle Alto"):
    tipo(pg, "Cuentas")
    pg.fill("#f-Title", nombre)
    elegir(pg, "Pais", "México"); elegir(pg, "TipoCuenta", "Aseguradora"); elegir(pg, "Relacion", "Prospecto"); elegir(pg, "ResponsableCuenta", indice=1)


REFERENCIAS = {"Cuenta", "ContactoPrincipal", "Servicio", "Responsable", "ResponsableCuenta", "OportunidadOrigen"}   # personas y búsquedas: el flujo las recibe con «Id»


def crear(pg, lista, **campos):
    """Alta directa por el flujo simulado, para llegar rápido al punto de la historia que enseña la escena."""
    campos = {f"{k}Id" if k in REFERENCIAS else k: v for k, v in campos.items()}
    r = E.flujo(pg, "RC_Guardar", {"lista": lista, "accion": "crear", "campos": campos, "claveEnvio": pg.evaluate("crypto.randomUUID()")})
    if r["estado"] != 200:
        raise RuntimeError(f"No se pudo crear en {lista}: {r}")
    return int(r["cuerpo"]["id"])


def historia(pg, hasta):
    """La historia de los ejemplos de manual/casos.json: «Seguros Valle Alto», desde la cuenta hasta el paso «hasta». Devuelve los identificadores."""
    servicio = next(s["id"] for s in E.listas(pg)["CatalogoServicios"] if s["campos"]["Title"] == "Gestión y administración de siniestros de daños")
    nombre, ids = "Gestión de siniestros de daños", {}
    ids["cuenta"] = crear(pg, "Cuentas", Title="Seguros Valle Alto", Pais="México", TipoCuenta="Aseguradora", Relacion="Prospecto", Origen="Evento", ResponsableCuenta=11)
    if hasta in ("oportunidad", "propuesta", "contrato"):
        ids["contacto"] = crear(pg, "Contactos", Title="Nadia Muestra", Cuenta=ids["cuenta"], Puesto="Gerencia de reaseguro", PapelDecision="Decide", Activo=True)
    if hasta in ("propuesta", "contrato"):
        ids["oportunidad"] = crear(pg, "Oportunidades", Title=nombre, Cuenta=ids["cuenta"], ContactoPrincipal=ids["contacto"], Servicio=servicio, Etapa="Propuesta enviada", Responsable=11, TipoIngreso="Mensual recurrente",
                                      Moneda="Dólares", HonorarioEsperado=15000, FechaEsperadaCierre="2027-03-31", ProximoPaso="Llamar para resolver dudas", FechaProximoPaso="2027-01-29")
    if hasta == "contrato":
        ids["contrato"] = crear(pg, "Contratos", Title=nombre, Cuenta=ids["cuenta"], Servicio=servicio, OportunidadOrigen=ids["oportunidad"], TipoIngreso="Mensual recurrente", Moneda="Dólares", Honorario=15000,
                                   FechaInicio="2027-03-01", FechaVencimiento="2028-02-28", RenovacionAutomatica=False, EstadoContrato="Vigente", ResponsableCuenta=11)
    pg.evaluate("document.body.dataset.listo = 'esperando'"); pg.click("#btnActualizar"); E.esperar_listo(pg); E.reposo(pg, 400)
    return ids


def editar_ficha(pg, lista, identificador, boton):
    E.ir(pg, "registros"); pg.select_option("#selLista", lista); E.reposo(pg, 200); pg.fill("#buscaRegistros", identificador); E.reposo(pg, 400)
    pg.locator("#tabla tbody .casa-abre").first.click(); pg.wait_for_selector("#drawer:not([hidden])"); E.reposo(pg, 250)
    pg.click(f"#drCuerpo button:has-text('{boton}')"); pg.wait_for_selector("#formRegistro"); E.reposo(pg, 300)


# ---------- Consultar ----------
@escena("tablero", "consultar", rol="consulta", alto=840)
def _(pg):
    return None


@escena("mes", "consultar", rol="consulta", alto=780)
def _(pg):
    # Un mes en que vencen contratos y se espera cerrar oportunidades: enseña las dos listas
    pg.locator("#anio .casa-mes[aria-label*='Vencen'][aria-label*='Puede entrar']").first.click(); pg.wait_for_selector("#delMes"); E.reposo(pg, 500)
    return None


@escena("ficha-cifra", "consultar", rol="consulta", ancho=1280, alto=860)
def _(pg):
    E.control_kpi(pg, "ponderado").click()
    pg.wait_for_selector("#drawer:not([hidden])"); E.reposo(pg, 300)
    return "#drawer"


@escena("filtros", "consultar", rol="consulta", vista="oportunidades")
def _(pg):
    E.filtrar(pg, "relacion", label="Cliente"); E.reposo(pg, 500)
    return recorte(pg, "#cabecera", "#filtros", margen=0, hasta=560) | {"height": 560}


@escena("tablero-por-etapa", "consultar", rol="consulta", vista="oportunidades", alto=900)
def _(pg):
    pg.click("#sub-tablero"); E.reposo(pg, 500)
    arriba(pg, "#sub-tablero")
    return recorte(pg, "#v-oportunidades", margen=0, hasta=700)


@escena("semaforo", "consultar", rol="consulta", alto=1000)
def _(pg):
    E.parte(pg, "seguimiento"); arriba(pg, "#comoVa")
    return recorte(pg, "#comoVa", margen=16)


@escena("renovaciones", "consultar", rol="consulta", vista="renovaciones", alto=900)
def _(pg):
    pg.locator("#ren .plazo:not([data-n='0'])").first.click(); E.reposo(pg, 400)
    return None


@escena("registros", "aspecto", vista="registros")
def _(pg):
    return recorte(pg, "#v-registros", margen=0, hasta=592)


@escena("reporte", "aspecto", rol="consulta", vista="reporte", alto=1000)
def _(pg):
    return recorte(pg, "#v-reporte", margen=0, hasta=892)


@escena("telefono", "aspecto", rol="consulta", ancho=390, alto=780)
def _(pg):
    return None


@escena("telefono-menu", "aspecto", ancho=390, alto=780)
def _(pg):
    pg.click("#btnMenu"); E.reposo(pg, 400)
    return None


@escena("menu", "aspecto", alto=760)
def _(pg):
    return recorte(pg, "#lateral")


@escena("meta", "consultar", rol="consulta", alto=900, meta=True, imagen=False)
def _(pg):
    return recorte(pg, "#anio, #v-tablero .casa-respuesta")


# ---------- Registrar ----------
@escena("cuenta", "registro", vista="registro", alto=1200)
def _(pg):
    cuenta_nueva(pg)
    return recorte(pg, "#v-registro", margen=0)


@escena("campos-faltantes", "registro", vista="registro", alto=1000)
def _(pg):
    tipo(pg, "Cuentas"); pg.fill("#f-Title", "Seguros Valle Alto"); pg.click("#btnRevisar"); E.reposo(pg, 400)
    return recorte(pg, "#v-registro", margen=0, hasta=652)


@escena("contacto", "historia", hoy="2027-01-04", alto=1100)
def _(pg):
    historia(pg, "cuenta"); E.ir(pg, "registro"); tipo(pg, "Contactos"); pg.fill("#f-Title", "Nadia Muestra"); elegir(pg, "Cuenta", "Seguros Valle Alto")
    pg.fill("#f-Puesto", "Gerencia de reaseguro"); elegir(pg, "PapelDecision", "Decide"); pg.fill("#f-Correo", "nadia.muestra@example.com"); pg.evaluate("document.activeElement.blur()"); E.reposo(pg, 200)
    return recorte(pg, "#v-registro", margen=0)


@escena("oportunidad", "historia", hoy="2027-01-04", alto=1500)
def _(pg):
    historia(pg, "oportunidad"); E.ir(pg, "registro"); tipo(pg, "Oportunidades"); elegir(pg, "Cuenta", "Seguros Valle Alto"); E.reposo(pg, 150)
    elegir(pg, "Servicio", "Gestión y administración de siniestros de daños"); pg.fill("#f-Title", "Gestión de siniestros de daños"); elegir(pg, "Etapa", "Identificado")
    pg.fill("#f-ProximoPaso", "Llamar para presentar el servicio"); pg.fill("#f-FechaProximoPaso", "2027-01-08"); pg.evaluate("document.activeElement.blur()"); E.reposo(pg, 250)
    return recorte(pg, "#v-registro", margen=0)


@escena("perdida", "historia", hoy="2027-02-26", alto=1500)
def _(pg):
    ids = historia(pg, "propuesta"); editar_ficha(pg, "Oportunidades", f"OP-{ids['oportunidad']:03d}", "Cambiar de etapa")
    elegir(pg, "Etapa", "Cerrado perdido"); E.reposo(pg, 200); elegir(pg, "MotivoPerdida", "Precio"); E.reposo(pg, 200)
    return recorte(pg, "#v-registro", margen=0)


@escena("renovado", "historia", hoy="2028-02-14", ancho=820)
def _(pg):
    ids = historia(pg, "contrato"); editar_ficha(pg, "Contratos", f"CT-{ids['contrato']:03d}", "Renovar")
    pg.fill("#f-FechaVencimiento", "2029-02-28"); revisar(pg)
    return recorte(pg, "#confirmacion", margen=8)


@escena("menu-consulta", "historia", rol="consulta", alto=640)
def _(pg):
    return None


@escena("catalogo-servicio", "historia", rol="administra", vista="registro", ancho=1000, alto=1000)
def _(pg):
    tipo(pg, "CatalogoServicios"); pg.wait_for_selector("#selCatalogo"); pg.select_option("#selCatalogo", label="Saldos de más de 360 días"); E.reposo(pg, 300)
    elegir(pg, "TipoIngresoHabitual", "Porcentaje de lo recuperado"); E.reposo(pg, 200)
    return recorte(pg, "#v-registro", margen=0)


@escena("confirmacion", "registro", vista="registro", ancho=820)
def _(pg):
    cuenta_nueva(pg); revisar(pg)
    return recorte(pg, "#confirmacion", margen=8)


@escena("acuse", "registro", vista="registro", ancho=820)
def _(pg):
    cuenta_nueva(pg); revisar(pg); confirmar(pg); E.esperar_listo(pg); E.reposo(pg, 300)
    return recorte(pg, "#acuse", margen=8)


@escena("actividad", "historia", hoy="2027-01-29", alto=1200)
def _(pg):
    ids = historia(pg, "propuesta"); editar_ficha(pg, "Oportunidades", f"OP-{ids['oportunidad']:03d}", "Registrar actividad")
    elegir(pg, "TipoActividad", "Llamada"); pg.fill("#f-Title", "Llamada: resolvimos sus dudas"); pg.fill("#f-ProximoPaso", "Esperar su respuesta"); pg.fill("#f-FechaProximoPaso", "2027-02-12"); pg.evaluate("document.activeElement.blur()"); E.reposo(pg, 200)
    return recorte(pg, "#v-registro", margen=0)


@escena("contrato", "historia", hoy="2027-03-01", alto=1200)
def _(pg):
    ids = historia(pg, "propuesta"); op = next(o for o in E.listas(pg)["Oportunidades"] if int(o["id"]) == ids["oportunidad"])
    r = E.flujo(pg, "RC_Guardar", {"lista": "Oportunidades", "accion": "actualizar", "id": op["id"], "etag": op["version"].split(".")[0], "campos": {"Etapa": "Cerrado ganado"}, "claveEnvio": pg.evaluate("crypto.randomUUID()")})
    if r["estado"] != 200:
        raise RuntimeError(f"No se pudo ganar la oportunidad: {r}")
    pg.evaluate("document.body.dataset.listo = 'esperando'"); pg.click("#btnActualizar"); E.esperar_listo(pg); E.reposo(pg, 300)
    editar_ficha(pg, "Oportunidades", f"OP-{ids['oportunidad']:03d}", "Registrar el contrato"); pg.fill("#f-FechaInicio", "2027-03-01"); pg.fill("#f-FechaVencimiento", "2028-02-28"); pg.evaluate("document.activeElement.blur()"); E.reposo(pg, 300)
    return recorte(pg, "#v-registro", margen=0)


@escena("ficha-cuenta", "registro", vista="cuentas", alto=860)
def _(pg):
    pg.locator("#cuentas .casa-abre").first.click(); pg.wait_for_selector("#drawer:not([hidden])"); E.reposo(pg, 400)
    return "#drawer"


# ---------- Etapas y datos por completar ----------
@escena("ficha-oportunidad", "etapas", vista="registros", alto=860)
def _(pg):
    abrir_oportunidad(pg)
    return "#drawer"


@escena("etapa-exige", "etapas", vista="registros", alto=1500)
def _(pg):
    abrir_oportunidad(pg); intencion(pg, "Cambiar de etapa")
    elegir(pg, "Etapa", "Propuesta enviada"); E.reposo(pg, 300)
    pg.fill("#f-HonorarioEsperado", ""); pg.fill("#f-FechaEsperadaCierre", ""); pg.click("#btnRevisar"); E.reposo(pg, 400)
    pg.evaluate("scrollTo(0, 0)"); E.reposo(pg, 100)
    return recorte(pg, "#v-registro", margen=0, hasta=900)


@escena("etapa-confirmacion", "etapas", vista="registros", ancho=860, alto=1000)
def _(pg):
    abrir_oportunidad(pg); intencion(pg, "Cambiar de etapa")
    elegir(pg, "Etapa", "Propuesta enviada"); E.reposo(pg, 200)
    pg.fill("#f-HonorarioEsperado", "60000"); elegir(pg, "TipoIngreso", "Mensual recurrente"); pg.fill("#f-FechaEsperadaCierre", "2027-02-26")
    pg.fill("#f-ProximoPaso", "Llamar para resolver dudas de la propuesta"); pg.fill("#f-FechaProximoPaso", "2027-01-08")
    revisar(pg)
    return recorte(pg, "#confirmacion", margen=8)


@escena("completar-formulario", "etapas", alto=900)
def _(pg):
    pg.click("#btnCompletar"); pg.wait_for_selector("#formRegistro"); E.reposo(pg, 300)
    return recorte(pg, "#v-registro", margen=0, hasta=552)


# Sólo para la prueba: las que llegan por otro camino y enseñan textos que el manual cita
@escena("cierre-perdido", "etapas", vista="registros", imagen=False)
def _(pg):
    abrir_oportunidad(pg); intencion(pg, "Cambiar de etapa"); elegir(pg, "Etapa", "Cerrado perdido"); E.reposo(pg, 200)
    return None


@escena("sin-monto", "consultar", imagen=False)
def _(pg):
    if pg.locator("#anio").count():
        pg.click("#anio .casa-falta [data-clave='sin-monto']"); E.reposo(pg, 400)
    return None


@escena("sin-fecha", "consultar", imagen=False)
def _(pg):
    if pg.locator("#anio").count():
        pg.click("#anio .casa-falta [data-clave='sin-fecha']"); E.reposo(pg, 400)
    return None


@escena("completo-marcado", "etapas", imagen=False)
def _(pg):
    pg.click("#btnCompletar"); pg.wait_for_selector("#formRegistro"); E.reposo(pg, 200); pg.click("#btnSaltar"); E.reposo(pg, 300)
    return None


# ---------- Avisos y fallas ----------
@escena("sin-respuesta", "fallas", vista="registro", ancho=640, alto=1000)
def _(pg):
    cuenta_nueva(pg)
    pg.evaluate("sistemaComercialDemo.alGuardar(() => { throw new TypeError('Se perdió la respuesta.'); })")
    revisar(pg); confirmar(pg, "#errorFlujo")
    return recorte(pg, "#errorFlujo", margen=8)


@escena("conflicto", "fallas", vista="registros", ancho=640, alto=1000)
def _(pg):
    op = abrir_oportunidad(pg)
    pg.click("#drCuerpo button:has-text('Editar oportunidad')"); pg.wait_for_selector("#formRegistro"); E.reposo(pg, 300)
    E.flujo(pg, "RC_Guardar", {"lista": "Oportunidades", "accion": "actualizar", "id": op["id"], "etag": op["version"].split(".")[0], "campos": {"Competidor": "Otro intermediario"}})
    pg.fill("#f-ProximoPaso", "Llamar para acordar la reunión"); revisar(pg); confirmar(pg, "#errorFlujo")
    return recorte(pg, "#errorFlujo", margen=8)


@escena("lectura-fallida", "fallas", vista="cuentas", consulta="", imagen=False)
def _(pg):
    pg.evaluate("sistemaComercialDemo.limitar({ solicitudes: 500, retryAfter: 0, estado: 503 })")
    pg.click("#btnActualizar"); pg.wait_for_selector("#avisoLectura:not([hidden])", timeout=40000); E.reposo(pg, 300)
    return recorte(pg, "#avisoLectura")


@escena("inactividad", "fallas", consulta="?inactividad=8", alto=760)
def _(pg):
    pg.wait_for_selector("body[data-aviso-inactividad='1']", state="attached", timeout=20000); E.reposo(pg, 300)
    return None


@escena("sesion-cerrada", "fallas", consulta="?inactividad=4", alto=760, imagen=False)
def _(pg):
    E.esperar_listo(pg, "inactividad"); E.reposo(pg, 300)
    return None


@escena("acceso", "fallas", ambiente="prueba", vista=None, alto=760)
def _(pg):
    pg.wait_for_selector("#accesoCaja button", timeout=20000); E.reposo(pg, 300)
    return None


# ---------- Las que todavía pueden cambiar de aspecto: al final ----------
@escena("catalogo-aviso", "finales", rol="administra", vista="registro", ancho=860, alto=1000)
def _(pg):
    tipo(pg, "CatalogoEtapas"); pg.wait_for_selector("#selCatalogo"); pg.select_option("#selCatalogo", label="Identificado"); E.reposo(pg, 300)
    pg.uncheck("#f-EsAbierta"); revisar(pg)
    return recorte(pg, "#confirmacion", margen=8)


def llenar_reporte(pg):
    pg.click("#btnReportar"); pg.wait_for_selector("#formIncidencia"); E.reposo(pg, 300)
    pg.fill("#inc_quePaso", "La oportunidad OP-012 no aparece en el embudo."); pg.fill("#inc_queHacia", "Filtré por país y abrí Oportunidades.")
    pg.select_option("#inc_afecta", label="A una persona o una función"); pg.select_option("#inc_cuando", label="Esta semana")


@escena("reportar", "finales", vista="oportunidades", alto=860)
def _(pg):
    llenar_reporte(pg)
    return "#drawer"


@escena("reportar-texto", "finales", vista="oportunidades", alto=570)
def _(pg):
    llenar_reporte(pg); pg.click("#btnPrepararReporte"); pg.wait_for_selector("#incTexto"); E.reposo(pg, 300)
    return "#drawer"


# ---------- Recorrido ----------
def preparar(ctx, meta):
    """Nada sale del equipo y, salvo que la escena la pida, el tablero va sin meta: como está hoy el sistema real."""
    def paso(ruta):
        if ruta.request.url.startswith(("http://127.0.0.1:", "data:", "blob:")):
            return ruta.fallback()
        return ruta.abort()
    ctx.route("**/*", paso)
    if meta:
        return
    texto = (RAIZ / "config" / "config.demo.js").read_text(encoding="utf-8")
    sin_meta, n = re.subn(r"metaAnualMilesDolares:\s*\d+", "metaAnualMilesDolares: null", texto)
    if n != 1:
        raise SystemExit("config.demo.js ya no trae «metaAnualMilesDolares» con un número: revisa las capturas del tablero")
    ctx.route("**/config/config.demo.js", lambda ruta: ruta.fulfill(body=sin_meta, content_type="text/javascript; charset=utf-8"))


def abrir_escena(navegador, url, e):
    """Contexto y página de la escena, ya en su estado. Devuelve (contexto, página, recorte)."""
    ctx = navegador.new_context(viewport={"width": e["ancho"], "height": e["alto"]}, device_scale_factor=ESCALA, reduced_motion="reduce", color_scheme=e["tema"], locale="es-MX", timezone_id="America/Mexico_City")
    preparar(ctx, e["meta"])
    if e["hoy"]:
        ctx.clock.set_fixed_time(dt.datetime.fromisoformat(f"{e['hoy']}T10:00:00-06:00"))
    if e["ambiente"] != "demo":
        ctx.route("**/config/ambiente.js", lambda r: r.fulfill(body=f'export const AMBIENTE = "{e["ambiente"]}";\n', content_type="text/javascript; charset=utf-8"))
    pg = E.nueva_pagina(ctx, e["nombre"], registrar=False)
    pg.goto(url + "index.html" + e["consulta"] + ("#vista=tablero" if e["vista"] else ""))
    if e["vista"]:
        E.esperar_listo(pg)
        if "inactividad" not in e["consulta"]:
            E.como(pg, f"demo-oid-{e['rol']}")
            if e["vista"] != "tablero":
                E.ir(pg, e["vista"])
    zona = e["fn"](pg)
    if "inactividad" not in e["consulta"] and e["vista"]:
        E.lejos(pg); E.reposo(pg, 150)
    return ctx, pg, zona


# El texto con código de la prueba de seguridad (src/simulado/datos_sinteticos.js) no puede salir en el manual
TEXTO_DE_PRUEBA = """([x, y, w, h]) => [...document.querySelectorAll('td, p, dd, span, b, div')].some(e => { if (e.children.length || !/onerror|__inyeccion/.test(e.textContent)) return false;
  const r = e.getBoundingClientRect(); return r.width && r.right > x && r.left < x + w && r.bottom > y && r.top < y + h && r.top < innerHeight; })"""


def tomar(pg, zona, archivo):
    from PIL import Image  # sólo para capturar: la prueba del manual usa las escenas sin Pillow
    caja = pg.locator(zona).first.bounding_box() if isinstance(zona, str) else zona or {"x": 0, "y": 0, **pg.viewport_size}
    if pg.evaluate(TEXTO_DE_PRUEBA, [caja["x"], caja["y"], caja["width"], caja["height"]]):
        raise RuntimeError("En la captura se ve el texto con código de la prueba de seguridad")
    if isinstance(zona, str):
        datos = pg.locator(zona).first.screenshot()
    elif zona:
        alto = pg.viewport_size["height"]
        zona = {**zona, "height": min(zona["height"], alto - zona["y"])}
        datos = pg.screenshot(clip=zona)
    else:
        datos = pg.screenshot()
    im = Image.open(io.BytesIO(datos)).convert("RGB")
    im.save(archivo, "WEBP", quality=84, method=6)
    return round(im.width / ESCALA), round(im.height / ESCALA)


def escribir_tamanos():
    """Ancho y alto de cada captura en manual/casos.json, leídos del archivo."""
    from PIL import Image
    ruta = RAIZ / "manual" / "casos.json"
    d = json.loads(ruta.read_text(encoding="utf-8"))
    for c in d["capturas"].values():
        archivo = DESTINO / c["archivo"]
        if archivo.exists():
            with Image.open(archivo) as im:
                c["ancho"], c["alto"] = round(im.width / ESCALA), round(im.height / ESCALA)
    nuevo = json.dumps(d, ensure_ascii=False, indent=1)
    if nuevo != ruta.read_text(encoding="utf-8"):
        ruta.write_text(nuevo, encoding="utf-8", newline="\n")


def main():
    a = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    a.add_argument("--parte", choices=sorted({e["parte"] for e in ESCENAS.values()}))
    a.add_argument("--solo", nargs="+", default=[])
    a.add_argument("--lista", action="store_true")
    args = a.parse_args()
    if args.lista:
        for e in ESCENAS.values():
            print(f"{e['parte']:<11}{e['nombre']}")
        return 0
    desconocidas = set(args.solo) - set(ESCENAS)
    if desconocidas:
        a.error(f"No existen las escenas: {', '.join(sorted(desconocidas))}")
    elegidas = [e for e in ESCENAS.values() if e["imagen"] and (not args.parte or e["parte"] == args.parte) and (not args.solo or e["nombre"] in args.solo)]
    DESTINO.mkdir(exist_ok=True)
    fallas = 0
    with ServidorLocal(RAIZ) as url, sync_playwright() as pw:
        navegador = pw.chromium.launch(channel="msedge", headless=True)
        try:
            for e in elegidas:
                ctx = None
                try:
                    ctx, pg, zona = abrir_escena(navegador, url, e)
                    archivo = DESTINO / f"{e['nombre']}.webp"
                    w, h = tomar(pg, zona, archivo)
                    print(f"OK    {e['nombre']} {w}x{h}, {archivo.stat().st_size // 1024} kilobytes", flush=True)
                except Exception as falla:  # noqa: BLE001 - una escena que falla no detiene a las demás
                    fallas += 1
                    print(f"FALLA {e['nombre']}: {str(falla)[:400]}", flush=True)
                finally:
                    for c in navegador.contexts:
                        c.close()
        finally:
            navegador.close()
    escribir_tamanos()
    return 1 if fallas else 0


if __name__ == "__main__":
    sys.exit(main())
