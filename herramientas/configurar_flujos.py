# -*- coding: utf-8 -*-
"""Genera config/flujos.<ambiente>.js con los URL de los cuatro flujos con solicitud HTTP, a partir del
archivo de URL que entrega el ingeniero de flujos. Por omisión lee, de la carpeta hermana
Flujos_Power_Automate_v1/, urls_prueba.json para prueba y urls_produccion.json para producción, que crea el
ingeniero de flujos cuando existan los flujos de producción (este programa no escribe en esa carpeta).

Formatos aceptados del archivo de URL:
  {"RC_Guardar": "https://…", "RC_Consultar": "https://…", …}
  {"flujos": {"RC_Guardar": "https://…", …}}
  {"flujos": [{"nombre": "RC_Guardar", "url": "https://…"}, …]}
  {"flujos": {"guardar": "https://…", "consultar": …, "consultarContactos": …, "registrarDescarga": …}}
    (forma del archivo que entrega el ingeniero de flujos el 30 de noviembre de 2026)

Rechaza (sin escribir nada) un URL que no sea https, que lleve firma («sig=»: con autenticación de
Microsoft Entra ID el disparador no la usa y una firma sería un secreto en el repositorio), que siga
con texto de ejemplo «<…>» o que falte alguno de los cuatro flujos.

Uso (desde la raíz del repositorio):
  python -X utf8 -I herramientas/configurar_flujos.py [--ambiente prueba|produccion] [--archivo <ruta>] [--revisar]
Con --revisar sólo valida e informa; no escribe.
"""
import argparse
import json
import sys
from pathlib import Path
from urllib.parse import urlparse, parse_qs

RAIZ = Path(__file__).resolve().parents[1]
NOMBRE = {"prueba": "prueba", "produccion": "producción"}
FLUJOS = ["RC_Guardar", "RC_Consultar", "RC_ConsultarContactos", "RC_RegistrarDescarga"]
CORTOS = {"guardar": "RC_Guardar", "consultar": "RC_Consultar", "consultarContactos": "RC_ConsultarContactos", "registrarDescarga": "RC_RegistrarDescarga"}
PREDETERMINADO = RAIZ.parent / "Flujos_Power_Automate_v1" / "urls_prueba.json"
PREDETERMINADO_PRODUCCION = RAIZ.parent / "Flujos_Power_Automate_v1" / "urls_produccion.json"


def leer_urls(ruta):
    datos = json.loads(Path(ruta).read_text(encoding="utf-8"))
    fl = datos.get("flujos", datos) if isinstance(datos, dict) else datos
    if isinstance(fl, list):
        fl = {x.get("nombre"): x.get("url") for x in fl if isinstance(x, dict)}
    return {CORTOS.get(k, k): v for k, v in fl.items() if CORTOS.get(k, k) in FLUJOS}


def problemas_de(urls):
    p = []
    for n in FLUJOS:
        u = urls.get(n)
        if not u:
            p.append(f"{n}: falta el URL")
            continue
        partes = urlparse(u)
        if partes.scheme != "https":
            p.append(f"{n}: el URL no es https")
        if "sig" in parse_qs(partes.query) or "sig=" in u:
            p.append(f"{n}: el URL lleva firma (sig=); con autenticación de Entra ID no debe llevarla")
        if "<" in u or ">" in u:
            p.append(f"{n}: el URL sigue con texto de ejemplo")
    return p


def main():
    a = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    a.add_argument("--ambiente", choices=["prueba", "produccion"], default="prueba")
    a.add_argument("--archivo", help="Archivo de URL del ingeniero de flujos")
    a.add_argument("--revisar", action="store_true", help="Sólo valida; no escribe")
    args = a.parse_args()
    ruta = Path(args.archivo) if args.archivo else (PREDETERMINADO_PRODUCCION if args.ambiente == "produccion" else PREDETERMINADO)
    if not ruta.exists():
        # Producción todavía no existe: config/flujos.produccion.js conserva sus textos de ejemplo y la
        # página publicada con ese ambiente muestra «Configuración incompleta» en lugar de llamar a nada
        print(f"No existe el archivo de URL: {ruta}. Lo entrega el ingeniero de flujos al crear los flujos de {args.ambiente}; no se escribió nada.")
        sys.exit(2)
    urls = leer_urls(ruta)
    p = problemas_de(urls)
    if p:
        for x in p:
            print("RECHAZADO", x)
        sys.exit(1)
    if args.revisar:
        print(f"Los cuatro URL de {args.ambiente} son válidos; no se escribió nada.")
        return
    destino = RAIZ / "config" / f"flujos.{args.ambiente}.js"
    lineas = ",\n".join(f"  {n}: {json.dumps(urls[n])}" for n in FLUJOS)
    destino.write_text(
        f"// URL de los flujos del ambiente de {NOMBRE[args.ambiente]}. Lo genera herramientas/configurar_flujos.py a partir del\n"
        "// archivo de URL que entrega el ingeniero de flujos; no se edita a mano. Con autenticación de\n"
        "// Microsoft Entra ID los URL no llevan firma (sig=) y no son secretos.\n"
        f"export default {{\n{lineas}\n}};\n", encoding="utf-8")
    print(f"Escrito {destino.relative_to(RAIZ)} con {len(FLUJOS)} flujos.")


if __name__ == "__main__":
    main()
