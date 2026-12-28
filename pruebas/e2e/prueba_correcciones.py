# -*- coding: utf-8 -*-
"""Prueba de las correcciones del 22 de diciembre de 2026, en modo de demostración, con Microsoft Edge sin ventana y datos inventados:
las del director de diseño (Z01 a Z36, menos Z19, que espera la respuesta de Leonardo Ramírez) y los defectos de la segunda prueba
independiente (D-01 a D-20). Cada caso se comprueba como pide su informe. Los que ya tenían prueba están en prueba_diseno_movimiento.py:
Z12 en MV-18, Z14 en CM-09, Z16 y D-05 en MV-28, MV-29 y R10, D-01 en R1a a R1f, D-04 en R7b y D-07 en R-01.

Uso (desde comercial/sistema-comercial, con el entorno del backend):
  python -X utf8 pruebas/e2e/prueba_correcciones.py --salida <carpeta> [--parte revision|borradores|lectura|cifras|aspecto|impreso|telefono|plazos|teclado|captura|clics|toques|tardias|avisos]
Sin --parte corre todas. Las partes no dependen entre sí: pruebas/e2e/correr_partes.py las corre a la vez en un solo navegador.
"""
import datetime as dt
import re
import sys
import xml.etree.ElementTree as ET
import zipfile
from decimal import ROUND_HALF_UP, Decimal
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import prueba_diseno_movimiento as D  # noqa: E402
from grabadora_movimiento import esperado, mover  # noqa: E402
from prueba_diseno_movimiento import (FRANJA, JS_ALINEADO, JS_LUZ, PERDER, RAPIDO, RETENER, MORADO, NARANJA, E, abierta, activo, actividad, alta, bloque, caso, cerrar, confirmar, contraste,  # noqa: E402
                                      editar_cuenta, esperar_listo, estilo, filas, guardados, ir, lejos, llenar_cuenta, quieto, rect, revisar)

FALLAR = "e => sistemaComercialDemo.limitar({ solicitudes: 500, retryAfter: 0, estado: e })"
RECUPERAR = "sistemaComercialDemo.limitar({ solicitudes: 0 })"
# Todos los flujos contestan con ese estado, como la plataforma cuando el permiso venció o no alcanza (la simulación no sabe hacerlo). Las
# respuestas de los flujos empiezan con {"ok"; las de SharePoint simulado, no: ésas no se tocan
RESPONDER = """e => { const R = window.__Response ??= window.Response;
  const negada = JSON.stringify({ error: { code: e === 401 ? 'InvalidAuthenticationToken' : 'MisMatchingOAuthClaims', message: '' } });
  window.Response = e ? class extends R { constructor(c, i) { const f = String(c).startsWith('{"ok"'); super(f ? negada : c, f ? { ...i, status: e } : i); } } : R; }"""
RECHAZAR = "sistemaComercialDemo.alGuardar(() => new Promise((_, no) => { window.soltar = () => no(new TypeError('Se perdió la respuesta.')); }))"
FILTROS = ("responsable", "pais", "relacion", "tipo", "etapa")
VOLVER, CERRAR_AVISO = "#avisoTardio [data-aviso='accion']", "#avisoTardio [data-aviso='cerrar']"


# ---------- Ayudas ----------
def tipo(pg, lista):
    E.tipo(pg, lista); quieto(pg)


def cada_filtro(pg, hacer):
    """Llama a hacer(filtro) sin filtros y con cada opción de los cinco filtros, de una en una (27 vistas)."""
    hacer("sin filtros")
    for f in FILTROS:
        for op in pg.eval_on_selector_all(f"select[data-f='{f}'] option", "L => L.map(o => o.value).filter(Boolean)"):
            E.filtrar(pg, f, op); quieto(pg); hacer(f"{f}: {op}")
            E.filtrar(pg, f, ""); quieto(pg)


def horas(pg):
    return pg.eval_on_selector_all("[data-hora]", "es => es.filter(e => e.getBoundingClientRect().width).map(e => e.textContent)")


# ---------- Z01, D-02, D-08, D-09 y S-07: los borradores ----------
def z01(P):
    pg = P.abrir("registro", consulta=RAPIDO); tipo(pg, "Cuentas"); llenar_cuenta(pg, "Cuenta a medias")
    leer = lambda: [pg.input_value(s) if pg.locator(s).count() else None for s in ("#f-Title", "#f-Pais", "#f-TipoCuenta", "#f-Relacion")]
    lleno, perdidos = leer(), {}

    def paso(nombre, *acciones):
        for a in acciones:
            a(); lejos(pg); quieto(pg)
        if leer() != lleno:
            perdidos[nombre] = leer()
            tipo(pg, "Cuentas"); llenar_cuenta(pg, "Cuenta a medias")
    clic = lambda s: lambda: pg.click(s)
    actualizar = lambda: (pg.evaluate("document.body.dataset.listo = 'esperando'"), pg.click("#btnActualizar"), esperar_listo(pg))
    paso("cambiar el tema", clic("#btnTema")); paso("fijar el menú", clic("#btnFijar"), clic("#btnFijar")); paso("«Actualizar»", actualizar)
    paso("ir a otra sección y volver", clic("#menu-cuentas"), clic("#menu-registro")); paso("cambiar de tipo y volver", clic("#tipo-Contratos"), clic("#tipo-Cuentas"))
    paso("pulsar otra vez «Nuevo registro»", clic("#menu-registro")); paso("cambiar un filtro en la dirección", lambda: pg.evaluate("location.hash = 'vista=registro&relacion=Prospecto'"))
    paso("imprimir y volver", lambda: pg.evaluate("for (const que of ['beforeprint', 'afterprint']) dispatchEvent(new Event(que))"), clic("#menu-registro"))
    paso("revisar con errores y «Actualizar»", lambda: pg.select_option("#f-Pais", ""), clic("#btnRevisar"), lambda: pg.select_option("#f-Pais", "México"), actualizar)
    caso("Z01a", "D-02: con cuatro campos llenos, nueve acciones que antes borraban el formulario lo dejan igual", {}, perdidos)
    boton = lambda: pg.inner_text("#btnVaciar") if pg.locator("#btnVaciar").is_visible() else None
    pasos = [boton()]
    for _ in range(2):
        pg.click("#btnVaciar"); quieto(pg); pasos += [leer(), boton(), activo(pg)]
    caso("Z01b", "«Vaciar el formulario» lo limpia y el mismo botón recupera lo escrito", ["Vaciar el formulario", [""] * 4, "Recuperar lo escrito", "#btnVaciar", lleno, "Vaciar el formulario", "#btnVaciar"], pasos)
    # Una edición tiene su propio borrador; cancelar lo descarta, y «Nuevo registro» no vuelve a mostrarla (S-07)
    editar_cuenta(pg); original = pg.input_value("#f-GrupoEmpresarial"); pg.fill("#f-GrupoEmpresarial", "Grupo a medias"); actualizar(); quieto(pg); sigue = pg.input_value("#f-GrupoEmpresarial")
    pg.click("#menu-registro"); quieto(pg); nuevo = (pg.inner_text("#tituloVista").split("\n")[0].strip(), leer()); editar_cuenta(pg); vuelve = pg.input_value("#f-GrupoEmpresarial")
    pg.click("#btnCancelar"); quieto(pg); cerrar(pg); pg.click("#menu-registro"); quieto(pg); tras = pg.inner_text("#tituloVista").split("\n")[0].strip(); editar_cuenta(pg)
    caso("Z01c", "La edición tiene su propio borrador: sigue después de «Actualizar» y al volver a abrirla; «Cancelar» lo descarta y «Nuevo registro» muestra el alta, no la edición (S-07)",
         ("Grupo a medias", ("Nuevo registro", lleno), "Grupo a medias", "Nuevo registro", original), (sigue, nuevo, vuelve, tras, pg.input_value("#f-GrupoEmpresarial")))
    pregunta = lambda: pg.evaluate("() => { const e = new Event('beforeunload', { cancelable: true }); dispatchEvent(e); return e.defaultPrevented; }")
    con = pregunta(); pg.select_option("#selRol", "demo-oid-administra"); esperar_listo(pg); quieto(pg); pg.click("#menu-registro"); quieto(pg); tipo(pg, "Cuentas")
    caso("Z01d", "El navegador pregunta antes de salir si queda algo escrito; al cambiar de persona lo escrito se olvida y ya no pregunta", (True, [""] * 4, False), (con, leer(), pregunta()))
    llenar_cuenta(pg, "Cuenta que se guarda"); revisar(pg); confirmar(pg)
    caso("Z01e", "Después de guardar no queda nada pendiente", False, pregunta())


def d08_d09(P):
    pg = P.abrir("registro", consulta=RAPIDO); tipo(pg, "Cuentas"); llenar_cuenta(pg, "Primera de dos"); revisar(pg); pg.evaluate(RETENER); pg.click("#btnConfirmar"); pg.wait_for_selector("#btnConfirmar[disabled]")
    ir(pg, "actividades"); pg.click("#btnRegistrarActividad"); quieto(pg); pg.fill("#f-Title", "Actividad a medias")
    pg.evaluate("soltar()"); pg.wait_for_selector("#avisoTardio:not([hidden])"); esperar_listo(pg); quieto(pg)
    caso("D-08", "Lo que se empezó a escribir mientras se guardaba otro registro sigue en la pantalla, con el foco en su campo; un aviso dice qué se guardó", (0, "Actividad a medias", "#f-Title", True, [1, 1]),
         (pg.locator("#acuse").count(), pg.input_value("#f-Title"), activo(pg), "Se guardó la cuenta «Primera de dos» (" in pg.inner_text("#avisoTardio"), guardados(pg, "Cuentas", "Primera de dos")))
    pg = P.abrir("registro", consulta=RAPIDO); actividad(pg, "Rechazada en otra sección"); pg.evaluate(RECHAZAR); pg.click("#btnConfirmar"); pg.wait_for_selector("#btnConfirmar[disabled]")
    ir(pg, "cuentas"); donde = rect(pg, "#v-cuentas"); r = mover(pg, lambda: (pg.evaluate("soltar()"), pg.wait_for_selector("#avisoTardio:not([hidden])", timeout=6000)))
    sigue = (pg.locator("#v-cuentas").is_visible(), rect(pg, "#v-cuentas")[1] == donde[1], pg.inner_text("#avisoTardio p"), r["n"]); pg.click(VOLVER); pg.wait_for_selector("#errorFlujo"); quieto(pg)
    caso("D-09", "Si el guardado falla y la persona ya está en otra sección, sigue ahí sin que nada se mueva y un aviso lo dice; «Volver al formulario» la lleva al motivo y a lo que escribió",
         ((True, True, "No sabemos si se guardó la actividad «Rechazada en otra sección»: no llegó la respuesta del sistema.", 0), True, True, "Rechazada en otra sección", "#btnRevisar", False),
         (sigue, pg.locator("#errorFlujo").is_visible(), "No sabemos si se guardó" in pg.inner_text("#errorFlujo"), pg.input_value("#f-Title"), activo(pg), pg.locator("#avisoTardio").is_visible()))


def motivo_a_la_vista(P):
    """El formulario mide más que la confirmación: al volver a él, la página tiene que bajar hasta el motivo (el documento crece con el cambio)."""
    vistos = {}
    for alto in (768, 560):
        pg = P.abrir("registro", consulta=RAPIDO, alto=alto); actividad(pg, "Motivo a la vista"); pg.evaluate(PERDER); confirmar(pg, "#errorFlujo"); _, y, _, b = rect(pg, "#errorFlujo")
        vistos[alto] = (y >= 0 and b <= alto, activo(pg)); pg.click("#btnRevisar"); quieto(pg); _, y, _, b = rect(pg, "#btnConfirmar"); vistos[alto] += (y >= 0 and b <= alto, activo(pg))
        pg.click("#btnVolverEditar"); quieto(pg); _, y, _, b = rect(pg, "#btnRevisar"); vistos[alto] += (y >= 0 and b <= alto, activo(pg)); P.cerrar()
    caso("D-01b", "Si no llega la respuesta, el motivo queda dentro de la ventana; «Confirmar y guardar» y, al volver a editar, «Revisar y guardar» también, a 768 y 560 de alto",
         {a: (True, "#btnRevisar", True, "#btnConfirmar", True, "#btnRevisar") for a in vistos}, vistos)


def d01c(P):
    pg = P.abrir("registro", consulta=RAPIDO); actividad(pg, "Doble clic en la orilla")
    pg.dblclick("#btnConfirmar", position={"x": 10, "y": 15}); pg.wait_for_selector("#acuse", timeout=6000); esperar_listo(pg); quieto(pg)
    caso("D-01c", "Doble clic en la orilla izquierda de «Confirmar y guardar»: un registro y su acuse", ([1, 1], True), (guardados(pg, "Actividades", "Doble clic en la orilla"), pg.locator("#acuse").is_visible()))


def parte_borradores(P):
    for f in (z01, d08_d09, motivo_a_la_vista, d01c):
        bloque(f.__name__, f, P); P.cerrar()


# ---------- Z02, D-17, D-18 y S-03: la lectura que falla ----------
def z02(P):
    pg = P.abrir("cuentas", consulta=RAPIDO, registrar=False); ver = lambda: (pg.locator("#cuentas .acc").count(), horas(pg))
    antes = ver(); pg.evaluate(FALLAR, 503); pg.click("#btnActualizar"); pg.wait_for_selector("#avisoLectura:not([hidden])"); quieto(pg)
    con, texto = ver(), pg.inner_text("#avisoLecturaTexto"); pg.evaluate(RECUPERAR); pg.focus("#btnReintentar"); pg.keyboard.press("Enter"); pg.wait_for_selector("#avisoLectura", state="hidden"); quieto(pg)
    caso("Z02", "Si «Actualizar» falla, siguen las cuentas y su hora, con un aviso; «Volver a intentar» con el teclado lo quita y lleva el foco al título", (30, True, f"No se pudieron actualizar los datos. Sigues viendo los que se leyeron a las {antes[1][0][-5:]}.", "#tituloVista"),
         (con[0], con == antes, texto, activo(pg)))


def d17_d18(P):
    pg = P.abrir("cuentas", consulta=RAPIDO, registrar=False); entrar = lambda s: [b.inner_text() for b in pg.locator(f"{s} button").all() if b.is_visible()]
    pg.evaluate(RESPONDER, 401); pg.click("#btnActualizar"); pg.wait_for_selector("#avisoLectura:not([hidden])"); quieto(pg)
    leer = (re.sub(r"\d\d:\d\d", "HH:MM", pg.inner_text("#avisoLecturaTexto")), entrar("#avisoLectura"), pg.locator("#cuentas .acc").count())
    pg.evaluate(RESPONDER, None); pg.click("#menu-registro"); lejos(pg); quieto(pg); actividad(pg, "Con la sesión vencida"); pg.evaluate(RESPONDER, 401); confirmar(pg, "#errorFlujo")
    guardar = (pg.inner_text("#errorFlujo b"), entrar("#errorFlujo"), pg.input_value("#f-Title")); pg.evaluate(RESPONDER, None); ir(pg, "registros"); pg.evaluate(RESPONDER, 401); pg.click("#btnCsv"); pg.wait_for_selector("#mensajeDescarga"); quieto(pg)
    descargar = ("Tu sesión venció. Inicia sesión otra vez para seguir." in pg.inner_text("#mensajeDescarga"), entrar("#mensajeDescarga"))
    caso("D-17", "Con la sesión vencida (401), leer, guardar y descargar lo dicen y dan el botón para entrar; los datos y lo escrito siguen",
         (("Tu sesión venció. Inicia sesión otra vez para seguir. Sigues viendo los datos que se leyeron a las HH:MM.", ["Iniciar sesión"], 30), ("Tu sesión venció.", ["Iniciar sesión"], "Con la sesión vencida"), (True, ["Iniciar sesión"])), (leer, (guardar[0].strip(), *guardar[1:]), descargar))
    pg.evaluate(RESPONDER, 403); pg.evaluate("document.body.dataset.listo = 'esperando'"); pg.click("#btnActualizar"); esperar_listo(pg, "error"); quieto(pg)
    sin_permiso = (pg.inner_text("#v-estado h2"), pg.locator(".view:not([hidden])").count()); titulos = []
    for v, t in (("actividades", "Actividades"), ("cuentas", "Cuentas")):
        pg.click(f"#menu-{v}"); lejos(pg); quieto(pg); titulos.append((pg.inner_text("#tituloVista").split("\n")[0].strip() == t, pg.get_attribute("#menu [aria-current='page']", "data-v")))
    caso("D-18", "Sin permiso (403) sí se retiran los datos; aunque no haya datos, el título cambia con la sección que se elige", (("Sin permiso para consultar", 0), [(True, "actividades"), (True, "cuentas")]), (sin_permiso, titulos))


def s03(P):
    pg = P.abrir("cuentas"); n = lambda: pg.evaluate("sistemaComercialDemo.ejecuciones().filter(e => e.flujo === 'RC_Consultar').length"); antes = n()
    pg.evaluate("document.body.dataset.listo = 'esperando'"); pg.dblclick("#btnActualizar"); esperar_listo(pg); quieto(pg); pg.wait_for_timeout(300)
    caso("S-03", "Un doble clic en «Actualizar» lee los datos una sola vez", 1, n() - antes)


def parte_lectura(P):
    for f in (z02, d17_d18, s03):
        bloque(f.__name__, f, P); P.cerrar()


# ---------- Z04, Z05, Z21, Z22 y Z23: cifras conectadas y textos ----------
def z04(P):
    pg = P.abrir("renovaciones"); malos, vistos = {}, 0
    # Cuántos dice la frase de arriba y cuántos dice el título de su grupo en la lista
    numero = lambda: int(re.search(r"(\d+) próximos? pasos?", pg.inner_text("#v-renovaciones .casa-frase"))[1]) if "próximo" in pg.inner_text("#v-renovaciones .casa-frase") else 0

    def ver(filtro):
        nonlocal vistos
        if not pg.locator("#v-renovaciones").is_visible():
            return
        n = numero(); enlace = pg.locator("#btnTodosVencidos"); grupo = pg.locator("#pasosLista tbody[data-grupo='vencidos']"); dice = int(re.findall(r"\d+", grupo.locator(".casa-grupo").inner_text())[-1]) if grupo.count() else 0
        if enlace.count():
            texto = enlace.inner_text(); enlace.click(); quieto(pg); r = (texto, filas(pg, "#drCuerpo"), dice); cerrar(pg); vistos += 1; bien = (f"Ver los {n} próximos pasos vencidos", n, n)
        else:
            r, bien = (grupo.locator("tr.mover").count(), dice), (n, n)
        if r != bien:
            malos[filtro] = (r, bien)
    ver("sin filtros"); primero = numero()
    for i in range(1, pg.locator("select[data-f='responsable'] option").count()):
        E.filtrar(pg, "responsable", index=i); quieto(pg); ver(f"responsable {i}")
    E.quitar_filtros(pg); pg.keyboard.press("Escape"); quieto(pg)
    aire = pg.evaluate("() => { const [a, b] = document.querySelectorAll('#pasosLista tbody'), g = b.querySelector('.casa-grupo th').getBoundingClientRect(), t = document.createRange(); t.selectNodeContents(b.querySelector('.casa-grupo th b')); const r = t.getBoundingClientRect(), n = b.rows[1].getBoundingClientRect(); return [r.top - a.getBoundingClientRect().bottom, n.top - r.bottom].map(Math.round); }")
    caso("Z04a", "La frase, el título del grupo y «Ver los…» dicen los mismos próximos pasos vencidos y abren todos, sin filtro y con cada responsable; el grupo que sigue se distingue (S-08)", (True, {}, True, True), (primero == 13, malos, vistos > 0, aire[0] >= 16 and aire[0] > aire[1]))
    oye, ve = {}, {}
    for v in ("cuentas", "actividades", "registros"):
        pg.click(f"#menu-{v}"); lejos(pg)
        for paso, hacer in (("filtrar", lambda: E.filtrar(pg, "responsable", index=1)), ("quitar", lambda: E.quitar_filtros(pg))):
            quieto(pg); hacer(); quieto(pg); pg.wait_for_timeout(80); oye[f"{v}: {paso}"], ve[f"{v}: {paso}"] = pg.text_content("#anuncio"), f"Mostrando {pg.inner_text('#conteo').strip()}."
        pg.keyboard.press("Escape")
    caso("Z04b", "El lector de pantalla oye el contador que se ve al filtrar y al quitar los filtros: en Cuentas, cuentas", (ve, "Mostrando 30 de 30 cuentas."), (oye, oye["cuentas: quitar"]))


def z05_z22(P):
    pg = P.abrir("reporte"); malas, ceros, vistas = {}, {}, 0
    n = lambda t: Decimal(t.replace(",", ""))

    def ver(filtro):
        nonlocal vistas
        if not pg.locator("#repKpis").is_visible():
            return
        vistas += 1; det, val = pg.inner_text("#repKpis [data-cifra='anualizada'] .det"), pg.inner_text("#repKpis [data-cifra='anualizada'] .val")
        m = re.fullmatch(r"([\d.,]+) por 12(?:, más ([\d.,]+))?", det.strip())
        if m and (n(m[1]) * 12 + n(m[2] or "0")).quantize(Decimal(1), ROUND_HALF_UP) != n(val) or (not m and "Sin contratos" not in det) or (m and m[2] == "0"):
            malas[filtro] = (det, val)
    cada_filtro(pg, ver)
    caso("Z05", "En las 27 vistas del reporte, la operación escrita en «Cartera anualizada» da el total y nunca dice «más 0»", ({}, True), (malas, vistas >= 27))
    pg = P.abrir(); vistas = 0

    def cero(filtro):
        nonlocal vistas
        if not pg.locator("#comoVa").is_visible():
            return
        for cual in D.PARTES_TABLERO:
            E.parte(pg, cual); vistas += 1; c = pg.evaluate("[...document.querySelectorAll('#v-tablero button.casa-num, #v-tablero button.casa-barra')].filter(b => (b.querySelector('.barra-valor') || b).textContent.trim() === '0').length")
            if c:
                ceros[f"{filtro} {cual}"] = c
    cada_filtro(pg, cero)
    caso("Z22", "En las 27 vistas del tablero, con sus tres partes, ningún cero se puede pulsar", ({}, True), (ceros, vistas >= 81))


# Las tablas por etapa como se leen: cuánto suman los renglones de cada total del pie, si algo no cuadra y si la nota está debajo de la tabla
JS_POR_ETAPA = r"""s => { const t = document.querySelector(s); if (!t || !t.offsetParent) return null;
  let nota = false; for (let e = t.parentElement.nextElementSibling; e?.matches('p'); e = e.nextElementSibling) nota ||= e.textContent === 'Las cifras van redondeadas a miles; el total se calcula sin redondear.';
  if (!t.tFoot) return { malas: [], nota }; // con una etapa elegida no van los totales, que son de todas: tampoco su nota
  // Una celda vacía no suma nada: en Oportunidades «Puede entrar» sólo lo dice lo que sigue abierto
  const n = c => (c.textContent.trim() ? Number(c.textContent.replace(/[^\d-]/g, '')) || 0 : null), dos = r => [n(r.cells[r.cells.length - 2]), n(r.cells[r.cells.length - 1])];
  const filas = [...t.tBodies[0].rows].map(r => [/^Cerrado/.test(r.cells[0].textContent), ...dos(r)]), pie = Object.fromEntries([...t.tFoot.rows].map(r => [r.dataset.grupo, dos(r)]));
  const suma = (que, k) => filas.filter(que).reduce((a, f) => a + f[k + 1], 0), malas = [];
  for (const [g, que] of [['abiertas', f => !f[0]], ['cerradas', f => f[0]], ['total', () => true]]) if (pie[g]) for (const k of [0, 1]) if (pie[g][k] != null && suma(que, k) !== pie[g][k]) malas.push([g, suma(que, k), pie[g][k]]);
  if (pie.cerradas) for (const k of [0, 1]) if (pie.total[k] != null && pie.abiertas[k] + pie.cerradas[k] !== pie.total[k]) malas.push(['abiertas y cerradas', pie.abiertas[k] + pie.cerradas[k], pie.total[k]]);
  return { malas, nota }; }"""


def d31(P):
    pg = P.abrir("oportunidades"); vistos = {}
    for v, tabla in (("oportunidades", "#e-tabla"), ("reporte", "#repEmbudo")):
        ir(pg, v); r = {"sin explicar": {}, "de más": [], "con nota": 0, "vistas": 0}

        def ver(filtro):
            t = pg.evaluate(JS_POR_ETAPA, tabla)
            if t is None:
                return
            r["vistas"] += 1; r["con nota"] += t["nota"]
            if t["malas"] and not t["nota"]:
                r["sin explicar"][filtro] = t["malas"]
            if t["nota"] and not t["malas"]:
                r["de más"].append(filtro)
        cada_filtro(pg, ver); vistos[v] = (r["sin explicar"], r["de más"], r["con nota"] > 0, r["vistas"] > 20); print("     ", v, r["vistas"], "vistas;", r["con nota"], "con la nota")
    caso("D-31", "En las dos tablas por etapa (Oportunidades y Reporte para Dirección), sin filtros y con cada opción de los cinco filtros, los renglones suman su total o una nota dice que es por el redondeo; si suman, no hay nota",
         {v: ({}, [], True, True) for v in vistos}, vistos)


def z21_z23(P):
    pg = P.abrir("registros", consulta=RAPIDO); pg.select_option("#selLista", "Cuentas"); quieto(pg); con = pg.locator("#tabla .completar").count(); pg.select_option("#selCompletar", "1"); quieto(pg)
    cortados = pg.eval_on_selector_all("#tabla td.fija2 .c1", "cs => cs.filter(c => c.scrollWidth > c.clientWidth + 1).length")
    caso("Z21", "«Sólo por completar» no repite la insignia en cada renglón y el nombre se lee completo", (True, 0, True, 0), (con > 0, pg.locator("#tabla .completar").count(), filas(pg, "#tabla") > 0, cortados))
    pg.select_option("#selCompletar", ""); pg.select_option("#selLista", "Contratos"); quieto(pg); pg.locator("#tabla tbody .casa-abre").first.click(); quieto(pg)
    venc = pg.eval_on_selector_all("#drCuerpo dt", "ds => ds.filter(d => /vencimiento/i.test(d.textContent)).map(d => d.textContent)"); cerrar(pg)
    ir(pg, "oportunidades"); pg.click("#sub-tablero"); quieto(pg); avisos = pg.locator(".ver-tarjetas").all_inner_texts()
    alta(pg); textos = pg.inner_text("#v-registro"); llenar_cuenta(pg, "Cuenta del historial"); revisar(pg); confirmar(pg); textos += pg.inner_text("#acuse")
    pg.select_option("#selRol", "demo-oid-consulta"); esperar_listo(pg); quieto(pg); ir(pg, "cuentas")
    caso("Z23", "«Vencimiento» se escribe una vez en la ficha del contrato, la columna dice cuántas tarjetas faltan, se dice «historial» y no «bitácora», y las tarjetas de Consulta no repiten que no ve contactos",
         (1, True, False, True, 0), (sum(1 for x in venc if x.strip() in ("Vencimiento", "Fecha de vencimiento")), bool(avisos) and all(re.match(r"Ver (la que falta|las \d+ que faltan)$", a) for a in avisos), "bitácora" in textos, "historial" in textos, pg.inner_text("#cuentas").count("no visibles para tu rol")))


def parte_cifras(P):
    for f in (z04, z05_z22, d31, z21_z23):
        bloque(f.__name__, f, P); P.cerrar()


# ---------- Z06, Z07, Z11, Z13, Z15, Z17, Z18, Z20, Z26 y Z27 (D-06): cómo se ve ----------
JS_BAJOS = "() => { " + JS_LUZ + """ const malos = {}, w = document.createTreeWalker(document.querySelector('#app'), NodeFilter.SHOW_TEXT); let n;
  while ((n = w.nextNode())) { const e = n.parentElement; if (!n.textContent.trim() || e.closest('svg, [hidden], .casa-oculto, option, :disabled')) continue;
    const g = document.createRange(); g.selectNodeContents(n); const r = g.getBoundingClientRect(), s = getComputedStyle(e); if (!r.width || s.visibility === 'hidden' || s.opacity === '0') continue;
    const c = contraste(e); if (c < 4.5) malos[`${e.className || e.tagName} «${n.textContent.trim().slice(0, 24)}»`] = c; }
  return malos; }"""


# Cada parte de una barra contra lo que tiene detrás: si no se distingue, parece que no hay datos. El amarillo es el del semáforo de la casa: su barra siempre está
# completa, lleva el número encima (se mide como texto en Z06) y su nombre en la leyenda
JS_TRAMOS = "() => { " + JS_LUZ + """ return Object.fromEntries([...document.querySelectorAll('#rep .rep-tramo, #rep .rep-seg:not(.seg-Amarillo), #rep .meta-barra i')].filter(e => e.checkVisibility()).map(e => { const a = lum(rgba(getComputedStyle(e).backgroundColor)), b = lum(fondo(e.parentElement)); return [e.className, Math.round((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) * 100) / 100]; }).filter(([, c]) => c < 3)); }"""


def reporte_oscuro(P):
    malos = {}
    for tema in ("light", "dark"):
        pg = P.abrir("reporte", tema=tema, reducido=True, consulta=RAPIDO); r = pg.evaluate(JS_TRAMOS)
        if r or not pg.locator("#rep .tramo-prospectos").count():
            malos[tema] = r
        P.cerrar()
    caso("REP-01", "En el Reporte para Dirección cada parte de una barra se distingue de lo que tiene detrás con 3 a 1 o más, en claro y en oscuro", {}, malos)


def z06(P):
    malos = {}

    def ver(donde):
        r = pg.evaluate(JS_BAJOS)
        if r:
            malos[donde] = r
    for tema in ("light", "dark"):
        pg = P.abrir(tema=tema, reducido=True, consulta=RAPIDO)
        E.filtrar(pg, "relacion", index=1); quieto(pg)
        for v in E.VISTAS:
            ir(pg, v); lejos(pg); quieto(pg); ver(f"{tema}: {v}")
        pg.click("#menu-registro"); quieto(pg)
        for t in ("Oportunidades", "Cuentas", "Contactos", "Actividades", "Contratos"):
            tipo(pg, t)
            if pg.locator("#f-Servicio").count():
                pg.select_option("#f-Servicio", index=1)
            if pg.locator("#f-Etapa").count():
                pg.select_option("#f-Etapa", "Propuesta enviada")
            for m in ("#f-HonorarioEsperado", "#f-Honorario"):
                if pg.locator(m).count():
                    pg.fill(m, "35000")
            ver(f"{tema}: alta de {t}"); pg.click("#btnRevisar"); quieto(pg); ver(f"{tema}: {t} con errores")
        tipo(pg, "Cuentas"); llenar_cuenta(pg, "Cuenta del contraste"); revisar(pg); ver(f"{tema}: confirmación"); confirmar(pg); lejos(pg); ver(f"{tema}: acuse")
        P.cerrar()
    caso("Z06", "Ningún texto baja de 4.5 a 1 en las ocho secciones con un filtro puesto ni en los estados del formulario, en claro y en oscuro", {}, malos)


def z07_z18(P):
    pg = P.abrir("cuentas")
    r = pg.evaluate("""() => { const orillas = (s, lado) => new Set([...document.querySelectorAll('#tablaCuentas .acc')].map(f => { const g = document.createRange(), e = f.querySelector(s); g.selectNodeContents(e.firstElementChild?.matches('button') ? e.firstElementChild : e.firstChild); return Math.round(g.getBoundingClientRect()[lado]); })).size;
      return [document.querySelectorAll('#tablaCuentas .acc').length > 20, orillas('.c-nombre', 'left'), ...['.c-ops', '.c-cts', '.c-mes', '.c-vez'].map(s => orillas(s, 'right'))]; }""")
    alta(pg); tipo(pg, "Oportunidades"); pg.select_option("#f-Etapa", "Propuesta enviada"); quieto(pg); aire = pg.evaluate("() => { const c = document.querySelector('#formCriterio').getBoundingClientRect(); return [Math.round(c.top - document.querySelector('#f-Etapa').getBoundingClientRect().bottom), Math.round(document.querySelector('[data-campo=HonorarioEsperado] label').getBoundingClientRect().top - c.bottom)]; }")
    elegido = estilo(pg, "#secciones [aria-current='page']", "background-color")[0]
    caso("Z07", "En Cuentas los nombres empiezan en la misma línea y cada columna de números termina en la suya; lo que pide la etapa va pegado a ella y separado del campo que sigue", ([True, 1, 1, 1, 1, 1], True), (r, 0 < aire[0] < aire[1]))
    caso("Z15", "El tipo de alta elegido no compite con «Revisar y guardar»: ni el morado lleno ni el naranja del botón principal", (True, NARANJA), (elegido not in (MORADO, NARANJA), estilo(pg, "#btnRevisar", "background-color")[0]))
    ir(pg, "renovaciones"); JS = "es => es.filter(e => parseFloat(getComputedStyle(e).borderLeftWidth) > 1).length"; franjas = pg.eval_on_selector_all("#pasosLista :is(tr, td), #cambiosLista :is(tr, td), #alertasRenovacion", JS); n = pg.locator("#pasosLista tr.mover").count()
    ir(pg, "registros"); pg.locator("#tabla tbody .casa-abre").first.click(); quieto(pg); franjas += pg.eval_on_selector_all(".historial li", JS); m = pg.locator(".historial li").count()
    caso("Z18", "Los pasos, los cambios de etapa y el historial no llevan franja de color a un lado", (0, True, True), (franjas, n > 0, m > 0)); cerrar(pg)
    pg.keyboard.press("Tab"); pg.focus("#saltar"); pg.keyboard.press("Enter"); quieto(pg); pg.evaluate("document.querySelector('#principal').focus()")
    caso("Z26", "El contenido recibe el foco sin un recuadro alrededor de toda la página", ("#principal", "none"), (activo(pg), estilo(pg, "#principal", "outline-style")[0]))
    # El tema se pone antes de pintar: en «interactive» todavía no corren los programas de la página
    pg = P.abrir(tema="dark", guion="document.addEventListener('readystatechange', () => { window.__temas = [...(window.__temas || []), document.documentElement.dataset.bsTheme]; });")
    caso("Z20", "Con el tema oscuro guardado, la página ya es oscura antes de pintarse por primera vez", "dark", pg.evaluate("window.__temas[0]"))


def z27(P):
    """Las tablas del tablero y el pie del embudo a cinco anchos. Z11, Z13 y Z17 eran del cuadro emergente y de los ejes de la gráfica anterior: las barras escriben su valor y no llevan ninguno."""
    malas = {}
    for ancho in (1366, 768, 601, 600, 390):
        pg = P.abrir(ancho=ancho, alto=900); r = {}
        for cual, t in (("oportunidades", "#pipelineGrupos"), ("seguimiento", "#porResponsable")):
            E.parte(pg, cual); r[t] = pg.evaluate(JS_ALINEADO, t)
        ir(pg, "oportunidades"); r["pie del embudo"] = pg.evaluate(JS_ALINEADO, "#e-tabla tfoot")
        malas.update({f"{k}-{ancho}": v for k, v in r.items() if not v["n"] or v["peor"] > 1 or v["area"] < 32}); P.cerrar()
    caso("Z27", "D-06: en las tablas del tablero y en el pie del embudo, el nombre y sus números van a la misma altura (un píxel o menos), a cinco anchos, y lo que se pulsa mide 32 o más", {}, malas)


def parte_aspecto(P):
    for f in (z06, reporte_oscuro, z07_z18, z27):
        bloque(f.__name__, f, P); P.cerrar()


# ---------- Z09: el reporte impreso ----------
def z09(P):
    pg = P.abrir("reporte"); hojas, vistas = {}, 0

    def ver(filtro):
        nonlocal vistas
        if pg.locator("#rep").is_visible():
            vistas += 1; n = len(re.findall(rb"/Type\s*/Page(?!s)", pg.pdf(prefer_css_page_size=True, print_background=True)))
            if n != 1:
                hojas[filtro] = n
    cada_filtro(pg, ver)
    pg.emulate_media(media="print")
    pie = pg.evaluate("() => { const f = [...document.querySelectorAll('#rep tfoot td, #rep tfoot th')]; return [f.length > 0, f.every(c => Number(getComputedStyle(c).fontWeight) >= 600)]; }")
    caso("Z09", "El reporte sale en una sola hoja sin filtros y con cada una de las opciones de los cinco filtros, y sus totales van en negrita", ({}, True, [True, True]), (hojas, vistas >= 27, pie))


# ---------- Z08, Z10, Z24, Z25, Z31, D-15 y D-16: el teléfono y lo que recibe el foco ----------
# Lo que tiene el foco se ve entero: ninguna de sus orillas queda fuera de la ventana ni debajo de otra cosa. El renglón siguiente de su
# misma celda no la tapa: el área del enlace es más alta que su texto (32 píxeles)
JS_FOCO = """() => { const e = document.activeElement; if (!e || e === document.body) return null; const r = e.getBoundingClientRect(), quien = (e.id ? '#' + e.id : e.className || e.tagName) + ' «' + (e.textContent || '').trim().slice(0, 18) + '»';
  if (!r.width || !r.height) return quien + ' sin tamaño'; if (e.matches('[role=region], #principal') || r.height > innerHeight * 0.6) return null;
  const alto = Math.min(r.height, 32) / 2 - 3, puntos = [[r.left + 3, r.top + 3], [r.left + 3, r.bottom - 3], [Math.min(r.right, r.left + 120) - 3, r.top + r.height / 2]];
  for (const [x, y] of puntos) { if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) return quien + ' fuera de la ventana'; const t = document.elementFromPoint(x, y); if (!t || !(e === t || e.contains(t) || t.contains(e) || t.closest('label')?.contains(e) || e.closest('td, th, li')?.contains(t))) return quien + ' debajo de ' + (t?.id || t?.className || t?.tagName); }
  return null; }"""


def recorrer(pg, veces, tecla="Tab"):
    malos = []
    for _ in range(veces):
        pg.keyboard.press(tecla); pg.evaluate("() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))")
        m = pg.evaluate(JS_FOCO)
        if m and m not in malos:
            malos.append(m)
    return malos


def z31(P):
    for ancho, alto in ((1366, 768), (768, 1024), (390, 844)):
        pg = P.abrir(ancho=ancho, alto=alto); malos = {}
        for v in E.VISTAS:
            ir(pg, v); pg.evaluate("document.querySelector('#btnMenu').offsetWidth ? document.querySelector('#btnMenu').focus() : document.querySelector('#btnTema').focus()")
            r = recorrer(pg, 45) + recorrer(pg, 30, "Shift+Tab")
            if r:
                malos[v] = r[:6]
        caso(f"Z31-{ancho}", f"Con el tabulador, de ida y de regreso, lo que recibe el foco se ve completo en las ocho secciones a {ancho} (D-15 y S-06)", {}, malos)
        ir(pg, "registros"); malas = {}
        for lista in ("Oportunidades", "Cuentas"):
            pg.select_option("#selLista", lista); quieto(pg); n = pg.locator("#tabla thead button").count(); pg.locator("#tabla thead button").first.focus(); r = recorrer(pg, n + 3) + recorrer(pg, n + 3, "Shift+Tab")
            if r:
                malas[lista] = r[:6]
        caso(f"Z31-{ancho}-titulos", f"Los títulos de todas las columnas de Registros se ven completos al recibir el foco, a {ancho}", {}, malas); P.cerrar()


# ---------- Z35 y Z36: los plazos de Renovaciones con su lista, y el ancho de la página ----------
def z35(P):
    ve = """() => { const c = document.querySelector('#cabecera'), techo = getComputedStyle(c).position === 'sticky' ? c.getBoundingClientRect().bottom : 0, bien = e => { const r = e.getBoundingClientRect(); return r.top >= techo - 0.5 && r.bottom <= innerHeight + 0.5; };
      const b = document.activeElement; return [b.dataset.b, bien(b), bien(document.querySelector('#renTabla tbody tr'))]; }"""
    malos, tipos = {}, set()
    for reducido in (False, True):
        for ancho, alto in ((390, 664), (390, 844), (430, 932), (844, 390), (768, 1024), (820, 1180), (1024, 768), (1100, 800), (1180, 820), (1366, 768), (1440, 900), (1920, 950)):
            pg = P.abrir("renovaciones", ancho=ancho, alto=alto, reducido=reducido); quien = f"{ancho} por {alto}{', reducido' if reducido else ''}"
            con = pg.eval_on_selector_all("#ren .plazo", "bs => bs.filter(b => b.dataset.n !== '0').map(b => b.dataset.b)")
            for i, k in enumerate((con[0], con[-1])):
                lejos_ = pg.evaluate("document.querySelector('#ren').getBoundingClientRect().bottom > innerHeight * 0.6"); r = mover(pg, lambda: pg.click(f"#ren .plazo[data-b='{k}']")); que = "compartido" if lejos_ else "fundido"; tipos.add((que, reducido))
                bien = ([k, True, True], [esperado(que, reducido, None if lejos_ else "#renZona")]); v = (pg.evaluate(ve), r["resumen"])
                if v != bien:
                    malos[f"{quien}: {k}, clic {i + 1}"] = v
            pg.click("#btnTodosPlazos"); quieto(pg); v = pg.evaluate(ve)
            if v[:2] != [con[-1], True] or pg.locator("#ren [aria-pressed='true']").count():
                malos[f"{quien}: ver todos"] = v
            P.cerrar()
    caso("Z35", "Pulsar un plazo de Renovaciones deja a la vista el plazo y su primer contrato en doce tamaños de ventana, también con el teléfono acostado; si no caben, los plazos suben en una sola pieza (300 milisegundos; con «reducir movimiento» no viajan) y «Ver todos los plazos» regresa a ellos",
         ({}, {("compartido", False), ("fundido", False), ("compartido", True), ("fundido", True)}), (malos, tipos))
    pg = P.abrir("renovaciones"); m = pg.evaluate("() => { const [a, r, t] = ['#contratosPorVencer', '#cambiosEtapa', '#proximosPasos'].map(s => document.querySelector(s).getBoundingClientRect()); return [Math.abs(a.top - r.top) < 1, a.right < r.left, t.top > a.bottom]; }")
    caso("Z35-escritorio", "A 1366, los contratos van a la izquierda, los cambios de etapa a su derecha y los próximos pasos debajo", [True, True, True], m)


def z36(P):
    """Con la barra de desplazamiento a la vista: Playwright la esconde, y por eso esta prueba abre su propio navegador."""
    P.cerrar(); nav = P.nav.browser_type.launch(channel="msedge", headless=True, ignore_default_args=["--hide-scrollbars"])
    try:
        Q = D.Paginas(nav, P.url); pg = Q.abrir(ancho=1366, alto=1400); anchos = {}
        for v in E.VISTAS:
            ir(pg, v); anchos[v] = pg.evaluate("Math.round(document.querySelector('#cabecera').getBoundingClientRect().width)")
        # El embudo cabe entero en esa ventana: ahí es donde quedaba la franja vacía al abrir una ficha
        ir(pg, "oportunidades"); sobra = pg.evaluate("document.documentElement.scrollHeight <= innerHeight"); pg.locator("#v-oportunidades .casa-num").first.click(); quieto(pg)
        velo = pg.evaluate("() => { const r = document.querySelector('#scrim').getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom, document.documentElement.clientWidth, getComputedStyle(document.body).overflowY, getComputedStyle(document.documentElement).scrollbarGutter]; }")
        caso("Z36", "Con la barra de desplazamiento a la vista, a 1366 por 1400, el encabezado mide lo mismo en las ocho secciones; con una ficha abierta, el velo llega hasta la barra y no queda una franja vacía",
             ({v: 1351 - 224 for v in E.VISTAS}, True, [0, 0, 1351, 1400, 1351, "scroll", "auto"]), (anchos, sobra, velo))
        Q.cerrar()
    finally:
        nav.close()


def telefono(P):
    pg = P.abrir("actividades", ancho=390, alto=844)
    largo = pg.evaluate("""() => { const bs = [...document.querySelectorAll('#tablaActividades tbody .casa-abre')], b = bs.reduce((a, x) => (x.textContent.length > a.textContent.length ? x : a)); const g = document.createRange(); g.selectNodeContents(b);
      return [b.textContent.length >= 30, new Set([...g.getClientRects()].map(r => Math.round(r.top))).size]; }""")
    caso("Z08", "A 390, el nombre de cuenta más largo de Actividades cabe en un renglón", [True, 1], largo)
    ir(pg, "renovaciones"); m = pg.evaluate("""() => { const t = document.querySelector('#renTabla'), caja = t.closest('.casa-hoja > *').getBoundingClientRect(), der = e => { const g = document.createRange(); g.selectNodeContents(e); return Math.round(g.getBoundingClientRect().right); };
      const filas = [...t.tBodies[0].rows], pies = [...t.tFoot.rows]; return [Math.max(...filas.map(f => Math.round(caja.right - f.getBoundingClientRect().right))) <= 2, new Set(filas.concat(pies).map(f => der(f.cells[f.cells.length - 1]))).size]; }""")
    caso("D-16", "A 390, los renglones de Renovaciones llegan a la orilla y los importes terminan en el mismo píxel que su total", [True, 1], m)
    ir(pg, "cuentas"); busca = pg.eval_on_selector("#buscaCuenta", "b => [Math.round(b.getBoundingClientRect().width), b.parentElement.clientWidth]"); largos = pg.eval_on_selector_all("#cuentas .casa-abre", "L => L.map(e => e.textContent.length)"); c = []
    for i in (largos.index(min(largos)), largos.index(max(largos))):
        pg.locator("#cuentas .casa-abre").nth(i).click(); quieto(pg); c.append(pg.eval_on_selector("#drCerrar", "b => [b.scrollWidth <= b.clientWidth, b.getBoundingClientRect().right <= innerWidth, b.getAttribute('aria-label'), Math.round(b.getBoundingClientRect().width)]")); cerrar(pg)
    caso("Z24", "A 390, el buscador ocupa todo el ancho y el botón de cerrar la ficha mide 44 y dice qué hace, sin encogerse con el nombre más largo", ([358, 358], [True, True, "Cerrar la ficha"], c[0][3]), (busca, c[1][:3], c[1][3]))
    ir(pg, "reporte"); m = pg.evaluate("""() => { const t = document.querySelector('#repPasos'), caja = t.parentElement; const ds = [...t.querySelectorAll('td')].filter(d => d.textContent.trim()); return [caja.scrollWidth <= caja.clientWidth + 1, ds.length > 0, ds.filter(d => { const r = d.getBoundingClientRect(); return !r.width || r.right > innerWidth; }).length]; }""")
    caso("Z25", "A 390, «Próximos pasos» del reporte se lee completo, sin desplazarse a lo ancho", [True, True, 0], m)
    ir(pg, "tablero"); pg.focus("#btnMenu"); pg.keyboard.press("Tab"); sigue = activo(pg); pg.click("#btnMenu"); quieto(pg); con = pg.evaluate("[document.querySelector('#cuerpo').inert, document.querySelector('#lateral').contains(document.activeElement)]")
    pg.keyboard.press("Escape"); quieto(pg); sin = pg.evaluate("[document.querySelector('#cuerpo').inert, getComputedStyle(document.querySelector('#lateral')).visibility]")
    caso("Z10", "A 390, el menú cerrado no recibe el tabulador (después de su botón sigue «Filtrar»); abierto, lo que tapa tampoco", ("#btnFiltros", [True, True], [False, "hidden"]), (sigue, con, sin))


def parte_telefono(P):
    for f in (telefono, z31):
        bloque(f.__name__, f, P); P.cerrar()


# ---------- Z28 a Z30, Z32 y Z34; D-03 y D-11 a D-14: el teclado y los clics repetidos ----------
def z28(P):
    # En una ventana alta, donde la lista de la etapa ya se ve y nada se mueve
    pg = P.abrir("oportunidades", alto=1200); etapa = lambda: pg.input_value("select[data-f='etapa']"); malos = {}
    for k in ("Reunión agendada", "Propuesta enviada"):
        for ms in (260, 400, 700):
            ir(pg, "oportunidades"); a = rect(pg, f"#e-tabla .casa-barra[data-k='{k}']"); x, y = (a[0] + a[2]) / 2, (a[1] + a[3]) / 2
            pg.mouse.click(x, y); pg.wait_for_timeout(ms); con = etapa(); avisos = pg.locator("#puesto-etapa").count(); pg.mouse.click(x, y); quieto(pg)
            if (con, avisos, etapa()) != (k, 1, ""):
                malos[f"{k} {ms}"] = (con, avisos, etapa())
                pg.eval_on_selector("#btnQuitar", "b => b.click()"); quieto(pg)
    caso("Z28", "D-11: dos clics en el mismo punto de una barra, separados 260, 400 y 700 milisegundos, ponen y quitan el mismo filtro; lo puesto se dice una vez, debajo del título", {}, malos)
    # A 768 de alto el embudo viaja y en ese punto queda otra cosa: con un doble clic, el segundo caía en la lista y abría una ficha que nadie pidió
    pg = P.abrir("oportunidades"); malos = {}
    for ms in (120, 330, 450):
        ir(pg, "oportunidades"); a = rect(pg, "#e-tabla .casa-barra[data-k='Reunión agendada']"); pg.mouse.move((a[0] + a[2]) / 2, (a[1] + a[3]) / 2); pg.mouse.down(); pg.mouse.up(); pg.wait_for_timeout(ms); pg.mouse.down(click_count=2); pg.mouse.up(click_count=2); quieto(pg)
        v = pg.input_value("select[data-f='etapa']"), pg.locator("#drawer:not([hidden])").count(), pg.locator("#deLaEtapaLista").is_visible(); malos.update({ms: v} if v != ("Reunión agendada", 0, True) else {})
        cerrar(pg) if v[1] else None; pg.eval_on_selector("#btnQuitar", "b => b.click()"); quieto(pg)
    pg.click("#e-tabla .casa-barra[data-k='Reunión agendada']"); quieto(pg); pg.locator("#deLaEtapaLista .casa-abre").first.click(); quieto(pg); abre = pg.locator("#drawer:not([hidden])").count(); cerrar(pg)
    caso("Z28b", "Si el embudo viajó, el segundo clic de un doble clic no cuenta: queda la etapa con su lista y no se abre ninguna ficha; un clic después sí la abre", ({}, 1), (malos, abre))


def z29(P):
    pg = P.abrir("registros", consulta=RAPIDO); focos = {}
    for b in ("#btnCsv", "#btnExcel"):
        pg.focus(b); pg.keyboard.press("Enter"); pg.wait_for_selector("#mensajeDescarga"); quieto(pg); focos[b] = activo(pg); pg.select_option("#selLista", "Cuentas"); quieto(pg)
    caso("Z29", "D-12: después de descargar con el teclado, el foco sigue en el botón", {"#btnCsv": "#btnCsv", "#btnExcel": "#btnExcel"}, focos)


DESCARGAS = "sistemaComercialDemo.exportarListas().Movimientos.filter(m => m.campos.Accion === 'Descargar').length"
APAGADOS = "() => ['#btnExcel', '#btnCsv'].map(b => document.querySelector(b).ariaDisabled === 'true')"


def d27(P):
    pg = P.abrir("registros", consulta=RAPIDO); bajadas, malos = [], {}; pg.on("download", lambda d: bajadas.append(d.suggested_filename))

    def contar(nombre, hacer, espera=(1, 1)):
        antes = len(bajadas), pg.evaluate(DESCARGAS); hacer(); pg.wait_for_timeout(700); quieto(pg)
        r = len(bajadas) - antes[0], pg.evaluate(DESCARGAS) - antes[1]
        if r != espera:
            malos[nombre] = r

    def clics(b, *esperas):
        a = rect(pg, b); pg.mouse.move((a[0] + a[2]) / 2, (a[1] + a[3]) / 2); pg.mouse.down(); pg.mouse.up()
        for ms in esperas:
            pg.wait_for_timeout(ms); pg.mouse.down(); pg.mouse.up()

    def sostenida(b):
        pg.focus(b)
        for _ in range(28):
            pg.keyboard.down("Enter"); pg.wait_for_timeout(35)
        pg.keyboard.up("Enter")

    def tardando(b, otro):
        pg.evaluate(RETENIDAS, DESCARGA); clics(b); pedida(pg); estados.append(pg.evaluate(APAGADOS))
        pg.evaluate("document.body.dataset.listo = 'esperando'"); pg.click("#btnActualizar"); esperar_listo(pg); quieto(pg); clics(b, 900); estados.append(pg.evaluate(APAGADOS))
        if otro:
            E.filtrar(pg, "etapa", "Negociación"); quieto(pg); estados.append(pg.evaluate(APAGADOS)); clics(b); pg.wait_for_timeout(100); E.filtrar(pg, "etapa", ""); quieto(pg)
        pg.evaluate(SOLTAR)
    estados = []
    for b in ("#btnCsv", "#btnExcel"):
        for ms in (90, 260, 480):
            contar(f"{b} a {ms}", lambda: clics(b, ms))
        contar(f"{b} a 900", lambda: clics(b, 900), (2, 2)); contar(f"{b} con Entrar sostenida", lambda: sostenida(b))
        contar(f"{b} sin respuesta", lambda: tardando(b, False)); contar(f"{b} con otro filtro", lambda: tardando(b, True), (2, 2)); estados.append(pg.evaluate(APAGADOS))
    csv, excel, ninguno = [False, True], [True, False], [False, False]
    caso("D-27", "Dos clics en «Descargar CSV» o en «Descargar Excel», separados 90, 260 y 480 milisegundos, con Entrar sostenida, o repetidos mientras el sistema no contesta, bajan un archivo y dejan un movimiento; a los 900 milisegundos o con otro filtro es otra descarga",
         ({}, [csv, csv, csv, csv, ninguno, ninguno, excel, excel, excel, excel, ninguno, ninguno]), (malos, estados))


def z30(P):
    pg = P.abrir(); ancho = lambda: pg.evaluate("Math.round(document.querySelector('#lateral').getBoundingClientRect().width)"); pasos = [ancho()]; pg.click("#btnFijar"); quieto(pg); pasos.append(ancho())
    pg.mouse.move(700, 400, steps=3); quieto(pg); pasos.append(ancho()); pg.mouse.move(36, 330, steps=3); quieto(pg); pasos.append(ancho()); pg.click("#btnFijar"); quieto(pg); lejos(pg); quieto(pg); pasos.append(ancho())
    pg.keyboard.press("Tab"); pg.focus("#btnFijar"); pg.keyboard.press("Enter"); quieto(pg); con_foco = ancho(); pg.evaluate("document.activeElement.blur()"); quieto(pg)
    caso("Z30", "D-14: «Plegar el menú» lo pliega aunque el cursor siga encima, y vuelve a abrirse cuando sale y regresa; con el teclado sigue abierto mientras tenga el foco", ([224, 72, 72, 224, 224], 224, 72), (pasos, con_foco, ancho()))


def z32(P):
    pg = P.abrir("registro", consulta=RAPIDO); vistos = {}; tipo(pg, "Actividades"); actividad(pg, "Sin ver la confirmación"); pg.click("#btnVolverEditar"); quieto(pg)
    for origen in ("#f-Title", "#btnRevisar"):
        for como in ("sostenida", 120, 200, 300):
            pg.focus(origen)
            if como == "sostenida":
                for _ in range(28):
                    pg.keyboard.down("Enter"); pg.wait_for_timeout(35)
                pg.keyboard.up("Enter")
            else:
                pg.keyboard.press("Enter"); pg.wait_for_timeout(como); pg.keyboard.press("Enter")
            pg.wait_for_timeout(150); quieto(pg); vistos[f"{origen} {como}"] = (pg.locator("#btnConfirmar").count() == 1, guardados(pg, "Actividades", "Sin ver la confirmación")[0])
            if pg.locator("#btnVolverEditar").count():
                pg.click("#btnVolverEditar"); quieto(pg)
            else:
                esperar_listo(pg); actividad(pg, "Sin ver la confirmación"); pg.click("#btnVolverEditar"); quieto(pg)
    malos = {k: v for k, v in vistos.items() if v != (True, 0)}
    pg.focus("#btnRevisar"); pg.keyboard.press("Enter"); pg.wait_for_selector("#btnConfirmar"); pg.wait_for_timeout(900); pg.keyboard.press("Enter"); pg.wait_for_selector("#acuse", timeout=6000); esperar_listo(pg)
    caso("Z32", "D-03: con Entrar sostenida, o pulsada dos veces a 120, 200 y 300 milisegundos, se ve la confirmación y no se guarda nada; 900 milisegundos después, Entrar guarda", ({}, [1, 1]), (malos, guardados(pg, "Actividades", "Sin ver la confirmación")))


MOVIMIENTOS = "sistemaComercialDemo.exportarListas().Movimientos.length"
# Encendido es naranja y apagado, gris: más rojo que azul o no (con el cursor encima el naranja es otro)
BOTON = "() => { const b = document.querySelector('#btnConfirmar'); if (!b) return b; const [r, , a] = getComputedStyle(b).backgroundColor.match(/\\d+/g).map(Number); return [b.ariaDisabled, r - a > 60 ? 'naranja' : 'gris', b === document.activeElement]; }"
APAGADO, ENCENDIDO = ["true", "gris", True], [None, "naranja", True]


def llenar(pg, lista, nombre):
    """Lo obligatorio de cualquier lista, con datos inventados; deja el formulario listo para «Revisar y guardar»."""
    if lista == "Actividades":
        actividad(pg, nombre); pg.click("#btnVolverEditar"); quieto(pg); return
    tipo(pg, lista); pg.fill("#f-Title", nombre)
    for _ in range(3):
        faltan = pg.eval_on_selector_all("#formRegistro .campo:not([hidden]):has([aria-required='true'])", "cs => cs.map(c => c.querySelector('select') || c.querySelector('input, textarea')).filter(e => e && !e.value).map(e => [e.id, e.tagName === 'SELECT' ? 'select' : e.type])")
        for c, clase in faltan:
            pg.select_option(f"#{c}", index=1) if clase == "select" else pg.fill(f"#{c}", {"date": "2027-01-15", "number": "1"}.get(clase, "Texto de prueba"))


# Cómo estaba el botón en el momento de cada clic o toque
AL_PULSAR = "() => { window.alPulsar = []; addEventListener('pointerdown', () => { window.alPulsar.push((" + BOTON + ")()); window.pulsado = performance.now(); }, true); }"


# Espera en la página lo que falte desde el primer clic: lo que tardan en ir y venir las órdenes no se suma. Devuelve el centro de un botón y cuánto pasó
ESPERAR = """async ([s, ms]) => { await new Promise(r => setTimeout(r, window.pulsado + ms - performance.now())); const r = document.querySelector(s)?.getBoundingClientRect();
  return [r && [(r.left + r.right) / 2, (r.top + r.bottom) / 2], performance.now() - window.pulsado]; }"""


def dos_veces(pg, ms, toque, propio):
    """Dos clics, o dos toques, separados: el primero en «Revisar y guardar» y el segundo en ese mismo punto o, si propio, en «Confirmar y guardar»,
    que en algunas listas queda en otro lugar. Devuelve cómo estaba el botón al recibir el segundo y cómo queda después. Con el equipo cargado el
    segundo puede llegar cuando el botón ya se encendió (600 milisegundos) y guardaría de verdad: ese intento no se pulsa y se repite."""
    pulsar = pg.touchscreen.tap if toque else pg.mouse.click
    for _ in range(12):
        pg.locator("#btnRevisar").scroll_into_view_if_needed(); quieto(pg); a = rect(pg, "#btnRevisar"); primero = ((a[0] + a[2]) / 2, (a[1] + a[3]) / 2); pg.evaluate("window.alPulsar.length = 0"); pulsar(*primero)
        boton, pasaron = pg.evaluate(ESPERAR, ["#btnConfirmar", ms])
        if pasaron < 550:
            break
        quieto(pg); pg.click("#btnVolverEditar"); quieto(pg)
    else:
        raise RuntimeError("En doce intentos el segundo clic no llegó antes de que el botón se encendiera: el equipo está muy cargado")
    pulsar(*(boton if propio else primero)); pg.wait_for_timeout(700 - ms); quieto(pg)
    antes, despues = pg.evaluate("window.alPulsar")[-1], pg.evaluate(BOTON)
    return (antes, despues) if propio else (antes, despues and [*despues[:2], True])  # fuera del botón, un clic se lleva el foco, como siempre


def z32_clics(P, ancho, alto, toque):
    """Las cinco listas, altas y ediciones. La edición de una actividad sólo existe al cargar lo que ya había quedado guardado."""
    malos, editadas = {}, {}
    for lista in ("Oportunidades", "Actividades", "Contratos", "Contactos", "Cuentas"):
        pg = P.abrir("registro", consulta=RAPIDO, ancho=ancho, alto=alto, toque=toque); nombre = f"{lista} con dos clics"; pg.evaluate(AL_PULSAR); llenar(pg, lista, nombre)
        for caso_, separados in (("alta", (220, 280, 340, 400, 480, "propio") if lista == "Oportunidades" else (260, 440, "propio")), ("edición", (260, "propio"))):
            if caso_ == "edición":
                if lista == "Actividades":
                    pg.evaluate(PERDER); revisar(pg); confirmar(pg, "#errorFlujo"); pg.fill("#f-Title", nombre + ", otra vez"); revisar(pg); confirmar(pg, "#btnVersionVigente"); pg.click("#btnVersionVigente"); pg.wait_for_selector("#errorFlujo", state="detached"); quieto(pg)
                else:
                    revisar(pg); confirmar(pg); pg.click("#btnVerFicha"); quieto(pg); pg.locator("#drCuerpo button:has-text('Editar')").first.click(); quieto(pg)
                pg.fill("#f-Title", nombre + ", cambiado")
            n = pg.evaluate(MOVIMIENTOS)
            for ms in separados:
                antes, despues = dos_veces(pg, 280 if ms == "propio" else ms, toque, ms == "propio")
                if (antes, despues, pg.evaluate(MOVIMIENTOS) - n) != (APAGADO, ENCENDIDO, 0):
                    malos[f"{lista}, {caso_}, {ms}"] = (antes, despues, pg.evaluate(MOVIMIENTOS) - n)
                if not pg.locator("#btnVolverEditar").count():
                    break
                pg.click("#btnVolverEditar"); quieto(pg)
        if pg.locator("#btnRevisar").count():
            revisar(pg); confirmar(pg); editadas[lista] = pg.get_attribute("#acuse", "data-version")
        P.cerrar()
    como = "toques" if toque else "clics"
    caso(f"Z32 {como}", f"Dos {como} en «Revisar y guardar» separados de 220 a 480 milisegundos, en altas y ediciones de las cinco listas a {ancho} de ancho: «Confirmar y guardar» está apagado, conserva el foco y no guarda; a los 700 está encendido, y pulsarlo guarda",
         ({}, dict.fromkeys(("Oportunidades", "Actividades", "Contratos", "Contactos", "Cuentas"), "2.0")), (malos, editadas))


def z32_repintado(P):
    pg = P.abrir("registro", consulta=RAPIDO); actividad(pg, "Ya leída"); pg.wait_for_timeout(700); pg.click("#btnTema"); pg.wait_for_timeout(30); tema = pg.evaluate(BOTON)[:2]; quieto(pg)
    pg.evaluate("document.body.dataset.listo = 'esperando'"); pg.click("#btnActualizar"); esperar_listo(pg); actualizar = pg.evaluate(BOTON)[:2]; quieto(pg); pg.click("#btnConfirmar"); pg.wait_for_selector("#acuse"); esperar_listo(pg)
    caso("Z32 leída", "Quien ya leyó la confirmación no vuelve a esperar: con otro tema o después de «Actualizar» el botón sigue encendido", (ENCENDIDO[:2], ENCENDIDO[:2], [1, 1]), (tema, actualizar, guardados(pg, "Actividades", "Ya leída")))


# ---------- Respuestas que llegan tarde: no cambian lo que la persona está viendo o escribiendo ----------
# Las respuestas de los flujos que empiezan así quedan retenidas, con los datos del momento en que se pidieron, hasta «SOLTAR»
RETENIDAS = """e => { const R = window.__Response ??= window.Response; window.retenidas ??= [];
  window.Response = e ? class extends R { constructor(c, i) { super(c, i); if (String(c).startsWith(e)) this.then = si => { window.retenidas.push(() => si(new R(c, i))); }; } } : R; }"""
LECTURA, DESCARGA = '{"ok":true,"leidoEn"', '{"ok":true,"movimiento"'
SOLTAR = "() => { window.Response = window.__Response; const L = window.retenidas.splice(0); for (const f of L) f(); return L.length; }"
VE = """() => ({ seccion: document.querySelector('.view:not([hidden])')?.id, ficha: document.querySelector('#drawer').hidden ? '' : document.querySelector('#drTitulo').textContent, acuse: document.querySelectorAll('.view:not([hidden]) #acuse').length,
  titulo: document.querySelector('.view:not([hidden]) #f-Title')?.value ?? '', conteo: document.querySelector('#conteo').textContent })"""


def pedida(pg):
    """Espera a que la página pida lo que se va a retener; si no lo pide en ocho segundos, lo dice."""
    for _ in range(400):
        if pg.evaluate("window.retenidas.length"):
            return
        pg.wait_for_timeout(20)
    raise RuntimeError("La página no pidió lo que se iba a retener")


def abrir_oportunidad(pg, n, editar=False):
    ir(pg, "registros"); pg.select_option("#selLista", "Oportunidades"); quieto(pg); pg.locator("#tabla tbody .casa-abre").nth(n).click(); quieto(pg)
    if editar:
        pg.click("#drCuerpo button:has-text('Editar oportunidad')"); quieto(pg)


def escribir(pg, soltar):
    """Escribe a la mitad del campo mientras llega la respuesta: si el formulario se volviera a pintar, el cursor cambiaría de lugar."""
    pg.fill("#f-ProximoPaso", "Principio y final"); pg.focus("#f-ProximoPaso"); pg.keyboard.press("Home")
    for _ in "Principio":
        pg.keyboard.press("ArrowRight")
    pg.keyboard.type(", lo que se escribe antes", delay=15); pg.evaluate(soltar); pg.keyboard.type(", lo que se escribe después", delay=25); esperar_listo(pg); pg.wait_for_timeout(300); quieto(pg)
    return pg.input_value("#f-ProximoPaso") == "Principio, lo que se escribe antes, lo que se escribe después y final"


def tardia_guardado(P):
    """Casos B y F: el guardado de A contesta tarde, o lo que tarda es la lectura que le sigue."""
    vistos = {}
    for tarda in ("guardado", "lectura"):
        for que in ("edición", "ficha"):
            pg = P.abrir("registro", consulta=RAPIDO); llenar(pg, "Oportunidades", "Oportunidad A"); revisar(pg); pg.evaluate(RETENER) if tarda == "guardado" else pg.evaluate(RETENIDAS, LECTURA)
            pg.click("#btnConfirmar"); pg.wait_for_selector("#btnConfirmar[disabled]" if tarda == "guardado" else "#acuse"); quieto(pg); abrir_oportunidad(pg, 3, que == "edición"); antes = pg.evaluate(VE); soltar = "soltar()" if tarda == "guardado" else SOLTAR
            if que == "edición":
                bien = escribir(pg, soltar)
            else:
                pg.evaluate(soltar)
                if tarda == "guardado":
                    pg.wait_for_selector("#avisoTardio:not([hidden])")
                esperar_listo(pg); quieto(pg); bien = activo(pg) == "#drCerrar"
            aviso = re.sub(r"OP-\d+", "OP-N", pg.inner_text("#avisoTardio p")) if pg.locator("#avisoTardio p").count() else None; despues = pg.evaluate(VE)
            pg.evaluate(RETENIDAS, None); r = (bien, {k: (antes[k], despues[k]) for k in antes if antes[k] != despues[k] and k != "conteo"}, aviso, guardados(pg, "Oportunidades", "Oportunidad A"))
            if r != (True, {}, "Se guardó la oportunidad «Oportunidad A» (OP-N)." if tarda == "guardado" else None, [1, 1]):
                vistos[f"tarda {tarda}, {que}"] = r
            P.cerrar()
    caso("Tardía B y F", "Se guarda A y se escribe en la edición de B, o se abre la ficha de B; tarda el guardado o la lectura que sigue: B sigue en la pantalla y no se pierde ni una letra; si el acuse de A no alcanzó a verse, un aviso dice que se guardó", {}, vistos)


def tardia_misma_ficha(P):
    pg = P.abrir("registros", consulta=RAPIDO); abrir_oportunidad(pg, 3, True); pg.fill("#f-ProximoPaso", "Paso recién guardado"); revisar(pg); pg.evaluate(RETENER); pg.click("#btnConfirmar"); pg.wait_for_selector("#btnConfirmar[disabled]")
    abrir_oportunidad(pg, 3); pg.evaluate("soltar()"); pg.wait_for_selector("#avisoTardio:not([hidden])"); esperar_listo(pg); pg.click("#drCuerpo button:has-text('Editar oportunidad')"); quieto(pg); lee = pg.input_value("#f-ProximoPaso")
    pg.fill("#f-ProximoPaso", "Y otro cambio"); revisar(pg); confirmar(pg, "#acuse, #errorFlujo")
    caso("Tardía F2", "Con la ficha del mismo registro abierta mientras se guarda, «Editar» trae lo recién guardado y el siguiente cambio no es un conflicto", ("Paso recién guardado", 1), (lee, pg.locator("#acuse").count()))


def tardia_vigente(P):
    vistos = {}
    for sigue in (False, True):
        pg = P.abrir("registro", consulta=RAPIDO); actividad(pg, "Con dos versiones"); pg.evaluate(PERDER); confirmar(pg, "#errorFlujo"); pg.fill("#f-Title", "Con otro nombre"); revisar(pg); confirmar(pg, "#btnVersionVigente")
        pg.evaluate(RETENIDAS, LECTURA); pg.click("#btnVersionVigente")
        if sigue:
            pg.wait_for_timeout(200); pg.evaluate(SOLTAR); pg.wait_for_selector("#errorFlujo", state="detached"); esperar_listo(pg); quieto(pg); vistos["se queda"] = (pg.input_value("#f-Title"), pg.text_content("#t-registro")[:16])
        else:
            abrir_oportunidad(pg, 3, True); antes = pg.evaluate(VE); bien = escribir(pg, SOLTAR); vistos["se va"] = (bien, pg.evaluate(VE) == antes)
        P.cerrar()
    caso("Tardía C", "«Seguir con la versión vigente» tarda: si la persona ya escribe en la edición de otra oportunidad, ese formulario no cambia; si se quedó, sigue en la versión vigente con lo que había escrito", {"se va": (True, True), "se queda": ("Con otro nombre", "Editar actividad")}, vistos)


def tardia_lectura(P):
    pg = P.abrir("registro", consulta=RAPIDO); tipo(pg, "Cuentas"); llenar_cuenta(pg, "Cuenta y lectura vieja"); revisar(pg); pg.evaluate(RETENIDAS, LECTURA); pg.click("#btnActualizar"); pedida(pg); pg.evaluate(RETENIDAS, None)
    confirmar(pg); ficha = [pg.locator("#btnVerFicha").count()]; n = pg.evaluate(SOLTAR); pg.wait_for_timeout(500); quieto(pg); ficha.append(pg.locator("#btnVerFicha").count()); sola = pg.locator("#actualizando").is_visible()
    ir(pg, "cuentas"); pg.fill("#buscaCuenta", "Cuenta y lectura vieja"); pg.wait_for_timeout(300); quieto(pg)
    caso("Tardía D", "Una lectura pedida antes de guardar y que llega al último se descarta: la cuenta recién guardada sigue en la pantalla y su acuse conserva «Ver la ficha»", (True, [1, 1], False, 1), (n > 0, ficha, sola, pg.locator("#cuentas .acc").count()))


def hojas_de_excel(ruta):
    """Los renglones de cada hoja, como listas de textos, sin otra biblioteca."""
    with zipfile.ZipFile(ruta) as z:
        n = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"; textos = ["".join(x.text or "" for x in s.iter(n + "t")) for s in ET.fromstring(z.read("xl/sharedStrings.xml"))] if "xl/sharedStrings.xml" in z.namelist() else []
        valor = lambda c: textos[int(c.find(n + "v").text)] if c.get("t") == "s" else "".join(x.text or "" for x in c.iter() if x.tag in (n + "v", n + "t"))
        return [[[valor(c) for c in f] for f in ET.fromstring(z.read(f"xl/worksheets/sheet{i}.xml")).iter(n + "row")] for i in (1, 2)]


def tardia_descarga(P):
    r = {}
    for formato in ("Csv", "Excel"):
        pg = P.abrir("registros", consulta=RAPIDO); pg.select_option("#selLista", "Oportunidades"); quieto(pg); n = filas(pg, "#tabla"); pg.evaluate(RETENIDAS, DESCARGA)
        with pg.expect_download() as d:
            pg.click(f"#btn{formato}"); pedida(pg); E.filtrar(pg, "etapa", "Negociación"); quieto(pg); filtradas = filas(pg, "#tabla"); pg.evaluate(SOLTAR)
        ruta = E.copia_local(d.value)
        if formato == "Csv":
            L = Path(ruta).read_text(encoding="utf-8-sig").strip().splitlines(); dice = (len(L) - 2, re.search(r"Filtros: ([^.]*)\.", L[-1]).group(1))
        else:
            hojas = hojas_de_excel(ruta); dice = (len(hojas[0]) - 2, dict(f[:2] for f in hojas[1] if len(f) > 1)["Filtros"])
        quieto(pg); evento = pg.evaluate("(() => { const m = sistemaComercialDemo.exportarListas().Movimientos; return JSON.stringify(m[m.length - 1].campos).includes('Negociación'); })()")
        r[formato] = (dice == (n, "Ninguno"), filtradas < n, filas(pg, "#tabla") == filtradas, evento); P.cerrar()
    pg = P.abrir("cuentas", consulta=RAPIDO); cuentas = pg.inner_text("#conteo"); ir(pg, "registros"); pg.select_option("#selLista", "Oportunidades"); quieto(pg); pg.evaluate(RETENIDAS, DESCARGA); pg.click("#btnCsv"); pedida(pg)
    ir(pg, "cuentas"); antes = pg.evaluate(VE)
    with pg.expect_download():
        pg.evaluate(SOLTAR)
    pg.wait_for_selector("#avisoTardio:not([hidden])"); quieto(pg)
    caso("Tardía E", "La descarga contesta tarde: el archivo, su marca y su evento llevan los filtros de cuando se pidió, y la tabla conserva los de ahora; en otra sección el contador no cambia y un aviso dice que se registró",
         ({"Csv": (True, True, True, False), "Excel": (True, True, True, False)}, True, True, True), (r, antes["conteo"] == cuentas, pg.evaluate(VE) == antes, pg.inner_text("#avisoTardio p").startswith(f"Descarga de {n} registros en texto separado por comas (CSV) registrada")))


def tablas_abiertas(P):
    """Lo que la persona desplegó sigue desplegado: «Cómo se calcula el semáforo», abierto con un clic."""
    vistos = {}; VER = "() => [document.querySelector('#ayudaSemaforo').open, document.activeElement.tagName]"
    for ancho, alto in ((1366, 768), (390, 844)):
        pg = P.abrir("tablero", ancho=ancho, alto=alto, consulta=RAPIDO); E.parte(pg, "seguimiento"); ver = lambda: (pg.wait_for_timeout(500), esperar_listo(pg), quieto(pg), pg.evaluate(VER))[-1]; abrir = lambda: pg.click("#ayudaSemaforo summary")
        abrir(); pasos = [ver()]; pg.set_viewport_size({"width": ancho, "height": alto - 80}); pasos.append(ver()); pg.set_viewport_size({"width": ancho + 60, "height": alto - 80}); pasos.append(ver())
        pg.evaluate("document.body.dataset.listo = 'esperando'"); pg.click("#btnActualizar"); pasos.append(ver()[:1]); abrir(); cerrada = ver()[0]; pg.set_viewport_size({"width": ancho, "height": alto}); vistos[ancho] = (pasos, cerrada, ver()[0]); P.cerrar()
    caso("Tablas", "Lo desplegado con un clic sigue abierto y con el foco en su título al cambiar el alto o el ancho, y abierto después de «Actualizar»; cerrado, sigue cerrado (a 1366 y 390)",
         {a: ([[True, "SUMMARY"]] * 3 + [[True]], False, False) for a in vistos}, vistos)


def z34(P):
    pg = P.abrir("cuentas", consulta="?inactividad=6"); pg.locator("#cuentas .casa-abre").first.click(); quieto(pg); pg.locator("#drCuerpo button").first.focus(); dentro = activo(pg)
    pg.wait_for_selector("body[data-aviso-inactividad='1']", state="attached"); quieto(pg); pasos = []
    for t in ("Escape", "Tab", "Shift+Tab", "Escape"):
        pg.keyboard.press(t); pasos.append((activo(pg), abierta(pg)))
    pg.click("#btnSeguir"); quieto(pg); vuelve = (activo(pg), abierta(pg)); pg.keyboard.press("Escape"); quieto(pg)
    caso("Z34", "D-13: con «¿Sigues ahí?» a la vista, Escape y el tabulador dejan el foco en «Seguir trabajando» y la ficha abierta; al pulsarlo el foco vuelve a la ficha y Escape la cierra", ([("#btnSeguir", True)] * 4, (dentro, True), False), (pasos, vuelve, abierta(pg)))


# ---------- Los avisos: observación de la prueba independiente final (13.4 y 13.5) ----------
# De cada elemento: si se lee entero, sin nada encima
JS_SE_LEE = """s => [...document.querySelectorAll(s)].map(e => { const r = e.getBoundingClientRect(); return r.width > 0 && [[r.left + 3, r.top + 3], [r.right - 3, r.bottom - 3], [(r.left + r.right) / 2, (r.top + r.bottom) / 2]]
  .every(([x, y]) => x >= 0 && y >= 0 && x <= innerWidth && y <= innerHeight && e.contains(document.elementFromPoint(x, y))); })"""
AVISOS = "#avisoTardio p"


def pulsar(pg, sel):
    """Un clic donde está el elemento, sin que la herramienta desplace antes la página."""
    a = rect(pg, sel); pg.mouse.click((a[0] + a[2]) / 2, (a[1] + a[3]) / 2)


def guardar_y_salir(pg, lista, nombre, que):
    """Guarda, se va a «Actividades» y baja un poco antes de que conteste; «que» decide si se guarda o se pierde la respuesta. Regresa con su aviso a la vista."""
    if lista == "Cuentas":
        alta(pg); llenar_cuenta(pg, nombre); revisar(pg)
    else:
        ir(pg, "actividades"); pg.click("#btnRegistrarActividad"); quieto(pg); actividad(pg, nombre)
    pg.evaluate(que); pg.click("#btnConfirmar"); pg.wait_for_selector("#btnConfirmar[disabled]"); ir(pg, "actividades"); pg.evaluate("scrollTo(0, 300)"); pg.evaluate("soltar()")
    pg.wait_for_selector(f"{AVISOS}:has-text('{nombre}')"); esperar_listo(pg); quieto(pg)


def avisos_seguidos(P):
    vistos, tapados = {}, {}
    for ancho, alto in ((1366, 768), (390, 844)):
        pg = P.abrir("cuentas", ancho=ancho, alto=alto, consulta=RAPIDO); dice = lambda: [re.sub(r" \([A-Z]+-\d+\)", "", t).split(":")[0].rstrip(".") for t in pg.locator(AVISOS).all_inner_texts()]
        guardar_y_salir(pg, "Cuentas", "La que falla", RECHAZAR); primero = rect(pg, AVISOS)
        guardar_y_salir(pg, "Actividades", "Una que sale", RETENER); pasos = [dice(), rect(pg, AVISOS) == primero, pg.evaluate(JS_SE_LEE, AVISOS)]
        guardar_y_salir(pg, "Actividades", "Otra que sale", RETENER); pasos += [dice(), rect(pg, AVISOS) == primero]
        # Con los avisos fijos arriba, lo que recibe el foco no queda debajo de ellos
        pg.evaluate("scrollTo(0, document.body.scrollHeight)"); pg.locator("#tablaActividades button, #actividades button").last.focus(); tapados[ancho] = recorrer(pg, 12, "Shift+Tab")
        pg.click(VOLVER); pg.wait_for_selector("#errorFlujo"); quieto(pg); vistos[ancho] = (*pasos, pg.input_value("#f-Title"), dice()); P.cerrar()
    fallo, sale, otra = "No sabemos si se guardó la cuenta «La que falla»", "Se guardó la actividad «Una que sale»", "Se guardó la actividad «Otra que sale»"
    caso("Avisos 1", "El aviso de un guardado que falló sigue en su lugar cuando después se guarda otro registro: los dos se leen, lo que sale bien sólo reemplaza a lo que salió bien, y «Volver al formulario» lleva al que falló (a 1366 y 390)",
         {a: ([fallo, sale], True, [True, True], [fallo, otra], True, "La que falla", [otra]) for a in vistos}, vistos)
    caso("Avisos 2", "Con dos avisos fijos arriba, lo que recibe el foco con el tabulador nunca queda debajo de ellos", {a: [] for a in tapados}, tapados)
    pg = P.abrir("cuentas", consulta=RAPIDO); guardar_y_salir(pg, "Actividades", "Primera falla", RECHAZAR); guardar_y_salir(pg, "Cuentas", "Segunda falla", RECHAZAR)
    a = rect(pg, CERRAR_AVISO); pg.mouse.dblclick((a[0] + a[2]) / 2, (a[1] + a[3]) / 2); quieto(pg); quedan = [t.split("«")[1].split("»")[0] for t in pg.locator(AVISOS).all_inner_texts()]
    # Llegar por el menú al formulario que falló también atiende su aviso
    alta(pg); caso("Avisos 3", "Un doble clic en «Cerrar» quita un aviso y no el que sube a su lugar; al llegar por otro camino al formulario que falló, con su motivo a la vista, su aviso se retira", (["Segunda falla"], "Segunda falla", True, 0),
                   (quedan, pg.input_value("#f-Title"), pg.locator("#errorFlujo").is_visible(), pg.locator(AVISOS).count()))


def avisos_con_ficha(P):
    vistos, lectura = {}, {}
    for ancho, alto in ((1366, 768), (390, 844)):
        pg = P.abrir("cuentas", ancho=ancho, alto=alto, consulta=RAPIDO); QUIETOS = ("#drTitulo", "#drCerrar", "#drCuerpo > :first-child")

        def falla_con_ficha():
            alta(pg); llenar_cuenta(pg, "Falla con ficha"); revisar(pg); pg.evaluate(RECHAZAR); pg.click("#btnConfirmar"); pg.wait_for_selector("#btnConfirmar[disabled]"); ir(pg, "cuentas"); pg.evaluate("scrollTo(0, 200)")
            pg.locator("#cuentas .casa-abre").nth(6).click(); quieto(pg); pagina = rect(pg, "#v-cuentas"); antes = [rect(pg, s) for s in QUIETOS], activo(pg)
            pg.evaluate("soltar()"); pg.wait_for_selector("#avisoTardio:not([hidden])"); quieto(pg)
            return pagina, ([rect(pg, s) for s in QUIETOS], activo(pg)) == antes
        _, igual = falla_con_ficha(); r = [igual, pg.evaluate(JS_SE_LEE, f"{AVISOS}, {VOLVER}, {CERRAR_AVISO}")]
        llega = set()
        for _ in range(pg.locator("#drawer button, #drawer a").count() + 2):
            pg.keyboard.press("Tab"); llega.add(pg.evaluate("document.activeElement.dataset.aviso ?? (document.querySelector('#drawer').contains(document.activeElement) ? 'ficha' : 'fuera')"))
        pg.click(CERRAR_AVISO); quieto(pg); r += [llega, abierta(pg), activo(pg), pg.locator(AVISOS).count()]; cerrar(pg); quieto(pg)
        pagina, _ = falla_con_ficha(); cerrar(pg); quieto(pg); r += [rect(pg, "#v-cuentas") == pagina, pg.evaluate(JS_SE_LEE, AVISOS)]; pulsar(pg, CERRAR_AVISO); quieto(pg); r.append(rect(pg, "#v-cuentas") == pagina)
        falla_con_ficha(); pg.click(VOLVER); pg.wait_for_selector("#errorFlujo"); quieto(pg); vistos[ancho] = (*r, abierta(pg), pg.input_value("#f-Title")); P.cerrar()
        # La lectura que sigue al guardado falla con una ficha abierta
        pg = P.abrir("registro", ancho=ancho, alto=alto, consulta=RAPIDO, registrar=False); actividad(pg, "Lectura caída"); pg.evaluate(RETENER); pg.click("#btnConfirmar"); pg.wait_for_selector("#btnConfirmar[disabled]"); ir(pg, "cuentas")
        pg.locator("#cuentas .casa-abre").first.click(); quieto(pg); pg.evaluate(FALLAR, 503); pg.evaluate("soltar()"); pg.wait_for_selector("#avisoLectura:not([hidden])"); esperar_listo(pg); quieto(pg); lee = pg.evaluate(JS_SE_LEE, "#avisoLecturaTexto, #btnReintentar")
        pg.evaluate("dispatchEvent(new Event('beforeprint'))"); pg.emulate_media(media="print"); impreso = (pg.locator("#avisoLectura").is_visible(), pg.locator("#v-reporte").is_visible()); pg.emulate_media(media="screen"); quieto(pg)
        ir(pg, "cuentas"); pg.locator("#cuentas .casa-abre").first.click(); quieto(pg); lee += pg.evaluate(JS_SE_LEE, "#avisoLecturaTexto, #btnReintentar"); pg.evaluate(RECUPERAR); pg.click("#btnReintentar"); pg.wait_for_selector("#avisoLectura", state="hidden"); esperar_listo(pg); quieto(pg)
        lectura[ancho] = (lee, impreso, abierta(pg), activo(pg)); P.cerrar()
    caso("Avisos 4", "Con una ficha abierta, el aviso de un guardado que falló se lee al pie de la ficha sin que nada de ella se mueva; el tabulador llega a sus dos botones y no sale; «Cerrar» deja el foco en la ficha; al cerrar la ficha el aviso sigue en la página, que no se mueve, y «Volver al formulario» lleva a lo escrito (a 1366 y 390)",
         {a: (True, [True] * 3, {"accion", "cerrar", "ficha"}, True, "#drCerrar", 0, True, [True], True, False, "Falla con ficha") for a in vistos}, vistos)
    caso("Avisos 5", "Si falla la lectura con una ficha abierta, su aviso y «Volver a intentar» se leen al pie de la ficha y funcionan sin cerrarla, con el foco en la ficha; al imprimir, el aviso sale en la hoja del reporte",
         {a: ([True] * 4, (True, True), True, "#drCerrar") for a in lectura}, lectura)


def avisos_angostos(P):
    """De 721 a unos 790 píxeles el encabezado mide dos renglones: el aviso quedaba debajo de él al desplazar la página."""
    vistos, previos = {}, len(E.provocados)   # la lectura se corta a propósito: su advertencia de consola se cuenta aparte
    for ancho in (740, 800, 1366):
        pg = P.abrir("cuentas", ancho=ancho, consulta=RAPIDO, registrar=False); pg.evaluate(FALLAR, 503); pg.click("#btnActualizar"); pg.wait_for_selector("#avisoLectura:not([hidden])"); quieto(pg); pg.evaluate("scrollTo(0, 500)"); quieto(pg)
        vistos[ancho] = pg.evaluate(JS_SE_LEE, "#avisoLecturaTexto, #btnReintentar"); P.cerrar()
    caso("Avisos 6", "Con la página desplazada, el aviso se lee entero debajo del encabezado, también cuando éste mide dos renglones (740 píxeles)", ({a: [True, True] for a in vistos}, ["Lectura por el flujo de consulta: red"] * 3),
         (vistos, [x["texto"] for x in E.provocados[previos:]]))


def parte_avisos(P):
    for f in (avisos_seguidos, avisos_con_ficha, avisos_angostos):
        bloque(f.__name__, f, P); P.cerrar()


def parte_tardias(P):
    for f in (tardia_guardado, tardia_misma_ficha, tardia_vigente, tardia_lectura, tardia_descarga, tablas_abiertas, z32_repintado):
        bloque(f.__name__, f, P); P.cerrar()


def parte_teclado(P):
    for f in (z28, z29, d27, z30, z32, z34):
        bloque(f.__name__, f, P); P.cerrar()


# ---------- Z33 (D-10) y S-04: lo que se escribe mal ----------
def z33(P):
    pg = P.abrir("registro", consulta=RAPIDO); tipo(pg, "Oportunidades"); malos = {}; dice = lambda c: pg.inner_text(f"[data-campo='{c}'] .msg").strip()
    pg.fill("#f-Title", "Montos mal escritos"); pg.select_option("#f-Cuenta", index=1); pg.select_option("#f-Etapa", "Propuesta enviada")
    for s in ("#f-Servicio", "#f-Responsable"):
        pg.select_option(s, index=1)
    if pg.locator("#f-ProximoPaso").count():
        pg.fill("#f-ProximoPaso", "Llamar")
    pg.fill("#f-HonorarioEsperado", "35000"); pg.fill("#f-FechaProximoPaso", "2026-12-30")
    for c, clase in pg.eval_on_selector_all("#formRegistro .campo:not([hidden]):has([aria-required='true'])", "cs => cs.map(c => c.querySelector('select') || c.querySelector('input')).filter(e => e && !e.value).map(e => [e.id, e.type])"):
        pg.fill(f"#{c}", "2027-01-15" if clase == "date" else "1") if clase in ("date", "number", "text") else pg.select_option(f"#{c}", index=1)
    pg.click("#btnRevisar"); quieto(pg); base = pg.locator("#btnConfirmar").count()
    if not base:
        raise RuntimeError("el formulario de la prueba no pasa: " + pg.inner_text("#formMensaje"))
    pg.click("#btnVolverEditar"); quieto(pg); NUM, FEC = "Escribe sólo el número, por ejemplo 35000.", "La fecha está incompleta o no existe."

    def probar(nombre, campo, escribir, espera, bueno):
        escribir(); pg.focus("#f-Title"); al_salir = dice(campo); pg.click("#btnRevisar"); quieto(pg); r = (al_salir, dice(campo) if pg.locator("#formRegistro").count() else "pasó a la confirmación", activo(pg))
        if r != (espera, espera, f"#f-{campo}"):
            malos[nombre] = r
        if pg.locator("#btnVolverEditar").count():
            pg.click("#btnVolverEditar"); quieto(pg)
        pg.fill(f"#f-{campo}", bueno); pg.dispatch_event(f"#f-{campo}", "change")
    monto = lambda t: lambda: (pg.fill("#f-HonorarioEsperado", ""), pg.locator("#f-HonorarioEsperado").press_sequentially(t))
    fecha = lambda t: lambda: (pg.fill("#f-FechaProximoPaso", ""), pg.locator("#f-FechaProximoPaso").press_sequentially(t))
    for t in ("12e", "--5", "1e400"):
        probar(t, "HonorarioEsperado", monto(t), NUM, "35000")
    probar("31 de febrero", "FechaProximoPaso", fecha("31022026"), FEC, "2026-12-30"); probar("sólo el día", "FechaProximoPaso", fecha("15"), FEC, "2026-12-30")
    caso("Z33a", "D-10: un monto que no es un número o una fecha incompleta o imposible se marca en su campo al salir de él y no deja pasar a la confirmación", {}, malos)
    monto("12e")(); pg.focus("#f-Title"); pg.evaluate("document.body.dataset.listo = 'esperando'"); pg.click("#btnActualizar"); esperar_listo(pg); quieto(pg); sigue = dice("HonorarioEsperado"); pg.click("#btnRevisar"); quieto(pg); no_pasa = pg.locator("#btnConfirmar").count()
    pg.fill("#f-HonorarioEsperado", "35000"); pg.click("#btnRevisar"); quieto(pg)
    caso("Z33b", "El aviso del monto sigue después de «Actualizar», aunque el navegador ya no recuerde lo que se escribió; al corregirlo pasa a la confirmación", (NUM, 0, True), (sigue, no_pasa, "35 miles" in pg.inner_text("#confirmacion")))
    pg.click("#btnVolverEditar"); quieto(pg); r = {}
    for t in ("9" * 20, "-5"):
        pg.fill("#f-HonorarioEsperado", t); r[t[:3]] = (dice("HonorarioEsperado"), pg.inner_text("#m-HonorarioEsperado")); pg.click("#btnRevisar"); quieto(pg); r[t[:3]] += (pg.locator("#btnConfirmar").count(),)
    caso("S-04", "Un monto de 20 cifras dice en su campo por qué no pasa, y uno negativo no muestra «-0 miles»", {"999": ("Admite hasta 15 cifras antes del punto.", "", 0), "-5": ("No puede ser menor que 0.", "", 0)}, r)


# ---------- La revisión de diseño de la 1.9.0, punto por punto ----------
ALTO = "s => { const e = document.querySelector(s); return e && Math.round(e.getBoundingClientRect().top); }"
# La siguiente respuesta de los flujos es ésta, con su estado. Como en RESPONDER, las de los flujos empiezan con {"ok"
CONTESTAR = """([estado, cuerpo]) => { const R = window.Response; let ya = false; window.Response = class extends R { constructor(c, i) { const f = !ya && String(c).startsWith('{"ok"'); ya ||= f; super(f ? JSON.stringify(cuerpo) : c, f ? { ...i, status: estado } : i); } }; }"""
BAJO_ENCABEZADO = "() => Math.round(document.querySelector('#cabecera').getBoundingClientRect().bottom)"


def lista_de_la_etapa(P):
    pg = P.abrir("oportunidades", consulta=RAPIDO); k = "Propuesta enviada"; pg.click(f"#e-tabla .casa-barra[data-k='{k}']"); quieto(pg)
    ve = pg.evaluate("() => { const l = document.querySelector('#deLaEtapaLista tbody tr'); return l && l.getBoundingClientRect().bottom <= innerHeight; }")
    otras = pg.eval_on_selector_all("#e-tabla .casa-barra:not([aria-pressed='true']) i", "L => [...new Set(L.map(i => getComputedStyle(i).opacity))]")
    caso("DIS-06", "Al elegir una etapa su renglón queda debajo del encabezado y se ve el principio de su lista; las demás barras se apagan, no se vacían, y los totales, que son de todas, no se dibujan",
         (0, True, ["0.2"], 0), (abs(pg.evaluate(ALTO, f"#e-tabla tr[data-etapa='{k}']") - pg.evaluate(BAJO_ENCABEZADO)), ve, otras, pg.locator("#e-tabla tfoot").count()))
    pg.click(f"#e-tabla .casa-barra[data-k='{k}']"); quieto(pg); caso("DIS-06b", "Al quitarla regresan los totales y la lista se va", (4, 0), (pg.locator("#e-tabla tfoot tr").count(), pg.locator("#deLaEtapaLista").count()))


def plazos_en_un_renglon(P):
    pg = P.abrir("renovaciones", ancho=390, alto=844, consulta=RAPIDO, toque=True)
    m = pg.eval_on_selector_all("#ren .plazo", "L => L.map(b => { const r = b.getBoundingClientRect(); return [Math.round(r.top), Math.round(r.left), Math.round(r.right), b.innerText.trim().split('\\n').pop()]; })")
    caso("DIS-07", "En el teléfono los cinco plazos van en un renglón, dentro del margen de 16 y con su nombre corto", (1, 16, True, ["Vencidos", "30 días", "31 a 60", "61 a 90", "Más"]), (len({x[0] for x in m}), m[0][1], m[-1][2] <= 374, [x[3] for x in m]))


def ficha_de_una_cifra(P):
    pg = P.abrir(consulta=RAPIDO); r = {}
    for sel in (".casa-anio-arriba", ".casa-anio-abajo"):
        pg.click(f"#anio {sel} .casa-cifra"); quieto(pg); r[pg.inner_text("#drTitulo")] = (pg.inner_text("#drSub").split(" al ")[0], [e for e in pg.eval_on_selector_all("#drCuerpo > *", "L => L.map(e => e.id || e.className)")], pg.eval_on_selector("#fichaDeDonde", "d => d.open")); cerrar(pg)
    orden = ["drTot", "fichaMeta", "casa-tabla-caja", "fichaDeDonde"]
    otra = lambda L: [x for x in L if x != "fichaOtraMoneda"]  # noqa: E731
    caso("DIS-08", "La ficha de una cifra se llama como lo que se pulsó y debajo dice su nombre en el reporte; primero el total, su parte de la meta y la lista, y al final, plegado, de dónde sale",
         {"Asegurado": ("Cartera anualizada", orden, False), "Puede entrar": ("Pipeline ponderado", orden, False)}, {k: (a, otra(b), c) for k, (a, b, c) in r.items()})


def en_su_lugar(P):
    pg = P.abrir("registros", consulta=RAPIDO); r = pg.eval_on_selector_all(".barra-hoja > *", "L => L.filter(e => e.checkVisibility()).map(e => { const r = e.getBoundingClientRect(); return Math.round((r.top + r.bottom) / 2); })")
    pg.select_option("#selLista", "Cuentas"); quieto(pg)
    inc = pg.eval_on_selector_all("#tabla td:has(> .completar)", "L => L.map(td => { const n = td.querySelector('.c1'), i = td.querySelector('.completar'); return [n.scrollWidth <= n.clientWidth + 1, i.getBoundingClientRect().top >= n.getBoundingClientRect().bottom - 1, Math.round(td.closest('tr').getBoundingClientRect().height)]; })")
    caso("DIS-10", "En Registros, a 1366, la búsqueda y las descargas caben en un renglón; un registro incompleto enseña su nombre completo, con «Incompleto» debajo, y mide lo mismo que los demás", (True, True, [[True, True, 44]] * len(inc)), (max(r) - min(r) <= 1, bool(inc), inc))
    ir(pg, "actividades"); quieto(pg); caso("DIS-21", "En Actividades el tipo no se parte en dos renglones", True, pg.eval_on_selector_all("#tablaActividades .a-fecha small", "L => L.every(e => e.getBoundingClientRect().height < 24)"))
    ir(pg, "cuentas"); pg.fill("#buscaCuenta", "zzzz"); quieto(pg); nada = pg.inner_text("#sinCuentas p"), pg.text_content("#cuentasConteo"), pg.inner_text("#btnAgregarCuenta"), pg.locator("#cuentasConteo .casa-oculto").count(); pg.click("#btnAgregarCuenta"); quieto(pg)
    caso("DIS-17", "Una búsqueda sin resultado lo dice una vez a la vista, el lector de pantalla lo oye y ofrece agregarla, con el nombre ya escrito", (("Ninguna cuenta se llama «zzzz».", "Ninguna cuenta se llama «zzzz».", "Agregar «zzzz» como cuenta nueva", 1), "Cuentas", "zzzz"), (nada, pg.get_attribute("#formRegistro", "data-lista"), pg.input_value("#f-Title")))
    pg = P.abrir("cuentas", consulta=RAPIDO); pg.locator("#tablaCuentas .casa-abre").first.click(); quieto(pg); renglones = pg.eval_on_selector_all(".dr-acciones .casa-boton", "L => [L.length, new Set(L.map(b => Math.round(b.getBoundingClientRect().top))).size]"); titulo = pg.eval_on_selector("#drCuerpo .elementos thead th.casa-n", "t => Math.round(t.firstChild.getBoundingClientRect?.().height ?? (() => { const r = document.createRange(); r.selectNode(t.firstChild); return r.getBoundingClientRect().height; })())")
    tel = P.abrir(ancho=390, alto=844, consulta=RAPIDO, toque=True); tel.click("#anio .casa-anio-arriba .casa-cifra"); quieto(tel); orillas = tel.eval_on_selector_all("#drCuerpo .elementos :is(tbody,tfoot) .casa-n", "L => [...new Set(L.map(e => { const r = document.createRange(); r.selectNodeContents(e); return Math.round(r.getBoundingClientRect().right); }))].length")
    caso("DIS-08b", "En la ficha de una cuenta sus cuatro acciones van en un renglón y el título de la columna no se parte; en el teléfono el total queda debajo de lo que suma", ([4, 1], True, 1), (renglones, titulo <= 22, orillas))
    pg = P.abrir("cuentas", consulta=RAPIDO); E.filtrar(pg, "relacion", "Cliente"); quieto(pg); n = filas(pg, "#tablaCuentas"); caso("DIS-18", "Con el filtro de relación, Cuentas dice sólo lo filtrado", True, re.fullmatch(r"\d+ clientes?", pg.inner_text("#v-cuentas .casa-frase").strip()) is not None and n > 0)


def confirmar_y_acuse(P):
    pg = P.abrir("registro", consulta=RAPIDO); tipo(pg, "Oportunidades"); pg.fill("#b-Cuenta", "puerto"); pg.wait_for_timeout(100); altos = pg.eval_on_selector_all(".buscador-op:has(small)", "L => L.map(o => { const [a, b] = o.children; return b.getBoundingClientRect().top >= a.getBoundingClientRect().bottom - 1; })")
    caso("DIS-28", "En el buscador de cuentas, qué es y de qué país va siempre debajo del nombre", (True, True), (len(altos) > 1, all(altos)))
    pg.keyboard.press("Enter"); quieto(pg); pg.select_option("#f-Servicio", index=2); pg.fill("#f-HonorarioEsperado", "35000"); pg.select_option("#f-TipoIngreso", "Mensual recurrente"); pg.fill("#f-FechaEsperadaCierre", f"{dt.date.today().year + 1}-03-15"); pg.fill("#f-ProximoPaso", "Enviar presentación"); pg.click(".rapida >> text=En una semana")
    revisar(pg); caso("DIS-12", "Al confirmar, la hoja empieza justo debajo del encabezado y el último dato se ve sin desplazarse", (0, True), (abs(pg.evaluate(ALTO, "#v-registro > .casa-hoja") - pg.evaluate(BAJO_ENCABEZADO)), pg.evaluate("() => document.querySelector('#tablaConfirmacion tr:last-child').getBoundingClientRect().bottom <= document.querySelector('#confirmacion .casa-acciones').getBoundingClientRect().top")))
    confirmar(pg); izquierda = pg.eval_on_selector_all("#acuse > *", "L => L.map(e => Math.round(e.getBoundingClientRect().left))"); botones = pg.eval_on_selector_all(".acuse-pie button", "L => L.map(b => b.id)")
    caso("DIS-04", "El acuse va en una columna y sus botones, en orden de uso: lo que sigue, ver la ficha y empezar otro", (1, True, "btnVerFicha", "btnOtro"), (len(set(izquierda)), botones[0].startswith("btnSigue-"), botones[1], botones[-1]))


def estados(P):
    # Leyendo: el título ya es el de la sección y la figura guarda su lugar; una sección que el rol no tiene no marca otra en el menú; el correo es una liga de la casa; sin archivos se dice en español
    guarda = "window.__antes = []; new MutationObserver(() => { const f = document.querySelector('#v-estado .casa-anio'), t = document.querySelector('#tituloVista'); if (t && f?.checkVisibility()) window.__antes.push([t.textContent, Math.round(f.getBoundingClientRect().height)]); }).observe(document, { subtree: true, childList: true });"
    pg = P.abrir(guion=guarda, consulta="?latencia=250"); antes = pg.evaluate("window.__antes"); alto = pg.evaluate("Math.round(document.querySelector('#anio').getBoundingClientRect().height)")
    caso("DIS-22", "Mientras se lee el título ya es «Tablero general» y la figura guarda su lugar: al llegar los datos lo de abajo casi no se mueve", (True, {"Tablero general"}, True), (bool(antes), {t for t, _ in antes}, bool(antes) and abs(antes[-1][1] - alto) <= 40))
    pg.select_option("#selRol", "demo-oid-consulta"); esperar_listo(pg); quieto(pg); pg.evaluate("location.hash = 'vista=registro'"); pg.wait_for_selector("#noPermitida"); quieto(pg)
    caso("DIS-23", "En una sección que el rol no tiene, el menú no marca ninguna", (0, False), (pg.locator("#menu [aria-current]").count(), pg.locator(".casa-menu-marca-actual").is_visible()))
    pg = P.abrir("registros", consulta=RAPIDO); pg.select_option("#selLista", "Contactos"); quieto(pg); pg.locator("#tabla tbody .casa-abre").first.click(); quieto(pg)
    caso("DIS-24", "El correo de un contacto lleva el color de las ligas", True, pg.evaluate("() => { const a = document.querySelector('#drCuerpo a[href^=\"mailto:\"]'), p = document.createElement('i'); p.style.color = 'var(--casa-liga)'; a.after(p); const r = getComputedStyle(a).color === getComputedStyle(p).color; p.remove(); return r; }"))
    c = P.nav.new_context(viewport={"width": 1366, "height": 768}, locale="es-MX"); P.abiertos.append(c); pg = E.nueva_pagina(c, "sin-archivos", registrar=False); pg.route("**/esquema/listas.json", lambda r: r.abort()); pg.goto(P.url + "index.html"); pg.wait_for_selector("body[data-listo='error']"); dice = pg.inner_text("body")
    caso("DIS-26", "Si no se puede abrir, lo dice en español", (True, False), ("no hubo respuesta" in dice, "fetch" in dice.lower()))
    # No se guardó por una falla del sistema: qué pasó, que lo escrito sigue ahí y qué hacer. Si el flujo guardó el registro y no su movimiento, es un guardado (SEG-11 a SEG-14, en
    # prueba_captura.py); aquí, si además no dijo cuál quedó: no se dice que no se guardó ni se invita a repetirlo
    dice = {}
    for caso_, cuerpo in (("cayó", {"ok": False, "codigo": "sharepoint", "mensaje": "SharePoint no respondió como se esperaba."}), ("sin movimiento", {"ok": False, "codigo": "bitacora", "mensaje": "Se guardó AC-050 pero no su movimiento; el administrador ya fue avisado."})):
        pg = P.abrir("registro", consulta=RAPIDO, registrar=False); actividad(pg, "Con una falla"); pg.evaluate(CONTESTAR, [500, cuerpo]); confirmar(pg, "#errorFlujo"); quieto(pg)
        dice[caso_] = pg.inner_text("#errorFlujo").replace("\xa0", " ").strip(), pg.input_value("#f-Title"), activo(pg)
    caso("DIS-27", "Si no se guardó por una falla del sistema lo dice, conserva lo escrito y pide volver a intentarlo; si se guardó sin su movimiento y no se sabe cuál, no dice que no se guardó ni invita a repetirlo",
         {"cayó": ("No se guardó: el sistema no respondió. Lo que escribiste sigue aquí; vuelve a intentarlo.", "Con una falla", "#btnRevisar"), "sin movimiento": ("Ya quedó guardado. Se guardó AC-050 pero no su movimiento; el administrador ya fue avisado. No lo guardes otra vez.", "Con una falla", "#btnRevisar")}, dice)
    pg = P.abrir("reporte", consulta=RAPIDO); con = pg.locator("#repMetaBarra").count(); E.filtrar(pg, "relacion", "Cliente"); quieto(pg); t = pg.inner_text("#repMeta")
    caso("DIS-25", "Con un filtro el reporte no se compara con la meta, que es de toda ERA: dice cuánto está asegurado y cuánto puede entrar de lo filtrado", (1, 0, True, False), (con, pg.locator("#repMetaBarra").count(), re.search(r"[\d,]+ asegurado y [\d,]+ puede entrar, de lo filtrado", t) is not None, "%" in t))


def parte_revision(P):
    for f in (lista_de_la_etapa, plazos_en_un_renglon, ficha_de_una_cifra, en_su_lugar, confirmar_y_acuse, estados):
        bloque(f.__name__, f, P); P.cerrar()


PARTES = {
    "revision": parte_revision, "borradores": parte_borradores, "lectura": parte_lectura, "cifras": parte_cifras, "aspecto": parte_aspecto, "impreso": lambda P: bloque("z09", z09, P),
    "telefono": parte_telefono, "plazos": lambda P: (bloque("z35", z35, P), bloque("z36", z36, P)), "teclado": parte_teclado, "captura": lambda P: bloque("z33", z33, P),
    "clics": lambda P: bloque("z32_clics", z32_clics, P, 1366, 768, False), "toques": lambda P: bloque("z32_toques", z32_clics, P, 390, 844, True), "tardias": parte_tardias, "avisos": parte_avisos
}


if __name__ == "__main__":
    D.main(PARTES, "correcciones", __doc__)
