# -*- coding: utf-8 -*-
"""Prueba de la captura de la versión 1.9.0, en modo de demostración, con Microsoft Edge sin ventana y datos inventados: el alta corta, agregar lo que
falta sin salir del formulario, la actividad que mueve el próximo paso de su oportunidad (también si el segundo guardado falla), completar los
registros uno detrás de otro, lo que sigue después de guardar, el conflicto de versión sin perder lo escrito, «Qué mover hoy» y «Renovaciones y alertas».

Uso (desde comercial/sistema-comercial, con el entorno del backend):
  python -X utf8 pruebas/e2e/prueba_captura.py --salida <carpeta> [--parte alta|buscador|seguimiento|completar|intenciones|mover|renovaciones]
Sin --parte corre todas. Las partes no dependen entre sí: pruebas/e2e/correr_partes.py las corre a la vez en un solo navegador.
"""
import datetime as dt
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import prueba_diseno_movimiento as D  # noqa: E402
from prueba_diseno_movimiento import E, PERDER, RAPIDO, RETENER, abierta, activo, bloque, caso, cerrar, esperar_listo, guardados, ir, lejos, quieto, revisar  # noqa: E402

HOY = dt.date.today()
LISTAS = "sistemaComercialDemo.exportarListas()"


# ---------- Ayudas ----------
def L(pg):
    return pg.evaluate(LISTAS)


def reg(pg, lista, id_):
    return next(x for x in L(pg)[lista] if x["id"] == id_)


def movs(pg, lista, id_):
    """Los movimientos de un registro, del primero al último, con lo que cambió."""
    return pg.evaluate("([l, i]) => sistemaComercialDemo.exportarListas().Movimientos.filter(m => m.campos.ListaElemento === l && m.campos.IdElemento === i).map(m => [m.campos.Accion, JSON.parse(m.campos.CamposCambiados)])", [lista, id_])


def buscar(pg, texto, tecla="Enter"):
    """Elige una cuenta en el buscador escribiendo parte del nombre."""
    pg.click("#b-Cuenta"); pg.keyboard.press("Control+A"); pg.keyboard.type(texto)
    if tecla:
        pg.keyboard.press(tecla)


def a_la_vista(pg):
    """Los campos que se ven, en su orden."""
    return pg.eval_on_selector_all("#formRegistro .campo", "cs => cs.filter(c => c.checkVisibility()).map(c => c.dataset.campo)")


def confirmar(pg, espera="#acuse"):
    pg.click("#btnConfirmar:not([aria-disabled='true'])"); pg.wait_for_selector(espera); quieto(pg)  # los primeros 600 milisegundos está apagado


def vencidos(pg):
    """Cuántos próximos pasos vencidos dice el título de su grupo: el último número, porque antes puede decir cuántos enseña."""
    return int(re.findall(r"\d+", pg.inner_text("#pasosLista tbody[data-grupo='vencidos'] .casa-grupo"))[-1])


def valores(pg, *claves):
    return [pg.input_value(f"#f-{k}") if pg.locator(f"#f-{k}").count() else None for k in claves]


# ---------- El alta corta ----------
def alta_corta(P):
    pg = P.abrir("registro", consulta=RAPIDO)
    ve = a_la_vista(pg); empieza = valores(pg, "Etapa", "Responsable", "Moneda")
    caso("ALTA-01", "Una oportunidad nueva pregunta tres cosas, una por columna; la etapa, la moneda y quien captura ya vienen puestos y lo que casi nunca se sabe está plegado con su nombre",
         ({"Qué es": ["Cuenta", "Servicio", "Title", "ContactoPrincipal"], "Cuánto puede entrar": ["Etapa", "HonorarioEsperado", "Moneda", "TipoIngreso", "FechaEsperadaCierre"], "Qué sigue": ["ProximoPaso", "FechaProximoPaso", "Responsable"]}, 12, ["Identificado", "11", "Dólares"], False, True),
         (pg.evaluate("Object.fromEntries([...document.querySelectorAll('.form-grupo')].map(g => [g.querySelector('h3').textContent, [...g.querySelectorAll('.campo')].filter(c => c.checkVisibility()).map(c => c.dataset.campo)]))"), len(ve), empieza, pg.evaluate("document.querySelector('#formMas').open"), "prioridad" in pg.inner_text("#formMas summary")))
    pide = pg.eval_on_selector_all("#formPrimero .campo", "cs => cs.filter(c => c.checkVisibility() && !c.querySelector('.casa-opcional')?.checkVisibility()).map(c => c.dataset.campo)")
    caso("ALTA-01b", "Lo obligatorio no lleva nada y lo demás dice «opcional»; el lector de pantalla oye lo obligatorio. A 1366 por 768 cabe sin desplazarse: ningún campo queda debajo de la barra para guardar", (["Cuenta", "Title", "Etapa", "ProximoPaso", "FechaProximoPaso", "Responsable"], sorted(pide), True, []),
         (pide, sorted(pg.eval_on_selector_all("#formRegistro [aria-required='true']", "L => L.map(e => e.closest('.campo').dataset.campo)")), pg.eval_on_selector("#btnRevisar", "b => b.getBoundingClientRect().bottom <= innerHeight"),
          pg.evaluate("() => { const y = document.querySelector('.formulario .casa-acciones').getBoundingClientRect().top; return [...document.querySelectorAll('#formRegistro .campo')].filter(c => c.checkVisibility() && c.querySelector('input:not([type=hidden]),select,textarea,button')?.getBoundingClientRect().bottom > y).map(c => c.dataset.campo); }")))
    buscar(pg, "bahia azul"); contacto = pg.eval_on_selector("#f-ContactoPrincipal", "s => s.selectedOptions[0].textContent")
    pg.select_option("#f-Servicio", label="Ajuste en sitio"); nombre = pg.input_value("#f-Title")
    pg.fill("#f-ProximoPaso", "Enviar presentación"); pg.click(".rapida >> text=En una semana"); fecha = pg.input_value("#f-FechaProximoPaso"); dice = pg.inner_text("#d-FechaProximoPaso")
    revisar(pg); confirmar(pg); o = reg(pg, "Oportunidades", int(pg.get_attribute("#acuse", "data-id")))["campos"]
    esperada = (HOY + dt.timedelta(days=7)); esperada += dt.timedelta(days={5: 2, 6: 1}.get(esperada.weekday(), 0))
    caso("ALTA-02", "Con cuatro datos queda registrada: la cuenta se busca por parte del nombre y sin acentos, el servicio pone el nombre y la fecha es un clic que dice qué día cae",
         ("Ajuste en sitio", esperada.isoformat(), True, ("Ajuste en sitio", "Identificado", "Enviar presentación", esperada.isoformat(), 11)), (nombre, fecha, str(esperada.year) in dice and "de" in dice, tuple(o[k] for k in ("Title", "Etapa", "ProximoPaso", "FechaProximoPaso", "Responsable"))))
    caso("ALTA-03", "El contacto se propone de los de esa cuenta y nunca de otra", True, contacto != "Sin dato" and any(k["campos"]["Title"] == contacto and k["campos"]["Cuenta"] == o["Cuenta"] for k in L(pg)["Contactos"]))


def alta_etapa(P):
    pg = P.abrir("registro", consulta=RAPIDO); pg.select_option("#f-Etapa", "Propuesta enviada"); quieto(pg)
    PIDE = "cs => cs.filter(c => c.checkVisibility() && !c.querySelector('.casa-opcional')?.checkVisibility()).map(c => c.dataset.campo)"; pide = pg.eval_on_selector_all("#formRegistro .campo", PIDE); primera = pg.eval_on_selector("#f-TipoIngreso", "s => s.options[0].textContent")
    dice = pg.inner_text("#formCriterio"); pg.select_option("#f-Etapa", "Primer contacto"); quieto(pg); luego = pg.eval_on_selector_all("#formRegistro .campo", PIDE)
    caso("ALTA-04", "Si la etapa pide el honorario, los suyos dejan de ser opcionales y se dice; al regresar a una que no lo pide, vuelven a serlo", ({"HonorarioEsperado", "TipoIngreso", "FechaEsperadaCierre"}, "Elige una opción", True, set()),
         (set(pide) & {"HonorarioEsperado", "TipoIngreso", "FechaEsperadaCierre", "MontoCliente"}, primera, "Pide" in dice and "honorario esperado de ERA" in dice, set(luego) & {"HonorarioEsperado", "TipoIngreso", "FechaEsperadaCierre"}))
    # Lo que la persona escribe manda sobre lo que propone la página
    pg.select_option("#f-Servicio", label="Ajuste en sitio"); pg.fill("#f-Title", "El nombre que yo quiero"); pg.select_option("#f-Servicio", label="Recuperación"); mio = pg.input_value("#f-Title")
    pg.click("#btnRevisar"); quieto(pg)
    caso("ALTA-05", "Un nombre escrito a mano no lo cambia el servicio; al revisar, el foco va a lo primero que falta y el resumen lo dice en ese orden", ("El nombre que yo quiero", "#b-Cuenta", "Revisa 3 campos: Cuenta, Próximo paso y Fecha del próximo paso."), (mio, activo(pg), pg.inner_text("#resumenErrores").strip()))


def sin_salir(P):
    pg = P.abrir("registro", consulta=RAPIDO); pg.fill("#f-ProximoPaso", "No se me pierda"); buscar(pg, "Seguros Valle Alto"); quieto(pg)
    en = pg.text_content("#t-registro"), pg.input_value("#f-Title"); pg.select_option("#f-Pais", "México"); pg.select_option("#f-TipoCuenta", "Aseguradora"); pg.select_option("#f-Relacion", "Prospecto"); revisar(pg); confirmar(pg, "#formRegistro[data-lista='Oportunidades']")
    cuenta = next(c for c in L(pg)["Cuentas"] if c["campos"]["Title"] == "Seguros Valle Alto"); volvio = (pg.input_value("#b-Cuenta"), valores(pg, "Cuenta", "ProximoPaso"), "Se guardó la cuenta «Seguros Valle Alto»" in pg.inner_text("#avisoTardio"), "todavía no tiene contactos" in pg.inner_text("[data-campo='ContactoPrincipal']"))
    caso("ALTA-06", "Una cuenta que no está se agrega desde el buscador y se regresa a la oportunidad con ella elegida y lo escrito intacto", (("Nueva cuenta", "Seguros Valle Alto"), ("Seguros Valle Alto", [str(cuenta["id"]), "No se me pierda"], True, True)), (en, volvio))
    pg.click("#btnAgregarContacto"); quieto(pg); dada = valores(pg, "Cuenta"); pg.fill("#f-Title", "Nadia Muestra"); revisar(pg); confirmar(pg, "#formRegistro[data-lista='Oportunidades']")
    caso("ALTA-07", "Lo mismo con el contacto: la cuenta ya va puesta y al regresar queda elegido", ([str(cuenta["id"])], "Nadia Muestra", "No se me pierda"), (dada, pg.eval_on_selector("#f-ContactoPrincipal", "s => s.selectedOptions[0].textContent"), pg.input_value("#f-ProximoPaso")))
    pg.click("#btnAgregarContacto"); quieto(pg); pg.click("#btnCancelar"); quieto(pg)
    caso("ALTA-08", "«Volver sin guardar» regresa a la oportunidad con todo", ("Oportunidades", "No se me pierda", "Seguros Valle Alto"), (pg.get_attribute("#formRegistro", "data-lista"), pg.input_value("#f-ProximoPaso"), pg.input_value("#b-Cuenta")))


def sin_contactos(P):
    pg = P.abrir("registro", consulta=RAPIDO); con = {k["campos"]["Cuenta"] for k in L(pg)["Contactos"]}; sola = next(c for c in L(pg)["Cuentas"] if c["id"] not in con)
    E.tipo(pg, "Actividades"); quieto(pg); buscar(pg, sola["campos"]["Title"]); quieto(pg); dice = pg.inner_text("[data-campo='Contacto'] .campo-nota"); pg.fill("#f-Title", "Primera llamada"); pg.select_option("#f-TipoActividad", "Llamada")
    pg.click("#btnAgregarContacto"); quieto(pg); pg.fill("#f-Title", "Persona nueva"); revisar(pg); confirmar(pg, "#formRegistro[data-lista='Actividades']"); escrito = valores(pg, "Title", "TipoActividad"); revisar(pg); confirmar(pg); a = reg(pg, "Actividades", int(pg.get_attribute("#acuse", "data-id")))["campos"]
    caso("ALTA-09", "Una cuenta sin contactos sí puede recibir una actividad: el campo lo dice, el contacto se agrega ahí mismo y se guarda", ("Esta cuenta todavía no tiene contactos. Agregar un contacto", ["Primera llamada", "Llamada"], (sola["id"], "Persona nueva")),
         (dice.replace("\xa0", " "), escrito, (a["Cuenta"], next(k["campos"]["Title"] for k in L(pg)["Contactos"] if k["id"] == a["Contacto"]))))


def repetidos(P):
    pg = P.abrir("registro", consulta=RAPIDO); o = next(o for o in L(pg)["Oportunidades"] if o["campos"]["Etapa"] == "Identificado"); c = reg(pg, "Cuentas", o["campos"]["Cuenta"])["campos"]["Title"]
    buscar(pg, c); pg.select_option("#f-Servicio", str(o["campos"]["Servicio"])); quieto(pg); dice = pg.inner_text("[data-campo='Servicio'] .campo-nota").replace("\xa0", " "); pg.click("#btnMisma"); quieto(pg); ficha = (abierta(pg), pg.inner_text("#drTitulo")); cerrar(pg)
    caso("ALTA-10", "Si la cuenta ya tiene abierta una oportunidad con ese servicio, lo dice y la abre; no impide seguir", (True, (True, c), str(o["campos"]["Servicio"])), (f"OP-{o['id']:03d}, en Identificado" in dice, ficha, pg.input_value("#f-Servicio")))
    E.tipo(pg, "Cuentas"); quieto(pg); pg.fill("#f-Title", c.split(" ")[-1].upper()); quieto(pg); parecida = c in pg.inner_text("[data-campo='Title'] .campo-nota"); pg.fill("#f-Title", "Zurita y Zapata"); quieto(pg)
    caso("ALTA-11", "Al escribir el nombre de una cuenta se avisa si ya hay una parecida, y nada si no la hay", (True, False), (parecida, pg.locator("[data-campo='Title'] .campo-nota").is_visible()))


def parte_alta(P):
    for f in (alta_corta, alta_etapa, sin_salir, sin_contactos, repetidos):
        bloque(f.__name__, f, P); P.cerrar()


# ---------- El buscador de cuentas ----------
def buscador(P):
    pg = P.abrir("registro", consulta=RAPIDO); pg.focus("#b-Cuenta"); op = lambda: pg.eval_on_selector_all("#b-Cuenta-lista:not([hidden]) .buscador-op", "L => L.map(o => o.firstElementChild.textContent)")
    pg.keyboard.press("ArrowDown"); todas = len(op()); pg.keyboard.type("clara"); quieto(pg); dos = op(); marcada = pg.evaluate("() => { const e = document.querySelector('#b-Cuenta'), a = document.getElementById(e.getAttribute('aria-activedescendant')); return [e.getAttribute('role'), e.getAttribute('aria-expanded'), a?.getAttribute('aria-selected'), a?.firstElementChild.textContent]; }")
    pg.keyboard.press("ArrowDown"); pg.keyboard.press("Enter"); eligio = pg.input_value("#b-Cuenta"), pg.locator("#b-Cuenta-lista").is_visible(), pg.locator("#resumenErrores").count(), pg.eval_on_selector("#f-Cuenta", "s => s.selectedOptions[0].textContent")
    caso("BUS-01", "Con el teclado: flecha abre todas, escribir filtra por cualquier parte, las flechas recorren y Entrar elige sin mandar el formulario", (31, True, ["combobox", "true", "true", dos[0]], (dos[1], False, 0, dos[1])), (todas, len(dos) == 3 and all("Clara" in x for x in dos[:2]) and dos[2].startswith("Agregar «clara»"), marcada, eligio))
    pg.keyboard.type("zzz"); pg.keyboard.press("Escape"); regresa = pg.input_value("#b-Cuenta"); pg.keyboard.press("Control+A"); pg.keyboard.type("zzz"); pg.keyboard.press("Tab"); quieto(pg); pg.click("#btnRevisar"); quieto(pg)
    caso("BUS-02", "Escape deja lo que estaba; lo que no está en la lista se conserva escrito, no se guarda y el campo dice qué hacer", (dos[1], "zzz", "", "No está en la lista: elige una de las que aparecen o agrégala."), (regresa, pg.input_value("#b-Cuenta"), pg.input_value("#f-Cuenta"), pg.inner_text("#msg-Cuenta")))
    pg.focus("#b-Cuenta"); pg.keyboard.press("Control+A"); pg.keyboard.type(dos[0].upper()); pg.focus("#f-ProximoPaso"); quieto(pg)
    caso("BUS-03", "Escribir el nombre completo, aunque sea en mayúsculas, y salir del campo la elige", (dos[0], False), (pg.input_value("#b-Cuenta"), "invalido" in pg.get_attribute("[data-campo='Cuenta']", "class")))
    malas = pg.evaluate("""() => { const e = document.querySelector('#f-Cuenta'), r = e.getBoundingClientRect(); return [e.tabIndex, e.getAttribute('aria-hidden'), r.width <= 1, document.querySelector('label[for=b-Cuenta]') !== null]; }""")
    caso("BUS-04", "La lista original no recibe el tabulador ni la oye el lector de pantalla; la etiqueta es la del buscador", [-1, "true", True, True], malas)


def buscador_toque(P):
    pg = P.abrir("registro", ancho=390, alto=844, consulta=RAPIDO, toque=True); pg.tap("#b-Cuenta"); quieto(pg); altos = pg.eval_on_selector_all("#b-Cuenta-lista .buscador-op", "L => Math.min(...L.map(o => o.getBoundingClientRect().height))")
    pg.keyboard.type("quieta"); quieto(pg); pg.tap("#b-Cuenta-lista .buscador-op"); quieto(pg)
    caso("BUS-05", "En el teléfono cada opción mide 44 píxeles o más, se elige con un toque y la página no se ensancha", (True, "Reaseguros Laguna Quieta", 0), (altos >= 44, pg.input_value("#b-Cuenta"), pg.evaluate("document.documentElement.scrollWidth - innerWidth")))


def parte_buscador(P):
    for f in (buscador, buscador_toque):
        bloque(f.__name__, f, P); P.cerrar()


# ---------- Una actividad que mueve el próximo paso ----------
def abrir_vencido(pg, n=0):
    """Desde «Renovaciones y alertas», la actividad de un paso vencido. Devuelve la oportunidad."""
    ir(pg, "renovaciones"); pg.locator("#pasosLista tbody[data-grupo='vencidos'] .casa-abre").nth(n).click(); quieto(pg); id_ = int(re.search(r"OP-(\d+)", pg.inner_text("#drSub")).group(1)); pg.click("#drCuerpo button:has-text('Registrar actividad')"); quieto(pg)
    return reg(pg, "Oportunidades", id_)


def llenar(pg, resumen, paso="Enviar la propuesta"):
    pg.select_option("#f-TipoActividad", "Llamada"); pg.fill("#f-Title", resumen); pg.fill("#f-ProximoPaso", paso); pg.click(".rapida >> text=En dos semanas")


def seguimiento(P):
    pg = P.abrir("renovaciones", consulta=RAPIDO); o = abrir_vencido(pg, 1); i = o["id"]; antes = len(L(pg)["Actividades"]); vence = pg.locator("#pasosLista tbody[data-grupo='vencidos'] .casa-abre").count()
    ve = a_la_vista(pg); trae = valores(pg, "ProximoPaso", "FechaProximoPaso", "Etapa"); quien = pg.inner_text("#deQuien"); llenar(pg, "Piden la propuesta"); revisar(pg)
    tablas = [pg.locator(f"#{t} tbody tr").count() for t in ("tablaConfirmacion", "tablaConfirmacion2")]; dice = pg.inner_text("#tablaConfirmacion2"); confirmar(pg); esperar_listo(pg); quieto(pg)
    caso("SEG-01", "La actividad abierta desde su oportunidad ya sabe de quién es, y enseña el próximo paso, su fecha y la etapa como están hoy", (True, [o["campos"]["ProximoPaso"], o["campos"]["FechaProximoPaso"], o["campos"]["Etapa"]], ["Contacto", "TipoActividad", "Fecha", "Title", "Responsable", "ProximoPaso", "FechaProximoPaso", "Etapa"]), (f"OP-{i:03d}" in quien, trae, ve))
    n = L(pg)["Actividades"]; a, op = n[-1]["campos"], reg(pg, "Oportunidades", i)
    caso("SEG-02", "Se confirma una vez y se guardan los dos registros: la actividad y, sin volver a escribirlo, el próximo paso de la oportunidad", ([8, 2], True, 1, ("Piden la propuesta", i, "Enviar la propuesta"), ("Enviar la propuesta", True)),
         (tablas, o["campos"]["ProximoPaso"] in dice and "Enviar la propuesta" in dice, len(n) - antes, (a["Title"], a["Oportunidad"], a["SiguientePasoAcordado"]), (op["campos"]["ProximoPaso"], op["campos"]["FechaProximoPaso"] > HOY.isoformat())))
    m = movs(pg, "Oportunidades", i)[-1]
    caso("SEG-03", "Cada registro deja su movimiento, y el de la oportunidad dice sólo lo que cambió", (["Actualizar", {"ProximoPaso", "FechaProximoPaso"}], 1), ([m[0], set(m[1])], len(movs(pg, "Actividades", n[-1]["id"]))))
    caso("SEG-04", "Se regresa a la lista de donde se partió, con lo guardado dicho en un renglón y el paso ya fuera de los vencidos", ("v-renovaciones", True, True), (pg.evaluate("document.querySelector('.view:not([hidden])').id"), f"y quedó al día OP-{i:03d}" in pg.inner_text("#acuse"), f"OP-{i:03d}" not in "".join(pg.eval_on_selector_all("#pasosLista tbody[data-grupo='vencidos'] .casa-abre", "L => L.map(x => x.textContent)")) and vencidos(pg) == 12))


def seguimiento_igual(P):
    pg = P.abrir("renovaciones", consulta=RAPIDO); o = abrir_vencido(pg); v = o["version"]; pg.select_option("#f-TipoActividad", "Correo"); pg.fill("#f-Title", "Correo de seguimiento"); revisar(pg); dos = pg.locator("#tablaConfirmacion2").count(); confirmar(pg)
    caso("SEG-05", "Si lo que sigue no cambió, sólo se guarda la actividad: la oportunidad conserva su versión y la actividad no dice un paso que nadie acordó", (0, v, None), (dos, reg(pg, "Oportunidades", o["id"])["version"], L(pg)["Actividades"][-1]["campos"]["SiguientePasoAcordado"]))
    o = abrir_vencido(pg, 2); pg.select_option("#f-TipoActividad", "Reunión presencial"); pg.fill("#f-Title", "Aceptaron"); pg.select_option("#f-Etapa", "Cerrado perdido"); quieto(pg); ve = [k for k in a_la_vista(pg) if k in ("ProximoPaso", "FechaProximoPaso", "Etapa", "MotivoPerdida", "Competidor")]
    pg.click("#btnRevisar"); quieto(pg); falta = pg.inner_text("#resumenErrores").strip(), activo(pg); pg.select_option("#f-MotivoPerdida", "Precio"); revisar(pg); confirmar(pg); x = reg(pg, "Oportunidades", o["id"])["campos"]
    caso("SEG-06", "La etapa también se mueve desde la actividad: pide lo que esa etapa exige y borra lo que ya no usa", (["Etapa", "MotivoPerdida", "Competidor"], ("Revisa 1 campo: Motivo de pérdida.", "#f-MotivoPerdida"), ("Cerrado perdido", "Precio", None, None)), (ve, falta, tuple(x[k] for k in ("Etapa", "MotivoPerdida", "ProximoPaso", "FechaProximoPaso"))))


# El primer guardado contesta bien y el segundo no: se pierde su respuesta, o antes de él otra persona cambió la oportunidad
SEGUNDO_PERDIDO = f"sistemaComercialDemo.alGuardar(() => {{ {PERDER}; }})"
SEGUNDO_OTRA = """i => sistemaComercialDemo.alGuardar(async () => { const o = sistemaComercialDemo.exportarListas().Oportunidades.find(x => x.id === i);
  const r = await sistemaComercialDemo.flujo('RC_Guardar', { lista: 'Oportunidades', accion: 'actualizar', id: i, etag: String(o.version).split('.')[0], campos: { ProximoPaso: 'Lo que puso la otra persona', Prioridad: 'Baja' } }); if (r.estado !== 200) throw new Error(JSON.stringify(r)); })"""


def falla_segundo(P):
    pg = P.abrir("renovaciones", consulta=RAPIDO); o = abrir_vencido(pg, 1); i = o["id"]; llenar(pg, "Con la segunda perdida"); revisar(pg); pg.evaluate(SEGUNDO_PERDIDO); confirmar(pg, "#errorFlujo"); a = L(pg)["Actividades"][-1]["id"]
    dice = pg.inner_text("#yaGuardada").replace("\xa0", " "), pg.inner_text("#errorFlujo b").strip(), a_la_vista(pg), valores(pg, "ProximoPaso"); revisar(pg); solo = pg.locator("#confirmacion h3").all_inner_texts(); confirmar(pg); quieto(pg)
    caso("SEG-07", "Si falla el segundo guardado, la pantalla dice que la actividad sí quedó y que falta la oportunidad, y sólo enseña lo que falta", ((f"La actividad AC-{a:03d} ya quedó guardada. Falta poner al día OP-{i:03d}.", "No sabemos si se guardó: no llegó la respuesta del sistema.", ["ProximoPaso", "FechaProximoPaso", "Etapa"], ["Enviar la propuesta"]), [f"Confirma los cambios a OP-{i:03d}"]), (dice, solo))
    caso("SEG-08", "Reintentar manda sólo la oportunidad: una actividad con un movimiento, y la oportunidad con un solo cambio aunque el primer intento sí se hubiera guardado", ([1, 1], 1, "Enviar la propuesta"),
         (guardados(pg, "Actividades", "Con la segunda perdida"), sum(1 for m in movs(pg, "Oportunidades", i) if "ProximoPaso" in m[1] and m[0] == "Actualizar"), reg(pg, "Oportunidades", i)["campos"]["ProximoPaso"]))


def falla_conflicto(P):
    pg = P.abrir("renovaciones", consulta=RAPIDO); o = abrir_vencido(pg, 1); i = o["id"]; llenar(pg, "Con otra persona en medio", "Lo que puse yo"); revisar(pg); pg.evaluate(SEGUNDO_OTRA, i); confirmar(pg, "#btnVersionVigente")
    error = pg.inner_text("#errorFlujo b").strip(), pg.locator("#yaGuardada").is_visible(); pg.click("#btnVersionVigente"); pg.wait_for_selector("#errorFlujo", state="detached"); quieto(pg); sigue = valores(pg, "ProximoPaso"); revisar(pg); dice = pg.inner_text("#tablaConfirmacion"); confirmar(pg); x = reg(pg, "Oportunidades", i)["campos"]
    caso("SEG-09", "Si entre los dos guardados otra persona cambió la oportunidad, se sigue sobre su versión sin perder lo escrito ni lo que ella cambió, y la actividad no se repite", (("Conflicto de versión.", True), ["Lo que puse yo"], True, ("Lo que puse yo", "Baja"), [1, 1]),
         (error, sigue, "Lo que puso la otra persona" in dice and "Lo que puse yo" in dice, (x["ProximoPaso"], x["Prioridad"]), guardados(pg, "Actividades", "Con otra persona en medio")))


def falla_lejos(P):
    pg = P.abrir("renovaciones", consulta=RAPIDO); o = abrir_vencido(pg, 1); i = o["id"]; llenar(pg, "En otra sección"); revisar(pg); pg.evaluate(SEGUNDO_OTRA, i); pg.click("#btnConfirmar:not([aria-disabled='true'])"); ir(pg, "cuentas")
    pg.wait_for_selector("#avisoTardio:not([hidden])"); quieto(pg); aviso = pg.inner_text("#avisoTardio p"); pg.click("#avisoTardio [data-aviso='accion']"); pg.wait_for_selector("#yaGuardada"); quieto(pg)
    caso("SEG-10", "Si la persona ya estaba en otra sección, el aviso dice qué quedó y qué no, y la lleva a lo que falta", (True, True, ["Enviar la propuesta"]), (f"No se guardó OP-{i:03d}; la actividad AC-" in aviso and "sí" in aviso, pg.locator("#btnVersionVigente").is_visible(), valores(pg, "ProximoPaso")))


# El registro quedó y su movimiento no: así contestan los flujos si falla el historial (500 «bitacora», sección 3 del contrato). No reconocen la clave de envío: repetirlo haría otro
SIN_MOVIMIENTO = "n => sistemaComercialDemo.sinMovimiento(n)"
FALTA = lambda *ids: f"{' y '.join(ids)} {'quedaron guardados, pero sin sus movimientos' if len(ids) > 1 else 'quedó guardado, pero sin su movimiento'} en el historial. El administrador ya fue avisado; no hay que repetirlo."  # noqa: E731
PREFIJO = {"Cuentas": "CU", "Contactos": "CO", "Oportunidades": "OP", "Actividades": "AC", "Contratos": "CT"}


def sin_movimiento(P):
    pg = P.abrir("registro", consulta=RAPIDO); vistos, esperado = {}, {}
    llena = {"Cuentas": lambda n: D.llenar_cuenta(pg, n), "Contactos": lambda n: (buscar(pg, "puerto"), pg.fill("#f-Title", n)), "Actividades": lambda n: (buscar(pg, "puerto"), pg.select_option("#f-TipoActividad", "Llamada"), pg.fill("#f-Title", n)),
             "Contratos": lambda n: (buscar(pg, "puerto"), pg.fill("#f-Title", n), pg.select_option("#f-TipoIngreso", "Una sola vez"), pg.select_option("#f-EstadoContrato", "Vigente")), "Oportunidades": lambda n: (buscar(pg, "puerto"), pg.fill("#f-Title", n), pg.fill("#f-ProximoPaso", "Llamar"), pg.click(".rapida >> text=En una semana"))}
    for lista, f in llena.items():
        n = f"Sin su movimiento, {lista}"; E.tipo(pg, lista); quieto(pg); f(n); revisar(pg); pg.evaluate(SIN_MOVIMIENTO, 1); confirmar(pg, "#acuse, #errorFlujo"); esperar_listo(pg); quieto(pg); quien = next(x for x in L(pg)[lista] if x["campos"]["Title"] == n); i = f"{PREFIJO[lista]}-{quien['id']:03d}"
        vistos[lista] = (guardados(pg, lista, n), pg.locator("#errorFlujo").count(), pg.locator("#acuseIdentificador").inner_text() if pg.locator("#acuse").count() else None, pg.inner_text("#acuseFalta") if pg.locator("#acuseFalta").count() else None, "null" in pg.inner_text("#zonaRegistro"), pg.locator("#btnVerFicha").count()); esperado[lista] = ([1, 0], 0, i, FALTA(i), False, int(lista != "Actividades")); ir(pg, "tablero"); ir(pg, "registro")
    caso("SEG-11", "Si el flujo guardó el registro y no su movimiento, en las cinco listas se llega al acuse, que dice qué falta: hay un solo registro y nada invita a repetirlo", esperado, vistos)
    # Al editar pasa lo mismo: el cambio quedó, una vez
    c = L(pg)["Contratos"][0]; ir(pg, "registros"); pg.select_option("#selLista", "Contratos"); quieto(pg); pg.fill("#buscaRegistros", f"CT-{c['id']:03d}"); quieto(pg); pg.locator("#tabla tbody .casa-abre").first.click(); quieto(pg); pg.click("#drCuerpo button:has-text('Editar contrato')"); quieto(pg); pg.fill("#f-Title", "Con otro nombre"); m = len(movs(pg, "Contratos", c["id"])); revisar(pg); pg.evaluate(SIN_MOVIMIENTO, 1); confirmar(pg, "#acuse, #errorFlujo"); esperar_listo(pg); quieto(pg)
    caso("SEG-12", "Al editar, el cambio queda una vez y el aviso dice que su movimiento no", ("Con otro nombre", 0, 0, True), (reg(pg, "Contratos", c["id"])["campos"]["Title"], len(movs(pg, "Contratos", c["id"])) - m, pg.locator("#errorFlujo").count(), FALTA(f"CT-{c['id']:03d}") in pg.inner_text("body")))


def dos_sin_movimiento(P):
    """La actividad con su siguiente paso: le puede faltar el movimiento a la primera, a la segunda o a las dos, y la segunda puede no guardarse."""
    vistos, esperado = {}, {}
    for cual, prepara in (("la actividad", "sistemaComercialDemo.sinMovimiento(1)"), ("la oportunidad", "sistemaComercialDemo.alGuardar(() => sistemaComercialDemo.sinMovimiento(1))"), ("las dos", "sistemaComercialDemo.sinMovimiento(2)")):
        pg = P.abrir("renovaciones", consulta=RAPIDO); o = abrir_vencido(pg, 1); i = o["id"]; m = len(movs(pg, "Oportunidades", i)); llenar(pg, "Sin su movimiento"); revisar(pg); pg.evaluate(prepara); confirmar(pg, "#acuse, #errorFlujo"); esperar_listo(pg); quieto(pg); a = L(pg)["Actividades"][-1]["id"]
        ids = {"la actividad": [f"AC-{a:03d}"], "la oportunidad": [f"OP-{i:03d}"], "las dos": [f"AC-{a:03d}", f"OP-{i:03d}"]}[cual]
        vistos[cual] = (guardados(pg, "Actividades", "Sin su movimiento"), reg(pg, "Oportunidades", i)["campos"]["ProximoPaso"], len(movs(pg, "Oportunidades", i)) - m, FALTA(*ids) in pg.inner_text("#acuse"), pg.locator("#errorFlujo").count()); esperado[cual] = ([1, int(cual == "la oportunidad")], "Enviar la propuesta", int(cual == "la actividad"), True, 0); P.cerrar()
    caso("SEG-13", "En los dos guardados, aunque a la actividad le falte su movimiento el siguiente paso se guarda, la actividad no se repite y se dice a cuál le falta", esperado, vistos)
    pg = P.abrir("renovaciones", consulta=RAPIDO); o = abrir_vencido(pg, 1); i = o["id"]; llenar(pg, "Sin movimiento y sin segundo"); revisar(pg); pg.evaluate("() => { sistemaComercialDemo.sinMovimiento(1); sistemaComercialDemo.alGuardar(() => sistemaComercialDemo.limitar({ solicitudes: 500, retryAfter: 0, estado: 500 })); }"); confirmar(pg, "#errorFlujo"); pg.evaluate("sistemaComercialDemo.limitar({ solicitudes: 0 })"); a = L(pg)["Actividades"][-1]["id"]
    dice = pg.inner_text("#yaGuardada").replace("\xa0", " "), pg.inner_text("#errorFlujo b").strip(), a_la_vista(pg), reg(pg, "Oportunidades", i)["campos"]["ProximoPaso"] == o["campos"]["ProximoPaso"]; revisar(pg); solo = pg.locator("#confirmacion h3").all_inner_texts(); confirmar(pg); esperar_listo(pg); quieto(pg)
    caso("SEG-14", "Si la actividad quedó sin su movimiento y el siguiente paso no se guardó, reintentar manda sólo el siguiente paso: una actividad y el paso nuevo", ((f"La actividad AC-{a:03d} ya quedó guardada. Falta poner al día OP-{i:03d}.", "No se guardó: el sistema no respondió.", ["ProximoPaso", "FechaProximoPaso", "Etapa"], True), [f"Confirma los cambios a OP-{i:03d}"], [1, 0], "Enviar la propuesta", True),
         (dice, solo, guardados(pg, "Actividades", "Sin movimiento y sin segundo"), reg(pg, "Oportunidades", i)["campos"]["ProximoPaso"], FALTA(f"AC-{a:03d}") in pg.inner_text("#acuse")))


def sin_movimiento_lejos(P):
    pg = P.abrir("registro", consulta=RAPIDO); D.actividad(pg, "Sin movimiento, desde otra sección"); pg.evaluate(SIN_MOVIMIENTO, 1); pg.evaluate(RETENER); pg.click("#btnConfirmar:not([aria-disabled='true'])"); ir(pg, "cuentas"); pg.evaluate("soltar()"); pg.wait_for_selector("#avisoTardio:not([hidden])"); esperar_listo(pg); quieto(pg); a = L(pg)["Actividades"][-1]["id"]; aviso = pg.inner_text("#avisoTardio p").replace("\xa0", " ")
    caso("SEG-15", "Si la persona ya estaba en otra sección, el aviso dice que sí se guardó y qué le falta", (True, True, False, [1, 0]), (aviso.startswith("Se guardó la actividad «Sin movimiento, desde otra sección»"), FALTA(f"AC-{a:03d}") in aviso, "No se guardó" in aviso, guardados(pg, "Actividades", "Sin movimiento, desde otra sección")))


def parte_seguimiento(P):
    for f in (seguimiento, seguimiento_igual, falla_segundo, falla_conflicto, falla_lejos, sin_movimiento, dos_sin_movimiento, sin_movimiento_lejos):
        bloque(f.__name__, f, P); P.cerrar()


# ---------- Completar datos, uno detrás de otro ----------
def llenar_y_guardar(pg):
    """Llena lo que pide el registro a la vista, lo guarda en dos clics y espera al siguiente. Devuelve su título, lo que pidió y cuántos decía que quedaban."""
    con = {"ProximoPaso": "Enviar presentación", "FechaProximoPaso": (HOY + dt.timedelta(days=9)).isoformat(), "FechaEsperadaCierre": (HOY + dt.timedelta(days=60)).isoformat(), "ResponsableCuenta": "16", "Pais": "México", "TipoCuenta": "Aseguradora"}
    pide = a_la_vista(pg); sub = pg.inner_text("#registroSub"); titulo = pg.text_content("#t-registro")
    for c in pide:
        e = pg.locator(f"#f-{c}")
        e.select_option(con[c]) if e.evaluate("e => e.tagName") == "SELECT" else e.fill(con[c])
    pg.click("#btnRevisar:not([aria-disabled='true'])"); pg.click("#btnConfirmar:not([aria-disabled='true'])")
    pg.wait_for_selector(f"#t-registro:not(:text-is('{titulo}'))"); quieto(pg)
    return titulo, pide, sub.split(":")[0]


def completar(P):
    pg = P.abrir(consulta=RAPIDO); marcados = lambda: [(l, x) for l in ("Oportunidades", "Cuentas", "Contratos", "Actividades", "Contactos") for x in L(pg)[l] if x["campos"].get("CompletarDatos") is True]
    todos = marcados(); n = len(todos); pg.click("#btnCompletar"); quieto(pg)
    antes = {(l, x["id"]): x for l, x in todos}; vistos = [llenar_y_guardar(pg) for _ in range(n)]
    fin = pg.inner_text("#finFila").strip(); quedan = len(marcados())
    caso("COM-01", "«Completar» recorre los registros marcados uno detrás de otro, con dos clics por cada uno, y pide sólo lo que le falta a cada uno", (0, [["ProximoPaso", "FechaProximoPaso"], [], ["ProximoPaso", "FechaProximoPaso"], ["FechaEsperadaCierre"], [], ["ResponsableCuenta"], ["ResponsableCuenta"], ["TipoCuenta", "Pais"], []]), (quedan, [v[1] for v in vistos]))
    caso("COM-02", "Cada pantalla dice cuántos quedan, y al final cuántos se completaron", ([f"Quedan {n - k}" if n - k > 1 else "Queda 1" for k in range(n)], f"Todo quedó completo\nCompletaste {n} registros."), ([v[2] for v in vistos], fin.replace("\n\n", "\n")))
    # Lo que no le faltaba nada no cambia ningún dato: sólo pierde la marca
    malos = {}
    for (l, i), x in antes.items():
        y = reg(pg, l, i)["campos"]; cambio = {k for k in y if y[k] != x["campos"].get(k)} - {"RegistradoPorOid", "RegistradoPorCorreo", "RegistradoPorNombre"}; m = movs(pg, l, i)[-1][1]
        if "Title" in m or "CompletarDatos" not in cambio or set(m) != cambio:
            malos[f"{l} {i}"] = (sorted(cambio), sorted(m))
    caso("COM-03", "El movimiento de cada uno dice exactamente lo que cambió; donde no faltaba nada, sólo la marca, sin un cambio de nombre que nadie hizo", {}, malos)
    pg.click("#btnFinFila"); quieto(pg); pg.wait_for_selector("#v-tablero:not([hidden])")
    caso("COM-04", "Al terminar se vuelve al tablero y el aviso ya no está", 0, pg.locator("#avisoCompletar").count())


def completar_saltar(P):
    pg = P.abrir(consulta=RAPIDO); pg.click("#btnCompletar"); quieto(pg); uno = pg.text_content("#t-registro"); pg.click("#btnSaltar"); quieto(pg); dos = pg.text_content("#t-registro"); pg.click("#regresar"); quieto(pg)
    caso("COM-05", "«Dejarlo para después» pasa al siguiente sin guardar y «Salir» regresa al tablero, con los mismos nueve pendientes", (True, "v-tablero", "9"), (uno != dos, pg.evaluate("document.querySelector('.view:not([hidden])').id"), pg.get_attribute("#avisoCompletar", "data-n")))
    # Desde su ficha: dice qué falta y lo pide solo
    ir(pg, "registros"); pg.select_option("#selLista", "Cuentas"); quieto(pg); pg.select_option("#selCompletar", "1"); quieto(pg); pg.locator("#tabla tbody .casa-abre").first.click(); quieto(pg); dice = pg.inner_text("#fichaCompletar p"); pg.click("#btnCompletarFicha"); quieto(pg); ve = a_la_vista(pg); todo = pg.locator("#btnVerTodo").is_visible(); pg.click("#btnVerTodo"); quieto(pg)
    caso("COM-06", "La ficha de un registro incompleto dice qué le falta y lo pide solo; «Editar todos los datos» enseña el formulario completo", ("Completar datos. Falta responsable de la cuenta.", ["ResponsableCuenta"], True, True), (dice.strip(), ve, todo, len(a_la_vista(pg)) >= 12))


def completar_con_filtros(P):
    pg = P.abrir(consulta=RAPIDO); l = L(pg); cuenta = {x["id"]: x["campos"] for x in l["Cuentas"]}; total = int(pg.get_attribute("#avisoCompletar", "data-n"))

    def cumplen(clave, valor):
        """Cuántos registros marcados de cada lista cumplen el filtro, contados aparte de la página: las cuentas y los contactos, por sus oportunidades y contratos."""
        pasa = lambda x: (cuenta[x["campos"]["Cuenta"]]["Pais"] if clave == "pais" else x["campos"].get("Etapa")) == valor  # noqa: E731
        suyas = {x["campos"]["Cuenta"] for k in ("Oportunidades", "Contratos") for x in l[k] if pasa(x)}
        de = {"Cuentas": lambda x: x["id"] in suyas, "Contactos": lambda x: x["campos"]["Cuenta"] in suyas}
        return {k: n for k in ("Cuentas", "Oportunidades", "Contratos", "Actividades", "Contactos") if (n := sum(x["campos"].get("CompletarDatos") is True and de.get(k, pasa)(x) for x in l[k]))}
    dice = lambda: pg.evaluate("Object.fromEntries([...document.querySelectorAll('#avisoCompletar [data-lista]')].map(b => [b.dataset.lista, parseInt(b.textContent)]))")  # noqa: E731
    ve, debe = {}, {}
    for clave in ("pais", "etapa"):
        for valor in pg.eval_on_selector_all(f"select[data-f='{clave}'] option", "os => os.map(o => o.value).filter(Boolean)"):
            E.filtrar(pg, clave, valor); quieto(pg); k = f"{clave} {valor}"; ve[k] = dice(); debe[k] = cumplen(clave, valor)
        E.quitar_filtros(pg); quieto(pg)
    caso("COM-07", "Con cada país y con cada etapa, el aviso del tablero cuenta sólo lo que cumple el filtro; sin filtros, todo", (debe, total, True), (ve, sum(dice().values()), any(0 < sum(v.values()) < total for v in debe.values())))
    # El filtro con más listas a medias: cada número abre esa misma lista y «Completarlos» recorre las mismas
    con, son = max(((k, v) for k, v in debe.items() if sum(v.values()) < total), key=lambda x: (len(x[1]), sum(x[1].values()))); n = sum(son.values())
    E.filtrar(pg, *con.split(" ", 1)); quieto(pg); abre = {}
    for lista in son:
        pg.click(f"#avisoCompletar [data-lista='{lista}']"); pg.wait_for_selector("#v-registros:not([hidden])"); quieto(pg); abre[lista] = int(pg.get_attribute("#tabla", "data-n")); E.ir(pg, "tablero")  # por el menú, que conserva los filtros
    pg.click("#btnCompletar"); quieto(pg); sub = pg.inner_text("#registroSub"); vistos = set()
    while pg.locator("#btnSaltar").count():
        vistos.add(pg.text_content("#t-registro")); pg.click("#btnSaltar"); quieto(pg)
    cuantos = lambda k: f"Quedan {k}" if k > 1 else "Queda 1"  # noqa: E731
    caso("COM-08", "Con un filtro, cada número del aviso abre esa cantidad en Registros, «Completarlos» recorre los mismos y dice que son los de esos filtros, también al dejarlos para después",
         (True, son, f"{cuantos(n)} con estos filtros", n, f"Llegaste al final\nNo completaste ninguno. {cuantos(n)} para después con estos filtros."),
         (len(son) > 1, abre, sub.split(":")[0], len(vistos), pg.inner_text("#finFila").strip().replace("\n\n", "\n")))
    # Los que faltan de una etapa, hasta terminar: no dice que ya quedó todo, porque fuera del filtro siguen otros
    pg.click("#btnFinFila"); quieto(pg); E.quitar_filtros(pg); quieto(pg); n, con = min((sum(v.values()), k) for k, v in debe.items() if k.startswith("etapa") and v)
    E.filtrar(pg, *con.split(" ", 1)); quieto(pg); pg.click("#btnCompletar"); quieto(pg); [llenar_y_guardar(pg) for _ in range(n)]
    fin = pg.inner_text("#finFila").strip().replace("\n\n", "\n"); pg.click("#btnFinFila"); quieto(pg); aviso = pg.locator("#avisoCompletar").count(); E.quitar_filtros(pg); quieto(pg)
    caso("COM-09", "Al completar los de un filtro dice que quedó completo con esos filtros y su aviso desaparece; sin filtros siguen los demás", (f"Todo quedó completo con estos filtros\nCompletaste {n} registro{'s' if n > 1 else ''}.", 0, total - n), (fin, aviso, sum(dice().values())))


def parte_completar(P):
    for f in (completar, completar_saltar, completar_con_filtros):
        bloque(f.__name__, f, P); P.cerrar()


# ---------- Hacer una cosa: mover de etapa, renovar, terminar, el contrato de lo ganado y el conflicto ----------
def ficha_de(pg, lista, id_):
    ir(pg, "registros"); pg.select_option("#selLista", lista); quieto(pg); pg.select_option("#selCompletar", ""); quieto(pg); pg.locator("#tabla tbody .casa-abre", has_text=re.compile(rf"-{id_:03d}$")).first.click(); quieto(pg)


def etapa(P):
    pg = P.abrir("registros", consulta=RAPIDO); o = next(o for o in L(pg)["Oportunidades"] if o["campos"]["Etapa"] == "Reunión realizada" and not o["campos"]["CompletarDatos"]); ficha_de(pg, "Oportunidades", o["id"]); pg.click("#drCuerpo button:has-text('Cambiar de etapa')"); quieto(pg); ve = a_la_vista(pg)
    pg.select_option("#f-Etapa", "Propuesta enviada"); quieto(pg); pide = a_la_vista(pg); pg.fill("#f-HonorarioEsperado", "15000"); pg.select_option("#f-TipoIngreso", "Mensual recurrente"); pg.fill("#f-FechaEsperadaCierre", (HOY + dt.timedelta(days=60)).isoformat()); revisar(pg); confirmar(pg); x = reg(pg, "Oportunidades", o["id"])["campos"]
    caso("INT-01", "«Cambiar de etapa» enseña la etapa y lo que ella pide, no los quince campos; al guardar se regresa a la lista", (["Etapa", "ProximoPaso", "FechaProximoPaso"], {"Etapa", "HonorarioEsperado", "TipoIngreso", "FechaEsperadaCierre", "ProximoPaso", "FechaProximoPaso"}, ("Propuesta enviada", 15000), "v-registros"), (ve, set(pide), (x["Etapa"], x["HonorarioEsperado"]), pg.evaluate("document.querySelector('.view:not([hidden])').id")))


def contrato(P):
    pg = P.abrir("registros", consulta=RAPIDO); c = next(c for c in L(pg)["Contratos"] if c["campos"]["EstadoContrato"] == "En renovación"); ficha_de(pg, "Contratos", c["id"]); pg.click("#drCuerpo button:has-text('Renovar')"); quieto(pg); ve = a_la_vista(pg); estado = valores(pg, "EstadoContrato"); pide = E.exige(pg, "FechaVencimiento"), len({tuple(D.rect(pg, f"[data-campo='{k}']")[::2]) for k in ("FechaVencimiento", "EstadoContrato")}); pg.click(".rapida >> text=Un año más"); nueva = pg.input_value("#f-FechaVencimiento"); revisar(pg); confirmar(pg); x = reg(pg, "Contratos", c["id"])["campos"]
    v = dt.date.fromisoformat(c["campos"]["FechaVencimiento"]); caso("INT-02", "«Renovar» pide el vencimiento nuevo, que no dice «opcional» y mide lo que los demás, con «Un año más» a un clic, y deja el contrato vigente", (["Honorario", "FechaVencimiento", "EstadoContrato"], ["Vigente"], (True, 1), v.replace(year=v.year + 1).isoformat(), ("Vigente", v.replace(year=v.year + 1).isoformat())), (ve, estado, pide, nueva, (x["EstadoContrato"], x["FechaVencimiento"])))
    ficha_de(pg, "Contratos", c["id"]); pg.click("#drCuerpo button:has-text('Terminar')"); quieto(pg); directo = pg.locator("#confirmacion").count(), " ".join(pg.inner_text("#tablaConfirmacion tbody").split()); confirmar(pg)
    caso("INT-03", "«Terminar» no tiene nada que preguntar: llega a la confirmación, que dice el antes y el ahora", ((1, "Estado Vigente Terminado"), "Terminado"), (directo, reg(pg, "Contratos", c["id"])["campos"]["EstadoContrato"]))


def ganada(P):
    pg = P.abrir("registros", consulta=RAPIDO); cu = {c["id"]: c["campos"] for c in L(pg)["Cuentas"]}; o = next(o for o in L(pg)["Oportunidades"] if o["campos"]["Etapa"] == "Negociación" and cu[o["campos"]["Cuenta"]]["Relacion"] == "Prospecto"); f = o["campos"]
    ficha_de(pg, "Oportunidades", o["id"]); pg.click("#drCuerpo button:has-text('Cambiar de etapa')"); quieto(pg); pg.select_option("#f-Etapa", "Cerrado ganado"); revisar(pg); confirmar(pg); ofrece = pg.locator("#btnSigue-contrato").is_visible(); pg.click("#btnSigue-contrato"); quieto(pg)
    trae = valores(pg, "Cuenta", "OportunidadOrigen", "Servicio", "TipoIngreso", "Honorario", "EstadoContrato"); pg.fill("#f-FechaInicio", HOY.isoformat()); pg.fill("#f-FechaVencimiento", (HOY + dt.timedelta(days=364)).isoformat()); revisar(pg); confirmar(pg); cliente = pg.locator("#btnSigue-cliente").is_visible(); pg.click("#btnSigue-cliente"); quieto(pg); directo = " ".join(pg.inner_text("#tablaConfirmacion tbody").split()); confirmar(pg)
    caso("INT-04", "De ganada a contrato y de prospecto a cliente sin volver a escribir: el contrato trae lo acordado y sólo pide las fechas", (True, [str(f["Cuenta"]), str(o["id"]), str(f["Servicio"]), f["TipoIngreso"], str(f["HonorarioEsperado"]), "Vigente"], True, "Relación con ERA Prospecto Cliente", "Cliente"), (ofrece, trae, cliente, directo, reg(pg, "Cuentas", f["Cuenta"])["campos"]["Relacion"]))


def monto(P):
    """A una oportunidad sin monto se le pone desde su ficha, con sólo esos campos. Si además vino del libro sin sus datos, la marca «Completar datos» sigue mientras le falte algo."""
    pg = P.abrir("registros", consulta=RAPIDO); et = {e["campos"]["Title"]: e["campos"]["EsAbierta"] for e in L(pg)["CatalogoEtapas"]}; sin = [o for o in L(pg)["Oportunidades"] if et[o["campos"]["Etapa"]] and o["campos"]["HonorarioEsperado"] is None]
    o = next(o for o in sin if not o["campos"]["CompletarDatos"]); antes, habia = o["campos"], len(movs(pg, "Oportunidades", o["id"])); ficha_de(pg, "Oportunidades", o["id"]); pg.click("#btnPonerMonto"); quieto(pg); ve = a_la_vista(pg), pg.locator("#formMas").is_visible()
    pg.click("#btnRevisar"); pg.wait_for_selector("#resumenErrores"); caso("INT-08b", "El importe, que es a lo que se vino, no dice «opcional»; sin él no hay nada que guardar y el campo lo dice", (True, "Revisa 1 campo: Honorario esperado de ERA."), (E.exige(pg, "HonorarioEsperado"), E.espacios(pg.inner_text("#resumenErrores"))))
    pg.fill("#f-HonorarioEsperado", "12000"); escribe = {"HonorarioEsperado"} | ({"TipoIngreso"} if antes["TipoIngreso"] is None else set()); (pg.select_option("#f-TipoIngreso", "Mensual recurrente") if antes["TipoIngreso"] is None else None); revisar(pg); confirmar(pg)
    x = reg(pg, "Oportunidades", o["id"])["campos"]; cambio = {k for k in x if x[k] != antes.get(k)} - {"RegistradoPorOid", "RegistradoPorCorreo", "RegistradoPorNombre"}; m = movs(pg, "Oportunidades", o["id"])
    caso("INT-08", "«Poner el monto» pide sólo el importe, su moneda, si se repite y cuándo se espera cerrar; se regresa a la lista y el movimiento dice únicamente lo que cambió",
         ((["FechaEsperadaCierre", "HonorarioEsperado", "Moneda", "TipoIngreso"], False), "v-registros", habia + 1, escribe, escribe, 12000), ((sorted(ve[0]), ve[1]), pg.evaluate("document.querySelector('.view:not([hidden])').id"), len(m), cambio, set(m[-1][1]), x["HonorarioEsperado"]))
    # Uno marcado al que también le falta su próximo paso: con sólo el monto no se guarda, y sigue marcado y en su misma versión
    o = next(o for o in sin if o["campos"]["CompletarDatos"] and o["campos"]["ProximoPaso"] is None); habia = len(movs(pg, "Oportunidades", o["id"])); ficha_de(pg, "Oportunidades", o["id"]); pg.click("#btnPonerMonto"); quieto(pg); pide = {"ProximoPaso", "FechaProximoPaso"} <= set(a_la_vista(pg)); pg.fill("#f-HonorarioEsperado", "8000")
    (pg.select_option("#f-TipoIngreso", "Una sola vez") if not pg.input_value("#f-TipoIngreso") else None); pg.click("#btnRevisar"); pg.wait_for_selector("#resumenErrores"); quieto(pg); falta = pg.inner_text("#resumenErrores"); y = reg(pg, "Oportunidades", o["id"]); igual = y["campos"]["CompletarDatos"], y["version"] == o["version"], len(movs(pg, "Oportunidades", o["id"]))
    pg.fill("#f-ProximoPaso", "Enviar presentación"); pg.fill("#f-FechaProximoPaso", (HOY + dt.timedelta(days=9)).isoformat()); revisar(pg); confirmar(pg); y = reg(pg, "Oportunidades", o["id"])["campos"]; cambio = {k for k in y if y[k] != o["campos"].get(k)} - {"RegistradoPorOid", "RegistradoPorCorreo", "RegistradoPorNombre"}; m = movs(pg, "Oportunidades", o["id"])
    caso("INT-09", "Si al registro le falta algo más, poner el monto lo pide junto y no guarda a medias: la marca «Completar datos» sólo se quita cuando ya no le falta nada, y el movimiento dice lo que cambió",
         (True, True, (True, True, habia), True, {"HonorarioEsperado", "ProximoPaso", "FechaProximoPaso", "CompletarDatos"} <= cambio, False), (pide, "Próximo paso" in falta, igual, set(m[-1][1]) == cambio, {"HonorarioEsperado", "ProximoPaso", "FechaProximoPaso", "CompletarDatos"} <= cambio, y["CompletarDatos"]))


def lo_que_sigue(P):
    pg = P.abrir("cuentas", consulta=RAPIDO); pg.click("#btnNuevaCuenta"); quieto(pg); D.llenar_cuenta(pg, "Cuenta con lo que sigue"); revisar(pg); confirmar(pg); esperar_listo(pg); quieto(pg); id_ = pg.get_attribute("#acuse", "data-id"); botones = pg.locator("#zonaRegistro button").all_inner_texts(); foco = activo(pg); pg.click("#btnSigue-contacto"); quieto(pg); da = valores(pg, "Cuenta")
    caso("INT-05", "Después de registrar una cuenta, el acuse ofrece, en orden de uso, lo que sigue con ella, su ficha, el camino de regreso y empezar otra; el foco está en lo que casi siempre toca", (["Agregar un contacto", "Registrar una oportunidad", "Ver la ficha", "Volver a Cuentas", "Registrar otra cuenta"], "#btnSigue-contacto", [id_]), (botones, foco, da))
    pg.fill("#f-Title", "Contacto de la cuenta"); revisar(pg); confirmar(pg); pg.click("#btnVuelta"); quieto(pg)
    caso("INT-06", "«Volver a Cuentas» regresa a la sección de donde se partió, dos registros después", "v-cuentas", pg.evaluate("document.querySelector('.view:not([hidden])').id"))


def conflicto(P):
    pg = P.abrir("registros", consulta=RAPIDO); o = next(o for o in L(pg)["Oportunidades"] if o["campos"]["Etapa"] == "Negociación"); i = o["id"]; ficha_de(pg, "Oportunidades", i); pg.click("#drCuerpo button:has-text('Editar oportunidad')"); quieto(pg); pg.fill("#f-ProximoPaso", "Lo que escribí yo"); pg.select_option("#f-Prioridad", "Alta" if o["campos"]["Prioridad"] != "Alta" else "Media"); mia = pg.input_value("#f-Prioridad")
    pg.evaluate("""async i => { const o = sistemaComercialDemo.exportarListas().Oportunidades.find(x => x.id === i);
      const r = await sistemaComercialDemo.flujo('RC_Guardar', { lista: 'Oportunidades', accion: 'actualizar', id: i, etag: String(o.version).split('.')[0], campos: { ProximoPaso: 'Lo que puso la otra persona', HonorarioEsperado: 77000 } }); if (r.estado !== 200) throw new Error(JSON.stringify(r)); }""", i)
    revisar(pg); confirmar(pg, "#btnVersionVigente"); pg.click("#btnVersionVigente"); pg.wait_for_selector("#otraPersona"); quieto(pg)
    ve = valores(pg, "ProximoPaso", "Prioridad", "HonorarioEsperado"); dice = pg.inner_text("#otraPersona"), pg.inner_text("[data-campo='ProximoPaso'] .campo-nota"); revisar(pg); tabla = pg.inner_text("#tablaConfirmacion"); confirmar(pg); x = reg(pg, "Oportunidades", i)["campos"]
    caso("INT-07", "En un conflicto de versión no se pierde lo escrito: queda sobre la versión vigente, con lo que la otra persona cambió y dicho dónde chocaron", (["Lo que escribí yo", mia, "77000"], True, "La otra persona puso: Lo que puso la otra persona.", False, ("Lo que escribí yo", mia, 77000)),
         (ve, "próximo paso" in dice[0] and "honorario esperado de era" in dice[0].lower(), dice[1], "77" in tabla, (x["ProximoPaso"], x["Prioridad"], x["HonorarioEsperado"])))


def parte_intenciones(P):
    for f in (etapa, contrato, ganada, monto, lo_que_sigue, conflicto):
        bloque(f.__name__, f, P); P.cerrar()


# ---------- Qué mover hoy ----------
def mover_hoy(P):
    pg = P.abrir(consulta=RAPIDO); hoy = HOY.isoformat(); X = L(pg); et = {e["campos"]["Title"]: e["campos"]["EsAbierta"] for e in X["CatalogoEtapas"]}
    limite = (HOY + dt.timedelta(days=7)).isoformat(); abiertas = [o for o in X["Oportunidades"] if et[o["campos"]["Etapa"]]]; de = lambda y: y["campos"].get("Responsable") or y["campos"].get("ResponsableCuenta")
    vencidos_ = {o["id"] for o in abiertas if (o["campos"]["FechaProximoPaso"] or "9") < hoy}; semana = {o["id"] for o in abiertas if hoy <= (o["campos"]["FechaProximoPaso"] or "9") <= limite}
    E.parte(pg, "seguimiento"); rojas = int(E.barras(pg, "g-semaforo")["Rojo"]); ver = lambda: {g: {int(x) for x in ids.split()} for g, ids in pg.eval_on_selector_all("#moverLista tbody", "L => L.map(b => [b.dataset.grupo, [...b.querySelectorAll('.mover')].map(x => x.dataset.id).join(' ')])")}
    quien = pg.inner_text("#mover-mio"), pg.inner_text("#mover-todos"); pg.click("#btnMoverTodo"); quieto(pg); mio = ver(); pg.click("#mover-todos"); quieto(pg); corto = {g: len(v) for g, v in ver().items()}; pg.click("#btnMoverTodo"); quieto(pg); todo = ver(); suyas = {o["id"] for o in abiertas if de(o) == 11}
    caso("MOV-01", "Lo que hay que mover, contra una cuenta hecha aparte: pasos vencidos, los de aquí a siete días y las que nadie ha seguido, cada una en un solo grupo; empieza por lo de la persona", (vencidos_, semana, True, (vencidos_ & suyas, semana & suyas), {"vencidos": min(5, len(vencidos_)), "semana": min(3, len(semana)), "solas": min(3, len(todo.get("solas", [])))}),
         (todo["vencidos"], todo["semana"], len(todo.get("solas", [])) <= rojas and not todo.get("solas", set()) & (vencidos_ | semana), (mio.get("vencidos", set()), mio.get("semana", set())), {"vencidos": 0, "semana": 0, "solas": 0} | corto))
    n = lambda d: sum(len(v) for v in d.values()); titulos = [int(re.findall(r"\d+", x)[-1]) for x in pg.locator("#moverLista .casa-grupo").all_inner_texts()]
    vence = sorted((c["campos"]["FechaVencimiento"], c["id"]) for c in X["Contratos"] if c["campos"]["EstadoContrato"] != "Terminado" and c["campos"]["FechaVencimiento"])[:5]
    caso("MOV-02", "«Lo mío» y «De todos» dicen cuántas son y cada grupo dice cuántas tiene; a un lado, los contratos que vencen primero", ((f"Lo mío, {n(mio)}", f"De todos, {n(todo)}"), [len(v) for v in todo.values()], [f for f, _ in vence]), (quien, [t if k != "semana" else t for k, t in zip(todo, titulos)], [next(c["campos"]["FechaVencimiento"] for c in X["Contratos"] if c["id"] == int(i)) for i in pg.eval_on_selector_all("#porRenovarLista tr", "L => L.map(r => r.dataset.id)")]))
    pg.locator("#moverLista .registrar").first.click(); quieto(pg); lista = pg.get_attribute("#formRegistro", "data-lista"), pg.locator("#seguimiento").is_visible(); pg.click("#menu-tablero"); quieto(pg); pg.locator("#porRenovarLista .renovar").first.click(); quieto(pg)
    caso("MOV-03", "La acción de cada renglón lleva a hacerlo: la actividad con su oportunidad o la renovación del contrato", (("Actividades", True), ("Contratos", "renovar")), (lista, (pg.get_attribute("#formRegistro", "data-lista"), pg.get_attribute("#formRegistro", "data-intencion"))))
    pg.select_option("#selRol", "demo-oid-consulta"); esperar_listo(pg); quieto(pg); ir(pg, "tablero"); caso("MOV-04", "Quien sólo consulta ve lo mismo sin acciones, y cada renglón abre su ficha", (0, 0, True), (pg.locator(".registrar").count(), pg.locator(".renovar").count(), (pg.locator("#moverLista .casa-abre").first.click(), quieto(pg), abierta(pg))[2]))


def mover_guardar(P):
    """Lo recién guardado se ve antes de que llegue la relectura; si tarda, nada se mueve cuando llega."""
    pg = P.abrir(consulta=RAPIDO); n = int(pg.get_attribute("#moverHoy", "data-n")); fila = pg.locator("#moverLista tbody[data-grupo='vencidos'] .mover").first; id_ = fila.get_attribute("data-id"); fila.locator(".registrar").click(); quieto(pg); llenar(pg, "Llamada de hoy"); revisar(pg)
    pg.evaluate("""() => { window.retenidas = []; const R = window.__Response ??= window.Response; window.Response = class extends R { constructor(c, i) { super(c, i); if (String(c).startsWith('{"ok":true,"leidoEn"')) this.then = si => { window.retenidas.push(() => si(new R(c, i))); }; } }; }""")
    confirmar(pg); quieto(pg); sin_leer = (pg.evaluate("document.querySelector('.view:not([hidden])').id"), int(pg.get_attribute("#moverHoy", "data-n")), pg.locator(f"#moverLista tbody[data-grupo='vencidos'] .mover[data-id='{id_}']").count(), pg.locator("#actualizando").is_visible())
    antes = pg.evaluate("[scrollY, document.querySelector('#v-tablero').getBoundingClientRect().height]"); pg.evaluate("() => { window.Response = window.__Response; for (const f of window.retenidas.splice(0)) f(); }"); esperar_listo(pg); quieto(pg)
    caso("MOV-05", "Lo guardado se ve sin esperar la relectura: se vuelve al tablero y ese paso ya no está; cuando la lectura llega, nada se mueve", (("v-tablero", n - 1, 0, True), antes, n - 1), (sin_leer, pg.evaluate("[scrollY, document.querySelector('#v-tablero').getBoundingClientRect().height]"), int(pg.get_attribute("#moverHoy", "data-n"))))


JS_ACCION = """() => { const t = document.querySelector('#moverHoy .casa-seccion-cabeza').getBoundingClientRect(); return [...document.querySelectorAll('#moverLista .registrar')].filter(b => b.checkVisibility()).map(b => { const g = document.createRange(); g.selectNodeContents(b); const r = g.getBoundingClientRect(), f = b.closest('tr'), p = (f.querySelector('.p-quien') || f.querySelector('.p-paso')).getBoundingClientRect(); return [Math.abs(t.right - r.right) <= 2, r.top < p.bottom && r.bottom > p.top]; }); }"""


def mover_anchos(P):
    pg = P.abrir(consulta=RAPIDO); malos = {}
    for quien in ("mio", "todos"):
        pg.click(f"#mover-{quien}"); quieto(pg)
        for ancho, alto in ((1366, 768), (1024, 768), (768, 1024), (390, 844)):
            pg.set_viewport_size({"width": ancho, "height": alto}); quieto(pg); r = pg.evaluate(JS_ACCION)
            if not r or not all(a and b for a, b in r):
                malos[f"{quien} {ancho}"] = r
        pg.set_viewport_size({"width": 1366, "height": 768}); quieto(pg)
    caso("MOV-06", "La acción de cada renglón termina en el margen derecho y va a la altura de su paso o, en la lista de todos, de su responsable, a 1366, 1024, 768 y 390", {}, malos)


def parte_mover(P):
    for f in (mover_hoy, mover_guardar, mover_anchos):
        bloque(f.__name__, f, P); P.cerrar()


# ---------- Renovaciones y alertas ----------
def renovaciones(P):
    pg = P.abrir("renovaciones", consulta=RAPIDO); hoy = HOY.isoformat(); X = L(pg); et = {e["campos"]["Title"]: e["campos"]["EsAbierta"] for e in X["CatalogoEtapas"]}
    pasos = sorted((o["campos"]["FechaProximoPaso"], o["id"]) for o in X["Oportunidades"] if et[o["campos"]["Etapa"]] and o["campos"]["FechaProximoPaso"]); fecha = {i: f for f, i in pasos}
    venc = {i for f, i in pasos if f < hoy}; ids = lambda s: [int(x) for x in pg.eval_on_selector_all(s, "L => L.map(x => x.dataset.id)")]; a, b = ids("#pasosLista tbody[data-grupo='vencidos'] tr.mover"), ids("#pasosLista tbody[data-grupo='viene'] tr.mover")
    titulos = tuple(re.sub(r"\s+", " ", x) for x in pg.locator("#pasosLista .casa-grupo").all_inner_texts()); todos = []
    for boton in ("#btnTodosVencidos", "#btnTodosProximos"):
        dice = int(re.search(r"\d+", pg.inner_text(boton)).group()); pg.click(boton); quieto(pg); todos.append((dice, D.filas(pg, "#drCuerpo"))); cerrar(pg)
    n, m = len(venc), len(pasos) - len(venc)
    caso("REN-01", "Cada próximo paso con fecha sale en una sola lista: lo vencido en las alertas y lo que viene abajo, del más antiguo al más lejano; cada lista dice qué parte enseña y abre el resto",
         ([], [f for f, _ in pasos[:8]], [f for f, _ in pasos[n:n + 10]], (f"Vencidos los 8 más antiguos de {n}", f"De hoy en adelante los 10 más cercanos de {m}"), [(n, n), (m, m)]), ([i for i in a if i not in venc] + [i for i in b if i in venc], [fecha[i] for i in a], [fecha[i] for i in b], titulos, todos))
    limite = (HOY + dt.timedelta(days=30)).isoformat(); tocan = sorted(c["campos"]["FechaVencimiento"] for c in X["Contratos"] if c["campos"]["EstadoContrato"] != "Terminado" and c["campos"]["FechaVencimiento"] <= limite)
    ofrece = [t for t, r in pg.eval_on_selector_all("#renTabla tbody tr", "L => L.map(f => [f.dataset.id, !!f.querySelector('.renovar')])") if r]; pg.locator("#renTabla .renovar").first.click(); quieto(pg)
    caso("REN-02", "«Renovar» está en los contratos que ya vencieron o vencen en 30 días, y en ninguno más; abre la renovación de ese contrato", (len(tocan), ("Contratos", "renovar")), (len(ofrece), (pg.get_attribute("#formRegistro", "data-lista"), pg.get_attribute("#formRegistro", "data-intencion"))))


def renovaciones_guardar(P):
    pg = P.abrir("renovaciones", consulta=RAPIDO); antes = vencidos(pg); i = int(pg.get_attribute("#pasosLista tbody[data-grupo='vencidos'] tr.mover >> nth=0", "data-id")); pg.locator("#pasosLista tbody[data-grupo='vencidos'] .registrar").first.click(); quieto(pg); quien = pg.inner_text("#deQuien")
    llenar(pg, "Contestaron"); revisar(pg); confirmar(pg); esperar_listo(pg); quieto(pg)
    caso("REN-03", "Desde un paso vencido se registra su actividad y se regresa a la lista, que ya no lo tiene", (True, "v-renovaciones", antes - 1, 0), (f"OP-{i:03d}" in quien, pg.evaluate("document.querySelector('.view:not([hidden])').id"), vencidos(pg), pg.locator(f"#pasosLista tbody[data-grupo='vencidos'] tr.mover[data-id='{i}']").count()))
    pg.select_option("#selRol", "demo-oid-consulta"); esperar_listo(pg); quieto(pg); ir(pg, "renovaciones")
    caso("REN-04", "Quien sólo consulta ve las mismas listas sin acciones", (antes - 1, 0, 0), (vencidos(pg), pg.locator("#v-renovaciones .registrar").count(), pg.locator("#v-renovaciones .renovar").count()))


def parte_renovaciones(P):
    for f in (renovaciones, renovaciones_guardar):
        bloque(f.__name__, f, P); P.cerrar()


PARTES = {"alta": parte_alta, "buscador": parte_buscador, "seguimiento": parte_seguimiento, "completar": parte_completar, "intenciones": parte_intenciones, "mover": parte_mover, "renovaciones": parte_renovaciones}
if __name__ == "__main__":
    D.main(PARTES, "captura_1.9.0")
