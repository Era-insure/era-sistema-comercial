# -*- coding: utf-8 -*-
"""Corre a la vez las partes independientes de las pruebas de punta a punta del modo de demostración, en un solo Microsoft Edge sin
ventana: un servidor de Playwright abre el navegador y cada parte se conecta con sus propios contextos, sin ver los de las demás.
Son los mismos casos que al correr cada prueba completa, en menos tiempo.

Uso (desde comercial/sistema-comercial, con el entorno del backend):
  python -X utf8 pruebas/e2e/correr_partes.py --salida <carpeta> [--cuales diseno|e2e|todas] [--a-la-vez 4]
Los clics y las teclas seguidos (zonas y teclado) y las medidas de rendimiento corren al final y solos: con otras partes a la vez los tiempos no valen. Sale con 0 si todo pasa.
"""
import argparse
import json
import re
import subprocess
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import playwright

AQUI = Path(__file__).resolve().parent
DISENO = [("prueba_diseno_movimiento.py", x) for x in ("mapa", "fichas", "reducido", "fichas-reducido", "ampliacion", "mejoras", "mejoras2", "anchos", "criterios", "revision")]
DISENO += [("prueba_correcciones.py", x) for x in ("revision", "telefono", "aspecto", "cifras", "impreso", "borradores", "lectura", "plazos", "captura", "tardias", "avisos")]
DISENO += [("prueba_captura.py", x) for x in ("alta", "buscador", "seguimiento", "completar", "intenciones", "mover", "renovaciones")]
E2E = [("prueba_e2e.py", x) for x in ("1", "2", "3", "4")]
# Miden tiempos entre clics, entre teclas o de dibujo
SOLAS = [("prueba_correcciones.py", "teclado"), ("prueba_correcciones.py", "clics"), ("prueba_correcciones.py", "toques"), ("prueba_diseno_movimiento.py", "zonas"), ("prueba_diseno_movimiento.py", "rendimiento")]


class Navegador:
    """Un solo Edge para todas las partes. Usa el Node que trae Playwright de Python, que no tiene su propio «launch_server»."""

    def __enter__(self):
        driver = Path(playwright.__file__).resolve().parent / "driver"
        node = next(x for x in (driver / "node.exe", driver / "node") if x.exists())
        guion = (f"require({json.dumps(str(driver / 'package'))}).chromium.launchServer({{ channel: 'msedge', headless: true, args: ['--disable-extensions'] }})"
                 ".then(s => { console.log(s.wsEndpoint()); process.stdin.on('close', () => s.close()); process.stdin.resume(); })")
        self.proceso = subprocess.Popen([str(node), "-e", guion], stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)
        return self.proceso.stdout.readline().strip()

    def __exit__(self, *e):
        self.proceso.stdin.close()
        try:
            self.proceso.wait(timeout=15)
        except subprocess.TimeoutExpired:
            self.proceso.kill()
        return False


def main():
    a = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    a.add_argument("--salida", required=True)
    a.add_argument("--cuales", choices=["diseno", "e2e", "todas"], default="todas")
    a.add_argument("--a-la-vez", type=int, default=4)
    a.add_argument("--libro")
    args = a.parse_args()
    salida = Path(args.salida).resolve(); salida.mkdir(parents=True, exist_ok=True)
    tareas = {"diseno": DISENO, "e2e": E2E, "todas": E2E + DISENO}[args.cuales]

    def correr(t):
        prueba, parte = t
        carpeta = salida / f"{Path(prueba).stem}_{parte}"; carpeta.mkdir(exist_ok=True)
        orden = [sys.executable, "-X", "utf8", str(AQUI / prueba), "--salida", str(carpeta), "--parte", parte, "--navegador", direccion]
        if args.libro and prueba == "prueba_e2e.py":
            orden += ["--libro", args.libro]
        t0 = time.time()
        with open(carpeta / "salida.txt", "w", encoding="utf-8") as f:
            codigo = subprocess.run(orden, stdout=f, stderr=subprocess.STDOUT).returncode
        texto = (carpeta / "salida.txt").read_text(encoding="utf-8")
        m = re.search(r"Aprobados: (\d+) de (\d+)", texto)
        fallas = [x for x in texto.splitlines() if x.startswith("FALLA")]
        print(f"{'OK   ' if codigo == 0 else 'FALLA'} {prueba} {parte}: {m.group(0) if m else 'no terminó'} en {time.time() - t0:.0f} s", *[f"      {x[:600]}" for x in fallas], sep="\n", flush=True)
        return codigo, int(m.group(1)) if m else 0, int(m.group(2)) if m else 1

    t0 = time.time()
    with Navegador() as direccion:
        with ThreadPoolExecutor(args.a_la_vez) as ex:
            r = list(ex.map(correr, tareas))
        if args.cuales != "e2e":
            r += [correr(x) for x in SOLAS]
    print(f"\nTotal: {sum(x[1] for x in r)} de {sum(x[2] for x in r)} casos en {time.time() - t0:.0f} segundos")
    sys.exit(0 if all(x[0] == 0 for x in r) else 1)


if __name__ == "__main__":
    main()
