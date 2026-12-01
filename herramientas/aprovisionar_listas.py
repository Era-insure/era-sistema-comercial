# -*- coding: utf-8 -*-
"""Aprovisiona las 8 listas del sistema comercial a partir de esquema/listas.json (versión 2:
Cuentas, Contactos, Oportunidades, Actividades, Contratos, Movimientos, CatalogoEtapas y
CatalogoServicios).

Nombres: cada lista se crea como «nombre_sharepoint» del esquema más el sufijo del ambiente
(ComCuentasPrueba, ComEtapasPrueba…). El script se niega a crear o modificar una lista cuyo nombre no
empiece con «Com», para no tocar listas de otros frentes del mismo sitio.

Modos:
  * SIMULADO (por omisión): sólo imprime lo que haría, sin conectarse a nada.
  * --plan-rest <archivo.json>: escribe la lista ORDENADA de llamadas a la API REST de SharePoint
    (crear lista, CreateFieldAsXml con el SchemaXml de cada columna, índices, título único,
    validación de lista con nombres visibles, 50 versiones, catálogos de etapas y servicios y, al
    final, permisos de prueba) para que un flujo con «Enviar una solicitud HTTP a SharePoint» y la
    conexión del administrador las ejecute en orden. No se conecta a nada.
  * --ejecutar: escribe con tokens de Azure CLI. El coordinador comprobó antes de las 16:12 del 30
    de noviembre de 2026 que el token de Graph de Azure CLI no trae permisos de sitios y que SharePoint
    rechaza el de Azure CLI, así que en ERA este modo no funciona hoy; se conserva para un inquilino
    que sí lo permita.
Con un sufijo distinto de «Prueba» se exige --produccion-aprobada.

Es idempotente: si una lista ya existe no la vuelve a crear; si una columna ya existe no la vuelve a
agregar; los catálogos sólo se cargan en una lista recién creada. Así puede correrse otra vez después
de una falla sin duplicar nada.

Fases:
  1. Microsoft Graph (token de Azure CLI para https://graph.microsoft.com): crear cada lista con sus
     columnas (obligatorias, únicas, indexadas, opciones, número con mínimo y máximo, fecha, sí o no,
     búsqueda, persona, hipervínculo, valor predeterminado y validación de columna), ajustar el
     título y cargar el catálogo de etapas.
  2. API REST de SharePoint (token de Azure CLI para https://<servidor>.sharepoint.com): validación
     de lista con los nombres VISIBLES de las columnas (así la pide SharePoint) y control de
     versiones (50 versiones principales).
  3. Sólo con --permisos y --grupos <archivo.json>: romper la herencia de cada lista (copiando los
     permisos actuales, para no dejar fuera a quien corre el script) y asignar a cada grupo de Entra ID
     el nivel de la matriz. El archivo trae {"Registra": "<id de objeto del grupo>", "Consulta": "…",
     "Administra": "…"}. Quitar después a Visitantes o Miembros del sitio, si no deben leer, es una
     decisión del administrador y se hace a mano.

Por probar en el primer uso (no confirmado en documentación oficial): que Azure CLI entregue el token
de SharePoint sin consentimiento adicional y que la validación de lista acepte la fórmula traducida.

Uso, desde la raíz del repositorio (Python 3.10 o superior, sin dependencias externas):
  python -X utf8 herramientas/aprovisionar_listas.py --sitio "<servidor>.sharepoint.com:/sites/<sitio>"
  python -X utf8 herramientas/aprovisionar_listas.py --sufijo Prueba --plan-rest plan_rest_comercial.json
  python -X utf8 herramientas/aprovisionar_listas.py --sitio ... --sufijo Prueba --ejecutar --salida ids_listas.json
"""
import argparse
import json
import re
import subprocess
import sys
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[1]
GRAPH = "https://graph.microsoft.com/v1.0"
# Orden de creación: primero las listas a las que apuntan las búsquedas
ORDEN = ["CatalogoEtapas", "CatalogoServicios", "Cuentas", "Contactos", "Oportunidades", "Actividades", "Contratos", "Movimientos"]
ID_COLUMNA_TITULO = "fa564e0f-0c70-4ab9-b863-0177e6ddd247"  # identificador fijo de «Title» en SharePoint
TIPO_ROL = {"Leer": 2, "Colaborar": 3, "Control total": 5}  # RoleTypeKind: Reader, Contributor, Administrator


def definicion_columna(col, ids_listas):
    """Columna del esquema -> columnDefinition de Graph."""
    d = {"name": col["interno"], "displayName": col["visible"], "required": bool(col.get("obligatorio")), "indexed": bool(col.get("indexado"))}
    t = col["tipo"]
    if t == "texto":
        d["text"] = {"allowMultipleLines": False, "maxLength": 255}
    elif t == "texto_largo":
        d["text"] = {"allowMultipleLines": True, "textType": "plain", "linesForEditing": 6}
    elif t == "opcion":
        d["choice"] = {"choices": col["opciones"], "displayAs": "dropDownMenu", "allowTextEntry": False}
    elif t == "numero":
        d["number"] = {k: v for k, v in (("minimum", col.get("minimo")), ("maximum", col.get("maximo"))) if v is not None}
    elif t == "fecha":
        d["dateTime"] = {"format": "dateOnly", "displayAs": "standard"}
    elif t == "fecha_hora":
        d["dateTime"] = {"format": "dateTime", "displayAs": "standard"}
    elif t == "si_no":
        d["boolean"] = {}
    elif t == "hipervinculo":
        d["hyperlinkOrPicture"] = {"isPicture": False}
    elif t == "persona":
        d["personOrGroup"] = {"allowMultipleSelection": False, "chooseFromType": "peopleOnly"}
    elif t == "busqueda":
        d["lookup"] = {"listId": ids_listas.get(col["lista_origen"], f"<id de la lista {col['lista_origen']}>"), "columnName": "Title"}
    else:
        raise ValueError(f"Tipo de columna desconocido: {t}")
    if "predeterminado" in col:
        v = col["predeterminado"]
        d["defaultValue"] = {"value": ("1" if v else "0") if isinstance(v, bool) else str(v)}
    if col.get("validacion"):
        d["validation"] = {"formula": formula_visible(col["validacion"], [col]), "defaultLanguage": "es-MX",
                           "descriptions": [{"languageTag": "es-MX", "description": f"El valor de «{col['visible']}» no es válido."}]}
    return d


def formula_visible(formula, columnas):
    """SharePoint escribe las fórmulas con los nombres visibles de las columnas."""
    mapa = {c["interno"]: c["visible"] for c in columnas}
    return re.sub(r"\[([^\]]+)\]", lambda m: f"[{mapa.get(m.group(1), m.group(1))}]", formula)


PREFIJO = "Com"


def nombre_sp(esquema, nombre, sufijo):
    """Nombre de la lista en SharePoint: «nombre_sharepoint» del esquema más el sufijo."""
    l = next(x for x in esquema["listas"] if x["nombre"] == nombre)
    n = l.get("nombre_sharepoint", nombre) + sufijo
    if not n.startswith(PREFIJO):
        raise SystemExit(f"La lista «{n}» no empieza con «{PREFIJO}»: el aprovisionamiento no toca listas de otros frentes.")
    return n


def carga_inicial(l):
    """Elementos iniciales de un catálogo: el título sale de «Etapa» o «Servicio»."""
    for fila in l.get("carga_inicial", []):
        titulo = fila.get("Etapa") or fila.get("Servicio")
        yield titulo, {"Title": titulo, **{k: v for k, v in fila.items() if k not in ("Etapa", "Servicio") and v is not None}}


def plan(esquema, sufijo):
    """Lista ordenada de operaciones: (fase, lista, clave, cuerpo, descripción)."""
    listas = {l["nombre"]: l for l in esquema["listas"]}
    assert sorted(listas) == sorted(ORDEN), f"El esquema debe tener exactamente estas 8 listas: {ORDEN}"
    ops = []
    for nombre in ORDEN:
        l = listas[nombre]
        visible = nombre_sp(esquema, nombre, sufijo)
        for c in l["columnas"]:
            if c["tipo"] == "busqueda":
                assert c["lista_origen"] in listas, f"{nombre}.{c['interno']} apunta a una lista que no existe"
                assert ORDEN.index(c["lista_origen"]) < ORDEN.index(nombre), f"{c['lista_origen']} debe crearse antes que {nombre}"
        simples = [c for c in l["columnas"] if c["tipo"] != "busqueda"]
        ops.append(("graph", nombre, "lista", {"displayName": visible, "description": l["descripcion"], "list": {"template": "genericList"},
                                               "columns": [definicion_columna(c, {}) for c in simples]}, f"Crear la lista «{visible}» con {len(simples)} columnas"))
        for c in l["columnas"]:
            if c["tipo"] == "busqueda":
                ops.append(("graph", nombre, "busqueda", c, f"Agregar la búsqueda «{c['visible']}» de {visible} hacia {nombre_sp(esquema, c['lista_origen'], sufijo)}"))
        t = l["titulo"]
        ops.append(("graph", nombre, "titulo", {"displayName": t["visible"], "required": bool(t.get("obligatorio")), "indexed": bool(t.get("indexado") or t.get("unico")), "enforceUniqueValues": bool(t.get("unico"))},
                    f"Título de {visible}: «{t['visible']}»" + (", único e indexado" if t.get("unico") else "")))
        for titulo, campos in carga_inicial(l):
            ops.append(("graph", nombre, "elemento", {"fields": campos}, f"Cargar «{titulo}» en {visible}"))
        if l.get("validacion_de_lista"):
            v = l["validacion_de_lista"]
            ops.append(("sharepoint", nombre, "validacion", {"ValidationFormula": formula_visible(v["formula"], l["columnas"]), "ValidationMessage": v["mensaje"]}, f"Validación de lista de {visible}"))
        ops.append(("sharepoint", nombre, "versiones", {"EnableVersioning": True, "MajorVersionLimit": 50}, f"Control de versiones en {visible} (50 versiones principales)"))
    roles = [k for k in esquema["permisos_sharepoint"]["matriz"][0] if k != "lista"]
    for fila in esquema["permisos_sharepoint"]["matriz"]:
        visible = nombre_sp(esquema, fila["lista"], sufijo)
        ops.append(("permisos", fila["lista"], "herencia", None, f"Romper la herencia de {visible} copiando los permisos actuales"))
        for rol in roles:
            nivel = fila[rol]
            if nivel.startswith("Sin acceso"):
                ops.append(("nota", fila["lista"], "-", None, f"{rol}: sin acceso a {visible} (no se asigna nada)"))
            else:
                ops.append(("permisos", fila["lista"], "asignar", {"rol": rol, "nivel": nivel}, f"ERA Comercial - {rol}: «{nivel}» en {visible}"))
    return ops


def xml(s):
    return str(s).replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace('"', "&quot;")


def schema_xml(col, sufijo, esquema):
    """SchemaXml de CreateFieldAsXml para una columna del esquema."""
    a = {"Name": col["interno"], "StaticName": col["interno"], "DisplayName": col["visible"], "Required": "TRUE" if col.get("obligatorio") else "FALSE"}
    if col.get("indexado"):
        a["Indexed"] = "TRUE"
    hijos = ""
    t = col["tipo"]
    if t == "texto":
        a.update(Type="Text", MaxLength="255")
    elif t == "texto_largo":
        a.update(Type="Note", NumLines="6", RichText="FALSE")
    elif t == "opcion":
        a.update(Type="Choice", Format="Dropdown", FillInChoice="FALSE")
        hijos += "<CHOICES>" + "".join(f"<CHOICE>{xml(o)}</CHOICE>" for o in col["opciones"]) + "</CHOICES>"
    elif t == "numero":
        a["Type"] = "Number"
        if col.get("minimo") is not None:
            a["Min"] = str(col["minimo"])
        if col.get("maximo") is not None:
            a["Max"] = str(col["maximo"])
    elif t in ("fecha", "fecha_hora"):
        a.update(Type="DateTime", Format="DateOnly" if t == "fecha" else "DateTime")
    elif t == "si_no":
        a["Type"] = "Boolean"
    elif t == "hipervinculo":
        a.update(Type="URL", Format="Hyperlink")
    elif t == "persona":
        a.update(Type="User", List="UserInfo", ShowField="ImnName", UserSelectionMode="PeopleOnly", UserSelectionScope="0")
    elif t == "busqueda":
        a.update(Type="Lookup", List="{{id:" + nombre_sp(esquema, col["lista_origen"], sufijo) + "}}", ShowField="Title")
    if "predeterminado" in col:
        v = col["predeterminado"]
        hijos += "<Default>" + ((("1" if v else "0") if isinstance(v, bool) else xml(v))) + "</Default>"
    if col.get("validacion"):
        mensaje = xml("El valor de «" + col["visible"] + "» no es válido.")
        hijos += '<Validation Message="' + mensaje + '">' + xml(formula_visible(col["validacion"], [col])) + "</Validation>"
    attrs = " ".join(k + '="' + xml(v) + '"' for k, v in a.items())
    return ("<Field " + attrs + ">" + hijos + "</Field>") if hijos else ("<Field " + attrs + " />")


def plan_rest(esquema, sufijo):
    """Llamadas a la API REST de SharePoint, en orden, para un flujo con la conexión del administrador.
    Las rutas son relativas al sitio; {{id:Lista}}, {{idMiembros}} e {{idVisitantes}} se sustituyen con
    lo que guardan los pasos anteriores."""
    verb = {"Accept": "application/json;odata=nometadata", "Content-Type": "application/json;odata=verbose"}
    nometa = {"Accept": "application/json;odata=nometadata", "Content-Type": "application/json;odata=nometadata"}
    merge = {**verb, "X-HTTP-Method": "MERGE", "IF-MATCH": "*"}
    pasos = []

    def paso(desc, metodo, url, cuerpo=None, enc=None, guardar=None, condicion=None, ignorar=None):
        d = {"paso": len(pasos) + 1, "descripcion": desc, "metodo": metodo, "url": url, "encabezados": enc or verb, "cuerpo": cuerpo,
             "guardar": guardar, "condicion": condicion, "ignorar_estados": ignorar}
        pasos.append({k: v for k, v in d.items() if v is not None})

    listas = {l["nombre"]: l for l in esquema["listas"]}
    for nombre in ORDEN:
        l = listas[nombre]
        sp = nombre_sp(esquema, nombre, sufijo)
        g = "_api/web/lists/getbytitle('" + sp + "')"
        paso("¿Existe " + sp + "? Si ya existe, guardar su Id y omitir los pasos marcados «sólo si la lista es nueva»", "GET",
             "_api/web/lists?$filter=Title eq '" + sp + "'&$select=Id,Title", enc=nometa, guardar={"id:" + sp: "value[0].Id"})
        paso("Crear la lista " + sp, "POST", "_api/web/lists",
             {"__metadata": {"type": "SP.List"}, "BaseTemplate": 100, "Title": sp, "Description": l["descripcion"], "AllowContentTypes": True, "ContentTypesEnabled": False},
             guardar={"id:" + sp: "Id"}, condicion="sólo si la lista es nueva")
        for c in l["columnas"]:
            paso("Columna «" + c["visible"] + "» (" + c["interno"] + ") en " + sp, "POST", g + "/fields/createfieldasxml",
                 {"parameters": {"__metadata": {"type": "SP.XmlSchemaFieldCreationInformation"}, "SchemaXml": schema_xml(c, sufijo, esquema), "Options": 24}},
                 condicion="sólo si la columna no existe")
        ti = l["titulo"]
        extra = {"Indexed": True, "EnforceUniqueValues": True} if ti.get("unico") else ({"Indexed": True} if ti.get("indexado") else {})
        paso("Título de " + sp + ": «" + ti["visible"] + "»" + (", único e indexado" if ti.get("unico") else ""), "POST", g + "/fields/getbyinternalnameortitle('Title')",
             {"__metadata": {"type": "SP.Field"}, "Title": ti["visible"], "Required": bool(ti.get("obligatorio")), **extra}, enc=merge)
        cuerpo = {"__metadata": {"type": "SP.List"}, "EnableVersioning": True, "MajorVersionLimit": 50}
        if l.get("validacion_de_lista"):
            cuerpo.update(ValidationFormula=formula_visible(l["validacion_de_lista"]["formula"], l["columnas"]), ValidationMessage=l["validacion_de_lista"]["mensaje"])
        paso("50 versiones principales" + (" y validación de lista (criterios de salida)" if l.get("validacion_de_lista") else "") + " en " + sp, "POST", g, cuerpo, enc=merge)
        for titulo, campos in carga_inicial(l):
            paso("Cargar «" + titulo + "» en " + sp, "POST", g + "/items", campos, enc=nometa, condicion="sólo si la lista es nueva")
    paso("Identificador del grupo de Miembros del sitio", "GET", "_api/web/AssociatedMemberGroup?$select=Id,Title", enc=nometa, guardar={"idMiembros": "Id"})
    paso("Identificador del grupo de Visitantes del sitio", "GET", "_api/web/AssociatedVisitorGroup?$select=Id,Title", enc=nometa, guardar={"idVisitantes": "Id"})
    for nombre in ORDEN:
        sp = nombre_sp(esquema, nombre, sufijo)
        g = "_api/web/lists/getbytitle('" + sp + "')"
        paso("Permisos de prueba en " + sp + ": romper la herencia copiando los permisos del sitio", "POST", g + "/breakroleinheritance(copyRoleAssignments=true,clearSubscopes=true)")
        for grupo, var in (("Miembros", "idMiembros"), ("Visitantes", "idVisitantes")):
            paso("Quitar a " + grupo + " del sitio de " + sp + " (se conservan Propietarios)", "POST", g + "/roleassignments/getbyprincipalid({{" + var + "}})",
                 enc={**nometa, "X-HTTP-Method": "DELETE"}, ignorar=[404])
    return {"titulo": "Plan de llamadas REST de SharePoint para crear las listas del sistema comercial", "esquema_version": esquema.get("version"), "sufijo": sufijo,
            "instrucciones": ("Ejecutar en orden con «Enviar una solicitud HTTP a SharePoint» y la conexión del administrador, sobre el sitio de Información y Operación. "
                              "Antes de cada paso, sustituir {{id:Lista}}, {{idMiembros}} e {{idVisitantes}} por lo que guardaron los pasos anteriores (rutas JSON de «guardar»). "
                              "Respetar «condicion» y tolerar los estados de «ignorar_estados». Al terminar sólo tienen acceso los Propietarios del sitio y lo que se agregue a mano; "
                              "el front lee y escribe por flujos, que usan la conexión del administrador."),
            "pasos": pasos}


def token(recurso):
    r = subprocess.run(["az", "account", "get-access-token", "--resource", recurso, "--query", "accessToken", "-o", "tsv"], capture_output=True, text=True, shell=sys.platform == "win32")
    if r.returncode != 0 or not r.stdout.strip():
        raise SystemExit(f"Azure CLI no entregó token para {recurso}. Corre «az login» con una cuenta que administre el sitio.\n{r.stderr.strip()[:400]}")
    return r.stdout.strip()


def pedir(metodo, url, tok, cuerpo=None, sp=False):
    datos = json.dumps(cuerpo).encode("utf-8") if cuerpo is not None else None
    if sp:
        enc = {"Authorization": f"Bearer {tok}", "Accept": "application/json;odata=nometadata", "Content-Type": "application/json;odata=verbose"}
        if metodo == "MERGE":
            metodo, enc["X-HTTP-Method"], enc["IF-MATCH"] = "POST", "MERGE", "*"
    else:
        enc = {"Authorization": f"Bearer {tok}", "Accept": "application/json", "Content-Type": "application/json"}
    req = urllib.request.Request(url, data=datos, method=metodo, headers=enc)
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            texto = r.read().decode("utf-8")
            return json.loads(texto) if texto else {}
    except urllib.error.HTTPError as e:
        raise SystemExit(f"{metodo} {url} respondió {e.code}: {e.read().decode('utf-8', 'replace')[:600]}")


def ejecutar(ops, esquema, sitio, sufijo, permisos, grupos, salida):
    tg = token("https://graph.microsoft.com")
    s = pedir("GET", f"{GRAPH}/sites/{sitio}", tg)
    sitio_id, web = s["id"], s["webUrl"]
    print(f"Sitio: {s.get('displayName')} · {web}")
    existentes = {l["displayName"]: l["id"] for l in pedir("GET", f"{GRAPH}/sites/{sitio_id}/lists?$select=id,displayName&$top=999", tg).get("value", [])}
    ids, nuevas = {}, set()
    columnas_de = {}
    for fase, nombre, clave, cuerpo, desc in ops:
        if fase != "graph":
            continue
        base = f"{GRAPH}/sites/{sitio_id}/lists"
        if clave == "lista":
            if not cuerpo["displayName"].startswith(PREFIJO):
                raise SystemExit(f"Se niega a tocar «{cuerpo['displayName']}»: no empieza con «{PREFIJO}».")
            if cuerpo["displayName"] in existentes:
                ids[nombre] = existentes[cuerpo["displayName"]]
                print(f"Ya existe, no se crea: {desc}")
            else:
                ids[nombre] = pedir("POST", base, tg, cuerpo)["id"]
                nuevas.add(nombre)
                print(f"Hecho: {desc} -> {ids[nombre]}")
            columnas_de[nombre] = {c["name"] for c in pedir("GET", f"{base}/{ids[nombre]}/columns?$select=name&$top=999", tg).get("value", [])}
            # Columnas que falten en una lista que ya existía
            for c in cuerpo["columns"]:
                if c["name"] not in columnas_de[nombre]:
                    pedir("POST", f"{base}/{ids[nombre]}/columns", tg, c)
                    print(f"Hecho: columna «{c['displayName']}» agregada a {cuerpo['displayName']}")
        elif clave == "busqueda":
            if cuerpo["interno"] in columnas_de[nombre]:
                print(f"Ya existe, no se agrega: {desc}")
                continue
            pedir("POST", f"{base}/{ids[nombre]}/columns", tg, definicion_columna(cuerpo, ids))
            print(f"Hecho: {desc}")
        elif clave == "titulo":
            pedir("PATCH", f"{base}/{ids[nombre]}/columns/{ID_COLUMNA_TITULO}", tg, cuerpo)
            print(f"Hecho: {desc}")
        elif clave == "elemento":
            if nombre not in nuevas:
                print(f"Se omite (la lista ya existía): {desc}")
                continue
            pedir("POST", f"{base}/{ids[nombre]}/items", tg, cuerpo)
            print(f"Hecho: {desc}")
    # Fase 2: SharePoint REST
    servidor = urllib.parse.urlparse(web).netloc
    try:
        ts = token(f"https://{servidor}")
    except SystemExit as e:
        print(f"\nFase 2 sin token de SharePoint ({e}). Hazla a mano: validación de lista de Oportunidades{sufijo} y control de versiones en las 8 listas, con los valores que imprime el modo simulado.")
        ts = None
    if ts:
        for fase, nombre, clave, cuerpo, desc in ops:
            if fase != "sharepoint":
                continue
            pedir("MERGE", f"{web}/_api/web/lists(guid'{ids[nombre]}')", ts, {"__metadata": {"type": "SP.List"}, **cuerpo}, sp=True)
            print(f"Hecho: {desc}")
        if permisos:
            roles_def = {n: pedir("GET", f"{web}/_api/web/roledefinitions/getbytype({t})", ts, sp=True)["Id"] for n, t in TIPO_ROL.items()}
            principal = {}
            for rol, grupo in grupos.items():
                r = pedir("POST", f"{web}/_api/web/ensureuser", ts, {"logonName": f"c:0t.c|tenant|{grupo}"}, sp=True)
                principal[rol] = r["Id"]
            for fase, nombre, clave, cuerpo, desc in ops:
                if fase != "permisos":
                    continue
                lista = f"{web}/_api/web/lists(guid'{ids[nombre]}')"
                if clave == "herencia":
                    pedir("POST", f"{lista}/breakroleinheritance(copyRoleAssignments=true,clearSubscopes=true)", ts, sp=True)
                elif clave == "asignar":
                    if cuerpo["rol"] not in principal:
                        print(f"Sin grupo para {cuerpo['rol']} en --grupos: se omite «{desc}»")
                        continue
                    pedir("POST", f"{lista}/roleassignments/addroleassignment(principalid={principal[cuerpo['rol']]},roledefid={roles_def[cuerpo['nivel']]})", ts, sp=True)
                print(f"Hecho: {desc}")
        else:
            print("\nPermisos no aplicados (falta --permisos con --grupos). Las listas heredan los permisos del sitio.")
    print("\nIdentificadores para config/config.<ambiente>.js (sharepoint.listas):")
    print(json.dumps(ids, ensure_ascii=False, indent=2))
    if salida:
        Path(salida).write_text(json.dumps({"sitio": web, "sitioId": sitio_id, "sufijo": sufijo, "listas": ids}, ensure_ascii=False, indent=2), encoding="utf-8")
        print(f"Guardados en {salida}")


def main():
    a = argparse.ArgumentParser(description="Aprovisiona las listas del sistema comercial desde esquema/listas.json (simulado por omisión).")
    a.add_argument("--sitio", default="<servidor>.sharepoint.com:/sites/<sitio>", help="Ruta del sitio para Graph («servidor.sharepoint.com:/sites/nombre»)")
    a.add_argument("--sufijo", default="Prueba", help="Sufijo de las listas del ambiente (por omisión «Prueba»)")
    a.add_argument("--esquema", default=str(RAIZ / "esquema" / "listas.json"))
    modo = a.add_mutually_exclusive_group()
    modo.add_argument("--simular", action="store_true", default=True, help="Sólo imprimir lo que haría (por omisión)")
    modo.add_argument("--ejecutar", action="store_true", help="Escribir en SharePoint con los tokens de Azure CLI")
    a.add_argument("--permisos", action="store_true", help="También romper la herencia y asignar los grupos (requiere --grupos)")
    a.add_argument("--grupos", help="JSON con el identificador de objeto de Entra ID de cada grupo: {\"Registra\": \"…\", \"Consulta\": \"…\", \"Administra\": \"…\"}")
    a.add_argument("--produccion-aprobada", action="store_true", help="Permite un sufijo distinto de «Prueba» (decisión del administrador)")
    a.add_argument("--salida", help="Archivo JSON donde guardar los identificadores de las listas creadas")
    a.add_argument("--plan-rest", help="Escribir en este archivo el plan ordenado de llamadas REST de SharePoint (no se conecta)")
    a.add_argument("--json", action="store_true", help="Imprimir el plan completo en JSON")
    args = a.parse_args()
    esquema = json.loads(Path(args.esquema).read_text(encoding="utf-8"))
    ops = plan(esquema, args.sufijo)
    n_col = sum(len(l["columnas"]) + 1 for l in esquema["listas"])
    print(f"Esquema versión {esquema.get('version')}: {len(esquema['listas'])} listas y {n_col} columnas contando el título; sufijo «{args.sufijo}»; sitio {args.sitio}")
    print(f"Plan: {sum(1 for o in ops if o[0] == 'graph')} operaciones de Graph, {sum(1 for o in ops if o[0] == 'sharepoint')} de SharePoint, {sum(1 for o in ops if o[0] == 'permisos')} de permisos (sólo con --permisos) y {sum(1 for o in ops if o[0] == 'nota')} notas.")
    if args.json:
        print(json.dumps([{"fase": f, "lista": n, "clave": k, "cuerpo": c, "descripcion": d} for f, n, k, c, d in ops], ensure_ascii=False, indent=2))
    else:
        for f, n, k, c, d in ops:
            print(f"[{f}] {d}")
    if args.plan_rest:
        if args.sufijo != "Prueba" and not args.produccion_aprobada:
            raise SystemExit("Con un sufijo distinto de «Prueba» hace falta --produccion-aprobada (decisión del administrador).")
        pr = plan_rest(esquema, args.sufijo)
        Path(args.plan_rest).write_text(json.dumps(pr, ensure_ascii=False, indent=2), encoding="utf-8")
        print(f"\nPlan REST con {len(pr['pasos'])} pasos escrito en {args.plan_rest} (no se conectó a nada).")
        return
    if not args.ejecutar:
        print("\nModo simulado: no se conectó a nada. Para escribir, --ejecutar o --plan-rest.")
        return
    if args.sufijo != "Prueba" and not args.produccion_aprobada:
        raise SystemExit("Con un sufijo distinto de «Prueba» hace falta --produccion-aprobada (decisión del administrador).")
    if "<" in args.sitio:
        raise SystemExit("Falta --sitio con la ruta real del sitio.")
    grupos = {}
    if args.permisos:
        if not args.grupos:
            raise SystemExit("--permisos requiere --grupos con los identificadores de los grupos de Entra ID.")
        grupos = json.loads(Path(args.grupos).read_text(encoding="utf-8"))
    ejecutar(ops, esquema, args.sitio, args.sufijo, args.permisos, grupos, args.salida)


if __name__ == "__main__":
    main()
