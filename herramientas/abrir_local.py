# -*- coding: utf-8 -*-
"""Sirve el sistema en el equipo, en http://127.0.0.1:8000/, para usarlo con inicio de sesión real.

  python -X utf8 -I herramientas/abrir_local.py                 (ambiente de prueba, inicio de sesión real)
  python -X utf8 -I herramientas/abrir_local.py --ambiente demo (demostración con datos inventados)

Con «prueba», la página inicia sesión con la cuenta de ERA (registro de Entra ID del 1 de diciembre de
2026, con las URI de retorno http://127.0.0.1:8000/redirect.html y http://localhost:8000/redirect.html) y
lee y escribe en las listas «Com…Prueba» por los flujos «RC_…_Prueba». No toca el repositorio: el
ambiente se entrega al navegador en lugar de config/ambiente.js, que sigue en «demo». Sólo escucha en
127.0.0.1 y el puerto es siempre 8000, porque la URI de retorno registrada es exacta. Producción no se
abre desde aquí: se usa la página publicada.
"""
import argparse
import http.server
import sys
from functools import partial
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[1]
PUERTO = 8000


class Manejador(http.server.SimpleHTTPRequestHandler):
    ambiente = "prueba"

    def do_GET(self):
        if self.path.split("?")[0] == "/config/ambiente.js":
            cuerpo = f'export const AMBIENTE = "{self.ambiente}";\n'.encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "text/javascript; charset=utf-8")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(cuerpo)))
            self.end_headers()
            self.wfile.write(cuerpo)
            return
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


def main():
    a = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    a.add_argument("--ambiente", choices=["prueba", "demo"], default="prueba")
    a.add_argument("--puerto", type=int, default=PUERTO, help="Sólo para la prueba automática: el inicio de sesión real exige el 8000")
    args = a.parse_args()
    Manejador.ambiente = args.ambiente
    Manejador.extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, ".js": "text/javascript", ".json": "application/json"}
    try:
        servidor = Servidor(("127.0.0.1", args.puerto), partial(Manejador, directory=str(RAIZ)))
    except OSError:
        print(f"El puerto {args.puerto} ya está ocupado por otro programa (por ejemplo, otro servidor local). Ciérralo y vuelve a correr este comando.")
        return 3
    print(f"Sistema comercial en http://127.0.0.1:{args.puerto}/ (ambiente: {args.ambiente}). Ctrl+C para cerrar.")
    if args.ambiente == "prueba":
        print("Inicia sesión con tu cuenta de ERA; los datos que escribas van a las listas de prueba.")
    try:
        servidor.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        servidor.server_close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
