// Reglas del sistema comercial: roles, montos, semáforo, criterios de salida, dependencias del
// formulario, las seis cifras del tablero y los agregados de las gráficas. Funciones puras (sin
// DOM ni red): las usan las vistas, el reporte para Dirección, el formulario, el simulador de
// flujos y las pruebas unitarias, para que cada regla tenga una sola definición.
import { dia, diaLocal, fechaDeDia, normalizar } from "./formato.js";

export const ROLES = ["Registra", "Consulta", "Administra"];
// Quién ve otro día (la máquina del tiempo): sólo el administrador del sistema. Para abrirla a otro rol se cambia este renglón y el de la API
// (VEN_OTRO_DIA en backend/app/main.py), que es la que lo hace cumplir
export const VEN_OTRO_DIA = ["Administra"];
export const SEMAFOROS = ["Rojo", "Amarillo", "Verde", "Cerrado"];

/* ---------- Roles ---------- */

// Roles válidos del token: tolera que la notificación «roles» no exista, venga vacía o traiga valores desconocidos
export function rolesValidos(roles) {
  if (!Array.isArray(roles)) return [];
  return ROLES.filter(r => roles.includes(r));
}

// Qué muestra la interfaz a cada rol. Sólo muestra u oculta: quien autoriza es el flujo
// (usuarios permitidos en su disparador)
export function permisosInterfaz(roles) {
  const tiene = r => (roles || []).includes(r);
  return {
    consultar: ROLES.some(tiene),
    capturar: tiene("Registra") || tiene("Administra"),
    verContactos: tiene("Registra") || tiene("Administra"),
    // Consulta sólo visualiza: no descarga (decisión del 30 de noviembre de 2026)
    descargar: tiene("Registra") || tiene("Administra"),
    administrar: tiene("Administra"),
    otroDia: VEN_OTRO_DIA.some(tiene)
  };
}

// Capacidades de cada nivel de permiso de SharePoint (para el servidor simulado). Un nivel
// desconocido no da ninguna capacidad (se falla cerrado).
const NIVELES_PERMISO = {
  "Control total": { leer: true, agregar: true, editar: true, eliminar: true },
  "Colaborar": { leer: true, agregar: true, editar: true, eliminar: true },
  "Leer": { leer: true, agregar: false, editar: false, eliminar: false }
};
const SIN_CAPACIDAD = Object.freeze({ leer: false, agregar: false, editar: false, eliminar: false });
export const capacidadesNivel = nivel => NIVELES_PERMISO[String(nivel || "").trim()] || SIN_CAPACIDAD;
export function capacidades(matriz, lista, roles) {
  const fila = (matriz || []).find(f => f.lista === lista);
  const r = { ...SIN_CAPACIDAD };
  if (!fila) return r;
  for (const rol of roles || []) {
    const c = capacidadesNivel(fila[rol]);
    for (const k of Object.keys(r)) r[k] = r[k] || c[k];
  }
  return r;
}

/* ---------- Catálogo de etapas y montos ---------- */

export function catalogoEtapas(elementos) {
  return (elementos || []).map(e => ({
    Etapa: e.campos.Title, Orden: Number(e.campos.Orden), Probabilidad: e.campos.Probabilidad ?? null,
    PlazoDias: e.campos.PlazoDias ?? null, EsAbierta: !!e.campos.EsAbierta, CriterioSalida: e.campos.CriterioSalida || ""
  })).sort((a, b) => a.Orden - b.Orden);
}
export const etapaInfo = (etapas, etapa) => (etapas || []).find(e => e.Etapa === etapa) || null;
// Lo dice el catálogo; una etapa que no está en él cuenta como abierta, salvo las dos de cierre
export const etapaAbierta = (etapas, etapa) => etapaInfo(etapas, etapa)?.EsAbierta ?? !ETAPAS_CERRADAS.includes(etapa);

// Honorario anualizado: el mensual por 12 si es «Mensual recurrente»; el mismo monto en los demás tipos
export function anualizado(tipoIngreso, monto) {
  if (monto == null || monto === "" || !isFinite(Number(monto))) return null;
  return tipoIngreso === "Mensual recurrente" ? Number(monto) * 12 : Number(monto);
}
// Ponderado: anualizado por la probabilidad que el catálogo da a la etapa (no se guarda)
export function ponderado(oportunidad, etapas) {
  const a = anualizado(oportunidad.TipoIngreso, oportunidad.HonorarioEsperado);
  const info = etapaInfo(etapas, oportunidad.Etapa);
  if (a == null || !info || info.Probabilidad == null) return null;
  return a * Number(info.Probabilidad);
}

/* ---------- Criterios de salida y dependencias del formulario ---------- */

// Espejo legible de la validación de lista de Oportunidades (esquema). La prueba unitaria
// comprueba que coincide con la fórmula en las 512 combinaciones.
export const ETAPAS_CON_HONORARIO = ["Propuesta enviada", "Negociación", "Cerrado ganado"];
export const ETAPAS_CERRADAS = ["Cerrado ganado", "Cerrado perdido"];
// Reglas que comparan dos campos del mismo registro. Contratos: el vencimiento no puede ser anterior al inicio (prueba independiente
// del 21 de diciembre de 2026, F1; validación de integridad de fechas pendiente de confirmar con Leonardo). La API y la base dicen lo mismo
export const MENSAJE_FECHAS_CONTRATO = "El vencimiento no puede ser anterior al inicio del contrato.";
export function erroresEntreCampos(lista, campos) {
  const e = {};
  const inicio = campos?.FechaInicio ? String(campos.FechaInicio).slice(0, 10) : null, vence = campos?.FechaVencimiento ? String(campos.FechaVencimiento).slice(0, 10) : null;
  if (lista === "Contratos" && inicio && vence && vence < inicio) e.FechaVencimiento = MENSAJE_FECHAS_CONTRATO;
  return e;
}

export function camposExigidosPorEtapa(etapa) {
  const c = [];
  if (ETAPAS_CON_HONORARIO.includes(etapa)) c.push("HonorarioEsperado", "TipoIngreso", "FechaEsperadaCierre");
  if (etapa === "Cerrado perdido") c.push("MotivoPerdida");
  if (etapa && !ETAPAS_CERRADAS.includes(etapa)) c.push("ProximoPaso", "FechaProximoPaso");
  return c;
}
export function faltantesEtapa(campos) {
  const vacio = v => v == null || v === "";
  if (!campos.Etapa) return [];
  return camposExigidosPorEtapa(campos.Etapa).filter(k => vacio(campos[k]));
}
// Campos que sólo tienen sentido en ciertas etapas: el formulario los muestra u oculta
export function camposVisiblesPorEtapa(etapa) {
  const ocultos = new Set();
  if (ETAPAS_CERRADAS.includes(etapa)) { ocultos.add("ProximoPaso"); ocultos.add("FechaProximoPaso"); }
  if (etapa !== "Cerrado perdido") { ocultos.add("MotivoPerdida"); ocultos.add("Competidor"); }
  return { ocultos };
}

/* ---------- Semáforo de seguimiento propio (C-03, validación del Gerente Comercial del 8 de diciembre de 2026) ----------
   Mide los días desde el último seguimiento de ERA, no los tiempos de terceros. «Último seguimiento» es la fecha
   más reciente, hasta el día de corte, entre: la última actividad registrada con la oportunidad, la última
   actividad registrada con su cuenta sin oportunidad y la entrada a la etapa actual (mover de etapa reinicia el
   semáforo); si no hay ninguna, la fecha de alta de la oportunidad. El color sale sólo de esos días; los
   umbrales viven en la configuración del tablero (tablero.semaforo). El próximo paso vencido ya no pone rojo:
   se avisa aparte en la agenda y en «Renovaciones y alertas». */

export const UMBRALES_SEMAFORO = Object.freeze({ amarillo: 15, rojo: 30 });
// Umbrales de la configuración; si faltan o no son válidos (rojo debe ser mayor que amarillo), los de omisión
export function umbralesSemaforo(u) {
  const amarillo = Number(u?.amarillo), rojo = Number(u?.rojo);
  return Number.isInteger(amarillo) && Number.isInteger(rojo) && amarillo >= 0 && rojo > amarillo ? { amarillo, rojo } : { ...UMBRALES_SEMAFORO };
}

// De dónde sale el último seguimiento: texto para el motivo y texto corto para las fichas y listas
export const ORIGEN_SEGUIMIENTO = {
  actividad: "la última actividad registrada con la oportunidad",
  cuenta: "la última actividad registrada con su cuenta sin oportunidad",
  etapa: "la entrada a la etapa actual",
  alta: "el alta de la oportunidad"
};
export const ORIGEN_SEGUIMIENTO_CORTO = { actividad: "actividad de la oportunidad", cuenta: "actividad de la cuenta", etapa: "cambio de etapa", alta: "alta de la oportunidad" };

// Leyendas y ayuda del semáforo con los umbrales vigentes (una sola redacción para el tablero, la ficha y el reporte)
export function reglasSemaforo(u) {
  const { amarillo, rojo } = umbralesSemaforo(u);
  return {
    Verde: `Verde: de 0 a ${amarillo} días desde el último seguimiento.`,
    Amarillo: `Amarillo: de ${amarillo + 1} a ${rojo} días sin seguimiento.`,
    Rojo: `Rojo: más de ${rojo} días sin seguimiento.`,
    Cerrado: "Cerrado: ganada o perdida.",
    Seguimiento: "Último seguimiento: la fecha más reciente entre la última actividad registrada con la oportunidad, la última actividad registrada con su cuenta sin oportunidad y la entrada a la etapa actual (mover de etapa reinicia el semáforo); si no hay ninguna, la fecha de alta.",
    ProximoPaso: "El próximo paso vencido no cambia el color, porque depende de terceros: se avisa en la agenda y en Renovaciones y alertas.",
    Resumen: `Días desde el último seguimiento propio: verde de 0 a ${amarillo}, amarillo de ${amarillo + 1} a ${rojo} y rojo más de ${rojo}.`
  };
}
export const REGLAS_SEMAFORO = reglasSemaforo(UMBRALES_SEMAFORO);

// Última actividad de cada oportunidad: la más reciente con fecha hasta el corte
export function ultimoContactoPorOportunidad(actividades, corte) {
  const m = new Map();
  for (const a of actividades || []) {
    const op = a.campos.Oportunidad, d = dia(a.campos.Fecha);
    if (op == null || d == null || d > corte) continue;
    const k = Number(op);
    if (!m.has(k) || m.get(k) < d) m.set(k, d);
  }
  return m;
}
// Última actividad de cada cuenta registrada sin oportunidad (cuenta como seguimiento de todas sus oportunidades)
export function ultimaActividadPorCuenta(actividades, corte) {
  const m = new Map();
  for (const a of actividades || []) {
    const cu = a.campos.Cuenta, d = dia(a.campos.Fecha);
    if (a.campos.Oportunidad != null || cu == null || d == null || d > corte) continue;
    const k = Number(cu);
    if (!m.has(k) || m.get(k) < d) m.set(k, d);
  }
  return m;
}

// Último seguimiento: { dia, tipo } o null. Con dos fechas iguales gana, en este orden, la actividad de la
// oportunidad, la de la cuenta y el cambio de etapa; el alta sólo cuenta si no hay ninguna de las otras
export function ultimoSeguimiento({ actividad = null, cuenta = null, etapa = null, alta = null, corte }) {
  let r = null;
  for (const [tipo, d] of [["actividad", actividad], ["cuenta", cuenta], ["etapa", etapa]]) {
    if (d == null || d > corte) continue;
    if (!r || d > r.dia) r = { dia: d, tipo };
  }
  if (!r && alta != null && alta <= corte) r = { dia: alta, tipo: "alta" };
  return r;
}

export function semaforo({ etapaAbierta, seguimiento, corte, umbrales, hoy = "hoy" }) {
  if (!etapaAbierta) return { estado: "Cerrado", motivo: "La oportunidad está cerrada (ganada o perdida).", dias: null, tipo: null };
  const { amarillo, rojo } = umbralesSemaforo(umbrales);
  if (!seguimiento) return { estado: "Rojo", motivo: "No hay ninguna fecha de seguimiento registrada: ni actividades, ni entrada a la etapa, ni alta.", dias: null, tipo: null };
  const dias = corte - seguimiento.dia;
  const estado = dias > rojo ? "Rojo" : dias > amarillo ? "Amarillo" : "Verde";
  const rango = estado === "Rojo" ? `rojo: más de ${rojo} días` : estado === "Amarillo" ? `amarillo: de ${amarillo + 1} a ${rojo} días` : `verde: de 0 a ${amarillo} días`;
  const origen = `${ORIGEN_SEGUIMIENTO[seguimiento.tipo]}, el ${fechaDeDia(seguimiento.dia)}`;
  const motivo = dias === 0 ? `El último seguimiento es de ${hoy}: ${origen} (${rango}).`
    : `${dias === 1 ? "Pasó 1 día" : `Pasaron ${dias} días`} desde ${origen} (${rango}).`;
  return { estado, motivo, dias, tipo: seguimiento.tipo, hoy };
}

// Diferencias entre dos juegos de campos, columna por columna (Movimientos y confirmación del formulario)
export function diferencias(columnas, antes, ahora) {
  const norm = v => (v == null || v === "" ? null : typeof v === "object" ? JSON.stringify(v) : String(v));
  const out = [];
  for (const c of columnas) {
    const a = norm(antes ? antes[c.interno] : null), b = norm(ahora ? ahora[c.interno] : null);
    if (a !== b) out.push({ interno: c.interno, visible: c.visible, antes: antes ? antes[c.interno] ?? null : null, ahora: ahora ? ahora[c.interno] ?? null : null });
  }
  return out;
}

/* ---------- Preparación de los datos y cifras del tablero ---------- */

// Etiqueta corta del tipo de ingreso (8/12/2026, C-09)
export const TIPO_CORTO = { "Mensual recurrente": "Mensual", "Una sola vez": "Un solo pago", "Porcentaje de lo recuperado": "Por recuperación" };
export const tipoCorto = t => TIPO_CORTO[t] || "Sin tipo de ingreso";
export const VACIOS = { responsable: "(Sin responsable)", pais: "(Sin país)", relacion: "(Sin relación)", tipo: "(Sin tipo de cuenta)", etapa: "(Sin etapa)" };
export const FILTROS = [["responsable", "Responsable"], ["pais", "País"], ["relacion", "Relación con ERA"], ["tipo", "Tipo de cuenta"], ["etapa", "Etapa"]];

// Grupo de la cuenta por su relación con ERA (C-04): «Clientes actuales» = Cliente; «Prospectos» = Prospecto; los
// aliados y las cuentas sin relación van en un tercer grupo, a la vista, para que la suma de los grupos sea el total
export const GRUPOS_CLIENTE = [["actuales", "Clientes actuales"], ["prospectos", "Prospectos"], ["aliados", "Aliados y cuentas sin relación"]];
export const grupoCliente = relacion => (relacion === "Cliente" ? "actuales" : relacion === "Prospecto" ? "prospectos" : "aliados");
export const nombreGrupo = k => (GRUPOS_CLIENTE.find(g => g[0] === k) || [k, k])[1];

// Lo que se ofrece al elegir: lo desmarcado en «Activo» ya no sale, salvo que sea lo que el registro ya tiene
export const elegibles = (elementos, elegido = null) => (elementos || []).filter(x => x.campos.Activo !== false || (elegido != null && elegido !== "" && Number(x.id) === Number(elegido)));

// El filtro de responsable guarda a la persona por su identificador: su nombre puede cambiar y sigue siendo la misma. Las ligas de antes traen el
// nombre; quienes se llaman así se buscan en los datos que haya a la mano, los primeros donde alguien lo tenga
export const esNombre = v => v != null && v !== VACIOS.responsable && !/^\d+$/.test(v);
export function seLlaman(nombre, datos) {
  for (const D of datos) { const ids = [...D.usuarios.values()].filter(u => u.nombre === nombre).map(u => String(u.id)); if (ids.length) return ids; }
  return [];
}

// Enriquece lo leído de las listas con las reglas: etapa, montos, grupo de cliente y semáforo. corte: el día que se ve; todo lo que depende de
// «hoy» (semáforo, vencidos, plazos) se cuenta contra él. pasado: es otro día y las pantallas dicen «ese día» donde dirían «hoy»
export function prepararDatos(crudo, { corte, moneda = "Dólares", semaforo: umbrales = null, pasado = false }) {
  const U = umbralesSemaforo(umbrales), hoy = pasado ? "ese día" : "hoy";
  const etapas = catalogoEtapas(crudo.catalogoEtapas);
  const usuarios = new Map((crudo.usuarios || []).map(u => [Number(u.id), u]));
  const nombreUsuario = id => (id == null ? null : usuarios.get(Number(id))?.nombre || null);
  const servicios = new Map((crudo.catalogoServicios || []).map(s => [Number(s.id), s.campos.Title]));
  const tipoServicio = new Map((crudo.catalogoServicios || []).map(s => [Number(s.id), s.campos.TipoIngresoHabitual || null]));
  const cuentas = (crudo.cuentas || []).map(c => ({ ...c, nombre: c.campos.Title, responsable: nombreUsuario(c.campos.ResponsableCuenta) }));
  const cuentaPorId = new Map(cuentas.map(c => [Number(c.id), c]));
  const contactos = crudo.contactos == null ? null : crudo.contactos.map(k => ({ ...k, cuenta: cuentaPorId.get(Number(k.campos.Cuenta)) || null }));
  const ultimo = ultimoContactoPorOportunidad(crudo.actividades, corte);
  const porCuenta = ultimaActividadPorCuenta(crudo.actividades, corte);
  const enMoneda = x => (x || "Dólares") === moneda;
  // Quien no está entre las personas activas de ese día no es responsable a la vista: lo suyo se lee y se busca «(Sin responsable)»
  const filtrosDe = (cuenta, persona, etapa) => ({
    responsable: nombreUsuario(persona) ? String(Number(persona)) : VACIOS.responsable, pais: cuenta?.campos.Pais || VACIOS.pais,
    relacion: cuenta?.campos.Relacion || VACIOS.relacion, tipo: cuenta?.campos.TipoCuenta || VACIOS.tipo, etapa: etapa || VACIOS.etapa
  });
  const oportunidades = (crudo.oportunidades || []).map(o => {
    const f = o.campos, info = etapaInfo(etapas, f.Etapa), cuenta = cuentaPorId.get(Number(f.Cuenta)) || null;
    const abierta = etapaAbierta(etapas, f.Etapa);
    const uc = ultimo.has(Number(o.id)) ? ultimo.get(Number(o.id)) : null;
    const responsable = nombreUsuario(f.Responsable);
    const seguimiento = ultimoSeguimiento({ actividad: uc, cuenta: porCuenta.get(Number(f.Cuenta)) ?? null, etapa: dia(f.FechaEntradaEtapa), alta: diaLocal(o.creado), corte });
    return {
      ...o, cuenta, etapa: f.Etapa, info, abierta, responsable, servicio: servicios.get(Number(f.Servicio)) || null,
      moneda: f.Moneda || "Dólares", enMoneda: enMoneda(f.Moneda), monto: f.HonorarioEsperado ?? null,
      anualizado: anualizado(f.TipoIngreso, f.HonorarioEsperado), ponderado: ponderado(f, etapas),
      grupo: grupoCliente(cuenta?.campos.Relacion),
      ultimoContacto: uc, diasSinContacto: uc == null ? null : corte - uc,
      seguimiento, diasSinSeguimiento: seguimiento ? corte - seguimiento.dia : null,
      semaforo: semaforo({ etapaAbierta: abierta, seguimiento, corte, umbrales: U, hoy }),
      f: filtrosDe(cuenta, f.Responsable, f.Etapa)
    };
  });
  const contratos = (crudo.contratos || []).map(c => {
    const f = c.campos, cuenta = cuentaPorId.get(Number(f.Cuenta)) || null, responsable = nombreUsuario(f.ResponsableCuenta);
    const venc = dia(f.FechaVencimiento);
    return {
      ...c, cuenta, responsable, servicio: servicios.get(Number(f.Servicio)) || null, activo: f.EstadoContrato !== "Terminado",
      moneda: f.Moneda || "Dólares", enMoneda: enMoneda(f.Moneda), monto: f.Honorario ?? null,
      anualizado: anualizado(f.TipoIngreso, f.Honorario), diasAlVencimiento: venc == null ? null : venc - corte,
      grupo: grupoCliente(cuenta?.campos.Relacion), f: filtrosDe(cuenta, f.ResponsableCuenta, null)
    };
  });
  const actividades = (crudo.actividades || []).map(a => {
    const cuenta = cuentaPorId.get(Number(a.campos.Cuenta)) || null, responsable = nombreUsuario(a.campos.Responsable);
    return { ...a, cuenta, responsable, grupo: grupoCliente(cuenta?.campos.Relacion), f: filtrosDe(cuenta, a.campos.Responsable, null) };
  });
  return { crudo, corte, pasado, hoy, moneda, umbrales: U, etapas, usuarios, servicios, listaServicios: crudo.catalogoServicios || [], tipoServicio, cuentas, cuentaPorId, contactos, oportunidades, contratos, actividades, contactosPermitidos: crudo.contactos != null };
}

// Montos, que se guardan en unidades completas y se leen en miles, y textos que escribió una persona, que se enseñan entre comillas
export const MONTOS = new Set(["HonorarioEsperado", "Honorario", "MontoCliente"]);
export const TEXTOS_LIBRES = new Set(["ProximoPaso", "Competidor", "Notas", "OrigenDetalle", "Resultado", "SiguientePasoAcordado", "MotivoSalud", "Puesto", "OrigenDato", "GrupoEmpresarial"]);

export const hayFiltros = filtros => FILTROS.some(([k]) => filtros[k] != null);
// Aplica los filtros. Los contratos y las actividades no tienen etapa: con ese filtro quedan fuera.
export function filtrar(D, filtros, excepto) {
  const pasa = (x, sinEtapa) => FILTROS.every(([k]) => k === excepto || filtros[k] == null || (sinEtapa && k === "etapa") || x.f[k] === filtros[k]);
  const conEtapa = filtros.etapa != null && excepto !== "etapa";
  return {
    oportunidades: D.oportunidades.filter(x => pasa(x, false)),
    contratos: conEtapa ? [] : D.contratos.filter(x => pasa(x, true)),
    actividades: conEtapa ? [] : (D.actividades || []).filter(x => pasa(x, true))
  };
}

// Las cuentas y los contactos que se ven con los filtros: con alguno puesto, los de las oportunidades y los contratos que lo cumplen.
// F: lo que dio «filtrar» con esos mismos filtros
export function conCuentas(D, F, filtros) {
  const contactos = D.contactos || [];
  if (!hayFiltros(filtros)) return { cuentas: D.cuentas, contactos };
  const ids = new Set([...F.oportunidades, ...F.contratos].map(x => x.campos.Cuenta));
  return { cuentas: D.cuentas.filter(c => ids.has(c.id)), contactos: contactos.filter(k => ids.has(k.campos.Cuenta)) };
}
// Las cinco listas como se ven con esos filtros en Registros
export const conFiltros = (D, filtros) => { const F = filtrar(D, filtros); return { ...F, ...conCuentas(D, F, filtros) }; };

export const suma = (L, k) => L.reduce((t, x) => t + (x.enMoneda && x[k] != null ? Number(x[k]) : 0), 0);
export const fueraDeMoneda = (L, k) => L.filter(x => !x.enMoneda && x[k] != null).length;
// Elementos que entran a la suma de una cifra (tienen monto en la moneda del tablero). La tarjeta y su detalle cuentan con esta misma
// regla: los elementos de la cifra y, de ellos, cuántos tienen monto (prueba independiente del 21 de diciembre de 2026, F2)
export const conMonto = (L, k) => L.filter(x => x.enMoneda && x[k] != null).length;

// Las seis cifras con su definición, una sola vez para todo el front
export const CIFRAS = {
  activos: {
    titulo: "Contratos activos", definicion: "Contratos en estado «Vigente» o «En renovación».",
    fuente: "Lista Contratos.", columnas: ["Estado"], tipo: "contratos", campo: "monto",
    seleccion: F => F.contratos.filter(c => c.activo), valor: L => L.length
  },
  recurrente: {
    titulo: "Ingreso recurrente mensual", definicion: "Suma del honorario mensual de los contratos activos con tipo de ingreso «Mensual recurrente», en miles de dólares.",
    fuente: "Lista Contratos.", columnas: ["Estado", "Tipo de ingreso", "Moneda", "Honorario"], tipo: "contratos", campo: "monto", unidad: "miles de dólares al mes",
    seleccion: F => F.contratos.filter(c => c.activo && c.campos.TipoIngreso === "Mensual recurrente"), valor: L => suma(L, "monto")
  },
  unavez: {
    titulo: "De una sola vez o porcentaje", definicion: "Suma del honorario de los contratos activos que no son «Mensual recurrente» (de una sola vez o porcentaje de lo recuperado), en miles de dólares.",
    fuente: "Lista Contratos.", columnas: ["Estado", "Tipo de ingreso", "Moneda", "Honorario"], tipo: "contratos", campo: "monto", unidad: "miles de dólares",
    seleccion: F => F.contratos.filter(c => c.activo && c.campos.TipoIngreso !== "Mensual recurrente"), valor: L => suma(L, "monto")
  },
  anualizada: {
    titulo: "Cartera anualizada", definicion: "Suma del honorario anualizado de los contratos activos: el mensual por 12 si es recurrente y el mismo monto en los demás tipos, en miles de dólares.",
    fuente: "Lista Contratos.", columnas: ["Estado", "Tipo de ingreso", "Moneda", "Honorario"], tipo: "contratos", campo: "anualizado", unidad: "miles de dólares al año",
    seleccion: F => F.contratos.filter(c => c.activo), valor: L => suma(L, "anualizado")
  },
  abiertas: {
    titulo: "Oportunidades abiertas", definicion: "Oportunidades en una etapa que el catálogo de etapas marca como abierta.",
    fuente: "Listas Oportunidades y Catálogo de etapas.", columnas: ["Etapa", "Es abierta"], tipo: "oportunidades", campo: "anualizado",
    seleccion: F => F.oportunidades.filter(o => o.abierta), valor: L => L.length
  },
  ponderado: {
    titulo: "Pipeline ponderado", definicion: "Suma del honorario anualizado por la probabilidad de la etapa (catálogo de etapas) de las oportunidades abiertas, en miles de dólares.",
    fuente: "Listas Oportunidades y Catálogo de etapas.", columnas: ["Etapa", "Tipo de ingreso", "Moneda", "Honorario esperado de ERA", "Probabilidad"], tipo: "oportunidades", campo: "ponderado", unidad: "miles de dólares",
    seleccion: F => F.oportunidades.filter(o => o.abierta), valor: L => suma(L, "ponderado")
  }
};
export function calcularCifras(F) {
  const out = {};
  for (const [k, c] of Object.entries(CIFRAS)) { const L = c.seleccion(F); out[k] = { valor: c.valor(L), elementos: L, fueraDeMoneda: c.campo ? fueraDeMoneda(L, c.campo) : 0 }; }
  return out;
}

// Lo que un cambio al catálogo de etapas mueve en el tablero: las mismas cifras, con las etapas de hoy y con la etapa ya cambiada
export function efectoEtapa(crudo, id, campos, opciones) {
  const cambiado = { ...crudo, catalogoEtapas: (crudo.catalogoEtapas || []).map(e => (Number(e.id) === Number(id) ? { ...e, campos: { ...e.campos, ...campos } } : e)) };
  const [antes, ahora] = [crudo, cambiado].map(c => calcularCifras(prepararDatos(c, opciones)));
  const cifras = ["abiertas", "ponderado"].map(k => ({ clave: k, titulo: CIFRAS[k].titulo, unidad: CIFRAS[k].unidad || "", antes: antes[k].valor, ahora: ahora[k].valor }));
  return { abiertas: ahora.abiertas.valor - antes.abiertas.valor, cifras: cifras.filter(c => Math.abs(c.ahora - c.antes) >= 0.5) };
}

/* ---------- Agregados de las gráficas del tablero general ---------- */

// Cartera por cliente: recurrente mensual y de una sola vez o porcentaje, de los contratos activos
export function carteraPorCuenta(F) {
  const m = new Map();
  for (const c of F.contratos.filter(x => x.activo && x.enMoneda && x.monto != null)) {
    const k = c.cuenta?.nombre || "(Sin cuenta)";
    const v = m.get(k) || { cuenta: k, mensual: 0, unaVez: 0, anual: 0, contratos: [] };
    if (c.campos.TipoIngreso === "Mensual recurrente") v.mensual += Number(c.monto); else v.unaVez += Number(c.monto);
    v.anual += Number(c.anualizado || 0);
    v.contratos.push(c);
    m.set(k, v);
  }
  return [...m.values()].sort((a, b) => b.anual - a.anual || a.cuenta.localeCompare(b.cuenta, "es"));
}
// Concentración: participación de cada cliente en la cartera anualizada; los primeros n y «Otros»
export function concentracion(F, n = 5) {
  const L = carteraPorCuenta(F);
  const total = L.reduce((t, x) => t + x.anual, 0);
  const top = L.slice(0, n).map(x => ({ cuenta: x.cuenta, anual: x.anual, participacion: total ? x.anual / total : 0 }));
  const resto = L.slice(n).reduce((t, x) => t + x.anual, 0);
  if (resto > 0) top.push({ cuenta: "Otros", anual: resto, participacion: total ? resto / total : 0, otros: L.length - n });
  return { total, partes: top };
}
// Vencimientos de contratos activos por mes, desde el mes del corte y n meses hacia adelante
export function renovacionesPorMes(contratos, corte, meses = 12) {
  const base = new Date(corte * 864e5);
  const y0 = base.getUTCFullYear(), m0 = base.getUTCMonth();
  const out = Array.from({ length: meses }, (_, i) => { const d = new Date(Date.UTC(y0, m0 + i, 1)); return { clave: d.toISOString().slice(0, 7), anio: d.getUTCFullYear(), mes: d.getUTCMonth(), n: 0, anual: 0, contratos: [] }; });
  for (const c of contratos.filter(x => x.activo && x.campos.FechaVencimiento)) {
    const k = String(c.campos.FechaVencimiento).slice(0, 7);
    const b = out.find(x => x.clave === k);
    if (!b) continue;
    b.n++; b.contratos.push(c); if (c.enMoneda && c.anualizado != null) b.anual += Number(c.anualizado);
  }
  return out;
}
// Actividades de los últimos n días por responsable
export function actividadPorResponsable(actividades, corte, dias = 30) {
  const m = new Map();
  for (const a of actividades) {
    if (!enUltimos(dia(a.campos.Fecha), corte, dias)) continue;
    const k = a.f.responsable;
    const v = m.get(k) || { persona: k, responsable: a.responsable || VACIOS.responsable, n: 0, actividades: [] };
    v.n++; v.actividades.push(a); m.set(k, v);
  }
  return [...m.values()].sort((a, b) => b.n - a.n || a.responsable.localeCompare(b.responsable, "es"));
}
// Próximos pasos vencidos de oportunidades abiertas, por responsable
export function vencidosPorResponsable(oportunidades, corte) {
  const m = new Map();
  for (const o of oportunidades.filter(x => pasoVencido(x, corte))) {
    const k = o.f.responsable;
    const v = m.get(k) || { persona: k, responsable: o.responsable || VACIOS.responsable, n: 0, oportunidades: [] };
    v.n++; v.oportunidades.push(o); m.set(k, v);
  }
  return [...m.values()].sort((a, b) => b.n - a.n || a.responsable.localeCompare(b.responsable, "es"));
}

/* ---------- Clientes actuales y prospectos (C-04) ---------- */

// Oportunidades abiertas y pipeline ponderado por grupo de cliente; la suma de los grupos es la cifra del tablero
export function pipelinePorGrupo(F) {
  return GRUPOS_CLIENTE.map(([k, t]) => {
    const L = F.oportunidades.filter(o => o.abierta && o.grupo === k);
    return { k, t, L, n: L.length, ponderado: suma(L, "ponderado"), conMonto: conMonto(L, "ponderado") };
  });
}
// Oportunidades por etapa y grupo de cliente (embudo separado del reporte)
export function embudoPorGrupo(F, etapas) {
  return etapas.map(e => {
    const L = F.oportunidades.filter(o => o.etapa === e.Etapa);
    return { e: e.Etapa, n: L.length, grupos: Object.fromEntries(GRUPOS_CLIENTE.map(([k]) => [k, L.filter(o => o.grupo === k).length])) };
  });
}
// Contratos activos de cuentas que no están marcadas como cliente (la cartera es de clientes: se avisa si no cuadra)
export const carteraFueraDeClientes = F => F.contratos.filter(c => c.activo && c.grupo !== "actuales");

/* ---------- Resumen del seguimiento comercial (C-04) ---------- */

const enUltimos = (d, corte, dias) => d != null && d <= corte && d >= corte - dias;
// Actividades de los últimos n días por tipo de actividad
export function actividadPorTipo(actividades, corte, dias = 30) {
  const m = new Map();
  for (const a of actividades) {
    if (!enUltimos(dia(a.campos.Fecha), corte, dias)) continue;
    const k = a.campos.TipoActividad || "(Sin tipo)";
    const v = m.get(k) || { tipo: k, n: 0, actividades: [] };
    v.n++; v.actividades.push(a); m.set(k, v);
  }
  return [...m.values()].sort((a, b) => b.n - a.n || a.tipo.localeCompare(b.tipo, "es"));
}
// Oportunidades abiertas por color del semáforo (sin «Cerrado»): su suma es la cifra «Oportunidades abiertas»
export const abiertasPorSemaforo = oportunidades => SEMAFOROS.filter(s => s !== "Cerrado").map(s => { const L = oportunidades.filter(o => o.abierta && o.semaforo.estado === s); return { s, L, n: L.length }; });
// Próximo paso vencido: oportunidad abierta con la fecha del próximo paso antes del corte
export const pasoVencido = (o, corte) => o.abierta && dia(o.campos.FechaProximoPaso) != null && dia(o.campos.FechaProximoPaso) < corte;
// Próximos pasos vencidos por grupo de cliente
export const vencidosPorGrupo = (oportunidades, corte) => GRUPOS_CLIENTE.map(([k, t]) => { const L = oportunidades.filter(o => o.grupo === k && pasoVencido(o, corte)); return { k, t, L, n: L.length }; });

/* ---------- Qué hay que mover ----------
   Lo que pide atención en la fecha que se ve, una vez cada cosa: los próximos pasos vencidos, del más viejo al más reciente; los de ese día a siete días; las
   oportunidades abiertas en rojo, que nadie ha movido en más días que los del semáforo y no tienen un paso en esos días; y los contratos activos, por su
   vencimiento. Son las mismas reglas de los pasos vencidos, del semáforo y de los plazos: aquí sólo se juntan. dias: los que faltan; con signo menos, los
   que pasaron */
export const POR_VENCER = 30, ESTA_SEMANA = 7;
export function porMover(F, corte) {
  const abiertas = F.oportunidades.filter(o => o.abierta), falta = o => { const d = dia(o.campos.FechaProximoPaso); return d == null ? null : d - corte; };
  const enOrden = L => L.sort((a, b) => a.dias - b.dias || String(a.x.cuenta?.nombre || "").localeCompare(String(b.x.cuenta?.nombre || ""), "es") || a.x.id - b.x.id);
  const con = (L, f) => enOrden(L.map(x => ({ x, dias: f(x) }))), pronto = o => falta(o) != null && falta(o) <= ESTA_SEMANA;
  return {
    vencidos: con(abiertas.filter(o => falta(o) != null && falta(o) < 0), falta),
    semana: con(abiertas.filter(o => pronto(o) && falta(o) >= 0), falta),
    solas: con(abiertas.filter(o => o.semaforo.estado === "Rojo" && !pronto(o)), o => -(o.diasSinSeguimiento ?? 0)),
    contratos: con(F.contratos.filter(c => c.activo && c.diasAlVencimiento != null), c => c.diasAlVencimiento)
  };
}
export const porRenovar = c => c.activo && c.diasAlVencimiento != null && c.diasAlVencimiento <= POR_VENCER;

/* ---------- El año por delante ----------
   Doce meses desde el de la fecha que se ve. Arriba, los contratos activos en el mes en que vencen, por lo que valen al año; abajo, las oportunidades abiertas
   en el mes en que se espera cerrarlas, por lo que valen al año y la probabilidad de su etapa. Para que cada lado sume su cifra y cuente a todos, lo que no cae
   en esos doce meses va aparte: lo de antes, lo de después y las oportunidades sin fecha; un contrato sin vencimiento no se acaba en estos meses, así que va
   en lo de después. Lo que no vale nada en esta cuenta tampoco se pierde: sinMonto es lo que todavía no tiene honorario y sinSumar, lo que lo tiene pero no
   suma aquí (está en otra moneda o su etapa no tiene probabilidad). Cada uno va en un solo grupo; en porDefinir de cada mes se repite, sin contarlo ahí, lo
   que tiene su fecha en él y todavía no tiene monto: quien abre ese mes también lo quiere ver */
export function anioPorDelante(F, corte) {
  const base = new Date(corte * 864e5), y0 = base.getUTCFullYear(), m0 = base.getUTCMonth();
  const lugar = (clave, mas = {}) => ({ clave, contratos: [], oportunidades: [], porDefinir: [], asegurado: 0, potencial: 0, ...mas });
  const meses = Array.from({ length: 12 }, (_, i) => { const d = new Date(Date.UTC(y0, m0 + i, 1)); return lugar(d.toISOString().slice(0, 7), { anio: d.getUTCFullYear(), mes: d.getUTCMonth() }); });
  const antes = lugar("antes"), despues = lugar("despues"), sinFecha = lugar("sin-fecha"), sinMonto = lugar("sin-monto"), sinSumar = lugar("sin-sumar"), primero = meses[0].clave;
  const donde = (iso, sinDia) => { if (dia(iso) == null) return sinDia; const k = String(iso).slice(0, 7); return k < primero ? antes : meses.find(m => m.clave === k) || despues; };
  const poner = (L, fecha, cuales, campo, total, sinDia) => {
    for (const x of L) {
      const vale = x.enMoneda ? Number(x[campo] ?? 0) : 0, suyo = donde(x.campos[fecha], sinDia), m = x.anualizado == null ? sinMonto : vale > 0 ? suyo : sinSumar;
      m[cuales].push(x); m[total] += vale;
      if (m === sinMonto && suyo !== sinFecha) suyo.porDefinir.push(x);
    }
  };
  poner(F.contratos.filter(c => c.activo), "FechaVencimiento", "contratos", "anualizado", "asegurado", despues);
  poner(F.oportunidades.filter(o => o.abierta), "FechaEsperadaCierre", "oportunidades", "ponderado", "potencial", sinFecha);
  return { meses, antes, despues, sinFecha, sinMonto, sinSumar };
}
// Cuando más de la mitad de las oportunidades abiertas está en la primera etapa, o no tiene monto, lo que puede entrar casi no se vería en dinero: se cuentan
// oportunidades por etapa. Se decide con todas, no con las filtradas, para que un filtro no cambie de figura
export function casiTodoEmpieza(oportunidades, etapas) {
  const L = oportunidades.filter(o => o.abierta), primera = etapas.filter(e => e.EsAbierta)[0]?.Etapa, mas = regla => L.filter(regla).length > L.length / 2;
  return mas(o => o.etapa === primera) || mas(o => o.anualizado == null);
}

// Cambios de etapa recientes (C-03): oportunidades que entraron a su etapa en los últimos n días (por FechaEntradaEtapa),
// la más reciente primero. «alta» indica que la entrada a la etapa es la misma fecha del alta de la oportunidad y que la
// oportunidad sigue en su primera versión: si ese mismo día ya cambió (versión 2.0 o mayor), pudo haber cambiado de etapa y la
// pantalla dice «entró a», que es cierto en los dos casos (recorrido local del 21 de diciembre de 2026)
const primeraVersion = o => o.version == null || String(o.version).split(".")[0] === "1";
export function cambiosEtapaRecientes(oportunidades, corte, dias = 7) {
  return oportunidades.map(o => ({ o, d: dia(o.campos.FechaEntradaEtapa) })).filter(x => enUltimos(x.d, corte, dias))
    .map(({ o, d }) => ({ o, dia: d, alta: diaLocal(o.creado) === d && primeraVersion(o) }))
    .sort((a, b) => b.dia - a.dia || String(a.o.cuenta?.nombre || "").localeCompare(String(b.o.cuenta?.nombre || ""), "es") || a.o.id - b.o.id);
}

/* ---------- Meta comercial anual (C-08) ---------- */

// Qué mide la meta: la única definición (pendiente de decisión: si la meta es de negocio nuevo, aquí cambian la cifra
// del asegurado y su texto; las vistas toman de aquí la cifra que abren y la definición que escriben)
export const DEFINICION_META = {
  asegurado: { cifra: "anualizada", texto: "Cartera anualizada de los contratos activos." },
  potencial: { cifra: "ponderado", texto: "Pipeline ponderado de las oportunidades abiertas." }
};
// Avance contra la meta (en miles de dólares en la configuración; aquí en unidades completas). Sólo dólares: lo que
// está en otra moneda no se suma y se cuenta aparte. Los porcentajes son de cada parte; no hay porcentaje combinado
// (sumaría lo firme con lo probable, defecto M1 de la auditoría de la 1.4.0)
export function avanceMeta(F, metaMiles) {
  const meta = Number(metaMiles) > 0 ? Number(metaMiles) * 1000 : null;
  const c = calcularCifras(F);
  const A = c[DEFINICION_META.asegurado.cifra], P = c[DEFINICION_META.potencial.cifra];
  const asegurado = A.valor, potencial = P.valor, total = asegurado + potencial;
  const parte = v => (meta ? v / meta : null);
  return {
    meta, asegurado, potencial, total, faltante: meta ? Math.max(0, meta - total) : null, excedente: meta ? Math.max(0, total - meta) : null,
    cubierta: meta ? total >= meta : null, pctAsegurado: parte(asegurado), pctPotencial: parte(potencial),
    fueraDeMoneda: A.fueraDeMoneda + P.fueraDeMoneda, cifras: c
  };
}

// Renovaciones por plazo a partir del vencimiento de los contratos activos
export const PLAZOS_RENOVACION = [["vencidos", "Vencidos", -Infinity, -1], ["0a30", "En 30 días o menos", 0, 30], ["31a60", "De 31 a 60 días", 31, 60], ["61a90", "De 61 a 90 días", 61, 90], ["mas90", "En más de 90 días", 91, Infinity]];
export function renovacionesPorPlazo(contratos) {
  const conFecha = contratos.filter(c => c.activo && c.diasAlVencimiento != null);
  return PLAZOS_RENOVACION.map(([k, t, a, b]) => ({ k, t, L: conFecha.filter(c => c.diasAlVencimiento >= a && c.diasAlVencimiento <= b) }));
}
// Alertas como las envía RC_Alertas: vencimiento exactamente en 90, 60 o 30 días
export const alertasRenovacion = contratos => contratos.filter(c => c.activo && [90, 60, 30].includes(c.diasAlVencimiento));

export const buscar = (texto, q) => normalizar(texto).includes(normalizar(q));
