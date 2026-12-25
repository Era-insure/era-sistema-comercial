// Nuevo registro y edición (Registra y Administra). El formulario se arma desde
// esquema/listas.json y aplica sus dependencias: la etapa muestra y exige los campos que pide,
// la probabilidad y los montos anualizado y ponderado se calculan en vivo, el contacto y la
// oportunidad se filtran por la cuenta elegida y el servicio sugiere su tipo de ingreso. Antes de
// guardar pide confirmación; guarda por el flujo RC_Guardar (un solo intento, con la clave de envío que
// evita guardarlo dos veces) y entrega un acuse con el identificador asignado. Controles de entrada: validación, completitud y autorización por
// rol; de salida: confirmación y acuse (ver la tabla de controles del README). El formulario de
// contactos muestra el aviso de privacidad (requisito R15) y el rol Administra cambia además los
// catálogos de etapas y servicios por el mismo flujo, con su movimiento (requisito R21).
import { h, vaciar, repintar, $, $$, capturado, anunciar, acomodar, enfocar, panelAbierto } from "../dom.js";
import { columnasDeLista } from "../datos.js";
import { compilarFormula } from "../formulas.js";
import { RESERVADAS } from "../flujos.js";
import { elegibles } from "../modelo.js";

const MONTOS = new Set(["HonorarioEsperado", "Honorario", "MontoCliente"]);
const LISTAS = [["Oportunidades", "Oportunidad", "Nueva oportunidad"], ["Cuentas", "Cuenta", "Nueva cuenta"], ["Contactos", "Contacto", "Nuevo contacto"], ["Actividades", "Actividad", "Nueva actividad"], ["Contratos", "Contrato", "Nuevo contrato"]];
// Sólo Administra: el flujo rechaza a los demás con 403 aunque alguien fuerce la página
const CATALOGOS = [["CatalogoEtapas", "Etapa del catálogo", "Etapas del catálogo"], ["CatalogoServicios", "Servicio del catálogo", "Servicios del catálogo"]];
const FEMENINO = new Set(["Oportunidades", "Cuentas", "Actividades", "CatalogoEtapas"]);
export const AVISO_PRIVACIDAD = "Aviso de privacidad. Los datos de este contacto (nombre, puesto, papel en la decisión, correo y teléfono) se usan sólo para la relación comercial de ERA con su cuenta: dar seguimiento a oportunidades, actividades y contratos. Se guardan en una lista de SharePoint de ERA, los ven sólo quienes registran y administran el sistema comercial (no quienes sólo consultan) y no se comparten fuera de ERA. Captura sólo datos de trabajo; para corregirlos o dejar de usarlos, edita el contacto o marca «Activo» en No.";
const ANCHAS = new Set(["texto_largo"]);

export function crearRegistro(ctx) {
  const { S, M, Fm } = ctx;
  const D = () => S.D;
  // Lo escrito vive aquí, no en los controles: así sobrevive a cualquier repintado («Actualizar», el tema, fijar el menú, ir a otra sección y
  // volver). Hay un borrador por tipo de alta y uno por elemento que se edita. Sólo está en la memoria de la página: se olvida al guardar,
  // al cancelar o vaciar, al cambiar de persona y al cerrarse la sesión.
  // fase: «formulario», «confirmar», «enviando» o «acuse». clave: la del envío; se crea al llegar a la revisión y se conserva mientras sea
  // el mismo formulario, también después de un error: si aquel envío sí se guardó, la API lo reconoce y no crea otro registro.
  // cambiado: la persona escribió algo. tocados: campos que ya muestran su error. malos: campos con algo escrito que el navegador no entiende
  // («12e», una fecha incompleta): los entrega vacíos, y aquí se recuerdan. previo: lo que se quitó y todavía se puede recuperar
  const nuevo = (lista, elemento, predeterminados) => ({ lista, elemento, predeterminados: predeterminados || {}, fase: "formulario", valores: null, clave: null, cambiado: false, tocados: new Set(), malos: new Set(), revisado: false, previo: null, acuse: null, error: null });
  const borradores = new Map();
  const claveDe = (lista, elemento) => (elemento ? `${lista} ${elemento.id}` : lista);
  function borrador(lista, elemento = null, predeterminados = null) {
    const k = claveDe(lista, elemento), b = borradores.get(k);
    // Se retoma lo escrito, salvo que el elemento ya tenga otra versión o que el alta llegue con datos de una ficha: entonces se empieza
    // con esos datos y lo anterior se puede recuperar. Lo que se está guardando no se toca: se ve ese envío y, al terminar, su acuse
    const sirve = b && (b.fase === "enviando" || (b.cambiado && !predeterminados && b.elemento?.version === elemento?.version));
    if (!sirve) borradores.set(k, { ...nuevo(lista, elemento, predeterminados), previo: b?.cambiado ? b : null });
    return borradores.get(k);
  }
  let estado = borrador("Oportunidades");
  const hayPendientes = () => [...borradores.values()].some(b => b.cambiado);
  function olvidar() { borradores.clear(); estado = borrador("Oportunidades"); }
  // El navegador pregunta antes de recargar o cerrar la página si queda algo escrito sin guardar; no al pulsar un correo, que no sale de ella
  let correo = -Infinity;
  document.addEventListener("click", e => { if (e.target.closest?.('a[href^="mailto:"]')) correo = performance.now(); }, true);
  window.addEventListener("beforeunload", e => { if (hayPendientes() && performance.now() - correo > 1000) e.preventDefault(); });
  // Esquema 2.5 (8/12/2026, C-06): las columnas «retirado» no se capturan
  const columnas = lista => columnasDeLista(ctx.esquema, lista).filter(c => !RESERVADAS.has(c.interno) && !c.retirado);
  const formulas = new Map();
  const validacionColumna = c => { if (!c.validacion) return null; if (!formulas.has(c.interno)) formulas.set(c.interno, compilarFormula(c.validacion)); return formulas.get(c.interno); };
  const todas = () => [...LISTAS, ...(S.permisos.administrar ? CATALOGOS : [])];
  const nombreLista = l => [...LISTAS, ...CATALOGOS].find(x => x[0] === l)[1].toLowerCase();
  const esCatalogo = l => CATALOGOS.some(x => x[0] === l);
  const coleccion = { Cuentas: "cuentas", Contactos: "contactos", Oportunidades: "oportunidades", Actividades: "actividades", Contratos: "contratos", CatalogoEtapas: "catalogoEtapas", CatalogoServicios: "catalogoServicios" };

  function miIdSitio() {
    if (S.sesion.idSitio) return S.sesion.idSitio;
    const u = [...D().usuarios.values()].find(x => String(x.correo).toLowerCase() === String(S.sesion.usuario).toLowerCase());
    return u ? u.id : null;
  }
  function opcionesBusqueda(col, valores) {
    const cuenta = Number(valores.Cuenta) || null;
    switch (col.lista_origen) {
      case "Cuentas": return D().cuentas.map(c => [c.id, c.nombre]).sort((a, b) => a[1].localeCompare(b[1], "es"));
      case "Contactos": return elegibles(D().contactos, valores[col.interno]).filter(k => !cuenta || k.campos.Cuenta === cuenta).map(k => [k.id, k.campos.Title]);
      case "CatalogoServicios": return elegibles(D().listaServicios, valores[col.interno]).map(s => [Number(s.id), s.campos.Title]);
      case "Oportunidades": return D().oportunidades.filter(o => !cuenta || o.campos.Cuenta === cuenta).map(o => [o.id, `${Fm.identificador("Oportunidades", o.id)} · ${o.campos.Title}`]);
      default: return [];
    }
  }

  // Abre el formulario: desde el menú (alta) o desde una ficha (edición o alta con datos previos)
  function editar(lista, elemento = null, predeterminados = null) {
    // La ficha pudo abrirse antes de que terminara un guardado del mismo registro: se edita la versión que ya se leyó
    if (elemento) elemento = (D()[coleccion[lista]] || []).find(x => x.id === elemento.id) || elemento;
    estado = borrador(lista, elemento, predeterminados);
    // Siempre desde arriba: abierto desde esta misma sección (por ejemplo, desde el acuse) el título quedaba fuera de la pantalla
    ctx.irA("registro", null, () => scrollTo(0, 0));
  }
  // «Nuevo registro» del menú: un alta del último tipo, con lo que se hubiera dejado escrito; no la edición ni el acuse anteriores
  function entrar() { if (estado.fase !== "enviando") estado = borrador(estado.lista); }

  function vista() {
    const v = $("#v-registro");
    if (esCatalogo(estado.lista) && !S.permisos.administrar) estado = borrador("Oportunidades");
    const cat = esCatalogo(estado.lista);
    const titulo = estado.elemento ? (cat ? `Editar ${nombreLista(estado.lista)}: ${estado.elemento.campos.Title}` : `Editar ${nombreLista(estado.lista)} ${Fm.identificador(estado.lista, estado.elemento.id)}`) : "Nuevo registro";
    const cab = h("div", { class: "cab-vista" }, h("div", {}, h("h2", { id: "t-registro", class: estado.elemento ? null : "sr-only" }, titulo),
      h("p", { class: "sub" }, "Los campos con asterisco son obligatorios. Se guarda con tu cuenta y queda en el historial de movimientos.")));
    const tipos = estado.elemento && !cat && estado.fase !== "acuse" ? null : h("div", { class: "form-tipos", role: "group", "aria-label": "Qué quieres registrar" }, todas().map(([l, , t]) => h("button", { type: "button", class: "btn", dataset: { tipo: l }, "aria-pressed": String(estado.lista === l), disabled: estado.fase === "enviando", onclick: () => { estado = borrador(l); ctx.fundirZona(vista); } }, t)));
    // Catálogos: se elige el elemento que se cambia o «Nuevo»; el cambio afecta los cálculos de todos
    let selCat = null;
    if (cat && estado.fase === "formulario") {
      const elementos = (S.crudo?.[coleccion[estado.lista]] || []).slice().sort((a, b) => (a.campos.Orden ?? 0) - (b.campos.Orden ?? 0) || String(a.campos.Title).localeCompare(String(b.campos.Title), "es"));
      const sel = h("select", { class: "form-select", id: "selCatalogo", onchange: e => { estado = borrador(estado.lista, elementos.find(x => String(x.id) === e.target.value) || null); ctx.fundirZona(vista); } }, h("option", { value: "" }, estado.lista === "CatalogoEtapas" ? "Nueva etapa" : "Nuevo servicio"), elementos.map(e => h("option", { value: String(e.id), selected: estado.elemento?.id === e.id }, e.campos.Title)));
      selCat = h("div", { class: "aviso-catalogo", id: "avisoCatalogo" },
        h("label", { class: "fld" }, h("span", {}, "Elemento del catálogo"), sel),
        h("p", {}, "Sólo quien administra el sistema cambia los catálogos. El cambio se aplica a los cálculos de todas las personas (probabilidad, ponderado, plazos y semáforo) y queda en el historial de movimientos con el valor anterior y el nuevo."));
    }
    const zona = $("#zonaRegistro") || h("div", { class: "tarjeta-sc zona", id: "zonaRegistro" });
    // El encabezado dice qué se hace; el identificador va en el título de la sección, que sólo se ve al editar (CM-13)
    const general = estado.elemento ? "Editar registro" : "Nuevo registro";
    $("#tituloVista").firstChild.textContent = general;
    document.title = `${general} · Sistema comercial ERA`;
    repintar(v, cab, tipos, selCat, zona);
    if (estado.fase === "acuse") return pintarAcuse(zona);
    if (estado.fase !== "formulario") return pintarConfirmacion(zona);
    pintarFormulario(zona);
  }

  /* ---------- Formulario con dependencias ---------- */
  function pintarFormulario(zona) {
    const este = estado, lista = este.lista, el = este.elemento;
    const cols = columnas(lista);
    const valores = estado.valores || { ...(el ? el.campos : {}), ...estado.predeterminados };
    if (!el && !estado.valores) {
      for (const c of cols) if (valores[c.interno] === undefined && c.predeterminado !== undefined) valores[c.interno] = c.predeterminado;
      for (const c of cols) if (c.tipo === "persona" && valores[c.interno] == null) valores[c.interno] = miIdSitio();
      if (lista === "Actividades" && !valores.Fecha) valores.Fecha = Fm.isoDeDia(S.corte);
    }
    const controles = new Map();
    const tocados = este.tocados;
    const criterio = h("p", { class: "criterio", id: "formCriterio", hidden: true });
    const calculos = h("div", { class: "calculos", id: "formCalculos", hidden: !["Oportunidades", "Contratos"].includes(lista) });
    const mensajes = h("div", { role: "alert", id: "formMensaje" });
    const avisoCompletar = el?.campos?.CompletarDatos === true ? h("p", { class: "aviso-completar", id: "formCompletar", role: "note" }, h("b", {}, "Completar datos. "), "Este registro vino del libro con datos incompletos: completa lo que exige la etapa y los campos obligatorios; al guardar deja de estar marcado.") : null;
    const resumen = e => { const le = Object.keys(e); return le.length ? h("div", { class: "form-error", id: "resumenErrores" }, h("b", {}, `Revisa ${Fm.plural(le.length, "campo", "campos")}: `), Fm.listaY(le.map(k => cols.find(c => c.interno === k).visible))) : null; };

    function control(c) {
      const id = `f-${c.interno}`;
      const v = valores[c.interno];
      let el;
      if (c.tipo === "opcion") el = h("select", { id, name: c.interno, class: "form-select" }, h("option", { value: "" }, c.obligatorio ? "Elige una opción" : "Sin dato"), c.opciones.map(o => h("option", { value: o, selected: o === v }, o)));
      else if (c.tipo === "busqueda" || c.tipo === "persona") {
        const ops = c.tipo === "persona" ? [...D().usuarios.values()].map(u => [u.id, u.nombre]) : opcionesBusqueda(c, valores);
        el = h("select", { id, name: c.interno, class: "form-select" }, h("option", { value: "" }, c.obligatorio ? "Elige una opción" : "Sin dato"), ops.map(([k, t]) => h("option", { value: String(k), selected: Number(v) === Number(k) }, t)));
      } else if (c.tipo === "texto_largo") { el = h("textarea", { id, name: c.interno, class: "form-control", rows: "3" }); el.value = v ?? ""; }
      else if (c.tipo === "si_no") el = h("input", { id, name: c.interno, type: "checkbox", class: "form-check-input", checked: !!v });
      else {
        const tipo = { numero: "number", fecha: "date", hipervinculo: "url" }[c.tipo] || "text";
        el = h("input", { id, name: c.interno, type: tipo, class: "form-control", ...(c.tipo === "texto" ? { maxlength: "255" } : {}), ...(c.tipo === "numero" ? { step: "any", inputmode: "decimal", ...(c.minimo != null ? { min: String(c.minimo) } : {}), ...(c.maximo != null ? { max: String(c.maximo) } : {}) } : {}) });
        el.value = v == null ? "" : c.tipo === "fecha" ? String(v).slice(0, 10) : String(v);
      }
      controles.set(c.interno, el);
      const msg = h("span", { class: "msg", id: `msg-${c.interno}`, "aria-live": "polite" });
      el.setAttribute("aria-describedby", `msg-${c.interno}`);
      if (c.tipo === "si_no") return h("div", { class: "campo", dataset: { campo: c.interno } }, h("label", { class: "casilla", for: id }, el, c.visible), msg);
      const extra = MONTOS.has(c.interno) ? h("span", { class: "en-miles", id: `m-${c.interno}` }) : c.interno === "TipoIngreso" ? h("span", { class: "sugerido", id: "sugerenciaTipo" }) : null;
      const sinPersonas = c.tipo === "persona" && !D().usuarios.size;
      const ayuda = MONTOS.has(c.interno) ? "En unidades completas de la moneda (por ejemplo, 35000); la pantalla lo muestra en miles." : sinPersonas ? "La consulta no trajo personas del sitio para elegir; avisa al administrador (el flujo RC_Consultar debe devolverlas)." : c.nota || null;
      return h("div", { class: `campo${ANCHAS.has(c.tipo) || c.interno === "Title" ? " ancho" : ""}`, dataset: { campo: c.interno } },
        h("label", { for: id }, c.visible, h("span", { class: "req", "aria-hidden": "true", hidden: !c.obligatorio, dataset: { base: c.obligatorio ? "1" : "0" } }, "*")),
        el, extra, ayuda ? h("span", { class: "ayuda" }, ayuda) : null, msg);
    }

    const leer = () => {
      const out = {};
      for (const c of cols) {
        const e = controles.get(c.interno);
        let v;
        if (c.tipo === "si_no") v = e.checked;
        else if (c.tipo === "numero") v = e.value === "" ? null : Number(e.value);
        else if (c.tipo === "busqueda" || c.tipo === "persona") v = e.value === "" ? null : Number(e.value);
        else v = e.value.trim() === "" ? null : e.value.trim();
        out[c.interno] = v;
      }
      return out;
    };

    // Mensajes por campo: obligatorio, criterio de la etapa, formato, mínimos y máximos
    function errores(campos) {
      const exigidos = lista === "Oportunidades" ? M.camposExigidosPorEtapa(campos.Etapa) : [];
      const { ocultos } = lista === "Oportunidades" ? M.camposVisiblesPorEtapa(campos.Etapa) : { ocultos: new Set() };
      const e = {};
      for (const c of cols) {
        if (ocultos.has(c.interno)) continue;
        if (este.malos.has(c.interno)) { e[c.interno] = c.tipo === "fecha" ? "La fecha está incompleta o no existe." : "Escribe sólo el número, por ejemplo 35000."; continue; }
        const v = campos[c.interno], vacio = v == null || v === "";
        if (vacio && (c.obligatorio || exigidos.includes(c.interno))) { e[c.interno] = exigidos.includes(c.interno) && !c.obligatorio ? `La etapa «${campos.Etapa}» lo exige.` : "Es obligatorio."; continue; }
        if (vacio) continue;
        if (c.tipo === "numero" && !isFinite(v)) e[c.interno] = "Escribe un número.";
        else if (c.tipo === "numero" && c.minimo != null && v < c.minimo) e[c.interno] = `No puede ser menor que ${c.minimo}.`;
        else if (c.tipo === "numero" && c.maximo != null && v > c.maximo) e[c.interno] = `No puede ser mayor que ${c.maximo}.`;
        else if (c.tipo === "numero" && Math.abs(v) >= 1e15) e[c.interno] = "Admite hasta 15 cifras antes del punto.";
        else if (c.tipo === "hipervinculo" && !/^https?:\/\/\S+$/i.test(v)) e[c.interno] = "Escribe una dirección que empiece con https://.";
        else if (c.tipo === "texto" && String(v).length > 255) e[c.interno] = "Admite hasta 255 caracteres.";
        else if (validacionColumna(c) && !validacionColumna(c)(campos)) e[c.interno] = c.interno === "Correo" ? "El correo necesita «@»." : "El valor no es válido.";
      }
      // Reglas entre campos (por ejemplo, el vencimiento del contrato no antes del inicio); no tapan un error del propio campo
      for (const [k, m] of Object.entries(M.erroresEntreCampos(lista, campos))) if (!e[k]) e[k] = m;
      return e;
    }

    function actualizar() {
      const campos = leer();
      este.valores = campos;
      for (const [k, x] of controles) if (x.validity.badInput) este.malos.add(k);
      // Al editar un registro, «Cancelar» ya descarta los cambios
      btnVaciar.hidden = !(este.previo || (este.cambiado && !(el && !esCatalogo(lista))));
      btnVaciar.textContent = este.cambiado ? "Vaciar el formulario" : "Recuperar lo escrito";
      // Servicio que sugiere su tipo de ingreso habitual
      const sug = $("#sugerenciaTipo");
      if (sug && controles.get("Servicio")) {
        const tipo = campos.Servicio != null ? D().tipoServicio.get(Number(campos.Servicio)) : null;
        sug.textContent = tipo ? `Sugerido por el servicio: ${tipo}` : "";
        if (tipo && !campos.TipoIngreso && !tocados.has("TipoIngreso")) { controles.get("TipoIngreso").value = tipo; campos.TipoIngreso = tipo; sug.textContent = `Sugerido por el servicio: ${tipo} (puedes cambiarlo)`; }
      }
      if (lista === "Oportunidades") {
        const exigidos = M.camposExigidosPorEtapa(campos.Etapa);
        const { ocultos } = M.camposVisiblesPorEtapa(campos.Etapa);
        for (const c of cols) {
          const caja = controles.get(c.interno).closest(".campo");
          caja.hidden = ocultos.has(c.interno);
          const marca = caja.querySelector(".req");
          if (marca) marca.hidden = !(c.obligatorio || exigidos.includes(c.interno));
        }
        // En minúsculas para la frase, salvo el nombre propio «ERA»
        const nombres = exigidos.map(k => (cols.find(c => c.interno === k)?.visible.toLowerCase() || k).replace(/\bera\b/g, "ERA"));
        criterio.hidden = !campos.Etapa;
        criterio.textContent = campos.Etapa ? `La etapa «${campos.Etapa}» exige: ${Fm.listaY(nombres)}. El sistema rechaza el registro si falta alguno.` : "";
      }
      // Cálculos en vivo con las reglas del modelo
      if (!calculos.hidden) {
        const montoCampo = lista === "Oportunidades" ? "HonorarioEsperado" : "Honorario";
        const anual = M.anualizado(campos.TipoIngreso, campos[montoCampo]);
        const info = lista === "Oportunidades" ? M.etapaInfo(D().etapas, campos.Etapa) : null;
        const pond = lista === "Oportunidades" ? M.ponderado(campos, D().etapas) : null;
        vaciar(calculos,
          lista === "Oportunidades" ? h("div", {}, h("span", {}, "Probabilidad de la etapa"), h("b", { id: "calcProbabilidad" }, info?.Probabilidad != null ? Fm.porcentaje(info.Probabilidad) : "—")) : null,
          h("div", {}, h("span", {}, "Honorario anualizado"), h("b", { id: "calcAnualizado" }, anual != null ? `${Fm.milesElemento(anual)} miles` : "—")),
          lista === "Oportunidades" ? h("div", {}, h("span", {}, "Honorario ponderado"), h("b", { id: "calcPonderado" }, pond != null ? `${Fm.milesElemento(pond)} miles` : "—")) : h("div", {}, h("span", {}, "Regla"), h("b", {}, "Mensual por 12; los demás tal cual")));
      }
      const e = errores(campos);
      // Montos en miles; uno que no vale no tiene equivalencia
      for (const k of MONTOS) { const m = $(`#m-${k}`); if (m) m.textContent = campos[k] == null || e[k] ? "" : `Equivale a ${Fm.milesElemento(campos[k])} miles`; }
      // Mensajes de validación en vivo (sólo en los campos que la persona ya tocó)
      for (const c of cols) {
        const caja = controles.get(c.interno).closest(".campo");
        const m = e[c.interno] && tocados.has(c.interno) ? e[c.interno] : "";
        caja.classList.toggle("invalido", !!m);
        caja.querySelector(".msg").textContent = m;
        controles.get(c.interno).setAttribute("aria-invalid", m ? "true" : "false");
      }
      // Después de revisar, el resumen dice sólo lo que sigue mal; se vacía cuando ya no queda nada
      if (este.revisado) vaciar(mensajes, resumen(e));
      return { campos, e };
    }
    function alCambiarCuenta() {
      const actual = leer();
      for (const c of cols.filter(x => x.tipo === "busqueda" && ["Contactos", "Oportunidades"].includes(x.lista_origen))) {
        const e = controles.get(c.interno);
        const ops = opcionesBusqueda(c, actual);
        vaciar(e, h("option", { value: "" }, "Sin dato"), ops.map(([k, t]) => h("option", { value: String(k), selected: Number(actual[c.interno]) === Number(k) }, t)));
      }
    }

    const btnRevisar = h("button", { type: "submit", class: "btn btn-primary", id: "btnRevisar" }, "Revisar y guardar");
    // Sólo aparece si hay algo escrito; después de vaciar, el mismo botón lo devuelve
    const btnVaciar = h("button", { type: "button", class: "btn", id: "btnVaciar", hidden: true, onclick: () => {
      const vaciando = este.cambiado;
      borradores.set(claveDe(lista, el), vaciando ? { ...nuevo(lista, el, este.predeterminados), previo: este } : este.previo);
      estado = borradores.get(claveDe(lista, el));
      ctx.fundirZona(() => { vista(); $("#btnVaciar").focus({ preventScroll: true }); });
      anunciar(vaciando ? "Se quitó lo escrito. Puedes recuperarlo con el mismo botón." : "Se recuperó lo escrito.");
    } });
    const form = h("form", { id: "formRegistro", novalidate: true, dataset: { lista } },
      lista === "Contactos" ? h("div", { class: "aviso-privacidad", id: "avisoPrivacidad", role: "note" }, AVISO_PRIVACIDAD) : null,
      el ? h("p", { class: "sub" }, `Versión vigente ${el.version}.${este.cambiado ? " Siguen aquí los cambios que no has guardado." : ""} Al guardar se crea una versión nueva y queda el movimiento en el historial.`) : null,
      avisoCompletar, criterio, h("div", { class: "form-rejilla" }, cols.map(control)), h("div", { class: "campo ancho" }, calculos), mensajes,
      estado.error ? h("div", { class: "form-error", id: "errorFlujo", dataset: { estado: estado.error.estado } }, h("b", {}, estado.error.titulo), estado.error.texto, estado.error.accion || null) : null,
      h("div", { class: "form-pie" }, el && !esCatalogo(lista) ? h("button", { type: "button", class: "btn", id: "btnCancelar", onclick: () => { borradores.delete(claveDe(lista, el)); estado = borrador(lista); const ab = { Cuentas: ctx.abrirCuenta, Contactos: ctx.abrirContacto, Oportunidades: ctx.abrirOportunidad, Contratos: ctx.abrirContrato }[lista]; ctx.fundir(() => { ctx.irA("registros"); if (ab) ab(el.id); }); } }, "Cancelar") : null, btnVaciar, btnRevisar));
    for (const [k, e] of controles) {
      const ev = e.tagName === "SELECT" || e.type === "checkbox" || e.type === "date" ? "change" : "input";
      // Un campo cuenta como tocado cuando la persona lo cambia; al salir sin cambiarlo no se marca
      const cambio = () => { if (!e.validity.badInput) este.malos.delete(k); tocados.add(k); este.cambiado = true; este.previo = null; if (k === "Cuenta") alCambiarCuenta(); actualizar(); };
      e.addEventListener(ev, cambio);
      // Una fecha incompleta no avisa que cambió: se revisa al salir del campo
      e.addEventListener("blur", () => { if (e.isConnected && e.validity.badInput !== este.malos.has(k)) cambio(); });
    }
    form.addEventListener("submit", ev => {
      ev.preventDefault();
      for (const c of cols) tocados.add(c.interno);
      este.revisado = true;
      const { campos, e } = actualizar();
      const lista_e = Object.keys(e);
      if (lista_e.length) {
        controles.get(lista_e[0]).focus();
        return;
      }
      const { ocultos } = lista === "Oportunidades" ? M.camposVisiblesPorEtapa(campos.Etapa) : { ocultos: new Set() };
      for (const k of ocultos) campos[k] = el ? (el.campos[k] == null ? null : null) : null;
      este.valores = campos; este.fase = "confirmar"; este.desde = null; este.error = null; este.clave ??= crypto.randomUUID();
      ctx.fundirPaso("sigue", vista);
    });
    vaciar(zona, form);
    actualizar();
  }

  /* ---------- Confirmación antes de guardar ---------- */
  const texto = (c, v) => {
    if (v == null || v === "") return "Sin dato";
    if (c.tipo === "busqueda") return c.lista_origen === "Cuentas" ? D().cuentaPorId.get(Number(v))?.nombre || String(v) : c.lista_origen === "CatalogoServicios" ? D().servicios.get(Number(v)) || String(v) : c.lista_origen === "Contactos" ? D().contactos?.find(k => k.id === Number(v))?.campos.Title || String(v) : Fm.identificador("Oportunidades", v);
    if (c.tipo === "persona") return D().usuarios.get(Number(v))?.nombre || String(v);
    if (c.tipo === "fecha") return Fm.fecha(v);
    if (c.tipo === "si_no") return v ? "Sí" : "No";
    if (MONTOS.has(c.interno)) return `${Fm.milesElemento(v)} miles (${Fm.numero2(v)} en unidades completas)`;
    if (c.interno === "Probabilidad") return Fm.porcentaje(v);
    return String(v);
  };
  // Cambiar una etapa mueve las cifras de todas las personas: se dice cuánto antes de guardar
  function avisoEfecto(el, valores) {
    const { abiertas: n, cifras } = M.efectoEtapa(S.crudo, el.id, valores, { corte: D().corte, moneda: D().moneda, semaforo: D().umbrales });
    if (!cifras.length) return h("p", { class: "sub", id: "sinEfecto" }, "Las cifras del tablero no cambian.");
    const cuantas = Math.abs(n), dicho = n < 0 ? `${Fm.plural(cuantas, "oportunidad dejará", "oportunidades dejarán")} de contarse como ${cuantas === 1 ? "abierta" : "abiertas"}.`
      : n > 0 ? `${Fm.plural(cuantas, "oportunidad más se contará", "oportunidades más se contarán")} como ${cuantas === 1 ? "abierta" : "abiertas"}.` : "Este cambio mueve el pipeline ponderado.";
    const valor = (c, v) => (c.clave === "abiertas" ? Fm.numero(v) : `${Fm.milesElemento(v)} ${c.unidad}`);
    return h("div", { class: "aviso-efecto", id: "avisoEfecto" }, h("b", {}, dicho), h("p", {}, "El tablero cambia para todas las personas en cuanto guardes."),
      h("table", { class: "tabla-compacta", id: "tablaEfecto" }, h("thead", {}, h("tr", {}, h("th", {}, "En el tablero"), h("th", { class: "r" }, "Antes"), h("th", { class: "r" }, "Ahora"))),
        h("tbody", {}, cifras.map(c => h("tr", {}, h("td", {}, c.titulo), h("td", { class: "r" }, valor(c, c.antes)), h("td", { class: "r" }, valor(c, c.ahora)))))));
  }
  function pintarConfirmacion(zona) {
    const lista = estado.lista, el = estado.elemento, cols = columnas(lista), enviando = estado.fase === "enviando";
    const filas = el ? M.diferencias(cols, el.campos, estado.valores).map(d => [d.visible, texto(cols.find(c => c.interno === d.interno), d.antes), texto(cols.find(c => c.interno === d.interno), d.ahora)])
      : cols.filter(c => estado.valores[c.interno] != null && estado.valores[c.interno] !== "").map(c => [c.visible, texto(c, estado.valores[c.interno])]);
    // Este botón queda donde estaba «Revisar y guardar» y el foco le llega solo: con un doble clic, o con Entrar sostenida o pulsada dos veces, se
    // guardaba sin ver la confirmación. Los primeros 600 milisegundos está apagado, para el ratón y para el teclado, y nunca responde a la tecla
    // repetida. Apagado sigue recibiendo el clic, sin hacer nada, para no perder el foco
    estado.desde ??= performance.now();
    const espera = enviando ? 0 : estado.desde + 600 - performance.now();
    const efecto = el && lista === "CatalogoEtapas" && filas.length ? avisoEfecto(el, estado.valores) : null;
    const btn = h("button", { type: "button", class: "btn btn-primary", id: "btnConfirmar", disabled: enviando, "aria-describedby": efecto?.id || null,
      onkeydown: e => { if (e.repeat && e.key === "Enter") e.preventDefault(); },
      onclick: () => { if (btn.ariaDisabled !== "true") guardar(); } }, enviando ? "Guardando…" : "Confirmar y guardar");
    const apagar = si => { btn.classList.toggle("disabled", si); btn.ariaDisabled = si ? "true" : null; btn.style.pointerEvents = si ? "auto" : ""; };
    if (espera > 0) { apagar(true); setTimeout(apagar, espera, false); }
    vaciar(zona, h("div", { id: "confirmacion" },
      h("h3", {}, el ? `Confirma los cambios a ${esCatalogo(lista) ? el.campos.Title : Fm.identificador(lista, el.id)}` : `Confirma el alta ${FEMENINO.has(lista) ? "de la" : "del"} ${nombreLista(lista)}`),
      h("p", { class: "sub" }, el ? `${filas.length === 1 ? "Se cambia" : "Se cambian"} ${Fm.plural(filas.length, "campo", "campos")}; el sistema comprueba que nadie haya modificado la versión ${el.version} mientras tanto.` : "Revisa los datos antes de guardar; el identificador se asigna al guardar."),
      filas.length ? h("div", { class: "tbl-wrap" }, h("table", { class: "tabla-compacta", id: "tablaConfirmacion" },
        h("thead", {}, h("tr", {}, h("th", {}, "Campo"), el ? h("th", {}, "Antes") : null, h("th", {}, el ? "Ahora" : "Valor"))),
        h("tbody", {}, filas.map(f => h("tr", {}, f.map(x => h("td", {}, x))))))) : h("p", { class: "form-ok" }, "No hay cambios que guardar."), efecto,
      h("div", { class: "form-pie" }, h("button", { type: "button", class: "btn", id: "btnVolverEditar", disabled: enviando, onclick: () => { estado.fase = "formulario"; ctx.fundirPaso("regresa", () => { vista(); enfocar($("#btnRevisar")); }); } }, "Volver a editar"), filas.length ? btn : null)));
    // Sin cambios que guardar no hay botón de confirmar: el foco va al único que queda
    if (!enviando) enfocar(filas.length ? btn : $("#btnVolverEditar"));
  }

  // La persona sigue viendo ese envío: ni en otra sección, ni en otro formulario, ni con una ficha abierta
  const presente = envio => S.vista === "registro" && estado === envio && !panelAbierto();
  const nombrar = (lista, titulo, id) => `${FEMENINO.has(lista) ? "la" : "el"} ${nombreLista(lista)} «${titulo}»${id == null || esCatalogo(lista) ? "" : ` (${Fm.identificador(lista, id)})`}`;

  async function guardar() {
    if (estado.fase !== "confirmar") return;
    const enviado = estado, { lista, elemento: el, clave } = enviado, sesion = S.sesion, titulo = enviado.valores.Title;
    const campos = el ? Object.fromEntries(M.diferencias(columnas(lista), el.campos, enviado.valores).map(d => [d.interno, d.ahora])) : Object.fromEntries(Object.entries(enviado.valores).filter(([, v]) => v !== null && v !== ""));
    // El envío en curso es parte del estado: hasta que el sistema responda, cualquier repintado muestra «Guardando…» sin nada que pulsar
    enviado.fase = "enviando";
    vista();
    $("#principal").focus({ preventScroll: true });
    try {
      const r = await ctx.flujos.guardar({ lista, elemento: el, campos, claveEnvio: clave });
      if (S.sesion !== sesion) return; // la sesión se cerró o cambió la persona mientras tanto: ya no se lee ni se pinta nada suyo
      Object.assign(enviado, { acuse: { ...r, lista, accion: el ? "Actualización" : "Alta", hora: new Date(), por: sesion.nombre }, fase: "acuse", cambiado: false });
      borradores.delete(claveDe(lista, el));
      if (presente(enviado)) anunciar(`Guardado: ${Fm.identificador(lista, r.id)}, versión ${r.version}.`);
      // La relectura y el acuse llegan en un solo fundido: la confirmación se convierte en el acuse, con los datos ya al día. Si la persona ya
      // está en otra cosa, no se mueve de ahí: un aviso le dice qué se guardó
      const dicho = `Se guardó ${nombrar(lista, titulo, r.id)}${r.aviso ? `. ${r.aviso.replace(/\.$/, "")}` : ""}`;
      const leido = await ctx.recargar({ animar: true, rumbo: "queda", sigue: () => presente(enviado), guardado: () => (presente(enviado) ? "Tu registro se guardó" : dicho) });
      if (leido && S.sesion === sesion && !presente(enviado)) ctx.avisar(`${dicho}.`);
    } catch (e) {
      if (S.sesion !== sesion) return;
      // Sin respuesta no se sabe si quedó guardado; la clave del envío se conserva y volver a confirmar no lo repite en la API
      const sinRespuesta = e.codigo === "red" || [202, 502, 504].includes(e.estado), vencida = e.estado === 401;
      const motivo = sinRespuesta ? "No sabemos si se guardó: no llegó la respuesta del sistema. " : vencida ? "Tu sesión venció. " : e.codigo === "envioRepetido" ? "Ya se había guardado. " : e.estado === 400 ? "El sistema rechazó el registro. " : e.sinPermiso ? "Acceso denegado. " : e.conflicto ? "Conflicto de versión. " : "No se guardó. ";
      // Lo que se vuelve a cargar: el registro que se editaba o el que dejó guardado el intento anterior
      const id = el?.id ?? e.detalle?.id;
      const accion = e.conflicto && id != null ? h("div", {}, h("button", { type: "button", class: "btn", id: "btnVersionVigente", onclick: async () => { if (!(await ctx.recargar()) || !presente(enviado)) return; const fresco = (D()?.[coleccion[lista]] || S.crudo?.[coleccion[lista]])?.find(x => x.id === id); if (fresco) { borradores.delete(claveDe(lista, el)); editar(lista, fresco); } } }, "Cargar la versión vigente"), h("p", { class: "sub" }, "Al cargarla se descarta lo que escribiste aquí.")) : vencida ? h("div", {}, h("button", { type: "button", class: "btn", id: "btnVolverAEntrar", onclick: () => ctx.iniciarSesion() }, "Iniciar sesión")) : null;
      const explicacion = sinRespuesta ? `Antes de repetirlo, pulsa «Actualizar» y ${el ? "revisa si el registro ya tiene tus cambios" : "búscalo en Registros"}. Lo que escribiste sigue aquí.`
        : vencida ? "No se guardó. Inicia sesión otra vez para seguir; la página se vuelve a cargar, así que copia antes lo que no quieras volver a escribir." : ctx.mensajeError(e);
      Object.assign(enviado, { error: { estado: e.estado ?? "", titulo: motivo, texto: explicacion, accion }, fase: "formulario" });
      const cual = nombrar(lista, titulo, el?.id);
      const mostrar = () => { ($("#btnVersionVigente") || $("#btnRevisar"))?.focus({ preventScroll: true }); acomodar(() => $("#errorFlujo")?.scrollIntoView({ block: "center" })); };
      if (presente(enviado)) ctx.fundirPaso("regresa", () => { vista(); mostrar(); });
      // En otra cosa, la persona sigue donde está: el aviso le dice qué pasó, para que no crea que se guardó, y la lleva a lo que escribió
      else ctx.avisar(sinRespuesta ? `No sabemos si se guardó ${cual}: no llegó la respuesta del sistema.` : e.codigo === "envioRepetido" ? `Ya se había guardado ${cual}.` : `No se guardó ${cual}. ${motivo.replace("No se guardó. ", "")}`.trim(), { texto: "Volver al formulario", hacer: () => { estado = enviado; ctx.fundir(() => { ctx.irA("registro"); mostrar(); }); } });
    }
  }

  /* ---------- Acuse ---------- */
  function pintarAcuse(zona) {
    const a = estado.acuse;
    // Si los datos no se pudieron volver a leer, la ficha todavía no trae lo guardado: no se ofrece
    const alDia = D()[coleccion[a.lista]]?.some(x => x.id === a.id && String(x.version) === String(a.version));
    const abrir = alDia ? { Cuentas: ctx.abrirCuenta, Contactos: ctx.abrirContacto, Oportunidades: ctx.abrirOportunidad, Contratos: ctx.abrirContrato }[a.lista] : null;
    vaciar(zona, h("div", { class: "acuse form-ok", id: "acuse", role: "status", dataset: { id: a.id, lista: a.lista, version: a.version } },
      h("h3", {}, esCatalogo(a.lista) ? `Catálogo actualizado: ${nombreLista(a.lista)} ${a.id}` : `Registro guardado: ${Fm.identificador(a.lista, a.id)}`),
      h("dl", {},
        h("dt", {}, "Identificador asignado"), h("dd", { id: "acuseIdentificador" }, Fm.identificador(a.lista, a.id)),
        h("dt", {}, "Lista"), h("dd", {}, a.lista), h("dt", {}, "Operación"), h("dd", {}, a.accion),
        h("dt", {}, "Versión"), h("dd", {}, a.version), h("dt", {}, "Movimiento en el historial"), h("dd", { id: "acuseMovimiento" }, a.movimiento || "—"),
        h("dt", {}, "Fecha y hora"), h("dd", {}, Fm.fechaHora(a.hora.toISOString())), h("dt", {}, "Guardado por"), h("dd", {}, a.por)),
      a.aviso ? h("p", { class: "sub", id: "acuseFalta" }, a.aviso) : null,
      h("div", { class: "form-pie" },
        abrir ? h("button", { type: "button", class: "btn", id: "btnVerFicha", onclick: () => abrir(a.id) }, "Ver la ficha") : null,
        h("button", { type: "button", class: "btn btn-morado", id: "btnOtro", onclick: () => { estado = borrador(a.lista); ctx.fundirPaso("regresa", () => { vista(); scrollTo(0, 0); $("#selCatalogo, #formRegistro .form-control, #formRegistro .form-select").focus({ preventScroll: true }); }); } }, esCatalogo(a.lista) ? "Volver al catálogo" : `Registrar ${FEMENINO.has(a.lista) ? "otra" : "otro"} ${nombreLista(a.lista)}`))));
    $("#btnOtro").focus();
  }

  return { vista, editar, entrar, olvidar };
}
