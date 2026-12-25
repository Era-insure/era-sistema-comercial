// Flujos de Power Automate simulados para el modo de demostración y las pruebas. Siguen el
// contrato de flujos/CONTRATO.md (versión 1.2) y lo comprobado en los flujos reales de prueba:
//   * sin token, 401 «DirectApiAuthorizationRequired» de la plataforma;
//   * cada flujo revisa a quien llama contra su lista de personas (los roles de esquema/listas.json,
//     «escritura.flujos») y responde 403 «noAutorizado» con la forma común de error;
//   * identidad tomada de la plataforma (encabezados x-ms-user-id y x-ms-user-email), nunca del cuerpo;
//   * la plataforma responde siempre «Access-Control-Allow-Origin: *»;
//   * cada consulta deja una línea resumida en Movimientos (Accion «Consultar», lista «Varias»);
//   * escritura con la cuenta dueña de los flujos sobre el servidor simulado, que aplica la
//     validación de lista del esquema (criterios de salida) como SharePoint;
//   * control de versión con la etiqueta leída (409 si cambió) y registro en Movimientos; si el movimiento falla, el registro ya quedó: 500 «bitacora»;
//   * la misma clave de envío no se guarda dos veces (contrato 1.6; lo cumple la API, los flujos no).
import { crearClienteGraph, ErrorGraph } from "../graph.js";
import { crearRepositorio } from "../datos.js";
import { diferencias } from "../modelo.js";
import { identificador } from "../formato.js";
import { FLUJOS, LISTAS_DE_DATOS, LISTAS_CATALOGO, RESERVADAS } from "../flujos.js";

const LISTAS_CONSULTA = ["Cuentas", "Oportunidades", "Actividades", "Contratos", "CatalogoEtapas", "CatalogoServicios"];
const LISTAS_DESCARGA = ["Cuentas", "Contactos", "Oportunidades", "Actividades", "Contratos"];

export function crearFlujosSimulados({ servidor, esquema, base, sitio, listas = {}, urlBase = "https://flujos.demo.example/", latenciaMs = 0, hoyIso }) {
  const propietario = servidor.propietario();
  const graph = crearClienteGraph({ base, obtenerToken: async () => servidor.token(propietario.oid), fetch: servidor.fetch, esperar: async () => {}, reintentosMs: [] });
  const repo = crearRepositorio({ graph, esquema, sitio, listas });
  const roles = Object.fromEntries((esquema.escritura?.flujos || []).filter(f => f.roles).map(f => [f.nombre, f.roles]));
  const columnas = nombre => { const l = esquema.listas.find(x => x.nombre === nombre); return [{ interno: "Title", visible: l.titulo.visible, tipo: "texto" }, ...l.columnas]; };
  const esRef = c => c.tipo === "busqueda" || c.tipo === "persona";
  const ejecuciones = [];

  const respuesta = (estado, cuerpo) => new Response(JSON.stringify(cuerpo), { status: estado, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "access-control-allow-origin": "*" } });
  const error = (estado, codigo, mensaje, detalle) => respuesta(estado, { ok: false, codigo, mensaje, ...(detalle ? { detalle } : {}) });
  const plataforma = (estado, codigo, mensaje) => new Response(JSON.stringify({ error: { code: codigo, message: mensaje } }), { status: estado, headers: { "content-type": "application/json", "access-control-allow-origin": "*" } });
  // Línea resumida de cada consulta (requisito R18 del lado de los flujos)
  // Cada lectura anota la suya con su propio número, como el identificador único que ponen los flujos: la página pide las listas y los contactos a la vez, y con
  // la misma clave SharePoint rechazaba la segunda y la lectura se repetía dos segundos después
  let consultas = 0;
  async function lineaConsulta(quien, listasLeidas) {
    const ahora = new Date();
    const titulo = `Consulta-${ahora.toISOString().replace(/[-:T]/g, "").slice(0, 14)}-${quien.oid.replace(/[^a-z0-9]/gi, "").slice(-8)}-${++consultas}`;
    await repo.crear("Movimientos", { Title: titulo, ListaElemento: "Varias", IdElemento: 0, Accion: "Consultar", RealizadoPorOid: quien.oid, RealizadoPorCorreo: quien.correo, RealizadoPorNombre: quien.nombre, FechaMovimiento: ahora.toISOString(), CamposCambiados: JSON.stringify({ listas: listasLeidas }) });
  }

  // Etiqueta del contrato: el número de versión interno (owshiddenversion); en el simulador, el
  // número final de la etiqueta de entidad de Graph
  const etiqueta = e => String(String(e.etag || "").replace(/"/g, "").split(",").pop());
  const haciaContrato = (lista, e) => {
    const c = {};
    for (const col of columnas(lista)) {
      const v = e.campos[col.interno];
      if (v == null) continue;
      c[esRef(col) ? `${col.interno}Id` : col.interno] = v;
    }
    return { id: e.id, version: e.version, etag: etiqueta(e), creado: e.creado, modificado: e.modificado, campos: c };
  };

  async function consultar(cuerpo, quien) {
    const pedidas = cuerpo.listas || LISTAS_CONSULTA;
    const malas = pedidas.filter(l => !LISTAS_CONSULTA.includes(l));
    if (malas.length) return error(400, "listaNoPermitida", `RC_Consultar no devuelve ${malas.join(", ")}.`);
    const crudo = await repo.leerListas([...pedidas, "UsuariosSitio"]);
    await lineaConsulta(quien, pedidas);
    const clave = { Cuentas: "cuentas", Oportunidades: "oportunidades", Actividades: "actividades", Contratos: "contratos", CatalogoEtapas: "catalogoEtapas", CatalogoServicios: "catalogoServicios" };
    return respuesta(200, { ok: true, leidoEn: new Date().toISOString(), listas: Object.fromEntries(pedidas.map(l => [l, crudo[clave[l]].map(e => haciaContrato(l, e))])), usuarios: crudo.usuarios.filter(u => !u.correo.startsWith("flujos@")) });
  }

  async function contactos(cuerpo, quien) {
    const crudo = await repo.leerListas(["Contactos"]);
    await lineaConsulta(quien, ["Contactos"]);
    return respuesta(200, { ok: true, leidoEn: new Date().toISOString(), listas: { Contactos: crudo.contactos.map(e => haciaContrato("Contactos", e)) } });
  }

  async function movimiento(lista, el, accion, antes, quien) {
    const cols = columnas(lista).filter(c => !c.interno.startsWith("RegistradoPor"));
    const det = Object.fromEntries(diferencias(cols, antes, el.campos).map(d => [d.interno, antes ? { antes: d.antes, despues: d.ahora } : { despues: d.ahora }]));
    const titulo = `${lista}-${el.id}-${el.version}`;
    await repo.crear("Movimientos", { Title: titulo, ListaElemento: lista, IdElemento: el.id, Accion: accion, VersionResultante: el.version, RealizadoPorOid: quien.oid, RealizadoPorCorreo: quien.correo, RealizadoPorNombre: quien.nombre, FechaMovimiento: new Date().toISOString(), CamposCambiados: JSON.stringify(det) });
    return titulo;
  }

  // El movimiento se escribe después del registro. faltan: cuántos de los siguientes no se podrán escribir (gancho de las pruebas)
  let faltan = 0;
  async function conMovimiento(lista, el, accion, antes, quien, mensaje) {
    try {
      if (faltan > 0) { faltan--; throw new Error("Movimientos no respondió."); }
      const mov = await movimiento(lista, el, accion === "crear" ? "Crear" : "Actualizar", antes, quien);
      return respuesta(200, { ok: true, lista, id: el.id, version: el.version, etag: etiqueta(el), accion, movimiento: mov, mensaje });
    } catch { return error(500, "bitacora", `Se guardó ${identificador(lista, el.id)} pero no su movimiento; el administrador ya fue avisado.`, { id: el.id }); }
  }

  async function guardar(cuerpo, quien) {
    const { lista, accion, id, etag } = cuerpo;
    const esCatalogo = LISTAS_CATALOGO.includes(lista);
    if (!LISTAS_DE_DATOS.includes(lista) && !esCatalogo) return error(400, "listaNoPermitida", `La lista «${lista}» no se escribe por este flujo.`);
    // Requisito R21: los catálogos sólo los cambia Administra (parámetro del flujo con sus personas)
    if (esCatalogo && !quien.roles.includes("Administra")) return error(403, "sinPermisoCatalogo", "Los catálogos de etapas y servicios sólo los cambia quien administra el sistema.");
    if (!["crear", "actualizar"].includes(accion)) return error(400, "accionNoValida", "La acción debe ser «crear» o «actualizar».");
    const cols = columnas(lista);
    const campos = {};
    for (const [k, v] of Object.entries(cuerpo.campos || {})) {
      const col = cols.find(c => (esRef(c) ? `${c.interno}Id` : c.interno) === k);
      if (!col || RESERVADAS.has(col.interno)) return error(400, "columnaNoPermitida", `La columna «${k}» no se puede escribir en ${lista}.`);
      campos[col.interno] = v;
    }
    // Los catálogos no llevan columnas de identidad: quién cambió queda en Movimientos
    // Como RC_Guardar versión 2: toda escritura desde el front deja «Completar datos» en No
    const identidad = esCatalogo ? {} : { RegistradoPorOid: quien.oid, RegistradoPorCorreo: quien.correo, RegistradoPorNombre: quien.nombre, CompletarDatos: false };
    try {
      if (accion === "crear") {
        if (lista === "Oportunidades") campos.FechaEntradaEtapa = hoyIso();
        const el = await repo.crear(lista, { ...campos, ...identidad });
        return conMovimiento(lista, el, accion, null, quien, `Se registró con la versión ${el.version}.`);
      }
      if (id == null || !etag) return error(400, "faltaVersion", "Para actualizar hacen falta el identificador y la etiqueta leída.");
      const actual = await repo.leerElemento(lista, id);
      if (etiqueta(actual) !== String(etag)) return error(409, "conflicto", "Alguien más modificó este elemento después de que lo abriste.", { versionVigente: actual.version, etag: etiqueta(actual) });
      if (lista === "Oportunidades" && "Etapa" in campos && campos.Etapa !== actual.campos.Etapa) campos.FechaEntradaEtapa = hoyIso();
      const el = await repo.actualizar(lista, actual, { ...campos, ...identidad });
      return conMovimiento(lista, el, accion, actual.campos, quien, `Se guardó la versión ${el.version}.`);
    } catch (e) {
      if (e instanceof ErrorGraph && e.estado === 412) return error(409, "conflicto", "Alguien más modificó este elemento después de que lo abriste.");
      if (e instanceof ErrorGraph && e.estado === 400) return error(400, "validacion", e.detalle || "SharePoint rechazó los datos.", { sharepoint: e.detalle });
      if (e instanceof ErrorGraph && e.estado === 404) return error(404, "noEncontrado", "El elemento no existe en la lista.");
      return error(500, "sharepoint", "SharePoint no respondió como se esperaba.", { detalle: String(e?.message || e) });
    }
  }

  // Envíos con la misma clave, de uno en uno: el segundo espera a que termine el primero y recibe su mismo resultado
  const envios = new Map(), turnos = new Map();
  async function guardarEnvio(cuerpo, quien) {
    const { claveEnvio: clave, lista, accion, id, etag, campos } = cuerpo;
    if (clave == null) return guardar(cuerpo, quien);
    if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(clave)) return error(400, "claveEnvioNoValida", "La clave del envío no tiene el formato correcto: vuelve a cargar la página.");
    const anterior = turnos.get(clave);
    let terminar;
    turnos.set(clave, new Promise(r => { terminar = r; }));
    await anterior;
    try {
      const contenido = JSON.stringify([lista, accion, id, etag, campos]), previo = envios.get(clave);
      if (!previo) {
        const r = await guardar(cuerpo, quien);
        if (r.status === 200) envios.set(clave, { oid: quien.oid, contenido, cuerpo: await r.clone().json() });
        return r;
      }
      if (previo.oid !== quien.oid) return error(409, "envioRepetido", "La clave de este envío ya se usó: abre un formulario nuevo.");
      const g = previo.cuerpo;
      if (previo.contenido !== contenido) return error(409, "envioRepetido", `El intento anterior sí se guardó: es el registro ${g.id}, versión ${g.version}, con los datos de ese momento. Carga la versión vigente para hacer el cambio.`, { id: g.id, version: g.version });
      return respuesta(200, g);
    } finally { terminar(); }
  }

  async function descarga(cuerpo, quien) {
    if (!LISTAS_DESCARGA.includes(cuerpo.lista)) return error(400, "listaNoPermitida", `No se registran descargas de ${cuerpo.lista}.`);
    if (!["xlsx", "csv"].includes(cuerpo.formato)) return error(400, "formatoNoValido", "El formato debe ser xlsx o csv.");
    if (!Number.isInteger(cuerpo.filas) || cuerpo.filas < 0) return error(400, "filasNoValidas", "«filas» debe ser un número entero de 0 en adelante.");
    // Requisito R06: la clase de la lista decide quién puede descargarla
    const clase = esquema.listas.find(l => l.nombre === cuerpo.lista).clasificacion;
    const permitidos = esquema.clasificacion_de_datos?.descargas?.[clase] || [];
    if (!quien.roles.some(r => permitidos.includes(r))) return error(403, "sinPermisoDescarga", "Tu rol no descarga esta clase de datos.");
    const ahora = new Date();
    const marca = ahora.toISOString().replace(/[-:T]/g, "").slice(0, 14);
    const titulo = `Descarga-${marca}-${quien.oid.replace(/[^a-z0-9]/gi, "").slice(-8)}-${ejecuciones.length}`;
    await repo.crear("Movimientos", { Title: titulo, ListaElemento: cuerpo.lista, IdElemento: 0, Accion: "Descargar", RealizadoPorOid: quien.oid, RealizadoPorCorreo: quien.correo, RealizadoPorNombre: quien.nombre, FechaMovimiento: ahora.toISOString(), CamposCambiados: JSON.stringify({ formato: cuerpo.formato, filas: cuerpo.filas, filtros: cuerpo.filtros || {}, columnas: cuerpo.columnas || [], archivo: cuerpo.archivo || "" }) });
    return respuesta(200, { ok: true, movimiento: titulo, mensaje: "Descarga registrada." });
  }

  async function atender(url, init) {
    if (!url.startsWith(urlBase)) throw new TypeError("El simulador sólo atiende los flujos de demostración.");
    await new Promise((resolver, rechazar) => {
      const t = setTimeout(resolver, latenciaMs);
      init.signal?.addEventListener("abort", () => { clearTimeout(t); rechazar(new DOMException("corte", "AbortError")); });
    });
    const nombre = url.slice(urlBase.length).split("?")[0];
    const enc = Object.fromEntries(Object.entries(init.headers || {}).map(([k, v]) => [k.toLowerCase(), v]));
    const quien = servidor.usuarios().find(u => (enc.authorization || "") === `Bearer ${servidor.token(u.oid)}`);
    let versionApp = null;
    try { versionApp = init.body ? JSON.parse(init.body).versionApp ?? null : null; } catch { /* se informa abajo como jsonInvalido */ }
    ejecuciones.push({ flujo: nombre, quien: quien?.oid || null, cuando: new Date().toISOString(), versionApp });
    if (!roles[nombre]) return new Response(null, { status: 404 });
    if (!enc.authorization) return plataforma(401, "DirectApiAuthorizationRequired", "The OAuth authorization scheme is required. Please add authentication scheme and try again.");
    if (!quien) return plataforma(401, "InvalidAuthenticationToken", "The access token is invalid.");
    if (!quien.roles.some(r => roles[nombre].includes(r))) return error(403, "noAutorizado", "Tu rol no permite guardar ni descargar. Pide al administrador que te asigne el rol Registra.");
    let cuerpo;
    try { cuerpo = init.body ? JSON.parse(init.body) : {}; } catch { return error(400, "jsonInvalido", "El cuerpo no es JSON válido."); }
    if (nombre === FLUJOS.consultar) return consultar(cuerpo, quien);
    if (nombre === FLUJOS.contactos) return contactos(cuerpo, quien);
    if (nombre === FLUJOS.guardar) return guardarEnvio(cuerpo, quien);
    if (nombre === FLUJOS.descarga) return descarga(cuerpo, quien);
    return new Response(null, { status: 404 });
  }

  // Gancho de las pruebas: el siguiente guardado se hace completo y «hacer» decide qué pasa con su respuesta. Si devuelve una
  // promesa, la respuesta espera a que se cumpla; si lanza un error, la respuesta se pierde
  let hacer = null;
  async function fetchFlujos(entrada, init = {}) {
    const url = typeof entrada === "string" ? entrada : entrada.url;
    const r = await atender(url, init);
    if (hacer && url.startsWith(urlBase + FLUJOS.guardar)) { const f = hacer; hacer = null; await f(); }
    return r;
  }

  return { fetch: fetchFlujos, ejecuciones: () => ejecuciones.slice(), alGuardar: f => { hacer = f; }, sinMovimiento: (n = 1) => { faltan = n; } };
}
