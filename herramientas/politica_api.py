# -*- coding: utf-8 -*-
"""Agrega la dirección de la API del sistema comercial a «connect-src» de la política de seguridad de contenido de la página.

Uso (lo corre el flujo de publicación sobre la copia que se publica, nunca sobre el repositorio):
    python -X utf8 -I herramientas/politica_api.py <ambiente> <index.html de la copia>

Si la configuración del ambiente (config/config.<ambiente>.js; la del ambiente local es config/config.equipo.js) tiene la API encendida («api: { usar: true, base: "https://…" }»),
la página publicada debe poder llamarla: se agrega su origen (esquema, servidor y puerto) a «connect-src». Con la API apagada no
cambia nada. Fuera del ambiente local sólo se acepta https. Sale con 0 si terminó y con 1 si la configuración no sirve.
"""
import importlib.util
import sys
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[1]


def _abrir_local():
    spec = importlib.util.spec_from_file_location('abrir_local', RAIZ / 'herramientas' / 'abrir_local.py')
    modulo = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(modulo)
    return modulo


def aplicar(ambiente: str, index: Path) -> str | None:
    """Devuelve el origen agregado (o None si la API está apagada en ese ambiente)."""
    al = _abrir_local()
    origen = al.origen_api(ambiente)
    if origen is None:
        return None
    if ambiente != 'local' and not origen.startswith('https://'):
        raise ValueError(f'La API del ambiente «{ambiente}» debe usar https: {origen}')
    index.write_text(al.politica_con_api(index.read_text(encoding='utf-8'), origen), encoding='utf-8', newline='\n')
    return origen


def main(argv: list[str]) -> int:
    if len(argv) != 2:
        print(__doc__)
        return 2
    try:
        origen = aplicar(argv[0], Path(argv[1]))
    except (OSError, ValueError) as e:
        print(f'No se ajustó la política de seguridad: {e}', file=sys.stderr)
        return 1
    print(f'connect-src con la API: {origen}' if origen else f'El ambiente «{argv[0]}» no usa la API: la política queda igual.')
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
