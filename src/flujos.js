// Cliente de los datos: la API del sistema o los flujos de Power Automate, que contestan con el mismo
// contrato (flujos/CONTRATO.md); cuál de los dos lo dice config/config.js. Toda lectura y escritura del
// front pasa por aquí, con el token que da src/auth.js.
// Escrituras: un solo intento, nunca se repiten a ciegas; si la persona vuelve a confirmar, la clave de
// envío (contrato 1.6) deja que la API reconozca lo que ya se guardó. Lecturas: hasta dos reintentos
// acotados (2 y 5 segundos, o lo que diga Retry-After) si el servidor no estuvo disponible.

import { VERSION } from "./version.js";

// Contratos 1.4 y 1.5: cada solicitud lleva la versión del front en «versionApp» (los flujos la guardan en VersionApp) para el registro de eventos de
// minería de procesos; el código de actividad lo escribe el flujo, no el front
export const VERSION_APP = VERSION;
export const FLUJOS = { guardar: "RC_Guardar", consultar: "RC_Consultar", contactos: "RC_ConsultarContactos", descarga: "RC_RegistrarDescarga" };
export const LISTAS_DE_DATOS = ["Cuentas", "Contactos", "Oportunidades", "Actividades", "Contratos"];
// Catálogos: también por RC_Guardar, pero el flujo sólo los acepta del rol Administra (requisito R21)
export const LISTAS_CATALOGO = ["CatalogoEtapas", "CatalogoServicios"];
const LISTAS_CONSULTA = ["Cuentas", "Oportunidades", "Actividades", "Contratos", "CatalogoEtapas", "CatalogoServicios"];
export const CLAVE_MODELO = { CatalogoEtapas: "catalogoEtapas", CatalogoServicios: "catalogoServicios", Cuentas: "cuentas", Contactos: "contactos", Oportunidades: "oportunidades", Actividades: "actividades", Contratos: "contratos" };
// Columnas que escribe el flujo o la migración: el front nunca las manda
export const RESERVADAS = new Set(["RegistradoPorOid", "RegistradoPorCorreo", "RegistradoPorNombre", "FechaEntradaEtapa", "IdLegado", "CompletarDatos"]);
// http sólo hacia el propio equipo (127.0.0.1 o localhost, con puerto opcional)
const EQUIPO_LOCAL = /^http:\/\/(127\.0\.0\.1|localhost)(:\d{1,5})?\//;

export class ErrorFlujo extends Error {
  constructor({ estado = 0, codigo = "", mensaje = "", detalle = null, flujo = "" }) {
    super(mensaje || `El sistema respondió con el error ${estado}.`);
    this.name = "ErrorFlujo";
    Object.assign(this, { estado, codigo, detalle, flujo });
  }
  get conflicto() { return this.estado === 409; }
  get sinPermiso() { return this.estado === 401 || this.estado === 403; }
}

// Una falla que el sistema no explica (los flujos y la API sólo dicen qué pieza no contestó): a la persona le sirve saber que puede volver a intentarlo
export const sinExplicar = e => e?.estado >= 500 && ![502, 504].includes(e.estado) && ["", "error", "sharepoint", "sql"].includes(e.codigo || "");
// Texto para la persona según la respuesta
// Códigos que pone la plataforma (en inglés) y no el flujo: se traducen
const DE_PLATAFORMA = new Set(["MisMatchingOAuthClaims", "DirectApiAuthorizationRequired", "DirectApiInvalidAuthorizationScheme", "InvalidAuthenticationToken"]);
export function mensajeFlujo(e) {
  if (!(e instanceof ErrorFlujo)) return "Ocurrió un error inesperado. Vuelve a intentarlo.";
  if (e.codigo === "red") return e.message;
  if (e.codigo === "WorkflowTriggerIsNotEnabled") return "El sistema está cerrado por un cambio. El administrador te avisa cuándo se abre y en qué dirección.";
  if (e.estado === 401) return "Tu sesión venció. Inicia sesión otra vez para seguir.";
  // N1: el rechazo por persona no permitida no menciona el flujo
  if (e.estado === 403 && e.codigo === "noAutorizado") return "Tu rol no permite guardar ni descargar. Pide al administrador que te asigne el rol Registra.";
  if (e.estado === 403) return e.codigo && !DE_PLATAFORMA.has(e.codigo) && e.message ? e.message : "Tu cuenta no está autorizada para esta acción: sólo la pueden hacer las personas de su rol.";
  if (e.estado === 409) return e.message || "Alguien más modificó este elemento después de que lo abriste.";
  if (e.estado === 400) return e.message || "El sistema rechazó los datos.";
  if (sinExplicar(e)) return "El sistema no respondió. Vuelve a intentarlo.";
  if (e.estado === 202) return "El sistema recibió la solicitud pero no confirmó el resultado. Revisa en Registros antes de volver a intentar.";
  return e.message || `El sistema respondió con el error ${e.estado}. Vuelve a intentarlo más tarde.`;
}

const columnasDe = (esquema, nombre) => {
  const l = esquema.listas.find(x => x.nombre === nombre);
  return l ? [{ interno: "Title", visible: l.titulo.visible, tipo: "texto" }, ...l.columnas] : [];
};
const esReferencia = c => c.tipo === "busqueda" || c.tipo === "persona";

// Elemento del contrato -> elemento del modelo (búsquedas y personas sin el sufijo «Id»)
export function elementoDesdeFlujo(esquema, lista, it, zona = "America/Mexico_City") {
  const campos = {};
  for (const c of columnasDe(esquema, lista)) {
    let v = esReferencia(c) ? it.campos?.[`${c.interno}Id`] ?? null : it.campos?.[c.interno] ?? null;
    if (v === "") v = null;
    if (v != null && esReferencia(c)) v = Number(v);
    if (v != null && c.tipo === "fecha" && !/^\d{4}-\d{2}-\d{2}$/.test(v)) v = new Intl.DateTimeFormat("en-CA", { timeZone: zona, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(v));
    campos[c.interno] = v;
  }
  const quien = { id: campos.RegistradoPorOid || null, nombre: campos.RegistradoPorNombre || "" };
  // La lectura de otro día trae además la hora en que empezó la versión leída: con ella se sabe si alguien lo editó entre dos fechas
  return { lista, id: Number(it.id), version: it.version || null, etag: it.etag != null ? String(it.etag) : null, creado: it.creado, modificado: it.modificado, ...(it.version_utc ? { versionUtc: it.version_utc } : {}), creadoPor: quien, modificadoPor: quien, campos };
}

// Campos del modelo -> campos del contrato (búsquedas y personas con «Id»), sin las reservadas
export function camposHaciaFlujo(esquema, lista, campos) {
  const cols = columnasDe(esquema, lista);
  const out = {};
  for (const [k, v] of Object.entries(campos)) {
    const c = cols.find(x => x.interno === k);
    if (!c) throw new Error(`La columna «${k}» no está en el esquema de ${lista}.`);
    if (RESERVADAS.has(k)) continue;
    out[esReferencia(c) ? `${k}Id` : k] = v === "" ? null : v;
  }
  return out;
}

// Último error de un flujo, para «Reportar un problema»: estado, código y operación, sin datos. Pasados 15 minutos ya no explica nada. Lo leen el
// correo (ultimoError) y la liga de la mesa de servicio, que guarda el suyo (vendor/reportar)
let ultimo = null;
function anotarError(estado, codigo, flujo) {
  ultimo = { texto: [estado || null, codigo, flujo].filter(Boolean).join(" · "), hora: Date.now() };
  globalThis.eraReportar?.anotar(estado, estado && codigo ? codigo : flujo);
}
export const ultimoError = () => (ultimo && Date.now() - ultimo.hora < 15 * 60000 ? ultimo.texto : "");

// tiempo: las direcciones de la máquina del tiempo; sólo las trae la API (config/config.js). sesion: de quién es la página en ese momento; una
// lectura que falló no se repite si ya es de otra persona: saldría a su nombre y con sus permisos
export function crearClienteFlujos({ urls, tiempo = null, obtenerToken, sesion = () => null, fetch: fetchImpl = (...a) => globalThis.fetch(...a), esquema, tiempoLimiteMs = 60000, esperar = ms => new Promise(r => setTimeout(r, ms)), reintentosLecturaMs = [2000, 5000] }) {
  function url(nombre) {
    const u = urls?.[nombre] ?? tiempo?.[nombre];
    if (!u || /<[^>]+>/.test(u)) throw new ErrorFlujo({ estado: 0, codigo: "sinConfigurar", flujo: nombre, mensaje: `Falta el URL del flujo ${nombre} en la configuración.` });
    if (/[?&]sig=/i.test(u)) throw new ErrorFlujo({ estado: 0, codigo: "urlConFirma", flujo: nombre, mensaje: `El URL de ${nombre} trae firma (sig=); con autenticación de Entra ID no debe llevarla y no se usa.` });
    // Sólo la API del ambiente local de pruebas (config/config.equipo.js) va por http, y únicamente dentro del equipo
    if (!/^https:\/\//.test(u) && !EQUIPO_LOCAL.test(u)) throw new ErrorFlujo({ estado: 0, codigo: "urlInsegura", flujo: nombre, mensaje: `El URL de ${nombre} no usa HTTPS.` });
    return u;
  }

  // Un intento, con límite de tiempo. parametros: la consulta va en la dirección y sin cuerpo (días y pasos de la máquina del tiempo)
  async function intento(nombre, cuerpo, parametros = null) {
    const enDireccion = parametros && new URLSearchParams(Object.entries({ ...parametros, versionApp: VERSION_APP }).filter(([, v]) => v != null));
    const destino = url(nombre) + (enDireccion ? `?${enDireccion}` : "");
    const token = await obtenerToken();
    const control = new AbortController();
    const reloj = setTimeout(() => control.abort(), tiempoLimiteMs);
    let r;
    try {
      r = await fetchImpl(destino, parametros ? { method: "GET", signal: control.signal, headers: { authorization: `Bearer ${token}`, accept: "application/json" } }
        : { method: "POST", signal: control.signal, headers: { authorization: `Bearer ${token}`, "content-type": "application/json", accept: "application/json" }, body: JSON.stringify({ ...(cuerpo ?? {}), versionApp: VERSION_APP }) });
    } catch (e) {
      const agotado = e && e.name === "AbortError";
      anotarError(0, "red", nombre);
      throw new ErrorFlujo({ estado: 0, codigo: "red", flujo: nombre, mensaje: agotado ? `El sistema no respondió en ${Math.round(tiempoLimiteMs / 1000)} segundos. Si guardabas, revisa en Registros si quedó antes de volver a intentar.` : "No se pudo contactar al sistema: revisa la conexión y vuelve a intentarlo." });
    } finally { clearTimeout(reloj); }
    let json = null;
    try { const texto = await r.text(); json = texto ? JSON.parse(texto) : null; } catch { json = null; }
    if (r.status === 202) { anotarError(202, "sinRespuesta", nombre); throw new ErrorFlujo({ estado: 202, codigo: "sinRespuesta", flujo: nombre }); }
    if (r.status >= 200 && r.status < 300 && json && json.ok !== false) return json;
    // Forma común {ok:false, codigo, mensaje}; la plataforma usa {error:{code, message}}; se acepta también {error:"<código>"}
    const err = typeof json?.error === "string" ? { codigo: json.error, mensaje: json.mensaje } : json?.error || json || {};
    anotarError(r.status, err.codigo || err.code, nombre);
    const ra = Number(r.headers?.get?.("retry-after") || NaN); // sin cabecera no es cero: se espera lo previsto
    throw new ErrorFlujo({ estado: r.status, codigo: err.codigo || err.code || "", mensaje: err.mensaje || err.message || "", detalle: { ...(err.detalle || {}), reintentarEn: isFinite(ra) ? ra : null }, flujo: nombre });
  }

  // Lectura con reintentos acotados (sólo errores transitorios). Si el servidor pide esperar más de 10 segundos, no se espera: la persona vería la página quieta;
  // se le dice qué pasa y ella vuelve a intentarlo
  async function leer(nombre, cuerpo, parametros) {
    const de = sesion();
    for (let i = 0; ; i++) {
      try { return await intento(nombre, cuerpo, parametros); }
      catch (e) {
        const transitorio = e.codigo === "red" || e.estado === 429 || e.estado === 503 || e.estado === 502 || e.estado === 504;
        const espera = e.detalle?.reintentarEn != null ? e.detalle.reintentarEn * 1000 : reintentosLecturaMs[i];
        if (!transitorio || i >= reintentosLecturaMs.length || espera > 10000) throw e;
        await esperar(espera);
        if (sesion() !== de) throw e;
      }
    }
  }

  // Lee las listas del tablero; los contactos sólo si el rol los ve (el flujo lo hace cumplir). Las dos lecturas van a la vez: con los flujos cada
  // una tarda varios segundos, y así se espera sólo la más larga. al: el día «AAAA-MM-DD» que se quiere ver como estaba
  async function consultar({ conContactos, al = null }) {
    const dia = al ? { al } : {};
    const contactos = async () => {
      if (!conContactos) return null;
      try { return await leer(FLUJOS.contactos, dia); } catch (e) { if (!e.sinPermiso) throw e; return null; }
    };
    const [r, c] = await Promise.all([leer(FLUJOS.consultar, { listas: LISTAS_CONSULTA, ...dia }), contactos()]);
    const crudo = { leidoEn: r.leidoEn || new Date().toISOString(), usuarios: (r.usuarios || []).map(u => ({ id: Number(u.id), nombre: u.nombre || "", correo: u.correo || "" })) };
    for (const l of LISTAS_CONSULTA) crudo[CLAVE_MODELO[l]] = (r.listas?.[l] || []).map(it => elementoDesdeFlujo(esquema, l, it));
    crudo.contactos = c && (c.listas?.Contactos || []).map(it => elementoDesdeFlujo(esquema, "Contactos", it));
    return crudo;
  }

  // Alta o actualización: un solo intento. Los flujos escriben el registro y después su movimiento; si éste falla contestan 500 «bitacora» con el identificador
  // (sección 3 del contrato). El registro ya está, y mandarlo otra vez haría otro igual, porque los flujos no reconocen la clave de envío: para la página es un
  // guardado, sin versión ni movimiento, que dice en «aviso» lo que le falta
  async function guardar({ lista, elemento = null, campos, claveEnvio = null }) {
    if (!LISTAS_DE_DATOS.includes(lista) && !LISTAS_CATALOGO.includes(lista)) throw new ErrorFlujo({ estado: 400, codigo: "listaNoPermitida", mensaje: `La lista ${lista} no se escribe desde el front.` });
    const cuerpo = { lista, accion: elemento ? "actualizar" : "crear", id: elemento ? elemento.id : null, etag: elemento ? elemento.etag : null, campos: camposHaciaFlujo(esquema, lista, campos), ...(claveEnvio ? { claveEnvio } : {}) };
    if (elemento && !cuerpo.etag) throw new ErrorFlujo({ estado: 400, codigo: "faltaVersion", mensaje: "Sin la versión leída no se actualiza: vuelve a abrir el elemento." });
    return intento(FLUJOS.guardar, cuerpo).catch(e => {
      const id = e.detalle?.id ?? cuerpo.id;
      if (e.codigo !== "bitacora" || id == null) throw e;
      return { ok: true, lista, id: Number(id), version: null, etag: null, accion: cuerpo.accion, movimiento: null, aviso: e.message };
    });
  }

  const registrarDescarga = datos => intento(FLUJOS.descarga, datos);

  // Máquina del tiempo: qué días tuvieron cambios, y quién cambió qué. pasos: después de «de» y hasta «a»; con tipo e id, los de un registro
  const dias = () => leer("dias", null, {});
  const pasos = async ({ de, a, tipo, id } = {}) => (await leer("pasos", null, { de, a, tipo, id })).pasos || [];

  return { consultar, guardar, registrarDescarga, intento, conHistoria: !!tiempo, dias, pasos };
}
