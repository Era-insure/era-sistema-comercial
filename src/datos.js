// Repositorio de SharePoint por Microsoft Graph: traduce entre los elementos de lista y el modelo
// a partir de esquema/listas.json. Lee con $expand=fields($select=…) (primera página de todas las
// listas en un lote y después cada @odata.nextLink), crea y actualiza con If-Match y lee
// versiones. Desde la decisión de escribir y leer por flujos, el front ya no lo usa directamente:
// lo usan los flujos simulados del modo de demostración, que hacen lo que harán los flujos reales
// con la conexión de su dueño. No guarda nada en el navegador.
import { ErrorGraph } from "./graph.js";

export const LISTAS_LECTURA = ["CatalogoEtapas", "CatalogoServicios", "Cuentas", "Contactos", "Oportunidades", "Actividades", "Contratos", "UsuariosSitio"];
const CLAVE_MODELO = { CatalogoEtapas: "catalogoEtapas", CatalogoServicios: "catalogoServicios", Cuentas: "cuentas", Contactos: "contactos", Oportunidades: "oportunidades", Actividades: "actividades", Contratos: "contratos", Movimientos: "movimientos", UsuariosSitio: "usuarios" };
const SISTEMA = ["Created", "Modified", "_UIVersionString"];

export function columnasDeLista(esquema, nombre) {
  if (nombre === "UsuariosSitio") return [{ interno: "Title", visible: "Nombre", tipo: "texto" }, { interno: "EMail", visible: "Correo", tipo: "texto" }];
  const l = esquema.listas.find(x => x.nombre === nombre);
  return [{ interno: "Title", visible: l.titulo.visible, tipo: "texto", obligatorio: !!l.titulo.obligatorio }, ...l.columnas];
}
const nombreGraph = c => (c.tipo === "busqueda" || c.tipo === "persona" ? `${c.interno}LookupId` : c.interno);
export const seleccion = (esquema, nombre) => [...columnasDeLista(esquema, nombre).map(nombreGraph), ...SISTEMA].join(",");

// Fecha de Graph (medianoche del sitio expresada en UTC) a «AAAA-MM-DD» en la zona del sitio
export function fechaDesdeGraph(v, zona) {
  if (!v) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return v;
  return new Intl.DateTimeFormat("en-CA", { timeZone: zona, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(v));
}

export function crearRepositorio({ graph, esquema, sitio, listas, zona = "America/Mexico_City" }) {
  let sitioId = /:/.test(sitio) ? null : sitio;
  const segmento = nombre => encodeURIComponent(listas[nombre] || nombre);
  const rutaLista = nombre => `/sites/${sitioId}/lists/${segmento(nombre)}`;

  async function resolverSitio() {
    if (!sitioId) sitioId = (await graph.leer(`/sites/${sitio}`)).id;
    return sitioId;
  }

  function normalizar(nombre, it) {
    const f = it.fields || {};
    const campos = {};
    for (const c of columnasDeLista(esquema, nombre)) {
      const v = f[nombreGraph(c)];
      if (v == null || v === "") { campos[c.interno] = null; continue; }
      if (c.tipo === "busqueda" || c.tipo === "persona") campos[c.interno] = Number(v);
      else if (c.tipo === "fecha") campos[c.interno] = fechaDesdeGraph(v, zona);
      else campos[c.interno] = v;
    }
    return {
      lista: nombre, id: Number(it.id), etag: it.eTag || it["@odata.etag"] || f["@odata.etag"] || null, version: f._UIVersionString || null,
      creado: it.createdDateTime || f.Created, modificado: it.lastModifiedDateTime || f.Modified,
      // Con escritura por flujos, «Modificado por» de SharePoint es el dueño de la conexión: la
      // persona real es la que el flujo escribió en RegistradoPor*
      creadoPor: { id: it.createdBy?.user?.id || null, nombre: it.createdBy?.user?.displayName || "" },
      modificadoPor: campos.RegistradoPorOid ? { id: campos.RegistradoPorOid, nombre: campos.RegistradoPorNombre || "" } : { id: it.lastModifiedBy?.user?.id || null, nombre: it.lastModifiedBy?.user?.displayName || "" },
      campos
    };
  }

  function haciaGraph(nombre, campos) {
    const out = {};
    for (const [k, v] of Object.entries(campos)) {
      const c = columnasDeLista(esquema, nombre).find(x => x.interno === k);
      if (!c) throw new Error(`La columna «${k}» no está en el esquema de ${nombre}.`);
      out[nombreGraph(c)] = v === "" ? null : v;
    }
    return out;
  }

  // Lee las listas indicadas. Contactos sin permiso queda en null; cualquier otra lista sin
  // permiso detiene la lectura con «acceso denegado».
  async function leerListas(nombres = LISTAS_LECTURA) {
    await resolverSitio();
    const rutas = nombres.map(n => `${rutaLista(n)}/items?$expand=fields($select=${seleccion(esquema, n)})&$top=200`);
    const primeras = await graph.lote(rutas.map(ruta => ({ metodo: "GET", ruta })));
    const crudo = { leidoEn: new Date().toISOString() };
    for (const [i, nombre] of nombres.entries()) {
      const r = primeras[i];
      if (r.estado === 403 && nombre === "Contactos") { crudo.contactos = null; continue; }
      if (r.estado < 200 || r.estado >= 300) throw new ErrorGraph({ estado: r.estado, codigo: r.cuerpo?.error?.code, detalle: `${nombre}: ${r.cuerpo?.error?.message || "sin detalle"}` });
      const valores = [...(r.cuerpo.value || [])];
      if (r.cuerpo["@odata.nextLink"]) valores.push(...await graph.leerTodo(graph.relativa(r.cuerpo["@odata.nextLink"])));
      crudo[CLAVE_MODELO[nombre]] = nombre === "UsuariosSitio"
        ? valores.map(it => ({ id: Number(it.id), nombre: it.fields?.Title || "", correo: it.fields?.EMail || "" }))
        : valores.map(it => normalizar(nombre, it));
    }
    return crudo;
  }

  async function leerElemento(nombre, id) {
    await resolverSitio();
    return normalizar(nombre, await graph.leer(`${rutaLista(nombre)}/items/${id}?$expand=fields($select=${seleccion(esquema, nombre)})`));
  }

  async function crear(nombre, campos) {
    await resolverSitio();
    const r = await graph.crear(`${rutaLista(nombre)}/items`, haciaGraph(nombre, campos));
    return normalizar(nombre, r.cuerpo);
  }

  // Actualiza sólo las columnas indicadas, con la etiqueta de entidad del elemento leído
  async function actualizar(nombre, elemento, campos) {
    await resolverSitio();
    await graph.actualizarCampos(`${rutaLista(nombre)}/items/${elemento.id}/fields`, haciaGraph(nombre, campos), elemento.etag);
    return leerElemento(nombre, elemento.id);
  }

  // Versiones del elemento, de la más reciente a la más antigua, con sus campos
  async function versiones(nombre, id) {
    await resolverSitio();
    const r = await graph.leerTodo(`${rutaLista(nombre)}/items/${id}/versions?$expand=fields`);
    return r.map(v => ({ version: v.id, modificado: v.lastModifiedDateTime, modificadoPor: { id: v.lastModifiedBy?.user?.id || null, nombre: v.lastModifiedBy?.user?.displayName || "" }, campos: normalizar(nombre, { fields: v.fields || {} }).campos }));
  }

  return { resolverSitio, leerListas, leerTodo: () => leerListas(), leerElemento, crear, actualizar, versiones, columnas: n => columnasDeLista(esquema, n) };
}
