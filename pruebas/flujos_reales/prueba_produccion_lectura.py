# -*- coding: utf-8 -*-
"""Prueba de SÓLO LECTURA del front contra los flujos de PRODUCCIÓN (listas «Com…» sin sufijo).

Reglas:
  * Nunca escribe: la página se abre con el token de Azure CLI inyectado sólo en una copia temporal servida
    en 127.0.0.1 y cualquier solicitud a RC_Guardar o RC_RegistrarDescarga se bloquea en el navegador
    antes de salir (la prueba cuenta los intentos y exige cero). No se crean datos sintéticos.
  * Las únicas llamadas son RC_Consultar y RC_ConsultarContactos; cada una deja su línea de consulta
    (COM-D41) en ComMovimientos, como cualquier lectura de una persona.
  * Los resultados guardan sólo conteos y sumas, nunca nombres ni correos, y no se toman capturas
    (los datos de producción son confidenciales y personales).

Uso (desde la raíz del repositorio):
  python -X utf8 pruebas/flujos_reales/prueba_produccion_lectura.py --salida <carpeta>
"""
import argparse
import datetime as dt
import json
import re
import shutil
import sys
import tempfile
from pathlib import Path

from playwright.sync_api import sync_playwright

RAIZ = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(RAIZ / "pruebas" / "e2e"))
sys.path.insert(0, str(RAIZ / "pruebas" / "flujos_reales"))
from servidor_local import ServidorLocal  # noqa: E402
import prueba_front_flujos_reales as FR  # noqa: E402

resultados = []


def caso(clave, descripcion, esperado, obtenido, nota=""):
    ok = esperado == obtenido
    resultados.append({"caso": clave, "descripcion": descripcion, "esperado": esperado, "obtenido": obtenido, "ok": ok, "nota": nota})
    print(("OK    " if ok else "FALLA ") + f"{clave} {descripcion}" + ("" if ok else f" | esperado: {esperado} | obtenido: {obtenido}"), flush=True)


def copia_produccion(destino):
    for n in ("index.html", "redirect.html", ".nojekyll"):
        shutil.copy2(RAIZ / n, destino / n)
    for d in ("config", "esquema", "src", "ui", "vendor"):
        shutil.copytree(RAIZ / d, destino / d)
    (destino / "config" / "ambiente.js").write_text('export const AMBIENTE = "produccion";\n', encoding="utf-8")
    c = (destino / "config" / "config.produccion.js").read_text(encoding="utf-8")
    ajuste = c.replace('  etiqueta: "",', '  etiqueta: "Producción, lectura de prueba (copia local)",\n  autenticacion: "inyectada",\n  pruebaLocal: { roles: ["Administra"] },')
    assert "inyectada" in ajuste
    (destino / "config" / "config.produccion.js").write_text(ajuste, encoding="utf-8")


def main():
    a = argparse.ArgumentParser()
    a.add_argument("--salida", required=True)
    args = a.parse_args()
    salida = Path(args.salida).resolve()
    salida.mkdir(parents=True, exist_ok=True)
    urls = dict(re.findall(r'(RC_\w+): "(https://[^"]+)"', (RAIZ / "config" / "flujos.produccion.js").read_text(encoding="utf-8")))
    if len(urls) != 4:
        raise SystemExit("config/flujos.produccion.js no tiene los cuatro URL: corre herramientas/configurar_flujos.py --ambiente produccion")
    escritura = {urls["RC_Guardar"].split("?")[0], urls["RC_RegistrarDescarga"].split("?")[0]}
    tok = FR.token()
    caso("PR00", "Token de Azure CLI con la audiencia exacta de Power Automate", FR.AUD, FR.reclamos(tok)["aud"])
    inicio = dt.datetime.now()
    st, r = FR.llamar(urls["RC_Consultar"], {}, tok)
    L = r.get("listas", {}) if isinstance(r, dict) else {}
    st2, r2 = FR.llamar(urls["RC_ConsultarContactos"], {}, tok)
    contactos = (r2.get("listas") or {}).get("Contactos", []) if isinstance(r2, dict) else []
    caso("PR01", "RC_Consultar y RC_ConsultarContactos de producción responden 200 (sólo lectura)", (200, 200), (st, st2))
    cifras, _, total_ops = FR.esperadas_reales(L)
    por_completar = {k: sum(1 for x in L.get(k, []) if x["campos"].get("CompletarDatos") is True) for k in ("Cuentas", "Oportunidades", "Contratos", "Actividades")}
    por_completar["Contactos"] = sum(1 for x in contactos if x["campos"].get("CompletarDatos") is True)
    intentos_escritura = []
    temporal = Path(tempfile.mkdtemp(prefix="sistema_comercial_produccion_lectura_"))
    consola = []
    try:
        copia_produccion(temporal)
        with ServidorLocal(temporal) as url, sync_playwright() as p:
            nav = p.chromium.launch(channel="msedge", headless=True, args=["--disable-gpu", "--disable-extensions"])
            ctx = nav.new_context(viewport={"width": 1366, "height": 900}, reduced_motion="reduce")
            ctx.add_init_script("window.__tokenPruebaLocal = " + json.dumps(tok) + ";")
            def ruta(route):
                if route.request.url.split("?")[0] in escritura:
                    intentos_escritura.append(route.request.url.split("/workflows/")[1].split("/")[0])
                    return route.abort()
                return route.continue_()
            ctx.route(re.compile(r"^https://[^/]*\.powerplatform\.com/.*"), ruta)
            pg = ctx.new_page()
            pg.on("console", lambda m: consola.append({"tipo": m.type, "texto": m.text[:200]}) if m.type in ("error", "warning") else None)
            pg.on("pageerror", lambda e: consola.append({"tipo": "pageerror", "texto": str(e)[:200]}))
            pg.goto(url + "index.html")
            pg.wait_for_selector("body[data-listo='1']", state="attached", timeout=150000)
            caso("PR02", "La página de producción abre el tablero con los datos de RC_Consultar", True, pg.locator("#v-tablero").is_visible())
            vistas = {k: pg.inner_text(f"#kpis .kpi[data-kpi='{k}'] .val") for k in cifras}
            caso("PR03", "Texto visible de las seis cifras contra la cuenta hecha en Python con RC_Consultar de producción", cifras, vistas)
            caso("PR04", "Conteo de oportunidades de la página igual al de RC_Consultar", f"{total_ops} de {total_ops} " + ("oportunidad" if total_ops == 1 else "oportunidades"), pg.inner_text("#conteo").replace(" ", " "))
            n = sum(por_completar.values())
            aviso = pg.get_attribute("#avisoCompletar", "data-n") if pg.locator("#avisoCompletar").count() else "0"
            caso("PR05", "Contador «registros por completar» del Tablero igual a los registros con «Completar datos» en Sí que devuelven los flujos", str(n), aviso)
            pg.click("#avisoCompletar button[data-lista='Oportunidades']") if por_completar["Oportunidades"] else None
            if por_completar["Oportunidades"]:
                pg.wait_for_selector("#v-registros:not([hidden])")
                pg.wait_for_timeout(500)
                caso("PR06", "«Ver oportunidades por completar» abre Registros filtrado: renglones e insignias iguales a las oportunidades marcadas",
                     (str(por_completar["Oportunidades"]), por_completar["Oportunidades"]), (pg.get_attribute("#tabla", "data-n"), pg.locator("#tabla tbody .chip-completar").count()))
            pg.wait_for_timeout(500)
            ctx.close(); nav.close()
    finally:
        shutil.rmtree(temporal, ignore_errors=True)
    caso("PR07", "Ningún intento de escritura salió de la página (RC_Guardar y RC_RegistrarDescarga bloqueados y sin llamadas)", [], intentos_escritura)
    caso("PR08", "Consola sin errores", [], [c for c in consola if c["tipo"] in ("error", "pageerror")])
    ok = sum(1 for x in resultados if x["ok"])
    fin = dt.datetime.now()
    resumen = {"inicio": inicio.isoformat(timespec="seconds"), "fin": fin.isoformat(timespec="seconds"), "ambiente": "produccion (sólo lectura)",
               "conteos": {"cuentas": len(L.get("Cuentas", [])), "oportunidades": total_ops, "contratos": len(L.get("Contratos", [])), "actividades": len(L.get("Actividades", [])), "contactos": len(contactos)},
               "por_completar": por_completar, "aprobados": ok, "total": len(resultados), "casos": resultados}
    (salida / "resultados_produccion_lectura.json").write_text(json.dumps(resumen, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"\nAprobados: {ok} de {len(resultados)} ({inicio:%H:%M:%S} a {fin:%H:%M:%S})")
    sys.exit(0 if ok == len(resultados) else 1)


if __name__ == "__main__":
    main()
