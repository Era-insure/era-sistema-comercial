# -*- coding: utf-8 -*-
"""Recalcula la huella SHA-384 de cada biblioteca de vendor/ y la compara con vendor/huellas.json y con el atributo «integrity» de las
páginas que la cargan. Cada archivo de vendor/ que pide una página existe, tiene su huella y es la vigente. La letra la pide una hoja, que no
admite ese atributo: de ella sólo se revisa la huella.

Uso (desde la raíz del repositorio): python -X utf8 -I pruebas/verificar_huellas.py
Sale con 1 si algo no coincide.
"""
import base64
import hashlib
import json
import re
import sys
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[1]
PAGINAS = ("index.html", "redirect.html", "validacion.html", "manual.html")


def main():
    huellas = json.loads((RAIZ / "vendor" / "huellas.json").read_text(encoding="utf-8"))["archivos"]
    paginas = {p: (RAIZ / p).read_text(encoding="utf-8") for p in PAGINAS}
    html = "".join(paginas.values())
    problemas = []
    for pagina, texto in paginas.items():
        for etiqueta in re.findall(r'<(?:link|script)[^>]*(?:href|src)="vendor/[^>]*>', texto):
            ruta, suya = re.search(r'(?:href|src)="(vendor/[^"]+)"', etiqueta)[1], re.search(r'integrity="([^"]*)"', etiqueta)
            datos = huellas.get(ruta, {})
            # El manual se arma también como archivo único, sin integridad; la letra no la admite
            if not datos or (suya[1] != datos["sha384"] if suya else pagina != "manual.html" and "sin_integridad" not in datos):
                problemas.append(f"{pagina}: pide {ruta}, que no tiene huella o trae otra integridad")
    for ruta, datos in huellas.items():
        archivo = RAIZ / ruta
        if not archivo.exists():
            problemas.append(f"{ruta}: no existe")
            continue
        calculada = "sha384-" + base64.b64encode(hashlib.sha384(archivo.read_bytes()).digest()).decode()
        if calculada != datos["sha384"]:
            problemas.append(f"{ruta}: la huella no coincide con vendor/huellas.json")
        if "sin_integridad" not in datos and f'integrity="{datos["sha384"]}"' not in html:
            problemas.append(f"{ruta}: ninguna página la declara como integridad")
    for p in problemas:
        print("FALLA", p)
    print(f"{len(huellas)} bibliotecas revisadas; {len(problemas)} problemas")
    sys.exit(1 if problemas else 0)


if __name__ == "__main__":
    main()
