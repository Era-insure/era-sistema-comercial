// Construcción del DOM sin innerHTML: cada dato se agrega como nodo de texto, así que un texto
// capturado con código («<img onerror…>») se muestra tal cual y nunca se ejecuta. Los atributos
// de estilo se fijan por CSSOM (permitido por la política de seguridad de contenido).
import { numero, plural } from "./formato.js";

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
   no van y pone los nuevos en su lugar. Una «.zona» conserva su contenedor, que es lo que se funde, y estrena lo de adentro. */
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
    while (queda && queda !== nuevo && !(queda.nodeName === nuevo.nodeName && queda.id === nuevo.id)) queda = queda.nextSibling;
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
  if (el.matches(".zona")) el.replaceChildren(...nuevo.childNodes); else repintar(el, ...nuevo.childNodes);
  if ("value" in el && el.value !== nuevo.value) el.value = nuevo.value;
}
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
  manual: ["M3 19a9 9 0 0 1 9 0a9 9 0 0 1 9 0", "M3 6a9 9 0 0 1 9 0a9 9 0 0 1 9 0", "M3 6v13", "M12 6v13", "M21 6v13"],
  reportar: ["M18 4a3 3 0 0 1 3 3v8a3 3 0 0 1 -3 3h-5l-5 3v-3h-2a3 3 0 0 1 -3 -3v-8a3 3 0 0 1 3 -3h12z", "M12 8v3", "M12 14v.01"],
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
  // 1.4.1 (n3): el seguimiento del día dice «hoy», como la ficha
  const dias = d == null ? "sin fecha" : d === 0 ? "hoy" : plural(d, "día", "días");
  return h("span", { class: `st st-${e}`, dataset: { estado: e } },
    h("span", { class: "sr-only" }, d == null ? `Seguimiento en ${e.toLowerCase()}: sin fecha de seguimiento` : d === 0 ? `Seguimiento en ${e.toLowerCase()}: seguimiento de hoy` : `Seguimiento en ${e.toLowerCase()}: ${dias} sin seguimiento`),
    h("span", { "aria-hidden": "true" }, `${e} · ${dias}`));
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
  return /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(correo) ? h("a", { href: `mailto:${correo}` }, correo) : h("span", {}, correo);
}

// Gráfica de barras horizontales. El texto de cada barra es su valor; «Sin monto» sólo cuando
// la gráfica es de monto (opción conMonto) y la categoría no tiene ningún monto capturado.
export function barras(cont, items, { seleccion = null, formato = v => numero(v), unidad = "elementos", conMonto = false, alPulsar }) {
  const max = Math.max(0, ...items.map(i => i.v || 0));
  cont.classList.add("era-grafica");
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
    }, h("span", { class: "bl" }, i.label || i.k), h("span", { class: "bt era-marca era-marca--fila" }, relleno), h("span", { class: `bv${sinMonto ? " sm" : ""}` }, texto));
    b.style.setProperty("--parte", max > 0 ? (v / max).toFixed(4) : 0); // el número va al final de su barra, como en el tablero
    cont.append(b);
    if (i.regla) cont.append(h("p", { class: "regla" }, i.regla));
  }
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
// Lo que recibe el foco se ve entero: si no cabe donde está, la página lo lleva al centro
export function enfocar(el) {
  el.focus({ preventScroll: true });
  acomodar(() => { const r = el.getBoundingClientRect(); if (r.top < 0 || r.bottom > innerHeight) el.scrollIntoView({ block: "center" }); });
}
// Un bloque que se queda pero cambia de lugar viaja completo; con un fundido se leería doble
export const trasladar = (selector, fn) => (conMovimiento() ? mov().compartido($(selector), selector, fn) : fundir(fn));
export function velar(el, si) {
  if (mov()) { mov().velo(el, si); return; }
  el.classList.toggle("era-visible", si); el.setAttribute("aria-hidden", String(!si));
}

const textoDe = el => (el ? el.textContent.trim() : "");
// Lo pulsado que dice lo mismo que la ficha: la cifra o el nombre. Los demás (barras, sectores, «Ver la ficha») no tienen origen
function origenDe(b) {
  if (!b?.matches) return null;
  if (b.matches(".kpi")) return $(".val", b);
  if (b.matches(".ag")) return $(".am b", b);
  if (b.matches("#tabla .row-link")) return $("td.fija2 .c1", b.closest("tr"));
  return b.matches(".num-link, .acc-h .lnk, .alerta-lista .lnk, #tablaActividades .row-link, #renTabla .row-link") ? soloTexto(b) : null;
}
// Viaja el texto, no los 32 píxeles que lo rodean para pulsarlo: así las dos imágenes tienen casi la misma proporción y se leen como una
function soloTexto(b) {
  if (!b.firstElementChild) b.replaceChildren(h("span", {}, b.textContent));
  return b.firstElementChild;
}
const renglones = el => Math.round(el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight));
// Una cifra viaja al total de la ficha y un nombre a su título, y sólo si el texto es el mismo; si no, el cambio es un fundido
const esCifra = o => o.matches(".kpi .val, .num-link *");
const destinoDe = (o, titulo = $("#drTitulo"), totales = $$("#drTot b")) => (esCifra(o) ? totales : [titulo]).find(x => textoDe(x) === textoDe(o)) || null;

// Panel lateral accesible (diálogo) con trampa de foco. Guarda a dónde regresa el foco al abrirse, no al pasar de una ficha a otra
let focoPrevio = null, origen = null;
export function abrirPanel(titulo, sub, ...contenido) {
  const yaAbierto = panelAbierto();
  const nuevoTitulo = h("span", {}, titulo), total = contenido.flat(Infinity).find(n => n?.id === "drTot");
  if (!yaAbierto) {
    focoPrevio = document.activeElement;
    origen = origenDe(focoPrevio);
    // Un nombre que ocupa dos renglones cambia de forma al llegar al título: fundido
    if (origen && (renglones(origen) > 1 || !destinoDe(origen, nuevoTitulo, total ? $$("b", total) : []))) origen = null;
  }
  const actualizar = () => {
    $("#drTitulo").textContent = titulo;
    $("#drSub").textContent = sub || "";
    vaciar($("#drCuerpo"), ...contenido);
    velar($("#scrim"), true); $("#drawer").hidden = false;
    $("#drCuerpo").scrollTop = 0;
    $("#drCerrar").focus();
  };
  if (yaAbierto) return fundirHacia("otra", actualizar);
  if (!origen || !conMovimiento()) return fundir(actualizar);
  const o = origen;
  return mov().compartido(o, () => destinoDe(o), actualizar);
}
// animar: la persona cerró la ficha. Al ir a otra sección, al cambiar de persona y al cerrarse la sesión no lleva transición propia
export function cerrarPanel(animar = false) {
  if (!panelAbierto()) return Promise.resolve();
  const cerrar = () => {
    velar($("#scrim"), false); $("#drawer").hidden = true;
    for (const b of $$("#kpis .kpi.activa")) b.classList.remove("activa");
    (focoPrevio && document.contains(focoPrevio) ? focoPrevio : $("#principal")).focus({ preventScroll: true });
  };
  if (!animar) { cerrar(); return Promise.resolve(); }
  const o = origen, vuelve = o && document.contains(o) ? destinoDe(o) : null;
  return vuelve && conMovimiento() ? mov().compartido(vuelve, o, cerrar) : fundir(cerrar);
}
export const panelAbierto = () => !$("#drawer").hidden;

// El elemento de la zona que tiene el foco visible del teclado, o null
const conTeclado = zona => { const a = document.activeElement; return zona?.contains(a) && a.matches(":focus-visible") ? a : null; };
// Ampliación: una sola marca a la vez. Manda la que está bajo el cursor (sin clic) y, si no hay, la del foco del teclado.
// marcas: todas las marcas con su clave; claveCursor y claveFoco: la clave del elemento que recibe el cursor o el foco, o null;
// alEnfocar: lo que además cambia cuando un renglón recibe el foco («mouseenter») o lo pierde («mouseleave»)
function conectarAmpliacion({ cursor, foco, marcas, claveCursor, claveFoco, alEnfocar = () => {} }) {
  const poner = k => { for (const [m, suya] of marcas()) mov().ampliar(m, k != null && suya === k); };
  const delFoco = () => { const a = conTeclado(foco); return a && claveFoco(a); };
  const enfocar = el => { poner(claveFoco(el)); alEnfocar(el, "mouseenter"); };
  cursor.addEventListener("pointerover", e => poner(claveCursor(e.target) ?? delFoco()));
  cursor.addEventListener("pointerleave", () => poner(delFoco()));
  // La gráfica se vuelve a dibujar cuando cambia el ancho o se abre su tabla: el dibujo nuevo conserva lo del renglón enfocado
  if (conTeclado(foco)) enfocar(conTeclado(foco));
  if (!foco || foco.dataset.ampliacion) return;
  foco.dataset.ampliacion = "1";
  foco.addEventListener("focusin", e => enfocar(e.target));
  foco.addEventListener("focusout", e => { poner(null); alEnfocar(e.target, "mouseleave"); });
}
// Gráficas del tablero. tipo: «fila» (barra horizontal), «columna» o «sector» (parte de una dona), las variantes de la biblioteca. El teclado llega por el renglón
// de «Ver los datos de la gráfica»; en la barra apilada los dos tramos del cliente responden juntos (mismo atributo «j»)
export function ampliarGrafica(cont, tipo) {
  const svg = $("svg.apexcharts-svg", cont);
  if (!svg || !mov()) return;
  const tabla = $("details.datos-grafica table", cont.parentElement), posicion = m => (m ? Number(m.getAttribute("j")) : null);
  const marcas = () => $$(".era-marca", cont).map(m => [m, posicion(m)]);
  const claveFoco = el => { const i = $$(".fila-grafica", tabla).indexOf(el); return i < 0 ? null : i; };
  // Donas: ApexCharts escribe el centro cuando el ratón entra a un sector y regresa el total cuando sale. El foco de un renglón le
  // avisa igual y, mientras siga ahí, su número vuelve cuando el cursor sale de otro sector (MV-28 y MV-29; revisión de código, R10)
  const centro = (renglon, evento) => { if (tipo === "sector") marcas().find(([, k]) => k === claveFoco(renglon))?.[0].dispatchEvent(new MouseEvent(evento)); };
  svg.classList.add("era-grafica");
  for (const m of $$("path.apexcharts-bar-area, path.apexcharts-pie-area", svg)) {
    m.classList.add("era-marca", `era-marca--${tipo}`);
    m.onmouseleave = () => centro(conTeclado(tabla), "mouseenter");
  }
  // ApexCharts avisa otra vez cuando redibuja (cambio de ancho): cada dibujo y cada tabla se conectan una sola vez
  if (svg.dataset.ampliacion) return;
  svg.dataset.ampliacion = "1";
  conectarAmpliacion({ cursor: svg, foco: tabla, marcas, claveCursor: el => posicion(el.closest?.(".era-marca")), claveFoco, alEnfocar: centro });
}
// Oportunidades: la misma etapa responde a la vez en «Oportunidades por etapa» y «Honorario anualizado por etapa». Las barras se quedan en
// la página al filtrar: su contenedor se conecta una sola vez
export function ampliarEtapa(cuerpo) {
  if (!mov() || cuerpo.dataset.ampliacion) return;
  const clave = el => el.closest?.(".bar-row")?.dataset.k ?? null;
  conectarAmpliacion({ cursor: cuerpo, foco: cuerpo, claveCursor: clave, claveFoco: clave, marcas: () => $$(".bar-row", cuerpo).map(r => [$(".era-marca", r), r.dataset.k]) });
}
export function anunciar(texto) { const a = $("#anuncio"); a.textContent = ""; setTimeout(() => { a.textContent = texto; }, 30); }
