// Construcción del DOM sin innerHTML: cada dato se agrega como nodo de texto, así que un texto
// capturado con código («<img onerror…>») se muestra tal cual y nunca se ejecuta. Los atributos
// de estilo se fijan por CSSOM (permitido por la política de seguridad de contenido).
import { plural } from "./formato.js";

const PROPIEDADES = new Set(["value", "checked", "disabled", "hidden", "selected", "textContent", "open", "required"]);

export function h(etiqueta, props, ...hijos) {
  const el = document.createElement(etiqueta);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k === "dataset") for (const [dk, dv] of Object.entries(v)) { if (dv != null) el.dataset[dk] = String(dv); }
    else if (k === "style") Object.assign(el.style, v);
    else if (k.startsWith("on") && typeof v === "function") escuchar(el, k.slice(2), v);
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

/* ---------- Repintar sin cambiar un control por otro ----------
   Un botón que se vuelve a crear pierde el clic que la persona está dando (oprime uno y suelta otro) y también el foco. «repintar» deja
   en la página los elementos que siguen y les pasa lo del recién hecho: atributos, valor, contenido y lo que escuchan; quita los que ya
   no van y pone los nuevos en su lugar. Una «.casa-zona» conserva su contenedor, que es lo que se funde, y estrena lo de adentro. */
const oyentes = new WeakMap();
function escuchar(el, tipo, f) {
  el.addEventListener(tipo, f);
  oyentes.set(el, { ...oyentes.get(el), [tipo]: f });
}
export function repintar(el, ...hijos) {
  let viejo = el.firstChild;
  const quitarHasta = tope => { while (viejo !== tope) { const s = viejo.nextSibling; viejo.remove(); viejo = s; } };
  for (const nuevo of [hijos].flat(Infinity).filter(Boolean)) {
    let queda = viejo;
    // Una figura se dibuja sola: sólo es la misma si es el mismo nodo. Igualarla con otra la dejaba vacía
    while (queda && queda !== nuevo && (nuevo.actualizar || !(queda.nodeName === nuevo.nodeName && queda.id === nuevo.id))) queda = queda.nextSibling;
    if (!queda) { el.insertBefore(nuevo, viejo); continue; }
    quitarHasta(queda);
    viejo = queda.nextSibling;
    if (queda !== nuevo) igualar(queda, nuevo);
  }
  quitarHasta(null);
}
function igualar(el, nuevo) {
  if (el.nodeType !== Node.ELEMENT_NODE) { if (el.data !== nuevo.data) el.data = nuevo.data; return; }
  const ampliado = el.classList.contains("era-ampliado"); // lo pone el cursor o el foco, que siguen ahí
  for (const { name } of [...el.attributes]) if (name !== "style" && !nuevo.hasAttribute(name)) el.removeAttribute(name);
  for (const { name, value } of nuevo.attributes) if (name !== "style" && el.getAttribute(name) !== value) el.setAttribute(name, value);
  if (el.style.cssText !== nuevo.style.cssText) el.style.cssText = nuevo.style.cssText;
  if (ampliado) el.classList.add("era-ampliado");
  for (const [tipo, f] of Object.entries(oyentes.get(el) || {})) el.removeEventListener(tipo, f);
  oyentes.delete(el);
  for (const [tipo, f] of Object.entries(oyentes.get(nuevo) || {})) escuchar(el, tipo, f);
  // Se lee antes: los hijos que sobran se mudan al de la página y, si entre ellos va la opción elegida, el recién hecho se queda sin ella
  const valor = nuevo.value;
  if (el.matches(".casa-zona")) el.replaceChildren(...nuevo.childNodes); else repintar(el, ...nuevo.childNodes);
  if ("value" in el && el.value !== valor) el.value = valor;
}
// Un botón apagado sin perder el foco ni dejar de recibir el clic: quien lo usa no hace nada mientras «ariaDisabled» diga que sí. Uno
// deshabilitado suelta el foco, y el clic que le cae encima se va a lo que está detrás
export const apagar = (btn, si) => { btn.ariaDisabled = si ? "true" : null; };
export const $ = (s, el = document) => el.querySelector(s);
export const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));

// Íconos SVG fijos (sin datos), construidos con createElementNS; trazos al estilo de Tabler Icons
const TRAZOS = {
  flecha: ["M9 6l6 6l-6 6"],
  atras: ["M15 6l-6 6l6 6"],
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
  manual: ["M3 19a9 9 0 0 1 9 0a9 9 0 0 1 9 0", "M3 6a9 9 0 0 1 9 0a9 9 0 0 1 9 0", "M3 6v13", "M12 6v13", "M21 6v13"],
  reportar: ["M18 4a3 3 0 0 1 3 3v8a3 3 0 0 1 -3 3h-5l-5 3v-3h-2a3 3 0 0 1 -3 -3v-8a3 3 0 0 1 3 -3h12z", "M12 8v3", "M12 14v.01"],
  descargar: ["M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2 -2v-2", "M7 11l5 5l5 -5", "M12 4v12"],
  actualizar: ["M20 11a8.1 8.1 0 0 0 -15.5 -2m-.5 -4v4h4", "M4 13a8.1 8.1 0 0 0 15.5 2m.5 4v-4h-4"],
  cerrar: ["M18 6l-12 12", "M6 6l12 12"],
  plegar: ["M4 6a2 2 0 0 1 2 -2h12a2 2 0 0 1 2 2v12a2 2 0 0 1 -2 2h-12a2 2 0 0 1 -2 -2z", "M9 4v16", "M15 10l-2 2l2 2"],
  salir: ["M14 8v-2a2 2 0 0 0 -2 -2h-7a2 2 0 0 0 -2 2v12a2 2 0 0 0 2 2h7a2 2 0 0 0 2 -2v-2", "M9 12h12l-3 -3", "M18 15l3 -3"]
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

/* ---------- Piezas de la casa (vendor/diseno/era.css) ---------- */
// tipo: «accion» (naranja, una por pantalla), «seguir», «llano», «chico»; varios, separados con un espacio
export const boton = (texto, alPulsar, { tipo = "", clase = "", ...resto } = {}) => h("button", { type: "button", class: ["casa-boton", ...tipo.split(" ").filter(Boolean).map(t => `casa-boton--${t}`), clase].filter(Boolean).join(" "), onclick: alPulsar, ...resto }, texto);
export const liga = (texto, alPulsar, resto = {}) => h("button", { type: "button", class: "casa-liga", onclick: alPulsar, ...resto }, texto);
// Un número que abre lo que lo forma. Un cero no se pulsa: no hay nada que ver
export const numero = (texto, alPulsar, nombre, resto = {}) => (String(texto) === "0" ? h("span", { class: "casa-cero", ...resto }, texto) : h("button", { type: "button", class: "casa-num", "aria-label": `${nombre}. Ver lo que lo forma.`, onclick: alPulsar, ...resto }, texto));
// Una parte de la hoja: su título, lo que la acota y, a la derecha, lo que se puede hacer
export const seccion = (id, titulo, { nota = null, lado = null, clase = "" } = {}, ...cuerpo) => h("section", { class: `casa-seccion ${clase}`.trim(), id, "aria-labelledby": `${id}-t` },
  h("div", { class: "casa-seccion-cabeza" }, h("h2", { id: `${id}-t` }, titulo), nota ? h("p", { class: "casa-nota", id: `${id}-n` }, nota) : null, lado ? h("div", { class: "casa-lado-derecho" }, lado) : null), ...cuerpo);
// Una de varias formas de ver lo mismo. opciones: [clave, texto]
export const segmento = (nombre, opciones, actual, alElegir, prefijo) => h("div", { class: "casa-segmento", role: "group", "aria-label": nombre },
  opciones.map(([k, t]) => h("button", { type: "button", id: `${prefijo}-${k}`, "aria-pressed": String(k === actual), onclick: () => alElegir(k) }, t)));

// Insignia del semáforo (una sola forma en todo el front) y de la validación
const TONO = { Rojo: "mal", Amarillo: "ojo", Verde: "bien", Cerrado: "fin" };
export const insignia = estado => h("span", { class: `casa-estado casa-estado--${TONO[estado] || "fin"}`, dataset: { estado } }, estado);
// Insignia del semáforo de seguimiento de una oportunidad (M9 de la auditoría de la 1.4.0): dice qué mide el color («Verde, 12 días», «Rojo, sin fecha»). forma: «frase» donde
// no hay un título que diga qué son esos días («33 días sin seguimiento») y «dias» donde ya lo dice su columna. El lector de pantalla oye siempre el color: «Seguimiento en
// verde: 12 días sin seguimiento»
export function insigniaSeguimiento(op, forma = null) {
  const e = op.semaforo.estado;
  if (e === "Cerrado") return insignia(e);
  const d = op.semaforo.dias;
  // 1.4.1 (n3): el seguimiento del día dice «hoy», como la ficha; al ver otro día, «ese día»
  const dias = d == null ? "sin fecha" : d === 0 ? op.semaforo.hoy : plural(d, "día", "días");
  const dice = forma === "dias" ? dias[0].toUpperCase() + dias.slice(1) : forma !== "frase" ? `${e}, ${dias}` : d == null ? "Sin fecha de seguimiento" : d === 0 ? `Con seguimiento ${dias}` : `${dias} sin seguimiento`;
  return h("span", { class: `casa-estado casa-estado--${TONO[e]}`, dataset: { estado: e } },
    h("span", { class: "casa-oculto" }, d == null ? `Seguimiento en ${e.toLowerCase()}: sin fecha de seguimiento` : d === 0 ? `Seguimiento en ${e.toLowerCase()}: seguimiento de ${op.semaforo.hoy}` : `Seguimiento en ${e.toLowerCase()}: ${dias} sin seguimiento`),
    h("span", { "aria-hidden": "true" }, dice));
}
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
  return /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(correo) ? h("a", { class: "casa-liga", href: `mailto:${correo}` }, correo) : h("span", {}, correo);
}

// Barras para comparar cantidades: el nombre, la barra y su valor escrito al final. El largo es el dato, así que nunca se escala; con el cursor o el foco
// la barra engruesa y las demás se atenúan (mapa del director). i: k (clave), nombre, v (lo que mide), texto (como se escribe), apoyo, dice (para el lector
// de pantalla), cerrada, tono («mal», «ojo», «bien» o «fin», sólo si la barra es un estado) y vacia (no hay nada que abrir). eleccion: la clave que está puesta
// como filtro, o nulo si no hay; sin ella la barra no es un filtro
export function barra(i, { id, max, eleccion, alPulsar }) {
  const clase = `casa-barra${i.cerrada ? " casa-barra--cerrada" : ""}${i.tono ? ` barra-${i.tono}` : ""}`, datos = { k: i.k, v: i.v ?? 0 };
  const dentro = [h("span", { class: "barra-nombre" }, i.nombre ?? i.k), h("span", { class: "casa-barra-linea" }, i.v > 0 ? h("i") : null, h("span", { class: "barra-valor" }, i.texto), i.apoyo ? h("small", {}, i.apoyo) : null)];
  const b = i.vacia ? h("div", { class: `${clase} casa-barra--vacia`, id, dataset: datos }, dentro)
    : h("button", { type: "button", id, class: clase, dataset: datos, "aria-pressed": eleccion === undefined ? null : String(eleccion === i.k), "aria-label": i.dice || null, onclick: () => alPulsar(i) }, dentro);
  b.style.setProperty("--parte", max > 0 ? ((i.v || 0) / max).toFixed(4) : 0);
  return b;
}
export function barras(id, nombre, items, alPulsar, { eleccion } = {}) {
  const max = Math.max(0, ...items.map(i => i.v || 0));
  return h("ul", { class: `casa-barras${eleccion != null ? " con-eleccion" : ""}`, id, "aria-label": nombre }, items.map((i, n) => h("li", {}, barra(i, { id: `${id}-${n}`, max, eleccion, alPulsar }))));
}

/* ---------- Movimiento común de ERA ----------
   Biblioteca en vendor/movimiento (copia fija de plataforma/movimiento; su huella está en vendor/huellas.json). Dónde va cada
   movimiento lo decide el mapa del director; nadie agrega otro. Sin la biblioteca, sin soporte del navegador o con la pestaña
   oculta, el cambio se aplica igual y sin animación. Dentro de un fundido sólo se pinta: los datos se piden antes. */
const mov = () => globalThis.eraMovimiento;
const conMovimiento = () => !!mov() && !document.hidden;
// zona: el contenedor de lo que cambia. Sólo él se funde y el resto de la página sigue recibiendo clics; sin zona se funde la página
export function fundir(fn, zona = null) {
  if (conMovimiento()) return mov().fundido(zona ? () => sinSalto(fn, zona) : fn, zona);
  fn();
  return Promise.resolve();
}
// Cambio con dirección (mapa del director, 23 de diciembre de 2026): «baja» y «sube» entre secciones, «sigue» y «regresa» entre pasos,
// «queda» al terminar y «otra» de una ficha a otra. La hoja decide el recorrido; sin rumbo es un fundido en su lugar.
// Un clic mientras el cambio va en camino no pulsa nada, pero se llevaría el foco (el segundo clic de quien pulsa dos veces): se regresa
let rumbos = 0;
export function fundirHacia(rumbo, fn, zona) {
  if (!rumbo) return fundir(fn, zona);
  const mio = ++rumbos, raiz = document.documentElement;
  let foco = null;
  raiz.dataset.rumbo = rumbo;
  return fundir(() => { const r = fn(); foco = document.activeElement; return r; }, zona).finally(() => {
    if (mio !== rumbos) return;
    delete raiz.dataset.rumbo;
    // Un clic sin destino deja el foco en lo que rodea al control (la página o el contenido); si la persona ya está en otro, ahí se queda
    if (foco?.isConnected && document.activeElement !== foco && document.activeElement?.contains(foco)) foco.focus({ preventScroll: true });
  });
}
// Antes de imprimir se termina el cambio en curso: mientras dura, el navegador también imprime la imagen de la sección anterior, que puede
// ser mucho más larga, y el reporte sale con hojas en blanco al final
// No todos los navegadores dicen qué cambio de una zona sigue en curso, así que cada uno se anota al empezar
const enCurso = new Set();
for (const tipo of [globalThis.Document?.prototype, globalThis.Element?.prototype]) {
  const abrir = tipo?.startViewTransition;
  if (typeof abrir !== "function") continue;
  tipo.startViewTransition = function (...a) {
    const cambio = abrir.apply(this, a), quitar = () => enCurso.delete(cambio);
    enCurso.add(cambio);
    cambio.finished.then(quitar, quitar);
    return cambio;
  };
}
export const terminarCambios = () => enCurso.forEach(cambio => cambio.skipTransition());
// La imagen de antes está sujeta a la zona. Si con el cambio la zona se corre en la ventana (al filtrar desde una barra, CM-06), brincaría
// con ella: aquí se anota cuánto se corrió y ui/sistema.css la regresa a donde la persona la veía
let alMedir = null;
function sinSalto(fn, zona) {
  const arriba = () => zona.getBoundingClientRect().top, antes = arriba(), previos = alMedir, mios = alMedir = [];
  const sujetar = () => zona.style.setProperty("--zona-corrida", `${antes - arriba()}px`);
  try { fn(); } finally { alMedir = previos; }
  sujetar();
  if (mios.length) setTimeout(() => { for (const f of mios) f(); sujetar(); });
}
// Mover la página dentro de un cambio. Mientras cambia una zona, el documento todavía mide lo de antes y no puede bajar más allá: se acomoda
// otra vez en cuanto mide lo nuevo, un milisegundo después
export function acomodar(fn) { fn(); alMedir?.push(fn); }
// El principio de algo queda justo debajo del encabezado, que al bajar se pega arriba: la segunda vuelta corrige lo que él se movió
export const bajoElEncabezado = el => acomodar(() => { for (let i = 0; i < 2; i++) scrollBy(0, el().getBoundingClientRect().top - $("#cabecera").getBoundingClientRect().bottom); });
// Lo que tapa abajo la cinta de la máquina del tiempo mientras está abierta (vendor/tiempo escribe cuánto mide)
const cinta = () => { const raiz = document.documentElement; return raiz.classList.contains("era-t-abierta") ? parseFloat(raiz.style.getPropertyValue("--era-t-alto")) || 0 : 0; };
// Lo que recibe el foco se ve entero: si no cabe donde está, la página lo lleva al centro
export function enfocar(el) {
  el.focus({ preventScroll: true });
  acomodar(() => { const r = el.getBoundingClientRect(); if (r.top < 0 || r.bottom > innerHeight - cinta()) el.scrollIntoView({ block: "center" }); });
}
// Con el tabulador el navegador no mueve lo que ya se ve a medias: quedaba cortado o detrás de lo que está fijo
export function mostrarFoco(el) {
  if (!el || el === document.body || el.closest(".era-tiempo")) return; // la cinta está fija: siempre se ve
  const celda = el.closest("td, th"), caja = celda?.closest(".casa-tabla-caja"), x = caja?.scrollLeft;
  el.scrollIntoView({ block: "nearest", inline: "nearest" });
  if (caja && getComputedStyle(celda).left !== "auto") caja.scrollLeft = x; // las columnas fijas siempre están a la vista
}
// Un cambio arriba del contenido: la página se desplaza lo que mide, y lo que la persona ve no se mueve
export function sinMover(cambio) {
  const arriba = () => $("#principal").getBoundingClientRect().top, antes = arriba();
  cambio(); scrollBy({ top: arriba() - antes, behavior: "instant" });
}
// Un bloque que se queda pero cambia de lugar viaja completo; con un fundido se leería doble. Lo que se pulsó ya no está bajo el cursor: el segundo clic de un doble clic
// abriría lo que quedó ahí, así que no cuenta
export function trasladar(selector, fn) {
  addEventListener("click", e => { if (e.detail > 1) { e.stopImmediatePropagation(); e.preventDefault(); } }, { capture: true, signal: AbortSignal.timeout(800) });
  return conMovimiento() ? mov().compartido($(selector), selector, fn) : fundir(fn);
}
export function velar(el, si) {
  if (mov()) { mov().velo(el, si); return; }
  el.classList.toggle("era-visible", si); el.setAttribute("aria-hidden", String(!si));
}

const textoDe = el => (el ? el.textContent.trim() : "");
// Lo pulsado que dice lo mismo que la ficha: la cifra o el nombre. Los demás (barras, sectores, «Ver la ficha») no tienen origen
function origenDe(b) {
  if (!b?.matches) return null;
  if (b.matches("#tabla .casa-abre")) return $("td.fija2 .c1", b.closest("tr"));
  return b.matches(".casa-num, .casa-abre") ? soloTexto(b) : null;
}
// Viaja el texto, no los 32 píxeles que lo rodean para pulsarlo: así las dos imágenes tienen casi la misma proporción y se leen como una
function soloTexto(b) {
  if (!b.firstElementChild) b.replaceChildren(h("span", {}, b.textContent));
  return b.firstElementChild;
}
const renglones = el => Math.round(el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight));
// Una cifra viaja al total de la ficha y un nombre a su título, y sólo si el texto es el mismo; si no, el cambio es un fundido
const esCifra = o => o.matches(".casa-num *");
const destinoDe = (o, titulo = $("#drTitulo"), totales = $$("#drTot b")) => (esCifra(o) ? totales : [titulo]).find(x => textoDe(x) === textoDe(o)) || null;

// Con una ficha abierta los avisos se leen a su pie, donde nada de lo que se está leyendo se mueve: en la página quedaban detrás del velo. Su
// lugar en la página se guarda mientras tanto
function llevarAvisos() { const a = $("#avisos"); a.style.minHeight = `${a.offsetHeight}px`; $("#drAvisos").append(...a.children); }
function regresarAvisos() { sinMover(() => { const a = $("#avisos"); a.append(...$("#drAvisos").children); a.style.minHeight = ""; }); }

// Con una ficha abierta la página puede cambiar de día y volver a pintarse: el control que la abrió se reconoce por el bloque donde está y por el
// registro o la cifra que enseña, no por su lugar, que puede ser ya el de otro registro
const senaDe = b => {
  const con = b.closest("[data-id], [data-llave], [data-kpi], [data-clave]");
  return [b.closest("[id]")?.id, b.tagName, b.classList[0], con ? ["id", "llave", "kpi", "clave"].map(k => con.dataset[k]).join() : textoDe(b)].join("|");
};
const aLaVista = b => !!b?.isConnected && b.offsetParent !== null;
// A dónde regresa el foco al cerrar: a ese control o al que ahora enseña lo mismo; si ya no está, a la fecha de la cinta o al contenido
function destinoDelFoco() {
  const { control, sena } = previo || {};
  const mismo = !control ? null : aLaVista(control) && senaDe(control) === sena ? control
    : $$(control.tagName, $("#principal")).find(b => aLaVista(b) && senaDe(b) === sena);
  return mismo || [cinta() ? $(".era-t-dia") : null].find(aLaVista) || $("#principal");
}

// Panel lateral accesible (diálogo) con trampa de foco. Guarda a dónde regresa el foco al abrirse, no al pasar de una ficha a otra
let previo = null, origen = null;
export function abrirPanel(titulo, sub, ...contenido) {
  const yaAbierto = panelAbierto();
  const nuevoTitulo = h("span", {}, titulo), total = contenido.flat(Infinity).find(n => n?.id === "drTot");
  if (!yaAbierto) {
    const control = document.activeElement;
    previo = control && control !== document.body && control.id !== "principal" ? { control, sena: senaDe(control), arriba: control.getBoundingClientRect().top } : null;
    origen = origenDe(control);
    // Un nombre que ocupa dos renglones cambia de forma al llegar al título: fundido
    if (origen && (renglones(origen) > 1 || !destinoDe(origen, nuevoTitulo, total ? $$("b", total) : []))) origen = null;
  }
  const actualizar = () => {
    $("#drTitulo").textContent = titulo;
    $("#drSub").textContent = sub || "";
    vaciar($("#drCuerpo"), ...contenido);
    if (!yaAbierto) llevarAvisos();
    velar($("#scrim"), true); $("#drawer").hidden = false;
    $("#drCuerpo").scrollTop = 0;
    $("#drCerrar").focus();
  };
  if (yaAbierto) return fundirHacia("otra", actualizar);
  if (!origen || !conMovimiento()) return fundir(actualizar);
  const o = origen;
  return mov().compartido(o, () => destinoDe(o), actualizar);
}
// La ficha abierta cambia de día: dice otra cosa sin abrirse de nuevo, y lo que se está leyendo no se mueve
export function cambiarPanel(titulo, sub, ...contenido) {
  const cuerpo = $("#drCuerpo"), y = cuerpo.scrollTop;
  $("#drTitulo").textContent = titulo; $("#drSub").textContent = sub || "";
  vaciar(cuerpo, ...contenido);
  cuerpo.scrollTop = y;
  if (!$("#drawer").contains(document.activeElement)) $("#drCerrar").focus({ preventScroll: true }); // lo que tenía el foco se volvió a dibujar
}
// animar: la persona cerró la ficha. Al ir a otra sección, al cambiar de persona y al cerrarse la sesión no lleva transición propia
export function cerrarPanel(animar = false) {
  if (!panelAbierto()) return Promise.resolve();
  const cerrar = () => {
    const raiz = document.documentElement;
    if (raiz.dataset.rumbo === "otra") delete raiz.dataset.rumbo; // iba a decir otra cosa y se cierra: sale por la derecha, como siempre
    velar($("#scrim"), false); $("#drawer").hidden = true; regresarAvisos();
    const destino = destinoDelFoco();
    destino.focus({ preventScroll: true });
    // Con la ficha abierta la página pudo cambiar de día, o regresar con «Atrás» a donde estaba: si el renglón quedó en otro lugar, se enseña
    if (previo && destino.id !== "principal" && destino.getBoundingClientRect().top !== previo.arriba) acomodar(() => mostrarFoco(destino));
  };
  if (!animar) { cerrar(); return Promise.resolve(); }
  const o = origen, vuelve = o && document.contains(o) ? destinoDe(o) : null;
  return vuelve && conMovimiento() ? mov().compartido(vuelve, o, cerrar) : fundir(cerrar);
}
export const panelAbierto = () => !$("#drawer").hidden;
// Lo que abrió la última ficha guarda lo que decía: cuando se olvidan los datos, también
export const olvidarOrigen = () => { previo = null; origen = null; };

export function anunciar(texto) { const a = $("#anuncio"); a.textContent = ""; setTimeout(() => { a.textContent = texto; }, 30); }
