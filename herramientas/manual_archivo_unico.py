# -*- coding: utf-8 -*-
"""Arma el manual en un solo archivo HTML, con los estilos, el programa y las imágenes adentro, para compartirlo sin el sistema.

Sale de manual.html: el contenido se escribe una sola vez. Quita lo que lleva «data-solo-sitio» (las ligas al sistema, que fuera del
sitio no llevan a ninguna parte) y pone una política de seguridad de contenido que sólo acepta, por su huella, lo que va adentro.

  python -X utf8 -I herramientas/manual_archivo_unico.py --salida <ruta del archivo>
"""
import argparse
import base64
import hashlib
import mimetypes
import re
import sys
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[1]
mimetypes.add_type("image/webp", ".webp")


def leer(ruta):
    return (RAIZ / ruta).read_text(encoding="utf-8").replace("\r\n", "\n")


def datos(ruta):
    tipo = mimetypes.guess_type(ruta)[0]
    if not tipo or not tipo.startswith("image/"):
        raise SystemExit(f"No sé incluir {ruta}")
    return f"data:{tipo};base64,{base64.b64encode((RAIZ / ruta).read_bytes()).decode('ascii')}"


def huella(texto):
    return "'sha256-" + base64.b64encode(hashlib.sha256(texto.encode("utf-8")).digest()).decode("ascii") + "'"


def uno(patron, nuevo, html, veces=1):
    html, n = re.subn(patron, lambda m: nuevo(m) if callable(nuevo) else nuevo, html, flags=re.S)
    if n != veces:
        raise SystemExit(f"Se esperaba {veces} vez y hay {n}: {patron}")
    return html


def armar():
    html = leer("manual.html")
    html = re.sub(r"<!--.*?-->\n?", "", html, flags=re.S)
    html = re.sub(r"[ \t]*<a\b[^>]*\bdata-solo-sitio\b[^>]*>.*?</a>(\n?)", "", html, flags=re.S)
    hojas = re.findall(r'<link rel="stylesheet" href="([^"]+)">', html)
    estilos = "\n".join(re.sub(r"/\*.*?\*/", "", leer(h), flags=re.S) for h in hojas)
    estilos = re.sub(r"\n\s*\n+", "\n", estilos)
    if "url(" in estilos or "@import" in estilos:
        raise SystemExit("Los estilos piden otro archivo: hay que incluirlo")
    tema, programa = leer("src/tema.js"), leer("manual/manual.js")
    if any("</script" in t for t in (tema, programa)) or "</style" in estilos:
        raise SystemExit("Un estilo o programa cierra su propia etiqueta")
    html = uno(r'<link rel="stylesheet" href="[^"]+">\n(?=<link rel="stylesheet")', "", html, len(hojas) - 1)
    html = uno(r'<link rel="stylesheet" href="[^"]+">', f"<style>{estilos}</style>", html)
    html = uno(r'<script src="src/tema\.js"></script>', f"<script>{tema}</script>", html)
    html = uno(r'<script defer src="manual/manual\.js"></script>\n', "", html)
    html = uno(r"</body>", f"<script>{programa}</script>\n</body>", html)
    politica = f"default-src 'none'; script-src {huella(tema)} {huella(programa)}; style-src {huella(estilos)}; img-src data:; base-uri 'none'; form-action 'none'; object-src 'none'"
    html = uno(r'(<meta http-equiv="Content-Security-Policy" content=")[^"]*', lambda m: m.group(1) + politica, html)
    html = re.sub(r'(<img\b[^>]*?\bsrc=")([^":]+)(")', lambda m: m.group(1) + datos(m.group(2)) + m.group(3), html)
    html = re.sub(r'(<link rel="icon"[^>]*?\bhref=")([^":]+)(")', lambda m: m.group(1) + datos(m.group(2)) + m.group(3), html)
    fuera = [v for v in re.findall(r'\b(?:src|href)="([^"]+)"', html) if not v.startswith(("#", "data:"))]
    if fuera:
        raise SystemExit(f"Quedan rutas hacia otros archivos: {fuera}")
    return html


def main():
    a = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    a.add_argument("--salida", type=Path, required=True)
    salida = a.parse_args().salida
    html = armar()
    salida.parent.mkdir(parents=True, exist_ok=True)
    salida.write_text(html, encoding="utf-8", newline="\n")
    print(f"{salida} ({salida.stat().st_size / 1048576:.1f} megabytes, {html.count('<img ')} imágenes)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
