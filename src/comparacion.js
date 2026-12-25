// Máquina del tiempo: qué registros se comparan en cada sección al ver dos días, qué cifras explican la diferencia y cómo se lee en palabras
// cada dato que cambió. La cuenta, su vista y la historia de la ficha son del módulo común (vendor/tiempo); aquí sólo se le dice cómo se llaman
// los registros de este sistema y con qué regla sale cada cifra, que es la misma del tablero (modelo.js). Funciones puras, sin página ni red.
import * as M from "./modelo.js";
import * as Fm from "./formato.js";
import { columnasDeLista } from "./datos.js";
import { RESERVADAS } from "./flujos.js";

// Cada lista: su tipo en los pasos de la historia, dónde están sus registros en los datos preparados y cómo se nombran
export const REGISTROS = {
  Oportunidades: { tipo: "Oportunidad", datos: "oportunidades", genero: "f" },
  Contratos: { tipo: "Contrato", datos: "contratos", genero: "m" },
  Cuentas: { tipo: "Cuenta", datos: "cuentas", genero: "f" },
  Actividades: { tipo: "Actividad", datos: "actividades", genero: "f" },
  Contactos: { tipo: "Contacto", datos: "contactos", genero: "m" }
};
const LISTA_DE_TIPO = Object.fromEntries(Object.entries(REGISTROS).map(([lista, r]) => [r.tipo, lista]));
const registros = (D, lista) => D[REGISTROS[lista].datos] || [];

// Las listas de cada sección, en el orden de sus cifras en el tablero. lista: la que se ve en Registros. «Nuevo registro» no se compara
const SECCIONES = {
  tablero: ["Contratos", "Oportunidades"], oportunidades: ["Oportunidades"], cuentas: ["Cuentas"], actividades: ["Actividades"],
  renovaciones: ["Contratos", "Oportunidades"], reporte: ["Contratos", "Oportunidades"]
};
export const listasDeSeccion = (seccion, lista) => (seccion === "registros" ? [lista] : SECCIONES[seccion] || []);

/* ---------- Cómo se nombra un registro y cómo se lee un dato ---------- */

export const nombreDe = x => (x.lista === "Cuentas" ? x.nombre : x.lista === "Contactos" ? x.campos.Title : x.cuenta?.nombre || "(Sin cuenta)");
export const rotulo = x => `${nombreDe(x)}, ${Fm.identificador(x.lista, x.id)}`;

// El nombre de lo que un registro señala por su identificador. fotos: los datos preparados donde se busca, en orden: un paso de agosto puede
// hablar de una cuenta que se dio de alta en octubre. Lo que no está en ninguno se dice con su identificador, sin adivinar
export function crearNombres(...fotos) {
  const buscar = f => { for (const D of fotos) { const v = D && f(D); if (v) return v; } return null; };
  const de = {
    Cuentas: id => buscar(D => D.cuentaPorId.get(id)?.nombre) || `Cuenta ${id}`,
    Contactos: id => buscar(D => D.contactos?.find(k => k.id === id)?.campos.Title) || `Contacto ${id}`,
    CatalogoServicios: id => buscar(D => D.servicios.get(id)) || `Servicio ${id}`,
    Oportunidades: id => { const titulo = buscar(D => D.oportunidades.find(o => o.id === id)?.campos.Title); return Fm.identificador("Oportunidades", id) + (titulo ? `, ${titulo}` : ""); },
    Personas: id => buscar(D => D.usuarios.get(id)?.nombre) || `Persona ${id}`
  };
  return (col, id) => de[col.tipo === "persona" ? "Personas" : col.lista_origen](Number(id));
}

// Un texto largo se corta en una palabra y dice cuántos caracteres tiene: si no, dos versiones que empiezan igual se leerían iguales
const LARGO = 120;
function entreComillas(v) {
  const t = String(v).replace(/\s+/g, " ").trim();
  return t.length <= LARGO ? `«${t}»` : `«${t.slice(0, LARGO).replace(/\s+\S*$/, "")}…» (${Fm.numero(t.length)} caracteres)`;
}
// El valor de una columna dentro de una frase («Etapa: de Identificado a Negociación»); vacío es nulo y el módulo dice «sin dato»
export function valorEnTexto(col, v, nombrar) {
  if (v == null || v === "") return null;
  switch (col.tipo) {
    case "busqueda": case "persona": return nombrar(col, v);
    case "fecha": return Fm.fecha(v);
    case "si_no": return v ? "sí" : "no";
    case "numero": return M.MONTOS.has(col.interno) ? `${Fm.numero2(v / 1000)} miles` : Fm.numero2(v);
    default: return col.interno === "Title" || M.TEXTOS_LIBRES.has(col.interno) ? entreComillas(v) : String(v);
  }
}
const exacto = v => Number(v).toLocaleString("es-MX", { maximumFractionDigits: 6 });

// Las columnas que una persona captura; sin permiso para ver contactos, tampoco las que señalan a uno
const columnasDe = (esquema, lista, conContactos) => columnasDeLista(esquema, lista).filter(c => !RESERVADAS.has(c.interno) && !c.retirado && (conContactos || c.lista_origen !== "Contactos"));

/* ---------- Pasos de la historia ---------- */

// Los pasos llegan con los valores como están en la base; aquí se vuelven texto. Lo que habla de un contacto no se enseña a quien no los ve
export function traducirPasos(pasos, { esquema, nombrar, conContactos }) {
  const columnas = new Map();
  const deTipo = tipo => { if (!columnas.has(tipo)) columnas.set(tipo, LISTA_DE_TIPO[tipo] ? columnasDe(esquema, LISTA_DE_TIPO[tipo], true) : []); return columnas.get(tipo); };
  return pasos.map(p => ({ ...p, campos: (p.campos || []).flatMap(c => {
    const col = deTipo(p.tipo).find(x => x.interno === c.campo || `${x.interno}Id` === c.campo);
    if (!col) return [c];
    if (col.lista_origen === "Contactos" && !conContactos) return [];
    const [antes, despues] = [c.antes, c.despues].map(v => valorEnTexto(col, v, nombrar));
    // Un cambio que el redondeo a miles no deja ver se dice con el importe completo
    return [antes === despues && typeof c.antes === "number" && typeof c.despues === "number" ? { ...c, antes: exacto(c.antes), despues: exacto(c.despues) } : { ...c, antes, despues }];
  }) }));
}
// Cómo se dice el primer paso. El que llegó con la carga de datos no tiene evento: no lo creó nadie en el sistema
export function textoDeAlta(lista, pasos) {
  const { tipo, genero } = REGISTROS[lista];
  return (pasos.length && pasos[0].evento == null && pasos[0].actividad_nombre) || `Se creó ${genero === "f" ? "la" : "el"} ${tipo.toLowerCase()}`;
}

/* ---------- Comparación de dos días ---------- */

// Cada cifra del tablero, explicada registro por registro: lo que aporta uno sale de la misma selección y la misma suma que la tarjeta, y el
// total es el de la tarjeta. Los importes van en miles, como se leen; la tolerancia es de un centavo
function medidaDe(clave) {
  const c = M.CIFRAS[clave], enMiles = c.unidad ? 1000 : 1;
  const aporta = x => { const L = c.seleccion({ [c.tipo]: [x] }); return !L.length || (c.unidad && !M.conMonto(L, c.campo)) ? null : c.unidad ? c.valor(L) / enMiles : 1; };
  return { clave, nombre: c.titulo, unidad: c.unidad || c.tipo, conteo: !c.unidad, ...(c.unidad ? { tolerancia: 0.00001 } : {}), aporta,
    total: L => M.calcularCifras({ contratos: [], oportunidades: [], [c.tipo]: L })[clave].valor / enMiles };
}
function medidasDe(lista) {
  const { datos } = REGISTROS[lista], claves = Object.keys(M.CIFRAS).filter(k => M.CIFRAS[k].tipo === datos);
  // Cuentas, actividades y contactos no tienen cifra en el tablero: se cuentan, como en su sección
  return claves.length ? claves.map(medidaDe) : [{ clave: datos, nombre: lista, unidad: datos, conteo: true, aporta: () => 1, total: L => L.length }];
}

/* Lo que mueve una cifra sin que nadie edite el registro. En este sistema ninguna cifra depende de la fecha: es siempre otro registro el que cambió.
   Se dice con un nombre propio, para que no parezca obra de quien haya editado el registro esos días. causa: cómo se dice qué fue.
   seria(a): el valor que tendría ese dato en la segunda fecha si nadie hubiera tocado el registro; sin ella, el que tiene */

// Con un filtro de la cuenta puesto, el dato que lo hizo entrar o salir. Si a la oportunidad la cambiaron de cuenta, eso sí es una edición
const DE_SU_CUENTA = { pais: "País de su cuenta", relacion: "Relación de su cuenta con ERA", tipo: "Tipo de su cuenta" };
const deSuCuenta = (filtros, intacto) => Object.keys(DE_SU_CUENTA).filter(k => filtros[k] != null).map(k => ({ clave: `cuenta-${k}`, nombre: DE_SU_CUENTA[k], valor: x => x.f[k], causa: "un dato de su cuenta", seria: a => intacto(a).f[k] }));

// Con el filtro de responsable puesto: quien se da de baja deja de estar entre las personas y lo suyo se lee «(Sin responsable)»; si vuelve, regresa
const personaDe = x => x.campos.Responsable ?? x.campos.ResponsableCuenta ?? null;
function deSuResponsable(pares) {
  const dice = new Map();
  for (const [a, b] of pares) if (personaDe(a) === personaDe(b) && a.f.responsable !== b.f.responsable) for (const x of [a, b]) dice.set(x, b.f.responsable === M.VACIOS.responsable ? "baja" : "regreso");
  const campo = (clave, nombre, causa) => ({ clave: `responsable-${clave}`, nombre, valor: x => (dice.get(x) === clave ? x.responsable || M.VACIOS.responsable : null), causa });
  return [campo("baja", "Su responsable se dio de baja", "la baja de su responsable"), campo("regreso", "Su responsable volvió a estar activo", "el regreso de su responsable")];
}

// Lo que las cifras de una oportunidad toman del catálogo de etapas. Se comparan los dos catálogos en la etapa que tiene en la segunda fecha: si además
// cambió de etapa, eso es aparte. La probabilidad sólo se dice de las que se suman
function delCatalogo(pares, antes, despues, dentro) {
  const dice = new Map();
  for (const [a, b] of pares) {
    const seSuma = dentro.has(b) && b.abierta && b.enMoneda && !!b.anualizado;
    for (const [x, D] of [[a, antes], [b, despues]]) dice.set(x, { probabilidad: seSuma ? M.etapaInfo(D.etapas, b.etapa)?.Probabilidad : null, abierta: M.etapaAbierta(D.etapas, b.etapa) });
  }
  const campo = (clave, nombre, formato) => ({ clave: `catalogo-${clave}`, nombre: `Catálogo de etapas, ${nombre}`, valor: x => dice.get(x)?.[clave], formato, causa: "el catálogo de etapas" });
  return [campo("probabilidad", "probabilidad", Fm.porcentaje), campo("abierta", "cuenta como abierta", v => (v ? "sí" : "no"))];
}
// Los registros de una lista como estarían en la segunda fecha si nadie los hubiera tocado: los de la primera, con las cuentas, las personas y el
// catálogo de la segunda
function intactos(datos, antes, despues) {
  const D = M.prepararDatos({ ...despues.crudo, [datos]: antes.crudo[datos] }, { ...despues, semaforo: despues.umbrales });
  return { D, de: new Map((D[datos] || []).map(x => [x.id, x])) };
}
/* Una cuenta y un contacto se ven con los filtros por las oportunidades y los contratos de esa cuenta. Qué los hizo entrar o salir se comprueba, no se
   supone: a la primera fecha se le pone una sola cosa de la segunda (las personas, las cuentas o las oportunidades y los contratos) y se mira si con ésa
   bastaba; si ninguna bastaba sola, son las que hicieron falta. seria(a): si cumpliría los filtros en la segunda fecha sin que nadie lo hubiera tocado */
const LIGADAS = { personas: ["usuarios"], cuentas: ["cuentas"], tratos: ["oportunidades", "contratos"] };
const DATO_DE_CUENTA = { pais: "Pais", relacion: "Relacion", tipo: "TipoCuenta" };
function deLoLigado(lista, pares, { antes, despues, filtros, pasan, cumple, seria }) {
  const esCuenta = lista === "Cuentas", cosas = Object.keys(LIGADAS).filter(k => !(esCuenta && k === "cuentas")), dice = new Map(), suya = x => Number(esCuenta ? x.id : x.campos.Cuenta);
  const con = L => new Set([...pasan(M.prepararDatos({ ...antes.crudo, ...Object.fromEntries(L.flatMap(k => LIGADAS[k]).map(d => [d, despues.crudo[d]])) }, { ...antes, semaforo: antes.umbrales }))].map(x => x.id));
  const sola = new Map(cosas.map(k => [k, con([k])])), menos = new Map(cosas.map(k => [k, con(cosas.filter(x => x !== k))]));
  const tratos = (D, id, L = D) => [...L.oportunidades, ...L.contratos].filter(x => Number(x.campos.Cuenta) === id), FA = M.filtrar(antes, filtros), FB = M.filtrar(despues, filtros);
  const nombres = (D, sinD, id) => [...new Set([...tratos(antes, id), ...tratos(despues, id)].map(personaDe).filter(p => D.usuarios.has(Number(p)) && !sinD.usuarios.has(Number(p))).map(p => D.usuarios.get(Number(p)).nombre))].sort().join(" y ");
  for (const [a, b] of pares) {
    const era = cumple(antes, a), es = cumple(despues, b), nadie = a.versionUtc === b.versionUtc, id = suya(b);
    if (era === es || (!nadie && seria(a) !== es)) continue;
    let fue = cosas.filter(k => sola.get(k).has(a.id) === es);
    if (!fue.length && seria(a) === es) fue = cosas.filter(k => menos.get(k).has(a.id) === era);
    const baja = es === (filtros.responsable === M.VACIOS.responsable), pone = (clave, va, vb) => { for (const [x, v] of [[a, va], [b, vb]]) dice.set(x, { ...dice.get(x), [clave]: v }); };
    if (fue.includes("personas")) pone(...(baja ? ["baja", nombres(antes, despues, id), M.VACIOS.responsable] : ["regreso", M.VACIOS.responsable, nombres(despues, antes, id)]));
    if (fue.includes("cuentas")) for (const [k, dato] of Object.entries(DATO_DE_CUENTA)) if (filtros[k] != null) pone(k, ...[antes, despues].map(D => D.cuentaPorId.get(id)?.campos[dato] || M.VACIOS[k]));
    if (fue.includes("tratos")) pone("tratos", tratos(antes, id, FA).length, tratos(despues, id, FB).length);
    if (!fue.length && nadie) pone("otro", era ? "sí" : "no", es ? "sí" : "no");
  }
  const campo = (clave, nombre, causa) => ({ clave: `ligado-${clave}`, nombre, valor: x => dice.get(x)?.[clave], causa });
  return [campo("baja", "Su responsable se dio de baja", "la baja de su responsable"), campo("regreso", "Su responsable volvió a estar activo", "el regreso de su responsable"),
    ...Object.entries(DE_SU_CUENTA).map(([k, nombre]) => campo(k, nombre, "un dato de su cuenta")),
    esCuenta ? campo("tratos", "Sus oportunidades y contratos con estos filtros", "lo que pasó en sus oportunidades o en sus contratos") : campo("tratos", "Oportunidades y contratos de su cuenta con estos filtros", "lo que pasó en las oportunidades o en los contratos de su cuenta"),
    campo("otro", "Cumple los filtros", "otro registro ligado")];
}

const igual = (x, y) => (x ?? null) === (y ?? null) || (typeof x === "number" && typeof y === "number" && Math.abs(x - y) < 1e-9);

// Lo que el módulo común necesita para comparar una lista. antes y despues: los datos preparados de cada día, completos: un registro que cambió
// de responsable «cambió», no «se eliminó». Entra a la comparación el que cumple los filtros en alguna de las dos fechas; las cifras, como las
// del tablero, sólo suman a quien los cumple en la suya. abrir(cambio): enseña su ficha
export function parteDe(lista, { antes, despues, pasos, filtros, esquema, nombrar, conContactos, abrir = null }) {
  const { tipo, datos, genero } = REGISTROS[lista], A = registros(antes, lista), B = registros(despues, lista), medidas = medidasDe(lista);
  const pasan = D => { const F = M.filtrar(D, filtros); return new Set({ ...F, ...M.conCuentas(D, F, filtros) }[datos]); };
  const sin = intactos(datos, antes, despues), intacto = a => sin.de.get(a.id), pasaIntacto = pasan(sin.D), enAntes = pasan(antes), enDespues = pasan(despues), dentro = new Set([...enAntes, ...enDespues]);
  const luego = new Map(B.map(x => [x.id, x])), pares = A.filter(a => luego.has(a.id)).map(a => [a, luego.get(a.id)]).filter(par => par.some(x => dentro.has(x)));
  // Un renglón enseña los primeros datos que cambiaron. Va primero lo que mueve una cifra: lo que hace entrar o salir del filtro y lo que se suma
  const ligada = lista === "Cuentas" || lista === "Contactos", quien = !ligada && filtros.responsable != null, enLaCifra = new Set(Object.values(M.CIFRAS).filter(c => c.tipo === datos).flatMap(c => c.columnas));
  const lugar = c => (quien && c.tipo === "persona" ? 0 : enLaCifra.has(c.visible) ? 1 : 2);
  const columnas = columnasDe(esquema, lista, conContactos), en = n => columnas.filter(c => lugar(c) === n).map(c => ({ clave: c.interno, nombre: c.visible, valor: x => x.campos[c.interno], formato: v => valorEnTexto(c, v, nombrar) }));
  const deOtro = ligada ? deLoLigado(lista, pares, { antes, despues, filtros, pasan, cumple: (D, x) => (D === antes ? enAntes : enDespues).has(x), seria: a => pasaIntacto.has(intacto(a)) }) : [...(quien ? deSuResponsable(pares) : []), ...deSuCuenta(filtros, intacto)];
  const campos = [...deOtro, ...en(0), ...en(1), ...(lista === "Oportunidades" ? delCatalogo(pares, antes, despues, dentro) : []), ...en(2)];
  // Lo que movió otra cosa en cada registro: los datos de arriba que cambiaron y que habrían cambiado igual si nadie lo hubiera tocado
  const ajenos = (a, b) => campos.filter(c => c.causa && !igual(c.valor(a), c.valor(b)) && igual(c.seria ? c.seria(a) : c.valor(b), c.valor(b))), dichas = L => [...new Set(L.map(c => c.causa))];
  // De los que además editó alguien, aquellos en que no fue eso, o no sólo eso, lo que movió la cifra
  const conCausa = new Set(pares.filter(([a, b]) => ajenos(a, b).length && medidas.some(m => {
    const [era, es, seria] = [[enAntes, a], [enDespues, b], [pasaIntacto, intacto(a)]].map(([pasa, x]) => (pasa.has(x) ? m.aporta(x) : null));
    return !igual(era, es) && !igual(seria, era) && (igual(seria, es) || (es != null && seria != null));
  })).map(([a]) => a));
  const causasDe = (c, vale = () => true) => dichas(campos.filter(x => x.causa && c.campos.some(y => y.campo === x.clave && vale(y))));
  for (const c of campos) if (c.causa) c.siNadieLoEdita = (a, b) => (conCausa.has(a) && ajenos(a, b).includes(c) ? c.valor(b) : c.valor(a));
  for (const m of medidas) m.siNadieLoEdita = a => m.aporta(conCausa.has(a) ? intacto(a) : a);
  return { antes: A, despues: B, pasos, cfg: {
    tipo, llave: x => x.id, nombre: rotulo, version: x => x.versionUtc, filtro: x => dentro.has(x), abrir,
    // Cada registro dice sólo lo que lo cambió a él
    sinEditar: c => [`Nadie ${genero === "f" ? "la" : "lo"} editó`, causasDe(c).join(" y por ")].filter(Boolean).join(": cambió por "),
    pasaSiNadieLoEdita: a => (conCausa.has(a) ? pasaIntacto.has(intacto(a)) : enAntes.has(a)),
    causa: c => causasDe(c, y => y.sinEdicion).join(" y "),
    sustantivo: { uno: tipo.toLowerCase(), varios: datos, genero, nuevo: `${tipo} ${genero === "f" ? "nueva" : "nuevo"}`, quitado: "Se eliminó" },
    campos, medidas
  } };
}

// La cifra que se explica al entrar: la que la persona venía viendo o, si aquí no está, la primera que cambió. Se empieza por las dos que forman la
// meta, la cartera anualizada y el pipeline ponderado, y se sigue en el orden del tablero. comparar: el del módulo común
export function cifraInicial(partes, comparar, recordada = null) {
  const claves = partes.flatMap(p => p.cfg.medidas.map(m => m.clave));
  if (claves.includes(recordada)) return recordada;
  const orden = [...Object.values(M.DEFINICION_META).map(d => d.cifra), ...claves].filter(k => claves.includes(k));
  const cambiaron = new Set(partes.flatMap(p => comparar(p.antes, p.despues, p.cfg).cuadre.filter(c => c.registros.length).map(c => c.clave)));
  return orden.find(k => cambiaron.has(k)) ?? orden[0];
}
