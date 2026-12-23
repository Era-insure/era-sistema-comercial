"""Arma manual.html con el contenido de manual/casos.json.

    python -X utf8 -I herramientas/manual_construir.py            escribe manual.html
    python -X utf8 -I herramientas/manual_construir.py --revisar  no escribe: dice si manual.html está al día

El contenido vive en manual/casos.json y la página nunca se edita a mano. Este programa también revisa el árbol: cada opción
llega a un caso que existe, a cada caso se llega por una rama, y ninguna liga ni captura queda suelta.
"""
import argparse
import html
import json
import re
import sys
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[1]
CASOS = RAIZ / "manual" / "casos.json"
PAGINA = RAIZ / "manual.html"
CONSULTA = {"todos": "Todos los casos", "permisos": "Permisos", "palabras": "Palabras del sistema", "distingue": "Qué lo distingue"}

e = html.escape


class Falta(Exception):
    pass


def texto(t):
    """Texto con sus dos marcas: **nombre exacto de la pantalla** y [liga](#caso)."""
    t = e(t, quote=False)
    t = re.sub(r"\*\*(.+?)\*\*", r'<b class="ui">\1</b>', t)
    return re.sub(r"\[([^\]]+)\]\(#([a-z0-9-]+)\)", r'<a href="#\2">\1</a>', t)


def plano(t):
    return re.sub(r"\[([^\]]+)\]\(#[a-z0-9-]+\)", r"\1", t.replace("**", ""))


def ligas(t):
    return re.findall(r"\]\(#([a-z0-9-]+)\)", t)


def textos(x):
    if isinstance(x, str):
        yield x
    elif isinstance(x, dict):
        for v in x.values():
            yield from textos(v)
    elif isinstance(x, list):
        for v in x:
            yield from textos(v)


def hojas(opciones, camino=()):
    for o in opciones:
        if "caso" in o:
            yield o["caso"], camino + (o["texto"],)
        else:
            yield from hojas(o["opciones"], camino + (o["texto"],))


def revisar(d):
    casos, faltas = {c["id"]: c for c in d["casos"]}, []
    if len(casos) != len(d["casos"]):
        faltas.append("hay casos con el mismo identificador")
    rutas = {}
    for r in d["ramas"]:
        for caso, camino in hojas(r["opciones"]):
            if caso not in casos:
                faltas.append(f"la rama {r['id']} manda a «{caso}», que no existe")
            rutas.setdefault(caso, (r, camino))
    faltas += [f"a «{c}» no se llega por ninguna rama" for c in casos if c not in rutas]
    destinos = set(casos) | set(CONSULTA) | {"inicio"} | {rama_id(r) for r in d["ramas"]}
    usadas = set()
    for r in d["ramas"]:
        por_ver, preguntas = [r], {"¿Qué pasó?"}
        while por_ver:
            o = por_ver.pop()
            if len(o.get("detalle", "")) not in range(1, 43):
                faltas.append(f"el detalle de «{o.get('titulo') or o['texto']}» mide {len(o.get('detalle', ''))} caracteres; van de 1 a 42")
            if o["pregunta"] in preguntas:
                faltas.append(f"la rama {r['id']} repite la pregunta «{o['pregunta']}»")
            preguntas.add(o["pregunta"])
            if len(o["opciones"]) > 6:
                faltas.append(f"«{o['pregunta']}» enseña {len(o['opciones'])} respuestas; caben 6")
            faltas += [f"la respuesta «{x['texto']}» mide {len(x['texto'])} caracteres; caben 50" for x in o["opciones"] if len(x["texto"]) > 50]
            por_ver += [x for x in o["opciones"] if "opciones" in x]
    faltas += [f"el título de «{c['id']}» mide {len(c['titulo'])} caracteres; caben 50" for c in d["casos"] if len(c["titulo"]) > 50]
    for c in d["casos"]:
        for clave in ("titulo", "roles", "aplica", "pasos", "ejemplo", "queda", "sigue"):
            if not c.get(clave):
                faltas.append(f"a «{c['id']}» le falta «{clave}»")
        sueltas = [n["caso"] for n in c.get("no_aplica", [])] + c.get("sigue", []) + [x for t in textos(c) for x in ligas(t)]
        faltas += [f"«{c['id']}» manda a «{x}», que no existe" for x in sueltas if x not in destinos]
        faltas += [f"«{c['id']}» se manda a sí mismo" for x in c.get("sigue", []) + [n["caso"] for n in c.get("no_aplica", [])] if x == c["id"]]
        usadas |= {p["captura"] for p in c.get("pasos", []) if p.get("captura")}
    faltas += [f"falta la captura «{x}»" for x in sorted(usadas - set(d["capturas"]))]
    for k, v in d["capturas"].items():
        if not (RAIZ / "manual" / v["archivo"]).exists():
            faltas.append(f"no está el archivo manual/{v['archivo']}")
        if not (v.get("ancho") and v.get("alto") and v.get("alt")):
            faltas.append(f"a la captura «{k}» le falta su tamaño o su descripción")
    if faltas:
        raise Falta("\n".join(f"- {f}" for f in faltas))
    return casos, rutas


def rama_id(r):
    return f"rama-{r['id']}"


NO = ' class="no"'
SVG = '<svg class="lineas" aria-hidden="true" focusable="false"></svg>'


def placa(destino, contenido):
    return f'<a class="placa" href="#{destino}">{contenido}</a>'


def decision(vista, pregunta, respuestas, de=None, respuesta=None):
    """Una pregunta con sus respuestas: la entrada, cada rama y cada segunda pregunta. respuestas: (destino, texto, detalle)."""
    origen = f' data-de="{de}" data-respuesta="{e(respuesta)}"' if de else ""
    return (f'<section class="vista decision" id="{vista}" data-pregunta="{e(plano(pregunta))}"{origen} aria-label="{e(plano(pregunta))}">{SVG}'
            f'<h2 class="pregunta-fija">{texto(pregunta)}</h2><ol>'
            + "".join(f"<li>{placa(d, texto(r))}<span>{texto(x)}</span></li>" for d, r, x in respuestas) + "</ol></section>")


def vistas_de(r, casos):
    """Las preguntas de una rama: la suya y una por cada respuesta que abre otra."""
    salida, abiertas = [], [(rama_id(r), r["pregunta"], r["opciones"], "inicio", r["titulo"])]
    while abiertas:
        vista, pregunta, opciones, de, respuesta = abiertas.pop(0)
        filas = []
        for n, o in enumerate(opciones, 1):
            if "caso" in o:
                filas.append((o["caso"], o["texto"], casos[o["caso"]]["aplica"][0]))
            else:
                hija = f"{vista}-{n}"
                filas.append((hija, o["texto"], o["detalle"]))
                abiertas.append((hija, o["pregunta"], o["opciones"], vista, o["texto"]))
        salida.append((decision(vista, pregunta, filas, de, plano(respuesta)), vista, opciones))
    return salida


def figura(d, clave):
    c = d["capturas"][clave]
    pie = f"<figcaption>{texto(c['pie'])}</figcaption>" if c.get("pie") else ""
    return (f'<figure><a class="captura" href="manual/{c["archivo"]}" aria-label="Ampliar la captura: {e(c["alt"])}">'
            f'<img src="manual/{c["archivo"]}" width="{c["ancho"]}" height="{c["alto"]}" loading="lazy" decoding="async" alt="{e(c["alt"])}"></a>{pie}</figure>')


def tabla(t):
    cols = t["columnas"]
    cab = "".join(f'<th role="columnheader" scope="col">{texto(c)}</th>' for c in cols)
    fil = "".join('<tr role="row">' + "".join(
        (f'<th role="rowheader" scope="row">{texto(v)}</th>' if i == 0 else f'<td role="cell" data-t="{e(plano(cols[i]))}"{NO if v == 'No' else ''}>{texto(v)}</td>') for i, v in enumerate(f)) + "</tr>" for f in t["filas"])
    return f'<table class="tabla" role="table"><thead role="rowgroup"><tr role="row">{cab}</tr></thead><tbody role="rowgroup">{fil}</tbody></table>'


def lista(items):
    return '<ul class="guiones">' + "".join(f"<li>{texto(x)}</li>" for x in items) + "</ul>"


def parte(clase, titulo, contenido):
    return f'<section class="{clase}"><h3>{titulo}</h3>{contenido}</section>'


def ejemplo(x):
    datos = cambia = ""
    if x.get("datos"):
        datos = "<dl>" + "".join(f"<div><dt>{texto(v['campo'])}</dt><dd>{texto(v['valor'])}</dd></div>" for v in x["datos"]) + "</dl>"
    if x.get("cambia"):
        def celda(v):
            v = str(v)
            clase = "" if re.fullmatch(r"[−-]?[0-9][0-9.,]*( ?%)?", v) else f' class="letras{" corta" if len(v) <= 14 else ""}"'
            return f'<td role="cell"{clase}>{texto(v)}</td>'
        cambia = ('<table role="table"><caption>Qué cambia</caption><thead role="rowgroup"><tr role="row"><th role="columnheader" scope="col">En el sistema</th><th role="columnheader" scope="col">Antes</th><th role="columnheader" scope="col">Ahora</th></tr></thead><tbody role="rowgroup">'
                  + "".join(f'<tr role="row"><th role="rowheader" scope="row">{texto(v["que"])}</th>{celda(v["antes"])}{celda(v["ahora"])}</tr>' for v in x["cambia"]) + "</tbody></table>")
    cierre = f"<p>{texto(x['cierre'])}</p>" if x.get("cierre") else ""
    cuerpo = f'<div class="ej-cuerpo{" uno" if not (datos and cambia) else ""}">{datos}{cambia}</div>' if datos or cambia else ""
    return parte("ejemplo", "Ejemplo", f"<p>{texto(x['situacion'])}</p>{cuerpo}{cierre}")


def nombre(casos, x):
    return e(plano(casos[x]["titulo"]) if x in casos else CONSULTA.get(x, "Inicio"))


def quien(roles):
    return "Todos los roles." if len(roles) >= 3 else f"Sólo {roles[0]}." if len(roles) == 1 else " y ".join(roles) + "."


def pasos_de(d, ps):
    """Los pasos con sus capturas. Una captura alta va a un lado de los pasos; si son dos o más, no hay pasos que las acompañen y van juntas al final."""
    c = d["capturas"]
    altas = [p["captura"] for p in ps if p.get("captura") and c[p["captura"]]["alto"] > c[p["captura"]]["ancho"]]
    juntas = altas if len(altas) > 1 else []
    def paso(p):
        k = p.get("captura")
        clase = ' class="con-alta"' if k in altas and not juntas else ""
        return f"<li{clase}><p>{texto(p['texto'])}</p>{figura(d, k) if k and k not in juntas else ''}</li>"
    par = '<div class="par">' + "".join(figura(d, k) for k in juntas) + "</div>" if juntas else ""
    return "<ol>" + "".join(map(paso, ps)) + "</ol>" + par


def caso(d, c, casos, de, respuesta):
    no = parte("bifurca", "No es este caso si", "<ol>" + "".join(
        f'<li><span>{texto(n["texto"])}</span>{placa(n["caso"], nombre(casos, n["caso"]))}</li>' for n in c["no_aplica"]) + "</ol>") if c.get("no_aplica") else ""
    ten = parte("ten", "Ten a la mano", lista(c["ten"])) if c.get("ten") else ""
    extra = parte("detalle", texto(c["tabla"]["titulo"]), tabla(c["tabla"])) if c.get("tabla") else ""
    nota = f'<p class="nota">{texto(c["nota"])}</p>' if c.get("nota") else ""
    pasos = parte("pasos", "Pasos", pasos_de(d, c["pasos"]) + nota)
    sigue = parte("sigue", "Y ahora", "<ol>" + "".join(f"<li>{placa(x, nombre(casos, x))}</li>" for x in c["sigue"]) + "</ol>")
    return (f'<article class="vista caso" id="{c["id"]}" data-de="{de}" data-respuesta="{e(respuesta)}" aria-labelledby="t-{c["id"]}">{SVG}'
            f'<h2 class="titulo" id="t-{c["id"]}" tabindex="-1">{texto(c["titulo"])}</h2>{parte("aplica", "Aplica cuando", lista(c["aplica"]))}{no}'
            f'<div class="dos">{parte("quien", "Quién puede", f"<p>{quien(c['roles'])}</p>")}{ten}</div>{pasos}{extra}{ejemplo(c["ejemplo"])}'
            f'{parte("queda", "Así sabes que quedó", f"<p>{texto(c['queda'])}</p>")}{sigue}</article>')


def consulta(d, casos):
    todos = "".join(f'<div><h4>{texto(r["titulo"])}</h4><ul>' + "".join(f'<li><a href="#{c}">{nombre(casos, c)}</a></li>' for c in dict.fromkeys(c for c, _ in hojas(r["opciones"]))) + "</ul></div>" for r in d["ramas"])
    nota = f'<p class="nota">{texto(d["permisos"]["nota"])}</p>' if d["permisos"].get("nota") else ""
    grupos = {}
    for p in d["palabras"]:
        grupos.setdefault("Las cifras" if p.get("grupo") == "cifras" else "Lo demás", []).append(p)
    palabras = "".join(f'<h4>{g}</h4><dl class="palabras">' + "".join(f"<div><dt>{texto(p['palabra'])}</dt><dd>{texto(p['significado'])}</dd></div>" for p in ps) + "</dl>" for g, ps in grupos.items())
    distingue = '<ul class="hechos">' + "".join(
        f'<li><b>{texto(x["titulo"])}</b><p>{texto(x["texto"])}</p>' + (f'<a href="#{x["caso"]}">{nombre(casos, x["caso"])}</a>' if x.get("caso") else "") + "</li>" for x in d["distingue"]) + "</ul>"
    partes = {"todos": f'<div class="todos">{todos}</div>', "permisos": tabla(d["permisos"]) + nota, "palabras": palabras, "distingue": distingue}
    return (f'<section class="vista consulta" id="consulta" aria-labelledby="t-consulta">{SVG}<h2 class="titulo" id="t-consulta" tabindex="-1">Para consultar</h2>'
            + "".join(f'<section class="parte" id="{k}" tabindex="-1"><h3>{CONSULTA[k]}</h3>{partes[k]}</section>' for k in CONSULTA) + "</section>")


def armar(d):
    casos, _ = revisar(d)
    entrada = decision("inicio", "¿Qué pasó?", [(rama_id(r), r["titulo"], r["detalle"]) for r in d["ramas"]])
    vistas, puestos = "", set()
    for r in d["ramas"]:
        for pagina, vista, opciones in vistas_de(r, casos):
            vistas += pagina
            for o in opciones:
                if "caso" in o and o["caso"] not in puestos:  # a un caso se puede llegar por dos ramas: su camino es el primero
                    puestos.add(o["caso"])
                    vistas += caso(d, casos[o["caso"]], casos, vista, plano(o["texto"]))
    version = re.search(r'"(\d+\.\d+\.\d+)"', (RAIZ / "src" / "version.js").read_text(encoding="utf-8")).group(1)
    return PLANTILLA.format(version=version, manual=d["version"], fecha_iso=d["fecha"]["iso"], fecha=e(d["fecha"]["texto"]), entrada=entrada, vistas=vistas, consulta=consulta(d, casos),
                            ligas="".join(f'<a href="#{k}">{t}</a>' for k, t in CONSULTA.items()))


PLANTILLA = """<!doctype html>
<html lang="es-MX" class="sin-js" data-bs-theme="light">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<!-- Lo escribe herramientas/manual_construir.py con el contenido de manual/casos.json: no se edita a mano.
     La política es más cerrada que la del sistema: el manual no lee datos ni inicia sesión, no abre conexiones y no lleva estilos ni guiones en línea -->
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; base-uri 'none'; form-action 'none'; object-src 'none'">
<meta name="referrer" content="no-referrer">
<title>Manual del sistema comercial de ERA</title>
<meta name="description" content="Manual de uso del sistema comercial de ERA, por casos: qué pasó, cuándo aplica, qué se hace y cómo queda. Elaboró: Leonardo Ramírez.">
<script src="src/tema.js"></script>
<script src="manual/inicio.js"></script>
<link rel="icon" type="image/png" sizes="32x32" href="ui/favicon-32.png">
<link rel="preload" href="manual/letra/poppins-bold.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="vendor/movimiento/movimiento.css">
<link rel="stylesheet" href="manual/manual.css">
<script defer src="vendor/movimiento/movimiento.js"></script>
<script defer src="manual/manual.js"></script>
</head>
<body class="es-inicio">
<a class="saltar" href="#hoja">Saltar al contenido</a>
<div class="mn">
<header class="plano">
<div class="marca"><h1><a href="#inicio"><img src="ui/simbolo_era.png" width="18" height="24" alt="ERA">Manual de uso</a></h1><button type="button" class="boton" id="btnRegresar" hidden>Regresar</button></div>
<ol class="camino" aria-label="Tu camino"></ol>
<h2 class="pregunta" id="pregunta" tabindex="-1">¿Qué pasó?</h2><i class="nodo" id="nodo" aria-hidden="true"></i>
</header>
<main class="hoja" id="hoja" tabindex="-1">
{entrada}
{vistas}
{consulta}
</main>
<nav class="pie" aria-label="Consulta">{ligas}<span><button type="button" class="boton" id="btnTema" hidden>Tema oscuro</button><a href="index.html" data-solo-sitio>Abrir el sistema</a></span></nav>
</div>
<footer class="creditos"><p>Sistema comercial de ERA, versión <span id="versionSistema">{version}</span>. Manual, versión {manual}, <time datetime="{fecha_iso}">{fecha}</time>. Elaboró: Leonardo Ramírez. Las cuentas, las personas y las cifras del manual son inventadas.</p></footer>
<div class="era-velo" id="velo" aria-hidden="true"></div>
<dialog class="visor" id="visor" aria-labelledby="visorPie"><img alt=""><p><span id="visorPie"></span><button type="button" class="boton" id="btnCerrar">Cerrar</button></p></dialog>
</body>
</html>
"""


def main():
    a = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    a.add_argument("--revisar", action="store_true")
    o = a.parse_args()
    d = json.loads(CASOS.read_text(encoding="utf-8"))
    try:
        nuevo = armar(d)
    except Falta as f:
        print(f"El contenido tiene faltas:\n{f}")
        return 1
    if o.revisar:
        igual = PAGINA.exists() and PAGINA.read_text(encoding="utf-8") == nuevo
        print("manual.html está al día" if igual else "manual.html no corresponde a manual/casos.json: corre herramientas/manual_construir.py")
        return 0 if igual else 1
    PAGINA.write_text(nuevo, encoding="utf-8", newline="\n")
    print(f"manual.html: {len(d['casos'])} casos, {len(d['ramas'])} ramas, {len(nuevo.encode('utf-8')) // 1024} KB")
    return 0


if __name__ == "__main__":
    sys.exit(main())
