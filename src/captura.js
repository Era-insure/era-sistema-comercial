// Qué pide el formulario según lo que la persona va a hacer, qué le falta a un registro, qué puede proponer la página y qué sigue después de
// guardar. Funciones puras (sin DOM ni red): aquí no hay reglas de negocio nuevas. Lo obligatorio lo siguen diciendo el esquema y la etapa
// (src/modelo.js), y lo revisan otra vez el flujo o la API.
import { camposExigidosPorEtapa, camposVisiblesPorEtapa } from "./modelo.js";
import { dia, isoDeDia, normalizar } from "./formato.js";

/* ---------- En qué orden se pregunta ----------
   grupos: las preguntas del formulario, una por columna, en el orden en que se piensa, con sus campos; se llena de izquierda a derecha y cabe sin desplazarse.
   despues: lo que casi nunca se sabe en ese momento. Va plegado con su nombre y se abre solo si ya tiene algo o si quedó mal. */
export const ORDEN = {
  Oportunidades: {
    grupos: [["Qué es", ["Cuenta", "Servicio", "Title", "ContactoPrincipal"]], ["Cuánto puede entrar", ["Etapa", "MotivoPerdida", "Competidor", "HonorarioEsperado", "Moneda", "TipoIngreso", "FechaEsperadaCierre"]],
      ["Qué sigue", ["ProximoPaso", "FechaProximoPaso", "Responsable"]]],
    despues: ["MontoCliente", "PorcentajeHonorario", "Prioridad"],
    nombre: "Monto del cliente, porcentaje y prioridad"
  },
  Cuentas: {
    grupos: [["Quién es", ["Title", "TipoCuenta", "Pais"]], ["Qué es para ERA", ["Relacion", "ResponsableCuenta", "Origen"]]],
    despues: ["OrigenDetalle", "GrupoEmpresarial", "DentroGrupo", "SitioWeb", "RegistroRegulatorio", "Notas"],
    nombre: "Detalle del origen, grupo, sitio web y notas"
  },
  Contactos: {
    grupos: [["Quién es", ["Title", "Cuenta", "Puesto", "PapelDecision"]], ["Cómo se le encuentra", ["Correo", "Telefono"]]],
    despues: ["OrigenDato", "Activo"],
    nombre: "Origen del dato y si sigue activo"
  },
  Actividades: {
    grupos: [["Con quién", ["Cuenta", "Oportunidad", "Contacto"]], ["Qué pasó", ["TipoActividad", "Fecha", "Title", "Responsable"]], ["Qué sigue", ["SiguientePasoAcordado"]]],
    despues: ["Resultado", "Enlace"],
    nombre: "Resultado y enlace"
  },
  Contratos: {
    grupos: [["Qué es", ["Cuenta", "OportunidadOrigen", "Servicio", "Title"]], ["Cuánto vale", ["TipoIngreso", "Honorario", "Moneda"]], ["Hasta cuándo", ["FechaInicio", "FechaVencimiento", "EstadoContrato", "ResponsableCuenta"]]],
    despues: ["RenovacionAutomatica"],
    nombre: "Renovación automática"
  }
};
// Dos campos que se leen juntos van en un renglón: el importe con su moneda y las dos fechas de un contrato
export const PARES = [["HonorarioEsperado", "Moneda"], ["Honorario", "Moneda"], ["FechaInicio", "FechaVencimiento"]];
// Las columnas en el orden del formulario; las que nadie acomodó (una nueva en el esquema) van al final del último grupo, para que no se pierdan. primero: los
// campos de todos los grupos, seguidos
export function acomodar(lista, columnas) {
  const o = ORDEN[lista];
  if (!o) return { grupos: [["", columnas.slice()]], primero: columnas.slice(), despues: [], nombre: "" };
  const de = claves => claves.map(k => columnas.find(c => c.interno === k)).filter(Boolean), despues = de(o.despues), grupos = o.grupos.map(([titulo, claves]) => [titulo, de(claves)]), puestas = grupos.flatMap(([, L]) => L);
  grupos.at(-1)[1].push(...columnas.filter(c => !puestas.includes(c) && !despues.includes(c)));
  return { grupos, primero: grupos.flatMap(([, L]) => L), despues, nombre: o.nombre };
}

/* ---------- Qué falta ---------- */
export const vacio = v => v == null || v === "";
// Lo obligatorio que un registro no tiene: lo del esquema y lo que exige su etapa. Son los nombres internos, en el orden del formulario
export function faltantes(lista, columnas, campos) {
  const pide = new Set([...columnas.filter(c => c.obligatorio).map(c => c.interno), ...(lista === "Oportunidades" ? camposExigidosPorEtapa(campos.Etapa) : [])]);
  const { primero, despues } = acomodar(lista, columnas);
  return [...primero, ...despues].map(c => c.interno).filter(k => pide.has(k) && vacio(campos[k]));
}
// Los registros marcados «Completar datos», con lo que le falta a cada uno: primero lo que mueve las cifras y el seguimiento
export const LISTAS_POR_COMPLETAR = ["Oportunidades", "Cuentas", "Contratos", "Actividades", "Contactos"];
export function porCompletar(D, columnasDe) {
  const de = { Oportunidades: D.oportunidades, Cuentas: D.cuentas, Contratos: D.contratos, Actividades: D.actividades, Contactos: D.contactos || [] };
  return LISTAS_POR_COMPLETAR.flatMap(lista => de[lista].filter(x => x.campos?.CompletarDatos === true)
    .map(x => ({ lista, x, faltan: faltantes(lista, columnasDe(lista), x.campos) })));
}

/* ---------- Un formulario para cada intención ----------
   Editar enseña todo. Con una intención sólo se ve lo que esa intención cambia, más lo obligatorio que falte: el flujo lo pide en toda
   escritura. propone: valores que la página adelanta y la persona ve antes de confirmar. pide: a lo que se vino; sin eso no hay nada que guardar. */
export const INTENCIONES = {
  etapa: { lista: "Oportunidades", titulo: "Cambiar de etapa", campos: campos => ["Etapa", ...camposExigidosPorEtapa(campos.Etapa), ...(camposVisiblesPorEtapa(campos.Etapa).ocultos.has("Competidor") ? [] : ["Competidor"])] },
  monto: { lista: "Oportunidades", titulo: "Poner el monto", campos: () => ["HonorarioEsperado", "Moneda", "TipoIngreso", "FechaEsperadaCierre"], pide: ["HonorarioEsperado"] },
  paso: { lista: "Oportunidades", titulo: "Escribir el próximo paso", campos: () => ["ProximoPaso", "FechaProximoPaso"], pide: ["ProximoPaso"] },
  cierre: { lista: "Oportunidades", titulo: "Poner la fecha de cierre", campos: () => ["FechaEsperadaCierre"], pide: ["FechaEsperadaCierre"] },
  renovar: { lista: "Contratos", titulo: "Renovar", campos: () => ["FechaVencimiento", "Honorario", "EstadoContrato"], propone: () => ({ EstadoContrato: "Vigente" }), pide: ["FechaVencimiento"] },
  terminar: { lista: "Contratos", titulo: "Terminar", campos: () => ["EstadoContrato"], propone: () => ({ EstadoContrato: "Terminado" }) },
  cliente: { lista: "Cuentas", titulo: "Marcar como cliente", campos: () => ["Relacion"], propone: () => ({ Relacion: "Cliente" }) },
  completar: { titulo: "Completar datos", campos: () => [] }
};

/* ---------- Lo que la página puede proponer ---------- */
// El nombre de una oportunidad o de un contrato es, casi siempre, el del servicio; la cuenta ya se lee a su lado en todas las pantallas
export const tituloSugerido = (lista, campos, { servicios }) => (["Oportunidades", "Contratos"].includes(lista) && !vacio(campos.Servicio) ? servicios.get(Number(campos.Servicio)) || null : null);

// Con quién se habla: la persona principal de la oportunidad, la de la última actividad o la única que tiene la cuenta
export function contactoProbable({ contactos, actividades, oportunidades }, { Cuenta, Oportunidad }) {
  const suyos = (contactos || []).filter(k => k.campos.Activo !== false && Number(k.campos.Cuenta) === Number(Cuenta)), esta = id => suyos.find(k => Number(k.id) === Number(id))?.id ?? null;
  const op = vacio(Oportunidad) ? null : oportunidades.find(o => Number(o.id) === Number(Oportunidad));
  const ultima = actividades.filter(a => (op ? Number(a.campos.Oportunidad) === Number(op.id) : Number(a.campos.Cuenta) === Number(Cuenta)) && a.campos.Contacto != null)
    .sort((a, b) => String(b.campos.Fecha).localeCompare(String(a.campos.Fecha)) || b.id - a.id)[0];
  return esta(op?.campos.ContactoPrincipal) ?? esta(ultima?.campos.Contacto) ?? (suyos.length === 1 ? suyos[0].id : null);
}

// Fechas a un clic. Un sábado o un domingo se recorre al lunes: nadie da seguimiento ese día
const habil = d => d + ({ 6: 2, 0: 1 }[new Date(d * 864e5).getUTCDay()] || 0);
export function fechasRapidas(corte) {
  const m = new Date(corte * 864e5), mes = Date.UTC(m.getUTCFullYear(), m.getUTCMonth() + 1, 1) / 864e5, ultimo = Date.UTC(m.getUTCFullYear(), m.getUTCMonth() + 2, 0) / 864e5;
  const manana = habil(corte + 1);
  return [[manana === corte + 1 ? "Mañana" : "El lunes", manana], ["En una semana", habil(corte + 7)], ["En dos semanas", habil(corte + 14)], ["En un mes", habil(Math.min(mes + m.getUTCDate() - 1, ultimo))]]
    .map(([texto, d]) => ({ texto, dia: d, iso: isoDeDia(d) }));
}
// La misma fecha del año siguiente; el 29 de febrero pasa al 28
export function unAnioMas(iso) {
  const d = dia(iso);
  if (d == null) return null;
  const f = new Date(d * 864e5), a = f.getUTCFullYear() + 1, tope = new Date(Date.UTC(a, f.getUTCMonth() + 1, 0)).getUTCDate();
  return isoDeDia(Date.UTC(a, f.getUTCMonth(), Math.min(f.getUTCDate(), tope)) / 864e5);
}

/* ---------- Para no registrar dos veces lo mismo: avisa, no impide ---------- */
// Cuentas cuyo nombre contiene lo escrito, o al revés. Con menos de cuatro letras casi todo se parece
export function cuentasParecidas(cuentas, nombre, id = null) {
  const q = normalizar(nombre);
  return q.length < 4 ? [] : cuentas.filter(c => Number(c.id) !== Number(id ?? NaN)).filter(c => { const n = normalizar(c.nombre); return n.includes(q) || (n.length >= 4 && q.includes(n)); }).slice(0, 3);
}
// Una oportunidad abierta de la misma cuenta y el mismo servicio
export const mismaOportunidad = (oportunidades, { Cuenta, Servicio }, id = null) => (vacio(Cuenta) || vacio(Servicio) ? null
  : oportunidades.find(o => o.abierta && Number(o.id) !== Number(id ?? NaN) && Number(o.campos.Cuenta) === Number(Cuenta) && Number(o.campos.Servicio) === Number(Servicio)) || null);

/* ---------- Lo que se acaba de guardar ----------
   El sistema contesta con el identificador, la versión y la etiqueta. Con eso y con lo que se mandó, los datos que ya se tienen quedan al día y
   la pantalla lo dice en ese momento; la lectura completa sigue por detrás y tiene la última palabra. */
export function conGuardado(crudo, { lista, clave, columnas, respuesta, campos, quien, hoy, ahora }) {
  const L = crudo[clave];
  if (!Array.isArray(L)) return crudo; // una lista que esta persona no lee
  const id = Number(respuesta.id), previo = L.find(x => Number(x.id) === id), antes = previo?.campos || Object.fromEntries(columnas.map(c => [c.interno, null]));
  const nuevo = { ...antes, ...campos };
  if (columnas.some(c => c.interno === "RegistradoPorNombre")) Object.assign(nuevo, { RegistradoPorNombre: quien.nombre, RegistradoPorOid: quien.oid ?? null, CompletarDatos: false });
  if (lista === "Oportunidades" && (!previo || nuevo.Etapa !== antes.Etapa)) nuevo.FechaEntradaEtapa = isoDeDia(hoy);
  const x = { ...previo, lista, id, version: respuesta.version ?? previo?.version ?? null, etag: respuesta.etag != null ? String(respuesta.etag) : null, creado: previo?.creado ?? ahora, modificado: ahora, campos: nuevo };
  return { ...crudo, [clave]: previo ? L.map(y => (y === previo ? x : y)) : [...L, x] };
}
// ¿Lo recién leído dice lo mismo que lo que ya se ve? Entonces sólo cambia la hora y nada se vuelve a dibujar
const LISTAS_LEIDAS = ["cuentas", "contactos", "oportunidades", "actividades", "contratos", "catalogoEtapas", "catalogoServicios"];
export function mismosDatos(a, b) {
  const foto = c => JSON.stringify([c.usuarios, ...LISTAS_LEIDAS.map(k => c[k] && c[k].map(x => [x.id, x.version, x.etag, x.campos]).sort((p, q) => p[0] - q[0]))]);
  return foto(a) === foto(b);
}

/* ---------- Qué sigue después de guardar ----------
   Lo que en el trabajo viene enseguida, con los datos que ya se saben. Lista de { clave, texto, lista, id, intencion, con }, la primera es la que casi
   siempre toca. D: los datos con lo recién guardado. */
export function queSigue(D, lista, id, { alta = true } = {}) {
  const cuenta = c => D.cuentaPorId.get(Number(c));
  if (lista === "Cuentas" && alta) return [
    { clave: "contacto", texto: "Agregar un contacto", lista: "Contactos", con: { Cuenta: id } },
    { clave: "oportunidad", texto: "Registrar una oportunidad", lista: "Oportunidades", con: { Cuenta: id, Responsable: cuenta(id)?.campos.ResponsableCuenta ?? null } }];
  if (lista === "Contactos" && alta) {
    const k = D.contactos?.find(x => x.id === id), c = cuenta(k?.campos.Cuenta), abiertas = D.oportunidades.filter(o => o.abierta && o.campos.Cuenta === c?.id);
    if (!c) return [];
    return [...(abiertas.length === 1 ? [{ clave: "actividad", texto: "Registrar una actividad", lista: "Actividades", con: { Cuenta: c.id, Oportunidad: abiertas[0].id, Contacto: id } }] : []),
      { clave: "oportunidad", texto: "Registrar una oportunidad", lista: "Oportunidades", con: { Cuenta: c.id, ContactoPrincipal: id, Responsable: c.campos.ResponsableCuenta ?? null } }];
  }
  if (lista === "Oportunidades") {
    const o = D.oportunidades.find(x => x.id === id);
    if (o?.etapa === "Cerrado ganado" && !contratoDe(D, id)) return [contratoDesde(o)];
    if (o?.abierta && alta) return [{ clave: "actividad", texto: "Registrar una actividad", lista: "Actividades", con: { Cuenta: o.campos.Cuenta, Oportunidad: id, Contacto: o.campos.ContactoPrincipal ?? null } }];
  }
  if (lista === "Contratos") {
    const c = D.contratos.find(x => x.id === id), k = cuenta(c?.campos.Cuenta);
    if (c?.activo && k && k.campos.Relacion !== "Cliente") return [{ clave: "cliente", texto: `Marcar a ${k.nombre} como cliente`, lista: "Cuentas", id: k.id, intencion: "cliente" }];
  }
  return [];
}
export const contratoDe = (D, oportunidad) => D.contratos.find(c => Number(c.campos.OportunidadOrigen) === Number(oportunidad)) || null;
// Un contrato nace de su oportunidad: lo que ya se acordó no se vuelve a escribir
export const contratoDesde = o => ({ clave: "contrato", texto: "Registrar el contrato", lista: "Contratos", con: {
  Cuenta: o.campos.Cuenta, OportunidadOrigen: o.id, Servicio: o.campos.Servicio ?? null, ResponsableCuenta: o.cuenta?.campos.ResponsableCuenta ?? o.campos.Responsable ?? null, Title: o.campos.Title,
  TipoIngreso: o.campos.TipoIngreso ?? null, Honorario: o.campos.HonorarioEsperado ?? null, Moneda: o.campos.Moneda || "Dólares", EstadoContrato: "Vigente" } });

/* ---------- Una actividad y lo que sigue con su oportunidad ---------- */
// Lo de la oportunidad que se pone al día al registrar la actividad: el próximo paso, su fecha y la etapa. Lo demás que exige la etapa sólo se
// enseña si se cambió de etapa o si falta; si no, ya está en su ficha
export const SEGUIMIENTO = ["ProximoPaso", "FechaProximoPaso", "Etapa", "HonorarioEsperado", "TipoIngreso", "FechaEsperadaCierre", "MotivoPerdida", "Competidor"];
export function verEnSeguimiento(antes, campos) {
  const { ocultos } = camposVisiblesPorEtapa(campos.Etapa), exige = camposExigidosPorEtapa(campos.Etapa), cambio = campos.Etapa !== antes.Etapa;
  return SEGUIMIENTO.filter(k => !ocultos.has(k) && (["ProximoPaso", "FechaProximoPaso", "Etapa"].includes(k) || (exige.includes(k) && (cambio || vacio(antes[k]))) || (k === "Competidor" && cambio)));
}
// Lo que una etapa no usa se borra al guardarla: una cerrada no tiene próximo paso y sólo una perdida tiene motivo
export function sinLoQueNoUsa(campos) {
  const { ocultos } = camposVisiblesPorEtapa(campos.Etapa);
  return Object.fromEntries(Object.entries(campos).map(([k, v]) => [k, ocultos.has(k) ? null : v]));
}

/* ---------- Dos personas cambiaron el mismo registro ----------
   Lo que esta persona cambió se pone sobre la versión vigente; donde las dos escribieron, se dice qué escribió la otra */
export function sobreLaVigente(columnas, antes, mio, vigente) {
  const igual = (a, b) => (vacio(a) && vacio(b)) || String(a) === String(b), valores = { ...vigente }, otra = [];
  for (const { interno: k } of columnas) {
    const cambie = !igual(antes[k], mio[k]), cambio = !igual(antes[k], vigente[k]);
    if (cambie) valores[k] = mio[k];
    if (cambio) otra.push({ interno: k, valor: vigente[k] ?? null, choca: cambie && !igual(mio[k], vigente[k]) });
  }
  return { valores, otra };
}
