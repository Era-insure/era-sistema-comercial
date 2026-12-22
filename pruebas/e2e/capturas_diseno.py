# -*- coding: utf-8 -*-
"""Capturas de la versión 1.5.0: cada pantalla a 1366 por 768 y a 390, en claro y en oscuro; los estados que cambiaron con las correcciones
del 22 de diciembre de 2026, en los mismos tamaños y temas, y los cuadros intermedios de los cuatro movimientos (la transición se detiene a
la mitad con document.getAnimations()). Modo de demostración, datos inventados. No comprueba nada: para eso están prueba_correcciones.py,
prueba_diseno_movimiento.py y prueba_e2e.py.

Uso (desde comercial/sistema-comercial):
  python -X utf8 pruebas/e2e/capturas_diseno.py --salida <carpeta corta, fuera de OneDrive> [--parte pantallas|correcciones|cuadros]
"""
import argparse
import sys
import threading
from pathlib import Path

from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parent))
import prueba_correcciones as C  # noqa: E402
import prueba_diseno_movimiento as D  # noqa: E402
from servidor_local import ServidorLocal  # noqa: E402


def pantallas(P, salida):
    for ancho, alto in ((1366, 768), (390, 844)):
        for tema, nombre_tema in (("light", "claro"), ("dark", "oscuro")):
            pg = P.abrir(ancho=ancho, alto=alto, tema=tema, reducido=True)
            foto = lambda n, completa=False: (D.lejos(pg), D.quieto(pg), pg.wait_for_timeout(120), pg.screenshot(path=str(salida / f"{n}_{ancho}_{nombre_tema}.png"), full_page=completa))
            for i, v in enumerate(D.E.VISTAS, 1):
                D.ir(pg, v); foto(f"{i:02d}_{v}", True)
            D.ir(pg, "oportunidades"); pg.click("#sub-tablero"); foto("09_oportunidades_tablero_por_etapa")
            D.ir(pg, "renovaciones"); pg.click("#ren .ren-b[data-b='mas90']"); foto("10_renovaciones_plazo_elegido", ancho == 390)
            D.ir(pg, "tablero"); pg.click("#kpis .kpi[data-kpi='ponderado']"); foto("11_ficha_de_cifra"); D.cerrar(pg)
            D.ir(pg, "cuentas"); pg.locator("#cuentas .acc-h .lnk").first.click(); foto("12_ficha_de_cuenta")
            pg.eval_on_selector("#drCuerpo", "e => { [...e.querySelectorAll('h3')].at(-1).scrollIntoView(); }"); foto("13_ficha_de_cuenta_contratos"); D.cerrar(pg)
            D.ir(pg, "registros"); pg.select_option("#selCompletar", "1"); foto("14_registros_por_completar"); pg.select_option("#selCompletar", ""); D.quieto(pg)
            pg.locator("#tabla tbody .row-link").first.click(); foto("15_ficha_de_oportunidad"); pg.click("#drCuerpo button:has-text('Editar')"); foto("16_editar_registro")
            D.alta(pg); pg.click(".form-tipos [data-tipo='Contactos']"); foto("17_contacto_aviso_de_privacidad")
            pg.click(".form-tipos [data-tipo='Cuentas']"); D.quieto(pg); D.llenar_cuenta(pg, "Cuenta de la captura"); pg.click("#btnRevisar"); foto("18_confirmacion")
            pg.click("#btnConfirmar"); pg.wait_for_selector("#acuse"); D.esperar_listo(pg); foto("19_acuse")
            if ancho == 390:
                pg.click("#btnMenu"); D.quieto(pg); pg.screenshot(path=str(salida / f"20_menu_del_telefono_{ancho}_{nombre_tema}.png"))
            P.cerrar()
            pg = P.abrir("tablero", ancho=ancho, alto=alto, tema=tema, reducido=True, consulta="?inactividad=8")
            pg.wait_for_selector("body[data-aviso-inactividad='1']", state="attached"); D.quieto(pg); pg.screenshot(path=str(salida / f"21_aviso_de_inactividad_{ancho}_{nombre_tema}.png"))
            D.esperar_listo(pg, "inactividad"); D.quieto(pg); pg.screenshot(path=str(salida / f"22_acceso_sesion_cerrada_{ancho}_{nombre_tema}.png"))
            P.cerrar()
    # Acceso sin rol y con error
    import importlib.util
    spec = importlib.util.spec_from_file_location("abrir_local", D.RAIZ / "herramientas" / "abrir_local.py"); m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
    s = m.crear_servidor("local", 0); threading.Thread(target=s.serve_forever, daemon=True).start()
    for ancho in (1366, 390):
        for tema, nombre_tema in (("light", "claro"), ("dark", "oscuro")):
            pg = P.abrir(ancho=ancho, alto=768 if ancho > 500 else 844, tema=tema, consulta="?persona=sinrol", listo="sinrol", url=f"http://127.0.0.1:{s.server_address[1]}/")
            pg.screenshot(path=str(salida / f"23_acceso_sin_rol_{ancho}_{nombre_tema}.png")); P.cerrar()
    s.shutdown(); s.server_close()


def correcciones(P, salida):
    """Lo que no se ve en las pantallas de siempre: avisos, borradores, campos marcados, el centro de las donas con el teclado y el menú."""
    for ancho, alto in ((1366, 768), (390, 844)):
        for tema, nombre_tema in (("light", "claro"), ("dark", "oscuro")):
            pg = P.abrir("cuentas", ancho=ancho, alto=alto, tema=tema, reducido=True, consulta=C.RAPIDO, registrar=False)

            def foto(n, de=None):
                D.lejos(pg); D.quieto(pg); pg.wait_for_timeout(120); (pg.locator(de) if de else pg).screenshot(path=str(salida / f"{n}_{ancho}_{nombre_tema}.png"))
            for n, con in (("30_no_se_pudo_actualizar", lambda: pg.evaluate(C.FALLAR, 503)), ("31_sesion_vencida", lambda: pg.evaluate(C.RESPONDER, 401))):
                con(); pg.click("#btnActualizar"); pg.wait_for_selector("#avisoLectura:not([hidden])"); foto(n)
                pg.evaluate(C.RECUPERAR); pg.evaluate(C.RESPONDER, None); pg.evaluate("document.body.dataset.listo = 'esperando'"); pg.click("#btnActualizar"); D.esperar_listo(pg)
            D.ir(pg, "registro"); C.tipo(pg, "Cuentas"); D.llenar_cuenta(pg, "Cuenta a medias"); pg.click("#btnVaciar"); D.quieto(pg); pg.eval_on_selector("#btnVaciar", "b => b.scrollIntoView({ block: 'center' })"); foto("32_recuperar_lo_escrito")
            C.tipo(pg, "Oportunidades"); pg.fill("#f-Title", "Monto y fecha mal escritos"); pg.locator("#f-HonorarioEsperado").press_sequentially("12e"); pg.locator("#f-FechaProximoPaso").press_sequentially("31022026"); pg.focus("#f-Title")
            pg.eval_on_selector("#f-HonorarioEsperado", "e => e.scrollIntoView({ block: 'center' })"); foto("33_monto_y_fecha_marcados")
            D.actividad(pg, "Respuesta perdida"); pg.evaluate(D.PERDER); D.confirmar(pg, "#errorFlujo"); foto("34_no_sabemos_si_se_guardo")
            # La tarjeta entera cabe en la ventana y el encabezado fijo no la tapa. Al cambiar el tamaño, la página vuelve a pintar el tablero 250 milisegundos después
            pg.set_viewport_size({"width": ancho, "height": 1500}); pg.wait_for_timeout(500); D.ir(pg, "tablero")
            for n, g in (("35_semaforo_con_teclado", "semaforo"), ("36_concentracion_con_teclado", "concentracion")):
                pg.eval_on_selector(f"#t-{g} details.datos-grafica", "d => { d.open = true; }"); D.quieto(pg); pg.keyboard.press("Tab"); pg.locator(f"#t-{g} details .fila-grafica").nth(1).focus(); foto(n, f"#t-{g}")
            pg.set_viewport_size({"width": ancho, "height": alto}); D.ir(pg, "renovaciones"); pg.locator("#ren .ren-b:not([data-n='0'])").first.click(); foto("37_renovaciones_plazo_y_lista")
            D.ir(pg, "oportunidades"); pg.locator("#e-conteo .bar-row").nth(2).click(); foto("38_oportunidades_con_una_etapa")
            D.ir(pg, "actividades"); foto("39_actividades")
            if ancho == 1366:
                pg.click("#btnFijar"); D.quieto(pg); pg.click("#btnFijar"); D.quieto(pg); pg.wait_for_timeout(250); pg.screenshot(path=str(salida / f"40_menu_plegado_con_el_cursor_encima_{ancho}_{nombre_tema}.png"))
            P.cerrar()


def cuadros(P, salida):
    """Cada transición detenida en un punto (por ciento del recorrido) y las gráficas con una marca ampliada."""
    def cuadro(pg, nombre, hacer, puntos=(0.5,)):
        for i, x in enumerate(puntos):
            if i == 0:
                pg.evaluate("x => { window.__mov.limpiar(); window.__mov.pausarEn = x; }", x)
                hacer()
                for _ in range(100):
                    if pg.evaluate("window.__mov.pausadas.length"):
                        break
                    pg.wait_for_timeout(30)
            else:
                pg.evaluate("x => { for (const a of window.__mov.pausadas) a.currentTime = a.effect.getTiming().duration * x; }", x)
            pg.wait_for_timeout(60)
            pg.screenshot(path=str(salida / f"{nombre}_{round(x * 100)}.png"))
        pg.evaluate("window.__mov.seguir()"); D.quieto(pg)

    for tema, t in (("light", "claro"), ("dark", "oscuro")):
        pg = P.abrir(tema=tema)
        cuadro(pg, f"MV-16_cifra_a_ficha_{t}", lambda: pg.click("#kpis .kpi[data-kpi='anualizada']"), (0.25, 0.5, 0.75))
        cuadro(pg, f"MV-16_ficha_a_cifra_{t}", lambda: pg.keyboard.press("Escape"), (0.5,))
        cuadro(pg, f"MV-01_tablero_a_cuentas_{t}", lambda: pg.click("#menu-cuentas")); D.lejos(pg)
        cuadro(pg, f"MV-19_cuenta_a_ficha_{t}", lambda: pg.locator("#cuentas .acc-h .lnk").nth(4).click(), (0.5,)); cuadro(pg, f"MV-19_ficha_a_cuenta_{t}", lambda: pg.keyboard.press("Escape"))
        D.ir(pg, "oportunidades"); pg.hover("#e-conteo .bar-row[data-k='Propuesta enviada']"); D.quieto(pg); pg.screenshot(path=str(salida / f"MV-30_misma_etapa_{t}.png")); D.lejos(pg)
        pg.click("#sub-tablero"); D.quieto(pg); cuadro(pg, f"MV-18_tarjeta_a_ficha_{t}", lambda: pg.locator(".tcard").nth(3).click()); D.cerrar(pg)
        D.ir(pg, "registros"); cuadro(pg, f"MV-21_renglon_a_ficha_{t}", lambda: pg.locator("#tabla tbody .row-link").nth(4).click()); D.cerrar(pg)
        D.ir(pg, "tablero"); pg.evaluate("for (const d of document.querySelectorAll('details.datos-grafica')) d.open = false")
        for clave, g, j in (("MV-23", "embudo", 2), ("MV-24", "cartera", 1), ("MV-25", "renovaciones", 1), ("MV-26", "vencidos", 1), ("MV-27", "actividad", 0), ("MV-28", "semaforo", 1), ("MV-29", "concentracion", 1)):
            pg.eval_on_selector(f"#t-{g}", "e => e.scrollIntoView({ block: 'center' })"); D.quieto(pg)
            x, y = pg.evaluate(D.JS_PUNTO, [f"#g-{g}", j]); pg.mouse.move(x, y); D.quieto(pg); pg.wait_for_timeout(80)
            pg.locator(f"#t-{g}").screenshot(path=str(salida / f"{clave}_{g}_ampliada_{t}.png")); D.lejos(pg); D.quieto(pg)
        P.cerrar()
    pg = P.abrir(); cuadro(pg, "MV-12_tema_claro_a_oscuro", lambda: pg.click("#btnTema"), (0.25, 0.5, 0.75))
    pg.click("#kpis .kpi[data-kpi='abiertas']"); D.quieto(pg); cuadro(pg, "MV-14_de_una_ficha_a_otra", lambda: pg.locator("#drCuerpo .row-link").first.click()); D.cerrar(pg); pg.click("#btnTema"); D.quieto(pg)
    D.alta(pg); pg.click(".form-tipos [data-tipo='Cuentas']"); D.quieto(pg); D.llenar_cuenta(pg, "Cuenta del cuadro"); pg.click("#btnRevisar"); D.quieto(pg)
    cuadro(pg, "MV-09_confirmacion_a_acuse", lambda: pg.click("#btnConfirmar")); D.ir(pg, "renovaciones"); cuadro(pg, "MV-06_plazo", lambda: pg.click("#ren .ren-b[data-b='mas90']"))
    cuadro(pg, "MV-22_alerta_a_ficha", lambda: pg.locator("#alertasVencidos .lnk").nth(2).click()); D.cerrar(pg)
    pg = P.abrir(ancho=1920, alto=1000); pg.eval_on_selector("#t-renovaciones", "e => e.scrollIntoView({ block: 'center' })"); D.quieto(pg)
    x, y = pg.evaluate(D.JS_PUNTO, ["#g-renovaciones", 1]); pg.mouse.move(x, y); D.quieto(pg); pg.wait_for_timeout(80); pg.locator("#t-renovaciones").screenshot(path=str(salida / "MV-25_renovaciones_columnas_1920_claro.png"))
    P.cerrar()
    pg = P.abrir(ancho=390, alto=844); pg.click("#btnMenu"); D.quieto(pg); pg.screenshot(path=str(salida / "MV-33_menu_con_velo_390_claro.png")); cuadro(pg, "MV-01_telefono", lambda: pg.click("#menu-cuentas"))
    cuadro(pg, "MV-19_telefono", lambda: pg.locator("#cuentas .acc-h .lnk").first.click()); P.cerrar()
    pg = P.abrir(reducido=True); cuadro(pg, "Reducido_cifra_a_ficha", lambda: pg.click("#kpis .kpi[data-kpi='anualizada']")); P.cerrar()


def main():
    a = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    a.add_argument("--salida", required=True); a.add_argument("--parte", choices=["pantallas", "correcciones", "cuadros"])
    args = a.parse_args()
    with ServidorLocal(D.RAIZ) as url, sync_playwright() as p:
        nav = p.chromium.launch(channel="msedge", headless=True, args=["--disable-extensions"])
        P = D.Paginas(nav, url)
        for nombre, f in (("pantallas", pantallas), ("correcciones", correcciones), ("cuadros", cuadros)):
            if args.parte in (None, nombre):
                carpeta = Path(args.salida).resolve() / nombre; carpeta.mkdir(parents=True, exist_ok=True)
                f(P, carpeta); print(nombre, len(list(carpeta.glob("*.png"))), "capturas", flush=True)
        nav.close()
    print("Consola:", D.E.consola)


if __name__ == "__main__":
    main()
