// Captura (Registra y Administra). El formulario se arma desde esquema/listas.json y enseña primero lo que hace falta (src/captura.js): la etapa
// muestra y exige los campos que pide, el servicio propone el nombre y el tipo de ingreso, el contacto y la oportunidad son los de la cuenta, y una
// cuenta o un contacto que falta se agrega sin perder lo escrito. Una actividad pone al día, en el mismo formulario, el próximo paso y la etapa de su
// oportunidad. Antes de guardar pide confirmación; guarda por el flujo RC_Guardar (un solo intento por registro, con la clave de envío que evita
// guardarlo dos veces) y entrega un acuse con el identificador y lo que sigue; lo que se editó desde otra sección regresa a ella.
// Controles de entrada: validación, completitud y autorización por rol; de salida: confirmación y acuse (tabla de controles del README). El formulario
// de contactos muestra el aviso de privacidad (requisito R15) y el rol Administra cambia además los catálogos, con su movimiento (requisito R21).
import { h, vaciar, repintar, $, $$, icono, anunciar, acomodar as colocar, apagar, enfocar, bajoElEncabezado, panelAbierto } from "../dom.js";
import { columnasDeLista } from "../datos.js";
import { RESERVADAS, sinExplicar } from "../flujos.js";
import * as C from "../captura.js";
import { crearCampos } from "./campos.js";

// Clave, cómo se llama uno y cómo se dice que es nuevo
const LISTAS = [["Oportunidades", "Oportunidad", "Nueva oportunidad"], ["Cuentas", "Cuenta", "Nueva cuenta"], ["Contactos", "Contacto", "Nuevo contacto"], ["Actividades", "Actividad", "Nueva actividad"], ["Contratos", "Contrato", "Nuevo contrato"]];
// Sólo Administra: el flujo rechaza a los demás con 403 aunque alguien fuerce la página
const CATALOGOS = [["CatalogoEtapas", "Etapa del catálogo", "Etapas del catálogo"], ["CatalogoServicios", "Servicio del catálogo", "Servicios del catálogo"]];
const FEMENINO = new Set(["Oportunidades", "Cuentas", "Actividades", "CatalogoEtapas"]);
// Los datos están donde los guarda este ambiente: con la API, en su base de datos; con los flujos, en una lista de SharePoint
const avisoPrivacidad = conApi => `Aviso de privacidad. Los datos de este contacto (nombre, puesto, papel en la decisión, correo y teléfono) se usan sólo para la relación comercial de ERA con su cuenta: dar seguimiento a oportunidades, actividades y contratos. Se guardan en ${conApi ? "la base de datos del sistema comercial" : "una lista de SharePoint"} de ERA, los ven sólo quienes registran y administran el sistema comercial (no quienes sólo consultan) y no se comparten fuera de ERA. Captura sólo datos de trabajo; para corregirlos o dejar de usarlos, edita el contacto o marca «Activo» en No.`;

export function crearRegistro(ctx) {
  const { S, M, Fm } = ctx;
  const D = () => S.D;
  const campos = crearCampos(ctx);
  // Lo escrito vive aquí, no en los controles: así sobrevive a cualquier repintado («Actualizar», el tema, fijar el menú, ir a otra sección y
  // volver). Hay un borrador por tipo de alta y uno por elemento que se edita. Sólo está en la memoria de la página: se olvida al guardar,
  // al cancelar o vaciar, al cambiar de persona y al cerrarse la sesión.
  // fase: «formulario», «confirmar», «enviando» o «acuse». clave: la del envío; se crea al llegar a la revisión y se conserva mientras sea
  // el mismo formulario, también después de un error: si aquel envío sí se guardó, la API lo reconoce y no crea otro registro.
  // cambiado: la persona escribió algo. tocados: campos que ya muestran su error. malos: campos con algo escrito que el navegador no entiende
  // («12e», una fecha incompleta): los entrega vacíos, y aquí se recuerdan. previo: lo que se quitó y todavía se puede recuperar.
  // intencion: qué se vino a hacer (src/captura.js); ver: los campos que faltaban al empezar; completo: pidió ver todos. propuesto: el último nombre
  // que puso la página. abierto: «Más datos», si la persona lo abrió o lo cerró. sigue: lo que cambia de la oportunidad de una actividad.
  // conQuien: una actividad que se abrió desde su oportunidad dice de quién es en un renglón, y sólo si se pide cambiarlo enseña los dos campos.
  // regreso: el formulario al que se vuelve con lo que se acaba de agregar. vuelta: la sección desde la que se abrió. fila: los registros por completar,
  // uno detrás de otro. guardada: la actividad ya quedó y falta su oportunidad. otra: qué cambió la otra persona en un conflicto de versión
  const nuevo = (lista, elemento, predeterminados, intencion = null) => ({ lista, elemento, predeterminados: predeterminados || {}, intencion, fase: "formulario", valores: null, clave: null, cambiado: false, tocados: new Set(), malos: new Set(),
    revisado: false, previo: null, acuse: null, error: null, ver: null, completo: false, propuesto: null, abierto: null, sigue: null, conQuien: lista === "Actividades" && !elemento && !C.vacio(predeterminados?.Cuenta) && !C.vacio(predeterminados?.Oportunidad), regreso: null, vuelta: null, fila: null, partes: null, guardada: null, otra: null });
  const borradores = new Map();
  const claveDe = (lista, elemento) => (elemento ? `${lista} ${elemento.id}` : lista);
  function borrador(lista, elemento = null, predeterminados = null, intencion = null) {
    const k = claveDe(lista, elemento), b = borradores.get(k);
    // Se retoma lo escrito, salvo que el elemento ya tenga otra versión o que el alta llegue con datos de una ficha: entonces se empieza
    // con esos datos y lo anterior se puede recuperar. Lo que se está guardando no se toca: se ve ese envío y, al terminar, su acuse
    const sirve = b && (b.fase === "enviando" || (b.cambiado && !predeterminados && b.elemento?.version === elemento?.version));
    if (!sirve) borradores.set(k, { ...nuevo(lista, elemento, predeterminados, intencion), previo: b?.cambiado ? b : null });
    else if (b.fase === "formulario" && b.intencion !== intencion) Object.assign(b, { intencion, ver: null, completo: false }); // lo escrito sigue; cambia lo que se enseña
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
  const deLista = l => [...LISTAS, ...CATALOGOS].find(x => x[0] === l), nombreLista = l => deLista(l)[1].toLowerCase();
  const esCatalogo = l => CATALOGOS.some(x => x[0] === l);
  const coleccion = { Cuentas: "cuentas", Contactos: "contactos", Oportunidades: "oportunidades", Actividades: "actividades", Contratos: "contratos", CatalogoEtapas: "catalogoEtapas", CatalogoServicios: "catalogoServicios" };
  const buscarElemento = (lista, id) => (D()?.[coleccion[lista]] || S.crudo?.[coleccion[lista]] || []).find(x => x.id === id);
  const abrirFicha = lista => ({ Cuentas: ctx.abrirCuenta, Contactos: ctx.abrirContacto, Oportunidades: ctx.abrirOportunidad, Contratos: ctx.abrirContrato }[lista]);
  const tituloSeccion = v => $(`#menu-${v} .casa-menu-texto`)?.textContent || "la lista";


  /* ---------- Entrar al formulario ---------- */
  // Desde una ficha, una lista o el acuse: un alta con datos previos, una edición o una intención. Se recuerda la sección para regresar a ella
  function editar(lista, elemento = null, predeterminados = null, { intencion = null, regreso = null, fila = null } = {}) {
    // La ficha pudo abrirse antes de que terminara un guardado del mismo registro: se edita la versión que ya se leyó
    if (elemento) elemento = buscarElemento(lista, elemento.id) || elemento;
    const propone = C.INTENCIONES[intencion]?.propone?.(), venia = S.vista === "registro" ? estado.vuelta : { vista: S.vista, y: scrollY };
    estado = borrador(lista, elemento, propone ? { ...propone, ...predeterminados } : predeterminados, intencion);
    if (estado.fase !== "enviando") Object.assign(estado, { regreso, fila, vuelta: venia });
    // Siempre desde arriba: abierto desde esta misma sección (por ejemplo, desde el acuse) el título quedaba fuera de la pantalla
    ctx.irA("registro", null, () => { scrollTo(0, 0); alEntrar(); });
  }
  // «Nuevo registro» del menú: un alta del último tipo, con lo que se hubiera dejado escrito; no la edición ni el acuse anteriores
  function entrar() { if (estado.fase !== "enviando") { estado = borrador(estado.lista); estado.vuelta = null; } }
  // Terminar un contrato o marcar un cliente no pide ningún dato: si nada falta, se llega directo a la confirmación
  function alEntrar() { if (estado.fase === "formulario" && ["terminar", "cliente"].includes(estado.intencion) && !estado.previo) $("#formRegistro")?.requestSubmit(); }

  /* ---------- Completar datos, uno detrás de otro ---------- */
  // Sólo los que cumplen los filtros: son los que contó el tablero, desde donde se llega
  const porCompletar = () => C.porCompletar(M.conFiltros(D(), S.filtros), columnas);
  const conEstos = () => (M.hayFiltros(S.filtros) ? " con estos filtros" : "");
  const pendientes = fila => porCompletar().filter(p => !fila.saltados.has(claveDe(p.lista, p.x)));
  const enOrden = fila => { const L = pendientes(fila); return fila.lista ? [...L.filter(p => p.lista === fila.lista), ...L.filter(p => p.lista !== fila.lista)] : L; };
  function completar(lista = null) { siguienteDeFila({ lista, saltados: new Set(), hechos: 0 }, true); }
  // desde: la primera vez se llega desde otra sección; después se queda en el formulario
  function siguienteDeFila(fila, desde = false) {
    const p = enOrden(fila)[0];
    if (p && desde) { editar(p.lista, p.x, null, { intencion: "completar", fila }); return; }
    const vuelta = estado.vuelta;
    if (p) { estado = borrador(p.lista, p.x, null, "completar"); Object.assign(estado, { fila, vuelta }); }
    else { estado = { ...nuevo("Oportunidades", null), fase: "terminada", fila, vuelta }; }
    ctx.fundirPaso("sigue", () => { vista(); scrollTo(0, 0); (p ? $("#t-registro") : $("#btnFinFila"))?.focus({ preventScroll: true }); });
  }

  function vista() {
    const v = $("#v-registro");
    // En otro día no se captura. Lo escrito sigue en la memoria y vuelve con el formulario al regresar a hoy
    if (ctx.enPasado()) { encabezado(false); repintar(v, h("div", { class: "casa-hoja" }, h("h2", { id: "t-registro", class: "casa-oculto" }, "Nuevo registro"), ctx.avisoDeCaptura())); return; }
    if (esCatalogo(estado.lista) && !S.permisos.administrar) estado = borrador("Oportunidades");
    const { lista, elemento: el, fase, fila, regreso, intencion } = estado, cat = esCatalogo(lista), alta = !el && !regreso && !fila, seguimientoDe = alta && estado.conQuien;
    const accion = C.INTENCIONES[intencion]?.titulo || "Editar", quien = el && !cat ? Fm.identificador(lista, el.id) : "";
    const titulo = fila ? (el ? `Completar ${nombreLista(lista)} ${quien}` : "Completar datos") : el ? (cat ? `Editar ${nombreLista(lista)}: ${el.campos.Title}` : `${accion === "Editar" ? `Editar ${nombreLista(lista)}` : `${accion}:`} ${quien}`)
      : regreso ? deLista(lista)[2] : "Nuevo registro";
    // El título va para el lector de pantalla y recibe el foco al pasar de un registro a otro; a la vista, el encabezado dice qué se hace y el marco, con quién
    const cab = [h("h2", { id: "t-registro", tabindex: "-1", class: "casa-oculto" }, titulo), alta || el ? null : h("p", { class: "casa-nota", id: "registroSub" }, regreso ? `Al guardar regresas ${FEMENINO.has(regreso.a.lista) ? "a la" : "al"} ${nombreLista(regreso.a.lista)}, donde ibas.` : textoFila(fila))];
    const conTipos = cat || fase === "acuse" || (alta && !seguimientoDe);
    // Catálogos: se elige el elemento que se cambia o «Nuevo»; el cambio afecta los cálculos de todos
    let selCat = null;
    if (cat && fase === "formulario") {
      const elementos = (S.crudo?.[coleccion[lista]] || []).slice().sort((a, b) => (a.campos.Orden ?? 0) - (b.campos.Orden ?? 0) || String(a.campos.Title).localeCompare(String(b.campos.Title), "es"));
      const sel = h("select", { class: "casa-entrada", id: "selCatalogo", onchange: e => { estado = borrador(lista, elementos.find(x => String(x.id) === e.target.value) || null); ctx.fundirZona(vista); } }, h("option", { value: "" }, lista === "CatalogoEtapas" ? "Nueva etapa" : "Nuevo servicio"), elementos.map(e => h("option", { value: String(e.id), selected: el?.id === e.id }, e.campos.Title)));
      selCat = h("div", { class: "aviso-catalogo", id: "avisoCatalogo" }, h("div", { class: "casa-segmento", role: "group", "aria-label": "Catálogo" }, CATALOGOS.map(([l, , t]) => h("button", { type: "button", id: `cual-${l}`, dataset: { tipo: l }, "aria-pressed": String(l === lista), onclick: () => elegirTipo(l) }, t.replace(" del catálogo", "")))), h("label", { class: "casa-campo" }, h("span", { class: "casa-etiqueta" }, "Elemento del catálogo"), sel),
        h("p", { class: "casa-nota" }, "El cambio se aplica a los cálculos de todas las personas: probabilidad, ponderado, plazos y semáforo."));
    }
    const zona = $("#zonaRegistro") || h("div", { class: "casa-zona", id: "zonaRegistro" });
    const general = fila ? "Completar datos" : el ? (accion === "Editar" ? "Editar registro" : accion) : regreso ? titulo : seguimientoDe && fase !== "acuse" ? "Registrar actividad" : "Nuevo registro";
    // Al completar uno detrás de otro casi nunca se toca lo que mueve el año: ahí importa de quién es y cuántos faltan. Escribir el próximo paso tampoco lo mueve
    if (["formulario", "confirmar", "enviando"].includes(fase) && !cat && !fila && (intencion !== "paso" || estado.completo) && !estado.figura) { estado.valores ??= inicial(estado, columnas(lista)); estado.figura = ctx.anio.formulario(lista, estado.valores, el); }
    const conQuien = estado.figura && el ? [D().cuentaPorId.get(Number(el.campos.Cuenta))?.nombre, quien].filter(Boolean).join(", ") : null;
    vaciar($("#tituloVista"), general, conQuien ? h("small", { id: "subtituloVista" }, conQuien) : null);
    document.title = `${general} · Sistema comercial ERA`;
    encabezado(conTipos);
    repintar(v, marco(estado), h("div", { class: "casa-hoja formulario" }, cab, conTipos ? tiposAngosto() : null, selCat, zona));
    if (fase === "acuse") return pintarAcuse(zona);
    if (fase === "terminada") return pintarFin(zona);
    if (fase !== "formulario") return pintarConfirmacion(zona);
    pintarFormulario(zona);
  }
  /* Qué se registra va junto al título, como las páginas de una misma cosa; donde no cabe, en una lista. Los catálogos son una sola: dentro se elige cuál.
     Antes del título, la sección desde la que se llegó: regresar no descarta lo escrito, que se retoma al volver */
  function elegirTipo(l) {
    if (estado.fase === "enviando") return;
    const vuelta = estado.vuelta;
    estado = borrador(l); estado.vuelta ??= vuelta;
    ctx.fundirZona(vista);
  }
  function encabezado(conTipos) {
    const nav = $("#secciones"), b = $("#regresar"), { lista, fase, vuelta, regreso, fila } = estado, cat = esCatalogo(lista);
    const opciones = [...LISTAS.map(([l, t]) => [l, t, l === lista]), ...(S.permisos.administrar ? [["Catalogos", "Catálogos", cat]] : [])];
    nav.hidden = !conTipos;
    nav.classList.toggle("con-catalogos", S.permisos.administrar);
    repintar(nav, opciones.map(([l, t, actual]) => h("a", { id: `tipo-${l}`, href: "#vista=registro", dataset: { tipo: l }, "aria-current": actual ? "page" : null, "aria-disabled": fase === "enviando" ? "true" : null, onclick: e => { e.preventDefault(); elegirTipo(l === "Catalogos" ? CATALOGOS[0][0] : l); } }, t)));
    const a = regreso ? deLista(regreso.a.lista)[2] : vuelta ? tituloSeccion(vuelta.vista) : null, volver = () => (regreso ? cancelar(estado) : regresarA(estado));
    b.hidden = !a || ctx.enPasado() || fase === "enviando";
    repintar(b, icono("atras", "casa-icono"), h("span", { class: "casa-regresar-texto" }, a || ""));
    b.setAttribute("aria-label", `Volver a ${a || ""}`);
    b.onclick = e => { e.preventDefault(); if (fila && !estado.cambiado) borradores.delete(claveDe(lista, estado.elemento)); volver(); };
  }
  const tiposAngosto = () => h("label", { class: "casa-campo form-tipo" }, h("span", { class: "casa-etiqueta" }, "Qué quieres registrar"),
    h("select", { class: "casa-entrada", id: "selTipo", disabled: estado.fase === "enviando", onchange: e => elegirTipo(e.target.value) }, [...LISTAS, ...(S.permisos.administrar ? CATALOGOS : [])].map(([l, uno]) => h("option", { value: l, selected: l === estado.lista }, uno))));
  // De quién es lo que se edita, o la oportunidad a la que se le da seguimiento: su cuenta en grande y debajo lo que la distingue. En un alta todavía no se sabe
  // De lo que se vende y de lo firmado se ve además qué mueve en el año: la figura toma ese lugar y con quién se dice junto al título
  function marco(este) {
    if (este.figura) return este.figura.nodo;
    const { lista, elemento: el, fila, fase } = este, de = el && !esCatalogo(lista) ? lista : este.conQuien ? "Oportunidades" : null, x = de && (el || buscarElemento("Oportunidades", Number((este.valores || este.predeterminados).Oportunidad)));
    if (!x || ["acuse", "terminada"].includes(fase)) return null;
    const c = x.campos, nombre = de === "Cuentas" ? c.Title : D().cuentaPorId.get(Number(c.Cuenta))?.nombre || c.Title, dice = de === "Cuentas" ? [c.TipoCuenta, c.Pais, c.Relacion] : [c.Title, de === "Oportunidades" ? c.Etapa : null];
    const otra = !el && fase === "formulario" && !este.guardada ? h("button", { type: "button", class: "casa-num", id: "btnCambiarQuien", onclick: () => { este.conQuien = false; ctx.fundirZona(() => { vista(); $("#b-Cuenta, #f-Cuenta").focus(); }); } }, "Elegir otra") : null;
    const ficha = fila && abrirFicha(lista) ? h("button", { type: "button", class: "casa-num", onclick: () => abrirFicha(lista)(el.id) }, "Ver la ficha") : null;
    return ctx.respuesta({ frase: nombre, apoyo: h("span", { id: "deQuien" }, `${[Fm.identificador(de, x.id), ...dice].filter(Boolean).join(", ")}. `, otra || ficha), lado: fila ? h("p", { class: "casa-apoyo fila-de", id: "registroSub" }, textoFila(fila)) : null });
  }
  function textoFila(fila) {
    const L = porCompletar(), n = L.length, por = C.LISTAS_POR_COMPLETAR.map(l => [l, L.filter(p => p.lista === l).length]).filter(([, k]) => k);
    if (!n) return `Ya no queda ninguno${conEstos()}.`;
    const nombres = { Oportunidades: ["oportunidad", "oportunidades"], Cuentas: ["cuenta", "cuentas"], Contratos: ["contrato", "contratos"], Actividades: ["actividad", "actividades"], Contactos: ["contacto", "contactos"] };
    return `${n === 1 ? "Queda 1" : `Quedan ${Fm.numero(n)}`}${conEstos()}: ${Fm.listaY(por.map(([l, k]) => Fm.plural(k, ...nombres[l])))}.${fila.hechos ? ` ${fila.hechos === 1 ? "Llevas 1" : `Llevas ${Fm.numero(fila.hechos)}`}.` : ""}`;
  }

  /* ---------- Formulario con dependencias ---------- */
  // Con qué empieza: lo del registro o, en un alta, lo que se sabe sin preguntar. La primera etapa del catálogo, porque ahí empieza una
  // oportunidad; la persona que captura; hoy; y, si la cuenta ya se sabe, con quién se habla y su única oportunidad abierta
  function inicial(este, cols) {
    const { lista, elemento: el } = este, v = { ...(el ? el.campos : {}), ...este.predeterminados };
    if (el) return v;
    for (const c of cols) {
      if (v[c.interno] === undefined && c.predeterminado !== undefined) v[c.interno] = c.predeterminado;
      if (c.tipo === "persona" && v[c.interno] == null) v[c.interno] = ctx.miId();
    }
    if (lista === "Actividades" && !v.Fecha) v.Fecha = Fm.isoDeDia(S.corte);
    if (lista === "Oportunidades") v.Etapa ??= D().etapas.find(e => e.EsAbierta)?.Etapa ?? null;
    if (v.Cuenta != null) proponerDeCuenta(lista, v);
    return v;
  }
  function proponerDeCuenta(lista, v) {
    if (lista === "Actividades" && v.Oportunidad == null) { const abiertas = D().oportunidades.filter(o => o.abierta && o.campos.Cuenta === v.Cuenta); if (abiertas.length === 1) v.Oportunidad = abiertas[0].id; }
    const k = { Actividades: "Contacto", Oportunidades: "ContactoPrincipal" }[lista];
    if (k && v[k] == null) v[k] = C.contactoProbable(D(), v);
  }

  function pintarFormulario(zona) {
    const este = estado, { lista, elemento: el, regreso, fila } = este, cols = columnas(lista), de = C.INTENCIONES[este.intencion], limitado = !!de && !este.completo;
    const valores = este.valores ??= inicial(este, cols), partes = C.acomodar(lista, cols);
    if (limitado) este.ver ??= new Set(C.faltantes(lista, cols, valores));
    const ademas = (limitado && de.pide) || [];
    const exige = v => (lista === "Oportunidades" ? M.camposExigidosPorEtapa(v.Etapa) : []), ocultos = v => (lista === "Oportunidades" ? M.camposVisiblesPorEtapa(v.Etapa).ocultos : new Set());
    const seVe = (k, v, e) => !ocultos(v).has(k) && !(este.conQuien && ["Cuenta", "Oportunidad"].includes(k)) && (!limitado || este.ver.has(k) || de.campos(v).includes(k) || (este.revisado && !!e[k]));
    // Lo que falta en la lista se agrega sin perder lo escrito: al guardarlo se regresa aquí, con eso ya elegido
    const agregarCuenta = { texto: escrito => (escrito ? `Agregar «${escrito}» como cuenta nueva` : "Agregar una cuenta nueva"), hacer: escrito => agregar("Cuentas", "Cuenta", escrito ? { Title: escrito } : {}) };
    function agregar(otra, campo, con) { este.valores = juego.leer(); editar(otra, null, con, { regreso: { a: este, campo } }); }
    const alCambiar = (k, e) => {
      este.tocados.add(k); este.cambiado = true; este.previo = null;
      if (k === "Cuenta") alCambiarCuenta();
      actualizar();
    };
    const juego = campos.armar({ cols, valores, malos: este.malos, tocados: este.tocados, alCambiar, agregar: { Cuenta: agregarCuenta }, antes: el?.campos });
    const criterio = h("p", { class: "casa-ayuda criterio", id: "formCriterio", hidden: true });
    const calculos = h("div", { class: "calculos", id: "formCalculos", hidden: true });
    const mensajes = h("div", { role: "alert", id: "formMensaje" });
    // Cada caja en su lugar; dos que se leen juntas, en un renglón. Lo que pide la etapa va debajo de ella
    const enLugar = L => L.flatMap(c => {
      const par = C.PARES.find(p => p.includes(c.interno) && p.every(k => L.some(x => x.interno === k)));
      if (par) return par[0] === c.interno ? [h("div", { class: `form-par${par[1] === "Moneda" ? " importe" : ""}` }, par.map(k => juego.cajas.get(k)))] : [];
      return c.interno === "Etapa" ? [juego.cajas.get("Etapa"), criterio] : [juego.cajas.get(c.interno)];
    });
    const mas = partes.despues.length ? h("details", { class: `desplegado form-mas${limitado ? " plano" : ""}`, id: "formMas" }, h("summary", { onclick: () => { este.abierto = !mas.open; } }, h("span", {}, "Más datos"), h("small", {}, partes.nombre)), h("div", { class: "form-grupos" }, enLugar(partes.despues))) : null;
    const conValor = partes.despues.some(c => !C.vacio(este.predeterminados[c.interno]) && este.predeterminados[c.interno] !== c.predeterminado);
    const seguimiento = h("div", { class: "form-sigue", id: "seguimiento", hidden: true });
    let sigue = null; // el segundo juego de campos: lo que cambia de la oportunidad
    // Una pregunta por columna. En una actividad la última es lo que sigue con su oportunidad; en lo que se vende, los cálculos van con el importe
    const grupos = partes.grupos.map(([pregunta, L], i, G) => h("section", { class: `form-grupo${G.length > 1 ? "" : " solo"}`, "aria-label": pregunta || null }, pregunta ? h("h3", {}, pregunta) : null, enLugar(L), i === 1 && ["Oportunidades", "Contratos"].includes(lista) ? calculos : null, lista === "Actividades" && i === G.length - 1 ? seguimiento : null));

    function alCambiarCuenta() {
      const v = juego.leer();
      for (const c of cols.filter(x => x.tipo === "busqueda" && ["Contactos", "Oportunidades"].includes(x.lista_origen))) juego.ofrecer(c.interno, v, null);
      if (el) return;
      for (const k of ["Contacto", "ContactoPrincipal", "Oportunidad", "OportunidadOrigen"]) if (k in v) v[k] = null;
      proponerDeCuenta(lista, v);
      for (const k of ["Contacto", "ContactoPrincipal", "Oportunidad"]) if (juego.controles.has(k)) juego.poner(k, v[k]);
    }
    // Una cuenta sin contactos no era salida: el campo es obligatorio y su lista venía vacía
    function notasDeContacto(v) {
      const k = juego.controles.has("Contacto") ? "Contacto" : juego.controles.has("ContactoPrincipal") ? "ContactoPrincipal" : null;
      if (!k || v.Cuenta == null) { if (k) juego.nota(k); return; }
      const n = juego.controles.get(k).options.length - 1;
      juego.nota(k, n ? null : "Esta cuenta todavía no tiene contactos. ", h("button", { type: "button", class: "casa-liga", id: "btnAgregarContacto", onclick: () => agregar("Contactos", k, { Cuenta: v.Cuenta }) }, n ? "Agregar otro contacto" : "Agregar un contacto"));
    }
    // Avisos para no registrar dos veces lo mismo; no impiden guardar
    function notasDeRepetidos(v) {
      if (el) return;
      if (lista === "Oportunidades") {
        const o = C.mismaOportunidad(D().oportunidades, v);
        juego.nota("Servicio", o && ["Esta cuenta ya tiene una abierta con este servicio: ", h("button", { type: "button", class: "casa-liga", id: "btnMisma", onclick: () => ctx.abrirOportunidad(o.id) }, `${Fm.identificador("Oportunidades", o.id)}, en ${o.etapa}`)]);
      } else if (lista === "Cuentas") {
        const L = C.cuentasParecidas(D().cuentas, v.Title);
        juego.nota("Title", L.length ? ["Ya hay ", ...L.flatMap((c, i) => [i ? (i === L.length - 1 ? " y " : ", ") : "", h("button", { type: "button", class: "casa-liga", dataset: { parecida: c.id }, onclick: () => (regreso ? volverCon(este, c.id) : ctx.abrirCuenta(c.id)) }, c.nombre)]), regreso ? ". Elígela si es la misma." : ". ¿Es la misma?"] : null);
      }
    }

    // Lo que sigue con la oportunidad de esta actividad: el próximo paso, su fecha y la etapa, con lo que hoy dicen
    function pintarSeguimiento(v) {
      const op = lista === "Actividades" && !el && v.Oportunidad != null ? D().oportunidades.find(o => o.id === Number(v.Oportunidad) && o.abierta) : null;
      const caja = juego.cajas.get("SiguientePasoAcordado"); if (caja) caja.hidden = !!op;
      seguimiento.hidden = !op;
      if (!op) { sigue = null; este.sigue = null; vaciar(seguimiento); return; }
      if (sigue?.op === op && este.sigue) return;
      const colsOp = columnas("Oportunidades").filter(c => C.SEGUIMIENTO.includes(c.interno)), s = este.sigue = este.sigue?.id === op.id ? este.sigue : { id: op.id, elemento: op, valores: Object.fromEntries(C.SEGUIMIENTO.map(k => [k, op.campos[k] ?? null])), tocados: new Set(), malos: new Set(), clave: null };
      const j = campos.armar({ cols: C.SEGUIMIENTO.map(k => colsOp.find(c => c.interno === k)), valores: s.valores, malos: s.malos, tocados: s.tocados, alCambiar: k => { s.tocados.add(k); este.cambiado = true; actualizar(); } });
      sigue = Object.assign(j, { op, s });
      vaciar(seguimiento, h("p", { class: "casa-nota" }, `Es lo que ${Fm.identificador("Oportunidades", op.id)} dice hoy. Déjalo igual si nada cambió.`), j.cols.map(c => j.cajas.get(c.interno)));
    }

    const resumen = (e, e2) => {
      const nombres = [...ordenados(e).map(k => cols.find(c => c.interno === k).visible), ...Object.keys(e2).map(k => sigue.cols.find(c => c.interno === k).visible)];
      return nombres.length ? h("div", { class: "casa-aviso casa-aviso--mal", id: "resumenErrores" }, h("b", {}, `Revisa ${Fm.plural(nombres.length, "campo", "campos")}: `), Fm.listaY(nombres), ".") : null;
    };
    const ordenados = e => [...partes.primero, ...partes.despues].map(c => c.interno).filter(k => e[k]);

    function actualizar() {
      const v = juego.leer();
      for (const [k, x] of juego.controles) if (x.validity.badInput) este.malos.add(k);
      // El servicio propone el nombre y el tipo de ingreso; lo que la persona ya escribió no se toca
      const nombre = el ? null : C.tituloSugerido(lista, v, D()), tipo = v.Servicio != null ? D().tipoServicio.get(Number(v.Servicio)) : null, sugTipo = $("#sugerenciaTipo", form), sugNombre = $("#sugerenciaTitulo", form);
      if (nombre !== este.propuesto && (C.vacio(v.Title) || v.Title === este.propuesto)) { if (nombre || v.Title) juego.poner("Title", v.Title = nombre); este.propuesto = nombre; }
      if (sugNombre) sugNombre.textContent = nombre && v.Title === nombre ? "Es el nombre del servicio; cámbialo si te sirve otro." : "";
      if (sugTipo) {
        sugTipo.textContent = tipo ? `Sugerido por el servicio: ${tipo}` : "";
        if (tipo && !v.TipoIngreso && !este.tocados.has("TipoIngreso")) { juego.poner("TipoIngreso", v.TipoIngreso = tipo); sugTipo.textContent = `Sugerido por el servicio: ${tipo} (puedes cambiarlo)`; }
      }
      pintarSeguimiento(v);
      este.valores = v;
      const e = campos.errores({ lista, cols, malos: este.malos, campos: v, exige: exige(v), ademas, ocultos: ocultos(v) }), pide = new Set(exige(v));
      for (const c of cols) {
        const caja = juego.cajas.get(c.interno);
        caja.hidden = !seVe(c.interno, v, e) || (c.interno === "SiguientePasoAcordado" && !!sigue);
          juego.exigir(c.interno, c.obligatorio || pide.has(c.interno) || ademas.includes(c.interno));
      }
      if (lista === "Oportunidades") {
        // El próximo paso y su fecha los pide toda etapa abierta y están a la vista: se dice lo demás, que es lo que deja de ser opcional
        const info = M.etapaInfo(D().etapas, v.Etapa), nombres = [...pide].filter(k => !["ProximoPaso", "FechaProximoPaso"].includes(k)).map(k => (cols.find(c => c.interno === k)?.visible.toLowerCase() || k).replace(/\bera\b/g, "ERA")); // en minúsculas para la frase, salvo el nombre propio «ERA»
        criterio.textContent = v.Etapa ? `${info?.Probabilidad != null && info.EsAbierta ? `${Fm.porcentaje(info.Probabilidad)} de probabilidad. ` : ""}${nombres.length ? `Pide ${Fm.listaY(nombres)}.` : ""}` : "";
        criterio.hidden = !criterio.textContent || juego.cajas.get("Etapa").hidden;
      }
      // Una pregunta sin nada que contestar no se ve: al cambiar una sola cosa quedan sólo las suyas
      for (const g of grupos) g.hidden = !!este.guardada && !g.contains(seguimiento) || ![...g.querySelectorAll(".campo")].some(x => !x.hidden);
      if (mas) {
        const dentro = partes.despues.map(c => c.interno), abrir = dentro.some(k => pide.has(k) || (este.revisado && e[k]));
        mas.hidden = dentro.every(k => juego.cajas.get(k).hidden);
        mas.open = abrir || limitado || (este.abierto ?? (!!el || conValor));
      }
      pintarCalculos(v);
      notasDeContacto(v); notasDeRepetidos(v); notaDeOtra();
      juego.decir(e, v);
      este.figura?.mover(v);
      const e2 = actualizarSeguimiento(v);
      // Al editar un registro, «Cancelar» ya descarta los cambios
      btnVaciar.hidden = !(este.previo || (este.cambiado && !conCancelar));
      btnVaciar.textContent = este.cambiado ? "Vaciar el formulario" : "Recuperar lo escrito";
      // Después de revisar, el resumen dice sólo lo que sigue mal; se vacía cuando ya no queda nada
      if (este.revisado) vaciar(mensajes, resumen(e, e2));
      return { v, e, e2 };
    }
    function actualizarSeguimiento(v) {
      if (!sigue) return {};
      const s = sigue.s, x = sigue.leer(), ver = C.verEnSeguimiento(sigue.op.campos, x), oc = M.camposVisiblesPorEtapa(x.Etapa).ocultos, pide = M.camposExigidosPorEtapa(x.Etapa), antes = sigue.op.campos;
      for (const [k, c] of sigue.controles) if (c.validity.badInput) s.malos.add(k);
      s.valores = x;
      const cambio = C.SEGUIMIENTO.some(k => !oc.has(k) && String(x[k] ?? "") !== String(antes[k] ?? "")), e = campos.errores({ lista: "Oportunidades", cols: sigue.cols, malos: s.malos, campos: x, exige: cambio ? pide : [], ocultos: oc });
      for (const c of sigue.cols) { const caja = sigue.cajas.get(c.interno); caja.hidden = !ver.includes(c.interno); sigue.exigir(c.interno, cambio && pide.includes(c.interno)); }
      sigue.decir(e, x);
      // Lo que se acordó en la actividad es el paso que sigue: se escribe una vez
      este.valores = { ...v, SiguientePasoAcordado: !oc.has("ProximoPaso") && x.ProximoPaso !== (antes.ProximoPaso ?? null) ? x.ProximoPaso : null };
      return e;
    }
    // Cálculos en vivo con las reglas del modelo, en cuanto hay con qué
    function pintarCalculos(v) {
      const op = lista === "Oportunidades", anual = ["Oportunidades", "Contratos"].includes(lista) ? M.anualizado(v.TipoIngreso, v[op ? "HonorarioEsperado" : "Honorario"]) : null;
      calculos.hidden = !!este.figura || anual == null || (limitado && !["HonorarioEsperado", "Honorario"].some(k => juego.cajas.has(k) && !juego.cajas.get(k).hidden));
      if (calculos.hidden) return;
      const info = op ? M.etapaInfo(D().etapas, v.Etapa) : null, pond = op ? M.ponderado(v, D().etapas) : null, dato = (t, id, x) => h("div", {}, h("span", {}, t), h("b", { id }, x));
      vaciar(calculos, op ? dato("Probabilidad de la etapa", "calcProbabilidad", info?.Probabilidad != null ? Fm.porcentaje(info.Probabilidad) : "Sin dato") : null, dato("Honorario anualizado", "calcAnualizado", `${Fm.milesElemento(anual)} miles`),
        op ? dato("Honorario ponderado", "calcPonderado", pond != null ? `${Fm.milesElemento(pond)} miles` : "Sin dato") : null);
    }
    // En un conflicto de versión: qué escribió la otra persona donde las dos cambiaron lo mismo
    function notaDeOtra() { for (const o of este.otra || []) if (o.choca && juego.cajas.has(o.interno)) juego.nota(o.interno, `La otra persona puso: ${campos.texto(cols.find(c => c.interno === o.interno), o.valor)}.`); }

    const conCancelar = (!!el && !esCatalogo(lista)) || !!regreso;
    const nada = limitado && este.intencion === "completar" && !este.ver.size;
    const btnRevisar = h("button", { type: "submit", class: "casa-boton casa-boton--accion", id: "btnRevisar" }, nada ? "Quitar la marca" : "Revisar y guardar");
    // Al pasar al siguiente registro de la fila, este botón queda donde estaba «Confirmar y guardar»: el segundo clic de un doble clic no lo pulsa
    if (fila && este.desdeFila == null) { este.desdeFila = performance.now(); apagar(btnRevisar, true); setTimeout(apagar, 600, btnRevisar, false); }
    // Sólo aparece si hay algo escrito; después de vaciar, el mismo botón lo devuelve
    const btnVaciar = h("button", { type: "button", class: "casa-boton casa-boton--llano", id: "btnVaciar", hidden: true, onclick: () => {
      const vaciando = este.cambiado, k = claveDe(lista, el), sigueSiendo = { regreso, vuelta: este.vuelta, fila };
      borradores.set(k, vaciando ? { ...nuevo(lista, el, este.predeterminados, este.intencion), ...sigueSiendo, previo: este } : este.previo);
      estado = borradores.get(k);
      ctx.fundirZona(() => { vista(); $("#btnVaciar").focus({ preventScroll: true }); });
      anunciar(vaciando ? "Se quitó lo escrito. Puedes recuperarlo con el mismo botón." : "Se recuperó lo escrito.");
    } });
    const btnCancelar = fila ? h("button", { type: "button", class: "casa-boton", id: "btnSaltar", onclick: () => { fila.saltados.add(claveDe(lista, el)); siguienteDeFila(fila); } }, "Dejarlo para después")
      : conCancelar ? h("button", { type: "button", class: "casa-boton", id: "btnCancelar", onclick: () => cancelar(este) }, regreso ? "Volver sin guardar" : "Cancelar") : null;
    const form = h("form", { id: "formRegistro", novalidate: true, dataset: { lista, version: el?.version, intencion: este.intencion } },
      lista === "Contactos" ? h("div", { class: "casa-aviso", id: "avisoPrivacidad", role: "note" }, avisoPrivacidad(S.config.api?.usar)) : null,
      este.guardada ? h("p", { class: "casa-aviso casa-aviso--bien", id: "yaGuardada", role: "note" }, `La actividad ${Fm.identificador("Actividades", este.guardada.id)} ya quedó guardada. Falta poner al día ${Fm.identificador("Oportunidades", este.sigue.id)}.`) : null,
      este.otra?.length ? h("p", { class: "casa-aviso casa-aviso--ojo", id: "otraPersona", role: "note" }, `Mientras editabas, otra persona cambió ${Fm.listaY(este.otra.map(o => cols.find(c => c.interno === o.interno)?.visible.toLowerCase()).filter(Boolean))}. Lo que tú escribiste sigue aquí; revísalo y guarda.`) : null,
      el?.campos?.CompletarDatos === true && !nada ? h("p", { class: "casa-aviso casa-aviso--ojo", id: "formCompletar", role: "note" }, fila ? `Falta ${Fm.listaY([...este.ver].map(k => cols.find(c => c.interno === k).visible.toLowerCase()))}.` : ["Este registro vino del libro con datos incompletos. ", h("b", {}, C.faltantes(lista, cols, el.campos).length ? `Falta ${Fm.listaY(C.faltantes(lista, cols, el.campos).map(k => cols.find(c => c.interno === k).visible.toLowerCase()))}.` : "Ya no le falta nada: al guardarlo se quita la marca.")]) : null,
      nada ? h("p", { class: "form-nada", id: "nadaFalta" }, "Ya tiene todo lo obligatorio. Si está bien, quita la marca «Completar datos».") : null,
      nada ? h("dl", { class: "casa-ficha", id: "loQueTiene" }, cols.filter(c => !C.vacio(el.campos[c.interno]) && el.campos[c.interno] !== false && c.interno !== "Title").map(c => [h("dt", {}, c.visible), h("dd", {}, campos.texto(c, el.campos[c.interno]))])) : null,
      h("div", { class: "form-grupos", id: "formPrimero" }, grupos), mas, mensajes,
      este.error ? h("div", { class: "casa-aviso casa-aviso--mal", id: "errorFlujo", dataset: { estado: este.error.estado } }, h("b", {}, este.error.titulo), este.error.texto, este.error.accion || null) : null,
      limitado && el ? h("p", { class: "form-todo" }, h("button", { type: "button", class: "casa-liga", id: "btnVerTodo", onclick: () => { este.valores = juego.leer(); este.completo = true; ctx.fundirZona(vista); } }, "Editar todos los datos")) : null,
      h("div", { class: "casa-acciones" }, btnRevisar, btnCancelar, btnVaciar));
    form.addEventListener("submit", ev => {
      ev.preventDefault();
      if (btnRevisar.ariaDisabled === "true") return;
      for (const c of cols) este.tocados.add(c.interno);
      if (sigue) for (const c of sigue.cols) sigue.s.tocados.add(c.interno);
      este.revisado = true;
      const { e, e2 } = actualizar(), malos = este.guardada ? [] : ordenados(e);
      if (malos.length || Object.keys(e2).length) {
        if (malos.length) { if (partes.despues.some(c => c.interno === malos[0])) mas.open = true; juego.enfocar(malos[0]); } else sigue.enfocar(sigue.cols.find(c => e2[c.interno]).interno);
        return;
      }
      if (lista === "Oportunidades") este.valores = C.sinLoQueNoUsa(este.valores);
      Object.assign(este, { fase: "confirmar", desde: null, error: null });
      este.clave ??= crypto.randomUUID();
      if (este.sigue) este.sigue.clave ??= crypto.randomUUID();
      este.partes = armarPartes(este);
      // Lo que se confirma se lee desde su primer dato: la figura ya se vio y queda arriba
      ctx.fundirPaso("sigue", () => { vista(); bajoElEncabezado(() => $("#v-registro > .casa-hoja")); });
    });
    if (nada) $("#formPrimero", form).hidden = true;
    vaciar(zona, form);
    if (mas && este.guardada) mas.remove();
    actualizar();
    // El motivo ya está a la vista: su aviso sobra
    if (este.error && presente(este)) ctx.retirarAviso(este);
  }

  // «Cancelar»: a la ficha que se estaba viendo, en su sección; o al formulario que esperaba lo que se iba a agregar
  function cancelar(este) {
    const { lista, elemento: el, regreso, vuelta } = este;
    borradores.delete(claveDe(lista, el));
    if (regreso) { estado = regreso.a; ctx.fundirPaso("regresa", () => { vista(); enfocar($(`#b-${regreso.campo}, #f-${regreso.campo}`)); }); return; }
    estado = borrador(lista);
    ctx.fundir(() => { ctx.irA(vuelta?.vista || "registros", null, () => scrollTo(0, vuelta?.y || 0)); abrirFicha(lista)?.(el.id); });
  }
  // A la sección desde la que se llegó, a la misma altura
  const regresarA = este => ctx.irA(este.vuelta?.vista || "tablero", null, () => scrollTo(0, este.vuelta?.y || 0));
  const regresar = este => { estado = borrador("Oportunidades"); ctx.irA(este.vuelta?.vista || "tablero", null, () => scrollTo(0, este.vuelta?.y || 0)); };
  // Con lo que se agregó, o con una cuenta que ya estaba, de regreso al formulario que lo esperaba
  function volverCon(este, id) {
    const { a, campo } = este.regreso, v = { ...a.valores, [campo]: id };
    borradores.delete(claveDe(este.lista, este.elemento));
    if (campo === "Cuenta") { for (const k of ["Contacto", "ContactoPrincipal", "Oportunidad", "OportunidadOrigen"]) if (k in v) v[k] = null; proponerDeCuenta(a.lista, v); }
    Object.assign(a, { valores: v, cambiado: true }); a.malos.delete(campo); a.tocados.add(campo);
    estado = a;
    ctx.fundirPaso("regresa", () => { vista(); const vacios = $$("#formRegistro .campo:not([hidden])").find(d => d.querySelector('[aria-required="true"]') && !d.querySelector("select, input:not([role=combobox]), textarea")?.value); enfocar(vacios?.querySelector(".buscador-entrada, select, input, textarea") || $("#btnRevisar")); });
  }

  /* ---------- Confirmación antes de guardar ---------- */
  // Lo que se va a escribir: el registro y, si algo cambió, la oportunidad de la actividad. Cada parte es un envío con su clave
  function armarPartes(este) {
    const { lista, elemento: el, valores, sigue, guardada } = este, cols = columnas(lista), L = [];
    if (!guardada) {
      const cambios = el ? M.diferencias(cols, el.campos, valores) : cols.filter(c => !C.vacio(valores[c.interno]) && valores[c.interno] !== false).map(c => ({ interno: c.interno, visible: c.visible, ahora: valores[c.interno] }));
      // Quitar la marca «Completar datos» sin cambiar nada: el flujo la quita en toda escritura, así que se manda sin campos. Con el nombre que ya tenía,
      // el movimiento decía un cambio de nombre que nadie hizo
      const marca = !!el && !cambios.length && el.campos.CompletarDatos === true;
      L.push({ lista, elemento: el, clave: este.clave, cambios, marca, campos: el ? Object.fromEntries(cambios.map(d => [d.interno, d.ahora])) : Object.fromEntries(Object.entries(valores).filter(([, v]) => v !== null && v !== "")) });
    }
    if (sigue) {
      const op = buscarElemento("Oportunidades", sigue.id) || sigue.elemento, cambios = M.diferencias(columnas("Oportunidades").filter(c => C.SEGUIMIENTO.includes(c.interno)), op.campos, C.sinLoQueNoUsa({ ...op.campos, ...sigue.valores }));
      if (cambios.length) L.push({ lista: "Oportunidades", elemento: op, clave: sigue.clave, cambios, campos: Object.fromEntries(cambios.map(d => [d.interno, d.ahora])) });
    }
    return L;
  }
  // Cambiar una etapa mueve las cifras de todas las personas: se dice cuánto antes de guardar
  function avisoEfecto(el, valores) {
    const { abiertas: n, cifras } = M.efectoEtapa(S.crudo, el.id, valores, { corte: D().corte, moneda: D().moneda, semaforo: D().umbrales });
    if (!cifras.length) return h("p", { class: "casa-nota", id: "sinEfecto" }, "Las cifras del tablero no cambian.");
    const cuantas = Math.abs(n), dicho = n < 0 ? `${Fm.plural(cuantas, "oportunidad dejará", "oportunidades dejarán")} de contarse como ${cuantas === 1 ? "abierta" : "abiertas"}.`
      : n > 0 ? `${Fm.plural(cuantas, "oportunidad más se contará", "oportunidades más se contarán")} como ${cuantas === 1 ? "abierta" : "abiertas"}.` : "Este cambio mueve el pipeline ponderado.";
    const valor = (c, v) => (c.clave === "abiertas" ? Fm.numero(v) : `${Fm.milesElemento(v)} ${c.unidad}`);
    return h("div", { class: "casa-aviso casa-aviso--ojo efecto", id: "avisoEfecto" }, h("b", {}, dicho), h("p", {}, "El tablero cambia para todas las personas en cuanto guardes."),
      h("table", { class: "casa-tabla compacta", id: "tablaEfecto" }, h("thead", {}, h("tr", {}, h("th", {}, "En el tablero"), h("th", { class: "casa-n" }, "Antes"), h("th", { class: "casa-n" }, "Ahora"))),
        h("tbody", {}, cifras.map(c => h("tr", {}, h("td", {}, c.titulo), h("td", { class: "casa-n" }, valor(c, c.antes)), h("td", { class: "casa-n" }, valor(c, c.ahora)))))));
  }
  function tablaDeCambios(p, id) {
    const cols = columnas(p.lista), col = k => cols.find(c => c.interno === k), con = !!p.elemento;
    return h("div", { class: "casa-tabla-caja" }, h("table", { class: "casa-tabla compacta", id }, h("thead", {}, h("tr", {}, h("th", {}, "Dato"), con ? h("th", {}, "Antes") : null, h("th", {}, con ? "Ahora" : "Valor"))),
      h("tbody", {}, p.cambios.map(d => h("tr", {}, h("td", {}, d.visible), con ? h("td", {}, campos.texto(col(d.interno), d.antes)) : null, h("td", {}, campos.texto(col(d.interno), d.ahora)))))));
  }
  function pintarConfirmacion(zona) {
    const { lista, elemento: el, partes } = estado, enviando = estado.fase === "enviando", [una, otra] = partes, hay = partes.some(p => p.cambios.length || p.marca);
    const de = p => (esCatalogo(p.lista) ? p.elemento.campos.Title : Fm.identificador(p.lista, p.elemento.id));
    // Este botón queda donde estaba «Revisar y guardar» y el foco le llega solo: con un doble clic, o con Entrar sostenida o pulsada dos veces, se
    // guardaba sin ver la confirmación. Los primeros 600 milisegundos está apagado, para el ratón y para el teclado, y nunca responde a la tecla
    // repetida. Apagado sigue recibiendo el clic, sin hacer nada, para no perder el foco
    estado.desde ??= performance.now();
    const espera = enviando ? 0 : estado.desde + 600 - performance.now();
    const efecto = el && lista === "CatalogoEtapas" && hay ? avisoEfecto(el, estado.valores) : null;
    const btn = h("button", { type: "button", class: "casa-boton casa-boton--accion", id: "btnConfirmar", disabled: enviando, "aria-describedby": efecto?.id || null,
      onkeydown: e => { if (e.repeat && e.key === "Enter") e.preventDefault(); },
      onclick: () => { if (btn.ariaDisabled !== "true") guardar(); } }, enviando ? "Guardando…" : "Confirmar y guardar");
    if (espera > 0) { apagar(btn, true); setTimeout(apagar, espera, btn, false); }
    const titulo = p => (p.elemento ? `Confirma los cambios a ${de(p)}` : `Confirma el alta ${FEMENINO.has(p.lista) ? "de la" : "del"} ${nombreLista(p.lista)}`);
    vaciar(zona, h("div", { id: "confirmacion" },
      h("h3", {}, una ? titulo(una) : "Nada que guardar"),
      una?.marca ? h("p", { class: "casa-aviso casa-aviso--bien", id: "soloMarca" }, "No cambia ningún dato: sólo se quita la marca «Completar datos».") : una?.cambios.length ? tablaDeCambios(una, "tablaConfirmacion") : h("p", { class: "casa-aviso casa-aviso--bien" }, "No hay cambios que guardar."), efecto,
      otra ? [h("h3", { class: "segunda" }, `Y ${otra.lista === "Oportunidades" ? "la oportunidad" : ""} ${de(otra)} queda así`), tablaDeCambios(otra, "tablaConfirmacion2")] : null,
      h("div", { class: "casa-acciones" }, hay ? btn : null, h("button", { type: "button", class: "casa-boton", id: "btnVolverEditar", disabled: enviando, onclick: () => { estado.fase = "formulario"; ctx.fundirPaso("regresa", () => { vista(); enfocar($("#btnRevisar")); }); } }, "Volver a editar"))));
    // Sin cambios que guardar no hay botón de confirmar: el foco va al único que queda
    if (!enviando) enfocar(hay ? btn : $("#btnVolverEditar"));
  }

  // La persona sigue viendo ese envío: ni en otra sección, ni en otro formulario, ni en otro día, ni con una ficha abierta
  const presente = envio => S.vista === "registro" && estado === envio && !ctx.enPasado() && !panelAbierto();
  const nombrar = (lista, titulo, id) => `${FEMENINO.has(lista) ? "la" : "el"} ${nombreLista(lista)} «${titulo}»${id == null || esCatalogo(lista) ? "" : ` (${Fm.identificador(lista, id)})`}`;

  async function guardar() {
    if (estado.fase !== "confirmar") return;
    const enviado = estado, { lista, elemento: el, partes } = enviado, sesion = S.sesion, titulo = enviado.valores.Title;
    // El envío en curso es parte del estado: hasta que el sistema responda, cualquier repintado muestra «Guardando…» sin nada que pulsar
    enviado.fase = "enviando";
    vista();
    $("#principal").focus({ preventScroll: true });
    let parte = null;
    try {
      let r = enviado.guardada;
      for (parte of partes) {
        const x = await ctx.flujos.guardar({ lista: parte.lista, elemento: parte.elemento, campos: parte.campos, claveEnvio: parte.clave });
        if (S.sesion !== sesion) return; // la sesión se cerró o cambió la persona mientras tanto: ya no se lee ni se pinta nada suyo
        // Guardado, pero sin su movimiento en el historial: se dice y se sigue. Con dos guardados, el segundo se hace aunque al primero le falte el suyo
        if (x.aviso) enviado.sinMovimiento = [...(enviado.sinMovimiento || []), esCatalogo(parte.lista) ? titulo : Fm.identificador(parte.lista, x.id)];
        // Lo confirmado se ve ya, sin esperar a que se vuelva a leer todo; la lectura completa sigue por detrás
        ctx.ponerGuardado({ ...parte, respuesta: x });
        if (parte === partes[0] && !enviado.guardada) r = enviado.guardada = x;
      }
      Object.assign(enviado, { acuse: { ...r, lista, titulo, accion: el ? "Actualización" : "Alta", hora: new Date(), por: sesion.nombre, conOportunidad: partes.find(p => p !== partes[0])?.elemento.id ?? null, falta: faltaMovimiento(enviado.sinMovimiento) }, cambiado: false });
      borradores.delete(claveDe(lista, el));
      const dicho = `Se guardó ${nombrar(lista, titulo, r.id)}`, { falta } = enviado.acuse;
      const aqui = presente(enviado);
      anunciar(`Guardado: ${Fm.identificador(lista, r.id)}${r.version ? `, versión ${r.version}` : ""}. ${falta}`.trim());
      if (aqui) seguir(enviado); else ctx.avisar(`${dicho}. ${falta}`.trim());
      ctx.recargar({ fondo: true, guardado: () => (aqui ? "Tu registro se guardó" : dicho) });
    } catch (e) {
      if (S.sesion !== sesion) return;
      fallo(enviado, parte, e);
    }
  }
  // A dónde se llega: el formulario que esperaba lo que se agregó, el siguiente por completar, la sección desde la que se editó o el acuse
  function seguir(enviado) {
    const { lista, elemento: el, acuse: a, regreso, fila, vuelta } = enviado;
    const dicho = `Se guardó ${nombrar(lista, a.titulo, a.id)}. ${a.falta}`.trim();
    if (regreso && buscarElemento(lista, a.id)) { ctx.avisar(dicho, { bien: true }); volverCon(enviado, a.id); return; }
    if (fila) { fila.hechos++; ctx.avisar(dicho, { bien: true }); siguienteDeFila(fila); return; }
    enviado.fase = "acuse";
    if (vuelta && !esCatalogo(lista) && (el || lista === "Actividades") && !C.queSigue(D(), lista, a.id, { alta: !el }).length) {
      estado = borrador(lista);
      ctx.irA(vuelta.vista, null, () => { ctx.avisar(acuseCorto(a), { bien: true, acuse: a, accion: abrirFicha(lista) || a.conOportunidad ? { texto: "Ver la ficha", hacer: () => (abrirFicha(lista) ? abrirFicha(lista)(a.id) : ctx.abrirOportunidad(a.conOportunidad)) } : null }); scrollTo(0, vuelta.y); });
      return;
    }
    ctx.fundirPaso("queda", () => { vista(); enviado.figura?.asentar(a.id); $("#zonaRegistro .casa-boton--seguir")?.focus({ preventScroll: true }); });
  }
  const acuseCorto = a => `Se guardó ${nombrar(a.lista, a.titulo, a.id)}${a.conOportunidad ? ` y quedó al día ${Fm.identificador("Oportunidades", a.conOportunidad)}` : a.version ? `, versión ${a.version}` : ""}. ${a.falta}`.trim();
  const faltaMovimiento = L => (L?.length ? `${Fm.listaY(L)} ${L.length > 1 ? "quedaron guardados, pero sin sus movimientos" : "quedó guardado, pero sin su movimiento"} en el historial. El administrador ya fue avisado; no hay que repetirlo.` : "");

  function fallo(enviado, parte, e) {
    const { lista, elemento: el } = enviado, titulo = enviado.valores.Title, deOtra = parte && parte.lista !== lista, id = parte?.elemento?.id ?? e.detalle?.id;
    // Sin respuesta no se sabe si quedó guardado; la clave del envío se conserva y volver a confirmar no lo repite en la API
    const sinRespuesta = e.codigo === "red" || [202, 502, 504].includes(e.estado), vencida = e.estado === 401;
    // Una falla del sistema sin más explicación. En los flujos puede quedar el registro sin su movimiento: ya se guardó, y repetirlo lo duplicaría
    const cayo = !sinRespuesta && sinExplicar(e), sinMovimiento = e.codigo === "bitacora";
    const motivo = sinRespuesta ? "No sabemos si se guardó: no llegó la respuesta del sistema. " : vencida ? "Tu sesión venció. " : cayo ? "No se guardó: el sistema no respondió. " : sinMovimiento ? "Ya quedó guardado. " : e.codigo === "envioRepetido" ? "Ya se había guardado. " : e.estado === 400 ? "El sistema rechazó el registro. " : e.sinPermiso ? "Acceso denegado. " : e.conflicto ? "Conflicto de versión. " : "No se guardó. ";
    // Lo que se vuelve a cargar: el registro que se editaba o el que dejó guardado el intento anterior. Lo escrito se pone encima de lo vigente
    const accion = e.conflicto && id != null ? h("div", {}, h("button", { type: "button", class: "casa-boton", id: "btnVersionVigente", onclick: () => conLaVigente(enviado, parte, id) }, "Seguir con la versión vigente"), h("p", { class: "casa-nota" }, "Lo que escribiste se conserva."))
      : vencida ? h("div", {}, h("button", { type: "button", class: "casa-boton", id: "btnVolverAEntrar", onclick: () => ctx.iniciarSesion() }, "Iniciar sesión")) : null;
    const explicacion = sinRespuesta ? `Antes de repetirlo, pulsa «Actualizar» y ${parte?.elemento ? "revisa si el registro ya tiene tus cambios" : "búscalo en Registros"}. Lo que escribiste sigue aquí.`
      : vencida ? "No se guardó. Inicia sesión otra vez para seguir; la página se vuelve a cargar, así que copia antes lo que no quieras volver a escribir."
      : cayo ? "Lo que escribiste sigue aquí; vuelve a intentarlo." : sinMovimiento ? `${ctx.mensajeError(e)} No lo guardes otra vez.` : ctx.mensajeError(e);
    Object.assign(enviado, { error: { estado: e.estado ?? "", titulo: motivo, texto: explicacion, accion }, fase: "formulario" });
    // De los dos guardados de una actividad, cuál quedó y cuál no
    const cual = deOtra ? `${Fm.identificador("Oportunidades", parte.elemento.id)}; la actividad ${Fm.identificador("Actividades", enviado.guardada.id)} sí` : nombrar(lista, titulo, el?.id);
    const mostrar = () => { ($("#btnVersionVigente") || $("#btnRevisar"))?.focus({ preventScroll: true }); colocar(() => $("#errorFlujo")?.scrollIntoView({ block: "center" })); };
    if (presente(enviado)) ctx.fundirPaso("regresa", () => { vista(); mostrar(); });
    // En otra cosa, la persona sigue donde está: el aviso le dice qué pasó, para que no crea que se guardó, y la lleva a lo que escribió
    else ctx.avisar(sinRespuesta ? `No sabemos si se guardó ${cual}: no llegó la respuesta del sistema.` : e.codigo === "envioRepetido" ? `Ya se había guardado ${cual}.` : sinMovimiento ? ctx.mensajeError(e) : `No se guardó ${cual}. ${cayo ? "El sistema no respondió." : motivo.replace("No se guardó. ", "")}`.trim(), { falla: enviado, accion: { texto: "Volver al formulario", hacer: () => ctx.enHoy(() => { estado = enviado; ctx.fundir(() => { ctx.irA("registro"); mostrar(); }); }) } });
  }
  // La versión vigente, con lo que esta persona escribió puesto encima: antes se descartaba y había que copiarlo a mano
  async function conLaVigente(enviado, parte, id) {
    if (!(await ctx.recargar()) || !presente(enviado)) return;
    const fresco = buscarElemento(parte.lista, id);
    if (!fresco) return;
    if (parte.lista !== enviado.lista) { Object.assign(enviado, { error: null, sigue: { ...enviado.sigue, elemento: fresco, clave: null, valores: { ...Object.fromEntries(C.SEGUIMIENTO.map(k => [k, fresco.campos[k] ?? null])), ...Object.fromEntries(parte.cambios.map(d => [d.interno, d.ahora])) } } }); vista(); $("#btnRevisar").focus({ preventScroll: true }); return; }
    const { lista, elemento: el, valores, vuelta, fila, regreso, intencion } = enviado, { valores: juntos, otra } = C.sobreLaVigente(columnas(lista), el ? el.campos : fresco.campos, valores, fresco.campos);
    borradores.delete(claveDe(lista, el)); borradores.delete(claveDe(lista, fresco));
    estado = borrador(lista, fresco, null, intencion);
    Object.assign(estado, { valores: juntos, cambiado: true, otra: el ? otra : null, vuelta, fila, regreso });
    ctx.fundirPaso("regresa", () => { vista(); scrollTo(0, 0); $("#btnRevisar").focus({ preventScroll: true }); });
  }

  /* ---------- Acuse ---------- */
  function pintarAcuse(zona) {
    const a = estado.acuse, alta = a.accion === "Alta", vuelta = estado.vuelta;
    // Si los datos no se pudieron volver a leer, la ficha todavía no trae lo guardado: no se ofrece
    const alDia = D()[coleccion[a.lista]]?.some(x => x.id === a.id && (a.version == null || String(x.version) === String(a.version))), abrir = alDia ? abrirFicha(a.lista) : null;
    const pasos = alDia ? C.queSigue(D(), a.lista, a.id, { alta }) : [], cuenta = a.lista === "Cuentas" ? null : D().cuentaPorId.get(Number(buscarElemento(a.lista, a.id)?.campos?.Cuenta))?.nombre;
    const hacer = p => editar(p.lista, p.id ? buscarElemento(p.lista, p.id) : null, p.con || null, { intencion: p.intencion || null });
    const otro = h("button", { type: "button", class: `casa-boton${pasos.length ? "" : " casa-boton--seguir"}`, id: "btnOtro", onclick: () => { const v = estado.vuelta; estado = borrador(a.lista); estado.vuelta = v; ctx.fundirPaso("regresa", () => { vista(); scrollTo(0, 0); $("#selCatalogo, #formRegistro .casa-entrada:not([aria-hidden])").focus({ preventScroll: true }); }); } }, esCatalogo(a.lista) ? "Volver al catálogo" : `Registrar ${FEMENINO.has(a.lista) ? "otra" : "otro"} ${nombreLista(a.lista)}`);
    vaciar(zona, h("div", { class: "casa-aviso casa-aviso--bien acuse", id: "acuse", role: "status", dataset: { id: a.id, lista: a.lista, version: a.version ?? "" } },
      h("h3", {}, esCatalogo(a.lista) ? `Catálogo actualizado: ${a.titulo}` : ["Registro guardado: ", h("span", { id: "acuseIdentificador" }, Fm.identificador(a.lista, a.id))]),
      esCatalogo(a.lista) ? null : h("p", { class: "acuse-que" }, [a.titulo, cuenta].filter(Boolean).join(", ")),
      h("p", { class: "casa-nota" }, alta ? "Alta" : "Cambio", a.version ? [", versión ", h("span", {}, a.version), ", movimiento ", h("span", { id: "acuseMovimiento" }, a.movimiento || "sin dato")] : null, `. ${Fm.fechaHora(a.hora.toISOString())}, ${a.por}.`)),
      a.falta ? h("p", { class: "casa-aviso casa-aviso--ojo", id: "acuseFalta" }, a.falta) : null,
      // En orden de uso: lo que casi siempre toca, verlo, regresar y empezar otro
      h("div", { class: "acuse-pie" }, pasos.map((p, i) => h("button", { type: "button", class: `casa-boton${i ? "" : " casa-boton--seguir"}`, id: `btnSigue-${p.clave}`, onclick: () => hacer(p) }, p.texto)), pasos.length ? null : otro,
        abrir ? h("button", { type: "button", class: "casa-boton", id: "btnVerFicha", onclick: () => abrir(a.id) }, "Ver la ficha") : null,
        vuelta ? h("button", { type: "button", class: "casa-boton", id: "btnVuelta", onclick: () => regresar(estado) }, `Volver a ${tituloSeccion(vuelta.vista)}`) : null, pasos.length ? otro : null));
    if (!zona.contains(document.activeElement)) $(".casa-boton--seguir", zona)?.focus({ preventScroll: true });
  }
  function pintarFin(zona) {
    const { fila } = estado, quedan = porCompletar().length;
    vaciar(zona, h("div", { class: "casa-aviso casa-aviso--bien", id: "finFila", role: "status" }, h("h3", {}, quedan ? "Llegaste al final" : `Todo quedó completo${conEstos()}`),
      h("p", {}, `${fila.hechos ? `Completaste ${Fm.plural(fila.hechos, "registro", "registros")}.` : "No completaste ninguno."}${quedan ? ` ${quedan === 1 ? "Queda 1" : `Quedan ${Fm.numero(quedan)}`} para después${conEstos()}.` : ""}`)),
      h("div", { class: "casa-acciones" }, h("button", { type: "button", class: "casa-boton casa-boton--seguir", id: "btnFinFila", onclick: () => regresar(estado) }, `Volver a ${tituloSeccion(estado.vuelta?.vista || "tablero")}`), quedan ? h("button", { type: "button", class: "casa-boton", id: "btnOtraVuelta", onclick: () => siguienteDeFila({ ...fila, saltados: new Set() }) }, "Volver a los que faltan") : null));
  }

  // El acuse y la revisión ya dicen lo suyo: una lectura que llega por detrás no los vuelve a dibujar
  const quieto = () => ["acuse", "terminada"].includes(estado.fase);
  return { vista, editar, entrar, olvidar, completar, quieto };
}
