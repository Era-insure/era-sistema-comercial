# -*- coding: utf-8 -*-
"""Prueba del modo local con inicio de sesión real (herramientas/abrir_local.py, ambiente de prueba).

No inicia sesión: abre http://127.0.0.1:8000/, pulsa «Iniciar sesión» y detiene en el navegador la
solicitud de autorización a Microsoft Entra ID, para comprobar lo que MSAL pide (aplicación, inquilino,
alcance de Power Automate, PKCE y URI de retorno exacta). Sólo deja pasar los metadatos públicos del
inquilino. Uso: python -X utf8 pruebas/e2e/prueba_abrir_local.py --salida <carpeta>
"""
import argparse
import json
import subprocess
import sys
import time
import urllib.request
from pathlib import Path
from urllib.parse import parse_qs, urlparse

from playwright.sync_api import sync_playwright

RAIZ = Path(__file__).resolve().parents[2]
# Puerto propio de la prueba: el 8000 puede estar ocupado por el servidor de la persona que prueba a mano
PUERTO = 8765
REGISTRO = {"inquilino": "08e983ed-9de9-4ef9-a751-f7dc53faf9be", "cliente": "352849c6-46bd-4067-949f-7847fa86d6a6"}
resultados = []


def caso(clave, descripcion, esperado, obtenido):
    ok = esperado == obtenido
    resultados.append({"caso": clave, "descripcion": descripcion, "esperado": esperado, "obtenido": obtenido, "ok": ok})
    print(("OK    " if ok else "FALLA ") + f"{clave} {descripcion}" + ("" if ok else f" | esperado: {esperado} | obtenido: {obtenido}"), flush=True)


def main():
    a = argparse.ArgumentParser()
    a.add_argument("--salida", required=True)
    args = a.parse_args()
    salida = Path(args.salida).resolve(); salida.mkdir(parents=True, exist_ok=True)
    proceso = subprocess.Popen([sys.executable, "-X", "utf8", "-I", str(RAIZ / "herramientas" / "abrir_local.py"), "--puerto", str(PUERTO)], stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    try:
        for _ in range(40):
            try:
                ambiente = urllib.request.urlopen(f"http://127.0.0.1:{PUERTO}/config/ambiente.js", timeout=2).read().decode("utf-8")
                break
            except OSError:
                time.sleep(0.25)
        else:
            raise SystemExit(f"El servidor local no arrancó en el puerto {PUERTO}.")
        caso("L01", "abrir_local.py entrega el ambiente de prueba sin cambiar config/ambiente.js del repositorio", (True, True),
             ('"prueba"' in ambiente, '"demo"' in (RAIZ / "config" / "ambiente.js").read_text(encoding="utf-8")))
        autorizacion = []
        with sync_playwright() as p:
            nav = p.chromium.launch(channel="msedge", headless=True)
            ctx = nav.new_context()
            ctx.route("**/oauth2/v2.0/authorize**", lambda r: (autorizacion.append(r.request.url), r.abort()))
            pg = ctx.new_page()
            errores = []
            pg.on("pageerror", lambda e: errores.append(str(e)[:200]))
            pg.goto(f"http://127.0.0.1:{PUERTO}/")
            pg.wait_for_selector("body[data-listo='sesion']", state="attached", timeout=30000)
            # Pantalla de acceso independiente (desde la versión 1.0.1): etiqueta del ambiente, estado «entrar» y botón de Microsoft
            caso("L02", "La página abre en el ambiente de prueba y pide iniciar sesión en la pantalla de acceso (no «Configuración incompleta»)", (True, "entrar", True, True),
                 ("Ambiente de prueba" in pg.inner_text("#accesoAmbiente"), pg.get_attribute("#acceso", "data-estado"), pg.is_hidden("#app"), "Iniciar sesión con Microsoft" in pg.inner_text("#btnMicrosoft")))
            pg.click("#btnMicrosoft"); pg.wait_for_timeout(4000)
            if autorizacion:
                u = urlparse(autorizacion[0]); q = parse_qs(u.query)
                g = lambda k: (q.get(k) or [None])[0]
                caso("L03", "MSAL pide la aplicación y el inquilino del registro, el alcance Flows.Read.Plans de Power Automate, PKCE y la URI de retorno exacta",
                     (REGISTRO["cliente"], True, "https://service.flow.microsoft.com//Flows.Read.Plans", "S256", f"http://127.0.0.1:{PUERTO}/redirect.html"),
                     (g("client_id"), u.path.startswith(f"/{REGISTRO['inquilino']}/"), next((s for s in (g("scope") or "").split() if "service.flow" in s), None), g("code_challenge_method"), g("redirect_uri")))
            else:
                caso("L03", "MSAL llega a la solicitud de autorización", "solicitud de autorización", "ninguna")
            caso("L04", "Sin errores de la página", [], errores)
            ctx.close(); nav.close()
    finally:
        proceso.terminate()
        try:
            proceso.wait(timeout=10)
        except subprocess.TimeoutExpired:
            proceso.kill()
    ok = sum(1 for r in resultados if r["ok"])
    (salida / "resultados_abrir_local.json").write_text(json.dumps({"aprobados": ok, "total": len(resultados), "casos": resultados}, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"\nAprobados: {ok} de {len(resultados)}")
    sys.exit(0 if ok == len(resultados) else 1)


if __name__ == "__main__":
    main()
