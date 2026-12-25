// Servidor simulado en memoria para el modo de demostración y las pruebas. Responde como
// Microsoft Graph sobre listas de SharePoint (mismas rutas, formas de respuesta, etiquetas de
// entidad, versiones, paginación con @odata.nextLink y lotes de hasta 20) y aplica, como lo
// haría SharePoint, lo que está en esquema/listas.json: la MISMA matriz de permisos por lista y
// rol, las columnas obligatorias, las opciones, los mínimos y máximos, los valores únicos, la
// validación de columna y la validación de lista. Cuando algo no se permite responde 403
// «accessDenied», 400 con el mensaje de la validación o 412 si la etiqueta de entidad cambió.
// Nada se guarda en el navegador: al recargar la página los datos vuelven al plan inicial.
import { compilarFormula } from "../formulas.js";
import { capacidades, diferencias } from "../modelo.js";
import { planDeCarga, USUARIOS_DEMO, SERVICIOS_DEMO } from "./datos_sinteticos.js";

export const MENSAJE_ACCESO_DENEGADO = "Acceso denegado. No tienes permiso para realizar esta acción o para obtener acceso a este recurso.";
const SOLO_LECTURA = new Set(["id", "Created", "Modified", "AuthorLookupId", "EditorLookupId", "_UIVersionString", "Attachments", "ContentType", "@odata.etag"]);
const ZONA = "T06:00:00Z"; // Las fechas sin hora llegan de Graph como medianoche del sitio en UTC (sitio en la Ciudad de México)

class ErrorSimulado extends Error {
  constructor(estado, codigo, mensaje) { super(mensaje); this.estado = estado; this.codigo = codigo; }
}

const USUARIOS_SITIO = { nombre: "UsuariosSitio", titulo: { visible: "Nombre", obligatorio: true }, columnas: [{ interno: "EMail", visible: "Correo", tipo: "texto" }] };

export function crearServidorSimulado({ esquema, base = "https://graph.microsoft.com/v1.0", sitio, listas = {}, tamanoPagina = 25, latenciaMs = 0, hoyDia, ahora = () => new Date() }) {
  const defs = new Map(esquema.listas.map(l => [l.nombre, l]));
  defs.set("UsuariosSitio", USUARIOS_SITIO);
  const matriz = [...esquema.permisos_sharepoint.matriz, { lista: "UsuariosSitio", Registra: "Leer", Consulta: "Leer", Administra: "Leer" }];
  const segmentoALista = new Map(Object.entries(listas).map(([k, v]) => [String(v).toLowerCase(), k]));
  for (const n of defs.keys()) if (!segmentoALista.has(n.toLowerCase())) segmentoALista.set(n.toLowerCase(), n);
  const SITIO_ID = "demo.sharepoint.example,00000000-0000-4000-8000-000000000001,00000000-0000-4000-8000-000000000002";
  const usuarios = USUARIOS_DEMO.map(u => ({ ...u }));
  if (!usuarios.some(u => u.interno)) throw new Error("Falta la cuenta dueña de los flujos en los datos de demostración.");
  const porSitioId = new Map(usuarios.map(u => [u.id, u]));
  const porOid = new Map(usuarios.map(u => [u.oid, u]));
  const tablas = new Map([...defs.keys()].map(n => [n, { items: new Map(), sig: 1 }]));
  const versiones = new Map();
  const validadores = new Map();
  let limitacion = null;
  const bitacoraSolicitudes = [];

  /* ---------- Columnas y validación ---------- */
  const columnasDe = def => [{ interno: "Title", visible: def.titulo.visible, tipo: "texto", obligatorio: !!def.titulo.obligatorio, unico: !!def.titulo.unico }, ...def.columnas];
  const columna = (def, interno) => columnasDe(def).find(c => c.interno === interno);
  function compilado(clave, formula) {
    if (!validadores.has(clave)) validadores.set(clave, compilarFormula(formula));
    return validadores.get(clave);
  }
  const vacio = v => v == null || v === "";
  const soloFecha = v => (vacio(v) ? null : String(v).slice(0, 10));

  function coercer(def, col, v) {
    if (vacio(v)) return null;
    const malo = msg => { throw new ErrorSimulado(400, "invalidRequest", msg); };
    switch (col.tipo) {
      case "texto": if (typeof v !== "string") malo(`La columna «${col.visible}» espera texto.`); if (v.length > 255) malo(`La columna «${col.visible}» admite hasta 255 caracteres.`); return v;
      case "texto_largo": if (typeof v !== "string") malo(`La columna «${col.visible}» espera texto.`); return v;
      case "hipervinculo": return typeof v === "object" ? String(v.Url || "") || null : String(v);
      case "opcion": if (!col.opciones.includes(v)) malo(`El valor «${v}» no es una opción de la columna «${col.visible}».`); return v;
      case "numero": {
        const n = typeof v === "number" ? v : Number(v);
        if (!isFinite(n)) malo(`La columna «${col.visible}» espera un número.`);
        if (col.minimo != null && n < col.minimo) malo(`La columna «${col.visible}» no admite valores menores que ${col.minimo}.`);
        if (col.maximo != null && n > col.maximo) malo(`La columna «${col.visible}» no admite valores mayores que ${col.maximo}.`);
        return n;
      }
      case "fecha": if (!/^\d{4}-\d{2}-\d{2}/.test(String(v))) malo(`La columna «${col.visible}» espera una fecha.`); return soloFecha(v);
      case "fecha_hora": if (isNaN(Date.parse(v))) malo(`La columna «${col.visible}» espera fecha y hora.`); return new Date(v).toISOString().replace(".000", "");
      case "si_no": if (typeof v !== "boolean") malo(`La columna «${col.visible}» espera sí o no.`); return v;
      case "busqueda": {
        const id = Number(v);
        if (!tablas.get(col.lista_origen).items.has(id)) malo(`La columna «${col.visible}» apunta a un elemento que no existe en ${col.lista_origen}.`);
        return id;
      }
      case "persona": { const id = Number(v); if (!porSitioId.has(id)) malo(`La columna «${col.visible}» apunta a una persona que no existe en el sitio.`); return id; }
      default: return v;
    }
  }

  // Traduce los campos que llegan por Graph (con «NombreLookupId» en búsquedas y personas)
  function desdeGraph(def, fields) {
    const r = {};
    for (const [k, v] of Object.entries(fields || {})) {
      if (k.startsWith("@odata")) continue;
      if (SOLO_LECTURA.has(k)) throw new ErrorSimulado(400, "invalidRequest", `Field '${k}' is read-only`);
      let interno = k, col = columna(def, k);
      if (!col && k.endsWith("LookupId")) { interno = k.slice(0, -8); col = columna(def, interno); if (col && !["busqueda", "persona"].includes(col.tipo)) col = null; }
      else if (col && ["busqueda", "persona"].includes(col.tipo)) throw new ErrorSimulado(400, "invalidRequest", `Field '${k}' is not recognized; use '${k}LookupId'`);
      if (!col) throw new ErrorSimulado(400, "invalidRequest", `Field '${k}' is not recognized`);
      r[interno] = v;
    }
    return r;
  }

  // Lo que la migración cargó incompleto («Completar datos» en Sí) no pasa por la validación de la lista ni por las obligatorias que exige RC_Guardar, como
  // en SharePoint (contrato 1.5). Toda escritura de la página lo deja en No, así que ahí sí se exige todo
  function validarRegistro(nombre, def, registro, idActual) {
    const incompleto = registro.CompletarDatos === true;
    for (const col of columnasDe(def)) {
      if (col.obligatorio && !(incompleto && col.exige) && vacio(registro[col.interno])) throw new ErrorSimulado(400, "invalidRequest", `Falta el valor obligatorio de la columna «${col.visible}».`);
      if (col.validacion && !compilado(`${nombre}.${col.interno}`, col.validacion)(registro)) throw new ErrorSimulado(400, "invalidRequest", `El valor de la columna «${col.visible}» no es válido.`);
      if (col.unico && !vacio(registro[col.interno])) {
        const v = String(registro[col.interno]).toLowerCase();
        for (const it of tablas.get(nombre).items.values()) if (it.id !== idActual && String(it.campos[col.interno] ?? "").toLowerCase() === v) throw new ErrorSimulado(400, "invalidRequest", `Ya existe un elemento con el valor «${registro[col.interno]}» en la columna «${col.visible}», que no admite duplicados.`);
      }
    }
    if (def.validacion_de_lista && !incompleto && !compilado(`${nombre}.lista`, def.validacion_de_lista.formula)(registro)) throw new ErrorSimulado(400, "invalidRequest", def.validacion_de_lista.mensaje);
  }

  function permiso(nombre, usuario, accion) {
    const c = capacidades(matriz, nombre, usuario.roles);
    if (!c[accion]) throw new ErrorSimulado(403, "accessDenied", MENSAJE_ACCESO_DENEGADO);
  }

  /* ---------- Operaciones internas ---------- */
  const guid = (nombre, id) => `${[...nombre].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7).toString(16).padStart(8, "0")}-${String(id).padStart(4, "0")}-4000-8000-${String(id).padStart(12, "0")}`;
  const etag = (nombre, it) => `"${guid(nombre, it.id)},${it.version}"`;
  const marcaAhora = () => ahora().toISOString().replace(/\.\d{3}Z$/, "Z");
  const guardarVersion = (nombre, it) => {
    const k = `${nombre}#${it.id}`;
    if (!versiones.has(k)) versiones.set(k, []);
    versiones.get(k).push({ etiqueta: `${it.version}.0`, modificado: it.modificado, modificadoPorOid: it.modificadoPorOid, campos: structuredClone(it.campos) });
  };

  function crearInterno(nombre, campos, usuario, cuando) {
    permiso(nombre, usuario, "agregar");
    const def = defs.get(nombre);
    const registro = {};
    for (const col of columnasDe(def)) {
      const v = campos[col.interno];
      registro[col.interno] = v === undefined && col.predeterminado !== undefined ? col.predeterminado : coercer(def, col, v);
    }
    validarRegistro(nombre, def, registro, null);
    const t = tablas.get(nombre);
    const marca = cuando || marcaAhora();
    const it = { id: t.sig++, version: 1, creado: marca, modificado: marca, creadoPorOid: usuario.oid, modificadoPorOid: usuario.oid, campos: registro };
    t.items.set(it.id, it);
    guardarVersion(nombre, it);
    return it;
  }

  function obtener(nombre, id) {
    const it = tablas.get(nombre).items.get(Number(id));
    if (!it) throw new ErrorSimulado(404, "itemNotFound", "El elemento no existe.");
    return it;
  }

  function actualizarInterno(nombre, id, campos, usuario, siCoincide, cuando) {
    permiso(nombre, usuario, "editar");
    const it = obtener(nombre, id);
    if (siCoincide && siCoincide !== "*" && siCoincide !== etag(nombre, it)) throw new ErrorSimulado(412, "preconditionFailed", "La etiqueta de entidad no coincide: alguien más modificó el elemento.");
    const def = defs.get(nombre);
    const registro = { ...it.campos };
    for (const [k, v] of Object.entries(campos)) registro[k] = coercer(def, columna(def, k), v);
    validarRegistro(nombre, def, registro, it.id);
    it.campos = registro; it.version += 1; it.modificado = cuando || marcaAhora(); it.modificadoPorOid = usuario.oid;
    guardarVersion(nombre, it);
    return it;
  }

  function eliminarInterno(nombre, id, usuario, siCoincide) {
    permiso(nombre, usuario, "eliminar");
    const it = obtener(nombre, id);
    if (siCoincide && siCoincide !== "*" && siCoincide !== etag(nombre, it)) throw new ErrorSimulado(412, "preconditionFailed", "La etiqueta de entidad no coincide: alguien más modificó el elemento.");
    tablas.get(nombre).items.delete(it.id);
  }

  /* ---------- Representación como Graph ---------- */
  const identidad = oid => { const u = porOid.get(oid); return { user: { id: oid, displayName: u?.nombre || "", email: u?.correo || "" } }; };
  function camposGraph(nombre, it, seleccion) {
    const def = defs.get(nombre);
    const f = { "@odata.etag": etag(nombre, it), id: String(it.id) };
    for (const col of columnasDe(def)) {
      const v = it.campos[col.interno];
      if (vacio(v)) continue;
      if (col.tipo === "busqueda" || col.tipo === "persona") f[`${col.interno}LookupId`] = String(v);
      else if (col.tipo === "fecha") f[col.interno] = `${v}${ZONA}`;
      else f[col.interno] = v;
    }
    Object.assign(f, {
      Created: it.creado, Modified: it.modificado, AuthorLookupId: String(porOid.get(it.creadoPorOid)?.id ?? ""),
      EditorLookupId: String(porOid.get(it.modificadoPorOid)?.id ?? ""), _UIVersionString: `${it.version}.0`
    });
    if (!seleccion) return f;
    const out = { "@odata.etag": f["@odata.etag"], id: f.id };
    for (const s of seleccion) if (s in f) out[s] = f[s];
    return out;
  }
  const elementoGraph = (nombre, it, seleccion) => ({
    "@odata.etag": etag(nombre, it), id: String(it.id), eTag: etag(nombre, it), createdDateTime: it.creado, lastModifiedDateTime: it.modificado,
    createdBy: identidad(it.creadoPorOid), lastModifiedBy: identidad(it.modificadoPorOid), fields: camposGraph(nombre, it, seleccion)
  });

  /* ---------- Carga inicial ---------- */
  // Como en SharePoint con escritura por flujos: escribe el dueño de la conexión, la persona real
  // queda en RegistradoPor* y cada escritura deja su movimiento
  const propietario = usuarios.find(u => u.interno);
  const identidadDe = u => ({ RegistradoPorOid: u.oid, RegistradoPorCorreo: u.correo, RegistradoPorNombre: u.nombre });
  function movimiento(nombre, it, accion, antes, cuando, quien) {
    const cols = columnasDe(defs.get(nombre)).filter(c => !c.interno.startsWith("RegistradoPor"));
    const det = Object.fromEntries(diferencias(cols, antes, it.campos).map(d => [d.interno, accion === "Crear" ? { despues: d.ahora } : { antes: d.antes, despues: d.ahora }]));
    crearInterno("Movimientos", {
      Title: `${nombre}-${it.id}-${it.version}.0`, ListaElemento: nombre, IdElemento: it.id, Accion: accion, VersionResultante: `${it.version}.0`,
      RealizadoPorOid: quien.oid, RealizadoPorCorreo: quien.correo, RealizadoPorNombre: quien.nombre, FechaMovimiento: cuando || marcaAhora(), CamposCambiados: JSON.stringify(det)
    }, propietario, cuando);
  }
  function sembrar() {
    // La lista de usuarios del sitio la llena SharePoint: se carga directo con los identificadores del sitio
    const tu = tablas.get("UsuariosSitio");
    for (const u of usuarios) {
      const it = { id: u.id, version: 1, creado: "2026-11-01T12:00:00Z", modificado: "2026-11-01T12:00:00Z", creadoPorOid: propietario.oid, modificadoPorOid: propietario.oid, campos: { Title: u.nombre, EMail: u.correo } };
      tu.items.set(u.id, it); guardarVersion("UsuariosSitio", it);
    }
    const etapas = defs.get("CatalogoEtapas").carga_inicial;
    for (const e of etapas) crearInterno("CatalogoEtapas", { Title: e.Etapa, Orden: e.Orden, Probabilidad: e.Probabilidad, PlazoDias: e.PlazoDias, EsAbierta: e.EsAbierta }, propietario, "2026-11-01T12:00:00Z");
    const refs = new Map();
    SERVICIOS_DEMO.forEach(([sv, tipo], i) => refs.set(`sv${i}`, crearInterno("CatalogoServicios", { Title: sv, TipoIngresoHabitual: tipo, Activo: true }, propietario, "2026-11-01T12:00:00Z").id));
    const plan = planDeCarga(hoyDia, etapas);
    const resolver = campos => Object.fromEntries(Object.entries(campos).map(([k, v]) => [k, v && typeof v === "object" && "ref" in v ? refs.get(v.ref) : v]));
    for (const o of plan.ops) {
      const quien = porSitioId.get(o.como);
      if (o.op === "crear") {
        const it = crearInterno(o.lista, { ...resolver(o.campos), ...identidadDe(quien) }, propietario, o.cuando);
        refs.set(o.ref, it.id);
        movimiento(o.lista, it, "Crear", null, o.cuando, quien);
      } else if (o.op === "actualizar") {
        const antes = structuredClone(obtener(o.lista, refs.get(o.ref)).campos);
        const it = actualizarInterno(o.lista, refs.get(o.ref), { ...resolver(o.campos), ...identidadDe(quien) }, propietario, null, o.cuando);
        movimiento(o.lista, it, "Actualizar", antes, o.cuando, quien);
      }
    }
  }

  /* ---------- Capa HTTP ---------- */
  const respuesta = (estado, cuerpo, encabezados = {}) => ({ estado, cuerpo, encabezados });
  const errorGraph = e => respuesta(e.estado, { error: { code: e.codigo, message: e.message, innerError: { "request-id": "demo" } } });

  function usuarioDe(encabezados) {
    const a = encabezados.authorization || "";
    const m = /^Bearer demo\.(.+)$/.exec(a);
    const u = m && porOid.get(m[1]);
    if (!u) throw new ErrorSimulado(401, "InvalidAuthenticationToken", "Falta el token de acceso o no es válido.");
    return u;
  }

  function seleccionDe(params) {
    const exp = params.get("$expand") || "";
    const m = /fields\(\$select=([^)]*)\)/.exec(exp);
    return m ? m[1].split(",").map(s => s.trim()).filter(Boolean) : null;
  }

  // Atiende una solicitud ya separada en método, ruta relativa, encabezados y cuerpo
  function atender(metodo, rutaConConsulta, encabezados, cuerpo) {
    bitacoraSolicitudes.push({ metodo, ruta: rutaConConsulta });
    try {
      if (limitacion && limitacion.restantes > 0 && rutaConConsulta !== "/$batch") {
        limitacion.restantes--;
        return respuesta(limitacion.estado, { error: { code: limitacion.estado === 429 ? "TooManyRequests" : "serviceNotAvailable", message: "Demasiadas solicitudes; espera lo que indica Retry-After." } }, { "retry-after": String(limitacion.retryAfter) });
      }
      const [ruta, consulta = ""] = rutaConConsulta.split("?");
      const params = new URLSearchParams(consulta);
      const partes = ruta.split("/").filter(Boolean).map(decodeURIComponent);
      if (partes[0] === "$batch" && metodo === "POST") return lote(encabezados, cuerpo);
      const usuario = usuarioDe(encabezados);
      if (partes[0] !== "sites") throw new ErrorSimulado(400, "invalidRequest", "Ruta no admitida por el servidor simulado.");
      // Resolución del sitio por su ruta
      if (partes.length >= 2 && partes[1] !== SITIO_ID && !partes.includes("lists")) {
        if (decodeURIComponent(ruta.replace(/^\/sites\//, "")) !== sitio) throw new ErrorSimulado(404, "itemNotFound", "El sitio no existe.");
        return respuesta(200, { id: SITIO_ID, name: "ComercialDemo", displayName: "ERA Comercial (demostración)", webUrl: "https://demo.sharepoint.example/sites/ComercialDemo" });
      }
      if (partes[1] !== SITIO_ID || partes[2] !== "lists") throw new ErrorSimulado(404, "itemNotFound", "El sitio no existe.");
      const nombre = segmentoALista.get(String(partes[3] || "").toLowerCase());
      if (!nombre) throw new ErrorSimulado(404, "itemNotFound", "La lista no existe.");
      const def = defs.get(nombre);
      const resto = partes.slice(4);
      const siCoincide = encabezados["if-match"];
      // /items
      if (resto[0] === "items" && resto.length === 1) {
        if (metodo === "GET") {
          permiso(nombre, usuario, "leer");
          const todos = [...tablas.get(nombre).items.values()].sort((a, b) => a.id - b.id);
          const top = Math.min(Number(params.get("$top")) || 200, tamanoPagina);
          const desde = Number(params.get("$skiptoken")) || 0;
          const pagina = todos.slice(desde, desde + top);
          const cuerpoR = { value: pagina.map(it => elementoGraph(nombre, it, seleccionDe(params))) };
          if (desde + top < todos.length) { const p = new URLSearchParams(params); p.set("$skiptoken", String(desde + top)); cuerpoR["@odata.nextLink"] = `${base}${ruta}?${p.toString()}`; }
          return respuesta(200, cuerpoR);
        }
        if (metodo === "POST") {
          const it = crearInterno(nombre, desdeGraph(def, (cuerpo || {}).fields), usuario);
          return respuesta(201, elementoGraph(nombre, it), { etag: etag(nombre, it), location: `${base}${ruta}/${it.id}` });
        }
      }
      // /items/{id}
      if (resto[0] === "items" && resto.length === 2) {
        if (metodo === "GET") { permiso(nombre, usuario, "leer"); const it = obtener(nombre, resto[1]); return respuesta(200, elementoGraph(nombre, it, seleccionDe(params)), { etag: etag(nombre, it) }); }
        if (metodo === "DELETE") { eliminarInterno(nombre, resto[1], usuario, siCoincide); return respuesta(204, null); }
        if (metodo === "PATCH") { const it = actualizarInterno(nombre, resto[1], desdeGraph(def, (cuerpo || {}).fields), usuario, siCoincide); return respuesta(200, elementoGraph(nombre, it), { etag: etag(nombre, it) }); }
      }
      // /items/{id}/fields (actualizar columnas)
      if (resto[0] === "items" && resto[2] === "fields" && resto.length === 3 && metodo === "PATCH") {
        const it = actualizarInterno(nombre, resto[1], desdeGraph(def, cuerpo), usuario, siCoincide);
        return respuesta(200, camposGraph(nombre, it), { etag: etag(nombre, it) });
      }
      // /items/{id}/versions[/{v}/fields]
      if (resto[0] === "items" && resto[2] === "versions" && metodo === "GET") {
        permiso(nombre, usuario, "leer");
        const it = obtener(nombre, resto[1]);
        const vs = (versiones.get(`${nombre}#${it.id}`) || []).slice().reverse();
        const graphV = v => {
          const falso = { ...it, version: Number(v.etiqueta.split(".")[0]), modificado: v.modificado, modificadoPorOid: v.modificadoPorOid, campos: v.campos };
          return { id: v.etiqueta, lastModifiedDateTime: v.modificado, lastModifiedBy: identidad(v.modificadoPorOid), fields: camposGraph(nombre, falso) };
        };
        if (resto.length === 3) {
          const conCampos = /(^|,)fields/.test(params.get("$expand") || "");
          return respuesta(200, { value: vs.map(v => { const g = graphV(v); if (!conCampos) delete g.fields; return g; }) });
        }
        const v = vs.find(x => x.etiqueta === resto[3]);
        if (!v) throw new ErrorSimulado(404, "itemNotFound", "La versión no existe.");
        if (resto[4] === "fields") return respuesta(200, graphV(v).fields);
        return respuesta(200, graphV(v));
      }
      throw new ErrorSimulado(405, "methodNotAllowed", "Operación no admitida por el servidor simulado.");
    } catch (e) {
      if (e instanceof ErrorSimulado) return errorGraph(e);
      return errorGraph(new ErrorSimulado(500, "generalException", String(e && e.message || e)));
    }
  }

  function lote(encabezados, cuerpo) {
    const reqs = (cuerpo && cuerpo.requests) || [];
    if (reqs.length > 20) return errorGraph(new ErrorSimulado(400, "BadRequest", "Un lote admite como máximo 20 solicitudes."));
    const responses = reqs.map(r => {
      const enc = { authorization: encabezados.authorization, ...Object.fromEntries(Object.entries(r.headers || {}).map(([k, v]) => [k.toLowerCase(), v])) };
      const x = atender(String(r.method || "GET").toUpperCase(), r.url.startsWith("/") ? r.url : "/" + r.url, enc, r.body);
      return { id: r.id, status: x.estado, headers: { "content-type": "application/json", ...x.encabezados }, body: x.cuerpo };
    });
    return respuesta(200, { responses });
  }

  async function fetchSimulado(entrada, init = {}) {
    const url = typeof entrada === "string" ? entrada : entrada.url;
    if (!url.startsWith(base)) throw new TypeError("El servidor simulado sólo atiende Microsoft Graph.");
    const senal = init.signal;
    const espera = new Promise((resolver, rechazar) => {
      if (senal?.aborted) return rechazar(new DOMException("Se agotó el tiempo de la solicitud.", "AbortError"));
      const t = setTimeout(resolver, latenciaMs);
      senal?.addEventListener("abort", () => { clearTimeout(t); rechazar(new DOMException("Se agotó el tiempo de la solicitud.", "AbortError")); });
    });
    await espera;
    const enc = {};
    const h = init.headers || {};
    if (typeof h.forEach === "function" && !Array.isArray(h)) h.forEach((v, k) => { enc[k.toLowerCase()] = v; });
    else for (const [k, v] of Object.entries(h)) enc[k.toLowerCase()] = v;
    const cuerpo = init.body ? JSON.parse(init.body) : null;
    const x = atender(String(init.method || "GET").toUpperCase(), url.slice(base.length), enc, cuerpo);
    return new Response(x.cuerpo == null ? null : JSON.stringify(x.cuerpo), { status: x.estado, headers: { "content-type": "application/json", ...x.encabezados } });
  }

  sembrar();

  return {
    fetch: fetchSimulado,
    sitioId: SITIO_ID,
    usuarios: () => usuarios.map(u => ({ ...u })),
    token: oid => `demo.${oid}`,
    propietario: () => ({ ...propietario }),
    // Prueba de limitación: las siguientes «solicitudes» responden 429 o 503 con Retry-After
    limitar: ({ solicitudes = 1, retryAfter = 1, estado = 429 } = {}) => { limitacion = { restantes: solicitudes, retryAfter, estado }; },
    solicitudes: () => bitacoraSolicitudes.slice(),
    // Copia de las listas para la cuenta independiente de las pruebas (datos inventados)
    exportarListas: () => Object.fromEntries([...tablas.entries()].map(([n, t]) => [n, [...t.items.values()].map(it => ({
      id: it.id, version: `${it.version}.0`, creado: it.creado, modificado: it.modificado, creadoPorOid: it.creadoPorOid, modificadoPorOid: it.modificadoPorOid, campos: structuredClone(it.campos)
    }))]))
  };
}
