# -*- coding: utf-8 -*-
"""Servidor estático local para las pruebas: sirve la raíz del repositorio en 127.0.0.1 con los
tipos MIME que exigen los módulos de JavaScript (en Windows el registro puede mapear .js a
text/plain). Se usa como administrador de contexto y se cierra al salir, aunque la prueba falle.

    with ServidorLocal(raiz) as url:
        ...  # url = "http://127.0.0.1:<puerto>/"
"""
import functools
import http.server
import threading
from pathlib import Path

TIPOS = {".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".json": "application/json; charset=utf-8",
         ".css": "text/css; charset=utf-8", ".html": "text/html; charset=utf-8", ".png": "image/png", ".svg": "image/svg+xml", ".txt": "text/plain; charset=utf-8"}


class _Manejador(http.server.SimpleHTTPRequestHandler):
    # Conexiones persistentes: con HTTP/1.0 cada archivo abría una conexión y Windows guarda cada una varios minutos después de
    # cerrarla. Con cientos de cargas se agotaban y un recurso fallaba con ERR_NO_BUFFER_SPACE (GitHub Actions, 22 de diciembre de 2026)
    protocol_version = "HTTP/1.1"
    timeout = 60
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, **TIPOS}

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def log_message(self, *args):  # sin ruido en la salida de la prueba
        pass


class _Servidor(http.server.ThreadingHTTPServer):
    # La cola de conexiones predeterminada es de 5: en Windows, cuando el navegador pide muchos
    # módulos a la vez, las conexiones que no caben se rechazan (ERR_CONNECTION_REFUSED), la falla
    # intermitente de la prueba en GitHub Actions (windows-latest)
    request_queue_size = 128


class ServidorLocal:
    def __init__(self, raiz):
        self.raiz = Path(raiz).resolve()
        self.httpd = None
        self.hilo = None

    def __enter__(self):
        manejador = functools.partial(_Manejador, directory=str(self.raiz))
        self.httpd = _Servidor(("127.0.0.1", 0), manejador)
        self.hilo = threading.Thread(target=self.httpd.serve_forever, daemon=True)
        self.hilo.start()
        return f"http://127.0.0.1:{self.httpd.server_address[1]}/"

    def __exit__(self, *exc):
        self.httpd.shutdown()
        self.httpd.server_close()
        self.hilo.join(timeout=5)
        return False
