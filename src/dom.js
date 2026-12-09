// Construcción del DOM sin innerHTML: cada dato se agrega como nodo de texto, así que un texto
// capturado con código («<img onerror…>») se muestra tal cual y nunca se ejecuta. Los atributos
// de estilo se fijan por CSSOM (permitido por la política de seguridad de contenido).
import { numero, plural, porcentaje } from "./formato.js";

const PROPIEDADES = new Set(["value", "checked", "disabled", "hidden", "selected", "textContent", "open", "required"]);

export function h(etiqueta, props, ...hijos) {
  const el = document.createElement(etiqueta);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k === "dataset") for (const [dk, dv] of Object.entries(v)) { if (dv != null) el.dataset[dk] = String(dv); }
    else if (k === "style") Object.assign(el.style, v);
    else if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2), v);
    else if (PROPIEDADES.has(k)) el[k] = v;
    else el.setAttribute(k, v === true ? "" : String(v));
  }
  agregar(el, hijos);
  return el;
}
export function agregar(el, hijos) {
  for (const c of [hijos].flat(Infinity)) {
    if (c == null || c === false || c === "") continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}
export const vaciar = (el, ...hijos) => { el.replaceChildren(); return agregar(el, hijos); };
export const $ = (s, el = document) => el.querySelector(s);
export const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));

// Íconos SVG fijos (sin datos), construidos con createElementNS; trazos al estilo de Tabler Icons
const TRAZOS = {
  flecha: ["M9 6l6 6l-6 6"],
  tablero: ["M4 4h6v8h-6z", "M4 16h6v4h-6z", "M14 12h6v8h-6z", "M14 4h6v4h-6z"],
  embudo: ["M4 4h16v2.2a2 2 0 0 1 -.6 1.4l-4.4 4.4v7l-6 2v-8.5l-4.5 -4.9a2 2 0 0 1 -.5 -1.3v-2.3z"],
  cuentas: ["M3 21h18", "M5 21v-14l8 -4v18", "M19 21v-10l-6 -4", "M9 9v.01", "M9 12v.01", "M9 15v.01", "M9 18v.01"],
  actividades: ["M4 7a2 2 0 0 1 2 -2h12a2 2 0 0 1 2 2v12a2 2 0 0 1 -2 2h-12a2 2 0 0 1 -2 -2z", "M16 3v4", "M8 3v4", "M4 11h16"],
  alertas: ["M10 5a2 2 0 1 1 4 0a7 7 0 0 1 4 6v3a4 4 0 0 0 2 3h-16a4 4 0 0 0 2 -3v-3a7 7 0 0 1 4 -6", "M9 17v1a3 3 0 0 0 6 0v-1"],
  nuevo: ["M3 12a9 9 0 1 0 18 0a9 9 0 1 0 -18 0", "M9 12h6", "M12 9v6"],
  registros: ["M3 5a2 2 0 0 1 2 -2h14a2 2 0 0 1 2 2v14a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2z", "M3 10h18", "M10 3v18"],
  reporte: ["M14 3v4a1 1 0 0 0 1 1h4", "M17 21h-10a2 2 0 0 1 -2 -2v-14a2 2 0 0 1 2 -2h7l5 5v11a2 2 0 0 1 -2 2z", "M9 17h6", "M9 13h6"],
  fijar: ["M15 4.5l-4 4l-4 1.5l-1.5 1.5l7 7l1.5 -1.5l1.5 -4l4 -4", "M9 15l-4.5 4.5", "M14.5 4l5.5 5.5"],
  menu: ["M4 6h16", "M4 12h16", "M4 18h16"],
  sol: ["M8 12a4 4 0 1 0 8 0a4 4 0 1 0 -8 0", "M3 12h1m8 -9v1m8 8h1m-9 8v1m-6.4 -15.4l.7 .7m12.1 -.7l-.7 .7m0 11.4l.7 .7m-12.1 -.7l-.7 .7"],
  luna: ["M12 3h.4a7.5 7.5 0 0 0 7.9 12.4a9 9 0 1 1 -8.3 -12.4z"],
  descargar: ["M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2 -2v-2", "M7 11l5 5l5 -5", "M12 4v12"]
};
export function icono(nombre, clase = "") {
  const ns = "http://www.w3.org/2000/svg";
  const s = document.createElementNS(ns, "svg");
  s.setAttribute("viewBox", "0 0 24 24"); s.setAttribute("aria-hidden", "true"); s.setAttribute("fill", "none");
  s.setAttribute("stroke", "currentColor"); s.setAttribute("stroke-width", "1.8"); s.setAttribute("stroke-linecap", "round"); s.setAttribute("stroke-linejoin", "round");
  if (clase) s.setAttribute("class", clase);
  for (const d of TRAZOS[nombre] || []) { const p = document.createElementNS(ns, "path"); p.setAttribute("d", d); s.append(p); }
  return s;
}

// Insignia del semáforo (una sola forma en todo el front) y de la validación
export const insignia = estado => h("span", { class: `st st-${estado}` }, estado);
// Insignia del semáforo de seguimiento de una oportunidad (M9 de la auditoría de la 1.4.0): dice qué mide el color
// («Verde · 12 días», «Rojo · sin fecha»); el lector de pantalla oye «Seguimiento en verde: 12 días sin seguimiento»
export function insigniaSeguimiento(op) {
  const e = op.semaforo.estado;
  if (e === "Cerrado") return insignia(e);
  const d = op.semaforo.dias;
  const dias = d == null ? "sin fecha" : plural(d, "día", "días");
  return h("span", { class: `st st-${e}`, dataset: { estado: e } },
    h("span", { class: "sr-only" }, d == null ? `Seguimiento en ${e.toLowerCase()}: sin fecha de seguimiento` : `Seguimiento en ${e.toLowerCase()}: ${dias} sin seguimiento`),
    h("span", { "aria-hidden": "true" }, `${e} · ${dias}`));
}
// Semáforo con la probabilidad de la etapa a un lado, separada de la insignia (C-03); las cerradas sólo la insignia
export const semaforoConProbabilidad = (op, clase = "sem-prob") => h("span", { class: clase }, insigniaSeguimiento(op),
  op.abierta && op.info?.Probabilidad != null ? h("span", { class: "prob" }, `${porcentaje(op.info.Probabilidad)} de probabilidad`) : null);
// Texto capturado por una persona: se muestra entre comillas y tal cual
export const capturado = (texto, clase = "") => h("span", { class: `texto-capturado ${clase}`.trim(), dataset: { capturado: "1" } }, texto);

// Enlace seguro: sólo http(s) y correo con forma de correo
export function enlaceSeguro(url, texto) {
  try {
    const u = new URL(String(url));
    if (u.protocol === "https:" || u.protocol === "http:") return h("a", { href: u.href, target: "_blank", rel: "noopener noreferrer" }, texto || u.href);
  } catch { /* no es una dirección */ }
  return h("span", {}, texto || String(url));
}
export function enlaceCorreo(correo) {
  return /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(correo) ? h("a", { href: `mailto:${correo}` }, correo) : h("span", {}, correo);
}

// Gráfica de barras horizontales. El texto de cada barra es su valor; «Sin monto» sólo cuando
// la gráfica es de monto (opción conMonto) y la categoría no tiene ningún monto capturado.
export function barras(cont, items, { seleccion = null, formato = v => numero(v), unidad = "elementos", conMonto = false, alPulsar }) {
  const max = Math.max(0, ...items.map(i => i.v || 0));
  cont.classList.toggle("has-sel", seleccion != null);
  vaciar(cont);
  if (!items.length) { cont.append(h("p", { class: "muted" }, "Sin elementos con estos filtros.")); return; }
  for (const i of items) {
    const sinMonto = conMonto && i.n > 0 && !i.conMonto;
    const v = i.v || 0;
    const texto = sinMonto ? "Sin monto" : formato(v);
    const etiqueta = sinMonto ? `${i.k}: ${plural(i.n, "elemento", "elementos")} sin monto capturado` : `${i.k}: ${formato(v)} ${unidad}`;
    const relleno = h("span", { class: "bf" });
    relleno.style.width = `${max > 0 ? (v / max * 100).toFixed(2) : 0}%`;
    const b = h("button", {
      type: "button", class: `bar-row${v === 0 ? " bar-zero" : ""}${i.cls ? " " + i.cls : ""}`, "aria-pressed": String(seleccion === i.k),
      "aria-label": `${etiqueta}. Pulsa para ${alPulsar ? "ver los elementos" : seleccion === i.k ? "quitar el filtro" : "filtrar"}.`,
      dataset: { k: i.k, v, texto }, onclick: () => i.alPulsar ? i.alPulsar() : alPulsar && alPulsar(i.k)
    }, h("span", { class: "bl" }, i.label || i.k), h("span", { class: "bt" }, relleno), h("span", { class: `bv${sinMonto ? " sm" : ""}` }, texto));
    cont.append(b);
    if (i.regla) cont.append(h("p", { class: "regla" }, i.regla));
  }
}

// Panel lateral accesible (diálogo) con trampa de foco
let focoPrevio = null;
export function abrirPanel(titulo, sub, ...contenido) {
  focoPrevio = document.activeElement;
  $("#drTitulo").textContent = titulo;
  $("#drSub").textContent = sub || "";
  vaciar($("#drCuerpo"), ...contenido);
  $("#scrim").hidden = false; $("#drawer").hidden = false;
  $("#drCuerpo").scrollTop = 0;
  $("#drCerrar").focus();
}
export function cerrarPanel() {
  $("#scrim").hidden = true; $("#drawer").hidden = true;
  if (focoPrevio && document.contains(focoPrevio)) focoPrevio.focus();
}
export const panelAbierto = () => !$("#drawer").hidden;
export function anunciar(texto) { const a = $("#anuncio"); a.textContent = ""; setTimeout(() => { a.textContent = texto; }, 30); }
