// Arranque y navegación del sistema comercial. Elige el modo por configuración (demostración o
// SharePoint), inicia sesión, lee las listas por el flujo RC_Consultar, calcula con el modelo y
// pinta la vista del rol. Toda escritura pasa por el flujo RC_Guardar. No guarda datos de negocio
// en el navegador: sólo el tema y si el menú lateral queda fijo.
import { configuracion, pendientesDeConfiguracion } from "../config/config.js";
import { crearAutenticacion, crearAutenticacionDemo, crearAutenticacionInyectada, crearAutenticacionLocal, clasificarErrorAcceso, urlAprobacionAdministrador } from "./auth.js";
import { VERSION } from "./version.js";
import { crearClienteFlujos, ErrorFlujo, mensajeFlujo } from "./flujos.js";
import { crearServidorSimulado } from "./simulado/servidor.js";
import { crearFlujosSimulados } from "./simulado/flujos.js";
import * as M from "./modelo.js";
import * as Fm from "./formato.js";
import { h, vaciar, repintar, $, $$, icono, cerrarPanel, panelAbierto, anunciar, fundir, fundirHacia, trasladar, velar, acomodar, terminarCambios } from "./dom.js";
import { crearFichas } from "./vistas/fichas.js";
import { crearVistasConsulta } from "./vistas/consulta.js";
import { crearTablero } from "./vistas/tablero.js";
import { crearRegistro } from "./vistas/registro.js";
import { crearRegistros } from "./vistas/registros.js";
import { crearIncidencia } from "./vistas/incidencia.js";
import { vigilarInactividad } from "./inactividad.js";

// Vista, título, permiso que la muestra, ícono y subtítulo
const VISTAS = [
  ["tablero", "Tablero general", "consultar", "tablero", "Cifras, clientes y prospectos, seguimiento, cartera y renovaciones"],
  ["oportunidades", "Oportunidades", "consultar", "embudo", "Embudo y tablero por etapa"],
  ["cuentas", "Cuentas", "consultar", "cuentas", "Clientes, prospectos y aliados"],
  ["actividades", "Actividades", "consultar", "actividades", "Reuniones, llamadas y correos"],
  ["renovaciones", "Renovaciones y alertas", "consultar", "alertas", "Vencimientos de contratos, próximos pasos y cambios de etapa"],
  ["registro", "Nuevo registro", "capturar", "nuevo", "Alta y edición de oportunidades, cuentas, contactos, actividades y contratos"],
  ["registros", "Registros y descargas", "consultar", "registros", "Búsqueda, orden y descarga a Excel o a texto separado por comas"],
  ["reporte", "Reporte para Dirección", "consultar", "reporte", "Una hoja con los filtros aplicados"]
];
const CON_FILTROS = new Set(["tablero", "oportunidades", "cuentas", "actividades", "renovaciones", "registros", "reporte"]);
// Secciones cuyo dibujo depende del ancho: se vuelven a pintar al cambiar el tamaño de la ventana y al fijar el menú
const SEGUN_ANCHO = new Set(["tablero", "oportunidades", "registros"]);
const PREF = "sistemaComercialERA.";
const leerPref = k => { try { return localStorage.getItem(PREF + k); } catch { return null; } };
const guardarPref = (k, v) => { try { localStorage.setItem(PREF + k, v); } catch { /* sin almacenamiento */ } };

const S = {
  config: null, esquema: null, auth: null, flujos: null, servidor: null, flujosSim: null, sesion: null, permisos: null,
  crudo: null, D: null, vista: "tablero", filtros: { responsable: null, pais: null, relacion: null, tipo: null, etapa: null },
  orden: { k: "id", dir: 1 }, buscar: "", plazo: null, subvista: "embudo", corte: Fm.dia(Fm.hoyIso()), cargando: false
};

/* ---------- Contexto compartido con las vistas ---------- */
const ctx = {
  S, M, Fm,
  filtradas: excepto => M.filtrar(S.D, S.filtros, excepto),
  render: () => render(),
  // Con una ficha abierta se funde la página, para que la ficha salga por la derecha; sin ella es el mismo cambio de sección del menú
  irA: (vista, filtros, despues = () => {}) => {
    const cambio = () => { if (filtros) Object.assign(S.filtros, filtros); cerrarPanel(); mostrarVista(vista); despues(); };
    return panelAbierto() ? fundir(cambio) : fundirHacia(rumboA(vista), cambio, $("#principal"));
  },
  fundirPaso: (rumbo, fn) => fundirHacia(rumbo, fn, $("#zonaRegistro")),
  alternarFiltro: (k, v, ancla) => filtrar({ [k]: S.filtros[k] === v ? null : v }, ancla),
  fundir, fundirZona, trasladar,
  recargar: opciones => cargar({ silencioso: true, ...opciones }),
  avisar: (texto, accion) => avisar(texto, accion),
  textoFiltros: () => { const a = M.FILTROS.filter(([k]) => S.filtros[k] != null).map(([k, t]) => `${t}: ${S.filtros[k]}`); return a.length ? a.join("; ") : "Ninguno"; },
  iniciarSesion: () => S.auth.iniciarSesion(),
  mensajeError: e => (e instanceof ErrorFlujo ? mensajeFlujo(e) : String(e?.message || e)),
  temaOscuro: () => document.documentElement.dataset.bsTheme === "dark",
  quitarFiltros: () => quitarFiltros()
};
// El menú es vertical: una sección que está más abajo llega de abajo
const lugar = v => VISTAS.findIndex(([k]) => k === v);
const rumboA = v => (lugar(v) > lugar(S.vista) ? "baja" : lugar(v) < lugar(S.vista) ? "sube" : null);
// Un cambio dentro de la sección funde sólo su zona: la franja de filtros, el menú, las cifras y los demás controles quedan fuera y siguen
// recibiendo clics (estándar de movimiento 1.2.0, sección 6). En Oportunidades la zona es la tabla: las barras de las etapas también filtran, así
// que se actualizan en su lugar. Si entra o sale «Ningún elemento cumple estos filtros», cambia toda la sección
const sinElementos = (F = ctx.filtradas()) => CON_FILTROS.has(S.vista) && F.oportunidades.length + F.contratos.length === 0 && M.FILTROS.some(([k]) => S.filtros[k] != null);
function fundirZona(fn, zona = "#opTabla", rumbo = null) {
  const seccion = $(`#v-${S.vista}`);
  return fundirHacia(rumbo, fn, ($("#vacio").hidden && !sinElementos() ? $(zona, seccion) || $(".zona", seccion) : null) || $("#principal"));
}
// Los valores se guardan en el momento del clic: cada uno cuenta aunque el cambio anterior todavía se esté fundiendo.
// ancla: la tarjeta de la gráfica pulsada; después de filtrar queda a la misma altura de la ventana (CM-06)
function filtrar(valores, ancla = null) {
  Object.assign(S.filtros, valores); escribirDireccion();
  return fundirZona(() => {
    const arriba = () => (ancla ? document.getElementById(ancla)?.getBoundingClientRect().top : null);
    const antes = arriba();
    render();
    if (antes != null) acomodar(() => { const ahora = arriba(); if (ahora != null) scrollBy(0, ahora - antes); });
    anunciarConteo();
  });
}
// N2: antes de que «Quitar filtros» se deshabilite, el foco pasa al primer filtro (destino visible y anunciado) o, si está plegado, al contenido
function quitarFiltros() {
  const primero = $('select[data-f="responsable"]');
  if (["btnQuitar", "btnQuitarVacio", "btnQuitarDesdeVacio"].includes(document.activeElement?.id)) (primero.offsetParent ? primero : $("#principal")).focus({ preventScroll: true });
  return filtrar(Object.fromEntries(M.FILTROS.map(([k]) => [k, null])));
}

/* ---------- Pantalla de acceso (sin sesión): separada del sistema ---------- */
// Logotipo de Microsoft sin alterar (cuatro cuadros) para el botón «Iniciar sesión con Microsoft»
function logoMicrosoft() {
  const NS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", "0 0 21 21"); svg.setAttribute("width", "21"); svg.setAttribute("height", "21"); svg.setAttribute("aria-hidden", "true"); svg.setAttribute("focusable", "false");
  for (const [x, y, c] of [[1, 1, "#F25022"], [11, 1, "#7FBA00"], [1, 11, "#00A4EF"], [11, 11, "#FFB900"]]) {
    const r = document.createElementNS(NS, "rect");
    r.setAttribute("x", x); r.setAttribute("y", y); r.setAttribute("width", "9"); r.setAttribute("height", "9"); r.setAttribute("fill", c);
    svg.append(r);
  }
  return svg;
}
const botonMicrosoft = (accion, id = "btnMicrosoft") =>
  h("button", { class: "btn-ms", type: "button", id, onclick: accion }, logoMicrosoft(), h("span", {}, "Iniciar sesión con Microsoft"));

// estado: cargando, entrar, consentimiento, sinasignacion, sinrol, error, inactividad, configuracion
function pantallaAcceso(estado, { titulo, texto, acciones = [], detalle, progreso, nota } = {}) {
  const C = S.config;
  $("#app").hidden = true;
  $("#acceso").hidden = false;
  document.body.dataset.pantalla = "acceso";
  $("#acceso").dataset.estado = estado;
  $(".skip").setAttribute("href", "#accesoPanel");
  const amb = $("#accesoAmbiente");
  if (C?.etiqueta) { amb.textContent = C.etiqueta; amb.hidden = false; } else amb.hidden = true;
  $("#accesoVersion").textContent = `Versión ${VERSION}`;
  vaciar($("#accesoCaja"),
    h("h1", {}, titulo), texto ? (Array.isArray(texto) ? texto.map(t => h("p", {}, t)) : h("p", {}, texto)) : null,
    progreso ? h("div", { class: "progreso", "aria-hidden": "true" }, h("span")) : null,
    acciones.length ? h("div", { class: "ac-acciones" }, acciones) : null,
    nota ? h("p", { class: "ac-nota" }, nota) : null,
    detalle ? h("p", { class: "detalle-tecnico" }, detalle) : null);
  document.title = `${titulo} · Sistema comercial ERA`;
  const t = $("#accesoCaja h1");
  t.tabIndex = -1;
  if (!$("#acceso").contains(document.activeElement) || document.activeElement === document.body) t.focus({ preventScroll: true });
}
function mostrarSistema() {
  $("#acceso").hidden = true;
  $("#app").hidden = false;
  document.body.dataset.pantalla = "sistema";
  $(".skip").setAttribute("href", "#principal");
  document.title = "Sistema comercial ERA";
}
// Explica a la persona qué pedir y a quién: sólo un administrador global de Microsoft 365 lo concede, una vez para todos
function pantallaConsentimiento(e) {
  const C = S.config;
  const enlace = urlAprobacionAdministrador(C.entra);
  const codigo = (String(e?.errorMessage || "").match(/AADSTS\d+/) || [""])[0];
  const copiar = h("button", { class: "btn btn-primary", type: "button", id: "btnCopiarAprobacion", onclick: async ev => {
    const boton = ev.currentTarget;
    const texto = `Hola. Para usar el sistema comercial de ERA hace falta aprobar, una sola vez y para toda la organización, la aplicación «ERA Sistema Comercial» en Microsoft 365. Abre este enlace con tu cuenta de administrador global y elige «Aceptar»: ${enlace}\nTambién se puede hacer en el centro de administración de Microsoft Entra: Aplicaciones empresariales › ERA Sistema Comercial › Permisos › Conceder consentimiento de administrador.`;
    try { await navigator.clipboard.writeText(texto); boton.textContent = "Mensaje copiado"; anunciar("Se copió el mensaje para el administrador."); }
    catch {
      boton.textContent = "Copia el mensaje del cuadro";
      if (!$("#mensajeAprobacion")) {
        const area = h("textarea", { id: "mensajeAprobacion", class: "form-control ac-mensaje", readonly: true, rows: "6", "aria-label": "Mensaje para el administrador" });
        area.value = texto;
        boton.closest(".ac-acciones").after(area);
        area.focus(); area.select();
      }
    }
  } }, "Copiar mensaje para el administrador");
  pantallaAcceso("consentimiento", {
    titulo: "Falta la aprobación del administrador",
    texto: ["El sistema comercial usa Power Automate para leer y guardar los registros. En ERA, ese permiso lo aprueba un administrador de Microsoft 365 una sola vez para toda la organización; después nadie vuelve a ver este aviso.",
      "Copia el mensaje y envíalo a un administrador global. Cuando te confirme, vuelve a iniciar sesión."],
    acciones: [copiar, botonMicrosoft(() => S.auth.iniciarSesion())],
    detalle: [e?.errorCode, codigo].filter(Boolean).length ? `Código de Microsoft: ${[e?.errorCode, codigo].filter(Boolean).join(" · ")}` : ""
  });
  document.body.dataset.listo = "consentimiento";
}

/* ---------- Estados de la página ---------- */
function estadoPagina(titulo, texto, { boton, detalle, progreso } = {}) {
  for (const [k] of VISTAS) $("#v-" + k).hidden = true;
  $("#vacio").hidden = true; $("#avisoLectura").hidden = true;
  vaciar($("#v-estado"), h("h2", {}, titulo), h("p", {}, texto), progreso ? h("div", { class: "progreso", "aria-hidden": "true" }, h("span")) : null,
    detalle ? h("p", { class: "detalle-tecnico" }, detalle) : null, boton ? h("button", { class: "btn btn-primary btn-lg", type: "button", onclick: boton.accion }, boton.texto) : null);
  $("#v-estado").hidden = false;
  $("#filtros").hidden = true;
  // Aquí no hay datos a la vista: tampoco la hora en que se leyeron (revisión de código, R8)
  $$("[data-hora]").forEach(e => vaciar(e));
}

/* ---------- Lectura por el flujo RC_Consultar ---------- */
// animar: la lectura termina con un fundido (la primera, un reintento, «Actualizar» y la respuesta de «Confirmar y guardar»; la
// lectura del cambio de persona no lo lleva). vista: sección que se muestra al terminar, en la misma transición. Si la sección ya tenía
// datos y es la misma, se funde su zona; la primera lectura, un reintento, el acuse que llega de otra sección y el aviso de una lectura que
// falló funden la página.
// conservar: si la lectura falla y ya había datos, siguen en pantalla con su hora y un aviso, también si la sesión venció (no al cambiar de
// persona: serían los de otra; ni si el sistema dice que la cuenta no tiene permiso).
// Una respuesta que llega tarde no cambia lo que la persona está viendo o escribiendo: si pidió otra lectura, sólo cuenta la última; si ya está en
// otra sección o con una ficha abierta, los datos se ponen al día en su lugar, sin fundido; y el formulario en el que escribe no se vuelve a
// pintar. sigue: si la persona todavía está donde pidió la lectura. guardado: qué se guardó antes de esta lectura, para decirlo si falla.
// foco: la lectura salió de un botón que desaparece («Volver a intentar»); el foco pasa al título. Devuelve si se leyó
let turno = 0, ultima = null;
const cargar = opciones => (ultima = leerDatos(opciones));
const escribiendo = () => S.vista === "registro" && !!$("#formRegistro, #confirmacion")?.contains(document.activeElement);
async function leerDatos({ silencioso = false, animar = !silencioso, sigue = null, guardado = null, rumbo = null, conservar = true, foco = false } = {}) {
  const esta = ++turno, seccion = S.vista, conDatos = silencioso && !!S.D, conAviso = !$("#avisoLectura").hidden;
  sigue ??= () => S.vista === seccion && !panelAbierto() && !escribiendo();
  S.cargando = true;
  document.body.dataset.listo = "cargando";
  let leido = false;
  // Lo que cambia al terminar y la sección, en la misma transición
  const mostrar = cambio => {
    const pintar = () => {
      cambio(); $("#actualizando").hidden = true;
      if (conDatos && conservar && escribiendo()) pintarHora(); else render();
      if (foco) $("#tituloVista").focus({ preventScroll: true });
    };
    // El aviso está fuera de la sección: si entra o sale, se funde la página
    if (animar && (!conDatos || sigue())) return (leido && conDatos && !conAviso ? f => fundirZona(f, undefined, rumbo) : fundir)(pintar);
    pintar();
  };
  if (silencioso && S.D) $("#actualizando").hidden = false;
  else estadoPagina("Leyendo los datos", S.config.modo === "demo" ? "Datos inventados de la demostración." : "Se leen cuentas, oportunidades, actividades, contratos y catálogos.", { progreso: true });
  try {
    const crudo = await S.flujos.consultar({ conContactos: S.permisos.verContactos });
    if (esta !== turno) return ultima;
    S.D = M.prepararDatos(crudo, { corte: S.corte, moneda: S.config.tablero.moneda, semaforo: S.config.tablero.semaforo });
    S.crudo = crudo; leido = true;
    await mostrar(() => { $("#v-estado").hidden = true; $("#btnActualizar").hidden = false; $("#avisoLectura").hidden = true; });
    document.body.dataset.listo = "1";
    return true;
  } catch (e) {
    if (esta !== turno) return ultima;
    console.warn("Lectura por el flujo de consulta:", e?.codigo || e?.estado || e);
    const err = e instanceof ErrorFlujo ? e : new ErrorFlujo({ estado: 0, mensaje: String(e?.message || e) });
    const vencida = err.estado === 401;
    if (S.D && conservar && !leido && (vencida || !err.sinPermiso)) {
      await mostrar(() => {
        $("#avisoLecturaTexto").textContent = `${guardado ? `${guardado()}, pero los datos no se pudieron volver a leer. ` : vencida ? "" : "No se pudieron actualizar los datos. "}${vencida ? "Tu sesión venció. Inicia sesión otra vez para seguir. Sigues viendo los datos que" : "Sigues viendo los que"} se leyeron a las ${Fm.hora(new Date(S.crudo.leidoEn))}.`;
        $("#btnReintentar").hidden = vencida; $("#btnEntrar").hidden = !vencida;
        $("#avisoLectura").hidden = false;
      });
      document.body.dataset.listo = "1";
      return false;
    }
    S.D = null;
    const boton = { texto: "Volver a intentar", accion: () => cargar({ foco: true }) };
    if (vencida) estadoPagina("Tu sesión venció", "Inicia sesión otra vez para seguir.", { detalle: err.codigo, boton: { texto: "Iniciar sesión", accion: ctx.iniciarSesion } });
    else if (err.sinPermiso) estadoPagina("Sin permiso para consultar", "El sistema no reconoce tu cuenta. Pide al administrador que te dé acceso.", { detalle: err.codigo, boton });
    else if (err.codigo === "red") estadoPagina("Sin conexión con el sistema", mensajeFlujo(err), { boton });
    else estadoPagina("No se pudieron leer los datos", mensajeFlujo(err), { detalle: err.codigo, boton });
    document.body.dataset.listo = "error";
    return false;
  } finally {
    if (esta === turno) { S.cargando = false; $("#actualizando").hidden = true; }
  }
}
// Lo que contestó el sistema cuando la persona ya estaba en otra cosa. La página se desplaza lo que mide el aviso: lo que se ve no se mueve
function sinMover(cambio) {
  const arriba = () => $("#principal").getBoundingClientRect().top, antes = arriba();
  cambio(); scrollBy({ top: arriba() - antes, behavior: "instant" });
}
const cerrarAviso = () => sinMover(() => { $("#avisoTardio").hidden = true; });
function avisar(texto, accion = null) {
  sinMover(() => {
    vaciar($("#avisoTardio"), h("p", {}, texto), accion ? h("button", { type: "button", class: "btn", id: "btnAvisoAccion", onclick: () => { cerrarAviso(); accion.hacer(); } }, accion.texto) : null,
      h("button", { type: "button", class: "btn", id: "btnCerrarAviso", onclick: () => { cerrarAviso(); $("#principal").focus({ preventScroll: true }); } }, "Cerrar"));
    $("#avisoTardio").hidden = false;
  });
}

/* ---------- Barra lateral, cabecera y filtros ---------- */
const vistasDelRol = () => VISTAS.filter(([, , p]) => S.permisos[p]);
function pintarMenu() {
  // El menú sólo se arma otra vez si cambian sus renglones: así la marca de la sección actual viaja de uno a otro
  const menu = $("#menu"), items = vistasDelRol().map(k0 => definicionVista(k0[0])), clave = items.map(d => d[1]).join("|");
  if (menu.dataset.items !== clave || !menu.firstChild) vaciar(menu, h("span", { class: "sc-indicador", "aria-hidden": "true" }), items.map(([k, t, , ic]) => h("button", { type: "button", class: "sc-item", id: `menu-${k}`, dataset: { v: k }, title: t, onclick: e => elegirSeccion(k, e.detail === 0) }, icono(ic), h("span", { class: "sc-etq" }, t))));
  menu.dataset.items = clave;
  items.forEach(([k]) => { const b = $(`#menu-${k}`); if (k === S.vista) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current"); });
  $(".sc-indicador", menu).style.setProperty("--renglon", items.findIndex(([k]) => k === S.vista));
}
// Elegir en el menú: la barra se pliega en ese momento, para no tapar el título, y vuelve a abrirse cuando el cursor sale y regresa
// (decisión de Leonardo Ramírez del 21 de diciembre de 2026). Fija no se pliega. Con el teclado el foco va al título de la sección
function elegirSeccion(k, conTeclado) {
  fundirHacia(rumboA(k), () => {
    cerrarMenuMovil(); // antes de mover el foco: con el menú del teléfono abierto, el contenido no lo recibe
    if (k === "registro") ctx.entrarARegistro();
    mostrarVista(k);
    if (!$("#app").classList.contains("fijado")) $("#lateral").classList.add("recogido");
    if (conTeclado) $("#tituloVista").focus({ preventScroll: true });
  }, $("#principal"));
}
function conectarMenuRecogido() {
  const lateral = $("#lateral"), soltar = () => lateral.classList.remove("recogido");
  // Se mira dónde está el cursor y no «pointerleave»: durante la transición el navegador avisa que salió aunque no se haya movido
  document.addEventListener("pointermove", e => { if (lateral.classList.contains("recogido") && e.clientX > lateral.getBoundingClientRect().right) soltar(); }, { passive: true });
  document.documentElement.addEventListener("mouseleave", soltar);
  lateral.addEventListener("focusin", e => { if (e.target.matches(":focus-visible")) soltar(); });
}
// Con el tabulador el navegador no mueve lo que ya se ve a medias: quedaba cortado o detrás de lo que está fijo
function mostrarFoco(el) {
  if (!el || el === document.body) return;
  const celda = el.closest("td, th"), caja = celda?.closest(".reg-wrap"), x = caja?.scrollLeft;
  el.scrollIntoView({ block: "nearest", inline: "nearest" });
  if (caja && getComputedStyle(celda).left !== "auto") caja.scrollLeft = x; // las columnas fijas siempre están a la vista
}
function pintarFijar() {
  const fijo = $("#app").classList.contains("fijado");
  const b = $("#btnFijar");
  vaciar(b, icono("fijar"), h("span", { class: "sc-etq" }, fijo ? "Plegar el menú" : "Fijar el menú abierto"));
  b.setAttribute("aria-pressed", String(fijo));
  b.title = fijo ? "Plegar el menú" : "Fijar el menú abierto";
}
// Menú del teléfono: mientras está abierto, lo que tapa no recibe el tabulador; al cerrarlo, el foco que quedaría dentro vuelve a su botón
function abrirMenuMovil(si) {
  const dentro = $("#lateral").contains(document.activeElement);
  $("#app").classList.toggle("menu-abierto", si); velar($("#velo"), si);
  $("#btnMenu").setAttribute("aria-expanded", String(si));
  $(".sc-cuerpo").inert = si;
  if (si) $("#menu .sc-item")?.focus(); else if (dentro || document.activeElement === document.body) $("#btnMenu").focus({ preventScroll: true });
}
function cerrarMenuMovil() { if ($("#app").classList.contains("menu-abierto")) abrirMenuMovil(false); }
function pintarSesion() {
  $("#sesion").hidden = false;
  $("#sesionNombre").textContent = S.sesion.nombre;
  $("#sesionRoles").textContent = S.sesion.roles.length ? `Rol: ${Fm.listaY(S.sesion.roles)}` : "Sin rol asignado";
  // En la demostración y en el ambiente local la persona se cambia con «Ver como»: no hay sesión de Microsoft que cerrar
  $("#btnSesion").hidden = S.config.modo === "demo" || S.config.modo === "local";
}
function pintarFiltros() {
  const visible = CON_FILTROS.has(S.vista) && !!S.D;
  $("#filtros").hidden = !visible;
  if (!visible) return;
  for (const [k] of M.FILTROS) {
    const sel = $(`select[data-f="${k}"]`);
    const base = ctx.filtradas(k);
    const valores = new Set([...base.oportunidades, ...base.contratos].map(x => x.f[k]));
    let opciones = [...valores];
    if (k === "etapa") opciones = S.D.etapas.map(e => e.Etapa).filter(e => valores.has(e));
    else opciones.sort((a, b) => a.localeCompare(b, "es"));
    if (S.filtros[k] != null && !opciones.includes(S.filtros[k])) opciones.push(S.filtros[k]);
    repintar(sel, h("option", { value: "" }, "Todos"), opciones.map(o => h("option", { value: o }, o)));
    sel.value = S.filtros[k] ?? "";
    sel.closest(".fld").classList.toggle("activo", S.filtros[k] != null);
  }
  pintarConteo();
  const activos = M.FILTROS.filter(([k]) => S.filtros[k] != null).length;
  $("#btnQuitar").disabled = !activos;
  const abierto = $("#filtros").classList.contains("abierto");
  $("#btnFiltros").textContent = (abierto ? "Ocultar filtros" : "Mostrar filtros") + (activos ? ` (${activos} ${activos === 1 ? "activo" : "activos"})` : "");
}
// El contador de la franja describe la lista que se ve (prueba independiente del 21 de diciembre de 2026, F3): Cuentas, Actividades y
// Registros fijan el suyo con ctx.conteoFranja al pintarse; Reporte y Renovaciones cuentan oportunidades y contratos; Tablero y
// Oportunidades, oportunidades
const textoConteo = partes => partes.map(([n, total, uno, varios]) => `${Fm.numero(n)} de ${Fm.plural(total, uno, varios)}`).join(" y ");
function pintarConteo() {
  const F = ctx.filtradas();
  const ops = [F.oportunidades.length, S.D.oportunidades.length, "oportunidad", "oportunidades"];
  const partes = S.conteoVista?.vista === S.vista ? S.conteoVista.partes
    : ["reporte", "renovaciones"].includes(S.vista) ? [ops, [F.contratos.length, S.D.contratos.length, "contrato", "contratos"]] : [ops];
  $("#conteo").textContent = textoConteo(partes);
}
ctx.conteoFranja = partes => { S.conteoVista = { vista: S.vista, partes }; $("#conteo").textContent = textoConteo(partes); };
// El lector de pantalla oye el mismo contador que se lee en la franja: cuentas en Cuentas, actividades en Actividades
const anunciarConteo = () => { if (S.D) anunciar(`Mostrando ${$("#conteo").textContent}.`); };

/* ---------- Dirección (vista y filtros en la URL, para compartir una vista) ---------- */
function leerDireccion() {
  const p = new URLSearchParams(location.hash.replace(/^#/, ""));
  const v = p.get("vista");
  if (v && VISTAS.some(([k]) => k === v)) S.vista = v;
  for (const [k] of M.FILTROS) S.filtros[k] = p.get(k) || null;
}
function escribirDireccion() {
  const p = new URLSearchParams();
  p.set("vista", S.vista);
  for (const [k] of M.FILTROS) if (S.filtros[k] != null) p.set(k, S.filtros[k]);
  history.replaceState(null, "", "#" + p.toString());
}

/* ---------- Vistas ---------- */
let vistas = {};
// El foco pasa al contenido sólo cuando la persona elige una vista; al cargar la página queda al
// principio («Saltar al contenido», menú y filtros), defecto 8 de la auditoría
// La compuerta por rol está en el enrutador (render), no sólo en el menú: una vista no permitida
// muestra «Esta sección no está disponible para tu rol» y no se pinta (N1)
function mostrarVista(v, { foco = true } = {}) {
  if (!VISTAS.some(([k]) => k === v)) v = "tablero";
  S.vista = v;
  escribirDireccion();
  pintarMenu();
  // Sin datos (la primera lectura falló) la sección no se pinta, pero el título sí dice cuál se eligió
  if (S.D) render(); else pintarTitulo();
  if (foco) $("#principal").focus({ preventScroll: true });
}
// Título y subtítulo según el rol: quien no descarga ve «Registros» sin la promesa de descargas (N5)
function definicionVista(k) {
  const def = VISTAS.find(([x]) => x === k);
  if (k === "registros" && !S.permisos.descargar) return [def[0], "Registros", def[2], def[3], "Búsqueda y orden de los registros"];
  return def;
}
// Un desplegable se reconoce por su identificador o por el de su tabla
const claveDesplegable = d => d.id || d.querySelector("table[id]")?.id;
// N2: qué control tenía el foco antes de repintar, para devolverlo al mismo control (o a uno visible)
function recordarFoco() {
  const a = document.activeElement;
  if (!a || a === document.body || !$("#principal").contains(a)) return null;
  const fila = a.closest("tr[data-clave]"), tabla = a.closest("table[id]");
  return { id: a.id || null, tabla: tabla?.id || null, clave: fila?.dataset.clave ?? null, kpi: a.dataset?.kpi || null, barra: a.matches(".bar-row") ? [a.parentElement.id, a.dataset.k] : null, desplegable: a.matches("summary") ? claveDesplegable(a.parentElement) : null };
}
function devolverFoco(f) {
  // Si la vista ya puso el foco en un control propio (la confirmación, el acuse), se respeta
  const puesto = document.activeElement;
  if (!f || (puesto !== $("#principal") && $("#principal").contains(puesto) && puesto.offsetParent)) return;
  let destino = null;
  if (f.tabla && f.clave != null) {
    const t = document.getElementById(f.tabla);
    if (t) { const d = t.closest("details"); if (d) d.open = true; destino = [...t.querySelectorAll("tr[data-clave]")].find(r => r.dataset.clave === f.clave)?.querySelector("button"); }
  }
  if (!destino && f.kpi) destino = $(`#kpis .kpi[data-kpi="${f.kpi}"]`);
  if (!destino && f.barra) destino = [...document.querySelectorAll(`#${f.barra[0]} .bar-row`)].find(b => b.dataset.k === f.barra[1]);
  if (!destino && f.desplegable) destino = $$("#principal details").find(d => claveDesplegable(d) === f.desplegable)?.querySelector("summary");
  if (!destino && f.id) destino = document.getElementById(f.id);
  if (!destino || !destino.offsetParent) destino = $("#principal");
  destino.focus({ preventScroll: true });
}
const pintarHora = () => { for (const e of $$("[data-hora]")) e.textContent = `Datos leídos a las ${Fm.hora(new Date(S.crudo.leidoEn))}`; };
// La misma sección conserva su desplazamiento al repintarse; otra empieza arriba (CM-05 y CM-06). La primera vez no se toca
function render() {
  if (!S.D) return;
  const principal = $("#principal"), antes = principal.dataset.vista, y = scrollY;
  pintarHora();
  pintarSeccion();
  principal.dataset.vista = S.vista;
  if (antes) scrollTo(0, antes === S.vista ? y : 0);
  // El tablero dibuja sus gráficas con la página ya colocada: primero las que se ven
  const colocada = ctx.alColocar; ctx.alColocar = null;
  colocada?.();
}
// Título de la sección en el encabezado y en la pestaña; devuelve si el rol la incluye
function pintarTitulo() {
  const permitida = vistasDelRol().some(([k]) => k === S.vista);
  const def = permitida ? definicionVista(S.vista) : [S.vista, "Sección no disponible", null, null, "Tu rol no incluye esta sección"];
  vaciar($("#tituloVista"), def[1], h("small", { id: "subtituloVista" }, def[4]));
  document.title = `${def[1]} · Sistema comercial ERA`;
  return permitida;
}
function pintarSeccion() {
  const permitida = pintarTitulo();
  if (!permitida) {
    for (const [k] of VISTAS) $("#v-" + k).hidden = true;
    // La sección no permitida no se pinta ni conserva lo que tenía de otra persona
    vaciar($("#v-" + S.vista));
    $("#vacio").hidden = true;
    $("#filtros").hidden = true;
    vaciar($("#v-estado"), h("h2", { id: "noPermitida" }, "Esta sección no está disponible para tu rol"),
      h("p", {}, `Tu rol (${Fm.listaY(S.sesion.roles)}) no incluye «${(VISTAS.find(([k]) => k === S.vista) || [])[1] || "esta sección"}». Usa el menú para ir a las secciones que sí tienes.`),
      h("button", { class: "btn btn-primary", type: "button", id: "btnIrTablero", onclick: () => ctx.irA("tablero") }, "Ir al tablero general"));
    $("#v-estado").hidden = false;
    // N16: el foco llega al contenido, como en las demás vistas
    $("#principal").focus({ preventScroll: true });
    anunciar("Esta sección no está disponible para tu rol.");
    return;
  }
  if ($("#noPermitida")) $("#v-estado").hidden = true;
  const foco = recordarFoco(), desplegables = () => $$(`#v-${S.vista} details`);
  // «Ver los datos de la gráfica» sigue abierto al repintar la misma sección: cambio de tamaño, «Actualizar» o un filtro
  const abiertos = $("#principal").dataset.vista === S.vista ? desplegables().filter(d => d.open).map(claveDesplegable) : [];
  pintarFiltros();
  const F = ctx.filtradas();
  const vacio = sinElementos(F);
  $("#vacio").hidden = !vacio;
  for (const [k] of VISTAS) $("#v-" + k).hidden = k !== S.vista || vacio;
  // Sin nada que cumpla los filtros la vista no se pinta: el contador no conserva el de la vista anterior
  if (vacio) { S.conteoVista = null; pintarConteo(); if (foco) $("#btnQuitarVacio")?.focus(); return; }
  vistas[S.vista](F);
  for (const d of desplegables()) if (abiertos.includes(claveDesplegable(d))) d.open = true;
  devolverFoco(foco);
}

/* ---------- Tema y controles ---------- */
function pintarTema() {
  const oscuro = ctx.temaOscuro();
  vaciar($("#btnTema"), icono(oscuro ? "sol" : "luna"));
  $("#btnTema").setAttribute("aria-label", oscuro ? "Cambiar al tema claro" : "Cambiar al tema oscuro");
}
function conectarControles() {
  const tema = leerPref("tema");
  document.documentElement.dataset.bsTheme = tema === "dark" || (tema == null && matchMedia("(prefers-color-scheme: dark)").matches) ? "dark" : "light";
  pintarTema();
  $("#btnTema").addEventListener("click", () => fundir(() => {
    const nuevo = ctx.temaOscuro() ? "light" : "dark";
    document.documentElement.dataset.bsTheme = nuevo; guardarPref("tema", nuevo); pintarTema();
    if (S.vista === "tablero") render(); // sus gráficas llevan el color en el programa; lo demás sale de la hoja de estilos
  }));
  if (leerPref("menuFijo") === "1") $("#app").classList.add("fijado");
  pintarFijar();
  conectarMenuRecogido();
  // Sin fundido: todo el contenido se recorre 180 píxeles y durante el fundido se leería doble (MV-13 corregido). Al plegarlo con el
  // ratón se pliega en ese momento, igual que al elegir una sección; con el teclado sigue abierto mientras tenga el foco
  $("#btnFijar").addEventListener("click", e => { const f = $("#app").classList.toggle("fijado"); guardarPref("menuFijo", f ? "1" : "0"); pintarFijar(); if (!f && e.detail) $("#lateral").classList.add("recogido"); if (SEGUN_ANCHO.has(S.vista)) render(); });
  for (const [id, trazo, nombre] of [["#ligaManual", "manual", "Manual de uso"], ["#btnReportar", "reportar", "Reportar un problema"]]) { vaciar($(id), icono(trazo), h("span", { class: "sc-etq" }, nombre)); $(id).title = nombre; }
  $("#btnReportar").addEventListener("click", () => { cerrarMenuMovil(); ctx.reportar(); });
  vaciar($("#btnMenu"), icono("menu"));
  $("#btnMenu").addEventListener("click", () => abrirMenuMovil(true));
  $("#velo").addEventListener("click", cerrarMenuMovil);
  $$("#filtros select").forEach(s => s.addEventListener("change", () => filtrar({ [s.dataset.f]: s.value || null })));
  $("#btnQuitar").addEventListener("click", quitarFiltros);
  $("#btnQuitarVacio").addEventListener("click", quitarFiltros);
  $("#btnFiltros").addEventListener("click", e => { const a = $("#filtros").classList.toggle("abierto"); e.currentTarget.setAttribute("aria-expanded", String(a)); pintarFiltros(); });
  $("#btnActualizar").addEventListener("click", () => { if (!S.cargando) cargar({ silencioso: true, animar: true }); });
  $("#btnReintentar").addEventListener("click", () => { if (!S.cargando) cargar({ silencioso: true, animar: true, foco: true }); });
  $("#btnEntrar").addEventListener("click", ctx.iniciarSesion);
  $("#btnSesion").addEventListener("click", () => S.auth.cerrarSesion());
  $("#drCerrar").addEventListener("click", () => cerrarPanel(true));
  $("#scrim").addEventListener("click", () => cerrarPanel(true));
  document.addEventListener("keydown", e => { if (e.key === "Tab") requestAnimationFrame(() => mostrarFoco(document.activeElement)); });
  // El encabezado fijo mide uno o dos renglones según el ancho: lo que la página acomoda se detiene debajo de él
  new ResizeObserver(([{ target: c }]) => { document.documentElement.style.scrollPaddingTop = getComputedStyle(c).position === "sticky" ? `${c.offsetHeight + 8}px` : ""; }).observe($(".sc-cabecera"));
  document.addEventListener("keydown", e => {
    if (e.key === "Escape" && panelAbierto()) cerrarPanel(true);
    else if (e.key === "Escape" && $("#app").classList.contains("menu-abierto")) cerrarMenuMovil();
    if (e.key === "Tab" && panelAbierto()) {
      const f = $$("#drawer button:not([disabled]), #drawer a[href], #drawer input, #drawer select, #drawer textarea").filter(el => el.offsetParent !== null);
      if (!f.length) return;
      const a = f[0], z = f[f.length - 1];
      if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); }
      else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
    }
  });
  window.addEventListener("hashchange", () => { if (!S.D) return; leerDireccion(); pintarMenu(); render(); });
  window.addEventListener("beforeprint", () => { terminarCambios(); if (S.D && S.vista !== "reporte") mostrarVista("reporte"); });
  let reloj;
  window.addEventListener("resize", () => { if (!$("#btnMenu").offsetWidth) cerrarMenuMovil(); clearTimeout(reloj); reloj = setTimeout(() => { if (S.D && SEGUN_ANCHO.has(S.vista)) render(); }, 250); });
}

/* ---------- Cierre por inactividad (requisito R01) ---------- */
function iniciarVigilancia() {
  const cfg = S.config.sesion || { inactividadMin: 15, avisoSegundos: 60 };
  let limiteMs = cfg.inactividadMin * 60000;
  // Sólo en la demostración y en el ambiente local: «?inactividad=<segundos>» acorta el plazo para la prueba
  const prueba = ["demo", "local"].includes(S.config.modo) ? Number(new URLSearchParams(location.search).get("inactividad")) : 0;
  if (prueba > 0) limiteMs = prueba * 1000;
  const avisoMs = Math.min(cfg.avisoSegundos * 1000, limiteMs / 2);
  S.vigilancia = vigilarInactividad({ limiteMs, avisoMs, cerrar: () => cerrarPorInactividad(limiteMs) });
}
async function cerrarPorInactividad(limiteMs) {
  cerrarPanel();
  cerrarMenuMovil();
  // Se borran los datos de la pantalla y de la memoria de la página (también lo que se estaba capturando), y luego el token
  S.D = null; S.crudo = null; ctx.olvidarBorradores();
  for (const [k] of VISTAS) vaciar($("#v-" + k));
  turno++; ultima = null; // una lectura que siga en camino ya no trae nada a la página
  $("#avisoLectura").hidden = true; vaciar($("#avisoTardio")); $("#avisoTardio").hidden = true;
  // También son datos lo que decía la ficha abierta, las opciones de los filtros (nombres de responsables), el contador y el anuncio
  for (const e of $$("#drTitulo, #drSub, #drCuerpo, #conteo, #anuncio, #sesionNombre, #sesionRoles, [data-hora], #filtros select")) vaciar(e);
  vaciar($("#menu")); vaciar($("#tituloVista"));
  $("#btnActualizar").hidden = true; $("#sesion").hidden = true; $("#rolSel").hidden = true; $("#btnSesion").hidden = true;
  history.replaceState(null, "", location.pathname + location.search);
  await S.auth.olvidar();
  S.sesion = null;
  pantallaAcceso("inactividad", {
    titulo: "La sesión se cerró por inactividad",
    texto: `Pasaron ${limiteMs % 60000 === 0 ? Fm.plural(limiteMs / 60000, "minuto", "minutos") : Fm.plural(Math.round(limiteMs / 1000), "segundo", "segundos")} sin actividad. Por seguridad se borraron de la pantalla los datos y la sesión de acceso; lo que no se guardó se perdió.`,
    acciones: [["demo", "local"].includes(S.config.modo)
      ? h("button", { class: "btn btn-primary btn-lg", type: "button", id: "btnVolverEntrar", onclick: () => location.reload() }, "Volver a entrar")
      : botonMicrosoft(() => S.auth.iniciarSesion(), "btnVolverEntrar")]
  });
  document.title = "Sesión cerrada · Sistema comercial ERA";
  document.body.dataset.listo = "inactividad";
}

function aplicarSesion(sesion) {
  S.sesion = sesion;
  vaciar($("#avisoTardio")); $("#avisoTardio").hidden = true;
  S.permisos = M.permisosInterfaz(sesion.roles);
  pintarSesion();
}

// Selector «Ver como» de la demostración y del ambiente local de pruebas: cambia la persona inventada (y con ella el rol) sin
// salir de la página. En los ambientes con Microsoft Entra ID no existe
function conectarSelectorPersonas(etiqueta) {
  const sel = $("#selRol");
  $("#rolSel span").textContent = etiqueta;
  sel.setAttribute("aria-label", etiqueta);
  const actual = S.auth.actual?.();
  vaciar(sel, S.auth.usuarios().map(u => h("option", { value: u.oid, selected: u.oid === actual }, `${u.roles.length ? Fm.listaY(u.roles) : "Sin rol"}: ${u.nombre}`)));
  $("#rolSel").hidden = false;
  sel.addEventListener("change", async () => {
    cerrarPanel();
    ctx.olvidarBorradores?.();
    aplicarSesion(S.auth.cambiarUsuario(sel.value));
    if (!S.permisos.consultar) {
      S.D = null; $("#btnActualizar").hidden = true; vaciar($("#menu"));
      // El encabezado no sigue con el título de la sección anterior encima del aviso (recorrido local del 21 de diciembre de 2026)
      vaciar($("#tituloVista"), "Sin rol asignado", h("small", { id: "subtituloVista" }, "Tu cuenta no tiene acceso a ninguna sección"));
      document.title = "Sin rol asignado · Sistema comercial ERA";
      estadoPagina("Tu cuenta no tiene un rol en el sistema comercial", "Pide al administrador que te asigne Registra o Consulta en la aplicación de Microsoft Entra ID.");
      document.body.dataset.listo = "sinrol";
      return;
    }
    if (!vistasDelRol().some(([k]) => k === S.vista)) S.vista = "tablero";
    pintarMenu();
    escribirDireccion();
    await cargar({ silencioso: true, conservar: false });
    anunciar(`Ahora ves el sistema como ${S.sesion.nombre}.`);
  });
}

async function iniciar() {
  conectarControles();
  try {
    S.config = configuracion();
    S.esquema = await (await fetch("esquema/listas.json", { cache: "no-store" })).json();
  } catch (e) {
    pantallaAcceso("error", { titulo: "No se pudo abrir el sistema comercial", texto: "La página no pudo leer su configuración. Vuelve a cargarla; si se repite, avisa al administrador del sistema comercial.", acciones: [h("button", { class: "btn btn-primary", type: "button", id: "btnRecargar", onclick: () => location.reload() }, "Volver a cargar")], detalle: `Detalle para el administrador: config/ o esquema/listas.json · ${String(e?.message || e)}` });
    document.body.dataset.listo = "error";
    return;
  }
  const C = S.config;
  const franja = $("#franjaAmbiente");
  let fetchFlujos;
  if (C.modo === "demo") {
    const latencia = Number(new URLSearchParams(location.search).get("latencia") ?? C.demo.latenciaFlujosMs);
    S.servidor = crearServidorSimulado({ esquema: S.esquema, base: C.graph.base, sitio: C.sharepoint.sitio, listas: C.sharepoint.listas, tamanoPagina: C.demo.tamanoPagina, latenciaMs: C.demo.latenciaMs, hoyDia: S.corte });
    S.flujosSim = crearFlujosSimulados({ servidor: S.servidor, esquema: S.esquema, base: C.graph.base, sitio: C.sharepoint.sitio, listas: C.sharepoint.listas, latenciaMs: latencia, hoyIso: () => Fm.isoDeDia(S.corte) });
    S.auth = crearAutenticacionDemo(S.servidor);
    fetchFlujos = S.flujosSim.fetch;
    const masInfo = h("p", { class: "franja-mas", id: "franjaMas", hidden: true }, "Las reglas son las mismas del sistema real: personas permitidas, validación de los datos, control de versión e historial de movimientos. Nada se guarda: al recargar la página los datos vuelven a su estado inicial.");
    const btnMas = h("button", { type: "button", class: "lnk", id: "btnFranjaMas", "aria-expanded": "false", "aria-controls": "franjaMas", onclick: e => { masInfo.hidden = !masInfo.hidden; e.currentTarget.setAttribute("aria-expanded", String(!masInfo.hidden)); e.currentTarget.textContent = masInfo.hidden ? "Más información" : "Menos información"; } }, "Más información");
    vaciar(franja, h("b", { class: "franja-largo" }, "Demostración con datos inventados."), h("span", { class: "franja-nada" }, "Nada se guarda."), h("b", { class: "franja-corto" }, "Datos inventados; nada se guarda."), btnMas, $("#rolSel"), masInfo);
    franja.classList.add("compacta");
    franja.hidden = false;
    conectarSelectorPersonas("Ver como (demostración)");
    // Ganchos de la prueba automática: sólo existen en modo de demostración y sólo exponen datos inventados
    window.sistemaComercialDemo = {
      exportarListas: () => S.servidor.exportarListas(), corte: () => Fm.isoDeDia(S.corte), ejecuciones: () => S.flujosSim.ejecuciones(),
      // Hace que SharePoint simulado responda 429 o 503 en las siguientes solicitudes (estado «sin conexión»)
      limitar: o => S.servidor.limitar(o),
      // El siguiente guardado se hace completo y su respuesta espera a «f», o se pierde si «f» lanza un error (R1)
      alGuardar: f => S.flujosSim.alGuardar(f),
      // Llamada directa a un flujo como si alguien manipulara la página (la identidad es la de la sesión)
      async flujo(nombre, cuerpo) {
        const r = await S.flujosSim.fetch(C.flujos.urls[nombre], { method: "POST", headers: { authorization: `Bearer ${await S.auth.obtenerToken()}`, "content-type": "application/json" }, body: JSON.stringify(cuerpo ?? {}) });
        const t = await r.text(); return { estado: r.status, cuerpo: t ? JSON.parse(t) : null };
      },
      // Escritura directa a SharePoint por Graph, saltándose el flujo: SharePoint debe negarla
      async graphDirecto(metodo, ruta, cuerpo) {
        const r = await S.servidor.fetch(C.graph.base + ruta.replace("{sitio}", S.servidor.sitioId), { method: metodo, headers: { authorization: `Bearer ${await S.auth.obtenerToken()}`, "content-type": "application/json" }, body: cuerpo ? JSON.stringify(cuerpo) : undefined });
        const t = await r.text(); return { estado: r.status, cuerpo: t ? JSON.parse(t) : null };
      }
    };
  } else if (C.autenticacion === "local") {
    // Ambiente local de pruebas: la API en Docker en el equipo y una persona inventada por rol, sin Entra ID (sólo en 127.0.0.1)
    try { S.auth = crearAutenticacionLocal(C); } catch (e) { pantallaAcceso("error", { titulo: "Este ambiente sólo funciona en el equipo", texto: "El ambiente local de pruebas se abre en http://127.0.0.1:18093/ después de arrancarlo con comercial/pruebas_locales/arrancar.py.", detalle: String(e.message) }); document.body.dataset.listo = "error"; return; }
    fetchFlujos = (...a) => fetch(...a);
    vaciar(franja, h("b", { class: "franja-largo" }, `${C.etiqueta}.`), h("span", { class: "franja-nada" }, "La API y la base corren en este equipo; lo que guardes queda en la base local."), h("b", { class: "franja-corto" }, "Ambiente local; datos inventados."), $("#rolSel"));
    franja.classList.add("compacta");
    franja.hidden = false;
    conectarSelectorPersonas("Ver como (ambiente local)");
  } else {
    // La autenticación inyectada (sólo copia local de la prueba contra los flujos reales) no usa Entra ID desde la página
    const inyectada = C.autenticacion === "inyectada";
    const faltan = pendientesDeConfiguracion(C).filter(f => !(inyectada && f.startsWith("entra.")));
    if (faltan.length) {
      pantallaAcceso("configuracion", { titulo: "Configuración incompleta", texto: "El sistema comercial todavía no está listo en este ambiente. Avisa al administrador del sistema comercial.", detalle: `Detalle para el administrador (ambiente «${C.nombre}»): faltan ${Fm.listaY(faltan)}.` });
      document.body.dataset.listo = "configuracion";
      return;
    }
    if (C.etiqueta) { vaciar(franja, h("b", {}, C.etiqueta + "."), " Los datos de este ambiente no son los de producción."); franja.hidden = false; }
    try { S.auth = inyectada ? crearAutenticacionInyectada(C) : crearAutenticacion(C); } catch (e) { pantallaAcceso("error", { titulo: "No se cargó el inicio de sesión", texto: "La página no pudo cargar el componente de inicio de sesión de Microsoft. Recarga la página; si se repite, avisa al administrador del sistema comercial.", detalle: String(e.message) }); document.body.dataset.listo = "error"; return; }
    fetchFlujos = (...a) => fetch(...a);
  }
  let sesion;
  try { sesion = await S.auth.iniciar(); }
  catch (e) {
    console.warn("Inicio de sesión:", e?.errorCode || e);
    const tipo = clasificarErrorAcceso(e);
    if (tipo === "consentimiento") { pantallaConsentimiento(e); return; }
    if (tipo === "sinasignacion") {
      pantallaAcceso("sinasignacion", { titulo: "Tu cuenta no tiene acceso al sistema comercial", texto: "Microsoft confirmó tu cuenta, pero no estás entre las personas asignadas al sistema. Pide acceso al administrador del sistema comercial.", acciones: [botonMicrosoft(() => S.auth.iniciarSesion())], nota: "Si entraste con otra cuenta, vuelve a iniciar sesión y elige la de ERA.", detalle: "Código de Microsoft: AADSTS50105" });
      document.body.dataset.listo = "sinrol";
      return;
    }
    pantallaAcceso("error", { titulo: "No se pudo iniciar sesión", texto: "Microsoft no completó el inicio de sesión. Vuelve a intentarlo; si se repite, avisa al administrador del sistema comercial.", acciones: [botonMicrosoft(() => S.auth.iniciarSesion())], detalle: e?.errorCode ? `Código de Microsoft: ${e.errorCode}` : "" });
    document.body.dataset.listo = "sesion";
    return;
  }
  if (!sesion) {
    pantallaAcceso("entrar", {
      titulo: "Inicia sesión",
      texto: "Entra con tu cuenta profesional o educativa de ERA, la misma de Outlook y Teams.",
      acciones: [botonMicrosoft(() => S.auth.iniciarSesion())],
      nota: "Sólo entran las personas asignadas al sistema comercial."
    });
    document.body.dataset.listo = "sesion";
    return;
  }
  aplicarSesion(sesion);
  if (!S.permisos.consultar) {
    pantallaAcceso("sinrol", { titulo: "Tu cuenta no tiene un rol en el sistema comercial", texto: `Entraste como ${sesion.nombre}, pero tu cuenta no tiene asignado Registra ni Consulta. Pide al administrador del sistema comercial que te asigne uno.`, acciones: [h("button", { class: "btn btn-lg", type: "button", id: "btnOtraCuenta", onclick: () => S.auth.cerrarSesion() }, "Entrar con otra cuenta")] });
    document.body.dataset.listo = "sinrol";
    return;
  }
  mostrarSistema();
  S.flujos = crearClienteFlujos({ urls: C.flujos.urls, obtenerToken: () => S.auth.obtenerToken(), fetch: fetchFlujos, esquema: S.esquema, tiempoLimiteMs: C.flujos.tiempoLimiteMs });
  const fichas = crearFichas(ctx);
  Object.assign(ctx, { flujos: S.flujos, esquema: S.esquema, config: C, ...fichas });
  const registro = crearRegistro(ctx), incidencia = crearIncidencia(ctx);
  Object.assign(ctx, { formulario: registro.editar, entrarARegistro: registro.entrar, olvidarBorradores: () => { registro.olvidar(); incidencia.olvidar(); }, reportar: incidencia.abrir });
  const registros = crearRegistros(ctx);
  ctx.verPorCompletar = lista => { registros.verPorCompletar(lista); return ctx.irA("registros"); };
  const consulta = crearVistasConsulta(ctx);
  ctx.itemAgenda = consulta.itemAgenda;
  vistas = { ...consulta, tablero: crearTablero(ctx).vista, registro: registro.vista, registros: registros.vista };
  leerDireccion();
  if (!vistasDelRol().some(([k]) => k === S.vista)) S.vista = "tablero";
  pintarMenu();
  escribirDireccion();
  iniciarVigilancia();
  await cargar();
}

iniciar();
