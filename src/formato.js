// Formato de números, fechas y textos (es-MX), sin abreviaturas. Funciones puras.

const fmtN = new Intl.NumberFormat("es-MX", { maximumFractionDigits: 1 });
const fmtN2 = new Intl.NumberFormat("es-MX", { maximumFractionDigits: 2 });
const fmtFecha = new Intl.DateTimeFormat("es-MX", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const fmtFechaDia = new Intl.DateTimeFormat("es-MX", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const fmtHora = new Intl.DateTimeFormat("es-MX", { hour: "2-digit", minute: "2-digit", hour12: false });
const fmtFechaHora = new Intl.DateTimeFormat("es-MX", { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });

export const numero = v => (v == null || !isFinite(v) ? "—" : fmtN.format(v));
export const numero2 = v => (v == null || !isFinite(v) ? "—" : fmtN2.format(v));
// Una celda de un archivo CSV. Un texto que empieza como fórmula no se ejecuta al abrirlo en Excel; los números negativos y los teléfonos quedan igual
export function celdaCsv(v) {
  let s = v == null ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s) && !/^[+-]?[\d\s().,-]+$/.test(s)) s = `'${s}`;
  return /[",\r\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
// Montos guardados en unidades completas; la interfaz los muestra en miles
// Montos en miles: una sola regla por tipo de cifra (N4 de la segunda auditoría del sistema web).
// A) Cifras y totales agregados: sin decimales (milesEnteros, que es también «miles»).
// B) Montos de un elemento o de una cuenta, con el pie de su columna: un decimal, y sin él cuando es entero (milesElemento): «22.5», «1,440».
// C) Porcentajes: ver «porcentaje» y «porcentajeFijo».
const fmt0 = new Intl.NumberFormat("es-MX", { maximumFractionDigits: 0 });
const fmt1 = new Intl.NumberFormat("es-MX", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
export const milesEnteros = v => (v == null || !isFinite(v) ? "—" : fmt0.format(v / 1000));
const fmtHasta1 = new Intl.NumberFormat("es-MX", { maximumFractionDigits: 1 });
export const miles = milesEnteros;
export const milesElemento = v => (v == null || !isFinite(v) ? "—" : fmtHasta1.format(v / 1000));
// Con la moneda en que está guardado: «40 miles de euros». Sólo lo que va en dólares se suma en las cifras
export const milesDe = (v, moneda) => `${milesElemento(v)} miles de ${moneda.toLowerCase()}`;
// «7.5 por 12, más 45» (miles): los decimales que hagan falta para que la operación, hecha con lo que se lee, dé el total que se muestra
export function porDoceMas(mensual, unaVez) {
  const total = Math.round((mensual * 12 + unaVez) / 1000);
  let f = fmtN2;
  for (const d of [0, 1, 2]) {
    f = new Intl.NumberFormat("es-MX", { maximumFractionDigits: d });
    const leido = v => Number(f.format(v / 1000).replace(/,/g, ""));
    if (Math.round(leido(mensual) * 12 + leido(unaVez)) === total) break;
  }
  return `${f.format(mensual / 1000)} por 12${unaVez ? `, más ${f.format(unaVez / 1000)}` : ""}`;
}
// Los renglones redondeados a miles, ¿suman el total redondeado? Si no, la tabla lo dice en una nota
export const sumaRedonda = (partes, total) => partes.reduce((t, v) => t + Math.round(v / 1000), 0) === Math.round(total / 1000);
export const NOTA_REDONDEO = "Las cifras van redondeadas a miles; el total se calcula sin redondear.";
// C) Porcentajes: un decimal sólo cuando el valor no es entero («5 %», «46.7 %»); la dona de concentración
//    usa el decimal fijo para que sus partes se lean con la misma precisión (N18)
const fmtP = new Intl.NumberFormat("es-MX", { maximumFractionDigits: 1 });
export const porcentaje = p => (p == null ? "—" : fmtP.format(p * 100) + " %");
export const porcentajeFijo = p => (p == null ? "—" : fmt1.format(p * 100) + " %");

// Día como entero (días desde 1970-01-01 en UTC) a partir de «AAAA-MM-DD» o de una fecha ISO completa
export function dia(iso) {
  if (!iso) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso));
  if (!m) return null;
  return Math.round(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / 864e5);
}
// Día local de México de una fecha y hora ISO (el alta llega en UTC: «2026-12-08T03:00:00Z» es el 7 de diciembre
// en México); una fecha sin hora («AAAA-MM-DD») se toma tal cual
const fmtDiaMexico = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Mexico_City", year: "numeric", month: "2-digit", day: "2-digit" });
export function diaLocal(iso) {
  if (!iso) return null;
  const s = String(iso);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return dia(s);
  const f = new Date(s);
  return isNaN(f) ? dia(s) : dia(fmtDiaMexico.format(f));
}
export const isoDeDia = d => new Date(d * 864e5).toISOString().slice(0, 10);
export const fecha = iso => { const d = dia(iso); return d == null ? "" : fmtFecha.format(new Date(d * 864e5)); };
// «lunes 28 de diciembre de 2026»: al elegir una fecha se ve en qué día cae
export const fechaConDia = iso => { const d = dia(iso); return d == null ? "" : fmtFechaDia.format(new Date(d * 864e5)).replace(",", ""); };
// «4 de diciembre»: con el año sólo si no es el de la fecha que se ve
const fmtDiaMes = new Intl.DateTimeFormat("es-MX", { day: "numeric", month: "long", timeZone: "UTC" });
export const fechaCorta = (iso, corte) => { const d = dia(iso); return d == null ? "" : isoDeDia(d).slice(0, 4) === isoDeDia(corte).slice(0, 4) ? fmtDiaMes.format(new Date(d * 864e5)) : fecha(iso); };
export const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
export const fechaDeDia = d => (d == null ? "" : fmtFecha.format(new Date(d * 864e5)));
export const hora = f => fmtHora.format(f);
export const fechaHora = iso => (iso ? fmtFechaHora.format(new Date(iso)) : "");
export function hoyIso(ahora = new Date()) {
  return `${ahora.getFullYear()}-${String(ahora.getMonth() + 1).padStart(2, "0")}-${String(ahora.getDate()).padStart(2, "0")}`;
}

export const plural = (n, s, p) => `${fmtN.format(n)} ${n === 1 ? s : p}`;
export const listaY = arr => (arr.length <= 1 ? (arr[0] || "") : arr.slice(0, -1).join(", ") + " y " + arr[arr.length - 1]);
export const normalizar = s => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

const PREFIJOS = { Oportunidades: "OP", Cuentas: "CU", Contratos: "CT", Contactos: "CO", Actividades: "AC", Validaciones: "VA" };
export const identificador = (lista, id) => `${PREFIJOS[lista] || "EL"}-${String(id).padStart(3, "0")}`;
