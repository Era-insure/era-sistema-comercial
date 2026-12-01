# -*- coding: utf-8 -*-
"""Convierte el libro del pipeline comercial (hojas «Pipeline», «Acercamientos» y «Catálogos») al
modelo de las 8 listas, con conciliación antes y después.

Sólo modo simulado (--simular, por omisión): no escribe en SharePoint.
  * El resultado completo trae datos personales (nombres, correos y teléfonos de contactos): se
    escribe SIEMPRE en %LOCALAPPDATA%\\Temp\\sistema_comercial_migracion\\ (fuera de OneDrive y del
    repositorio). La herramienta se niega a escribirlo dentro de OneDrive o del repositorio.
  * El reporte de conciliación (--reporte) lleva sólo conteos, sumas e identificadores del libro
    (por ejemplo, «OP-045»), sin nombres de personas ni de empresas, correos ni teléfonos.

Montos: el libro los captura en miles de dólares («USD K»); el modelo los guarda en unidades
completas (por 1,000), como pide el esquema.

La carga a las listas de prueba es el paso siguiente del plan de construcción (después de
aprovisionar_listas.py y con las personas del sitio resueltas); esta versión no la hace.

Uso (desde la raíz del repositorio; requiere pyxlsb):
  python -X utf8 herramientas/migrar_excel.py --libro "<ruta del .xlsb>" --reporte "<carpeta de pruebas>"
"""
import argparse
import datetime as dt
import json
import os
import sys
import unicodedata
from collections import Counter, OrderedDict
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[1]
BASE_EXCEL = dt.date(1899, 12, 30)
ESPERADO = {"filas": 52, "cuentas": 48, "contratos": 9, "oportunidades_abiertas": 43, "recurrente_mensual_miles": 235.0}
TIPO_CUENTA = {"reaseguro": "Reaseguradora", "broker re": "Broker de reaseguro", "broker": "Broker", "aseguradora": "Aseguradora", "mga": "Agencia suscriptora",
               "ajustador": "Ajustador", "abogado": "Despacho de abogados", "control portuario/ajustador": "Control portuario o ajustador", "soluciones logisticas": "Soluciones logísticas"}
PAISES = {"mexico": "México", "colombia": "Colombia", "costa rica": "Costa Rica", "argentina": "Argentina", "estados unidos": "Estados Unidos"}
TIPO_INGRESO = {"recurrente": "Mensual recurrente", "one shot": "Una sola vez"}
ETAPAS = ["Identificado", "Primer contacto", "Reunión agendada", "Reunión realizada", "Propuesta enviada", "Negociación", "Cerrado ganado", "Cerrado perdido"]
TIPO_ACT = {"reunion": "Reunión presencial", "llamada": "Llamada", "correo": "Correo", "comida / evento": "Comida o evento", "whatsapp": "WhatsApp", "videollamada": "Videollamada"}


def norm(s):
    return " ".join(unicodedata.normalize("NFD", str(s or "")).encode("ascii", "ignore").decode().lower().split())


def limpio(v):
    if v is None:
        return None
    if isinstance(v, str):
        v = v.strip()
        return v or None
    return v


def fecha(v):
    v = limpio(v)
    if v is None:
        return None
    if isinstance(v, (int, float)):
        return (BASE_EXCEL + dt.timedelta(days=int(v))).isoformat()
    return None


def miles_a_unidades(v):
    v = limpio(v)
    if v is None:
        return None
    try:
        return round(float(str(v).replace(",", "")) * 1000, 2)
    except ValueError:
        return None


def leer_libro(ruta):
    from pyxlsb import open_workbook
    hojas = {}
    with open_workbook(str(ruta)) as wb:
        for n in wb.sheets:
            with wb.get_sheet(n) as sh:
                hojas[n] = [[c.v for c in r] for r in sh.rows()]
    return hojas


def como_registros(filas, obligatorios):
    for i, f in enumerate(filas[:12]):
        enc = [norm(x) for x in f]
        if all(norm(o) in enc for o in obligatorios):
            titulos = [str(x).strip() if x is not None else "" for x in f]
            return [dict(zip(titulos, r + [None] * (len(titulos) - len(r)))) for r in filas[i + 1:]]
    raise SystemExit(f"No se encontró el renglón de títulos con {obligatorios}.")


# Criterios de salida de la validación de lista de Oportunidades (mismo contenido que la fórmula
# del esquema; la prueba unitaria del front comprueba la equivalencia en las 512 combinaciones)
def faltantes_etapa(c):
    exigidos = []
    if c.get("Etapa") in ("Propuesta enviada", "Negociación", "Cerrado ganado"):
        exigidos += ["HonorarioEsperado", "TipoIngreso", "FechaEsperadaCierre"]
    if c.get("Etapa") == "Cerrado perdido":
        exigidos += ["MotivoPerdida"]
    if c.get("Etapa") not in ("Cerrado ganado", "Cerrado perdido"):
        exigidos += ["ProximoPaso", "FechaProximoPaso"]
    return [k for k in exigidos if c.get(k) in (None, "")]


def convertir(hojas, esquema):
    pipe = [r for r in como_registros(hojas["Pipeline"], ["ID", "Empresa"]) if limpio(r.get("ID")) or limpio(r.get("Empresa"))]
    acerc = [r for r in como_registros(hojas["Acercamientos"], ["Fecha", "ID oportunidad"]) if limpio(r.get("Fecha")) or limpio(r.get("ID oportunidad"))]
    cuentas, contactos, oportunidades, contratos, actividades, servicios = OrderedDict(), [], [], [], [], OrderedDict()
    pendientes = []
    por_id = {}

    for r in pipe:
        idl = str(limpio(r.get("ID")))
        k = norm(r.get("Empresa"))
        if k not in cuentas:
            tipo = TIPO_CUENTA.get(norm(r.get("Tipo de cliente")))
            pais = PAISES.get(norm(r.get("País")))
            cuentas[k] = {"_ref": f"cuenta{len(cuentas) + 1}", "IdLegado": idl, "campos": {
                "Title": limpio(r.get("Empresa")), "Pais": pais, "TipoCuenta": tipo, "Relacion": "Prospecto",
                "DentroGrupo": {"dentro": "Dentro", "fuera": "Fuera"}.get(norm(r.get("Dentro / Fuera del Grupo"))),
                "ResponsableCuentaNombre": limpio(r.get("Responsable")), "Origen": "Cliente actual" if norm(r.get("Origen (hoja)")).startswith("clientes actuales") else "Otro",
                "OrigenDetalle": f"Hoja de origen en el libro: {limpio(r.get('Origen (hoja)'))}" if limpio(r.get("Origen (hoja)")) else None}}
        else:
            cuentas[k]["IdLegado"] += f", {idl}"
        cu = cuentas[k]
        if limpio(r.get("Etapa")) == "Cliente activo":
            cu["campos"]["Relacion"] = "Cliente"
        serv = limpio(r.get("Servicio"))
        if serv and norm(serv) not in servicios:
            servicios[norm(serv)] = {"_ref": f"servicio{len(servicios) + 1}", "campos": {"Title": serv, "Activo": True}}
        contacto_ref = None
        if limpio(r.get("Contacto")):
            contacto_ref = f"contacto{len(contactos) + 1}"
            tel = limpio(r.get("Teléfono"))
            contactos.append({"_ref": contacto_ref, "IdLegado": idl, "campos": {
                "Title": limpio(r.get("Contacto")), "Cuenta": cu["_ref"], "Puesto": limpio(r.get("Puesto")), "Correo": limpio(r.get("Mail")),
                "Telefono": str(int(tel)) if isinstance(tel, float) else tel, "OrigenDato": "Libro del pipeline comercial", "Activo": True}})
        tipo_ingreso = TIPO_INGRESO.get(norm(r.get("One Shot / Recurrente")))
        monto = miles_a_unidades(r.get("Ingreso mensual / proyectado (USD K)"))
        prox, fprox = limpio(r.get("Próximo paso")), fecha(r.get("Fecha próximo paso"))
        if limpio(r.get("Etapa")) == "Cliente activo":
            contratos.append({"_ref": f"contrato{len(contratos) + 1}", "IdLegado": idl, "campos": {
                "Title": f"Contrato {idl}", "Cuenta": cu["_ref"], "Servicio": servicios[norm(serv)]["_ref"] if serv else None,
                "TipoIngreso": tipo_ingreso, "Moneda": "Dólares", "Honorario": monto, "FechaInicio": fecha(r.get("Fecha inicio contacto")),
                "FechaVencimiento": fprox if norm(prox) == norm("Renovación de contrato") else None, "EstadoContrato": "Vigente",
                "ResponsableCuentaNombre": limpio(r.get("Responsable"))}})
        else:
            etapa = limpio(r.get("Etapa"))
            o = {"_ref": f"oportunidad{len(oportunidades) + 1}", "IdLegado": idl, "campos": {
                "Title": f"{serv or 'Servicio por definir'} ({idl})", "Cuenta": cu["_ref"], "ContactoPrincipal": contacto_ref,
                "Servicio": servicios[norm(serv)]["_ref"] if serv else None, "Etapa": etapa if etapa in ETAPAS else None,
                "ResponsableNombre": limpio(r.get("Responsable")), "Prioridad": limpio(r.get("Prioridad")), "TipoIngreso": tipo_ingreso,
                "Moneda": "Dólares", "HonorarioEsperado": monto, "FechaEsperadaCierre": None, "ProximoPaso": prox, "FechaProximoPaso": fprox}}
            oportunidades.append(o)
            por_id[idl] = o
    for a in acerc:
        o = por_id.get(str(limpio(a.get("ID oportunidad"))))
        actividades.append({"_ref": f"actividad{len(actividades) + 1}", "campos": {
            "Title": limpio(a.get("Resumen / resultado")) or "Acercamiento del libro", "Cuenta": o["campos"]["Cuenta"] if o else None,
            "Oportunidad": o["_ref"] if o else None, "Fecha": fecha(a.get("Fecha")), "TipoActividad": TIPO_ACT.get(norm(a.get("Tipo de acercamiento"))),
            "Resultado": limpio(a.get("Resumen / resultado")), "SiguientePasoAcordado": limpio(a.get("Siguiente paso acordado")),
            "ResponsableNombre": limpio(a.get("Responsable"))}})

    # Pendientes: lo que SharePoint rechazaría al cargar (obligatorios, personas sin cuenta y criterios de salida)
    # Un responsable es una persona si trae nombre y apellido; «Grupo» no es una persona
    es_persona = lambda n: bool(n) and len(str(n).split()) >= 2
    def pend(lista, idl, motivo):
        pendientes.append({"lista": lista, "id_libro": idl, "motivo": motivo})
    for c in cuentas.values():
        for campo, motivo in (("Pais", "País vacío en el libro"), ("TipoCuenta", "Tipo de cliente vacío o sin equivalente"), ("ResponsableCuentaNombre", "Responsable vacío en el libro")):
            if not c["campos"].get(campo):
                pend("Cuentas", c["IdLegado"].split(",")[0], motivo)
        if c["campos"].get("ResponsableCuentaNombre") and not es_persona(c["campos"]["ResponsableCuentaNombre"]):
            pend("Cuentas", c["IdLegado"].split(",")[0], "Responsable que no es una persona («Grupo»): asignar una persona")
    for o in oportunidades:
        f = o["campos"]
        if not f.get("ResponsableNombre"):
            pend("Oportunidades", o["IdLegado"], "Responsable vacío en el libro")
        elif not es_persona(f["ResponsableNombre"]):
            pend("Oportunidades", o["IdLegado"], "Responsable que no es una persona («Grupo»): asignar una persona")
        falta = faltantes_etapa(f)
        if falta:
            pend("Oportunidades", o["IdLegado"], "Criterio de salida de la etapa: falta " + ", ".join(falta))
    for c in contratos:
        if not c["campos"].get("TipoIngreso"):
            pend("Contratos", c["IdLegado"], "Tipo de ingreso vacío en el libro (obligatorio en la lista)")
        if not c["campos"].get("FechaVencimiento"):
            pend("Contratos", c["IdLegado"], "Sin fecha de vencimiento (el libro no tiene «Renovación de contrato» con fecha)")
    for c in contactos:
        if c["campos"].get("Correo") and "@" not in c["campos"]["Correo"]:
            pend("Contactos", c["IdLegado"], "Correo sin «@»")

    modelo = {"Cuentas": list(cuentas.values()), "Contactos": contactos, "CatalogoServicios": list(servicios.values()), "Oportunidades": oportunidades, "Actividades": actividades, "Contratos": contratos}
    conc = {
        "filas_libro": len(pipe),
        "cuentas": len(cuentas), "contactos": len(contactos), "servicios": len(servicios), "actividades": len(actividades),
        "contratos": len(contratos), "oportunidades": len(oportunidades),
        "oportunidades_abiertas": sum(1 for o in oportunidades if o["campos"]["Etapa"] not in ("Cerrado ganado", "Cerrado perdido")),
        "etapas": dict(Counter(o["campos"]["Etapa"] for o in oportunidades)),
        "recurrente_mensual_libro_miles": round(sum(float(r.get("Ingreso mensual / proyectado (USD K)") or 0) for r in pipe if limpio(r.get("Etapa")) == "Cliente activo" and norm(r.get("One Shot / Recurrente")) == "recurrente"), 2),
        "recurrente_mensual_modelo_miles": round(sum(c["campos"]["Honorario"] or 0 for c in contratos if c["campos"]["TipoIngreso"] == "Mensual recurrente") / 1000, 2),
        "una_vez_o_sin_tipo_modelo_miles": round(sum(c["campos"]["Honorario"] or 0 for c in contratos if c["campos"]["TipoIngreso"] != "Mensual recurrente") / 1000, 2),
        "honorario_oportunidades_modelo_miles": round(sum(o["campos"]["HonorarioEsperado"] or 0 for o in oportunidades) / 1000, 2),
        "oportunidades_con_monto": sum(1 for o in oportunidades if o["campos"]["HonorarioEsperado"] is not None),
        "contactos_con_correo": sum(1 for c in contactos if c["campos"]["Correo"]), "contactos_con_telefono": sum(1 for c in contactos if c["campos"]["Telefono"]),
        "pendientes_por_lista": dict(Counter(p["lista"] for p in pendientes)),
        "oportunidades_que_rechazaria_la_validacion_de_lista": sorted({p["id_libro"] for p in pendientes if p["motivo"].startswith("Criterio de salida")}),
    }
    comprobaciones = [
        ("Filas del libro", ESPERADO["filas"], conc["filas_libro"]),
        ("Cuentas (empresas distintas)", ESPERADO["cuentas"], conc["cuentas"]),
        ("Contratos de cartera («Cliente activo»)", ESPERADO["contratos"], conc["contratos"]),
        ("Oportunidades abiertas", ESPERADO["oportunidades_abiertas"], conc["oportunidades_abiertas"]),
        ("Ingreso recurrente mensual del libro (miles de dólares)", ESPERADO["recurrente_mensual_miles"], conc["recurrente_mensual_libro_miles"]),
        ("Ingreso recurrente mensual en el modelo (miles de dólares)", ESPERADO["recurrente_mensual_miles"], conc["recurrente_mensual_modelo_miles"]),
        ("Filas = contratos + oportunidades", conc["filas_libro"], conc["contratos"] + conc["oportunidades"]),
    ]
    return modelo, conc, comprobaciones, pendientes


MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"]
fecha_larga = lambda d: f"{d.day} de {MESES[d.month - 1]} de {d.year}"
miles_txt = lambda x: f"{x:,.1f}".rstrip("0").rstrip(".")


def dentro_de(ruta, carpeta):
    try:
        Path(ruta).resolve().relative_to(Path(carpeta).resolve())
        return True
    except ValueError:
        return False


def escribir_reporte(carpeta, conc, comprobaciones, pendientes, huella):
    carpeta = Path(carpeta).resolve()  # sin «..» la ruta no rebasa el límite de longitud de Windows
    carpeta.mkdir(parents=True, exist_ok=True)
    ok = sum(1 for _, e, o in comprobaciones if e == o)
    lineas = [
        "# Conciliación de la migración del libro del pipeline (modo simulado)", "",
        f"Elaboró: Leonardo Ramírez · Fecha: {fecha_larga(dt.date.today())} · Huella SHA-256 del libro: `{huella}`", "",
        "Reporte sin datos personales: sólo conteos, sumas e identificadores del libro. El resultado completo de la conversión quedó en la carpeta temporal del equipo, fuera de OneDrive y del repositorio.", "",
        f"## Comprobaciones antes y después ({ok} de {len(comprobaciones)})", "",
        "| Comprobación | Esperado | Obtenido | Resultado |", "| --- | --- | --- | --- |",
        *[f"| {n} | {e} | {o} | {'Cuadra' if e == o else 'No cuadra'} |" for n, e, o in comprobaciones], "",
        "## Lo que se convirtió", "",
        "| Lista | Elementos |", "| --- | --- |",
        *[f"| {n} | {conc[k]} |" for n, k in (("Cuentas", "cuentas"), ("Contactos", "contactos"), ("Catálogo de servicios", "servicios"), ("Oportunidades", "oportunidades"), ("Actividades", "actividades"), ("Contratos", "contratos"))], "",
        f"Montos en unidades completas (libro por 1,000): contratos recurrentes {miles_txt(conc['recurrente_mensual_modelo_miles'])} miles de dólares al mes; de una sola vez o sin tipo {miles_txt(conc['una_vez_o_sin_tipo_modelo_miles'])} miles; honorario de oportunidades {miles_txt(conc['honorario_oportunidades_modelo_miles'])} miles en {conc['oportunidades_con_monto']} oportunidades con monto.", "",
        "## Lo que SharePoint rechazaría al cargar", "",
        "| Lista | Pendientes |", "| --- | --- |", *[f"| {k} | {v} |" for k, v in sorted(conc["pendientes_por_lista"].items())], "",
        "| Lista | Identificador del libro | Motivo |", "| --- | --- | --- |", *[f"| {p['lista']} | {p['id_libro']} | {p['motivo']} |" for p in pendientes], "",
        "Ninguno de estos datos se inventa en la migración: se corrigen con la Gerencia Comercial antes de cargar (por ejemplo, la fecha esperada de cierre, que el libro no tiene).",
    ]
    (carpeta / "Conciliacion_migracion_simulada.md").write_text("\n".join(lineas) + "\n", encoding="utf-8")
    (carpeta / "conciliacion_migracion_simulada.json").write_text(json.dumps({"comprobaciones": [{"comprobacion": n, "esperado": e, "obtenido": o, "cuadra": e == o} for n, e, o in comprobaciones], "conteos": conc, "pendientes": pendientes}, ensure_ascii=False, indent=2), encoding="utf-8")
    return ok


def main():
    a = argparse.ArgumentParser(description="Convierte el libro del pipeline al modelo de listas (modo simulado).")
    a.add_argument("--libro", required=True, help="Ruta del libro .xlsb del pipeline")
    a.add_argument("--reporte", help="Carpeta donde escribir el reporte de conciliación (sin datos personales)")
    a.add_argument("--simular", action="store_true", default=True, help="Único modo disponible: no escribe en SharePoint")
    args = a.parse_args()
    import hashlib
    libro = Path(args.libro)
    huella = hashlib.sha256(libro.read_bytes()).hexdigest()
    esquema = json.loads((RAIZ / "esquema" / "listas.json").read_text(encoding="utf-8"))
    modelo, conc, comprobaciones, pendientes = convertir(leer_libro(libro), esquema)
    temporal = Path(os.environ.get("LOCALAPPDATA", os.environ.get("TEMP", "."))) / "Temp" / "sistema_comercial_migracion"
    onedrive = [os.environ.get(k) for k in ("OneDrive", "OneDriveCommercial", "OneDriveConsumer") if os.environ.get(k)]
    if any(dentro_de(temporal, o) for o in onedrive) or dentro_de(temporal, RAIZ):
        raise SystemExit("La carpeta temporal está dentro de OneDrive o del repositorio: no se escribe el resultado con datos personales.")
    temporal.mkdir(parents=True, exist_ok=True)
    salida = temporal / f"migracion_{dt.datetime.now():%Y%m%d_%H%M%S}.json"
    salida.write_text(json.dumps({"origen_sha256": huella, "modelo": modelo, "conciliacion": conc, "pendientes": pendientes}, ensure_ascii=False, indent=2), encoding="utf-8")
    ok = sum(1 for _, e, o in comprobaciones if e == o)
    print(f"Libro leído (SHA-256 {huella[:8]}…{huella[-6:]}): {conc['filas_libro']} filas")
    for n, e, o in comprobaciones:
        print(f"  {'Cuadra   ' if e == o else 'NO CUADRA'} {n}: esperado {e}, obtenido {o}")
    print(f"Comprobaciones: {ok} de {len(comprobaciones)}. Pendientes antes de cargar: {len(pendientes)} ({conc['pendientes_por_lista']}).")
    print(f"Resultado con datos personales en la carpeta temporal: {salida}")
    if args.reporte:
        escribir_reporte(args.reporte, conc, comprobaciones, pendientes, huella)
        print(f"Reporte de conciliación sin datos personales en: {args.reporte}")
    sys.exit(0 if ok == len(comprobaciones) else 1)


if __name__ == "__main__":
    main()
