// Reglas del sistema comercial: roles, montos, semáforo, criterios de salida, dependencias del
// formulario, las seis cifras del tablero y los agregados de las gráficas. Funciones puras (sin
// DOM ni red): las usan las vistas, el reporte para Dirección, el formulario, el simulador de
// flujos y las pruebas unitarias, para que cada regla tenga una sola definición.
import { dia, normalizar } from "./formato.js";

export const ROLES = ["Registra", "Consulta", "Administra"];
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
    administrar: tiene("Administra")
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

/* ---------- Semáforo (reglas de la hoja «Cómo usar» del libro) ---------- */

export const REGLAS_SEMAFORO = {
  Rojo: "Rojo: próximo paso vencido o más de 30 días sin contacto.",
  Amarillo: "Amarillo: sin próximo paso, sin actividades registradas o de 16 a 30 días sin contacto.",
  Verde: "Verde: con próximo paso y contacto en los últimos 15 días.",
  Cerrado: "Cerrado: ganado o perdido."
};

// Último contacto de cada oportunidad: la actividad más reciente con fecha hasta el corte
export function ultimoContactoPorOportunidad(actividades, corte) {
  const m = new Map();
  for (const a of actividades || []) {
    const op = a.campos.Oportunidad, d = dia(a.campos.Fecha);
    if (op == null || d == null || d > corte) continue;
    if (!m.has(op) || m.get(op) < d) m.set(op, d);
  }
  return m;
}

export function semaforo({ etapaAbierta, proximoPaso, fechaProximoPaso, ultimoContacto, corte }) {
  if (!etapaAbierta) return { estado: "Cerrado", motivo: "La oportunidad está cerrada (ganada o perdida)." };
  const fp = dia(fechaProximoPaso);
  const dias = ultimoContacto == null ? null : corte - ultimoContacto;
  if (fp != null && fp < corte) return { estado: "Rojo", motivo: `El próximo paso venció hace ${corte - fp} ${corte - fp === 1 ? "día" : "días"}.` };
  if (dias != null && dias > 30) return { estado: "Rojo", motivo: `Pasaron ${dias} días sin contacto (más de 30).` };
  if (!proximoPaso) return { estado: "Amarillo", motivo: "No tiene próximo paso." };
  if (dias == null) return { estado: "Amarillo", motivo: "No tiene actividades registradas." };
  if (dias > 15) return { estado: "Amarillo", motivo: `Pasaron ${dias} días sin contacto (de 16 a 30).` };
  return { estado: "Verde", motivo: `Tiene próximo paso y hubo contacto hace ${dias} ${dias === 1 ? "día" : "días"}.` };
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

// Enriquece lo leído de las listas con las reglas: etapa, montos y semáforo
export function prepararDatos(crudo, { corte, moneda = "Dólares" }) {
  const etapas = catalogoEtapas(crudo.catalogoEtapas);
  const usuarios = new Map((crudo.usuarios || []).map(u => [Number(u.id), u]));
  const nombreUsuario = id => (id == null ? null : usuarios.get(Number(id))?.nombre || null);
  const servicios = new Map((crudo.catalogoServicios || []).map(s => [Number(s.id), s.campos.Title]));
  const tipoServicio = new Map((crudo.catalogoServicios || []).map(s => [Number(s.id), s.campos.TipoIngresoHabitual || null]));
  const cuentas = (crudo.cuentas || []).map(c => ({ ...c, nombre: c.campos.Title, responsable: nombreUsuario(c.campos.ResponsableCuenta) }));
  const cuentaPorId = new Map(cuentas.map(c => [Number(c.id), c]));
  const contactos = crudo.contactos == null ? null : crudo.contactos.map(k => ({ ...k, cuenta: cuentaPorId.get(Number(k.campos.Cuenta)) || null }));
  const ultimo = ultimoContactoPorOportunidad(crudo.actividades, corte);
  const enMoneda = x => (x || "Dólares") === moneda;
  const filtrosDe = (cuenta, responsable, etapa) => ({
    responsable: responsable || VACIOS.responsable, pais: cuenta?.campos.Pais || VACIOS.pais,
    relacion: cuenta?.campos.Relacion || VACIOS.relacion, tipo: cuenta?.campos.TipoCuenta || VACIOS.tipo, etapa: etapa || VACIOS.etapa
  });
  const oportunidades = (crudo.oportunidades || []).map(o => {
    const f = o.campos, info = etapaInfo(etapas, f.Etapa), cuenta = cuentaPorId.get(Number(f.Cuenta)) || null;
    const abierta = info ? info.EsAbierta : !ETAPAS_CERRADAS.includes(f.Etapa);
    const uc = ultimo.has(Number(o.id)) ? ultimo.get(Number(o.id)) : null;
    const responsable = nombreUsuario(f.Responsable);
    return {
      ...o, cuenta, etapa: f.Etapa, info, abierta, responsable, servicio: servicios.get(Number(f.Servicio)) || null,
      moneda: f.Moneda || "Dólares", enMoneda: enMoneda(f.Moneda), monto: f.HonorarioEsperado ?? null,
      anualizado: anualizado(f.TipoIngreso, f.HonorarioEsperado), ponderado: ponderado(f, etapas),
      ultimoContacto: uc, diasSinContacto: uc == null ? null : corte - uc,
      semaforo: semaforo({ etapaAbierta: abierta, proximoPaso: f.ProximoPaso, fechaProximoPaso: f.FechaProximoPaso, ultimoContacto: uc, corte }),
      f: filtrosDe(cuenta, responsable, f.Etapa)
    };
  });
  const contratos = (crudo.contratos || []).map(c => {
    const f = c.campos, cuenta = cuentaPorId.get(Number(f.Cuenta)) || null, responsable = nombreUsuario(f.ResponsableCuenta);
    const venc = dia(f.FechaVencimiento);
    return {
      ...c, cuenta, responsable, servicio: servicios.get(Number(f.Servicio)) || null, activo: f.EstadoContrato !== "Terminado",
      moneda: f.Moneda || "Dólares", enMoneda: enMoneda(f.Moneda), monto: f.Honorario ?? null,
      anualizado: anualizado(f.TipoIngreso, f.Honorario), diasAlVencimiento: venc == null ? null : venc - corte,
      f: filtrosDe(cuenta, responsable, null)
    };
  });
  const actividades = (crudo.actividades || []).map(a => {
    const cuenta = cuentaPorId.get(Number(a.campos.Cuenta)) || null, responsable = nombreUsuario(a.campos.Responsable);
    return { ...a, cuenta, responsable, f: filtrosDe(cuenta, responsable, null) };
  });
  return { corte, moneda, etapas, usuarios, servicios, tipoServicio, cuentas, cuentaPorId, contactos, oportunidades, contratos, actividades, contactosPermitidos: crudo.contactos != null };
}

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

export const suma = (L, k) => L.reduce((t, x) => t + (x.enMoneda && x[k] != null ? Number(x[k]) : 0), 0);
export const fueraDeMoneda = (L, k) => L.filter(x => !x.enMoneda && x[k] != null).length;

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
    const d = dia(a.campos.Fecha);
    if (d == null || d > corte || d < corte - dias) continue;
    const k = a.responsable || VACIOS.responsable;
    const v = m.get(k) || { responsable: k, n: 0, actividades: [] };
    v.n++; v.actividades.push(a); m.set(k, v);
  }
  return [...m.values()].sort((a, b) => b.n - a.n || a.responsable.localeCompare(b.responsable, "es"));
}
// Próximos pasos vencidos de oportunidades abiertas, por responsable
export function vencidosPorResponsable(oportunidades, corte) {
  const m = new Map();
  for (const o of oportunidades.filter(x => x.abierta && dia(x.campos.FechaProximoPaso) != null && dia(x.campos.FechaProximoPaso) < corte)) {
    const k = o.responsable || VACIOS.responsable;
    const v = m.get(k) || { responsable: k, n: 0, oportunidades: [] };
    v.n++; v.oportunidades.push(o); m.set(k, v);
  }
  return [...m.values()].sort((a, b) => b.n - a.n || a.responsable.localeCompare(b.responsable, "es"));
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
