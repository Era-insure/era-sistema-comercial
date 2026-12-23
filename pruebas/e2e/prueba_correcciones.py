# -*- coding: utf-8 -*-
"""Prueba de las correcciones del 22 de diciembre de 2026, en modo de demostración, con Microsoft Edge sin ventana y datos inventados:
las del director de diseño (Z01 a Z36, menos Z19, que espera la respuesta de Leonardo Ramírez) y los defectos de la segunda prueba
independiente (D-01 a D-20). Cada caso se comprueba como pide su informe. Los que ya tenían prueba están en prueba_diseno_movimiento.py:
Z12 en MV-18, Z14 en CM-09, Z16 y D-05 en MV-28, MV-29 y R10, D-01 en R1a a R1f, D-04 en R7b y D-07 en R-01.

Uso (desde comercial/sistema-comercial, con el entorno del backend):
  python -X utf8 pruebas/e2e/prueba_correcciones.py --salida <carpeta> [--parte borradores|lectura|cifras|aspecto|impreso|telefono|plazos|teclado|captura|clics|toques|tardias]
Sin --parte corre todas. Las partes no dependen entre sí: pruebas/e2e/correr_partes.py las corre a la vez en un solo navegador.
"""
import re
import sys
import xml.etree.ElementTree as ET
import zipfile
from decimal import ROUND_HALF_UP, Decimal
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import prueba_diseno_movimiento as D  # noqa: E402
from grabadora_movimiento import esperado, mover  # noqa: E402
from prueba_diseno_movimiento import (FRANJA, JS_ALINEADO, JS_LUZ, JS_PUNTO, KPIS, PERDER, RAPIDO, RETENER, MORADO, NARANJA, E, abierta, activo, actividad, alta, bloque, caso, cerrar, confirmar, contraste,  # noqa: E402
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


# ---------- Ayudas ----------
def tipo(pg, lista):
    pg.click(f".form-tipos [data-tipo='{lista}']"); quieto(pg)


def cada_filtro(pg, hacer):
    """Llama a hacer(filtro) sin filtros y con cada opción de los cinco filtros, de una en una (27 vistas)."""
    hacer("sin filtros")
    for f in FILTROS:
        for op in pg.eval_on_selector_all(f"select[data-f='{f}'] option", "L => L.map(o => o.value).filter(Boolean)"):
            pg.select_option(f"select[data-f='{f}']", op); quieto(pg); hacer(f"{f}: {op}")
            pg.select_option(f"select[data-f='{f}']", ""); quieto(pg)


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
    paso("ir a otra sección y volver", clic("#menu-cuentas"), clic("#menu-registro")); paso("cambiar de tipo y volver", clic(".form-tipos [data-tipo='Contratos']"), clic(".form-tipos [data-tipo='Cuentas']"))
    paso("pulsar otra vez «Nuevo registro»", clic("#menu-registro")); paso("cambiar un filtro en la dirección", lambda: pg.evaluate("location.hash = 'vista=registro&relacion=Prospecto'"))
    paso("imprimir y volver", lambda: pg.evaluate("dispatchEvent(new Event('beforeprint'))"), clic("#menu-registro"))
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
    sigue = (pg.locator("#v-cuentas").is_visible(), rect(pg, "#v-cuentas")[1] == donde[1], pg.inner_text("#avisoTardio p"), r["n"]); pg.click("#btnAvisoAccion"); pg.wait_for_selector("#errorFlujo"); quieto(pg)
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
    pg = P.abrir("renovaciones"); numero = lambda: int(re.search(r"\d+", pg.inner_text(".tarjeta-sc h4:has-text('Próximos pasos vencidos')")).group()); malos, vistos = {}, 0

    def ver(filtro):
        nonlocal vistos
        if not pg.locator("#v-renovaciones").is_visible():
            return
        n = numero(); enlace = pg.locator("#btnTodosVencidos")
        if enlace.count():
            texto = enlace.inner_text(); enlace.click(); quieto(pg); r = (texto, filas(pg, "#drCuerpo")); cerrar(pg); vistos += 1; bien = (f"Ver los {n} próximos pasos vencidos", n)
        else:
            r, bien = pg.locator("#alertasVencidos li").count(), n
        if r != bien:
            malos[filtro] = (r, bien)
    ver("sin filtros"); primero = numero()
    for i in range(1, pg.locator("select[data-f='responsable'] option").count()):
        pg.select_option("select[data-f='responsable']", index=i); quieto(pg); ver(f"responsable {i}")
    pg.click("#btnQuitar"); quieto(pg)
    aire = pg.evaluate("() => { const h = [...document.querySelectorAll('.tarjeta-sc h4')].find(x => x.textContent.startsWith('Contratos que vencen')); return [h.getBoundingClientRect().top - h.previousElementSibling.getBoundingClientRect().bottom, h.nextElementSibling.getBoundingClientRect().top - h.getBoundingClientRect().bottom].map(Math.round); }")
    caso("Z04a", "«Próximos pasos vencidos» abre todos los que cuenta, sin filtro y con cada responsable; el grupo de abajo se distingue (S-08)", (True, {}, True, True), (primero == 13, malos, vistos > 0, aire[0] >= 16 and aire[0] > aire[1]))
    oye, ve = {}, {}
    for v in ("cuentas", "actividades", "registros"):
        pg.click(f"#menu-{v}"); lejos(pg)
        for paso, hacer in (("filtrar", lambda: pg.select_option("select[data-f='responsable']", index=1)), ("quitar", lambda: pg.click("#btnQuitar"))):
            quieto(pg); hacer(); quieto(pg); pg.wait_for_timeout(80); oye[f"{v}: {paso}"], ve[f"{v}: {paso}"] = pg.text_content("#anuncio"), f"Mostrando {pg.inner_text('#conteo').strip()}."
    caso("Z04b", "El lector de pantalla oye el contador que se ve al filtrar y al quitar los filtros: en Cuentas, cuentas", (ve, "Mostrando 30 de 30 cuentas."), (oye, oye["cuentas: quitar"]))


def z05_z22(P):
    pg = P.abrir(); malas, ceros, vistas = {}, {}, 0
    n = lambda t: Decimal(t.replace(",", ""))

    def ver(filtro):
        nonlocal vistas
        if not pg.locator("#kpis").is_visible():
            return
        vistas += 1; det, val = pg.inner_text("#kpis [data-kpi='anualizada'] .det"), pg.inner_text("#kpis [data-kpi='anualizada'] .val")
        m = re.fullmatch(r"([\d.,]+) por 12(?:, más ([\d.,]+))?", det.strip())
        if m and (n(m[1]) * 12 + n(m[2] or "0")).quantize(Decimal(1), ROUND_HALF_UP) != n(val) or (not m and "Sin contratos" not in det) or (m and m[2] == "0"):
            malas[filtro] = (det, val)
        c = pg.evaluate("[...document.querySelectorAll('#v-tablero .num-link')].filter(b => b.textContent.trim() === '0').length")
        if c:
            ceros[filtro] = c
    cada_filtro(pg, ver)
    caso("Z05", "En las 27 vistas del tablero, la operación escrita en «Cartera anualizada» da el total y nunca dice «más 0»", ({}, True), (malas, vistas >= 27))
    caso("Z22", "En las 27 vistas del tablero ningún cero se puede pulsar", {}, ceros)


def z21_z23(P):
    pg = P.abrir("registros", consulta=RAPIDO); pg.select_option("#selLista", "Cuentas"); quieto(pg); con = pg.locator("#tabla .chip-completar").count(); pg.select_option("#selCompletar", "1"); quieto(pg)
    cortados = pg.eval_on_selector_all("#tabla td.fija2 .c1", "cs => cs.filter(c => c.scrollWidth > c.clientWidth + 1).length")
    caso("Z21", "«Sólo por completar» no repite la insignia en cada renglón y el nombre se lee completo", (True, 0, True, 0), (con > 0, pg.locator("#tabla .chip-completar").count(), filas(pg, "#tabla") > 0, cortados))
    pg.select_option("#selCompletar", ""); pg.select_option("#selLista", "Contratos"); quieto(pg); pg.locator("#tabla tbody .row-link").first.click(); quieto(pg)
    venc = pg.eval_on_selector_all("#drCuerpo dt", "ds => ds.filter(d => /vencimiento/i.test(d.textContent)).map(d => d.textContent)"); cerrar(pg)
    ir(pg, "oportunidades"); pg.click("#sub-tablero"); quieto(pg); avisos = pg.locator(".col.corta .col-aviso").all_inner_texts()
    alta(pg); textos = pg.inner_text("#v-registro"); llenar_cuenta(pg, "Cuenta del historial"); revisar(pg); confirmar(pg); textos += pg.inner_text("#acuse")
    pg.select_option("#selRol", "demo-oid-consulta"); esperar_listo(pg); quieto(pg); ir(pg, "cuentas")
    caso("Z23", "«Vencimiento» se escribe una vez en la ficha del contrato, el aviso de la columna dice «A la vista», se dice «historial» y no «bitácora», y las tarjetas de Consulta no repiten que no ve contactos",
         (1, True, False, True, 0), (sum(1 for x in venc if x.strip() in ("Vencimiento", "Fecha de vencimiento")), bool(avisos) and all(re.match(r"A la vista, \d+ de \d+", a) for a in avisos), "bitácora" in textos, "historial" in textos, pg.inner_text("#cuentas").count("no visibles para tu rol")))


def parte_cifras(P):
    for f in (z04, z05_z22, z21_z23):
        bloque(f.__name__, f, P); P.cerrar()


# ---------- Z06, Z07, Z11, Z13, Z15, Z17, Z18, Z20, Z26 y Z27 (D-06): cómo se ve ----------
JS_BAJOS = "() => { " + JS_LUZ + """ const malos = {}, w = document.createTreeWalker(document.querySelector('#app'), NodeFilter.SHOW_TEXT); let n;
  while ((n = w.nextNode())) { const e = n.parentElement; if (!n.textContent.trim() || e.closest('svg, [hidden], .sr-only, option, .rep-tramo, :disabled')) continue;
    const g = document.createRange(); g.selectNodeContents(n); const r = g.getBoundingClientRect(), s = getComputedStyle(e); if (!r.width || s.visibility === 'hidden' || s.opacity === '0') continue;
    const c = contraste(e); if (c < 4.5) malos[`${e.className || e.tagName} «${n.textContent.trim().slice(0, 24)}»`] = c; }
  return malos; }"""


def z06(P):
    malos = {}

    def ver(donde):
        r = pg.evaluate(JS_BAJOS)
        if r:
            malos[donde] = r
    for tema in ("light", "dark"):
        pg = P.abrir(tema=tema, reducido=True, consulta=RAPIDO)
        pg.select_option("select[data-f='relacion']", index=1); quieto(pg)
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
    r = pg.evaluate("""() => { const filas = new Map(); for (const c of document.querySelectorAll('#cuentas .acc')) { const b = c.getBoundingClientRect(), k = Math.round(b.top); (filas.get(k) || filas.set(k, []).get(k)).push(c); }
      const igual = (cs, f) => new Set(cs.map(c => { const e = f(c); return e ? Math.round(e.getBoundingClientRect().top - c.getBoundingClientRect().top) : 'no está'; })).size === 1;
      const base = c => { const g = document.createRange(), e = c.querySelector('.acc-h').lastElementChild; g.selectNodeContents(e); const r = g.getBoundingClientRect(), tam = parseFloat(getComputedStyle(e).fontSize); return r.top + r.height / 2 + tam * 0.35 - c.getBoundingClientRect().top; };
      const renglon = cs => Math.max(...cs.map(base)) - Math.min(...cs.map(base));
      const malas = []; for (const [k, cs] of filas) if (new Set(cs.map(c => Math.round(c.getBoundingClientRect().height))).size > 1 || !igual(cs, c => c.querySelector('.acc-h .lnk')) || renglon(cs) > 1.5) malas.push([k, cs.map(c => Math.round(c.getBoundingClientRect().height))]);
      return [filas.size, malas]; }""")
    alta(pg); tipo(pg, "Oportunidades"); pg.select_option("#f-Etapa", "Propuesta enviada"); aire = pg.evaluate("Math.round(document.querySelector('.form-rejilla').getBoundingClientRect().top - document.querySelector('#formCriterio').getBoundingClientRect().bottom)")
    elegido = estilo(pg, ".form-tipos [aria-pressed='true']", "background-color")[0]
    caso("Z07", "Las tarjetas de cuentas de un mismo renglón miden lo mismo, con el nombre y la insignia a la misma altura; lo que exige la etapa queda a 12 píxeles de los campos", (True, [], 12), (r[0] > 3, r[1], aire))
    caso("Z15", "El tipo de alta elegido no compite con «Revisar y guardar»: fondo suave, ni el morado lleno ni el naranja del botón principal", (True, NARANJA), (elegido not in (MORADO, NARANJA), estilo(pg, "#btnRevisar", "background-color")[0]))
    ir(pg, "renovaciones"); franjas = pg.eval_on_selector_all(".alerta-lista li, .cambio, .lista-cambios li", "es => es.filter(e => parseFloat(getComputedStyle(e).borderLeftWidth) > 1).length"); n = pg.locator(".alerta-lista li").count()
    ir(pg, "registros"); pg.locator("#tabla tbody .row-link").first.click(); quieto(pg); franjas += pg.eval_on_selector_all(".historial li", "es => es.filter(e => parseFloat(getComputedStyle(e).borderLeftWidth) > 1).length"); m = pg.locator(".historial li").count()
    caso("Z18", "Las alertas y el historial no llevan franja de color a un lado", (0, True, True), (franjas, n > 0, m > 0)); cerrar(pg)
    pg.keyboard.press("Tab"); pg.focus(".skip"); pg.keyboard.press("Enter"); quieto(pg); pg.evaluate("document.querySelector('#principal').focus()")
    caso("Z26", "El contenido recibe el foco sin un recuadro alrededor de toda la página", ("#principal", "none"), (activo(pg), estilo(pg, "#principal", "outline-style")[0]))
    # El tema se pone antes de pintar: en «interactive» todavía no corren los programas de la página
    pg = P.abrir(tema="dark", guion="document.addEventListener('readystatechange', () => { window.__temas = [...(window.__temas || []), document.documentElement.dataset.bsTheme]; });")
    caso("Z20", "Con el tema oscuro guardado, la página ya es oscura antes de pintarse por primera vez", "dark", pg.evaluate("window.__temas[0]"))


def z11_z17(P):
    for tema in ("light", "dark"):
        pg = P.abrir(tema=tema); malas, tapa = {}, {}
        for g, j in (("embudo", 1), ("cartera", 1), ("renovaciones", 1), ("vencidos", 0), ("actividad", 0)):
            pg.eval_on_selector(f"#g-{g}", "e => e.scrollIntoView({ block: 'center' })"); lejos(pg); quieto(pg); x, y = pg.evaluate(JS_PUNTO, [f"#g-{g}", j])
            r = mover(pg, lambda: (pg.mouse.move(x, y), pg.wait_for_timeout(60), pg.mouse.move(x + 3, y), pg.wait_for_timeout(120)))
            t = pg.evaluate("""([g, j]) => { const t = document.querySelector(`#g-${g} .apexcharts-tooltip`), b = [...document.querySelectorAll(`#g-${g} path.apexcharts-bar-area[j="${j}"]`)].filter(p => p.getBoundingClientRect().width > 0.5); if (!t.classList.contains('apexcharts-active')) return ['sin cuadro'];
              const a = t.getBoundingClientRect(); return [getComputedStyle(t).transitionProperty === 'none' || parseFloat(getComputedStyle(t).transitionDuration) === 0, Math.max(...b.map(p => { const r = p.getBoundingClientRect(); return Math.round(100 * Math.max(0, Math.min(a.right, r.right) - Math.max(a.left, r.left)) * Math.max(0, Math.min(a.bottom, r.bottom) - Math.max(a.top, r.top)) / (r.width * r.height)); }))]; }""", [g, j])
            if t[0] is not True or [c for c in r["css"] if c["propiedad"] in ("left", "top")]:
                malas[g] = t
            if len(t) > 1 and t[1] > 2:
                tapa[g] = t[1]
        caso(f"Z11-{tema}", "El cuadro emergente de las gráficas aparece en su lugar, sin deslizarse", {}, malas)
        caso(f"Z17-{tema}", "El cuadro emergente no tapa la barra que se señala (por ciento tapado)", {}, tapa)
        eje = pg.evaluate("() => { " + JS_LUZ + """ const m = document.body.appendChild(document.createElement('i')); m.style.color = 'var(--border)'; const borde = getComputedStyle(m).color; m.remove(); // el color ya resuelto: el lienzo no entiende light-dark()
          const brillo = c => lum(rgba(c)), fondoG = lum(fondo(document.querySelector('#g-embudo')));
          const de = s => [...document.querySelectorAll(s)].filter(e => e.getBoundingClientRect().width + e.getBoundingClientRect().height > 1).map(e => getComputedStyle(e).stroke);
          const ejes = de('.grafica .apexcharts-xaxis-tick, .grafica .apexcharts-grid-borders line'), cuad = de('.grafica .apexcharts-gridline'); const lejos = c => Math.abs(brillo(c) - fondoG);
          return [ejes.length > 0, ejes.every(c => lejos(c) <= Math.max(lejos(borde), ...cuad.map(lejos)) + 0.002)]; }""")
        caso(f"Z13-{tema}", "La línea y las marcas del eje no se ven más que la cuadrícula ni que los bordes", [True, True], eje)
        P.cerrar()


def z27(P):
    malas = {}
    for ancho in (1366, 768, 601, 600, 390):
        pg = P.abrir(ancho=ancho, alto=900); pg.evaluate("for (const d of document.querySelectorAll('details.datos-grafica')) d.open = true"); pg.wait_for_timeout(500); quieto(pg); r = {}
        for g in ("embudo", "cartera", "semaforo", "concentracion", "renovaciones", "vencidos", "actividad"):
            r[g] = pg.evaluate(JS_ALINEADO, f"#d-{g}")
        ir(pg, "oportunidades"); r["pie del embudo"] = pg.evaluate(JS_ALINEADO, "#e-tabla tfoot")
        malas.update({f"{k}-{ancho}": v for k, v in r.items() if not v["n"] or v["peor"] > 0.5 or v["area"] < 32 or (ancho > 600 and any(a > 41 for a in v["altos"]))}); P.cerrar()
    caso("Z27", "D-06: en las siete tablas de datos de las gráficas y en el pie del embudo, el nombre y su número van a la misma altura (0.5 píxeles o menos), a cinco anchos, y el renglón de una línea mide 41", {}, malas)


def parte_aspecto(P):
    for f in (z06, z07_z18, z11_z17, z27):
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
  if (!r.width || !r.height) return quien + ' sin tamaño'; if (e.matches('[role=region], #principal, .grafica *') || r.height > innerHeight * 0.6) return null;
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
    ve = """() => { const c = document.querySelector('.sc-cabecera'), techo = getComputedStyle(c).position === 'sticky' ? c.getBoundingClientRect().bottom : 0, bien = e => { const r = e.getBoundingClientRect(); return r.top >= techo - 0.5 && r.bottom <= innerHeight + 0.5; };
      const b = document.activeElement; return [b.dataset.b, bien(b), bien(document.querySelector('#renTabla tbody tr'))]; }"""
    malos, tipos = {}, set()
    for reducido in (False, True):
        for ancho, alto in ((390, 664), (390, 844), (430, 932), (768, 1024), (820, 1180), (1024, 768), (1100, 800), (1180, 820), (1366, 768), (1440, 900), (1920, 950)):
            pg = P.abrir("renovaciones", ancho=ancho, alto=alto, reducido=reducido); quien = f"{ancho} por {alto}{', reducido' if reducido else ''}"
            con = pg.eval_on_selector_all("#ren .ren-b", "bs => bs.filter(b => b.dataset.n !== '0').map(b => b.dataset.b)")
            for i, k in enumerate((con[0], con[-1])):
                lejos_ = pg.evaluate("document.querySelector('#ren').getBoundingClientRect().bottom > innerHeight * 0.6"); r = mover(pg, lambda: pg.click(f"#ren .ren-b[data-b='{k}']")); que = "compartido" if lejos_ else "fundido"; tipos.add((que, reducido))
                bien = ([k, True, True], [esperado(que, reducido, None if lejos_ else "#v-renovaciones .zona")]); v = (pg.evaluate(ve), r["resumen"])
                if v != bien:
                    malos[f"{quien}: {k}, clic {i + 1}"] = v
            pg.click("#btnTodosPlazos"); quieto(pg); v = pg.evaluate(ve)
            if v[:2] != [con[-1], True] or pg.locator("#ren [aria-pressed='true']").count():
                malos[f"{quien}: ver todos"] = v
            P.cerrar()
    caso("Z35", "Pulsar un plazo de Renovaciones deja a la vista el plazo y su primer contrato en once tamaños de ventana; si no caben, los plazos suben en una sola pieza (300 milisegundos; con «reducir movimiento» no viajan) y «Ver todos los plazos» regresa a ellos",
         ({}, {("compartido", False), ("fundido", False), ("compartido", True), ("fundido", True)}), (malos, tipos))
    pg = P.abrir("renovaciones"); m = pg.evaluate("() => { const [a, r] = ['.alertas-hoy', '.alertas-hoy ~ .tarjeta-sc, .tarjeta-sc:has(#renTabla)'].map(s => document.querySelector('#v-renovaciones ' + s).getBoundingClientRect()); const t = document.querySelector('.tarjeta-sc:has(#renTabla)').getBoundingClientRect(); return [a.top === t.top, a.left < t.left]; }")
    caso("Z35-escritorio", "A 1366, «Alertas de hoy» sigue a la izquierda de «Renovaciones», en el mismo renglón", [True, True], m)


def z36(P):
    """Con la barra de desplazamiento a la vista: Playwright la esconde, y por eso esta prueba abre su propio navegador."""
    P.cerrar(); nav = P.nav.browser_type.launch(channel="msedge", headless=True, ignore_default_args=["--hide-scrollbars"])
    try:
        Q = D.Paginas(nav, P.url); pg = Q.abrir(ancho=1366, alto=1400); anchos = {}
        for v in E.VISTAS:
            ir(pg, v); anchos[v] = pg.evaluate("Math.round(document.querySelector('.sc-cabecera').getBoundingClientRect().width)")
        # El embudo cabe entero en esa ventana: ahí es donde quedaba la franja vacía al abrir una ficha
        ir(pg, "oportunidades"); sobra = pg.evaluate("document.documentElement.scrollHeight <= innerHeight"); pg.locator("#v-oportunidades .num-link").first.click(); quieto(pg)
        velo = pg.evaluate("() => { const r = document.querySelector('#scrim').getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom, document.documentElement.clientWidth, getComputedStyle(document.body).overflowY, getComputedStyle(document.documentElement).scrollbarGutter]; }")
        caso("Z36", "Con la barra de desplazamiento a la vista, a 1366 por 1400, el encabezado mide lo mismo en las ocho secciones; con una ficha abierta, el velo llega hasta la barra y no queda una franja vacía",
             ({v: 1279 for v in E.VISTAS}, True, [0, 0, 1351, 1400, 1351, "scroll", "auto"]), (anchos, sobra, velo))
        Q.cerrar()
    finally:
        nav.close()


def telefono(P):
    pg = P.abrir("actividades", ancho=390, alto=844)
    largo = pg.evaluate("""() => { const bs = [...document.querySelectorAll('#tablaActividades tbody .row-link')], b = bs.reduce((a, x) => (x.textContent.length > a.textContent.length ? x : a)); const g = document.createRange(); g.selectNodeContents(b);
      return [b.textContent.length >= 30, new Set([...g.getClientRects()].map(r => Math.round(r.top))).size]; }""")
    caso("Z08", "A 390, el nombre de cuenta más largo de Actividades cabe en un renglón", [True, 1], largo)
    ir(pg, "renovaciones"); m = pg.evaluate("""() => { const t = document.querySelector('#renTabla'), caja = t.closest('.tbl-wrap').getBoundingClientRect(), der = e => { const g = document.createRange(); g.selectNodeContents(e); return Math.round(g.getBoundingClientRect().right); };
      const filas = [...t.tBodies[0].rows], pies = [...t.tFoot.rows]; return [Math.max(...filas.map(f => Math.round(caja.right - f.getBoundingClientRect().right))) <= 2, new Set(filas.concat(pies).map(f => der(f.cells[f.cells.length - 1]))).size]; }""")
    caso("D-16", "A 390, los renglones de Renovaciones llegan a la orilla y los importes terminan en el mismo píxel que su total", [True, 1], m)
    ir(pg, "cuentas"); busca = pg.eval_on_selector("#buscaCuenta", "b => [Math.round(b.getBoundingClientRect().width), b.parentElement.clientWidth]"); largos = pg.eval_on_selector_all("#cuentas .acc-h .lnk", "L => L.map(e => e.textContent.length)"); c = []
    for i in (largos.index(min(largos)), largos.index(max(largos))):
        pg.locator("#cuentas .acc-h .lnk").nth(i).click(); quieto(pg); c.append(pg.eval_on_selector("#drCerrar", "b => [b.scrollWidth <= b.clientWidth, b.getBoundingClientRect().right <= innerWidth, b.textContent, Math.round(b.getBoundingClientRect().width)]")); cerrar(pg)
    caso("Z24", "A 390, el buscador ocupa todo el ancho y «Cerrar» se lee completo en la ficha, sin encogerse con el nombre más largo", ([358, 358], [True, True, "Cerrar"], c[0][3]), (busca, c[1][:3], c[1][3]))
    ir(pg, "reporte"); m = pg.evaluate("""() => { const t = document.querySelector('#repPasos'), caja = t.parentElement; const ds = [...t.querySelectorAll('td')].filter(d => d.textContent.trim()); return [caja.scrollWidth <= caja.clientWidth + 1, ds.length > 0, ds.filter(d => { const r = d.getBoundingClientRect(); return !r.width || r.right > innerWidth; }).length]; }""")
    caso("Z25", "A 390, «Próximos pasos» del reporte se lee completo, sin desplazarse a lo ancho", [True, True, 0], m)
    ir(pg, "tablero"); pg.focus("#btnMenu"); pg.keyboard.press("Tab"); sigue = activo(pg); pg.click("#btnMenu"); quieto(pg); con = pg.evaluate("[document.querySelector('.sc-cuerpo').inert, document.querySelector('#lateral').contains(document.activeElement)]")
    pg.keyboard.press("Escape"); quieto(pg); sin = pg.evaluate("[document.querySelector('.sc-cuerpo').inert, getComputedStyle(document.querySelector('#lateral')).visibility]")
    caso("Z10", "A 390, el menú cerrado no recibe el tabulador (después de su botón sigue «Actualizar»); abierto, lo que tapa tampoco", ("#btnActualizar", [True, True], [False, "hidden"]), (sigue, con, sin))


def parte_telefono(P):
    for f in (telefono, z31):
        bloque(f.__name__, f, P); P.cerrar()


# ---------- Z28 a Z30, Z32 y Z34; D-03 y D-11 a D-14: el teclado y los clics repetidos ----------
def z28(P):
    pg = P.abrir("oportunidades"); etapa = lambda: pg.input_value("select[data-f='etapa']"); malos = {}
    for g in ("e-conteo", "e-valor"):
        for k in ("Reunión agendada", "Propuesta enviada"):
            for ms in (260, 400, 700):
                ir(pg, "oportunidades"); a = rect(pg, f"#{g} .bar-row[data-k='{k}']"); x, y = (a[0] + a[2]) / 2, (a[1] + a[3]) / 2
                pg.mouse.click(x, y); pg.wait_for_timeout(ms); con = etapa(); notas = pg.locator("#v-oportunidades .nota-filtro").count(); pg.mouse.click(x, y); quieto(pg)
                if (con, notas, etapa()) != (k, 1, ""):
                    malos[f"{g} {k} {ms}"] = (con, notas, etapa())
                    pg.eval_on_selector("#btnQuitar", "b => b.click()"); quieto(pg)
    caso("Z28", "D-11: dos clics en el mismo punto de una barra, separados 260, 400 y 700 milisegundos, ponen y quitan el mismo filtro; el aviso se dice una vez", {}, malos)


def z29(P):
    pg = P.abrir("registros", consulta=RAPIDO); focos = {}
    for b in ("#btnCsv", "#btnExcel"):
        pg.focus(b); pg.keyboard.press("Enter"); pg.wait_for_selector("#mensajeDescarga"); quieto(pg); focos[b] = activo(pg); pg.select_option("#selLista", "Cuentas"); quieto(pg)
    caso("Z29", "D-12: después de descargar con el teclado, el foco sigue en el botón", {"#btnCsv": "#btnCsv", "#btnExcel": "#btnExcel"}, focos)


def z30(P):
    pg = P.abrir(); ancho = lambda: pg.evaluate("Math.round(document.querySelector('#lateral').getBoundingClientRect().width)"); pg.mouse.move(36, 330); quieto(pg); pg.click("#btnFijar"); quieto(pg); pasos = [ancho()]
    pg.click("#btnFijar"); quieto(pg); pasos.append(ancho()); pg.mouse.move(700, 400, steps=3); quieto(pg); pasos.append(ancho()); pg.mouse.move(36, 330, steps=3); quieto(pg); pasos.append(ancho())
    lejos(pg); quieto(pg); pg.focus("#btnFijar"); pg.keyboard.press("Enter"); pg.keyboard.press("Enter"); quieto(pg)
    caso("Z30", "D-14: «Plegar el menú» lo pliega aunque el cursor siga encima, y vuelve a abrirse cuando sale y regresa; con el teclado sigue abierto mientras tenga el foco", ([252, 72, 72, 252], 252), (pasos, ancho()))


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
        faltan = pg.eval_on_selector_all("#formRegistro .campo:not([hidden]):has(.req:not([hidden]))", "cs => cs.map(c => c.querySelector('select, input, textarea')).filter(e => e && !e.value).map(e => [e.id, e.tagName === 'SELECT' ? 'select' : e.type])")
        for c, clase in faltan:
            pg.select_option(f"#{c}", index=1) if clase == "select" else pg.fill(f"#{c}", {"date": "2027-01-15", "number": "1"}.get(clase, "Texto de prueba"))


# Cómo estaba el botón en el momento de cada clic o toque
AL_PULSAR = "() => { window.alPulsar = []; addEventListener('pointerdown', () => { window.alPulsar.push((" + BOTON + ")()); window.pulsado = performance.now(); }, true); }"


def dos_veces(pg, ms, toque, propio):
    """Dos clics, o dos toques, separados: el primero en «Revisar y guardar» y el segundo en ese mismo punto o, si propio, en «Confirmar y guardar»,
    que en algunas listas queda en otro lugar. Devuelve cómo estaba el botón al recibir el segundo y cómo queda después. Con el equipo cargado el
    segundo puede llegar cuando el botón ya se encendió (600 milisegundos) y guardaría de verdad: ese intento no se pulsa y se repite."""
    pulsar = pg.touchscreen.tap if toque else pg.mouse.click; centro = lambda s: (lambda a: ((a[0] + a[2]) / 2, (a[1] + a[3]) / 2))(rect(pg, s))
    for _ in range(12):
        pg.locator("#btnRevisar").scroll_into_view_if_needed(); quieto(pg); x, y = centro("#btnRevisar"); pg.evaluate("window.alPulsar.length = 0"); pulsar(x, y); pg.wait_for_timeout(ms)
        segundo = centro("#btnConfirmar") if propio else (x, y)
        if pg.evaluate("performance.now() - window.pulsado") < 550:
            break
        quieto(pg); pg.click("#btnVolverEditar"); quieto(pg)
    pulsar(*segundo); pg.wait_for_timeout(700 - ms); quieto(pg)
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
    """Espera a que la página pida lo que se va a retener."""
    while not pg.evaluate("window.retenidas.length"):
        pg.wait_for_timeout(20)


def abrir_oportunidad(pg, n, editar=False):
    ir(pg, "registros"); pg.select_option("#selLista", "Oportunidades"); quieto(pg); pg.locator("#tabla tbody .row-link").nth(n).click(); quieto(pg)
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
            pg.click("#btnConfirmar"); pg.wait_for_selector("#btnConfirmar[disabled]"); abrir_oportunidad(pg, 3, que == "edición"); antes = pg.evaluate(VE); soltar = "soltar()" if tarda == "guardado" else SOLTAR
            if que == "edición":
                bien = escribir(pg, soltar)
            else:
                pg.evaluate(soltar); pg.wait_for_selector("#avisoTardio:not([hidden])"); esperar_listo(pg); quieto(pg); bien = activo(pg) == "#drCerrar"
            aviso = re.sub(r"OP-\d+", "OP-N", pg.inner_text("#avisoTardio p")) if pg.locator("#avisoTardio p").count() else None; despues = pg.evaluate(VE)
            pg.evaluate(RETENIDAS, None); r = (bien, {k: (antes[k], despues[k]) for k in antes if antes[k] != despues[k] and k != "conteo"}, aviso, guardados(pg, "Oportunidades", "Oportunidad A"))
            if r != (True, {}, "Se guardó la oportunidad «Oportunidad A» (OP-N).", [1, 1]):
                vistos[f"tarda {tarda}, {que}"] = r
            P.cerrar()
    caso("Tardía B y F", "Se guarda A y se escribe en la edición de B, o se abre la ficha de B; tarda el guardado o la lectura que sigue: B sigue en la pantalla, no se pierde ni una letra y un aviso dice que se guardó A", {}, vistos)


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
            pg.wait_for_timeout(200); pg.evaluate(SOLTAR); pg.wait_for_selector("#errorFlujo", state="detached"); esperar_listo(pg); quieto(pg); vistos["se queda"] = (pg.input_value("#f-Title"), pg.inner_text("#t-registro")[:16])
        else:
            abrir_oportunidad(pg, 3, True); antes = pg.evaluate(VE); bien = escribir(pg, SOLTAR); vistos["se va"] = (bien, pg.evaluate(VE) == antes)
        P.cerrar()
    caso("Tardía C", "«Cargar la versión vigente» tarda: si la persona ya escribe en la edición de otra oportunidad, ese formulario no cambia; si se quedó, carga la versión vigente", {"se va": (True, True), "se queda": ("Con dos versiones", "Editar actividad")}, vistos)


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
            pg.click(f"#btn{formato}"); pedida(pg); pg.select_option("select[data-f='etapa']", "Negociación"); quieto(pg); filtradas = filas(pg, "#tabla"); pg.evaluate(SOLTAR)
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
    """«Ver los datos de la gráfica» abierto con un clic, sin poner el foco en sus renglones."""
    vistos = {}; VER = "() => [[...document.querySelectorAll('#v-tablero details[open] table[id]')].map(t => t.id), document.activeElement.tagName]"
    for ancho, alto in ((1366, 768), (390, 844)):
        pg = P.abrir("tablero", ancho=ancho, alto=alto, consulta=RAPIDO); ver = lambda: (pg.wait_for_timeout(500), esperar_listo(pg), quieto(pg), pg.evaluate(VER))[-1]; abrir = lambda: pg.click("#t-semaforo details:has(#d-semaforo) summary")
        abrir(); pasos = [ver()]; pg.set_viewport_size({"width": ancho, "height": alto - 80}); pasos.append(ver()); pg.set_viewport_size({"width": ancho + 60, "height": alto - 80}); pasos.append(ver())
        pg.evaluate("document.body.dataset.listo = 'esperando'"); pg.click("#btnActualizar"); pasos.append(ver()[:1]); abrir(); cerrada = ver()[0]; pg.set_viewport_size({"width": ancho, "height": alto}); vistos[ancho] = (pasos, cerrada, ver()[0]); P.cerrar()
    caso("Tablas", "«Ver los datos de la gráfica», abierto con un clic, sigue abierto y con el foco en su título al cambiar el alto o el ancho, y abierto después de «Actualizar»; cerrado, sigue cerrado (a 1366 y 390)",
         {a: ([[["d-semaforo"], "SUMMARY"]] * 3 + [[["d-semaforo"]]], [], []) for a in vistos}, vistos)


def z34(P):
    pg = P.abrir("cuentas", consulta="?inactividad=6"); pg.locator("#cuentas .acc-h .lnk").first.click(); quieto(pg); pg.locator("#drCuerpo button").first.focus(); dentro = activo(pg)
    pg.wait_for_selector("body[data-aviso-inactividad='1']", state="attached"); quieto(pg); pasos = []
    for t in ("Escape", "Tab", "Shift+Tab", "Escape"):
        pg.keyboard.press(t); pasos.append((activo(pg), abierta(pg)))
    pg.click("#btnSeguir"); quieto(pg); vuelve = (activo(pg), abierta(pg)); pg.keyboard.press("Escape"); quieto(pg)
    caso("Z34", "D-13: con «¿Sigues ahí?» a la vista, Escape y el tabulador dejan el foco en «Seguir trabajando» y la ficha abierta; al pulsarlo el foco vuelve a la ficha y Escape la cierra", ([("#btnSeguir", True)] * 4, (dentro, True), False), (pasos, vuelve, abierta(pg)))


def parte_tardias(P):
    for f in (tardia_guardado, tardia_misma_ficha, tardia_vigente, tardia_lectura, tardia_descarga, tablas_abiertas, z32_repintado):
        bloque(f.__name__, f, P); P.cerrar()


def parte_teclado(P):
    for f in (z28, z29, z30, z32, z34):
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
    for c, clase in pg.eval_on_selector_all("#formRegistro .campo:not([hidden]):has(.req:not([hidden]))", "cs => cs.map(c => c.querySelector('select, input')).filter(e => e && !e.value).map(e => [e.id, e.type])"):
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
    caso("Z33b", "El aviso del monto sigue después de «Actualizar», aunque el navegador ya no recuerde lo que se escribió; al corregirlo pasa a la confirmación", (NUM, 0, True), (sigue, no_pasa, "35.0 miles" in pg.inner_text("#confirmacion")))
    pg.click("#btnVolverEditar"); quieto(pg); r = {}
    for t in ("9" * 20, "-5"):
        pg.fill("#f-HonorarioEsperado", t); r[t[:3]] = (dice("HonorarioEsperado"), pg.inner_text("#m-HonorarioEsperado")); pg.click("#btnRevisar"); quieto(pg); r[t[:3]] += (pg.locator("#btnConfirmar").count(),)
    caso("S-04", "Un monto de 20 cifras dice en su campo por qué no pasa, y uno negativo no muestra «-0.0 miles»", {"999": ("Admite hasta 15 cifras antes del punto.", "", 0), "-5": ("No puede ser menor que 0.", "", 0)}, r)


PARTES = {
    "borradores": parte_borradores, "lectura": parte_lectura, "cifras": parte_cifras, "aspecto": parte_aspecto, "impreso": lambda P: bloque("z09", z09, P),
    "telefono": parte_telefono, "plazos": lambda P: (bloque("z35", z35, P), bloque("z36", z36, P)), "teclado": parte_teclado, "captura": lambda P: bloque("z33", z33, P),
    "clics": lambda P: bloque("z32_clics", z32_clics, P, 1366, 768, False), "toques": lambda P: bloque("z32_toques", z32_clics, P, 390, 844, True), "tardias": parte_tardias
}


if __name__ == "__main__":
    D.main(PARTES, "correcciones", __doc__)
