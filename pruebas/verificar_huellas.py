# -*- coding: utf-8 -*-
"""Recalcula la huella SHA-384 de cada biblioteca de vendor/ y la compara con vendor/huellas.json y con
el atributo «integrity» de index.html y redirect.html. También revisa que ApexCharts siga en una
versión 4.x con licencia MIT (regla del README: no subir a 5.x sin revisión de licencia).

Uso (desde la raíz del repositorio): python -X utf8 -I pruebas/verificar_huellas.py
Sale con 1 si algo no coincide.
"""
import base64
import hashlib
import json
import sys
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[1]


def main():
    huellas = json.loads((RAIZ / "vendor" / "huellas.json").read_text(encoding="utf-8"))["archivos"]
    html = (RAIZ / "index.html").read_text(encoding="utf-8") + (RAIZ / "redirect.html").read_text(encoding="utf-8")
    problemas = []
    for ruta, datos in huellas.items():
        archivo = RAIZ / ruta
        if not archivo.exists():
            problemas.append(f"{ruta}: no existe")
            continue
        calculada = "sha384-" + base64.b64encode(hashlib.sha384(archivo.read_bytes()).digest()).decode()
        if calculada != datos["sha384"]:
            problemas.append(f"{ruta}: la huella no coincide con vendor/huellas.json")
        if f'integrity="{datos["sha384"]}"' not in html:
            problemas.append(f"{ruta}: index.html o redirect.html no la declara como integridad")
    apex = huellas.get("vendor/apexcharts/apexcharts.min.js", {})
    if not str(apex.get("version", "")).startswith("4.") or apex.get("licencia") != "MIT":
        problemas.append("ApexCharts fuera de 4.x con licencia MIT: requiere revisión de licencia antes de publicar")
    for p in problemas:
        print("FALLA", p)
    print(f"{len(huellas)} bibliotecas revisadas; {len(problemas)} problemas")
    sys.exit(1 if problemas else 0)


if __name__ == "__main__":
    main()
