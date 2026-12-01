// Cliente de Microsoft Graph para listas de SharePoint (sección 6 del diseño).
// Lecturas: límite de tiempo y hasta tres reintentos (2, 5 y 10 segundos), respetando
// Retry-After cuando Graph responde 429 o 503. Escrituras: un solo intento, nunca se repiten
// a ciegas, siempre con If-Match y la etiqueta de entidad. Lotes de hasta 20 solicitudes.
// El mismo cliente sirve en modo demostración: sólo cambia la función fetch (servidor simulado).

export class ErrorGraph extends Error {
  constructor({ estado = 0, codigo = "", mensaje = "", reintentarEn = null, detalle = "" }) {
    super(mensaje || detalle || `Error ${estado} de Microsoft Graph`);
    this.name = "ErrorGraph";
    this.estado = estado; this.codigo = codigo; this.reintentarEn = reintentarEn; this.detalle = detalle;
  }
  get accesoDenegado() { return this.estado === 403; }
  get conflicto() { return this.estado === 412 || this.estado === 409; }
}

export const MAXIMO_POR_LOTE = 20;

// Texto para la persona según el estado; el detalle de Graph se conserva aparte
export function mensajeParaPersona(e) {
  if (!(e instanceof ErrorGraph)) return "Ocurrió un error inesperado. Vuelve a intentarlo.";
  switch (e.estado) {
    case 0: return e.detalle || "No hubo respuesta de Microsoft Graph. Revisa la conexión y vuelve a intentarlo.";
    case 401: return "La sesión venció. Vuelve a iniciar sesión.";
    case 403: return "Acceso denegado por SharePoint: tu rol no permite esta acción.";
    case 404: return "No se encontró el elemento o la lista.";
    case 409: case 412: return "Alguien más modificó este elemento después de que lo abriste. Se cargó la versión vigente; revisa y vuelve a guardar.";
    case 429: case 503: return `SharePoint pidió esperar ${e.reintentarEn ?? "unos"} segundos. Espera y vuelve a intentarlo.`;
    case 400: return e.detalle || "SharePoint rechazó los datos.";
    default: return `Microsoft Graph respondió con el error ${e.estado}. Vuelve a intentarlo más tarde.`;
  }
}

const segundosRetryAfter = v => {
  if (v == null) return null;
  const n = Number(v);
  if (isFinite(n)) return Math.max(0, n);
  const f = Date.parse(v);
  return isNaN(f) ? null : Math.max(0, Math.ceil((f - Date.now()) / 1000));
};

export function crearClienteGraph({ base, obtenerToken, fetch: fetchImpl = (...a) => globalThis.fetch(...a), esperar = ms => new Promise(r => setTimeout(r, ms)), tiempoLimiteMs = 20000, reintentosMs = [2000, 5000, 10000], alReintentar = () => {} }) {
  const absoluta = ruta => (/^https:\/\//.test(ruta) ? ruta : base + ruta);
  const relativa = url => (url.startsWith(base) ? url.slice(base.length) : url);

  // Un intento, con límite de tiempo
  async function intento(metodo, ruta, { cuerpo, encabezados = {} } = {}) {
    const token = await obtenerToken();
    const control = new AbortController();
    const reloj = setTimeout(() => control.abort(), tiempoLimiteMs);
    try {
      const r = await fetchImpl(absoluta(ruta), {
        method: metodo, signal: control.signal,
        headers: { authorization: `Bearer ${token}`, accept: "application/json", ...(cuerpo !== undefined ? { "content-type": "application/json" } : {}), ...encabezados },
        body: cuerpo !== undefined ? JSON.stringify(cuerpo) : undefined
      });
      const texto = r.status === 204 ? "" : await r.text();
      let json = null;
      try { json = texto ? JSON.parse(texto) : null; } catch { json = null; }
      return { estado: r.status, cuerpo: json, encabezados: r.headers };
    } catch (e) {
      const agotado = e && e.name === "AbortError";
      throw new ErrorGraph({ estado: 0, codigo: agotado ? "timeout" : "network", detalle: agotado ? `Microsoft Graph no respondió en ${Math.round(tiempoLimiteMs / 1000)} segundos.` : "No hubo respuesta de Microsoft Graph. Revisa la conexión." });
    } finally { clearTimeout(reloj); }
  }

  const aError = r => new ErrorGraph({
    estado: r.estado, codigo: r.cuerpo?.error?.code || "", detalle: r.cuerpo?.error?.message || "",
    reintentarEn: segundosRetryAfter(r.encabezados?.get ? r.encabezados.get("retry-after") : r.encabezados?.["retry-after"])
  });
  const reintentable = estado => estado === 429 || estado === 503 || estado === 500 || estado === 502 || estado === 504;

  // Lectura con reintentos acotados
  async function leer(ruta, opciones = {}) {
    let ultimo;
    for (let i = 0; i <= reintentosMs.length; i++) {
      let r;
      try { r = await intento("GET", ruta, opciones); }
      catch (e) { ultimo = e; if (i < reintentosMs.length) { alReintentar({ intento: i + 1, esperaMs: reintentosMs[i], motivo: e.codigo }); await esperar(reintentosMs[i]); continue; } throw e; }
      if (r.estado >= 200 && r.estado < 300) return r.cuerpo;
      ultimo = aError(r);
      if (!reintentable(r.estado) || i === reintentosMs.length) throw ultimo;
      const espera = (r.estado === 429 || r.estado === 503) && ultimo.reintentarEn != null ? ultimo.reintentarEn * 1000 : reintentosMs[i];
      alReintentar({ intento: i + 1, esperaMs: espera, motivo: r.estado });
      await esperar(espera);
    }
    throw ultimo;
  }

  // Todas las páginas de una colección, siguiendo @odata.nextLink hasta el final
  async function leerTodo(ruta) {
    const valores = [];
    let siguiente = ruta, paginas = 0;
    while (siguiente) {
      if (++paginas > 1000) throw new ErrorGraph({ estado: 0, codigo: "paginas", detalle: "La lista tiene más páginas de las previstas." });
      const r = await leer(relativa(siguiente));
      valores.push(...(r.value || []));
      siguiente = r["@odata.nextLink"] || null;
    }
    return valores;
  }

  // Escrituras: un solo intento, sin reintento a ciegas
  async function escribir(metodo, ruta, cuerpo, encabezados) {
    const r = await intento(metodo, ruta, { cuerpo, encabezados });
    if (r.estado >= 200 && r.estado < 300) return { cuerpo: r.cuerpo, etag: r.encabezados?.get ? r.encabezados.get("etag") : null };
    throw aError(r);
  }
  const crear = (ruta, campos) => escribir("POST", ruta, { fields: campos });
  function actualizarCampos(ruta, campos, etag) {
    if (!etag) throw new ErrorGraph({ estado: 0, codigo: "sinEtiqueta", detalle: "Sin etiqueta de entidad no se escribe: vuelve a abrir el elemento." });
    return escribir("PATCH", ruta, campos, { "if-match": etag });
  }
  function eliminar(ruta, etag) {
    if (!etag) throw new ErrorGraph({ estado: 0, codigo: "sinEtiqueta", detalle: "Sin etiqueta de entidad no se borra: vuelve a abrir el elemento." });
    return escribir("DELETE", ruta, undefined, { "if-match": etag });
  }

  // Lote de solicitudes en grupos de hasta 20. Sólo se reintentan las lecturas (GET) que
  // respondan 429 o 503, después de lo que indique Retry-After.
  async function lote(solicitudes) {
    const resultado = new Map();
    for (let i = 0; i < solicitudes.length; i += MAXIMO_POR_LOTE) {
      let pendientes = solicitudes.slice(i, i + MAXIMO_POR_LOTE).map((s, j) => ({ id: String(i + j + 1), method: s.metodo || "GET", url: relativa(s.ruta), ...(s.cuerpo !== undefined ? { body: s.cuerpo, headers: { "content-type": "application/json", ...(s.encabezados || {}) } } : s.encabezados ? { headers: s.encabezados } : {}) }));
      const soloLecturas = pendientes.every(p => p.method === "GET");
      for (let k = 0; k <= reintentosMs.length && pendientes.length; k++) {
        let r;
        if (soloLecturas) {
          r = { estado: 200, cuerpo: await leerLote(pendientes) };
        } else {
          r = await intento("POST", "/$batch", { cuerpo: { requests: pendientes } });
          if (r.estado !== 200) throw aError(r);
        }
        const respuestas = r.cuerpo.responses || [];
        const limitadas = [];
        let espera = 0;
        for (const resp of respuestas) {
          const sol = pendientes.find(p => p.id === resp.id);
          if ((resp.status === 429 || resp.status === 503) && sol.method === "GET" && k < reintentosMs.length) {
            limitadas.push(sol);
            const ra = segundosRetryAfter(resp.headers?.["retry-after"] ?? resp.headers?.["Retry-After"]);
            espera = Math.max(espera, ra != null ? ra * 1000 : reintentosMs[k]);
          } else resultado.set(resp.id, { id: resp.id, estado: resp.status, cuerpo: resp.body, encabezados: resp.headers || {} });
        }
        pendientes = limitadas;
        if (pendientes.length) { alReintentar({ intento: k + 1, esperaMs: espera, motivo: "lote" }); await esperar(espera); }
      }
    }
    return solicitudes.map((_, n) => resultado.get(String(n + 1)));
  }
  // El contenedor de un lote de lecturas es seguro de repetir
  async function leerLote(pendientes) {
    let ultimo;
    for (let i = 0; i <= reintentosMs.length; i++) {
      let r;
      try { r = await intento("POST", "/$batch", { cuerpo: { requests: pendientes } }); }
      catch (e) { ultimo = e; if (i < reintentosMs.length) { await esperar(reintentosMs[i]); continue; } throw e; }
      if (r.estado === 200) return r.cuerpo;
      ultimo = aError(r);
      if (!reintentable(r.estado) || i === reintentosMs.length) throw ultimo;
      await esperar((r.estado === 429 || r.estado === 503) && ultimo.reintentarEn != null ? ultimo.reintentarEn * 1000 : reintentosMs[i]);
    }
    throw ultimo;
  }

  return { leer, leerTodo, crear, actualizarCampos, eliminar, lote, relativa };
}
