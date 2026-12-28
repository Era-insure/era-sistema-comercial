# -*- coding: utf-8 -*-
"""Copia la casa ERA (plataforma/diseno) a vendor/diseno, sin cambiarla, y pone al día sus huellas en vendor/huellas.json, en
index.html y en las otras páginas que la cargan. Un color, una medida o una pieza se corrigen allá y se vuelven a copiar con este guion.

Uso (desde la carpeta de la página): python -X utf8 herramientas/copiar_diseno.py <carpeta plataforma/diseno> [confirmación]
Copia lo que está confirmado en git, aunque la carpeta tenga cambios a medias: así la huella dice de qué confirmación salió.
"""
import base64
import hashlib
import json
import re
import subprocess
import sys
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[1]
# Las hojas y los programas se cargan en index.html con su integridad; la letra la pide la hoja y sólo lleva su huella
CARGA = ("era.css", "figuras.css", "acceso.css", "figuras.js", "acceso.js")
LETRA = ("letra/poppins-bold.woff2", "letra/OFL.txt")
PAQUETE = "Casa ERA (plataforma/diseno)"


def git(carpeta, *orden, texto=True):
    r = subprocess.run(["git", "-C", str(carpeta), *orden], capture_output=True, check=True).stdout
    return r.decode("utf-8").strip() if texto else r


def main():
    if len(sys.argv) not in (2, 3):
        raise SystemExit(__doc__)
    origen, cual = Path(sys.argv[1]).resolve(), sys.argv[2] if len(sys.argv) == 3 else "HEAD"
    dentro = git(origen, "rev-parse", "--show-prefix")
    rama = git(origen, "rev-parse", "--abbrev-ref", "HEAD")
    html = (RAIZ / "index.html").read_bytes().decode("utf-8")
    otras = {p: p.read_bytes().decode("utf-8") for p in (RAIZ / "validacion.html",)}
    huellas = (RAIZ / "vendor" / "huellas.json").read_bytes().decode("utf-8")
    fin = "\r\n" if "\r\n" in huellas else "\n"
    huellas = huellas.replace("\r\n", "\n")
    copiados = [a for a in CARGA if f'"vendor/diseno/{a}"' in html] + list(LETRA)
    for a in copiados:
        datos = git(origen, "show", f"{cual}:{dentro}{a}", texto=False)
        if not a.endswith(".woff2"):
            datos = datos.replace(b"\r\n", b"\n")
        confirmacion, fecha = git(origen, "log", "-1", "--format=%h %cs", cual, "--", a).split()
        ruta, sha384 = f"vendor/diseno/{a}", "sha384-" + base64.b64encode(hashlib.sha384(datos).digest()).decode()
        version = re.search(rb"Versi\xc3\xb3n ([\d.]+\d)|version: '([\d.]+)'", datos) if a in CARGA else None
        renglon = {"paquete": PAQUETE if a in CARGA else "Poppins", "version": next(x for x in version.groups() if x).decode() if version else "700", "publicado": fecha,
                   "licencia": "Propia de ERA" if a in CARGA else "OFL-1.1", "origen": f"Rama {rama}, confirmación {confirmacion}", "sha256_origen": hashlib.sha256(datos).hexdigest(), "sha384": sha384}
        if a in LETRA:
            renglon["sin_integridad"] = "La pide vendor/diseno/era.css, que no admite el atributo; la prueba compara su huella."
        texto = json.dumps(renglon, ensure_ascii=False)
        previo = re.compile(rf'(    "{re.escape(ruta)}": )\{{.*\}}(,?)$', re.M)
        if previo.search(huellas):
            huellas = previo.sub(lambda m: m.group(1) + texto + m.group(2), huellas)
        else:
            huellas = re.sub(r"\}\n  \}\n\}\s*$", lambda _: "},\n" + f'    "{ruta}": {texto}\n  }}\n}}\n', huellas)
        if a in CARGA:
            poner = lambda t: re.subn(rf'((?:href|src)="{re.escape(ruta)}" integrity=")[^"]*"', lambda m: m.group(1) + sha384 + '"', t)  # noqa: E731
            html, veces = poner(html); otras = {p: poner(t)[0] for p, t in otras.items()}
            if veces != 1:
                raise SystemExit(f"index.html debe cargar {ruta} una vez, con su integridad; se encontró {veces} veces.")
        destino = RAIZ / ruta
        destino.parent.mkdir(parents=True, exist_ok=True)
        destino.write_bytes(datos)
        print(f"{ruta}: confirmación {confirmacion}")
    json.loads(huellas)
    (RAIZ / "vendor" / "huellas.json").write_bytes(huellas.replace("\n", fin).encode("utf-8"))
    (RAIZ / "index.html").write_bytes(html.encode("utf-8"))
    for p, t in otras.items():
        p.write_bytes(t.encode("utf-8"))


if __name__ == "__main__":
    main()
