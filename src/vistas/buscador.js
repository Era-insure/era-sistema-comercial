// Buscador sobre una lista desplegable larga: se escribe cualquier parte del nombre, con o sin acentos, y se elige con el ratón, el dedo o el
// teclado. La lista original sigue en la página, fuera de la vista, y es la que guarda el valor: el formulario la lee igual que a las demás.
// Patrón «combobox» con lista emergente de WAI-ARIA 1.2. Lo que no está en la lista se puede agregar sin salir del formulario.
import { h, vaciar } from "../dom.js";
import { normalizar } from "../formato.js";

const MAXIMO = 60; // con más, se sigue escribiendo
// Primero lo que empieza así, después lo que tiene una palabra que empieza así y al final lo que sólo lo contiene
function buscar(opciones, texto) {
  const q = normalizar(texto), palabras = q.split(" ").filter(Boolean);
  if (!palabras.length) return opciones;
  const lugar = n => (n.startsWith(q) ? 0 : palabras.every(p => ` ${n}`.includes(` ${p}`)) ? 1 : 2);
  return opciones.map(o => ({ o, n: normalizar(o.texto) })).filter(x => palabras.every(p => x.n.includes(p))).map((x, i) => ({ ...x, l: lugar(x.n), i })).sort((a, b) => a.l - b.l || a.i - b.i).map(x => x.o);
}

// detalle(valor): lo que distingue a dos que se parecen. agregar: { texto(escrito), hacer(escrito) }, o nulo si no se puede. alDudar(si): hay algo
// escrito que no es ninguna de las opciones
export function crearBuscador(select, { id, nombre, detalle = () => "", agregar = null, alDudar = () => {} }) {
  const entrada = h("input", { id, type: "text", class: "casa-entrada buscador-entrada", role: "combobox", autocomplete: "off", spellcheck: "false", "aria-autocomplete": "list", "aria-expanded": "false", "aria-controls": `${id}-lista`, placeholder: "Escribe parte del nombre" });
  const lista = h("ul", { id: `${id}-lista`, class: "buscador-lista", role: "listbox", "aria-label": nombre, hidden: true });
  const cuantas = h("span", { class: "casa-oculto", "aria-live": "polite" });
  select.classList.add("fuera-de-vista"); select.tabIndex = -1; select.setAttribute("aria-hidden", "true");
  let renglones = [], activa = -1, dudaba = false;

  const opciones = () => [...select.options].filter(o => o.value !== "").map(o => ({ valor: o.value, texto: o.textContent }));
  const elegida = () => (select.value === "" ? "" : select.selectedOptions[0]?.textContent || "");
  const abierta = () => !lista.hidden;
  const dudar = si => { if (si !== dudaba) { dudaba = si; alDudar(si); } };

  function marcar(i) {
    activa = i;
    renglones.forEach((r, k) => { const si = k === i; r.li.setAttribute("aria-selected", String(si)); r.li.classList.toggle("activa", si); });
    if (i < 0) entrada.removeAttribute("aria-activedescendant");
    else { entrada.setAttribute("aria-activedescendant", renglones[i].li.id); renglones[i].li.scrollIntoView({ block: "nearest" }); }
  }
  function abrir(todas = false) {
    const escrito = entrada.value.trim(), sinFiltro = todas || normalizar(escrito) === normalizar(elegida());
    const L = buscar(opciones(), sinFiltro ? "" : escrito), igual = L.some(o => normalizar(o.texto) === normalizar(escrito));
    renglones = L.slice(0, MAXIMO).map(o => ({ hacer: () => elegir(o.valor), texto: o.texto, detalle: detalle(o.valor), esta: o.valor === select.value }));
    if (agregar && !igual) renglones.push({ hacer: () => { cerrar(); agregar.hacer(sinFiltro ? "" : escrito); }, texto: agregar.texto(sinFiltro ? "" : escrito), agrega: true });
    vaciar(lista, renglones.map((r, i) => {
      // «pointerdown» sin efecto propio: el campo conserva el foco y la lista no se cierra antes del clic
      r.li = h("li", { id: `${id}-op-${i}`, role: "option", class: `buscador-op${r.agrega ? " agrega" : ""}${r.esta ? " esta" : ""}`, "aria-selected": "false", onpointerdown: e => e.preventDefault(), onclick: r.hacer, onpointermove: () => { if (activa !== i) marcar(i); } },
        h("span", {}, r.texto), r.detalle ? h("small", {}, r.detalle) : null);
      return r.li;
    }), renglones.length ? null : h("li", { class: "buscador-nada", role: "option", "aria-disabled": "true" }, "Nada coincide con lo que escribiste."));
    lista.hidden = false; entrada.setAttribute("aria-expanded", "true");
    marcar(sinFiltro ? renglones.findIndex(r => r.esta) : L.length ? 0 : renglones.length - 1);
    cuantas.textContent = sinFiltro ? "" : L.length === 1 ? "1 coincide." : `${L.length} coinciden.`;
  }
  function cerrar() { lista.hidden = true; entrada.setAttribute("aria-expanded", "false"); marcar(-1); cuantas.textContent = ""; }
  function poner(valor) { if (select.value === valor) return; select.value = valor; select.dispatchEvent(new Event("change", { bubbles: true })); }
  function elegir(valor) { cerrar(); poner(valor); mostrar(); }
  // El campo dice lo que está elegido
  function mostrar() { entrada.value = elegida(); dudar(false); }
  // Al salir del campo: si lo escrito es una de las opciones, queda elegida; si no es ninguna, sigue ahí y el formulario lo señala
  function resolver() {
    const escrito = normalizar(entrada.value), suya = escrito && opciones().find(o => normalizar(o.texto) === escrito);
    cerrar();
    if (suya) { elegir(suya.valor); return; }
    const texto = entrada.value;
    poner("");
    entrada.value = texto; dudar(!!escrito);
  }

  entrada.addEventListener("input", () => abrir());
  entrada.addEventListener("click", () => { if (abierta()) return; entrada.select(); abrir(true); });
  entrada.addEventListener("focusout", () => { if (normalizar(entrada.value) !== normalizar(elegida()) || dudaba) resolver(); else cerrar(); });
  entrada.addEventListener("keydown", e => {
    const mover = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (mover) {
      e.preventDefault();
      if (!abierta()) { abrir(true); if (activa < 0) marcar(mover > 0 ? 0 : renglones.length - 1); return; }
      if (renglones.length) marcar((activa + mover + renglones.length) % renglones.length);
    } else if (e.key === "Enter") {
      // Con la lista abierta, Entrar elige; no manda el formulario
      if (abierta()) { e.preventDefault(); if (activa >= 0) renglones[activa].hacer(); }
    } else if (e.key === "Escape" && abierta()) { e.preventDefault(); e.stopPropagation(); cerrar(); mostrar(); }
  });
  // Lo cambió otra parte del formulario: la página propuso una cuenta, o se recuperó lo escrito
  select.addEventListener("change", mostrar);
  mostrar();
  return { caja: h("div", { class: "buscador" }, entrada, lista, cuantas, select), entrada, mostrar };
}
