// Los campos del formulario: cómo se captura cada columna de esquema/listas.json, qué ayuda trae, qué propone la página y qué dice cuando algo
// está mal. Un formulario puede llevar dos juegos: el de una actividad y el de lo que sigue con su oportunidad (src/vistas/registro.js).
import { h, vaciar } from "../dom.js";
import { compilarFormula } from "../formulas.js";
import { MONTOS, elegibles } from "../modelo.js";
import { fechasRapidas, unAnioMas, vacio } from "../captura.js";
import { crearBuscador } from "./buscador.js";

const ANCHAS = new Set(["texto_largo"]);
// Con más cuentas que éstas, la lista se busca escribiendo
const CON_BUSCADOR = 8;

export function crearCampos(ctx) {
  const { S, M, Fm } = ctx;
  const D = () => S.D;
  const formulas = new Map();
  const validacionColumna = c => { if (!c.validacion) return null; if (!formulas.has(c.interno)) formulas.set(c.interno, compilarFormula(c.validacion)); return formulas.get(c.interno); };

  function opciones(c, valores) {
    const cuenta = Number(valores.Cuenta) || null, nombre = (a, b) => a[1].localeCompare(b[1], "es");
    if (c.tipo === "persona") return [...D().usuarios.values()].map(u => [u.id, u.nombre]);
    switch (c.lista_origen) {
      case "Cuentas": return D().cuentas.map(x => [x.id, x.nombre]).sort(nombre);
      case "Contactos": return elegibles(D().contactos, valores[c.interno]).filter(k => !cuenta || k.campos.Cuenta === cuenta).map(k => [k.id, k.campos.Title]);
      case "CatalogoServicios": return elegibles(D().listaServicios, valores[c.interno]).map(s => [Number(s.id), s.campos.Title]);
      // Lo que sigue en juego va primero
      case "Oportunidades": return D().oportunidades.filter(o => !cuenta || o.campos.Cuenta === cuenta).sort((a, b) => b.abierta - a.abierta || a.id - b.id).map(o => [o.id, `${Fm.identificador("Oportunidades", o.id)}, ${o.campos.Title}${o.abierta ? "" : ` (${o.etapa.toLowerCase()})`}`]);
      default: return [];
    }
  }
  const primera = c => h("option", { value: "" }, c.obligatorio ? "Elige una opción" : "Sin dato");

  // alCambiar(clave, control): la persona cambió un campo. agregar: { clave: { texto, hacer } }, lo que se puede dar de alta sin salir. rapidas: las claves
  // con fechas a un clic. malos: campos con algo escrito que el navegador, o el buscador, no entiende
  function armar({ cols, valores, malos, tocados, alCambiar, agregar = {}, antes = null }) {
    const cajas = new Map(), controles = new Map(), entradas = new Map();
    for (const c of cols) cajas.set(c.interno, caja(c));

    function caja(c) {
      const k = c.interno, id = `f-${k}`, v = valores[k];
      let el, dentro = null;
      if (c.tipo === "opcion") el = h("select", { id, name: k, class: "casa-entrada" }, primera(c), c.opciones.map(o => h("option", { value: o, selected: o === v }, o)));
      else if (c.tipo === "busqueda" || c.tipo === "persona") {
        el = h("select", { id, name: k, class: "casa-entrada" }, primera(c), opciones(c, valores).map(([x, t]) => h("option", { value: String(x), selected: Number(v) === Number(x) }, t)));
        if (c.lista_origen === "Cuentas" && D().cuentas.length > CON_BUSCADOR) {
          const b = crearBuscador(el, { id: `b-${k}`, nombre: c.visible, agregar: agregar[k], alDudar: si => { if (si) malos.add(k); else malos.delete(k); alCambiar(k, el); },
            detalle: x => { const y = D().cuentaPorId.get(Number(x)); return y ? [y.campos.Relacion, y.campos.Pais].filter(Boolean).join(", ") : ""; } });
          dentro = b.caja; entradas.set(k, b);
        }
      } else if (c.tipo === "texto_largo") { el = h("textarea", { id, name: k, class: "casa-entrada", rows: "3" }); el.value = v ?? ""; }
      else if (c.tipo === "si_no") el = h("input", { id, name: k, type: "checkbox", checked: !!v });
      else {
        const tipo = { numero: "number", fecha: "date", hipervinculo: "url" }[c.tipo] || "text";
        el = h("input", { id, name: k, type: tipo, class: "casa-entrada", ...(c.tipo === "texto" ? { maxlength: "255" } : {}), ...(c.tipo === "numero" ? { step: "any", inputmode: "decimal", ...(c.minimo != null ? { min: String(c.minimo) } : {}), ...(c.maximo != null ? { max: String(c.maximo) } : {}) } : {}) });
        el.value = v == null ? "" : c.tipo === "fecha" ? String(v).slice(0, 10) : String(v);
        // Con el campo enfocado, la rueda del ratón cambiaba el monto mientras se recorría la página
        if (c.tipo === "numero") el.addEventListener("wheel", () => el.blur(), { passive: true });
      }
      controles.set(k, el);
      const foco = entradas.get(k)?.entrada || el;
      foco.setAttribute("aria-describedby", `msg-${k}`);
      const evento = el.tagName === "SELECT" || el.type === "checkbox" || el.type === "date" ? "change" : "input";
      const cambio = () => { if (!el.validity.badInput && !entradas.has(k)) malos.delete(k); alCambiar(k, el); };
      el.addEventListener(evento, cambio);
      // Una fecha incompleta no avisa que cambió: se revisa al salir del campo
      if (!entradas.has(k)) el.addEventListener("blur", () => { if (el.isConnected && el.validity.badInput !== malos.has(k)) cambio(); });
      const msg = h("span", { class: "casa-error-campo msg", id: `msg-${k}`, "aria-live": "polite" });
      if (c.tipo === "si_no") return h("div", { class: "casa-campo campo", dataset: { campo: k } }, h("label", { class: "casa-casilla", for: id }, el, c.visible), msg);
      const poner = iso => { el.value = iso; el.dispatchEvent(new Event("change", { bubbles: true })); el.focus({ preventScroll: true }); };
      const rapidas = k === "FechaProximoPaso" ? fechasRapidas(S.corte) : k === "FechaVencimiento" && antes?.FechaVencimiento ? [{ texto: "Un año más", iso: unAnioMas(antes.FechaVencimiento) }] : [];
      const extra = MONTOS.has(k) ? h("span", { class: "casa-ayuda en-miles", id: `m-${k}` }) : k === "TipoIngreso" ? h("span", { class: "casa-ayuda sugerido", id: "sugerenciaTipo" }) : k === "Title" ? h("span", { class: "casa-ayuda sugerido", id: "sugerenciaTitulo" })
        : c.tipo === "fecha" ? h("span", { class: "casa-ayuda ayuda", id: `d-${k}` }) : null;
      const sinPersonas = c.tipo === "persona" && !D().usuarios.size;
      const ayuda = MONTOS.has(k) ? "Completo y sin comas, por ejemplo 35000." : sinPersonas ? "No llegó la lista de personas: avisa al administrador." : null;
      return h("div", { class: `casa-campo campo${ANCHAS.has(c.tipo) || k === "Title" ? " ancho" : ""}`, dataset: { campo: k } },
        h("label", { for: foco.id }, c.visible, h("span", { class: "casa-opcional", hidden: c.obligatorio }, " opcional")),
        dentro || el,
        rapidas.length ? h("div", { class: "rapidas", role: "group", "aria-label": `${c.visible}: fechas a un clic` }, rapidas.map(r => h("button", { type: "button", class: "casa-boton casa-boton--chico rapida", dataset: { iso: r.iso }, onclick: () => poner(r.iso) }, r.texto))) : null,
        extra, h("span", { class: "casa-ayuda campo-nota", id: `n-${k}`, hidden: true }), ayuda ? h("span", { class: "casa-ayuda ayuda" }, ayuda) : null, msg);
    }

    const leer = () => Object.fromEntries(cols.map(c => {
      const e = controles.get(c.interno);
      if (c.tipo === "si_no") return [c.interno, e.checked];
      if (["numero", "busqueda", "persona"].includes(c.tipo)) return [c.interno, e.value === "" ? null : Number(e.value)];
      return [c.interno, e.value.trim() === "" ? null : e.value.trim()];
    }));

    // Lo que ofrece una lista cambia con la cuenta: el contacto y la oportunidad son los suyos. Lo elegido se conserva si sigue estando
    function ofrecer(k, campos, elegido = campos[k]) {
      const c = cols.find(x => x.interno === k), e = controles.get(k);
      vaciar(e, primera(c), opciones(c, campos).map(([x, t]) => h("option", { value: String(x), selected: Number(elegido) === Number(x) }, t)));
      return e.options.length - 1;
    }
    // Un renglón debajo del campo: lo que conviene saber antes de seguir, con su salida si la hay
    function nota(k, ...hijos) { const n = cajas.get(k)?.querySelector(".campo-nota"); if (n) { vaciar(n, ...hijos); n.hidden = !n.firstChild; } }
    const poner = (k, v) => { controles.get(k).value = v == null ? "" : String(v); entradas.get(k)?.mostrar(); };
    // Lo que no lleva nada es obligatorio y lo demás dice «opcional»; el lector de pantalla oye lo obligatorio. La primera opción de una lista dice si se puede
    // quedar sin dato
    function exigir(k, si) {
      const e = controles.get(k), o = e.options?.[0], dice = cajas.get(k).querySelector(".casa-opcional");
      if (o && o.value === "") o.textContent = si ? "Elige una opción" : "Sin dato";
      if (dice) dice.hidden = si;
      (entradas.get(k)?.entrada || e).setAttribute("aria-required", String(si));
    }
    const enfocar = k => (entradas.get(k)?.entrada || controles.get(k)).focus();

    // Los mensajes se ven sólo en los campos que la persona ya tocó; al revisar, todos quedan tocados
    function decir(errores, campos) {
      for (const c of cols) {
        const k = c.interno, m = errores[k] && tocados.has(k) ? errores[k] : "", d = cajas.get(k), e = entradas.get(k)?.entrada || controles.get(k);
        d.classList.toggle("invalido", !!m);
        d.querySelector(".msg").textContent = m;
        e.setAttribute("aria-invalid", m ? "true" : "false");
        // Sin importe, cómo se escribe; con él, cuánto es en miles
        if (MONTOS.has(k)) { d.querySelector(`#m-${k}`).textContent = campos[k] == null || errores[k] ? "" : `Equivale a ${Fm.milesElemento(campos[k])} miles`; d.querySelector(".ayuda").hidden = campos[k] != null && !errores[k]; }
        if (c.tipo === "fecha") d.querySelector(`#d-${k}`).textContent = campos[k] == null || errores[k] ? "" : `${Fm.fechaConDia(campos[k])}${k === "FechaProximoPaso" && Fm.dia(campos[k]) < S.corte ? ". Ya pasó: se verá como vencido" : ""}`;
      }
    }
    return { cols, cajas, controles, leer, ofrecer, nota, poner, exigir, enfocar, decir };
  }

  // Mensajes por campo: obligatorio, criterio de la etapa, formato, mínimos y máximos. exige: los que pide la etapa; ademas: a lo que se vino; ocultos: los que no usa
  function errores({ lista, cols, malos, campos, exige = [], ademas = [], ocultos = new Set() }) {
    const e = {};
    for (const c of cols) {
      const k = c.interno, v = campos[k];
      if (ocultos.has(k)) continue;
      if (malos.has(k)) { e[k] = c.tipo === "fecha" ? "La fecha está incompleta o no existe." : c.tipo === "busqueda" ? "No está en la lista: elige una de las que aparecen o agrégala." : "Escribe sólo el número, por ejemplo 35000."; continue; }
      if (vacio(v)) { if (c.obligatorio || exige.includes(k) || ademas.includes(k)) e[k] = exige.includes(k) && !c.obligatorio ? `La etapa «${campos.Etapa}» lo exige.` : "Es obligatorio."; continue; }
      if (c.tipo === "numero" && !isFinite(v)) e[k] = "Escribe un número.";
      else if (c.tipo === "numero" && c.minimo != null && v < c.minimo) e[k] = `No puede ser menor que ${c.minimo}.`;
      else if (c.tipo === "numero" && c.maximo != null && v > c.maximo) e[k] = `No puede ser mayor que ${c.maximo}.`;
      else if (c.tipo === "numero" && Math.abs(v) >= 1e15) e[k] = "Admite hasta 15 cifras antes del punto.";
      else if (c.tipo === "hipervinculo" && !/^https?:\/\/\S+$/i.test(v)) e[k] = "Escribe una dirección que empiece con https://.";
      else if (c.tipo === "texto" && String(v).length > 255) e[k] = "Admite hasta 255 caracteres.";
      else if (validacionColumna(c) && !validacionColumna(c)(campos)) e[k] = k === "Correo" ? "El correo necesita «@»." : "El valor no es válido.";
    }
    // Reglas entre campos (por ejemplo, el vencimiento del contrato no antes del inicio); no tapan un error del propio campo
    for (const [k, m] of Object.entries(M.erroresEntreCampos(lista, campos))) if (!e[k]) e[k] = m;
    return e;
  }

  // Cómo se lee un valor en la confirmación
  function texto(c, v) {
    if (vacio(v)) return "Sin dato";
    if (c.tipo === "busqueda") return c.lista_origen === "Cuentas" ? D().cuentaPorId.get(Number(v))?.nombre || String(v) : c.lista_origen === "CatalogoServicios" ? D().servicios.get(Number(v)) || String(v) : c.lista_origen === "Contactos" ? D().contactos?.find(k => k.id === Number(v))?.campos.Title || String(v) : Fm.identificador("Oportunidades", v);
    if (c.tipo === "persona") return D().usuarios.get(Number(v))?.nombre || String(v);
    if (c.tipo === "fecha") return Fm.fecha(v);
    if (c.tipo === "si_no") return v ? "Sí" : "No";
    if (MONTOS.has(c.interno)) return `${Fm.milesElemento(v)} miles (${Fm.numero2(v)} en unidades completas)`;
    if (c.interno === "Probabilidad") return Fm.porcentaje(v);
    return String(v);
  }
  return { armar, errores, texto };
}
