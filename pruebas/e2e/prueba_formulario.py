# -*- coding: utf-8 -*-
"""Prueba del formulario de preguntas por rondas (validacion.html, versión 1.4.2) con el flujo simulado y datos inventados.
Uso: python -X utf8 pruebas/e2e/prueba_formulario.py [--salida carpeta] [--ronda lectura.json]
--ronda: respuesta de «leer» guardada en un archivo local, para revisar una ronda real sin escribir nada; nunca va en el repositorio."""
import argparse, base64, json, struct, sys, zlib
from pathlib import Path
from playwright.sync_api import sync_playwright
sys.path.insert(0, str(Path(__file__).resolve().parent))
from servidor_local import ServidorLocal

RAIZ = Path(__file__).resolve().parents[2]
a = argparse.ArgumentParser(); a.add_argument("--salida", default=str(RAIZ / "pruebas/salida")); a.add_argument("--ronda")
A = a.parse_args(); SAL = Path(A.salida); SAL.mkdir(parents=True, exist_ok=True)


def png(ancho, alto):
    fila = b"\0" + b"\xe6\xec\xf5" * ancho
    t = lambda n, d: struct.pack(">I", len(d)) + n + d + struct.pack(">I", zlib.crc32(n + d))
    return base64.b64encode(b"\x89PNG\r\n\x1a\n" + t(b"IHDR", struct.pack(">IIBBBBB", ancho, alto, 8, 2, 0, 0, 0)) + t(b"IDAT", zlib.compress(fila * alto)) + t(b"IEND", b"")).decode()


def pregunta(n, tema, antes="", ahora="", nota=""):
    return {"Title": f"ZZ-{n:02d}", "Tipo": "Pregunta", "Grupo": "Ronda inventada", "Tema": tema, "Texto": f"¿Pregunta inventada {n}?", "Nota": nota, "Prioridad": n, "Importancia": "Alta",
            "Motivo": f"Contexto inventado {n}.", "Fuente": "Prueba", "DirigidaA": "Persona Uno", "DirigidaCorreo": "uno@example.com", "CapturaAntes": antes, "CapturaAhora": ahora}


INVENTADA = {"ok": True, "todas": False, "persona": {"nombre": "Persona Uno"}, "respuestas": [],
             "ronda": {"grupo": "Ronda inventada", "titulo": "Preguntas inventadas", "presentacion": ["Son tres dudas inventadas."], "pieAntes": "Como estaba", "pieAhora": "Como está"},
             "preguntas": [pregunta(2, "Tema dos con un nombre bastante largo para que ocupe dos renglones en el teléfono", "", png(2500, 300)), pregunta(1, "Tema uno", png(2600, 200), png(2400, 280), "Nota inventada."), pregunta(3, "Tema tres")]}
VIEJA = {"ok": True, "todas": False, "persona": {"nombre": "Persona Uno"}, "respuestas": [], "preguntas": [
    {k: v for k, v in pregunta(1, "").items() if k in ("Title", "Tipo", "Grupo", "Texto", "Prioridad", "Importancia", "Motivo", "Fuente", "DirigidaA", "DirigidaCorreo")},
    {"Title": "ZR-01", "Tipo": "Regla", "Grupo": "Grupo A", "Texto": "Regla inventada.", "Prioridad": 101, "Importancia": "Media", "Motivo": "Motivo", "Fuente": "Prueba", "DirigidaA": "Persona Uno", "DirigidaCorreo": "uno@example.com"}]}
b64 = lambda d: base64.urlsafe_b64encode(json.dumps(d).encode()).decode().rstrip("=")
TOKEN = f"{b64({'alg': 'none'})}.{b64({'name': 'Persona Uno', 'upn': 'uno@example.com', 'oid': 'x', 'tid': 'y'})}.z"
CASOS, ERRORES = [], []


def caso(clave, texto, esperado, obtenido):
    CASOS.append({"caso": clave, "descripcion": texto, "esperado": esperado, "obtenido": obtenido, "ok": esperado == obtenido})
    print("OK   " if esperado == obtenido else "FALLA", clave, texto, "" if esperado == obtenido else f"| esperado {esperado} · obtenido {obtenido}")


class Flujo:
    """RC_Validacion simulado: guarda las respuestas en memoria y puede fallar o esperar cuando la prueba lo pide."""
    def __init__(self, lectura, estado=200): self.d, self.estado, self.guardados, self.fallar, self.retener = json.loads(json.dumps(lectura)), estado, [], 0, None
    def atender(self, ruta):
        q = ruta.request; enc = {"access-control-allow-origin": "*", "access-control-allow-headers": "*", "content-type": "application/json"}
        if q.method == "OPTIONS": return ruta.fulfill(status=204, headers=enc)
        c = json.loads(q.post_data)
        if c["accion"] == "leer": return ruta.fulfill(status=self.estado, headers=enc, body=json.dumps(self.d if self.estado == 200 else {"ok": False, "mensaje": "Sin permiso"}))
        self.guardados.append(c)
        if self.fallar: self.fallar -= 1; return ruta.fulfill(status=500, headers=enc, body=json.dumps({"mensaje": "No se guardaron todas las respuestas; vuelve a enviarlas."}))
        self.d["respuestas"] += [{"Clave": r["clave"], "Valida": r["valida"], "Respuesta": r["respuesta"], "Comentario": r["comentario"]} for r in c["respuestas"]]
        responder = lambda: ruta.fulfill(status=200, headers=enc, body=json.dumps({"ok": True, "guardadas": len(c["respuestas"])}))
        if self.retener is not None: self.retener.append(responder)
        else: responder()


def main():
    with ServidorLocal(RAIZ) as url, sync_playwright() as p:
        nav = p.chromium.launch(channel="msedge", headless=True)

        def abrir(flujo, ancho=1366, alto=900, sesion=True, esperado="1"):
            ctx = nav.new_context(viewport={"width": ancho, "height": alto}, locale="es-MX")
            if sesion: ctx.add_init_script("window.__tokenPruebaLocal = " + json.dumps(TOKEN))
            pg = ctx.new_page(); pg.on("pageerror", lambda e: ERRORES.append(str(e)))
            pg.on("console", lambda m: ERRORES.append(m.text) if m.type == "error" and "status of 500" not in m.text and "status of 403" not in m.text else None)
            pg.route("**/*.powerplatform.com*/**", flujo.atender)
            pg.goto(url + "validacion.html"); pg.wait_for_selector(f"body[data-listo='{esperado}']", timeout=20000)
            return pg

        n = len(INVENTADA["preguntas"])
        pg = abrir(Flujo(INVENTADA), sesion=False, esperado="sesion")
        caso("V01", "Sin sesión pide entrar con Microsoft y no enseña preguntas", ("Preguntas del área comercial", 1, 0), (pg.inner_text("#caja h1"), pg.locator("#btnMicrosoft").count(), pg.locator(".va-tarjeta").count()))
        pg.context.close()

        f = Flujo(INVENTADA); pg = abrir(f)
        caso("V02", "Sólo las preguntas de la ronda, en orden de prioridad y numeradas", ([["1", "Tema uno"], ["2", INVENTADA["preguntas"][0]["Tema"]], ["3", "Tema tres"]]),
             pg.eval_on_selector_all(".va-tema", "els => els.map(e => [...e.children].map(x => x.textContent))"))
        caso("V03", "Sin secciones de reglas ni claves internas a la vista", (False, False, "0 de 3 preguntas"), ("regla" in pg.inner_text("main").lower(), "ZZ-0" in pg.inner_text("main"), pg.inner_text("#avance")))
        caso("V04", "Título y presentación llegan del flujo", ("Preguntas inventadas", "Preguntas inventadas", True), (pg.inner_text("#formulario h1"), pg.inner_text("#subtitulo"), "Son tres dudas inventadas." in pg.inner_text(".va-intro")))
        caso("V05", "Cada captura se dibuja con su pie, en su pregunta", [[["Como estaba", 2600], ["Como está", 2400]], [["Como está", 2500]], []],
             pg.eval_on_selector_all(".va-tarjeta", "els => els.map(t => [...t.querySelectorAll('figure')].map(f => [f.querySelector('figcaption').textContent, f.querySelector('img').naturalWidth]))"))
        caso("V06", "Guardar empieza apagado", True, pg.is_disabled("#btnGuardar"))
        pg.fill("#c-ZZ-01", "  "); caso("V07", "Un espacio no cuenta como respuesta", ("0 de 3 preguntas", False), (pg.inner_text("#avance"), "contestada" in pg.get_attribute("[data-clave='ZZ-01']", "class")))
        marcadas = lambda: pg.eval_on_selector_all(".va-tarjeta", "L => L.filter(t => { const e = t.querySelector('.va-lista'); return e && e.getBoundingClientRect().width; }).map(t => t.dataset.clave)")
        ninguna = marcadas(); pg.fill("#c-ZZ-01", "Al mes"); pg.fill("#c-ZZ-03", "Sí: «ya» & <b>listo</b>")
        caso("V08", "El avance cuenta lo contestado", "2 de 3 preguntas", pg.inner_text("#avance"))
        dos = marcadas(); pg.fill("#c-ZZ-03", ""); una = marcadas(); pg.fill("#c-ZZ-03", "Sí: «ya» & <b>listo</b>")
        caso("V25", "«Contestada» sólo sale en las que ya tienen respuesta, y se quita si se borra", ([], ["ZZ-01", "ZZ-03"], ["ZZ-01"]), (ninguna, dos, una))
        pg.click("#btnGuardar"); pg.wait_for_selector("#estadoGuardado.ok")
        caso("V09", "Se envía sólo lo contestado, con su clave y su texto exacto", [["ZZ-01", "Al mes"], ["ZZ-03", "Sí: «ya» & <b>listo</b>"]], [[r["clave"], r["respuesta"]] for r in f.guardados[0]["respuestas"]])
        caso("V10", "Dice cuántas guardó y se apaga el botón", ("Se guardaron 2 respuestas. Gracias.", True), (pg.inner_text("#estadoGuardado"), pg.is_disabled("#btnGuardar")))
        pg.reload(); pg.wait_for_selector("body[data-listo='1']")
        caso("V11", "Al volver con la misma liga, las respuestas siguen", ("Al mes", "Sí: «ya» & <b>listo</b>", "2 de 3 preguntas"), (pg.input_value("#c-ZZ-01"), pg.input_value("#c-ZZ-03"), pg.inner_text("#avance")))
        f.retener = []; pg.fill("#c-ZZ-02", "Primera"); pg.click("#btnGuardar"); pg.wait_for_function("() => document.querySelector('#estadoGuardado').textContent === 'Guardando…'")
        pg.fill("#c-ZZ-02", "Primera y algo más")
        for _ in range(100):
            if f.retener: break
            pg.wait_for_timeout(20)
        f.retener.pop()(); f.retener = None; pg.wait_for_function("() => !document.querySelector('#btnGuardar').disabled")
        pg.click("#btnGuardar"); pg.wait_for_selector("#estadoGuardado.ok")
        caso("V12", "Lo que se escribe mientras guarda no se pierde: queda pendiente y se manda después", "Primera y algo más", f.guardados[-1]["respuestas"][0]["respuesta"])
        f.fallar = 1; pg.fill("#c-ZZ-01", "Otra"); pg.click("#btnGuardar"); pg.wait_for_selector("#estadoGuardado.error")
        caso("V13", "Si el guardado falla, lo dice y conserva el texto", (True, "Otra", False), ("Tus respuestas siguen en la página" in pg.inner_text("#estadoGuardado"), pg.input_value("#c-ZZ-01"), pg.is_disabled("#btnGuardar")))
        pg.click("#btnGuardar"); pg.wait_for_selector("#estadoGuardado.ok"); caso("V14", "El segundo intento guarda", "Otra", f.d["respuestas"][-1]["Respuesta"])
        pg.context.close()

        mala = json.loads(json.dumps(INVENTADA)); mala["preguntas"][1]["CapturaAntes"] = 'x" onerror="alert(1)'; mala["preguntas"][1]["Tema"] = "<img src=x onerror=alert(1)>"
        pg = abrir(Flujo(mala)); caso("V15", "Un contenido que no es imagen no se dibuja y el texto no se interpreta como código", (1, "<img src=x onerror=alert(1)>"), (pg.locator("[data-clave='ZZ-01'] img").count(), pg.inner_text("[data-clave='ZZ-01'] .va-tema span:nth-child(2)"))); pg.context.close()
        vacia = dict(INVENTADA, preguntas=[]); pg = abrir(Flujo(vacia)); caso("V16", "Sin preguntas asignadas lo dice", ("Por ahora no tienes preguntas", False), (pg.inner_text("#caja h1"), pg.is_visible("#barra"))); pg.context.close()
        pg = abrir(Flujo(INVENTADA, 403), esperado="sinpermiso"); caso("V17", "Una cuenta no invitada no ve preguntas", ("Tu cuenta no está invitada a este formulario", 0), (pg.inner_text("#caja h1"), pg.locator(".va-tarjeta").count())); pg.context.close()
        pg = abrir(Flujo(dict(INVENTADA, todas=True))); caso("V18", "El administrador sabe a quién van", True, "así las ve Persona Uno" in pg.inner_text(".va-admin")); pg.context.close()
        pg = abrir(Flujo(VIEJA)); caso("V19", "La forma anterior (preguntas y reglas) sigue funcionando", (2, "0 de 1 pregunta, 0 de 1 regla", True), (pg.locator(".va-tarjeta").count(), pg.inner_text("#avance"), "Te tocan 1 pregunta y 1 regla." in pg.inner_text(".va-intro"))); pg.context.close()
        pg = abrir(Flujo(INVENTADA, 500), esperado="error"); caso("V26", "Si no se pueden leer, lo dice y su botón es como los demás", ("No se pudieron leer las preguntas", True), (pg.inner_text("#caja h1"), pg.eval_on_selector("#btnRecargar", "b => b.getBoundingClientRect().height >= 32 && getComputedStyle(b).backgroundColor !== 'rgba(0, 0, 0, 0)' && b.matches('.casa-boton--accion')"))); pg.context.close()

        real = json.loads(Path(A.ronda).read_text(encoding="utf-8")) if A.ronda else None
        lectura = real or INVENTADA
        pg = abrir(Flujo(lectura)); malos = []
        for w in list(range(320, 480, 10)) + list(range(480, 1500, 60)) + [1920]:
            pg.set_viewport_size({"width": w, "height": 800}); pg.wait_for_timeout(40)
            d = pg.evaluate("() => document.documentElement.scrollWidth - document.documentElement.clientWidth")
            if d > 0: malos.append((w, d))
        caso("V20", "La página no se desborda de 320 a 1920 de ancho", [], malos)
        pg.set_viewport_size({"width": 390, "height": 844}); pg.wait_for_timeout(200)
        caso("V21", "En el teléfono la captura se recorre de lado dentro de su recuadro", True, pg.evaluate("() => [...document.querySelectorAll('.va-lienzo')].every(e => e.scrollWidth > e.clientWidth && getComputedStyle(e).overflowX === 'auto')"))
        caso("V24", "Y lo dice sólo cuando hace falta", [True, False], [pg.is_visible(".va-desliza"), (pg.set_viewport_size({"width": 1366, "height": 844}), pg.is_visible(".va-desliza"))[1]])
        pg.set_viewport_size({"width": 390, "height": 844}); pg.evaluate("() => document.querySelector('.va-tarjeta:last-of-type textarea').focus()")
        pg.wait_for_function("() => { const y = scrollY, k = window.__y === y ? (window.__k || 0) + 1 : 0; window.__y = y; window.__k = k; return k > 12; }")  # terminó de recorrerse
        caso("V22", "La última respuesta queda arriba de la barra al recibir el foco", True, pg.evaluate("() => { const t = document.activeElement.getBoundingClientRect(), b = document.querySelector('#barra').getBoundingClientRect(); return t.bottom <= b.top; }"))
        for w in (1366, 390):
            pg.set_viewport_size({"width": w, "height": 900}); pg.evaluate("() => scrollTo(0, 0)"); pg.wait_for_timeout(200)
            pg.screenshot(path=str(SAL / f"formulario_{w}.png"), full_page=True)
        if real:
            caso("R01", "Ronda real: todas las preguntas con sus capturas dibujadas", (len(real["preguntas"]), sum(bool(q.get(c)) for q in real["preguntas"] for c in ("CapturaAntes", "CapturaAhora"))),
                 (pg.locator(".va-tarjeta").count(), pg.evaluate("() => [...document.querySelectorAll('.va-lienzo img')].filter(i => i.naturalWidth > 1000).length")))
        pg.context.close()
        caso("V23", "Sin errores de consola ni bloqueos de la política de contenido", [], ERRORES); nav.close()
    bien = sum(c["ok"] for c in CASOS); print(f"{bien} de {len(CASOS)}")
    (SAL / "formulario.json").write_text(json.dumps(CASOS, ensure_ascii=False, indent=1), encoding="utf-8")
    sys.exit(0 if bien == len(CASOS) else 1)


if __name__ == "__main__": main()
