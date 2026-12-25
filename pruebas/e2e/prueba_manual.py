# -*- coding: utf-8 -*-
"""Prueba del manual por casos (manual.html), en la demostración y con el servidor local.

  contenido   manual.html sale de manual/casos.json; el árbol, los topes de texto y la redacción; tablas y definiciones iguales a las de src/
  pagina      cada pregunta y cada caso, en siete anchos y en claro y oscuro: errores, imágenes, desborde, contraste, naranja y líneas
  camino      elegir, regresar, liga directa, teclado, capturas, tema, sin guiones y con movimiento; la placa mide lo mismo en siete anchos
  nombres     cada botón, campo o aviso citado existe en la demostración con ese texto
  historia    la historia de los ejemplos, hecha paso a paso y en sus fechas: lo que el manual dice que cambia es lo que la pantalla enseña
  archivo     impresión y archivo único para compartir: completos, sin red y sin errores

  python -X utf8 pruebas/e2e/prueba_manual.py --salida <carpeta> [--parte contenido pagina camino nombres historia archivo]

Cada parte es independiente: se pueden correr por separado y a la vez, cada una con su propio servidor y su propio navegador.
"""
import argparse
import datetime as dt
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
import manual_construir as B  # noqa: E402
import prueba_e2e as E  # noqa: E402
from servidor_local import ServidorLocal  # noqa: E402

caso = E.caso
MANUAL = RAIZ / "manual.html"
D = json.loads((RAIZ / "manual" / "casos.json").read_text(encoding="utf-8"))
CASOS = {c["id"]: c for c in D["casos"]}
MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"]


# ---------- Contenido ----------
VENTA = r"\b(simplemente|fácilmente|potente|robust[oa]|intuitiv[oa]|innovador[a]?|de forma sencilla|sin esfuerzo|optimiza[r]?|potencia[r]?|revolucion\w*|eficientemente)\b"
ABREVIATURA = r"\b(etc|ej|p\. ej|aprox|tel|núm|no\.|art|pág|dpto|admin|info|config|KPI|CRM|USD|MXN|PDF|SLA|UAT|API|SP)\b\.?"


def contenido(nav, url, salida):
    try:
        nuevo = B.armar(D); faltas = ""
    except B.Falta as f:
        nuevo, faltas = "", str(f)
    caso("MA01", "El contenido no tiene faltas: el árbol llega a todos los casos y ninguna liga ni captura queda suelta", "", faltas)
    caso("MA02", "manual.html es el que sale de manual/casos.json", True, MANUAL.read_text(encoding="utf-8") == nuevo)
    fuera = [f"{c['id']}: {k} {len(c.get(k) or [])}" for c in D["casos"] for k, a, b in (("aplica", 1, 3), ("no_aplica", 0, 3), ("pasos", 2, 6), ("sigue", 1, 3)) if not a <= len(c.get(k) or []) <= b]
    caso("MA03", f"Los {len(CASOS)} casos tienen la misma anatomía: de 1 a 3 situaciones, hasta 3 desvíos, de 2 a 6 pasos y de 1 a 3 salidas", [], fuera)
    caso("MA11", "En manual/ están las capturas que el manual usa y ninguna más; cada una tiene su escena para volver a tomarla", ([], []), (sorted({p.name for p in (RAIZ / "manual").glob("*.webp")} ^ {c["archivo"] for c in D["capturas"].values()}), sorted(set(D["capturas"]) - {n for n, e in M.ESCENAS.items() if e["imagen"]})))
    largos = [f"{c['id']}: {v}" for c in D["casos"] for x in c["ejemplo"].get("cambia", []) for v in (x["antes"], x["ahora"]) if len(B.plano(str(v))) > 28]
    caso("MA04", "Cada valor de «Antes» y «Ahora» mide 28 caracteres o menos", [], largos)
    todo = [B.plano(t) for t in B.textos({k: v for k, v in D.items() if k not in ("capturas", "faltan")})] + [c["alt"] + " " + c.get("pie", "") for c in D["capturas"].values()]
    buscables = {t for c in D["casos"] for t in c.get("busca", [])}
    caso("MA05", "Sin frases de venta ni abreviaturas", [], sorted({m[0] for t in todo if t not in buscables for m in [*re.finditer(VENTA, t, re.I), *re.finditer(ABREVIATURA + r"(?! \()", t)]}))   # vale si a continuación, entre paréntesis, dice qué significa
    # La política del manual no permite leer otros archivos: los módulos se cargan en la página del sistema
    ctx = nav.new_context(); pg = ctx.new_page(); pg.goto(url + "index.html"); E.esperar_listo(pg)
    r = pg.evaluate("""async roles => { const M = await import('./src/modelo.js'), { VERSION } = await import('./src/version.js');
      return { version: VERSION, cifras: Object.fromEntries(Object.values(M.CIFRAS).map(c => [c.titulo, c.definicion])), reglas: M.REGLAS_SEMAFORO, permisos: roles.map(r => M.permisosInterfaz([r])),
        etapas: sistemaComercialDemo.exportarListas().CatalogoEtapas.map(e => [e.campos.Title, M.camposExigidosPorEtapa(e.campos.Title), e.campos.Probabilidad]) }; }""", D["permisos"]["columnas"][1:])
    ctx.close()
    caso("MA06", "La versión del sistema que dice el manual es la vigente", r["version"], re.search(r'id="versionSistema">([^<]+)<', MANUAL.read_text(encoding="utf-8"))[1])
    caso("MA07", "Las seis cifras se definen como en src/modelo.js, palabra por palabra", r["cifras"], {p["palabra"]: p["significado"] for p in D["palabras"] if p.get("grupo") == "cifras"})
    visibles = {c["interno"]: c["visible"] for l in json.loads((RAIZ / "esquema" / "listas.json").read_text(encoding="utf-8"))["listas"] if l["nombre"] == "Oportunidades" for c in l["columnas"]}

    def juntar(campos):
        n = [visibles[c] for c in campos]
        return n[0] if len(n) == 1 else ", ".join(n[:-1]) + " y " + n[-1]
    caso("MA08", "Las etapas y lo que exige cada una son las del sistema, en su orden", [[n, juntar(c)] for n, c, _ in r["etapas"]], CASOS["avanzo"]["tabla"]["filas"])
    clave = {"Ver los contactos": "verContactos", "Registrar y corregir": "capturar", "Descargar": "descargar", "Cambiar los catálogos": "administrar"}
    tabla = {f[0]: f[1:] for f in D["permisos"]["filas"]}
    espera = {f: ["Sí" if p[k] else "No" for p in r["permisos"]] for f in tabla for t, k in clave.items() if f.startswith(t)}
    caso("MA09", "Los permisos de cada rol son los del sistema; ver, imprimir y reportar son de todos", (espera | {f: ["Sí"] * 3 for f in tabla if f not in espera}, 4), (tabla, len(espera)))
    colores = {f[0]: f[1] for f in CASOS["descuidadas"]["tabla"]["filas"]}
    dias = lambda t: re.findall(r"\d+", t)
    caso("MA10", "Los días de cada color del semáforo son los del sistema", {k: dias(r["reglas"][k]) for k in ("Verde", "Amarillo", "Rojo")}, {k: dias(colores[k]) for k in ("Verde", "Amarillo", "Rojo")})


# ---------- Página ----------
JS_CARGAR = """async () => { for (const i of document.querySelectorAll('.vista:not([hidden]) img, header img')) { i.loading = 'eager'; if (!i.complete) await new Promise(r => { i.onload = i.onerror = r; }); await i.decode().catch(() => {}); } await document.fonts.ready; }"""
JS_IMAGENES = """() => [...document.querySelectorAll('.vista:not([hidden]) img, header img')].filter(i => !i.naturalWidth || !(i.alt || '').trim() || !i.getAttribute('width') || !i.getAttribute('height')
  || Math.abs(i.getAttribute('width') / i.getAttribute('height') - i.naturalWidth / i.naturalHeight) > .03 * i.naturalWidth / i.naturalHeight).map(i => (i.getAttribute('src') || '').slice(0, 60))"""
JS_DESBORDE = """() => { const w = document.documentElement.clientWidth, malos = document.documentElement.scrollWidth > w ? ['la página mide ' + document.documentElement.scrollWidth] : [];
  for (const e of document.querySelectorAll('main *, header *, nav *, footer *')) { if (e.closest('svg, thead') || !e.checkVisibility()) continue; const r = e.getBoundingClientRect(); if (r.width > 1 && (r.right > w + 1 || r.left < -1)) malos.push(e.tagName + ' «' + e.textContent.trim().slice(0, 30) + '» ' + Math.round(r.right));
    else if (e.children.length === 0 && e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflowX !== 'visible') malos.push('cortado: ' + e.textContent.trim().slice(0, 30)); }
  return malos.slice(0, 6); }"""
JS_LIGAS = """() => { const ids = [...document.querySelectorAll('[id]')].map(e => e.id);
  return { rotas: [...new Set([...document.querySelectorAll('a[href^="#"]')].map(a => a.getAttribute('href')).filter(h => !document.getElementById(h.slice(1))))], repetidos: ids.filter((x, i) => ids.indexOf(x) !== i),
    fuera: [...new Set([...document.querySelectorAll('a[href]:not([href^="#"]):not(.captura)')].map(a => a.getAttribute('href')))] }; }"""
# Contraste de cada texto visible con su fondo opaco más cercano (WCAG 2.2: 4.5 a 1). El plano va detrás del pie y de la pregunta sin ser su ancestro: se busca el elemento que está debajo
JS_CONTRASTE = """() => { const c = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const rgba = t => { c.clearRect(0, 0, 1, 1); c.fillStyle = t; c.fillRect(0, 0, 1, 1); return [...c.getImageData(0, 0, 1, 1).data]; };
  const luz = p => p.slice(0, 3).map(v => (v /= 255) <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4).reduce((s, v, i) => s + v * [.2126, .7152, .0722][i], 0);
  const naranja = rgba(getComputedStyle(document.documentElement).getPropertyValue('--naranja')).join(), malos = new Set(), y0 = scrollY;
  for (const e of document.querySelectorAll('body *')) {
    if (![...e.childNodes].some(n => n.nodeType === 3 && n.data.trim()) || !e.checkVisibility({ visibilityProperty: true }) || e.closest('.saltar, svg')) continue;
    let r = e.getBoundingClientRect(); if (r.width < 2) continue;
    if (r.top < 0 || r.bottom > innerHeight) { e.scrollIntoView({ block: 'center' }); r = e.getBoundingClientRect(); }
    const pila = document.elementsFromPoint(r.left + r.width / 2, r.top + r.height / 2), desde = Math.max(0, pila.indexOf(e)); let fondo = [255, 255, 255, 255];
    for (const x of pila.slice(desde)) { const f = rgba(getComputedStyle(x).backgroundColor), a = getComputedStyle(x, '::after'), b = getComputedStyle(x, '::before'); if (f[3] === 255) { fondo = f; break; } if (x.matches('.ejemplo')) { fondo = [a, b].map(s => rgba(s.backgroundColor)).find(p => p[3] === 255) || fondo; break; } }
    const texto = rgba(getComputedStyle(e).color), a = luz(texto), b = luz(fondo), k = (Math.max(a, b) + .05) / (Math.min(a, b) + .05);
    if (k < 4.5) malos.add(`${e.tagName}.${e.className} «${e.textContent.trim().slice(0, 24)}» ${k.toFixed(2)}`);
    if (texto.join() === naranja) malos.add(`texto naranja: ${e.textContent.trim().slice(0, 30)}`);
  } scrollTo(0, y0); return [...malos].slice(0, 8); }"""
JS_OBJETIVOS = """() => [...document.querySelectorAll('.boton, .placa')].filter(e => e.checkVisibility()).map(e => [e.textContent.trim(), e.getBoundingClientRect(), e.matches('.placa') ? 48 : 32]).filter(([, r, m]) => r.height < m - .5 || r.width < 44).map(([t, r]) => `${t} ${Math.round(r.width)}x${Math.round(r.height)}`)"""
# Una sola señal naranja por vista y donde se decide. Se cuentan las formas dibujadas y el nodo
JS_NARANJA = """() => { const o = getComputedStyle(document.documentElement).getPropertyValue('--naranja').trim().toLowerCase(), v = document.querySelector('.vista:not([hidden])'), nodo = document.querySelector('#nodo');
  return [...v.querySelectorAll('svg *')].filter(e => [e.getAttribute('fill'), e.getAttribute('stroke')].some(x => (x || '').toLowerCase() === o)).length + (nodo && nodo.checkVisibility() && nodo.getBoundingClientRect().width ? 1 : 0); }"""
# En una pregunta, de cada respuesta sale una línea que termina en su orilla derecha; ninguna línea cruza un texto
JS_LINEAS = """() => { const v = document.querySelector('.vista:not([hidden])'), svg = v.querySelector('.lineas'), o = svg.getBoundingClientRect(), malos = [];
  const trazos = [...svg.querySelectorAll('path')].map(p => { const n = p.getTotalLength(), en = t => { const q = p.getPointAtLength(t); return [q.x + o.left, q.y + o.top]; }; return { n, en, ini: en(0), fin: en(n) }; });
  const cerca = (a, b) => Math.abs(a[0] - b[0]) < 2 && Math.abs(a[1] - b[1]) < 2;
  const placas = [...v.querySelectorAll(v.matches('.decision') ? '.placa' : '.bifurca .placa, .sigue .placa')];
  for (const p of placas) { const r = p.getBoundingClientRect(); if (!trazos.some(t => cerca(t.fin, [r.right, r.bottom]) && cerca(t.en(t.n - r.width), [r.left, r.bottom]))) malos.push('sin línea: ' + p.textContent); }
  if (v.matches('.decision') && placas.length > 6) malos.push('más de seis respuestas');
  if (innerWidth >= 1100) { const u = [...document.querySelector('.plano').children].filter(e => e.checkVisibility() && !e.matches('svg')).at(-1).getBoundingClientRect().bottom, pie = document.querySelector('.pie').getBoundingClientRect().top; if (u > pie) malos.push(`el camino llega al pie: ${Math.round(u - pie)}`); }
  if (v.matches('.decision')) { const n = document.querySelector('#nodo').getBoundingClientRect(), c = [n.left + n.width / 2, n.top + n.height / 2]; if (trazos.filter(t => cerca(t.ini, c)).length < (innerWidth < 1100 ? 1 : placas.length)) malos.push('no sale del nodo'); }
  const textos = [...v.querySelectorAll('.placa, li span, h2, h3, p, li')].flatMap(e => [...e.childNodes].filter(n => n.nodeType === 3 && n.data.trim()).flatMap(n => { const g = document.createRange(); g.selectNodeContents(n); return [...g.getClientRects()].map(r => [r, e]); }));
  for (const t of trazos) for (let k = 0; k <= t.n; k += 6) { const [x, y] = t.en(k), c = textos.find(([r]) => x > r.left + 1 && x < r.right - 1 && y > r.top + 6 && y < r.bottom - 5); if (c) { malos.push('cruza: ' + c[1].textContent.trim().slice(0, 30)); break; } }
  return [...new Set(malos)].slice(0, 5); }"""


def abrir_manual(nav, direccion, ancho=1366, alto=768, tema="light", movimiento="reduce", **mas):
    ctx = nav.new_context(viewport={"width": ancho, "height": alto}, color_scheme=tema, reduced_motion=movimiento, locale="es-MX", **mas)
    pg, consola, peticiones, sitio = ctx.new_page(), [], [], direccion.split("manual.html")[0]
    pg.on("console", lambda m: consola.append(m.text[:300]) if m.type in ("error", "warning") else None)
    pg.on("pageerror", lambda e: consola.append(str(e)[:300]))
    pg.on("requestfailed", lambda r: consola.append(f"No cargó {r.url[:120]}"))
    pg.on("request", lambda r: peticiones.append(r.url) if not r.url.startswith((sitio, "data:")) else None)
    pg.goto(direccion)
    return ctx, pg, consola, peticiones


def quieto(pg):
    pg.wait_for_function("() => !document.documentElement.classList.contains('viaje') && !document.documentElement.matches(':active-view-transition') && !document.getAnimations().some(a => a.playState === 'running')")


def a_vista(pg, v):
    if pg.evaluate("v => document.querySelector('.vista:not([hidden])').id !== v", v):
        pg.evaluate("v => { location.hash = '#' + v; }", v)
        pg.wait_for_function("v => document.querySelector('.vista:not([hidden])')?.id === v", arg=v)
    quieto(pg)


def pagina(nav, url, salida):
    html = MANUAL.read_text(encoding="utf-8")
    vistas = re.findall(r'<(?:section|article) class="vista ([a-z]+)" id="([^"]+)"', html)
    for ancho, alto, temas in ((1366, 768, "claro oscuro"), (390, 844, "claro oscuro"), (360, 740, "claro"), (768, 1024, "oscuro"), (1100, 700, "claro"), (1600, 900, "oscuro"), (1920, 1080, "claro")):
        for nombre in temas.split():
            tema = {"claro": "light", "oscuro": "dark"}[nombre]
            ctx, pg, consola, peticiones = abrir_manual(nav, url + "manual.html", ancho, alto, tema)
            malos = {k: {} for k in ("imagenes", "desborde", "contraste", "objetivos", "naranja", "lineas", "una")}
            for clase, v in vistas:
                a_vista(pg, v); pg.evaluate(JS_CARGAR); quieto(pg)
                una = pg.evaluate("() => [document.querySelectorAll('.vista:not([hidden])').length, scrollY]")
                medidas = {"imagenes": pg.evaluate(JS_IMAGENES), "desborde": pg.evaluate(JS_DESBORDE), "objetivos": pg.evaluate(JS_OBJETIVOS), "lineas": pg.evaluate(JS_LINEAS), "contraste": pg.evaluate(JS_CONTRASTE)}
                n = pg.evaluate(JS_NARANJA); medidas["naranja"] = [] if n == (0 if clase == "consulta" else 1) else [n]
                medidas["una"] = [] if una == [1, 0] else una
                for k, m in medidas.items():
                    if m:
                        malos[k][v] = m
                if salida and ancho in (1366, 390) and (nombre == "claro" or v in ("inicio", "rama-prospecto", "propuesta", "descuidadas", "consulta")):
                    pg.screenshot(path=str(salida / f"{ancho}_{nombre}_{v}.png"), full_page=True)
            donde = f"en las {len(vistas)} vistas ({ancho} píxeles, {nombre})"; s = f"{ancho}-{nombre}"
            caso(f"MB01-{s}", f"Sin errores de consola ni peticiones fuera del sitio {donde}", ([], []), (consola, peticiones))
            caso(f"MB02-{s}", f"Se ve una sola vista y empieza arriba {donde}", {}, malos["una"])
            caso(f"MB03-{s}", f"Las imágenes cargan, con texto alternativo y su tamaño declarado {donde}", {}, malos["imagenes"])
            caso(f"MB04-{s}", f"Nada se sale de la página ni queda cortado {donde}", {}, malos["desborde"])
            caso(f"MB05-{s}", f"Textos con contraste de 4.5 a 1 o más, y ninguno en naranja {donde}", {}, malos["contraste"])
            caso(f"MB06-{s}", f"Respuestas de 48 píxeles de alto o más y botones de 32 o más {donde}", {}, malos["objetivos"])
            caso(f"MB07-{s}", f"Una sola señal naranja donde se decide, y ninguna en la consulta {donde}", {}, malos["naranja"])
            caso(f"MB08-{s}", f"Cada respuesta tiene su línea, completa, y ninguna línea cruza un texto {donde}", {}, malos["lineas"])
            if s == "1366-claro":
                l = pg.evaluate(JS_LIGAS)
                caso("MB09", "Las ligas internas llegan, no hay identificadores repetidos y la única hacia afuera es la del sistema", ([], [], ["index.html"]), (l["rotas"], l["repetidos"], l["fuera"]))
            ctx.close()


# ---------- Camino ----------
JS_MEDIDA = "e => { const r = e.getBoundingClientRect(), g = document.createRange(); g.selectNodeContents(e); return [Math.round(r.width * 2) / 2, Math.round(r.height * 2) / 2, g.getClientRects().length]; }"   # ancho, alto y renglones
VISTA = "() => document.querySelector('.vista:not([hidden])').id"


def camino(nav, url, salida):
    # Cada respuesta de cada pregunta, en los siete anchos: lleva a donde dice, mide lo mismo en la lista y en el camino, y al regresar recibe el foco
    preguntas = re.findall(r'<section class="vista decision" id="([^"]+)"', MANUAL.read_text(encoding="utf-8"))
    for ancho in (360, 390, 768, 1100, 1366, 1600, 1920):
        ctx, pg, consola, _ = abrir_manual(nav, url + "manual.html", ancho, 844)
        malas, n = [], 0
        for v in preguntas:
            a_vista(pg, v)
            for i in range(pg.locator(f"#{v} .placa").count()):
                p = pg.locator(f"#{v} .placa").nth(i); texto, destino = p.inner_text(), p.get_attribute("href")[1:]; antes = p.evaluate(JS_MEDIDA); n += 1
                p.click(); pg.wait_for_function("v => document.querySelector('.vista:not([hidden])').id === v", arg=destino); quieto(pg)
                ultima = pg.locator(".camino .ultimo .placa"); suya = [ultima.inner_text(), ultima.evaluate(JS_MEDIDA)]
                foco = pg.evaluate("() => document.activeElement.matches('#pregunta, .titulo') && document.activeElement.textContent.length > 0 && document.title.startsWith(document.activeElement.textContent)")
                pg.click("#btnRegresar"); pg.wait_for_function("v => document.querySelector('.vista:not([hidden])').id === v", arg=v); quieto(pg)
                vuelve = pg.evaluate("() => document.activeElement.getAttribute('href')") == f"#{destino}"
                if suya != [texto, antes] or not foco or not vuelve:
                    malas.append([v, texto, antes, suya, foco, vuelve])
        caso(f"MC01-{ancho}", f"Las {n} respuestas llevan a su vista, pasan al camino con el mismo tamaño y al regresar reciben el foco ({ancho} píxeles)", ([], []), (malas[:5], consola))
        ctx.close()
    ctx, pg, consola, _ = abrir_manual(nav, url + "manual.html")
    malas, n = [], 0
    for c in CASOS:
        for i in range(pg.locator(f"#{c} .placa").count()):
            a_vista(pg, c); p = pg.locator(f"#{c} .placa").nth(i); destino = p.get_attribute("href")[1:]; p.scroll_into_view_if_needed(); antes = p.evaluate(JS_MEDIDA); n += 1
            p.click(); quieto(pg)
            r = pg.evaluate("() => { const u = document.querySelector('.camino .ultimo .placa'); return [document.querySelector('.vista:not([hidden])').id, document.querySelector('.camino .ultimo small')?.textContent || '', location.hash.slice(1)]; }")
            esperado = destino if destino in CASOS else "consulta"
            if r[0] != esperado or r[2] != destino or (destino in CASOS and (r[1] not in ("No era ese caso", "Y ahora") or pg.locator(".camino .ultimo .placa").evaluate(JS_MEDIDA) != antes)):
                malas.append([c, destino, r])
    caso("MC02", f"Las {n} salidas de los casos llevan al caso que dicen, y el camino cuenta cómo se llegó", ([], []), (malas[:5], consola))
    # Camino completo, dirección propia, «Atrás» y recarga
    pg.goto(url + "manual.html"); quieto(pg)
    for t in ("Pasó algo con un prospecto o un cliente", "La oportunidad se movió", "Enviamos la propuesta o ya la negociamos"):
        pg.locator(".vista:not([hidden]) .placa", has_text=t).first.click(); quieto(pg)
    tramos = lambda: pg.eval_on_selector_all(".camino a", "as => as.map(a => a.textContent)")
    recorrido = ["Pasó algo con un prospecto o un cliente", "La oportunidad se movió", "Enviamos la propuesta o ya la negociamos"]; uno = [pg.evaluate(VISTA), tramos()]
    pg.reload(); quieto(pg); dos = [pg.evaluate(VISTA), tramos()]
    pg.go_back(); pg.wait_for_function("() => document.querySelector('.vista:not([hidden])').id !== 'propuesta'"); quieto(pg); tres = tramos()
    pg.go_forward(); pg.wait_for_function("() => document.querySelector('.vista:not([hidden])').id === 'propuesta'"); quieto(pg)
    pg.locator(".camino a").first.click(); pg.wait_for_function("() => document.querySelector('.vista:not([hidden])').id === 'inicio'"); quieto(pg)
    caso("MC03", "El camino guarda lo que se eligió: aguanta recargar, «Atrás» quita un paso y pulsar el primero regresa a la entrada", (["propuesta", recorrido], ["propuesta", recorrido], recorrido[:2], ["inicio", []]), (uno, dos, tres, [pg.evaluate(VISTA), tramos()]))
    ctx.close()
    ctx, pg, _, _ = abrir_manual(nav, url + "manual.html#que-vence"); quieto(pg)
    directa = [pg.evaluate(VISTA), pg.eval_on_selector_all(".camino a", "as => as.length"), pg.is_visible("#btnRegresar")]
    pg.click("#btnRegresar"); pg.wait_for_function("() => document.querySelector('.vista:not([hidden])').id === 'rama-contrato'"); quieto(pg)
    pg.goto("about:blank"); pg.goto(url + "manual.html#permisos"); quieto(pg); consulta = [pg.evaluate(VISTA), pg.eval_on_selector("#permisos", "e => { const y = e.getBoundingClientRect().top; return y > -40 && y < innerHeight - 100; }")]
    pg.goto("about:blank"); pg.goto(url + "manual.html#no-existe"); quieto(pg)
    caso("MC04", "Una liga directa abre su caso con su camino, «Regresar» sube a su pregunta, la consulta abre en su parte y una liga que no existe lleva a la entrada", (["que-vence", 2, True], ["consulta", True], "inicio"), (directa, consulta, pg.evaluate(VISTA)))
    # La búsqueda del navegador: el texto de un caso cerrado se encuentra y lo abre (se simula el aviso que manda el navegador)
    ocultas = pg.evaluate("() => [...document.querySelectorAll('.vista[hidden]')].every(v => v.getAttribute('hidden') === 'until-found' && v.getAttribute('aria-hidden') === 'true') && !document.querySelector('.vista:not([hidden])[aria-hidden]')")
    pg.evaluate("() => document.getElementById('renovado').dispatchEvent(new Event('beforematch', { bubbles: true }))"); quieto(pg)
    caso("MC05", "Los casos cerrados se pueden encontrar con la búsqueda del navegador, que los abre, y un lector de pantalla no los lee", (True, "renovado"), (ocultas, pg.evaluate(VISTA)))
    # Con la página ya abierta, otra dirección (una liga pegada en la barra) lleva a su caso o a su parte, y «Atrás» la deshace de una vez
    pg.goto("about:blank"); pg.goto(url + "manual.html"); quieto(pg); a_vista(pg, "propuesta"); pg.wait_for_timeout(200); va = pg.evaluate(VISTA); pg.go_back(); pg.wait_for_timeout(400); quieto(pg); regresa = pg.evaluate("() => [document.querySelector('.vista:not([hidden])').id, location.hash]")
    pg.evaluate("() => { location.hash = '#permisos'; }"); pg.wait_for_timeout(400); quieto(pg)
    caso("MC14", "Con la página abierta, cambiar la dirección lleva a su caso o a su parte de la consulta, y «Atrás» la deshace de una vez", ("propuesta", ["inicio", ""], True), (va, regresa, pg.eval_on_selector("#permisos", "e => { const y = e.getBoundingClientRect().top; return y > -40 && y < innerHeight - 100; }")))
    # Teclado
    pg.goto(url + "manual.html#inicio"); pg.reload(); quieto(pg); pg.keyboard.press("Tab"); salto = pg.evaluate("() => document.activeElement.className")
    pg.locator("#inicio .placa").nth(3).focus(); pg.keyboard.press("Enter"); quieto(pg); pg.keyboard.press("Tab")
    anillo = pg.evaluate("() => { const e = document.activeElement, s = getComputedStyle(e); return [e.className, s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) >= 2]; }")
    caso("MC06", "Con el teclado: la primera parada salta al contenido, «Intro» elige y la siguiente es la primera respuesta, con anillo visible", ("saltar", "rama-contrato", ["placa", True]), (salto, pg.evaluate(VISTA), anillo))
    # Tema
    pg.goto(url + "manual.html"); quieto(pg); pg.click("#btnTema"); quieto(pg)
    tema = pg.evaluate("() => [document.documentElement.dataset.bsTheme, localStorage.getItem('sistemaComercialERA.tema'), document.querySelector('#btnTema').textContent]"); pg.reload()
    caso("MC07", "El botón del tema lo cambia y se recuerda, con la misma preferencia que el sistema", (["dark", "dark", "Tema claro"], "dark"), (tema, pg.evaluate("() => document.documentElement.dataset.bsTheme")))
    pg.goto(url + "index.html"); E.esperar_listo(pg)
    caso("MC08", "El sistema abre el manual desde el pie del menú", ["manual.html", "_blank", "Manual de uso"], pg.eval_on_selector("#ligaManual", "a => [a.getAttribute('href'), a.target, a.textContent.trim()]"))
    ctx.close()
    # Capturas: la lupa aparece con el cursor y el clic abre la imagen completa; se cierra con el botón, con Escape y con «Atrás»
    for ancho in (1366, 390):
        ctx, pg, consola, _ = abrir_manual(nav, url + "manual.html#cifra", ancho, 844); quieto(pg); a = pg.locator("#cifra .captura").first
        a.scroll_into_view_if_needed(); a.hover(); pg.wait_for_timeout(350); lupa = pg.locator("#cifra .captura .lupa.visible").count()
        r = []
        for cerrar in (lambda: pg.click("#btnCerrar"), lambda: pg.keyboard.press("Escape")):
            a.click(); pg.wait_for_selector("#visor[open]"); quieto(pg)
            r.append(pg.evaluate("() => { const i = document.querySelector('#visor img'), g = i.getBoundingClientRect(); return [i.naturalWidth > 0, innerWidth < 1100 || (g.right <= innerWidth && g.bottom <= innerHeight && g.left >= 0 && g.top >= 0)]; }"))
            cerrar(); pg.wait_for_selector("#visor:not([open])", state="attached"); quieto(pg); r.append(pg.evaluate("() => document.activeElement.matches('.captura')"))
        caso(f"MC09-{ancho}", f"La captura se abre completa, se cierra con el botón o con Escape y el foco regresa a ella ({ancho} píxeles)", ([[True, True], True] * 2, []), (r, consola))
        if ancho > 1100:
            caso("MC10", "La lupa aparece al pasar el cursor", 1, lupa)
        ctx.close()
    # Movimiento: el viaje empieza, termina y no deja nada a medias; un doble clic avanza una sola pregunta
    ctx, pg, consola, _ = abrir_manual(nav, url + "manual.html", movimiento="no-preference"); quieto(pg)
    pg.evaluate("() => { window.__t = null; const p = document.querySelector('#inicio .placa:nth-of-type(1)'); new MutationObserver(() => { const v = document.documentElement.classList.contains('viaje'); if (v && !window.__t) window.__t = [performance.now()]; if (!v && window.__t && window.__t.length === 1) window.__t.push(performance.now()); }).observe(document.documentElement, { attributes: true }); }")
    pg.locator("#inicio .placa").nth(2).dblclick(); pg.wait_for_function("() => window.__t && window.__t.length === 2"); quieto(pg)
    t = pg.evaluate("() => window.__t[1] - window.__t[0]"); limpio = pg.evaluate("() => document.querySelectorAll('.sale, .llega, .sale-pregunta, .llega-pregunta').length")
    caso("MC11", "Con movimiento, elegir tarda menos de un segundo, no deja nada a medias y un doble clic avanza una sola pregunta", (True, 0, "rama-prospecto", []), (t < 1000, limpio, pg.evaluate(VISTA), consola))
    ctx.close()
    # Sin guiones
    ctx, pg, _, _ = abrir_manual(nav, url + "manual.html", java_script_enabled=False)
    visibles = pg.locator(".vista").evaluate_all("vs => vs.filter(v => v.checkVisibility() && v.getBoundingClientRect().height > 40).length")
    caso("MC12", "Sin guiones, la página enseña todas las preguntas y todos los casos, y no deja botones que no hacen nada", (pg.locator(".vista").count(), 0), (visibles, pg.locator("button:visible").count()))
    ctx.close()
    ctx = nav.new_context(viewport={"width": 1366, "height": 768}); pg = ctx.new_page(); pg.route("**/manual/manual.js", lambda r: r.abort()); pg.goto(url + "manual.html"); pg.wait_for_function("() => document.documentElement.classList.contains('sin-js')")
    caso("MC13", "Si el programa no llega, la página enseña todo, en lugar de quedar en blanco", pg.locator(".vista").count(), pg.locator(".vista").evaluate_all("vs => vs.filter(v => v.checkVisibility() && v.getBoundingClientRect().height > 40).length"))
    ctx.close()


# ---------- Nombres ----------
# Todo texto que la persona puede leer en ese momento: contenido, nombre accesible, ayuda del campo y opciones de las listas
JS_TEXTOS = """() => { const n = t => (t || '').replace(/[\\s\\u00a0]+/g, ' ').replace(/ ?\\*$/, '').trim(), s = new Set();
  for (const e of document.querySelectorAll('body *')) {
    if (e.tagName !== 'OPTION' && !e.checkVisibility({ visibilityProperty: true })) continue;
    for (const v of [e.getAttribute('aria-label'), e.getAttribute('placeholder'), e.getAttribute('title')]) if (v) s.add(n(v));
    const t = n(e.textContent); if (t && t.length <= 160) s.add(t);
    for (const h of e.childNodes) if (h.nodeType === 3 && h.data.trim()) s.add(n(h.data));
  } return [...s]; }"""
# Lo que la demostración no enseña, porque depende de Microsoft o de una falla, se busca en el código que lo escribe
EN_CODIGO = {"Falta la aprobación del administrador", "Copiar mensaje para el administrador", "No se pudo iniciar sesión", "Tu cuenta no tiene acceso al sistema comercial", "Tu cuenta no tiene un rol en el sistema comercial", "Entrar con otra cuenta",
             "Cerrar sesión", "Volver a intentar", "No se pudieron actualizar los datos.", "No se guardó: el sistema no respondió.", "La fecha está incompleta o no existe.", "Escribe sólo el número, por ejemplo 35000.", "El correo necesita «@».", "Escribe una dirección que empiece con https://.",
             "El vencimiento no puede ser anterior al inicio del contrato.", "Es obligatorio.", "No está en la lista: elige una de las que aparecen o agrégala.", "Copiar el reporte"}


def citados():
    return sorted({n for t in B.textos({k: D[k] for k in ("ramas", "casos", "permisos", "palabras", "distingue")}) for n in re.findall(r"\*\*(.+?)\*\*", t)})


def nombres(nav, url, salida):
    vistos = {}
    for e in M.ESCENAS.values():
        try:
            _, pg, _ = M.abrir_escena(nav, url, e)
            for t in pg.evaluate(JS_TEXTOS):
                vistos.setdefault(t, e["nombre"])
        except Exception as falla:  # noqa: BLE001 - se reporta como caso y sigue con las demás
            caso(f"MD00-{e['nombre']}", "La escena de la captura se puede repetir", "", str(falla)[:300])
        finally:
            for c in nav.contexts:
                c.close()
    # Lo que no está en una captura: cada sección con el rol Registra, la ficha y la edición de un contrato, y los catálogos
    ctx = nav.new_context(viewport={"width": 1366, "height": 900}, reduced_motion="reduce"); pg = E.nueva_pagina(ctx, "nombres", registrar=False)
    pg.goto(url + "index.html"); E.esperar_listo(pg); E.como(pg, "demo-oid-registra")
    leer = lambda n: [vistos.setdefault(t, n) for t in pg.evaluate(JS_TEXTOS)]
    for v in E.VISTAS:
        E.ir(pg, v); leer(v)
    E.ir(pg, "cuentas"); pg.fill("#v-cuentas input", "Valle Alto"); E.reposo(pg, 400); leer("cuentas sin resultado")
    E.ir(pg, "renovaciones"); pg.locator("#ren .plazo").nth(1).click(); E.reposo(pg, 300); leer("un plazo")
    c = next(x for x in E.listas(pg)["Contratos"] if x["campos"]["EstadoContrato"] == "Vigente")
    abrir_ficha(pg, "Contratos", f"CT-{int(c['id']):03d}"); leer("ficha de contrato"); accion(pg, "Renovar"); leer("renovar"); abrir_ficha(pg, "Contratos", f"CT-{int(c['id']):03d}"); accion(pg, "Editar contrato"); pg.click("#btnRevisar"); E.reposo(pg, 300); leer("sin cambios")
    abrir_ficha(pg, "Cuentas", "CU-001"); leer("ficha de cuenta"); abrir_ficha(pg, "Cuentas", "CU-006"); leer("ficha por completar")
    con = {x["campos"].get("OportunidadOrigen") for x in E.listas(pg)["Contratos"]}; g = next(x for x in E.listas(pg)["Oportunidades"] if x["campos"]["Etapa"] == "Cerrado ganado" and int(x["id"]) not in con); abrir_ficha(pg, "Oportunidades", f"OP-{int(g['id']):03d}"); leer("ganada sin contrato")
    E.como(pg, "demo-oid-administra"); E.ir(pg, "registro"); M.tipo(pg, "Oportunidades"); M.elegir(pg, "Etapa", "Cerrado perdido"); E.reposo(pg, 200); leer("cerrado perdido")
    M.tipo(pg, "CatalogoServicios"); pg.wait_for_selector("#selCatalogo"); leer("servicios"); M.tipo(pg, "CatalogoEtapas"); pg.wait_for_selector("#selCatalogo"); pg.select_option("#selCatalogo", label="Identificado"); E.reposo(pg, 200)
    pg.fill("#f-PlazoDias", "45"); M.revisar(pg); leer("catálogo sin efecto")
    ctx.close()
    codigo = "\n".join(x.read_text(encoding="utf-8") for x in [RAIZ / "index.html", *(RAIZ / "src").rglob("*.js")])
    # Un aviso se cita por su primera frase, con o sin su punto: vale si la pantalla sigue con otra
    esta = lambda t: t in vistos or t + "." in vistos or t + ":" in vistos or (t.endswith(".") and any(v.startswith(t + " ") for v in vistos))
    lista = citados(); faltan = [t for t in lista if not esta(t)]
    caso("MD01", f"De los {len(lista)} nombres que cita el manual, los que no están en la demostración son los que dependen de Microsoft o de una falla", [], [t for t in faltan if t not in EN_CODIGO])
    caso("MD02", "Y esos están escritos igual en el código del sistema", [], [t for t in faltan if t in EN_CODIGO and t not in codigo])
    if salida:
        (salida / "manual_nombres.json").write_text(json.dumps({t: vistos.get(t) or ("en el código" if t in faltan else "") for t in lista}, ensure_ascii=False, indent=1), encoding="utf-8")


# ---------- Historia ----------
def abrir_ficha(pg, lista, identificador):
    if pg.locator("#drawer:not([hidden])").count():  # con una ficha abierta el velo tapa el menú
        E.cerrar_panel(pg)
    E.ir(pg, "registros"); pg.select_option("#selLista", lista); E.reposo(pg, 200); pg.fill("#buscaRegistros", identificador); E.reposo(pg, 300)
    pg.locator("#tabla tbody .casa-abre", has_text=identificador).first.click(); pg.wait_for_selector("#drawer:not([hidden])"); E.reposo(pg, 250)


def accion(pg, texto):
    pg.click(f"#drCuerpo button:has-text('{texto}')"); pg.wait_for_selector("#formRegistro"); E.reposo(pg, 250)


def guardar(pg):
    M.revisar(pg); pg.click("#btnConfirmar"); pg.wait_for_selector("#acuse, #errorFlujo", timeout=20000); E.esperar_listo(pg); E.reposo(pg, 250)
    return (re.search(r"[A-Z]{2}-\d{3}", pg.inner_text("#acuse")) or [""])[0] if pg.locator("#acuse").count() else ""


def iso(texto):
    m = re.fullmatch(r"(\d{1,2}) de (\w+) de (\d{4})", texto)
    return f"{m[3]}-{MESES.index(m[2]) + 1:02d}-{int(m[1]):02d}" if m else None


def llenar(pg, ident, sin=()):
    """Llena el formulario con los datos del ejemplo, buscando cada campo por el nombre que cita el manual. Lo que «ya viene» no se toca: se comprueba."""
    for x in CASOS[ident]["ejemplo"]["datos"]:
        nombre, (valor, *ya) = x["campo"], str(x["valor"]).split(": ", 1) if ": ya " in str(x["valor"]) or ": lo propone" in str(x["valor"]) else [str(x["valor"])]
        if nombre in sin:
            continue
        campo = pg.evaluate("n => { const l = [...document.querySelectorAll('#formRegistro label')].find(l => l.textContent.replace(/\\s*opcional\\s*$/, '').trim() === n); return l ? l.htmlFor || l.querySelector('input,select,textarea')?.id : null; }", nombre)
        if not campo:
            raise AssertionError(f"«{ident}»: el formulario no tiene el campo «{nombre}»")
        lista = pg.eval_on_selector(f"#{campo}", "e => e.tagName === 'SELECT'")
        if ya:
            puesto = pg.eval_on_selector(f"#{campo}", "e => e.tagName === 'SELECT' ? e.selectedOptions[0].textContent : e.value")
            caso(f"ME10-{ident}-{campo[2:]}", f"«{nombre}» ya viene puesto, como dice el ejemplo", valor if valor != "Tú" else "Registra de demostración", puesto)
        elif lista:
            pg.select_option(f"#{campo}", label="Registra de demostración" if valor == "Tú" else valor)
        else:
            pg.fill(f"#{campo}", iso(valor) or valor)
        E.reposo(pg, 80)


CIFRAS = {"Contratos activos": "activos", "Ingreso recurrente mensual": "recurrente", "Asegurado": "anualizada", "Oportunidades abiertas": "abiertas", "Puede entrar": "ponderado", "Pipeline ponderado": "ponderado"}
LISTAS = {"Cuentas", "Contactos", "Actividades"}


class Historia:
    """La pantalla leída con los nombres de «Qué cambia». Cada lectura sale de donde la persona la vería."""

    def __init__(self, pg):
        self.pg, self.op, self.medidos = pg, "OP-047", set()

    def cifra(self, clave):
        E.ir(self.pg, "tablero"); E.esperar_listo(self.pg)
        return E.kpi(self.pg, clave)

    def cuantos(self, lista, buscar=""):
        E.ir(self.pg, "registros"); self.pg.select_option("#selLista", lista); E.reposo(self.pg, 200); self.pg.fill("#buscaRegistros", buscar); E.reposo(self.pg, 350)
        return re.search(r"[\d,]+", self.pg.inner_text("#regConteo"))[0]

    def ficha(self, campo=None):
        abrir_ficha(self.pg, "Oportunidades", self.op)
        if campo:
            t = self.pg.evaluate("n => { const d = [...document.querySelectorAll('#drCuerpo dl.casa-ficha dt')].find(d => d.textContent.trim() === n); return d ? d.nextElementSibling.innerText : null; }", campo)
            falta = campo in (re.search(r"No capturado:.*", self.pg.inner_text("#drCuerpo")) or [""])[0]
            t = "Sin dato" if t is None and (falta or campo.startswith("Honorario")) else (re.search(r"unidades completas: ([\d,.]+)", t)[1].replace(",", "") if "unidades completas" in t else t.split("\n")[0].replace(" miles de dólares", ""))
        else:
            t = self.pg.eval_on_selector("#fichaSemaforo .casa-estado", "e => (e.querySelector('[aria-hidden]') || e).textContent.trim()")
        E.cerrar_panel(self.pg)
        return t

    def plazo(self):
        E.ir(self.pg, "renovaciones"); dentro = []
        for i in range(self.pg.locator("#ren .plazo").count()):
            b = self.pg.locator("#ren .plazo").nth(i); nombre = b.locator("span").first.inner_text()
            if b.is_disabled() or b.get_attribute("data-n") == "0":
                continue
            b.click(); E.reposo(self.pg, 250)
            if self.pg.locator("#renTabla", has_text="Seguros Valle Alto").count():
                dentro.append(nombre)
            self.pg.click("#btnTodosPlazos"); E.reposo(self.pg, 150)
        return ", ".join(dentro)

    def etapa(self, columna):
        """Renglón de «Propuesta enviada» en el embudo: cuántas dice su barra, o lo que dice la columna con ese título."""
        E.ir(self.pg, "oportunidades"); self.pg.click("#sub-embudo"); E.reposo(self.pg, 250)
        return self.pg.evaluate("""c => { const f = document.querySelector("#e-tabla tr[data-etapa='Propuesta enviada']"), k = [...document.querySelector('#e-tabla').tHead.rows[0].cells].findIndex(x => x.textContent.trim() === c); return (k > 0 ? f.cells[k] : f.querySelector('.barra-valor')).textContent.trim(); }""", columna)

    def completar(self, que):
        E.ir(self.pg, "tablero")
        return self.pg.get_attribute("#avisoCompletar", "data-n") if que.startswith("Registros") else re.search(r"\d+", self.pg.inner_text("#avisoCompletar [data-lista='Cuentas']"))[0]

    def sin_monto(self):
        """Las que la figura no puede dibujar porque no tienen monto; si la figura no carga, las cuenta la frase."""
        E.ir(self.pg, "tablero"); return re.search(r"\d+", self.pg.locator("#anio .casa-falta [data-clave='sin-monto'], [data-sin-monto]").first.inner_text())[0]

    def leer(self, ident, que):
        base = que.split(",")[0]
        if ident == "por-etapa":
            return self.etapa(base)
        if base == "Oportunidades sin monto":
            return self.sin_monto()
        if ident in ("buscar", "descargar") and base == "Registros en la tabla":
            return self.cuantos("Oportunidades", self.buscado)
        if base in CIFRAS:
            return self.cifra(CIFRAS[base])
        if base in LISTAS:
            return self.cuantos(base)
        if base == "Contactos de la cuenta":
            return self.cuantos("Contactos", "Seguros Valle Alto")
        if base == "Cuentas en la lista":
            E.ir(self.pg, "cuentas"); t = self.pg.inner_text("#v-cuentas"); return "0" if "Ninguna cuenta se llama" in t else re.search(r"([\d,]+) cuentas?", t)[1]
        if base == "Oportunidades que cumplen":
            E.ir(self.pg, "tablero"); return re.search(r"(\d+ de \d+) oportunidades", self.pg.text_content("#conteo"))[1]
        if base == "Filtros":
            E.ir(self.pg, "reporte"); return re.search(r"Filtros:?\s*(.+)", self.pg.inner_text("#v-reporte .rep-h"))[1].strip().rstrip(".")
        if base in ("Registros por completar", "Cuentas por completar"):
            return self.completar(base)
        if base == "Semáforo":
            return self.ficha()
        if base.startswith("Plazo"):
            return self.plazo()
        if base in ("Probabilidad de la etapa", "Honorario anualizado", "Honorario ponderado", "Honorario esperado de ERA"):
            return self.ficha(base)
        return None

    def foto(self, ident, sin=()):
        return {x["que"]: self.leer(ident, x["que"]) for x in CASOS[ident]["ejemplo"].get("cambia", []) if x["que"] not in sin}

    def cuadra(self, ident, antes, ahora):
        dice = {x["que"]: (x["antes"], x["ahora"]) for x in CASOS[ident]["ejemplo"]["cambia"]}
        self.medidos |= {(ident, q) for q in antes}
        caso(f"ME20-{ident}", f"«{CASOS[ident]['titulo']}»: lo que el ejemplo dice que cambia es lo que enseña la pantalla", {q: dice[q] for q in antes}, {q: (antes[q], ahora[q]) for q in antes})


# Renglones de «Qué cambia» que no son un número de la pantalla: la situación los explica y la parte «nombres» comprueba sus textos
SIN_MEDIR = {"entrar", "no-puedo-entrar", "sesion-cerrada", "reportar", "conflicto", "falta-un-boton", "cifra", "ubicarme:Sección", "en-rojo:Pantalla", "cambiar-servicio:Tipo de ingreso"}


def historia(nav, url, salida):
    ctx = nav.new_context(viewport={"width": 1366, "height": 900}, reduced_motion="reduce", locale="es-MX", timezone_id="America/Mexico_City"); M.preparar(ctx, False)
    hoy = lambda d: ctx.clock.set_fixed_time(dt.datetime.fromisoformat(f"{d}T10:00:00-06:00"))
    # El sistema toma el día al abrir la página, y recargar borra lo capturado en la demostración: aquí el día avanza sin recargar
    texto = (RAIZ / "src" / "app.js").read_text(encoding="utf-8"); fijo = "hoy: HOY, corte: HOY,"
    if texto.count(fijo) != 1:
        raise SystemExit("src/app.js ya no fija el día de corte como antes: revisa la historia del manual")
    ctx.route("**/src/app.js", lambda r: r.fulfill(body=texto.replace(fijo, "get hoy() { return Fm.dia(Fm.hoyIso()); }, get corte() { return this.hoy; }, set corte(dia) {},"), content_type="text/javascript; charset=utf-8"))
    hoy("2027-01-04"); pg = E.nueva_pagina(ctx, "historia"); inicio = url + "index.html?inactividad=100000000"
    pg.goto(inicio); E.esperar_listo(pg); E.como(pg, "demo-oid-registra"); h = Historia(pg)

    def dia(d):
        hoy(d); pg.evaluate("() => { document.body.dataset.listo = 'esperando'; }"); pg.click("#btnActualizar"); E.esperar_listo(pg); E.reposo(pg, 200)

    def filtro(valor):
        E.ir(pg, "tablero"); E.filtrar(pg, "relacion", label=valor); E.reposo(pg, 350); pg.keyboard.press("Escape"); E.reposo(pg, 150)

    # 4 de enero: consultas sobre los datos de la demostración
    h.buscado = ""
    antes = {k: h.foto(k, sin) for k, sin in (("telefono", ()), ("filtrar", ()), ("reporte", ()), ("descargar", ()))}
    filtro("Cliente"); direccion = pg.evaluate("() => location.hash")
    for k, a in antes.items():
        h.cuadra(k, a, h.foto(k))
    caso("ME01", "Los filtros siguen al cambiar de sección y quedan en la dirección", True, "Cliente" in direccion)
    E.ir(pg, "tablero"); E.quitar_filtros(pg); E.reposo(pg, 300); pg.keyboard.press("Escape")
    E.ir(pg, "cuentas"); a = h.foto("ubicarme", ("Sección",)); pg.fill("#v-cuentas input", "Valle Alto"); E.reposo(pg, 400); h.cuadra("ubicarme", a, h.foto("ubicarme", ("Sección",))); pg.fill("#v-cuentas input", ""); E.reposo(pg, 300)
    E.ir(pg, "tablero"); E.control_kpi(pg, "ponderado").click(); pg.wait_for_selector("#drawer:not([hidden])"); E.reposo(pg, 250); t = pg.inner_text("#drawer")
    caso("ME02", "La ficha de «Puede entrar» enseña lo que dice el ejemplo: 39 elementos, 21 con monto, y OP-036 primero, con 495", (True, True, "OP-036"), ("39 (21 con monto)" in t, re.search(r"\b495\b", t) is not None, re.search(r"OP-\d{3}", t)[0])); E.cerrar_panel(pg)
    # Completar un registro
    a = h.foto("completar"); E.ir(pg, "tablero"); pg.click("#avisoCompletar [data-lista='Cuentas']"); E.reposo(pg, 400); pg.locator("#tabla .casa-abre", has_text="CU-006").first.click(); pg.wait_for_selector("#drawer:not([hidden])"); E.reposo(pg, 200)
    nombre = pg.inner_text("#drawer"); accion(pg, "Completar"); llenar(pg, "completar"); guardar(pg); E.ir(pg, "registros")
    if pg.locator("#selCompletar").count():
        pg.select_option("#selCompletar", ""); E.reposo(pg, 200)
    h.cuadra("completar", a, h.foto("completar")); caso("ME03", "El registro del ejemplo es «Corredores Puerto Nuevo»", True, "Corredores Puerto Nuevo" in nombre)

    # La empresa, la persona y la oportunidad
    a = h.foto("empresa-nueva"); E.ir(pg, "cuentas"); pg.click("#v-cuentas button:has-text('Nueva cuenta')"); pg.wait_for_selector("#formRegistro"); E.reposo(pg, 200)
    llenar(pg, "empresa-nueva"); cu = guardar(pg); h.cuadra("empresa-nueva", a, h.foto("empresa-nueva"))
    E.ir(pg, "registro"); M.cuenta_nueva(pg, "Seguros Valle Alto"); guardar(pg)
    caso("ME04", "El sistema no acepta dos cuentas con el mismo nombre", (0, 1), (pg.locator("#acuse").count(), pg.locator("#errorFlujo").count())); pg.locator("#btnVolverEditar, #btnVaciar").first.click(); E.reposo(pg, 200)
    if pg.locator("#btnVaciar").count():
        pg.click("#btnVaciar"); E.reposo(pg, 200)
    a = h.foto("persona-nueva"); abrir_ficha(pg, "Cuentas", cu); accion(pg, "Agregar contacto"); llenar(pg, "persona-nueva"); co = guardar(pg); h.cuadra("persona-nueva", a, h.foto("persona-nueva"))
    a = h.foto("oportunidad-nueva", ("Semáforo",)); abrir_ficha(pg, "Cuentas", cu); accion(pg, "Nueva oportunidad"); llenar(pg, "oportunidad-nueva"); aviso = pg.inner_text("#formCriterio"); h.op = op = guardar(pg)
    h.cuadra("oportunidad-nueva", a, h.foto("oportunidad-nueva", ("Semáforo",)))
    dice = next(x for x in CASOS["oportunidad-nueva"]["ejemplo"]["cambia"] if x["que"] == "Semáforo"); h.medidos.add(("oportunidad-nueva", "Semáforo"))
    caso("ME05", "La oportunidad nueva nace en verde y debajo de la etapa dice su probabilidad", (dice["ahora"], "5 % de probabilidad."), (h.ficha(), E.espacios(aviso)))
    h.buscado = ""; a = h.foto("buscar"); h.buscado = "Valle Alto"; h.cuadra("buscar", a, h.foto("buscar"))
    # 8 de enero: la llamada
    dia("2027-01-08"); a = h.foto("actividad"); abrir_ficha(pg, "Oportunidades", op); accion(pg, "Registrar actividad")
    puestas = pg.evaluate("() => ['Cuenta', 'Oportunidad', 'Fecha'].map(k => !!document.querySelector('#f-' + k).value)"); exige = E.exige(pg, "Contacto")
    llenar(pg, "actividad"); ac = guardar(pg); b = h.foto("actividad"); h.cuadra("actividad", a, b); h.cuadra("no-se-si-guardo", {"Actividades": a["Actividades"]}, {"Actividades": b["Actividades"]})
    caso("ME06", "«Registrar actividad» trae la cuenta, la oportunidad y la fecha, y el contacto es obligatorio", ([True] * 3, True), (puestas, exige))
    # 12 de enero: la reunión
    dia("2027-01-12"); a = h.foto("avanzo"); abrir_ficha(pg, "Oportunidades", op); accion(pg, "Cambiar de etapa"); llenar(pg, "avanzo"); guardar(pg); h.cuadra("avanzo", a, h.foto("avanzo"))
    # 22 de enero: la propuesta, primero con los campos que faltan
    dia("2027-01-22"); a, e, u = h.foto("propuesta"), h.foto("por-etapa"), h.foto("proximos-meses") if "proximos-meses" in CASOS else None; abrir_ficha(pg, "Oportunidades", op); accion(pg, "Cambiar de etapa"); M.elegir(pg, "Etapa", "Propuesta enviada"); pg.click("#btnRevisar"); E.reposo(pg, 300)
    rojos = lambda: str(pg.locator("#formRegistro [aria-invalid='true']").count()); r0 = rojos(); llenar(pg, "propuesta"); r1 = rojos()
    if r1 != "0":
        pg.click("#btnRevisar"); pg.wait_for_selector("#btnConfirmar"); E.reposo(pg, 300); r1 = rojos(); pg.click("#btnVolverEditar"); pg.wait_for_selector("#formRegistro"); E.reposo(pg, 200)
    h.cuadra("en-rojo", {"Campos en rojo": r0}, {"Campos en rojo": r1}); guardar(pg); h.cuadra("propuesta", a, h.foto("propuesta")); h.cuadra("por-etapa", e, h.foto("por-etapa"))
    if u:
        h.cuadra("proximos-meses", u, h.foto("proximos-meses"))

    def corregir(**campos):   # la oportunidad vigente de la historia
        abrir_ficha(pg, "Oportunidades", h.op); accion(pg, "Editar oportunidad")
        for k, v in campos.items():
            M.elegir(pg, k, v) if pg.eval_on_selector(f"#f-{k}", "e => e.tagName === 'SELECT'") else pg.fill(f"#f-{k}", v)
            E.reposo(pg, 100)
        return guardar(pg)
    corregir(HonorarioEsperado="1500"); a = h.foto("me-equivoque"); mismo = corregir(HonorarioEsperado="15000"); h.cuadra("me-equivoque", a, h.foto("me-equivoque"))
    dia("2027-02-10"); corregir(Etapa="Negociación"); n = h.cifra("ponderado"); corregir(Etapa="Propuesta enviada")
    caso("ME07", "En Negociación el pipeline llega a 2,108, y se puede regresar a una etapa anterior", ("2,108", "2,063", op), (n, h.cifra("ponderado"), mismo))
    # 26 de febrero: los dos finales
    dia("2027-02-26"); a, contratos = h.foto("perdida"), h.cuantos("Contratos"); abrir_ficha(pg, "Oportunidades", op); accion(pg, "Cambiar de etapa"); llenar(pg, "perdida"); guardar(pg); h.cuadra("perdida", a, h.foto("perdida")); cerrado = [h.ficha()]
    corregir(Etapa="Propuesta enviada", ProximoPaso="Esperar respuesta", FechaProximoPaso="2027-03-05"); a = h.foto("ganada"); abrir_ficha(pg, "Oportunidades", op); accion(pg, "Cambiar de etapa"); llenar(pg, "ganada"); guardar(pg); h.cuadra("ganada", a, h.foto("ganada")); cerrado.append(h.ficha())
    caso("ME08", "Ganada o perdida, el semáforo dice «Cerrado», y ganar no crea el contrato", (["Cerrado"] * 2, contratos), (cerrado, h.cuantos("Contratos")))
    # 1 de marzo: el contrato
    dia("2027-03-01"); a = h.foto("firmado"); abrir_ficha(pg, "Oportunidades", op); accion(pg, "Registrar el contrato"); llenar(pg, "firmado"); ct = guardar(pg); h.cuadra("firmado", a, h.foto("firmado"))
    # El acuse lleva a marcar la cuenta como cliente, sin buscarla; mientras no se haga, la cartera lo avisa
    aviso = lambda: E.ir(pg, "tablero") or E.parte(pg, "cartera") or pg.locator("#notaCartera").count() == 1
    antes_aviso = aviso(); abrir_ficha(pg, "Cuentas", cu); accion(pg, "Editar cuenta"); M.elegir(pg, "Relacion", "Cliente"); guardar(pg)
    caso("ME09", "El tablero avisa del contrato de una cuenta que no está marcada como cliente, y deja de avisar al corregirla", (True, False), (antes_aviso, aviso()))
    caso("ME11", "Los identificadores del manual son los que da el sistema", ["CU-031", "CO-037", "OP-047", "AC-050", "CT-011"], [cu, co, op, ac, ct])
    # El vencimiento
    plazos, alerta = {}, {}
    for d in ("2027-11-30", "2027-12-30", "2028-01-29", "2028-01-30"):
        dia(d); plazos[d] = h.plazo(); E.ir(pg, "renovaciones"); alerta[d] = pg.locator("#alertasRenovacion", has_text="Seguros Valle Alto").count() == 1
    q = [x["que"] for x in CASOS["que-vence"]["ejemplo"]["cambia"]]
    h.cuadra("que-vence", {q[0]: plazos["2027-11-30"], q[1]: plazos["2027-12-30"]}, {q[0]: plazos["2027-12-30"], q[1]: plazos["2028-01-29"]})
    caso("ME12", "Hay alerta el día en que faltan 90, 60 y 30 días, y al siguiente ya no", [True, True, True, False], list(alerta.values()))
    # La renovación y el otro final
    dia("2028-02-14"); a = h.foto("renovado"); abrir_ficha(pg, "Contratos", ct); accion(pg, "Renovar"); llenar(pg, "renovado"); mismo = guardar(pg); h.cuadra("renovado", a, h.foto("renovado")); caso("ME13", "Al renovar, el contrato conserva su identificador", ct, mismo)
    dia("2028-02-28"); a = h.foto("terminado"); abrir_ficha(pg, "Contratos", ct); pg.click("#drCuerpo button:has-text('Terminar')"); pg.wait_for_selector("#confirmacion"); directo = E.espacios(pg.inner_text("#tablaConfirmacion tbody")); E.reposo(pg, 750); M.confirmar(pg); E.esperar_listo(pg); caso("ME10-terminado", "«Terminar» lleva directo a la confirmación, con el estado puesto", "Estado Vigente Terminado", directo); h.cuadra("terminado", a, h.foto("terminado")); caso("ME14", "Terminado, sale de los plazos y se conserva en la lista", ("", "1"), (h.plazo(), h.cuantos("Contratos", ct)))
    # Los catálogos, sobre los datos del primer día
    hoy("2027-01-04"); pg.goto(inicio + "&v=2"); E.esperar_listo(pg); E.como(pg, "demo-oid-administra"); E.ir(pg, "registro"); M.tipo(pg, "CatalogoEtapas"); pg.wait_for_selector("#selCatalogo"); pg.select_option("#selCatalogo", label="Propuesta enviada"); E.reposo(pg, 250)
    vieja = pg.input_value("#f-Probabilidad"); pg.fill("#f-Probabilidad", "0.4"); M.revisar(pg); t = pg.inner_text("#avisoEfecto"); par = re.search(r"(\d[\d,]*(?:\.\d)?)\D+?(\d[\d,]*(?:\.\d)?)", t[t.index("Pipeline ponderado"):] if "Pipeline ponderado" in t else t)
    dice = {x["que"]: [x["antes"], x["ahora"]] for x in CASOS["cambiar-etapa"]["ejemplo"]["cambia"]}; h.medidos |= {("cambiar-etapa", q) for q in dice}
    caso("ME20-cambiar-etapa", "«Hay que cambiar una etapa del catálogo»: antes de guardar, el aviso dice lo mismo que el ejemplo", (dice["Pipeline ponderado, en miles de dólares"], ["50 %", "40 %"], 6), (list(par.groups()) if par else t, [f"{float(vieja) * 100:.0f} %", dice["Probabilidad de la etapa"][1]], sum(o["campos"]["Etapa"] == "Propuesta enviada" for o in E.listas(pg)["Oportunidades"])))
    pg.click("#btnConfirmar"); pg.wait_for_selector("#acuse"); E.esperar_listo(pg); E.reposo(pg, 200)
    caso("ME15", "Al cambiar la probabilidad, las oportunidades abiertas no cambian y el pipeline baja a 1,884", (dice["Oportunidades abiertas"][1], "1,884"), (h.cifra("abiertas"), h.cifra("ponderado")))
    pg.goto(inicio + "&v=3"); E.esperar_listo(pg); E.como(pg, "demo-oid-administra"); a = h.foto("cambiar-servicio", ("Tipo de ingreso en una oportunidad nueva con ese servicio",))
    propuesto = lambda: E.ir(pg, "registro") or M.tipo(pg, "Oportunidades") or M.elegir(pg, "Servicio", "Saldos de más de 360 días") or E.reposo(pg, 200) or pg.eval_on_selector("#f-TipoIngreso", "e => e.selectedOptions[0].textContent")
    p0 = propuesto(); pg.click("#btnVaciar"); E.reposo(pg, 200); M.tipo(pg, "CatalogoServicios"); pg.wait_for_selector("#selCatalogo"); pg.select_option("#selCatalogo", label="Saldos de más de 360 días"); E.reposo(pg, 200); M.elegir(pg, "TipoIngresoHabitual", "Porcentaje de lo recuperado"); guardar(pg)
    p1 = propuesto(); h.cuadra("cambiar-servicio", a, h.foto("cambiar-servicio", ("Tipo de ingreso en una oportunidad nueva con ese servicio",)))
    caso("ME16", "El formulario propone el tipo de ingreso que se puso en el catálogo", (True, "Porcentaje de lo recuperado"), (p0 != p1, p1))
    # El semáforo sin seguimiento, y lo que lo mueve
    pg.goto(inicio + "&v=4"); E.esperar_listo(pg); E.como(pg, "demo-oid-registra"); ids = M.historia(pg, "oportunidad"); h.op = f"OP-{M.crear(pg, 'Oportunidades', Title='Gestión de siniestros de daños', Cuenta=ids['cuenta'], Etapa='Identificado', Responsable=11, ProximoPaso='Llamar', FechaProximoPaso='2027-01-08'):03d}"
    colores = {}
    for d in ("2027-01-19", "2027-01-20", "2027-02-03", "2027-02-04"):
        dia(d); colores[d] = h.ficha()
    caso("ME17", "Sin seguimiento, el color cambia en los días que dice el manual", ["Verde, 15 días", "Amarillo, 16 días", "Amarillo, 30 días", "Rojo, 31 días"], list(colores.values()))
    op = h.op; guardado = corregir(ProximoPaso="Otro próximo paso"); igual = h.ficha(); a = {"Semáforo": igual}; E.ir(pg, "registro"); M.tipo(pg, "Actividades"); M.elegir(pg, "Cuenta", "Seguros Valle Alto"); E.reposo(pg, 200); pg.fill("#f-Title", "Llamada"); M.elegir(pg, "Contacto", "Nadia Muestra"); M.elegir(pg, "TipoActividad", "Llamada"); guardar(pg)
    h.cuadra("descuidadas", a, h.foto("descuidadas")); caso("ME18", "Cambiar sólo el próximo paso no mueve el semáforo; una actividad con la cuenta, sin elegir oportunidad, sí", ("Rojo, 31 días", h.op), (igual, guardado))
    # Lo escrito a medias, el rol Consulta y los datos que se agregan al reportar
    E.ir(pg, "registro"); M.tipo(pg, "Cuentas"); pg.fill("#f-Title", "A medio llenar"); E.ir(pg, "tablero"); E.ir(pg, "registro"); M.tipo(pg, "Cuentas"); caso("ME19", "Lo escrito a medias sigue ahí al regresar de otra sección", "A medio llenar", pg.input_value("#f-Title"))
    menu = lambda: pg.eval_on_selector_all("#menu [id^='menu-']", "ms => ms.map(m => m.textContent.trim())"); con = menu(); E.como(pg, "demo-oid-consulta"); sin = menu(); E.ir(pg, "registros")
    caso("ME21", "Consulta no ve «Nuevo registro», ni los contactos, ni los botones para descargar, y su sección se llama «Registros»", (True, False, True, True, False, 0), ("Nuevo registro" in con, "Nuevo registro" in sin, "Registros y descargas" in con, "Registros" in sin, "Contactos" in pg.eval_on_selector_all("#selLista option", "os => os.map(o => o.textContent)"), pg.locator("#btnExcel, #btnCsv").count()))
    M.llenar_reporte(pg); caso("ME22", "Los datos que se agregan solos son los cinco que dice el manual", ["Sistema", "Sección", "Hora", "Último error", "Navegador"], pg.eval_on_selector_all(".inc-tecnicos dt", "ds => ds.map(d => d.textContent)"))
    sueltos = sorted(f"{c['id']}: {x['que']}" for c in D["casos"] for x in c["ejemplo"].get("cambia", []) if (c["id"], x["que"]) not in h.medidos and c["id"] not in SIN_MEDIR and not any(f"{c['id']}:{x['que']}".startswith(s) for s in SIN_MEDIR if ":" in s))
    caso("ME30", f"Los {len(h.medidos)} renglones de «Qué cambia» que se pueden medir se comprobaron en pantalla; no quedó ninguno suelto", [], sueltos)
    caso("ME31", "La historia no deja errores en la consola", [], [c for c in E.consola if c["pagina"] == "historia" and "status of 4" not in c["texto"]])
    ctx.close()


# ---------- Impresión y archivo único ----------
def archivo(nav, url, salida):
    import pymupdf
    sin_par = lambda t: re.sub(r"[\s\u00ad-]+", "", B.plano(t))

    def imprimir(vista):
        ctx, pg, _, _ = abrir_manual(nav, url + f"manual.html#{vista}"); quieto(pg); documento = pg.pdf(prefer_css_page_size=True, print_background=True)
        quedo = pg.evaluate("() => [document.querySelectorAll('.vista:not([hidden])').length, document.querySelector('.vista:not([hidden])').id]"); ctx.close()
        if salida:
            (salida / f"manual_impreso_{vista}.pdf").write_bytes(documento)
        with pymupdf.open(stream=documento, filetype="pdf") as d:
            vacias = [i + 1 for i, h in enumerate(d) if len(h.get_text().strip()) < 40 and not h.get_images()]
            return sin_par(" ".join(h.get_text() for h in d)), len(d), {(round(h.rect.width), round(h.rect.height)) for h in d} == {(595, 842)} and not vacias and quedo == [1, vista]
    completo = lambda c, texto: all(sin_par(t) in texto for t in [c["titulo"], *(p["texto"] for p in c["pasos"]), c["queda"]])
    texto, n, bien = imprimir("inicio")
    caso("MF01", f"Impreso desde la entrada sale completo ({n} hojas A4 verticales, ninguna vacía) y la página queda como estaba", (True, []), (bien, [c["id"] for c in D["casos"] if not completo(c, texto)]))
    malos = {}
    for v in ("propuesta", "ubicarme", "ganada", "en-rojo"):
        texto, n, bien = imprimir(v); otros = [c["id"] for c in D["casos"] if c["id"] != v and sin_par(c["pasos"][0]["texto"]) in texto and completo(c, texto)]
        if not (bien and completo(CASOS[v], texto) and n <= 4 and not otros and "Yahora" not in texto):
            malos[v] = [bien, n, otros]
    caso("MF02", "Impreso desde un caso sale sólo ese caso, en cuatro hojas o menos y sin «Y ahora»", {}, malos)
    destino = (salida or RAIZ / "pruebas" / "salida") / "manual_archivo_unico.html"; destino.parent.mkdir(parents=True, exist_ok=True)
    html = U.armar(); destino.write_text(html, encoding="utf-8", newline="\n")
    for ancho, tema in ((1366, "light"), (390, "dark")):
        ctx, pg, consola, peticiones = abrir_manual(nav, destino.as_uri(), ancho, 844, tema); quieto(pg); s = f"{ancho}"
        letra = pg.evaluate("() => document.fonts.ready.then(() => [...document.fonts].map(f => f.status))"); malas = {}
        for v in ("inicio", "rama-prospecto", *CASOS, "consulta"):
            a_vista(pg, v); pg.evaluate(JS_CARGAR); m = pg.evaluate(JS_IMAGENES) + pg.evaluate(JS_DESBORDE)
            if m:
                malas[v] = m
        caso(f"MF03-{s}", f"El archivo único abre solo: sin errores, sin peticiones, con su letra y todas sus imágenes ({ancho} píxeles)", ([], [], ["loaded"], {}), (consola, [p for p in peticiones if p != destino.as_uri()], letra, malas))
        l = pg.evaluate(JS_LIGAS); a_vista(pg, "cifra"); pg.locator("#cifra .captura").first.click(); pg.wait_for_selector("#visor[open]"); quieto(pg); grande = pg.evaluate("() => document.querySelector('#visor img').naturalWidth > 0"); pg.keyboard.press("Escape"); quieto(pg)
        pg.click("#btnTema"); quieto(pg); caso(f"MF04-{s}", "En el archivo único sirven las ligas, las capturas y el tema, y nada lleva hacia afuera", ([], [], True, "dark" if tema == "light" else "light"), (l["rotas"], l["fuera"], grande, pg.evaluate("() => document.documentElement.dataset.bsTheme")))
        ctx.close()
    limpio = lambda t: re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", re.sub(r"<!--.*?-->|<(script|style).*?</\1>|<a\b[^>]*data-solo-sitio.*?</a>", " ", t, flags=re.S))).strip()
    caso("MF05", "El archivo único dice lo mismo que el manual del sitio", limpio(MANUAL.read_text(encoding="utf-8")), limpio(html))


PARTES = {"contenido": contenido, "pagina": pagina, "camino": camino, "nombres": nombres, "historia": historia, "archivo": archivo}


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
                    caso(f"MZ99-{p}", f"La parte «{p}» termina", "", str(falla)[:900])
                for c in nav.contexts:
                    c.close()
        finally:
            nav.close()
    fallas = [r for r in E.resultados if not r["ok"]]
    print(f"\n{len(E.resultados) - len(fallas)} de {len(E.resultados)} casos correctos")
    if args.salida:
        (args.salida / f"resultados_manual{'' if len(args.parte) == len(PARTES) else '_' + '_'.join(args.parte)}.json").write_text(json.dumps(E.resultados, ensure_ascii=False, indent=1, default=str), encoding="utf-8")
    return 1 if fallas else 0


if __name__ == "__main__":
    sys.exit(main())
