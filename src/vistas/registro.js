// Nuevo registro y edición (Registra y Administra). El formulario se arma desde
// esquema/listas.json y aplica sus dependencias: la etapa muestra y exige los campos que pide,
// la probabilidad y los montos anualizado y ponderado se calculan en vivo, el contacto y la
// oportunidad se filtran por la cuenta elegida y el servicio sugiere su tipo de ingreso. Antes de
// guardar pide confirmación; guarda por el flujo RC_Guardar (un solo intento) y entrega un acuse
// con el identificador asignado. Controles de entrada: validación, completitud y autorización por
// rol; de salida: confirmación y acuse (ver la tabla de controles del README). El formulario de
// contactos muestra el aviso de privacidad (requisito R15) y el rol Administra cambia además los
// catálogos de etapas y servicios por el mismo flujo, con su movimiento (requisito R21).
import { h, vaciar, $, $$, capturado, anunciar } from "../dom.js";
import { columnasDeLista } from "../datos.js";
import { compilarFormula } from "../formulas.js";
import { RESERVADAS } from "../flujos.js";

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
  let estado = { lista: "Oportunidades", elemento: null, predeterminados: {}, fase: "formulario", valores: null, acuse: null, error: null };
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
      case "Contactos": return (D().contactos || []).filter(k => !cuenta || k.campos.Cuenta === cuenta).map(k => [k.id, k.campos.Title]);
      case "CatalogoServicios": return [...D().servicios.entries()];
      case "Oportunidades": return D().oportunidades.filter(o => !cuenta || o.campos.Cuenta === cuenta).map(o => [o.id, `${Fm.identificador("Oportunidades", o.id)} · ${o.campos.Title}`]);
      default: return [];
    }
  }

  // Abre el formulario: desde el menú (alta) o desde una ficha (edición o alta con datos previos)
  function editar(lista, elemento = null, predeterminados = {}) {
    estado = { lista, elemento, predeterminados, fase: "formulario", valores: null, acuse: null, error: null };
    ctx.irA("registro");
  }

  function vista() {
    const v = $("#v-registro");
    if (esCatalogo(estado.lista) && !S.permisos.administrar) estado = { lista: "Oportunidades", elemento: null, predeterminados: {}, fase: "formulario", valores: null, acuse: null, error: null };
    const cat = esCatalogo(estado.lista);
    const titulo = estado.elemento ? (cat ? `Editar ${nombreLista(estado.lista)}: ${estado.elemento.campos.Title}` : `Editar ${nombreLista(estado.lista)} ${Fm.identificador(estado.lista, estado.elemento.id)}`) : "Nuevo registro";
    const cab = h("div", { class: "cab-vista" }, h("div", {}, h("h2", { id: "t-registro" }, titulo),
      h("p", { class: "sub" }, "Los campos con asterisco son obligatorios. Se guarda con tu cuenta y queda en el historial de movimientos.")));
    const tipos = estado.elemento && !cat && estado.fase !== "acuse" ? null : h("div", { class: "form-tipos", role: "group", "aria-label": "Qué quieres registrar" }, todas().map(([l, , t]) => h("button", { type: "button", class: "btn", dataset: { tipo: l }, "aria-pressed": String(estado.lista === l), onclick: () => { estado = { lista: l, elemento: null, predeterminados: {}, fase: "formulario", valores: null, acuse: null, error: null }; vista(); } }, t)));
    // Catálogos: se elige el elemento que se cambia o «Nuevo»; el cambio afecta los cálculos de todos
    let selCat = null;
    if (cat && estado.fase === "formulario") {
      const elementos = (S.crudo?.[coleccion[estado.lista]] || []).slice().sort((a, b) => (a.campos.Orden ?? 0) - (b.campos.Orden ?? 0) || String(a.campos.Title).localeCompare(String(b.campos.Title), "es"));
      const sel = h("select", { class: "form-select", id: "selCatalogo" }, h("option", { value: "" }, estado.lista === "CatalogoEtapas" ? "Nueva etapa" : "Nuevo servicio"), elementos.map(e => h("option", { value: String(e.id), selected: estado.elemento?.id === e.id }, e.campos.Title)));
      sel.addEventListener("change", () => { const e = elementos.find(x => String(x.id) === sel.value) || null; estado = { lista: estado.lista, elemento: e, predeterminados: {}, fase: "formulario", valores: null, acuse: null, error: null }; vista(); $("#selCatalogo").focus(); });
      selCat = h("div", { class: "aviso-catalogo", id: "avisoCatalogo" },
        h("label", { class: "fld" }, h("span", {}, "Elemento del catálogo"), sel),
        h("p", {}, "Sólo quien administra el sistema cambia los catálogos. El cambio se aplica a los cálculos de todas las personas (probabilidad, ponderado, plazos y semáforo) y queda en la bitácora con el valor anterior y el nuevo."));
    }
    const zona = h("div", { class: "tarjeta-sc", id: "zonaRegistro" });
    vaciar(v, cab, tipos, selCat, zona);
    if (estado.fase === "acuse") return pintarAcuse(zona);
    if (estado.fase === "confirmar") return pintarConfirmacion(zona);
    pintarFormulario(zona);
  }

  /* ---------- Formulario con dependencias ---------- */
  function pintarFormulario(zona) {
    const lista = estado.lista, el = estado.elemento;
    const cols = columnas(lista);
    const valores = estado.valores || { ...(el ? el.campos : {}), ...estado.predeterminados };
    if (!el && !estado.valores) {
      for (const c of cols) if (valores[c.interno] === undefined && c.predeterminado !== undefined) valores[c.interno] = c.predeterminado;
      for (const c of cols) if (c.tipo === "persona" && valores[c.interno] == null) valores[c.interno] = miIdSitio();
      if (lista === "Actividades" && !valores.Fecha) valores.Fecha = Fm.isoDeDia(S.corte);
    }
    const controles = new Map();
    const tocados = new Set();
    const criterio = h("p", { class: "criterio", id: "formCriterio", hidden: true });
    const calculos = h("div", { class: "calculos", id: "formCalculos", hidden: !["Oportunidades", "Contratos"].includes(lista) });
    const mensajes = h("div", { role: "alert", id: "formMensaje" });
    const avisoCompletar = el?.campos?.CompletarDatos === true ? h("p", { class: "aviso-completar", id: "formCompletar", role: "note" }, h("b", {}, "Completar datos. "), "Este registro vino del libro con datos incompletos: completa lo que exige la etapa y los campos obligatorios; al guardar deja de estar marcado.") : null;
    let revisado = false;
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
        const v = campos[c.interno], vacio = v == null || v === "";
        if (vacio && (c.obligatorio || exigidos.includes(c.interno))) { e[c.interno] = exigidos.includes(c.interno) && !c.obligatorio ? `La etapa «${campos.Etapa}» lo exige.` : "Es obligatorio."; continue; }
        if (vacio) continue;
        if (c.tipo === "numero" && !isFinite(v)) e[c.interno] = "Escribe un número.";
        else if (c.tipo === "numero" && c.minimo != null && v < c.minimo) e[c.interno] = `No puede ser menor que ${c.minimo}.`;
        else if (c.tipo === "numero" && c.maximo != null && v > c.maximo) e[c.interno] = `No puede ser mayor que ${c.maximo}.`;
        else if (c.tipo === "hipervinculo" && !/^https?:\/\/\S+$/i.test(v)) e[c.interno] = "Escribe una dirección que empiece con https://.";
        else if (c.tipo === "texto" && String(v).length > 255) e[c.interno] = "Admite hasta 255 caracteres.";
        else if (validacionColumna(c) && !validacionColumna(c)(campos)) e[c.interno] = c.interno === "Correo" ? "El correo necesita «@»." : "El valor no es válido.";
      }
      return e;
    }

    function actualizar() {
      const campos = leer();
      // Montos en miles
      for (const k of MONTOS) { const e = controles.get(k), m = $(`#m-${k}`); if (e && m) m.textContent = e.value === "" ? "" : `Equivale a ${Fm.milesElemento(Number(e.value))} miles`; }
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
      // Mensajes de validación en vivo (sólo en los campos que la persona ya tocó)
      const e = errores(campos);
      for (const c of cols) {
        const caja = controles.get(c.interno).closest(".campo");
        const m = e[c.interno] && tocados.has(c.interno) ? e[c.interno] : "";
        caja.classList.toggle("invalido", !!m);
        caja.querySelector(".msg").textContent = m;
        controles.get(c.interno).setAttribute("aria-invalid", m ? "true" : "false");
      }
      // Después de revisar, el resumen dice sólo lo que sigue mal; se vacía cuando ya no queda nada
      if (revisado) vaciar(mensajes, resumen(e));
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
    const form = h("form", { id: "formRegistro", novalidate: true, dataset: { lista } },
      lista === "Contactos" ? h("div", { class: "aviso-privacidad", id: "avisoPrivacidad", role: "note" }, AVISO_PRIVACIDAD) : null,
      el ? h("p", { class: "sub" }, `Versión vigente ${el.version}. Al guardar se crea una versión nueva y queda el movimiento en la bitácora.`) : null,
      avisoCompletar, criterio, h("div", { class: "form-rejilla" }, cols.map(control)), h("div", { class: "campo ancho" }, calculos), mensajes,
      estado.error ? h("div", { class: "form-error", id: "errorFlujo", dataset: { estado: estado.error.estado } }, h("b", {}, estado.error.titulo), estado.error.texto, estado.error.accion || null) : null,
      h("div", { class: "form-pie" }, el && !esCatalogo(lista) ? h("button", { type: "button", class: "btn", onclick: () => { const ab = { Cuentas: ctx.abrirCuenta, Contactos: ctx.abrirContacto, Oportunidades: ctx.abrirOportunidad, Contratos: ctx.abrirContrato }[lista]; ctx.irA("registros"); if (ab) ab(el.id); } }, "Cancelar") : null, btnRevisar));
    for (const [k, e] of controles) {
      const ev = e.tagName === "SELECT" || e.type === "checkbox" || e.type === "date" ? "change" : "input";
      // Un campo cuenta como tocado cuando la persona lo cambia; al salir sin cambiarlo no se marca
      e.addEventListener(ev, () => { tocados.add(k); if (k === "Cuenta") alCambiarCuenta(); actualizar(); });
    }
    form.addEventListener("submit", ev => {
      ev.preventDefault();
      for (const c of cols) tocados.add(c.interno);
      revisado = true;
      const { campos, e } = actualizar();
      const lista_e = Object.keys(e);
      if (lista_e.length) {
        controles.get(lista_e[0]).focus();
        return;
      }
      const { ocultos } = lista === "Oportunidades" ? M.camposVisiblesPorEtapa(campos.Etapa) : { ocultos: new Set() };
      for (const k of ocultos) campos[k] = el ? (el.campos[k] == null ? null : null) : null;
      estado.valores = campos; estado.fase = "confirmar"; estado.error = null;
      vista();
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
  function pintarConfirmacion(zona) {
    const lista = estado.lista, el = estado.elemento, cols = columnas(lista);
    const filas = el ? M.diferencias(cols, el.campos, estado.valores).map(d => [d.visible, texto(cols.find(c => c.interno === d.interno), d.antes), texto(cols.find(c => c.interno === d.interno), d.ahora)])
      : cols.filter(c => estado.valores[c.interno] != null && estado.valores[c.interno] !== "").map(c => [c.visible, texto(c, estado.valores[c.interno])]);
    const btn = h("button", { type: "button", class: "btn btn-primary", id: "btnConfirmar" }, "Confirmar y guardar");
    btn.addEventListener("click", () => guardar(btn));
    vaciar(zona, h("div", { id: "confirmacion" },
      h("h3", {}, el ? `Confirma los cambios a ${esCatalogo(lista) ? el.campos.Title : Fm.identificador(lista, el.id)}` : `Confirma el alta ${FEMENINO.has(lista) ? "de la" : "del"} ${nombreLista(lista)}`),
      h("p", { class: "sub" }, el ? `Se cambian ${Fm.plural(filas.length, "campo", "campos")}; el sistema comprueba que nadie haya modificado la versión ${el.version} mientras tanto.` : "Revisa los datos antes de guardar; el identificador se asigna al guardar."),
      filas.length ? h("div", { class: "tbl-wrap" }, h("table", { class: "tabla-compacta", id: "tablaConfirmacion" },
        h("thead", {}, h("tr", {}, h("th", {}, "Campo"), el ? h("th", {}, "Antes") : null, h("th", {}, el ? "Ahora" : "Valor"))),
        h("tbody", {}, filas.map(f => h("tr", {}, f.map(x => h("td", {}, x))))))) : h("p", { class: "form-ok" }, "No hay cambios que guardar."),
      h("div", { class: "form-pie" }, h("button", { type: "button", class: "btn", id: "btnVolverEditar", onclick: () => { estado.fase = "formulario"; vista(); } }, "Volver a editar"), filas.length ? btn : null)));
    btn.focus();
  }

  async function guardar(btn) {
    const lista = estado.lista, el = estado.elemento;
    const campos = el ? Object.fromEntries(M.diferencias(columnas(lista), el.campos, estado.valores).map(d => [d.interno, d.ahora])) : Object.fromEntries(Object.entries(estado.valores).filter(([, v]) => v !== null && v !== ""));
    btn.disabled = true; btn.textContent = "Guardando…";
    try {
      const r = await ctx.flujos.guardar({ lista, elemento: el, campos });
      estado.acuse = { ...r, lista, accion: el ? "Actualización" : "Alta", hora: new Date(), por: S.sesion.nombre };
      estado.fase = "acuse";
      anunciar(`Guardado: ${Fm.identificador(lista, r.id)}, versión ${r.version}.`);
      await ctx.recargar();
      if (S.vista !== "registro") ctx.irA("registro"); else vista();
    } catch (e) {
      const titulo = e.estado === 400 ? "El sistema rechazó el registro. " : e.sinPermiso ? "Acceso denegado. " : e.conflicto ? "Conflicto de versión. " : "No se guardó. ";
      const accion = e.conflicto && el ? h("div", {}, h("button", { type: "button", class: "btn", id: "btnVersionVigente", onclick: async () => { await ctx.recargar(); const fresco = D()[coleccion[lista]].find(x => x.id === el.id); if (fresco) editar(lista, fresco); } }, "Cargar la versión vigente")) : null;
      estado.error = { estado: e.estado ?? "", titulo, texto: ctx.mensajeError(e), accion };
      estado.fase = "formulario";
      vista();
      $("#errorFlujo")?.scrollIntoView({ block: "center" });
    }
  }

  /* ---------- Acuse ---------- */
  function pintarAcuse(zona) {
    const a = estado.acuse;
    const abrir = { Cuentas: ctx.abrirCuenta, Contactos: ctx.abrirContacto, Oportunidades: ctx.abrirOportunidad, Contratos: ctx.abrirContrato }[a.lista];
    vaciar(zona, h("div", { class: "acuse form-ok", id: "acuse", role: "status", dataset: { id: a.id, lista: a.lista, version: a.version } },
      h("h3", {}, esCatalogo(a.lista) ? `Catálogo actualizado: ${nombreLista(a.lista)} ${a.id}` : `Registro guardado: ${Fm.identificador(a.lista, a.id)}`),
      h("dl", {},
        h("dt", {}, "Identificador asignado"), h("dd", { id: "acuseIdentificador" }, Fm.identificador(a.lista, a.id)),
        h("dt", {}, "Lista"), h("dd", {}, a.lista), h("dt", {}, "Operación"), h("dd", {}, a.accion),
        h("dt", {}, "Versión"), h("dd", {}, a.version), h("dt", {}, "Movimiento en la bitácora"), h("dd", { id: "acuseMovimiento" }, a.movimiento || "—"),
        h("dt", {}, "Fecha y hora"), h("dd", {}, Fm.fechaHora(a.hora.toISOString())), h("dt", {}, "Guardado por"), h("dd", {}, a.por)),
      h("div", { class: "form-pie" },
        abrir ? h("button", { type: "button", class: "btn", id: "btnVerFicha", onclick: () => abrir(a.id) }, "Ver la ficha") : null,
        h("button", { type: "button", class: "btn btn-primary", id: "btnOtro", onclick: () => { estado = { lista: a.lista, elemento: null, predeterminados: {}, fase: "formulario", valores: null, acuse: null, error: null }; vista(); } }, esCatalogo(a.lista) ? "Volver al catálogo" : `Registrar ${FEMENINO.has(a.lista) ? "otra" : "otro"} ${nombreLista(a.lista)}`))));
    $("#btnOtro").focus();
  }

  return { vista, editar };
}
