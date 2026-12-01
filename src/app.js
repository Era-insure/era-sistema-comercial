// Arranque y navegación del sistema comercial. Elige el modo por configuración (demostración o
// SharePoint), inicia sesión, lee las listas por el flujo RC_Consultar, calcula con el modelo y
// pinta la vista del rol. Toda escritura pasa por el flujo RC_Guardar. No guarda datos de negocio
// en el navegador: sólo el tema y si el menú lateral queda fijo.
import { configuracion, pendientesDeConfiguracion } from "../config/config.js";
import { crearAutenticacion, crearAutenticacionDemo, crearAutenticacionInyectada } from "./auth.js";
import { crearClienteFlujos, ErrorFlujo, mensajeFlujo } from "./flujos.js";
import { crearServidorSimulado } from "./simulado/servidor.js";
import { crearFlujosSimulados } from "./simulado/flujos.js";
import * as M from "./modelo.js";
import * as Fm from "./formato.js";
import { h, vaciar, $, $$, icono, cerrarPanel, panelAbierto, anunciar } from "./dom.js";
import { crearFichas } from "./vistas/fichas.js";
import { crearVistasConsulta } from "./vistas/consulta.js";
import { crearTablero } from "./vistas/tablero.js";
import { crearRegistro } from "./vistas/registro.js";
import { crearRegistros } from "./vistas/registros.js";
import { vigilarInactividad } from "./inactividad.js";

// Vista, título, permiso que la muestra, ícono y subtítulo
const VISTAS = [
  ["tablero", "Tablero general", "consultar", "tablero", "Cifras, embudo, cartera, renovaciones y actividad"],
  ["oportunidades", "Oportunidades", "consultar", "embudo", "Embudo y tablero por etapa"],
  ["cuentas", "Cuentas", "consultar", "cuentas", "Clientes, prospectos y aliados"],
  ["actividades", "Actividades", "consultar", "actividades", "Reuniones, llamadas y correos"],
  ["renovaciones", "Renovaciones y alertas", "consultar", "alertas", "Vencimientos de contratos y próximos pasos"],
  ["registro", "Nuevo registro", "capturar", "nuevo", "Alta y edición de oportunidades, cuentas, contactos, actividades y contratos"],
  ["registros", "Registros y descargas", "consultar", "registros", "Búsqueda, orden y descarga a Excel o a texto separado por comas"],
  ["reporte", "Reporte para Dirección", "consultar", "reporte", "Una hoja con los filtros aplicados"]
];
const CON_FILTROS = new Set(["tablero", "oportunidades", "cuentas", "actividades", "renovaciones", "registros", "reporte"]);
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
  irA: (vista, filtros) => { if (filtros) Object.assign(S.filtros, filtros); cerrarPanel(); mostrarVista(vista); },
  alternarFiltro: (k, v) => { S.filtros[k] = S.filtros[k] === v ? null : v; escribirDireccion(); render(); anunciarConteo(); },
  recargar: () => cargar({ silencioso: true }),
  textoFiltros: () => { const a = M.FILTROS.filter(([k]) => S.filtros[k] != null).map(([k, t]) => `${t}: ${S.filtros[k]}`); return a.length ? a.join("; ") : "Ninguno"; },
  mensajeError: e => (e instanceof ErrorFlujo ? mensajeFlujo(e) : String(e?.message || e)),
  temaOscuro: () => document.documentElement.dataset.bsTheme === "dark",
  quitarFiltros: () => quitarFiltros()
};
// N2: antes de que «Quitar filtros» se deshabilite, el foco pasa al primer filtro (destino visible y anunciado)
function quitarFiltros() {
  const desdeBoton = document.activeElement && ["btnQuitar", "btnQuitarVacio", "btnQuitarDesdeVacio"].includes(document.activeElement.id);
  if (desdeBoton) $('select[data-f="responsable"]')?.focus();
  for (const k in S.filtros) S.filtros[k] = null; escribirDireccion(); render(); anunciarConteo();
  if (desdeBoton) { const s = $('select[data-f="responsable"]'); if (s && s.offsetParent) s.focus(); else $("#principal").focus({ preventScroll: true }); }
}

/* ---------- Estados de la página ---------- */
function estadoPagina(titulo, texto, { boton, detalle, progreso } = {}) {
  for (const [k] of VISTAS) $("#v-" + k).hidden = true;
  $("#vacio").hidden = true;
  vaciar($("#v-estado"), h("h2", {}, titulo), h("p", {}, texto), progreso ? h("div", { class: "progreso", "aria-hidden": "true" }, h("span")) : null,
    detalle ? h("p", { class: "detalle-tecnico" }, detalle) : null, boton ? h("button", { class: "btn btn-primary btn-lg", type: "button", onclick: boton.accion }, boton.texto) : null);
  $("#v-estado").hidden = false;
  $("#filtros").hidden = true;
}

/* ---------- Lectura por el flujo RC_Consultar ---------- */
async function cargar({ silencioso = false } = {}) {
  S.cargando = true;
  document.body.dataset.listo = "cargando";
  if (silencioso && S.D) $("#actualizando").hidden = false;
  else estadoPagina("Leyendo los datos", S.config.modo === "demo" ? "Datos inventados de la demostración." : "Se leen cuentas, oportunidades, actividades, contratos y catálogos.", { progreso: true });
  try {
    S.crudo = await S.flujos.consultar({ conContactos: S.permisos.verContactos });
    S.D = M.prepararDatos(S.crudo, { corte: S.corte, moneda: S.config.tablero.moneda });
    $("#v-estado").hidden = true;
    $("#btnActualizar").hidden = false;
    render();
    document.body.dataset.listo = "1";
  } catch (e) {
    console.warn("Lectura por el flujo de consulta:", e?.codigo || e?.estado || e);
    S.D = null;
    const err = e instanceof ErrorFlujo ? e : new ErrorFlujo({ estado: 0, mensaje: String(e?.message || e) });
    if (err.sinPermiso) estadoPagina("Sin permiso para consultar", "El sistema no reconoce tu cuenta. Pide al administrador que te dé acceso.", { detalle: err.codigo, boton: { texto: "Volver a intentar", accion: () => cargar() } });
    else if (err.codigo === "red") estadoPagina("Sin conexión con el sistema", mensajeFlujo(err), { boton: { texto: "Volver a intentar", accion: () => cargar() } });
    else estadoPagina("No se pudieron leer los datos", mensajeFlujo(err), { detalle: err.codigo, boton: { texto: "Volver a intentar", accion: () => cargar() } });
    document.body.dataset.listo = "error";
  } finally {
    S.cargando = false;
    $("#actualizando").hidden = true;
  }
}

/* ---------- Barra lateral, cabecera y filtros ---------- */
const vistasDelRol = () => VISTAS.filter(([, , p]) => S.permisos[p]);
function pintarMenu() {
  vaciar($("#menu"), vistasDelRol().map(k0 => definicionVista(k0[0])).map(([k, t, , ic]) => h("button", { type: "button", class: "sc-item", id: `menu-${k}`, dataset: { v: k }, title: t, "aria-current": k === S.vista ? "page" : null, onclick: () => { mostrarVista(k); cerrarMenuMovil(); } }, icono(ic), h("span", { class: "sc-etq" }, t))));
}
function pintarFijar() {
  const fijo = $("#app").classList.contains("fijado");
  const b = $("#btnFijar");
  vaciar(b, icono("fijar"), h("span", { class: "sc-etq" }, fijo ? "Plegar el menú" : "Fijar el menú abierto"));
  b.setAttribute("aria-pressed", String(fijo));
  b.title = fijo ? "Plegar el menú" : "Fijar el menú abierto";
}
function cerrarMenuMovil() { $("#app").classList.remove("menu-abierto"); $("#velo").hidden = true; $("#btnMenu").setAttribute("aria-expanded", "false"); }
function pintarSesion() {
  $("#sesion").hidden = false;
  $("#sesionNombre").textContent = S.sesion.nombre;
  $("#sesionRoles").textContent = S.sesion.roles.length ? `Rol: ${Fm.listaY(S.sesion.roles)}` : "Sin rol asignado";
  $("#btnSesion").hidden = S.config.modo === "demo";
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
    vaciar(sel, h("option", { value: "" }, "Todos"), opciones.map(o => h("option", { value: o, selected: o === S.filtros[k] }, o)));
    sel.closest(".fld").classList.toggle("activo", S.filtros[k] != null);
  }
  const n = ctx.filtradas().oportunidades.length;
  $("#conteo").textContent = `${Fm.numero(n)} de ${Fm.plural(S.D.oportunidades.length, "oportunidad", "oportunidades")}`;
  const activos = M.FILTROS.filter(([k]) => S.filtros[k] != null).length;
  $("#btnQuitar").disabled = !activos;
  const abierto = $("#filtros").classList.contains("abierto");
  $("#btnFiltros").textContent = (abierto ? "Ocultar filtros" : "Mostrar filtros") + (activos ? ` (${activos} ${activos === 1 ? "activo" : "activos"})` : "");
}
const anunciarConteo = () => { if (S.D) anunciar(`Mostrando ${ctx.filtradas().oportunidades.length} de ${S.D.oportunidades.length} oportunidades.`); };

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
  render();
  if (foco) $("#principal").focus({ preventScroll: true });
}
// Título y subtítulo según el rol: quien no descarga ve «Registros» sin la promesa de descargas (N5)
function definicionVista(k) {
  const def = VISTAS.find(([x]) => x === k);
  if (k === "registros" && !S.permisos.descargar) return [def[0], "Registros", def[2], def[3], "Búsqueda y orden de los registros"];
  return def;
}
// N2: qué control tenía el foco antes de repintar, para devolverlo al mismo control (o a uno visible)
function recordarFoco() {
  const a = document.activeElement;
  if (!a || a === document.body || !$("#principal").contains(a)) return null;
  const fila = a.closest("tr[data-clave]"), tabla = a.closest("table[id]");
  return { id: a.id || null, tabla: tabla?.id || null, clave: fila?.dataset.clave ?? null, kpi: a.dataset?.kpi || null };
}
function devolverFoco(f) {
  if (!f) return;
  let destino = null;
  if (f.tabla && f.clave != null) {
    const t = document.getElementById(f.tabla);
    if (t) { const d = t.closest("details"); if (d) d.open = true; destino = [...t.querySelectorAll("tr[data-clave]")].find(r => r.dataset.clave === f.clave)?.querySelector("button"); }
  }
  if (!destino && f.kpi) destino = $(`#kpis .kpi[data-kpi="${f.kpi}"]`);
  if (!destino && f.id) destino = document.getElementById(f.id);
  if (!destino || !destino.offsetParent) destino = $("#principal");
  destino.focus({ preventScroll: destino.id === "principal" });
}
function render() {
  if (!S.D) return;
  const permitida = vistasDelRol().some(([k]) => k === S.vista);
  const def = permitida ? definicionVista(S.vista) : [S.vista, "Sección no disponible", null, null, "Tu rol no incluye esta sección"];
  vaciar($("#tituloVista"), def[1], h("small", { id: "subtituloVista" }, def[4]));
  document.title = `${def[1]} · Sistema comercial ERA`;
  if (!permitida) {
    for (const [k] of VISTAS) $("#v-" + k).hidden = true;
    // La sección no permitida no se pinta ni conserva lo que tenía de otra persona
    vaciar($("#v-" + S.vista));
    $("#vacio").hidden = true;
    $("#filtros").hidden = true;
    vaciar($("#v-estado"), h("h2", { id: "noPermitida" }, "Esta sección no está disponible para tu rol"),
      h("p", {}, `Tu rol (${Fm.listaY(S.sesion.roles)}) no incluye «${(VISTAS.find(([k]) => k === S.vista) || [])[1] || "esta sección"}». Usa el menú para ir a las secciones que sí tienes.`),
      h("button", { class: "btn btn-primary", type: "button", id: "btnIrTablero", onclick: () => mostrarVista("tablero") }, "Ir al tablero general"));
    $("#v-estado").hidden = false;
    // N16: el foco llega al contenido, como en las demás vistas
    $("#principal").focus({ preventScroll: true });
    anunciar("Esta sección no está disponible para tu rol.");
    return;
  }
  if ($("#noPermitida")) $("#v-estado").hidden = true;
  const foco = recordarFoco();
  pintarFiltros();
  const F = ctx.filtradas();
  const vacio = CON_FILTROS.has(S.vista) && F.oportunidades.length + F.contratos.length === 0 && M.FILTROS.some(([k]) => S.filtros[k] != null);
  $("#vacio").hidden = !vacio;
  for (const [k] of VISTAS) $("#v-" + k).hidden = k !== S.vista || vacio;
  if (vacio) { if (foco) $("#btnQuitarVacio")?.focus(); return; }
  vistas[S.vista](F);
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
  $("#btnTema").addEventListener("click", () => {
    const nuevo = ctx.temaOscuro() ? "light" : "dark";
    document.documentElement.dataset.bsTheme = nuevo; guardarPref("tema", nuevo); pintarTema(); render();
  });
  if (leerPref("menuFijo") === "1") $("#app").classList.add("fijado");
  pintarFijar();
  $("#btnFijar").addEventListener("click", () => { const f = $("#app").classList.toggle("fijado"); guardarPref("menuFijo", f ? "1" : "0"); pintarFijar(); setTimeout(render, 220); });
  vaciar($("#btnMenu"), icono("menu"));
  $("#btnMenu").addEventListener("click", () => { const a = $("#app").classList.toggle("menu-abierto"); $("#velo").hidden = !a; $("#btnMenu").setAttribute("aria-expanded", String(a)); if (a) $("#menu .sc-item")?.focus(); });
  $("#velo").addEventListener("click", cerrarMenuMovil);
  $$("#filtros select").forEach(s => s.addEventListener("change", () => { S.filtros[s.dataset.f] = s.value || null; escribirDireccion(); render(); anunciarConteo(); }));
  $("#btnQuitar").addEventListener("click", quitarFiltros);
  $("#btnQuitarVacio").addEventListener("click", quitarFiltros);
  $("#btnFiltros").addEventListener("click", e => { const a = $("#filtros").classList.toggle("abierto"); e.currentTarget.setAttribute("aria-expanded", String(a)); pintarFiltros(); });
  $("#btnActualizar").addEventListener("click", () => cargar({ silencioso: true }));
  $("#btnSesion").addEventListener("click", () => S.auth.cerrarSesion());
  $("#drCerrar").addEventListener("click", cerrarPanel);
  $("#scrim").addEventListener("click", cerrarPanel);
  document.addEventListener("keydown", e => {
    if (e.key === "Escape" && panelAbierto()) cerrarPanel();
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
  window.addEventListener("beforeprint", () => { if (S.D && S.vista !== "reporte") mostrarVista("reporte"); });
  let reloj;
  window.addEventListener("resize", () => { clearTimeout(reloj); reloj = setTimeout(() => { if (S.D && ["tablero", "oportunidades", "registros"].includes(S.vista)) render(); }, 250); });
}

/* ---------- Cierre por inactividad (requisito R01) ---------- */
function iniciarVigilancia() {
  const cfg = S.config.sesion || { inactividadMin: 15, avisoSegundos: 60 };
  let limiteMs = cfg.inactividadMin * 60000;
  // Sólo en la demostración: «?inactividad=<segundos>» acorta el plazo para la prueba automática
  const prueba = S.config.modo === "demo" ? Number(new URLSearchParams(location.search).get("inactividad")) : 0;
  if (prueba > 0) limiteMs = prueba * 1000;
  const avisoMs = Math.min(cfg.avisoSegundos * 1000, limiteMs / 2);
  S.vigilancia = vigilarInactividad({ limiteMs, avisoMs, cerrar: () => cerrarPorInactividad(limiteMs) });
}
async function cerrarPorInactividad(limiteMs) {
  cerrarPanel();
  cerrarMenuMovil();
  // Se borran los datos de la pantalla y de la memoria de la página, y luego el token
  S.D = null; S.crudo = null;
  for (const [k] of VISTAS) vaciar($("#v-" + k));
  vaciar($("#menu")); vaciar($("#tituloVista"));
  $("#btnActualizar").hidden = true; $("#sesion").hidden = true; $("#rolSel").hidden = true; $("#btnSesion").hidden = true;
  history.replaceState(null, "", location.pathname + location.search);
  await S.auth.olvidar();
  S.sesion = null;
  estadoPagina("La sesión se cerró por inactividad",
    `Pasaron ${limiteMs % 60000 === 0 ? Fm.plural(limiteMs / 60000, "minuto", "minutos") : Fm.plural(Math.round(limiteMs / 1000), "segundo", "segundos")} sin actividad. Por seguridad se borraron de la pantalla los datos y la sesión de acceso; lo que no se guardó se perdió.`,
    { boton: { texto: "Volver a entrar", accion: () => (S.config.modo === "demo" ? location.reload() : S.auth.iniciarSesion()) } });
  document.title = "Sesión cerrada · Sistema comercial ERA";
  document.body.dataset.listo = "inactividad";
}

function aplicarSesion(sesion) {
  S.sesion = sesion;
  S.permisos = M.permisosInterfaz(sesion.roles);
  pintarSesion();
}

async function iniciar() {
  conectarControles();
  try {
    S.config = configuracion();
    S.esquema = await (await fetch("esquema/listas.json", { cache: "no-store" })).json();
  } catch (e) {
    estadoPagina("No se pudo leer la configuración", "Revisa que config/ y esquema/listas.json estén publicados junto con la página.", { detalle: String(e?.message || e) });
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
    $("#selRol").setAttribute("aria-label", "Ver como (demostración)");
    vaciar(franja, h("b", { class: "franja-largo" }, "Demostración con datos inventados."), h("span", { class: "franja-nada" }, "Nada se guarda."), h("b", { class: "franja-corto" }, "Datos inventados; nada se guarda."), btnMas, $("#rolSel"), masInfo);
    franja.classList.add("compacta");
    franja.hidden = false;
    const sel = $("#selRol");
    vaciar(sel, S.auth.usuarios().map(u => h("option", { value: u.oid }, `${u.roles.length ? Fm.listaY(u.roles) : "Sin rol"}: ${u.nombre}`)));
    $("#rolSel").hidden = false;
    sel.addEventListener("change", async () => {
      cerrarPanel();
      aplicarSesion(S.auth.cambiarUsuario(sel.value));
      if (!S.permisos.consultar) {
        S.D = null; $("#btnActualizar").hidden = true; vaciar($("#menu"));
        estadoPagina("Tu cuenta no tiene un rol en el sistema comercial", "Pide al administrador que te asigne Registra o Consulta en la aplicación de Microsoft Entra ID.");
        document.body.dataset.listo = "sinrol";
        return;
      }
      if (!vistasDelRol().some(([k]) => k === S.vista)) S.vista = "tablero";
      pintarMenu();
      await cargar({ silencioso: true });
      mostrarVista(S.vista, { foco: false });
      anunciar(`Ahora ves el sistema como ${S.sesion.nombre}.`);
    });
    // Ganchos de la prueba automática: sólo existen en modo de demostración y sólo exponen datos inventados
    window.sistemaComercialDemo = {
      exportarListas: () => S.servidor.exportarListas(), corte: () => Fm.isoDeDia(S.corte), ejecuciones: () => S.flujosSim.ejecuciones(),
      // Hace que SharePoint simulado responda 429 o 503 en las siguientes solicitudes (estado «sin conexión»)
      limitar: o => S.servidor.limitar(o),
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
  } else {
    // La autenticación inyectada (sólo copia local de la prueba contra los flujos reales) no usa Entra ID desde la página
    const inyectada = C.autenticacion === "inyectada";
    const faltan = pendientesDeConfiguracion(C).filter(f => !(inyectada && f.startsWith("entra.")));
    if (faltan.length) {
      estadoPagina("Configuración incompleta", `Faltan valores en la configuración del ambiente «${C.nombre}»: ${Fm.listaY(faltan)}. Se llenan al registrar la aplicación en Microsoft Entra ID y con los URL de los flujos (herramientas/configurar_flujos.py).`);
      document.body.dataset.listo = "configuracion";
      return;
    }
    if (C.etiqueta) { vaciar(franja, h("b", {}, C.etiqueta + "."), " Los datos de este ambiente no son los de producción."); franja.hidden = false; }
    try { S.auth = inyectada ? crearAutenticacionInyectada(C) : crearAutenticacion(C); } catch (e) { estadoPagina("No se cargó el inicio de sesión", String(e.message)); return; }
    fetchFlujos = (...a) => fetch(...a);
  }
  let sesion;
  try { sesion = await S.auth.iniciar(); }
  catch (e) {
    console.warn("Inicio de sesión:", e?.errorCode || e);
    estadoPagina("No se pudo iniciar sesión", "Microsoft Entra ID no completó el inicio de sesión. Vuelve a intentarlo; si se repite, avisa al administrador.", { detalle: e?.errorCode || "", boton: { texto: "Iniciar sesión", accion: () => S.auth.iniciarSesion() } });
    document.body.dataset.listo = "sesion";
    return;
  }
  if (!sesion) {
    estadoPagina("Inicia sesión con tu cuenta de ERA", "El sistema comercial usa tu cuenta de Microsoft 365. Sólo entran las personas asignadas a la aplicación.", { boton: { texto: "Iniciar sesión", accion: () => S.auth.iniciarSesion() } });
    document.body.dataset.listo = "sesion";
    return;
  }
  aplicarSesion(sesion);
  if (!S.permisos.consultar) {
    estadoPagina("Tu cuenta no tiene un rol en el sistema comercial", "Pide al administrador que te asigne Registra o Consulta en la aplicación de Microsoft Entra ID.");
    document.body.dataset.listo = "sinrol";
    return;
  }
  S.flujos = crearClienteFlujos({ urls: C.flujos.urls, obtenerToken: () => S.auth.obtenerToken(), fetch: fetchFlujos, esquema: S.esquema, tiempoLimiteMs: C.flujos.tiempoLimiteMs });
  const fichas = crearFichas(ctx);
  Object.assign(ctx, { flujos: S.flujos, esquema: S.esquema, config: C, ...fichas });
  const registro = crearRegistro(ctx);
  Object.assign(ctx, { formulario: registro.editar });
  const registros = crearRegistros(ctx);
  ctx.verPorCompletar = lista => { registros.verPorCompletar(lista); mostrarVista("registros"); };
  vistas = { ...crearVistasConsulta(ctx), tablero: crearTablero(ctx).vista, registro: registro.vista, registros: registros.vista };
  leerDireccion();
  if (!vistasDelRol().some(([k]) => k === S.vista)) S.vista = "tablero";
  pintarMenu();
  iniciarVigilancia();
  await cargar();
  if (S.D) mostrarVista(S.vista, { foco: false });
}

iniciar();
