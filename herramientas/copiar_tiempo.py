# -*- coding: utf-8 -*-
"""Copia la máquina del tiempo de ERA (plataforma/tiempo) a vendor/tiempo, sin cambiarla, y pone al día sus huellas en
vendor/huellas.json y en index.html. Un defecto del módulo se corrige allá y se vuelve a copiar con este guion.

Uso (desde la carpeta de la página): python -X utf8 herramientas/copiar_tiempo.py <carpeta plataforma/tiempo>
Sólo copia lo confirmado en git: así la huella dice de qué confirmación salió. Sale con 1 si hay algo sin confirmar.
"""
import base64
import hashlib
import json
import re
import subprocess
import sys
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[1]
ARCHIVOS = ("tiempo.css", "tiempo.js")
PAQUETE = "Máquina del tiempo de ERA (plataforma/tiempo)"


def git(carpeta, *orden):
    return subprocess.run(["git", "-C", str(carpeta), *orden], capture_output=True, text=True, encoding="utf-8", check=True).stdout.strip()


def copiar(origen, huellas, html):
    """Devuelve los archivos copiados, el texto nuevo de huellas.json y el de index.html."""
    if git(origen, "status", "--porcelain", "--", *ARCHIVOS):
        raise SystemExit(f"{origen}: hay cambios sin confirmar en el módulo. Confírmalos allá y vuelve a copiar.")
    confirmacion, fecha = git(origen, "log", "-1", "--format=%h %cs", "--", *ARCHIVOS).split()
    rama = git(origen, "rev-parse", "--abbrev-ref", "HEAD")
    contenido = {a: (origen / a).read_bytes().replace(b"\r\n", b"\n") for a in ARCHIVOS}
    version = re.search(r"version: '([\d.]+)'", contenido["tiempo.js"].decode("utf-8")).group(1)
    for a, datos in contenido.items():
        ruta = f"vendor/tiempo/{a}"
        sha384 = "sha384-" + base64.b64encode(hashlib.sha384(datos).digest()).decode()
        renglon = json.dumps({"paquete": PAQUETE, "version": version, "publicado": fecha, "licencia": "Propia de ERA",
                              "origen": f"Rama {rama}, confirmación {confirmacion}", "sha256_origen": hashlib.sha256(datos).hexdigest(), "sha384": sha384}, ensure_ascii=False)
        previo = re.compile(rf'(    "{re.escape(ruta)}": )\{{.*\}}(,?)$', re.M)
        if previo.search(huellas):
            huellas = previo.sub(lambda m: m.group(1) + renglon + m.group(2), huellas)
        else:
            huellas = re.sub(r"\}\n  \}\n\}\s*$", lambda _: "},\n" + f'    "{ruta}": {renglon}\n  }}\n}}\n', huellas)
        html, veces = re.subn(rf'((?:href|src)="{re.escape(ruta)}" integrity=")[^"]*"', lambda m: m.group(1) + sha384 + '"', html)
        if veces != 1:
            raise SystemExit(f"index.html debe cargar {ruta} una vez, con su integridad; se encontró {veces} veces.")
    json.loads(huellas)
    return contenido, huellas, html, f"{version}, confirmación {confirmacion} de {rama}"


def main():
    if len(sys.argv) != 2:
        raise SystemExit(__doc__)
    huellas, html = RAIZ / "vendor" / "huellas.json", RAIZ / "index.html"
    contenido, texto_huellas, texto_html, dicho = copiar(Path(sys.argv[1]).resolve(), huellas.read_bytes().decode("utf-8"), html.read_bytes().decode("utf-8"))
    (RAIZ / "vendor" / "tiempo").mkdir(exist_ok=True)
    for a, datos in contenido.items():
        (RAIZ / "vendor" / "tiempo" / a).write_bytes(datos)
    huellas.write_bytes(texto_huellas.encode("utf-8"))
    html.write_bytes(texto_html.encode("utf-8"))
    print(f"Máquina del tiempo {dicho}: {len(contenido)} archivos copiados")


if __name__ == "__main__":
    main()
