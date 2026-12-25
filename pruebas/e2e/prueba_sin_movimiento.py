"""Un registro que queda sin su movimiento cuenta como guardado: la página no dice «No se guardó» ni deja repetirlo.
Las cinco listas, a la vista y desde otra sección, con un flujo que contesta 500 «bitacora» después de escribir el registro. Es la prueba de la 1.7.1 con las
pantallas de la 1.9.0; al editar, con dos guardados y desde los renglones, SEG-11 a SEG-15 de prueba_captura.py.
Uso: python -X utf8 pruebas/e2e/prueba_sin_movimiento.py --salida <carpeta>"""
import argparse, datetime as dt, json, sys
from pathlib import Path
from playwright.sync_api import sync_playwright
import prueba_diseno_movimiento as D, prueba_correcciones as K
from servidor_local import ServidorLocal
raiz = Path(__file__).resolve().parents[2]
a = argparse.ArgumentParser(); a.add_argument("--salida", required=True); salida = Path(a.parse_args().salida); salida.mkdir(parents=True, exist_ok=True); casos = []
E = D.E; esquema = json.loads((raiz / 'esquema/listas.json').read_text(encoding='utf-8')); PREFIJO = {"Cuentas": "CU", "Contactos": "CO", "Oportunidades": "OP", "Actividades": "AC", "Contratos": "CT"}
# La siguiente escritura queda guardada y el flujo contesta como cuando falla su movimiento
BITACORA = """P => { const R = window.Response; let ya = false; window.Response = class extends R { constructor(c, i) { let x = null; try { x = JSON.parse(c); } catch {} const f = !ya && x?.ok && x.lista && x.version && x.id != null; if (f) ya = true;
  super(f ? JSON.stringify({ ok: false, codigo: 'bitacora', mensaje: `Se guardó ${P[x.lista]}-${String(x.id).padStart(3, '0')} pero no su movimiento; el administrador ya fue avisado.`, detalle: { id: x.id } }) : c, f ? { ...i, status: 500 } : i); } }; }"""
def llena(pg, lista, nombre):
    K.tipo(pg, lista); D.quieto(pg); pide = ['Title', *[c['interno'] for l in esquema['listas'] if l['nombre'] == lista for c in l['columnas'] if c.get('obligatorio')], *(['ProximoPaso', 'FechaProximoPaso'] if lista == 'Oportunidades' else [])]
    for k in pide:
        e = pg.locator(f'#f-{k}'); que = e.evaluate("e => [e.tagName, e.type, e.value]")
        if k == 'Title': e.fill(nombre)
        elif k == 'Cuenta': e.select_option(pg.evaluate("String(sistemaComercialDemo.exportarListas().Contactos[0].campos.Cuenta)")); D.quieto(pg)
        elif que[2]: continue
        elif que[0] == 'SELECT': e.select_option(index=1)
        elif que[1] == 'date': e.fill((dt.date.today() + dt.timedelta(days=7)).isoformat())
        else: e.fill('Llamar')
def cuantos(pg, lista, n): return pg.evaluate("([l, t]) => sistemaComercialDemo.exportarListas()[l].filter(x => x.campos.Title === t).length", [lista, n])
with ServidorLocal(raiz) as url, sync_playwright() as p:
    nav = p.chromium.launch(channel='msedge', args=['--disable-extensions']); P = D.Paginas(nav, url); mal = 0
    for lista in PREFIJO:
        for lejos in (False, True):
            pg = P.abrir('registro', consulta=D.RAPIDO); n = f'Sin su movimiento, {lista}'; llena(pg, lista, n); D.revisar(pg); pg.evaluate(BITACORA, PREFIJO)
            if lejos: pg.evaluate(D.RETENER)
            pg.click('#btnConfirmar')
            if lejos: D.ir(pg, 'cuentas'); pg.evaluate('soltar()')
            pg.wait_for_selector('#avisoTardio:not([hidden]), #avisoTardio p' if lejos else '#acuse, #errorFlujo'); E.esperar_listo(pg); D.quieto(pg)
            texto = ' '.join(' '.join(pg.locator('#avisoTardio p' if lejos else '#acuse, #acuseFalta, #errorFlujo').all_inner_texts()).split()); veces = cuantos(pg, lista, n); dice_no = 'No se guardó' in texto; ofrece = pg.locator('#errorFlujo').count(); ok = veces == 1 and not dice_no and not ofrece and 'quedó guardado, pero sin su movimiento en el historial' in texto; mal += not ok
            casos.append({"caso": f"{lista}, {'desde otra sección' if lejos else 'a la vista'}", "ok": ok, "registros": veces, "texto": texto})
            print("OK   " if ok else "FALLA", casos[-1]["caso"], "|", veces, "registro |", texto[:330]); P.cerrar()
    nav.close()
(salida / "sin_movimiento.json").write_text(json.dumps(casos, ensure_ascii=False, indent=1), encoding="utf-8")
print(f"{sum(c['ok'] for c in casos)} de {len(casos)} casos correctos"); sys.exit(0 if len(casos) == 10 and all(c["ok"] for c in casos) else 1)
