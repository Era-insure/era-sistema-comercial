# -*- coding: utf-8 -*-
"""Busca en el repositorio datos reales del pipeline: correos, teléfonos, nombres de contactos y de
responsables, y nombres de empresas. Nunca imprime el valor encontrado: sólo archivo, renglón y
categoría, para no copiar datos personales a la salida.

Con --libro (sólo en el equipo de quien tiene el libro; el libro nunca va al repositorio) compara
contra los valores del libro. Sin --libro hace la revisión genérica que corre en GitHub Actions:
correos fuera de los dominios de ejemplo, tokens con forma de JWT, llaves privadas y secretos de
cliente.

Uso:
  python -X utf8 pruebas/buscar_datos_reales.py --raiz . --libro "<ruta del .xlsb>" [--extra <carpeta>]
  python -X utf8 -I pruebas/buscar_datos_reales.py --raiz .
Sale con 1 si encuentra algo.
"""
import argparse
import json
import re
import sys
import unicodedata
from pathlib import Path

EXTENSIONES = {".js", ".mjs", ".html", ".css", ".json", ".md", ".py", ".yml", ".yaml", ".txt", ".csv", ".svg"}
OMITIR = {".git", "node_modules", "__pycache__"}
CORREO = re.compile(r"[A-Za-z0-9._%+-]+@([A-Za-z0-9.-]+\.[A-Za-z]{2,})")
DOMINIOS_PERMITIDOS = {"example.com", "example.org", "example.net", "noreply.github.com"}
GENERICOS = {
    "token con forma de JWT": re.compile(r"eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}"),
    "llave privada": re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----"),
    "secreto de cliente": re.compile(r"client[_-]?secret\s*[:=]\s*['\"][^'\"<]{8,}", re.I),
}


def norm(s):
    s = unicodedata.normalize("NFD", str(s or "")).encode("ascii", "ignore").decode().lower()
    return " ".join(re.sub(r"[^a-z0-9@._+-]+", " ", s).split())


def valores_del_libro(ruta):
    from pyxlsb import open_workbook
    with open_workbook(str(ruta)) as wb:
        with wb.get_sheet("Pipeline") as sh:
            filas = [[c.v for c in r] for r in sh.rows()]
    enc = [str(x).strip() if x is not None else "" for x in filas[0]]
    regs = [dict(zip(enc, f)) for f in filas[1:]]
    cat = {"correo": set(), "telefono": set(), "persona": set(), "empresa": set()}
    for r in regs:
        if r.get("Mail"):
            cat["correo"].add(norm(r["Mail"]))
        if r.get("Teléfono"):
            d = re.sub(r"\D", "", str(int(r["Teléfono"])) if isinstance(r["Teléfono"], float) else str(r["Teléfono"]))
            if len(d) >= 7:
                cat["telefono"].add(d)
        for k in ("Contacto", "Responsable"):
            v = norm(r.get(k))
            if v and len(v.split()) >= 2:
                cat["persona"].add(v)
        if r.get("Empresa"):
            cat["empresa"].add(norm(r["Empresa"]))
    return cat


def archivos(raices):
    for raiz in raices:
        for p in Path(raiz).rglob("*"):
            if p.is_file() and p.suffix.lower() in EXTENSIONES and not any(x in OMITIR for x in p.parts):
                yield p


def buscar(raices, cat, terceros=None):
    """Las bibliotecas de terceros (vendor/, fijadas por su huella SHA-384) no llevan datos del
    proyecto: en ellas una coincidencia de nombre de persona o de empresa es una palabra común del
    código minificado y se cuenta aparte en «terceros», no como hallazgo. Correos, teléfonos y
    secretos sí cuentan también ahí."""
    hallazgos = []
    terceros = terceros if terceros is not None else []
    patrones = {k: [re.compile(r"(?<![a-z0-9])" + re.escape(v) + r"(?![a-z0-9])") for v in sorted(vs)] for k, vs in (cat or {}).items() if k != "telefono"}
    for p in archivos(raices):
        try:
            texto = p.read_text(encoding="utf-8")
        except UnicodeDecodeError:
            continue
        for n, linea in enumerate(texto.splitlines(), 1):
            for m in CORREO.finditer(linea):
                if m.group(1).lower() not in DOMINIOS_PERMITIDOS:
                    hallazgos.append({"archivo": str(p), "renglon": n, "categoria": "correo fuera de los dominios de ejemplo"})
            for nombre, rx in GENERICOS.items():
                if rx.search(linea):
                    hallazgos.append({"archivo": str(p), "renglon": n, "categoria": nombre})
            if not cat:
                continue
            ln = norm(linea)
            for k, rxs in patrones.items():
                if any(rx.search(ln) for rx in rxs):
                    destino = terceros if "vendor" in p.parts and k in ("persona", "empresa") else hallazgos
                    destino.append({"archivo": str(p), "renglon": n, "categoria": f"{k} del pipeline"})
            digitos = re.sub(r"[\s().-]", "", linea)
            for t in cat.get("telefono", ()):
                if t in digitos:
                    hallazgos.append({"archivo": str(p), "renglon": n, "categoria": "teléfono del pipeline"})
    return hallazgos


def main():
    a = argparse.ArgumentParser(description="Busca datos reales del pipeline en el repositorio sin imprimirlos.")
    a.add_argument("--raiz", default=".")
    a.add_argument("--libro", help="Libro del pipeline (.xlsb); sin él sólo se hace la revisión genérica")
    a.add_argument("--extra", action="append", default=[], help="Otra carpeta a revisar (por ejemplo, la de resultados de pruebas)")
    a.add_argument("--salida", help="Archivo JSON con el resultado (conteos y ubicaciones, sin valores)")
    args = a.parse_args()
    cat = valores_del_libro(args.libro) if args.libro else None
    raices = [args.raiz, *args.extra]
    terceros = []
    h = buscar(raices, cat, terceros)
    resumen = {"raices": [str(Path(r).resolve().name) for r in raices], "comparado_con_libro": bool(cat),
               "valores_buscados": {k: len(v) for k, v in (cat or {}).items()}, "archivos_revisados": sum(1 for _ in archivos(raices)),
               "hallazgos": len(h), "detalle": h,
               "coincidencias_de_nombre_en_bibliotecas_de_terceros": len(terceros), "detalle_terceros": terceros}
    print(f"Archivos revisados: {resumen['archivos_revisados']}; valores del libro buscados: {resumen['valores_buscados'] or 'sin libro (revisión genérica)'}; hallazgos: {len(h)}; coincidencias de nombre en bibliotecas de terceros (no son hallazgos): {len(terceros)}")
    for x in h:
        print(f"  {x['archivo']}:{x['renglon']} · {x['categoria']}")
    if args.salida:
        Path(args.salida).write_text(json.dumps(resumen, ensure_ascii=False, indent=2), encoding="utf-8")
    sys.exit(1 if h else 0)


if __name__ == "__main__":
    main()
