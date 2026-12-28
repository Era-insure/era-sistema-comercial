# -*- coding: utf-8 -*-
"""Sirve el sistema en el equipo, en http://127.0.0.1:8000/, para usarlo con inicio de sesión real.

  python -X utf8 -I herramientas/abrir_local.py                 (ambiente de prueba, inicio de sesión real)
  python -X utf8 -I herramientas/abrir_local.py --ambiente demo (demostración con datos inventados)
  python -X utf8 -I herramientas/abrir_local.py --ambiente local (API local en Docker; en http://127.0.0.1:18093/)

Con «prueba», la página inicia sesión con la cuenta de ERA (registro de Entra ID del 1 de diciembre de
2026, con las URI de retorno http://127.0.0.1:8000/redirect.html y http://localhost:8000/redirect.html) y
lee y escribe en las listas «Com…Prueba» por los flujos «RC_…_Prueba». No toca el repositorio: el
ambiente se entrega al navegador en lugar de config/ambiente.js, que sigue en «demo». Sólo escucha en
127.0.0.1 y el puerto es siempre 8000, porque la URI de retorno registrada es exacta. Producción no se
abre desde aquí: se usa la página publicada.

Con «local» (ambiente local de pruebas, config/config.equipo.js; el nombre no termina en «.local.js» porque el
.gitignore reserva esos archivos para configuraciones con valores reales), la página usa la API del sistema comercial
que corre en Docker en el equipo (http://127.0.0.1:18083) con personas inventadas por rol, sin Entra ID.
Esa API ya sirve la página que trae su imagen (comercial/pruebas_locales/arrancar.py la levanta); esto es para
ver al momento los cambios de la página sin reconstruirla. Como así la API está en otro origen, la página se
entrega con esa dirección agregada a «connect-src» de su política de seguridad de contenido.
"""
import argparse
import http.server
import re
import sys
from functools import partial
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[1]
PUERTO = 8000
PUERTO_LOCAL = 18093
# Archivo de configuración de cada ambiente cuando no es config.<ambiente>.js
ARCHIVOS = {"local": "config.equipo.js"}


def origen_api(ambiente: str) -> str | None:
    """Origen de la API del ambiente (esquema, servidor y puerto) si su configuración la tiene encendida («api: { usar: true … }»)."""
    texto = (RAIZ / "config" / ARCHIVOS.get(ambiente, f"config.{ambiente}.js")).read_text(encoding="utf-8")
    m = re.search(r"api:\s*\{\s*usar:\s*true,\s*base:\s*\"(https?://[^/\"]+)", texto)
    return m.group(1) if m else None


def politica_con_api(html: str, origen: str) -> str:
    """Agrega el origen de la API a «connect-src» de la política de seguridad de contenido de la página (una sola vez)."""
    if not re.fullmatch(r"https?://[A-Za-z0-9.\-]+(:\d{1,5})?", origen):
        raise ValueError(f"Origen de la API no válido: {origen}")
    nuevo, n = re.subn(r"connect-src 'self'", f"connect-src 'self' {origen}", html, count=1)
    if n != 1:
        raise ValueError("La página no tiene «connect-src 'self'» en su política de seguridad de contenido")
    return nuevo


class Manejador(http.server.SimpleHTTPRequestHandler):
    ambiente = "prueba"
    origen_api = None

    def _responder(self, cuerpo: bytes, tipo: str):
        self.send_response(200)
        self.send_header("Content-Type", tipo)
        self.send_header("Content-Length", str(len(cuerpo)))
        self.end_headers()
        self.wfile.write(cuerpo)

    def do_GET(self):
        ruta = self.path.split("?")[0].split("#")[0]
        if ruta == "/config/ambiente.js":
            return self._responder(f'export const AMBIENTE = "{self.ambiente}";\n'.encode("utf-8"), "text/javascript; charset=utf-8")
        if self.origen_api and ruta in ("/", "/index.html"):
            html = politica_con_api((RAIZ / "index.html").read_text(encoding="utf-8"), self.origen_api)
            return self._responder(html.encode("utf-8"), "text/html; charset=utf-8")
        super().do_GET()

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def log_message(self, formato, *args):
        pass


class Servidor(http.server.ThreadingHTTPServer):
    # Sin reutilizar la dirección: en Windows, con reutilización, dos servidores comparten el 8000 en silencio
    allow_reuse_address = False
    # Cola de conexiones amplia: con la de 5, Windows rechaza conexiones cuando el navegador pide muchos módulos a la vez
    request_queue_size = 128


def crear_servidor(ambiente: str, puerto: int) -> Servidor:
    """Servidor en 127.0.0.1:<puerto> con el ambiente indicado. Lanza OSError si el puerto está ocupado."""
    manejador = type("ManejadorAmbiente", (Manejador,), {
        "ambiente": ambiente, "origen_api": origen_api(ambiente) if ambiente == "local" else None,
        "extensions_map": {**http.server.SimpleHTTPRequestHandler.extensions_map, ".js": "text/javascript", ".json": "application/json"}})
    return Servidor(("127.0.0.1", puerto), partial(manejador, directory=str(RAIZ)))


def main():
    a = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    a.add_argument("--ambiente", choices=["prueba", "demo", "local"], default="prueba")
    a.add_argument("--puerto", type=int, default=None, help="Sólo para la prueba automática: el inicio de sesión real exige el 8000 (local usa el 18093)")
    args = a.parse_args()
    puerto = args.puerto or (PUERTO_LOCAL if args.ambiente == "local" else PUERTO)
    try:
        servidor = crear_servidor(args.ambiente, puerto)
    except OSError:
        print(f"El puerto {puerto} ya está ocupado por otro programa (por ejemplo, otro servidor local). Ciérralo y vuelve a correr este comando.")
        return 3
    print(f"Sistema comercial en http://127.0.0.1:{puerto}/ (ambiente: {args.ambiente}). Ctrl+C para cerrar.")
    if args.ambiente == "prueba":
        print("Inicia sesión con tu cuenta de ERA; los datos que escribas van a las listas de prueba.")
    if args.ambiente == "local":
        print("Usa la API local (comercial/pruebas_locales/arrancar.py la levanta en http://127.0.0.1:18083).")
    try:
        servidor.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        servidor.server_close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
