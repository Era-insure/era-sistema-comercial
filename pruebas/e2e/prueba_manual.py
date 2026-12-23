# -*- coding: utf-8 -*-
"""Prueba del manual de uso (manual.html), en la demostración y con el servidor local.

  pagina      sin errores ni peticiones fuera del sitio; ligas, imágenes, desborde y contraste a 1366 y 390, en claro y en oscuro; impresión
  modelo      definiciones, etapas, permisos y versión del manual iguales a los de src/ y esquema/
  nombres     cada botón, campo o aviso citado existe en la demostración con ese texto
  recorrido   lo que promete «Del prospecto al contrato» y las reglas del manual, hecho paso a paso en la demostración
  archivo     el archivo único para compartir abre solo, sin red y sin errores

  python -X utf8 pruebas/e2e/prueba_manual.py --salida <carpeta> [--parte pagina modelo nombres recorrido archivo]
"""
import argparse
import json
import re
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

RAIZ = Path(__file__).resolve().parents[2]
sys.dont_write_bytecode = True
sys.path[:0] = [str(Path(__file__).resolve().parent), str(RAIZ / "herramientas")]
import manual_archivo_unico as U  # noqa: E402
import manual_capturas as M  # noqa: E402
import prueba_e2e as E  # noqa: E402
from servidor_local import ServidorLocal  # noqa: E402

caso = E.caso
MANUAL = RAIZ / "manual.html"

# Recorre la página para que carguen las imágenes diferidas
JS_CARGAR = """async () => { for (const i of document.images) { i.loading = 'eager'; if (!i.complete) await new Promise(r => { i.onload = i.onerror = r; }); } }"""
JS_IMAGENES = """() => [...document.images].filter(i => !i.naturalWidth || !(i.alt || '').trim() || !i.getAttribute('width') || !i.getAttribute('height')
  || Math.abs(i.getAttribute('width') / i.getAttribute('height') - i.naturalWidth / i.naturalHeight) > .02 * i.naturalWidth / i.naturalHeight).map(i => (i.getAttribute('src') || '').slice(0, 60))"""
JS_DESBORDE = """() => { const w = document.documentElement.clientWidth, malos = document.documentElement.scrollWidth > w ? ['la página mide ' + document.documentElement.scrollWidth] : [];
  for (const e of document.querySelectorAll('main *, header *')) { const r = e.getBoundingClientRect(); if (r.width > 1 && (r.right > w + 1 || r.left < -1) && !e.closest('thead')) malos.push(e.tagName + ' «' + e.textContent.trim().slice(0, 30) + '» ' + Math.round(r.right)); }
  return malos.slice(0, 6); }"""
JS_LIGAS = """() => { const ids = [...document.querySelectorAll('[id]')].map(e => e.id);
  return { rotas: [...document.querySelectorAll('a[href^="#"]')].map(a => a.getAttribute('href')).filter(h => !document.getElementById(h.slice(1))), repetidos: ids.filter((x, i) => ids.indexOf(x) !== i),
    fuera: [...new Set([...document.querySelectorAll('a[href]:not([href^="#"])')].map(a => a.getAttribute('href')))],
    sinIndice: [...document.querySelectorAll('main section[id]')].map(s => s.id).filter(id => !document.querySelector(`#indice a[href="#${id}"]`)) }; }"""
# Contraste de cada texto visible con su fondo opaco más cercano (WCAG 2.2: 4.5 a 1). El lienzo convierte cualquier color a rojo, verde y azul
JS_CONTRASTE = """() => { const c = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const rgba = t => { c.clearRect(0, 0, 1, 1); c.fillStyle = t; c.fillRect(0, 0, 1, 1); return [...c.getImageData(0, 0, 1, 1).data]; };
  const luz = p => p.slice(0, 3).map(v => (v /= 255) <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4).reduce((s, v, i) => s + v * [.2126, .7152, .0722][i], 0);
  const malos = new Set();
  for (const e of document.querySelectorAll('body *')) {
    if (![...e.childNodes].some(n => n.nodeType === 3 && n.data.trim()) || !e.checkVisibility() || e.closest('.skip')) continue;
    let f = e, fondo; while (f && (fondo = rgba(getComputedStyle(f).backgroundColor))[3] < 255) f = f.parentElement;
    const a = luz(rgba(getComputedStyle(e).color)), b = luz(f ? fondo : [255, 255, 255]), r = (Math.max(a, b) + .05) / (Math.min(a, b) + .05);
    if (r < 4.5) malos.add(`${e.tagName}.${e.className} ${r.toFixed(2)}`);
  } return [...malos].slice(0, 8); }"""
JS_OBJETIVOS = """() => [...document.querySelectorAll('header button, header a, #indice a, .mn-acciones a, summary')].filter(e => e.checkVisibility()).map(e => [e.textContent.trim(), e.getBoundingClientRect()]).filter(([, r]) => r.height < 32 || r.width < 32).map(([t, r]) => `${t} ${Math.round(r.width)}x${Math.round(r.height)}`)"""


# Aire entre la ficha, los botones y la portada, y entre dos párrafos seguidos de una sección: 16 píxeles o más
JS_AIRE = """() => { const pares = [['.mn-ficha', '.mn-acciones'], ['.mn-acciones', '.mn-portada']].map(p => p.map(s => document.querySelector(s))).concat([...document.querySelectorAll('.mn-seccion p + p')].map(p => [p.previousElementSibling, p]));
  return pares.map(([a, b]) => [b.getBoundingClientRect().top - a.getBoundingClientRect().bottom, b]).filter(([d]) => d < 15.5).map(([d, b]) => `${Math.round(d)} antes de «${b.textContent.trim().slice(0, 40)}»`).slice(0, 8); }"""
# Título de la barra: completo y en un solo renglón, y los botones dentro de la pantalla
JS_BARRA = """() => { const p = document.querySelector('.mn-barra p'), fin = Math.max(...[...document.querySelectorAll('.mn-barra > *')].filter(e => e.checkVisibility()).map(e => e.getBoundingClientRect().right));
  return [p.textContent.trim(), p.scrollWidth <= p.clientWidth, p.getBoundingClientRect().height < 40, fin <= innerWidth]; }"""


def abrir_manual(nav, url, ancho, alto, tema, direccion="manual.html"):
    ctx = nav.new_context(viewport={"width": ancho, "height": alto}, color_scheme=tema, reduced_motion="reduce", locale="es-MX")
    pg, consola, peticiones = ctx.new_page(), [], []
    pg.on("console", lambda m: consola.append(m.text[:300]) if m.type in ("error", "warning") else None)
    pg.on("pageerror", lambda e: consola.append(str(e)[:300]))
    pg.on("requestfailed", lambda r: consola.append(f"No cargó {r.url[:120]}"))
    pg.on("request", lambda r: peticiones.append(r.url) if not r.url.startswith((url, "data:")) else None)
    pg.goto(url + direccion); pg.evaluate(JS_CARGAR)
    return ctx, pg, consola, peticiones


def pagina(nav, url, salida):
    for ancho, alto in ((1366, 768), (390, 844)):
        for tema, nombre in (("light", "claro"), ("dark", "oscuro")):
            ctx, pg, consola, peticiones = abrir_manual(nav, url, ancho, alto, tema)
            donde = f"({ancho} píxeles, {nombre})"
            caso(f"MU01-{ancho}-{nombre}", f"Sin errores de consola ni peticiones fuera del sitio {donde}", ([], []), (consola, peticiones))
            caso(f"MU02-{ancho}-{nombre}", f"Todas las imágenes cargan, con texto alternativo y con su tamaño declarado {donde}", [], pg.evaluate(JS_IMAGENES))
            caso(f"MU03-{ancho}-{nombre}", f"Nada se sale del ancho de la página {donde}", [], pg.evaluate(JS_DESBORDE))
            if ancho < 500:
                caso(f"MU04-{ancho}-{nombre}", f"El índice empieza plegado {donde}", False, pg.evaluate("indice.open")); pg.evaluate("indice.open = true")
            caso(f"MU05-{ancho}-{nombre}", f"Textos con contraste de 4.5 a 1 o más {donde}", [], pg.evaluate(JS_CONTRASTE))
            caso(f"MU06-{ancho}-{nombre}", f"Botones y ligas del índice de 32 píxeles o más {donde}", [], pg.evaluate(JS_OBJETIVOS))
            caso(f"MU14-{ancho}-{nombre}", f"Al menos 16 píxeles entre la ficha, los botones y la portada, y entre párrafos seguidos {donde}", [], pg.evaluate(JS_AIRE))
            if ancho < 500:
                pg.evaluate("indice.open = false")
                for angosto in (390, 360):
                    pg.set_viewport_size({"width": angosto, "height": alto})
                    caso(f"MU15-{angosto}-{nombre}", f"El título de la barra se lee completo y los botones caben ({angosto} píxeles, {nombre})", ["Manual de uso", True, True, True], pg.evaluate(JS_BARRA))
                pg.set_viewport_size({"width": ancho, "height": alto})
            if salida:
                pg.screenshot(path=str(salida / f"manual_{ancho}_{nombre}.png"), full_page=True)
            if nombre == "claro":
                l = pg.evaluate(JS_LIGAS)
                caso(f"MU07-{ancho}", f"Las ligas internas llegan, no hay identificadores repetidos y cada sección está en el índice {donde}", ([], [], []), (l["rotas"], l["repetidos"], l["sinIndice"]))
                caso(f"MU08-{ancho}", "La única liga hacia afuera es la del sistema", ["index.html"], l["fuera"])
                tapadas = []
                for destino in pg.eval_on_selector_all("#indice a", "as => as.map(a => a.hash)"):
                    if ancho < 500:
                        pg.evaluate("indice.open = true")
                    pg.click(f"#indice a[href='{destino}']"); pg.wait_for_timeout(60)
                    y = pg.eval_on_selector(destino, "s => (s.querySelector('h1, h3') || s).getBoundingClientRect().top")
                    marcada = pg.eval_on_selector_all("#indice a[aria-current]", "as => as.map(a => a.hash)")
                    fin = pg.evaluate("innerHeight + scrollY >= document.documentElement.scrollHeight - 2")
                    if not (56 <= y <= alto - 40) or (marcada != [destino] and not fin):
                        tapadas.append([destino, round(y), marcada])
                caso(f"MU09-{ancho}", f"Cada liga del índice deja su título a la vista, bajo la barra, y queda marcada {donde}", [], tapadas)
                if ancho < 500:
                    caso(f"MU10-{ancho}", "Al elegir una sección, el índice se pliega", False, pg.evaluate("indice.open"))
            ctx.close()
    ctx, pg, _, _ = abrir_manual(nav, url, 1366, 768, "light")
    pg.click("#btnTema")
    uno = pg.evaluate("[document.documentElement.dataset.bsTheme, localStorage.getItem('sistemaComercialERA.tema'), btnTema.textContent]")
    pg.reload(); caso("MU11", "El botón del tema lo cambia y se recuerda, con la misma preferencia que el sistema", (["dark", "dark", "Tema claro"], "dark"), (uno, pg.evaluate("document.documentElement.dataset.bsTheme")))
    pg.goto(url + "index.html"); E.esperar_listo(pg) if pg.locator("#ligaManual").count() else None
    liga = pg.eval_on_selector("#ligaManual", "a => [a.getAttribute('href'), a.target, a.textContent.trim()]")
    caso("MU12", "El sistema abre el manual desde el pie del menú", ["manual.html", "_blank", "Manual de uso"], liga)
    ctx.close()
    ctx, pg, _, _ = abrir_manual(nav, url, 1366, 768, "light")
    documento = pg.pdf(prefer_css_page_size=True, print_background=True)
    import pymupdf
    with pymupdf.open(stream=documento, filetype="pdf") as d:
        hojas = [(round(h.rect.width), round(h.rect.height)) for h in d]
        caso("MU13", "Impreso, sale en hojas A4 verticales, sin hojas vacías", ({(595, 842)}, []), (set(hojas), [i + 1 for i, h in enumerate(d) if len(h.get_text().strip()) < 40 and not h.get_images()]))
    if salida:
        (salida / "manual_impreso.pdf").write_bytes(documento)
    ctx.close()


def modelo(nav, url, salida):
    # La política del manual no permite leer otros archivos: los módulos se cargan en la página del sistema
    html = MANUAL.read_text(encoding="utf-8")
    ctx = nav.new_context(); pg = ctx.new_page(); pg.goto(url + "index.html"); E.esperar_listo(pg)
    r = pg.evaluate("""async html => {
      const M = await import('./src/modelo.js'), { VERSION } = await import('./src/version.js'), doc = new DOMParser().parseFromString(html, 'text/html');
      const t = e => e.textContent.replace(/\\s+/g, ' ').trim(), de = a => Object.fromEntries([...doc.querySelectorAll(`[data-${a}]`)].map(e => [e.dataset[a], t(e)]));
      return { version: [VERSION, doc.getElementById('versionSistema').textContent], cifras: [Object.fromEntries(Object.entries(M.CIFRAS).map(([k, c]) => [k, c.definicion])), de('cifra')],
        titulos: [Object.values(M.CIFRAS).map(c => c.titulo), [...doc.querySelectorAll('[data-cifra]')].map(d => t(d.previousElementSibling))],
        meta: [Object.fromEntries(Object.entries(M.DEFINICION_META).map(([k, d]) => [k, d.texto])), de('meta')], reglas: [M.REGLAS_SEMAFORO, de('regla')],
        etapas: [...doc.querySelectorAll('[data-etapa]')].map(tr => [tr.dataset.etapa, t(tr.cells[0]), M.camposExigidosPorEtapa(tr.dataset.etapa), t(tr.cells[1])]),
        permisos: [...doc.querySelectorAll('[data-permiso]')].map(tr => [t(tr.cells[0]), ['Registra', 'Consulta', 'Administra'].map(r => (M.permisosInterfaz([r])[tr.dataset.permiso] ? 'Sí' : 'No')), [...tr.cells].slice(1).map(t)]),
        catalogo: sistemaComercialDemo.exportarListas().CatalogoEtapas.map(e => [e.campos.Title, e.campos.Probabilidad]) }; }""", html)
    ctx.close()
    esquema = json.loads((RAIZ / "esquema" / "listas.json").read_text(encoding="utf-8"))
    visibles = {c["interno"]: c["visible"] for l in esquema["listas"] if l["nombre"] == "Oportunidades" for c in l["columnas"]}
    caso("MU20", "La versión del manual es la del sistema", *r["version"])
    caso("MU21", "Las definiciones de las seis cifras son las de src/modelo.js, palabra por palabra", *r["cifras"])
    caso("MU22", "Los nombres de las seis cifras son los del sistema", *r["titulos"])
    caso("MU23", "Lo asegurado y lo potencial se definen como en el sistema", *r["meta"])
    caso("MU24", "Las reglas del semáforo son las del sistema, palabra por palabra", {k: r["reglas"][0].get(k) for k in ("Verde", "Amarillo", "Rojo", "Cerrado", "Seguimiento", "ProximoPaso")}, r["reglas"][1])

    def juntar(campos):
        nombres = [visibles[c] for c in campos]
        return nombres[0] if len(nombres) == 1 else ", ".join(nombres[:-1]) + " y " + nombres[-1]
    caso("MU25", "La tabla de etapas trae todas las del catálogo, en su orden", [n for n, _ in r["catalogo"]], [f[0] for f in r["etapas"]])
    caso("MU26", "Lo que exige cada etapa es lo que exige el sistema", [[n, juntar(c)] for n, _, c, _ in r["etapas"]], [[t, d] for _, t, _, d in r["etapas"]])
    caso("MU27", "La tabla de roles es la de los permisos del sistema", [[a, p] for a, p, _ in r["permisos"]], [[a, d] for a, _, d in r["permisos"]])
    caso("MU28", "El ejemplo usa la probabilidad del catálogo: 15,000 al mes por 12 y por 50 % son 90 miles", (0.5, 90.0), (dict(r["catalogo"])["Propuesta enviada"], 15 * 12 * dict(r["catalogo"])["Propuesta enviada"]))


# Todo texto que la persona puede leer en ese momento: contenido, nombre accesible, ayuda del campo y opciones de las listas
JS_TEXTOS = """() => { const n = t => (t || '').replace(/[\\s\\u00a0]+/g, ' ').replace(/ ?\\*$/, '').trim(), s = new Set();
  for (const e of document.querySelectorAll('body *')) {
    if (e.tagName !== 'OPTION' && !e.checkVisibility({ visibilityProperty: true })) continue;
    for (const v of [e.getAttribute('aria-label'), e.getAttribute('placeholder'), e.getAttribute('title')]) if (v) s.add(n(v));
    const t = n(e.textContent); if (t && t.length <= 160) s.add(t);
    for (const h of e.childNodes) if (h.nodeType === 3 && h.data.trim()) s.add(n(h.data));
  } return [...s]; }"""


def citados():
    """Nombres marcados en el manual: {texto: [archivo donde se busca, si la demostración no lo enseña]}."""
    html = MANUAL.read_text(encoding="utf-8")
    return [(re.sub(r"\s+", " ", re.sub(r"<[^>]+>", "", t)).strip(), (re.search(r'data-fuente="([^"]+)"', a) or [None, None])[1])
            for _, a, t in re.findall(r'<(b|span) class="mn-ui"([^>]*)>(.*?)</\1>', html, re.S)]


def nombres(nav, url, salida):
    vistos = {}
    for e in M.ESCENAS.values():
        ctx = None
        try:
            ctx, pg, _ = M.abrir_escena(nav, url, e)
            for t in pg.evaluate(JS_TEXTOS):
                vistos.setdefault(t, e["nombre"])
        except Exception as falla:  # noqa: BLE001 - se reporta como caso y sigue con las demás
            caso(f"MU30-{e['nombre']}", "La escena de la captura se puede repetir", "", str(falla)[:300])
        finally:
            for c in nav.contexts:
                c.close()
    # Actividades no tiene captura, y los controles de cada vista se leen también con el rol Registra
    ctx = nav.new_context(viewport={"width": 1366, "height": 900}, reduced_motion="reduce"); pg = E.nueva_pagina(ctx, "nombres", registrar=False)
    pg.goto(url + "index.html"); E.esperar_listo(pg); E.como(pg, "demo-oid-registra")
    leer = lambda n: [vistos.setdefault(t, n) for t in pg.evaluate(JS_TEXTOS)]
    for v in E.VISTAS:
        E.ir(pg, v); leer(v)
    E.ir(pg, "renovaciones"); pg.locator("#v-renovaciones .lnk, #v-renovaciones .row-link").last.scroll_into_view_if_needed()
    c = next(x for x in E.listas(pg)["Contratos"] if x["campos"]["EstadoContrato"] == "Vigente")
    abrir_ficha(pg, "Contratos", f"CT-{int(c['id']):03d}"); leer("ficha de contrato")
    pg.click("#drCuerpo button:has-text('Editar contrato')"); pg.wait_for_selector("#formRegistro"); pg.click("#btnRevisar"); E.reposo(pg, 300); leer("sin cambios")
    ctx.close()
    # Etapa cerrada: motivo de pérdida y competidor
    ctx = nav.new_context(viewport={"width": 1366, "height": 900}, reduced_motion="reduce"); pg = E.nueva_pagina(ctx, "nombres-2", registrar=False)
    pg.goto(url + "index.html"); E.esperar_listo(pg); E.como(pg, "demo-oid-administra"); E.ir(pg, "registro"); M.tipo(pg, "Oportunidades"); M.elegir(pg, "Etapa", "Cerrado perdido"); E.reposo(pg, 200); leer("cerrado perdido")
    M.tipo(pg, "CatalogoServicios"); pg.wait_for_selector("#selCatalogo"); leer("servicios"); M.tipo(pg, "CatalogoEtapas"); pg.wait_for_selector("#selCatalogo"); pg.select_option("#selCatalogo", label="Identificado"); E.reposo(pg, 200)
    pg.fill("#f-PlazoDias", "45"); M.revisar(pg); leer("catálogo sin efecto")
    ctx.close()
    lista = citados()
    codigo = {f: "\n".join(x.read_text(encoding="utf-8") for x in ([RAIZ / f] if (RAIZ / f).is_file() else (RAIZ / f).rglob("*.js"))) for f in {f for _, f in lista if f}}
    # Un aviso se cita por su primera frase, con o sin su punto: vale si la pantalla sigue con otra
    faltan = sorted({t for t, f in lista if not f and t not in vistos and t + "." not in vistos and not (t.endswith(".") and any(v.startswith(t + " ") for v in vistos))})
    caso("MU31", f"Los {len({t for t, f in lista if not f})} nombres citados existen en la demostración, letra por letra", [], faltan)
    caso("MU32", f"Los {len({t for t, f in lista if f})} nombres que la demostración no enseña están en el código del sistema", [], sorted({t for t, f in lista if f and t not in codigo[f]}))
    if salida:
        (salida / "manual_nombres.json").write_text(json.dumps({t: vistos.get(t) or f for t, f in lista}, ensure_ascii=False, indent=1), encoding="utf-8")


# ---------- Recorrido ----------
def abrir_ficha(pg, lista, identificador):
    E.ir(pg, "registros"); pg.select_option("#selLista", lista); E.reposo(pg, 200); pg.fill("#buscaRegistros", identificador); E.reposo(pg, 300)
    pg.locator("#tabla tbody .row-link", has_text=identificador).first.click(); pg.wait_for_selector("#drawer:not([hidden])"); E.reposo(pg, 250)


def accion(pg, texto):
    pg.click(f"#drCuerpo button:has-text('{texto}')"); pg.wait_for_selector("#formRegistro"); E.reposo(pg, 250)


def guardar(pg):
    M.revisar(pg); pg.click("#btnConfirmar"); pg.wait_for_selector("#acuse, #errorFlujo", timeout=20000); E.esperar_listo(pg); E.reposo(pg, 250)
    return (re.search(r"[A-Z]{2}-\d{3}", pg.inner_text("#acuse")) or [""])[0] if pg.locator("#acuse").count() else ""


def cifra(pg, clave):
    E.ir(pg, "tablero"); E.esperar_listo(pg)
    return float(re.sub(r"[^\d.]", "", pg.inner_text(f"#kpis .kpi[data-kpi='{clave}'] .val")))


def semaforo(pg, op):
    abrir_ficha(pg, "Oportunidades", op); t = pg.inner_text("#drCuerpo"); E.cerrar_panel(pg)
    return re.search(r"(Verde|Amarillo|Rojo|Cerrado)( · [^\n·]+)?", t)[0].strip()


def recorrido(nav, url, salida):
    ctx = nav.new_context(viewport={"width": 1366, "height": 900}, reduced_motion="reduce", locale="es-MX", timezone_id="America/Mexico_City"); pg = E.nueva_pagina(ctx, "recorrido")
    pg.goto(url + "index.html"); E.esperar_listo(pg); E.como(pg, "demo-oid-registra")
    antes = {k: cifra(pg, k) for k in ("activos", "anualizada", "abiertas", "ponderado")}
    E.ir(pg, "cuentas"); pg.click("#v-cuentas button:has-text('Nueva cuenta')"); pg.wait_for_selector("#formRegistro"); E.reposo(pg, 200)
    propone = pg.eval_on_selector("#f-ResponsableCuenta", "s => s.selectedOptions[0].textContent")
    pg.fill("#f-Title", "Seguros Valle Alto"); M.elegir(pg, "Pais", "México"); M.elegir(pg, "TipoCuenta", "Aseguradora"); M.elegir(pg, "Relacion", "Prospecto"); cu = guardar(pg)
    caso("MU40", "Una cuenta nueva propone a quien captura como responsable y recibe su identificador CU", (True, True), ("Registra" in propone, cu.startswith("CU-")))
    M.cuenta_nueva(pg, "Seguros Valle Alto"); guardar(pg)
    caso("MU41", "El sistema no acepta dos cuentas con el mismo nombre", (0, 1), (pg.locator("#acuse").count(), pg.locator("#errorFlujo").count()))
    abrir_ficha(pg, "Cuentas", cu); accion(pg, "Agregar contacto"); elegida = pg.eval_on_selector("#f-Cuenta", "s => s.selectedOptions[0].textContent")
    pg.fill("#f-Title", "Contacto Inventado"); co = guardar(pg)
    caso("MU42", "«Agregar contacto» deja elegida la cuenta y guarda con identificador CO", (True, True), ("Seguros Valle Alto" in elegida, co.startswith("CO-")))
    abrir_ficha(pg, "Cuentas", cu); accion(pg, "Nueva oportunidad"); pg.fill("#f-Title", "Gestión de siniestros"); M.elegir(pg, "Etapa", "Identificado")
    pg.fill("#f-ProximoPaso", "Llamar"); pg.fill("#f-FechaProximoPaso", "2027-01-15"); op = guardar(pg); numero = int(op[3:])
    E.ir(pg, "oportunidades"); pg.click("#sub-tablero"); E.reposo(pg, 300)
    columna = pg.evaluate("n => { const t = [...document.querySelectorAll('#v-oportunidades .tcard')].find(x => x.textContent.includes(n)); return t ? [t.textContent.includes('Verde · hoy'), (t.closest('.col-body')?.getAttribute('aria-label') || '').startsWith('Tarjetas de Identificado;')] : null; }", "Seguros Valle Alto")
    caso("MU43", "La oportunidad nueva aparece en verde en la columna «Identificado»", (True, [True, True]), (op.startswith("OP-"), columna))
    abrir_ficha(pg, "Oportunidades", op); accion(pg, "Registrar actividad")
    puestas = pg.evaluate("['Cuenta', 'Oportunidad', 'Fecha'].map(k => { const e = document.querySelector('#f-' + k); return !!e.value; })")
    pg.click("#btnRevisar"); E.reposo(pg, 250); exige = "obligatorio" in pg.locator("#f-Contacto").locator("xpath=..").inner_text()
    pg.fill("#f-Title", "Primera llamada"); M.elegir(pg, "Contacto", "Contacto Inventado"); M.elegir(pg, "TipoActividad", "Llamada"); ac = guardar(pg)
    caso("MU44", "«Registrar actividad» trae la cuenta, la oportunidad y la fecha; el contacto es obligatorio", ([True, True, True], True, True), (puestas, exige, ac.startswith("AC-")))
    base = cifra(pg, "ponderado")
    abrir_ficha(pg, "Oportunidades", op); accion(pg, "Editar oportunidad"); M.elegir(pg, "Etapa", "Propuesta enviada"); E.reposo(pg, 150); aviso = pg.inner_text("#formRegistro")
    pg.fill("#f-HonorarioEsperado", "15000"); M.elegir(pg, "TipoIngreso", "Mensual recurrente"); pg.fill("#f-FechaEsperadaCierre", "2027-03-31"); guardar(pg)
    caso("MU45", "Saltar etapas se permite, el aviso dice lo que exige y 15,000 al mes suman 90 miles al pipeline ponderado", (True, 90), ("La etapa «Propuesta enviada» exige" in aviso, round(cifra(pg, "ponderado") - base)))
    abiertas = cifra(pg, "abiertas"); contratos = len(E.listas(pg)["Contratos"])
    abrir_ficha(pg, "Oportunidades", op); accion(pg, "Editar oportunidad"); M.elegir(pg, "Etapa", "Cerrado ganado"); E.reposo(pg, 150); oculto = pg.locator("#f-ProximoPaso").count() == 0 or not pg.is_visible("#f-ProximoPaso"); guardar(pg)
    L = E.listas(pg); relacion = next(c["campos"]["Relacion"] for c in L["Cuentas"] if c["campos"]["Title"] == "Seguros Valle Alto")
    caso("MU46", "Ganar baja una abierta, no pide próximo paso, y no crea el contrato ni cambia la cuenta a cliente", (-1, True, contratos, "Prospecto", "Cerrado"), (cifra(pg, "abiertas") - abiertas, oculto, len(L["Contratos"]), relacion, semaforo(pg, op).split(" ")[0]))
    E.ir(pg, "registro"); M.tipo(pg, "Contratos"); pg.fill("#f-Title", "Contrato inventado"); M.elegir(pg, "Cuenta", "Seguros Valle Alto"); E.reposo(pg, 150)
    pg.select_option("#f-OportunidadOrigen", str(numero)); M.elegir(pg, "TipoIngreso", "Mensual recurrente"); pg.fill("#f-Honorario", "15000"); pg.fill("#f-FechaInicio", "2026-12-01"); pg.fill("#f-FechaVencimiento", "2027-01-10"); M.elegir(pg, "EstadoContrato", "Vigente"); E.reposo(pg, 150)
    calculo = "180" in pg.inner_text("#formRegistro"); ct = guardar(pg)
    caso("MU47", "El contrato calcula 180 miles al año y suma a «Contratos activos» y a «Cartera anualizada»", (True, True, 1, 180), (calculo, ct.startswith("CT-"), cifra(pg, "activos") - antes["activos"], round(cifra(pg, "anualizada") - antes["anualizada"])))
    caso("MU48", "El tablero avisa del contrato de una cuenta que no está marcada como cliente", True, "no están marcadas como cliente" in pg.inner_text("#v-tablero"))
    plazo = lambda: E.ir(pg, "renovaciones") or pg.eval_on_selector_all("#ren .ren-b", "bs => bs.map(b => +b.dataset.n)")
    p1 = plazo(); abrir_ficha(pg, "Contratos", ct); accion(pg, "Editar contrato"); pg.fill("#f-FechaVencimiento", "2028-01-10"); mismo = guardar(pg); p2 = plazo()
    caso("MU49", "Renovar es cambiar el vencimiento: conserva el identificador y pasa de «En 30 días o menos» a «En más de 90 días»", (ct, [0, -1, 0, 0, 1]), (mismo, [b - a for a, b in zip(p1, p2)]))
    abrir_ficha(pg, "Contratos", ct); accion(pg, "Editar contrato"); M.elegir(pg, "EstadoContrato", "Terminado"); guardar(pg)
    caso("MU50", "Un contrato terminado sale de la cartera y se conserva", (antes["activos"], True), (cifra(pg, "activos"), any(f"CT-{int(c['id']):03d}" == ct for c in E.listas(pg)["Contratos"])))
    # Semáforo: el próximo paso no lo cambia; una actividad sólo con la cuenta sí, para todas sus abiertas
    pg.goto(url + "index.html?r=2"); E.esperar_listo(pg); E.como(pg, "demo-oid-registra")
    E.ir(pg, "oportunidades"); L = E.listas(pg); cerradas = {"Cerrado ganado", "Cerrado perdido"}
    con_contacto = {c["campos"]["Cuenta"] for c in L["Contactos"] if c["campos"].get("Activo", True)}
    por_cuenta = {}
    for o in L["Oportunidades"]:
        if o["campos"]["Etapa"] not in cerradas and not o["campos"].get("CompletarDatos") and o["campos"].get("ProximoPaso"):
            por_cuenta.setdefault(o["campos"]["Cuenta"], []).append(int(o["id"]))
    elegida = None
    for cuenta, ops in por_cuenta.items():
        if len(ops) >= 2 and cuenta in con_contacto and not all(semaforo(pg, f"OP-{o:03d}").startswith("Verde") for o in ops[:2]):
            elegida = (cuenta, ops); break
    cuenta, ops = elegida; ids = [f"OP-{o:03d}" for o in ops]; colores = [semaforo(pg, i) for i in ids]; i = next(k for k, c in enumerate(colores) if not c.startswith("Verde"))
    abrir_ficha(pg, "Oportunidades", ids[i]); accion(pg, "Editar oportunidad"); pg.fill("#f-ProximoPaso", "Otro próximo paso"); pg.fill("#f-FechaProximoPaso", "2027-01-20"); guardar(pg)
    caso("MU51", "Cambiar sólo el próximo paso no cambia el semáforo", colores[i], semaforo(pg, ids[i]))
    E.ir(pg, "registro"); M.tipo(pg, "Actividades"); pg.select_option("#f-Cuenta", str(cuenta)); E.reposo(pg, 200); pg.fill("#f-Title", "Conversación general"); M.elegir(pg, "Contacto", indice=1); M.elegir(pg, "TipoActividad", "Comida o evento"); guardar(pg)
    caso("MU52", f"Una actividad con la cuenta, sin oportunidad, pone en verde sus {len(ids)} oportunidades abiertas", ["Verde · hoy"] * len(ids), [semaforo(pg, x) for x in ids])
    # Filtros: siguen al cambiar de sección y quedan en la dirección
    E.ir(pg, "tablero"); pg.locator(".sc-filtros select").nth(2).select_option(label="Cliente"); E.reposo(pg, 300); direccion = pg.evaluate("location.hash")
    E.ir(pg, "reporte"); caso("MU53", "Los filtros siguen al cambiar de sección, llegan al reporte y quedan en la dirección", (True, True), ("Cliente" in pg.inner_text("#v-reporte .rep-h"), "Cliente" in direccion))
    # A medio llenar: cambiar de sección no lo borra
    E.ir(pg, "registro"); M.tipo(pg, "Cuentas"); pg.fill("#f-Title", "A medio llenar"); E.ir(pg, "tablero"); E.ir(pg, "registro"); M.tipo(pg, "Cuentas")
    caso("MU54", "Lo escrito a medias sigue ahí al regresar de otra sección", "A medio llenar", pg.input_value("#f-Title"))
    # Consulta
    E.como(pg, "demo-oid-consulta"); E.ir(pg, "registros"); opciones = pg.eval_on_selector_all("#selLista option", "os => os.map(o => o.textContent)"); botones = pg.locator("#btnExcel, #btnCsv").count(); menu = pg.inner_text("#menu")
    caso("MU55", "Consulta no ve «Nuevo registro», ni la lista de contactos, ni los botones para descargar, y su sección se llama «Registros»", (False, False, 0, True), ("Nuevo registro" in menu, "Contactos" in opciones, botones, "Registros" in menu and "Registros y descargas" not in menu))
    caso("MU56", "Consulta también puede reportar un problema", 1, pg.locator("#btnReportar").count())
    # Reporte de un problema: los datos técnicos no llevan cuentas ni cifras
    M.llenar_reporte(pg); tecnicos = pg.eval_on_selector_all(".inc-tecnicos dt", "ds => ds.map(d => d.textContent)")
    caso("MU57", "Los datos que se agregan solos son los cinco que dice el manual", ["Sistema", "Sección", "Hora", "Último error", "Navegador"], tecnicos)
    caso("MU58", "El recorrido no deja errores en la consola", [], [c for c in E.consola if "status of 4" not in c["texto"]])
    ctx.close()


def archivo(nav, url, salida):
    destino = (salida or RAIZ / "pruebas" / "salida") / "manual_archivo_unico.html"; destino.parent.mkdir(parents=True, exist_ok=True)
    html = U.armar(); destino.write_text(html, encoding="utf-8", newline="\n")
    for ancho, tema in ((1366, "light"), (390, "dark")):
        ctx, pg, consola, peticiones = abrir_manual(nav, destino.as_uri(), ancho, 844, tema, "")
        caso(f"MU60-{ancho}", f"El archivo único abre solo: sin errores, sin peticiones y con todas sus imágenes ({ancho} píxeles)", ([], [], [], []), (consola, peticiones, pg.evaluate(JS_IMAGENES), pg.evaluate(JS_DESBORDE)))
        l = pg.evaluate(JS_LIGAS); caso(f"MU61-{ancho}", "Sus ligas internas llegan y no hay ninguna hacia afuera", ([], []), (l["rotas"], l["fuera"]))
        pg.click("#btnTema"); caso(f"MU62-{ancho}", "El botón del tema funciona", "dark" if tema == "light" else "light", pg.evaluate("document.documentElement.dataset.bsTheme"))
        ctx.close()
    limpio = lambda t: re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", re.sub(r"<!--.*?-->|<(script|style).*?</\1>|<a\b[^>]*data-solo-sitio.*?</a>", " ", t, flags=re.S))).strip()
    caso("MU63", "Dice lo mismo que el manual del sitio", limpio(MANUAL.read_text(encoding="utf-8")), limpio(html))


PARTES = {"pagina": pagina, "modelo": modelo, "nombres": nombres, "recorrido": recorrido, "archivo": archivo}


def main():
    a = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    a.add_argument("--salida", type=Path)
    a.add_argument("--parte", nargs="+", choices=list(PARTES), default=list(PARTES))
    args = a.parse_args()
    if args.salida:
        args.salida = args.salida.resolve(); args.salida.mkdir(parents=True, exist_ok=True)  # GitHub la da relativa y el archivo único se abre por su dirección completa
    with ServidorLocal(RAIZ) as url, sync_playwright() as pw:
        nav = pw.chromium.launch(channel="msedge", headless=True)
        try:
            for p in args.parte:
                try:
                    PARTES[p](nav, url, args.salida)
                except Exception as falla:  # noqa: BLE001 - una parte interrumpida es una falla, no un silencio
                    caso(f"MU99-{p}", f"La parte «{p}» termina", "", str(falla)[:600])
                for c in nav.contexts:
                    c.close()
        finally:
            nav.close()
    fallas = [r for r in E.resultados if not r["ok"]]
    print(f"\n{len(E.resultados) - len(fallas)} de {len(E.resultados)} casos correctos")
    if args.salida:
        (args.salida / "resultados_manual.json").write_text(json.dumps(E.resultados, ensure_ascii=False, indent=1, default=str), encoding="utf-8")
    return 1 if fallas else 0


if __name__ == "__main__":
    sys.exit(main())
