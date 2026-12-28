// Arranque y navegación del sistema comercial. Elige el modo por configuración (demostración o
// SharePoint), inicia sesión, lee las listas por el flujo RC_Consultar, calcula con el modelo y
// pinta la vista del rol. Toda escritura pasa por el flujo RC_Guardar. No guarda datos de negocio
// en el navegador: sólo el tema y si el menú lateral queda fijo.
import { configuracion, pendientesDeConfiguracion } from "../config/config.js";
import { crearAutenticacion, crearAutenticacionDemo, crearAutenticacionInyectada, crearAutenticacionLocal, clasificarErrorAcceso, urlAprobacionAdministrador } from "./auth.js";
import { VERSION } from "./version.js";
import { crearClienteFlujos, CLAVE_MODELO, ErrorFlujo, mensajeFlujo } from "./flujos.js";
import { crearServidorSimulado } from "./simulado/servidor.js";
import { crearFlujosSimulados } from "./simulado/flujos.js";
import * as M from "./modelo.js";
import * as C from "./captura.js";
import { columnasDeLista } from "./datos.js";
import * as Fm from "./formato.js";
import { h, vaciar, repintar, $, $$, icono, cerrarPanel, panelAbierto, anunciar, fundir, fundirHacia, trasladar, velar, acomodar, bajoElEncabezado, sinMover, mostrarFoco, terminarCambios } from "./dom.js";
import { crearFichas } from "./vistas/fichas.js";
import { crearVistasConsulta } from "./vistas/consulta.js";
import { crearHoy } from "./vistas/hoy.js";
import { crearAnio } from "./vistas/anio.js";
import { crearTablero } from "./vistas/tablero.js";
import { crearRegistro } from "./vistas/registro.js";
import { crearRegistros } from "./vistas/registros.js";
import { crearTiempo } from "./vistas/tiempo.js";
import { crearIncidencia } from "./vistas/incidencia.js";
import { vigilarInactividad } from "./inactividad.js";

// Vista, título, permiso que la muestra e ícono
const VISTAS = [
  ["tablero", "Tablero general", "consultar", "tablero"],
  ["oportunidades", "Oportunidades", "consultar", "embudo"],
  ["cuentas", "Cuentas", "consultar", "cuentas"],
  ["actividades", "Actividades", "consultar", "actividades"],
  ["renovaciones", "Renovaciones y alertas", "consultar", "alertas"],
  ["registro", "Nuevo registro", "capturar", "nuevo"],
  ["registros", "Registros y descargas", "consultar", "registros"],
  ["reporte", "Reporte para Dirección", "consultar", "reporte"]
];
const CON_FILTROS = new Set(["tablero", "oportunidades", "cuentas", "actividades", "renovaciones", "registros", "reporte"]);
// Secciones cuyo dibujo depende del ancho: se vuelven a pintar al cambiar el tamaño de la ventana y al fijar el menú
const SEGUN_ANCHO = new Set(["tablero", "oportunidades", "registros"]);
const PREF = "sistemaComercialERA.";
const leerPref = k => { try { return localStorage.getItem(PREF + k); } catch { return null; } };
const guardarPref = (k, v) => { try { localStorage.setItem(PREF + k, v); } catch { /* sin almacenamiento */ } };

const HOY = Fm.dia(Fm.hoyIso());
// hoy: el día en que se abrió la página. corte: el día que se está viendo; de él salen los plazos, los vencidos y el semáforo. dia: ese mismo
// día cuando no es hoy. comparacion: las dos fechas que se comparan (src/vistas/tiempo.js)
const S = {
  config: null, esquema: null, auth: null, flujos: null, servidor: null, flujosSim: null, sesion: null, permisos: null,
  crudo: null, D: null, vista: "tablero", filtros: { responsable: null, pais: null, relacion: null, tipo: null, etapa: null },
  orden: { k: "id", dir: 1 }, buscar: "", plazo: null, subvista: "embudo", hoy: HOY, corte: HOY, dia: null, comparacion: null, cargando: false
};

/* ---------- Contexto compartido con las vistas ---------- */
const ctx = {
  S, M, Fm,
  filtradas: excepto => M.filtrar(S.D, S.filtros, excepto),
  // En otro día y al comparar sólo se consulta: lo que escribe no se ofrece (src/vistas/tiempo.js dice qué va en su lugar)
  enPasado: () => !!(S.dia || S.comparacion),
  puede: permiso => S.permisos[permiso] && !ctx.enPasado(),
  render: () => render(),
  // Con una ficha abierta se funde la página, para que la ficha salga por la derecha; sin ella es el mismo cambio de sección del menú
  irA: (vista, filtros, despues = () => {}) => {
    const cambio = () => { if (filtros) Object.assign(S.filtros, filtros); cerrarPanel(); mostrarVista(vista); despues(); };
    return panelAbierto() ? fundir(cambio) : fundirHacia(rumboA(vista), cambio, $("#principal"));
  },
  fundirPaso: (rumbo, fn) => fundirHacia(rumbo, fn, $("#zonaRegistro")),
  alternarFiltro: (k, v, ancla, sube) => filtrar({ [k]: S.filtros[k] === v ? null : v }, ancla, sube),
  fundir, fundirZona, trasladar,
  recargar: opciones => cargar({ silencioso: true, ...opciones }),
  // Quién es, en la lista de personas del sistema, la que tiene la sesión: su identificador, y como lo guarda el filtro de responsable
  miId: () => S.sesion?.idSitio || [...(S.D?.usuarios.values() || [])].find(u => String(u.correo).toLowerCase() === String(S.sesion?.usuario).toLowerCase())?.id || null,
  miPersona: () => { const id = ctx.miId(); return id == null ? null : String(id); },
  // Lo que el sistema acaba de confirmar queda en los datos que ya se tienen: se ve sin esperar a que se vuelva a leer todo (src/captura.js). En otro día
  // no se toca lo que se ve; se lee completo al volver a hoy
  ponerGuardado({ lista, campos, respuesta }) {
    if (ctx.enPasado()) { tiempo.guardadoFuera(); return; }
    if (!S.D) return;
    S.crudo = C.conGuardado(S.crudo, { lista, clave: CLAVE_MODELO[lista], columnas: columnasDeLista(S.esquema, lista), respuesta, campos, quien: S.sesion, hoy: S.hoy, ahora: new Date().toISOString() });
    S.D = preparar(S.crudo, { corte: S.hoy });
    ctx.recien = { lista, id: respuesta.id }; // la figura del año lo mueve a su lugar
  },
  avisar: (texto, opciones) => avisar(texto, opciones), retirarAviso: falla => retirarAviso(falla), capturaQuieta: () => false,
  // Cómo se lee un filtro. El de responsable guarda el identificador de la persona y se lee con el nombre que tiene en lo que está a la vista
  valorDeFiltro: k => (k === "responsable" ? nombreDePersona(S.filtros[k]) : S.filtros[k]),
  textoFiltros: () => { const a = M.FILTROS.filter(([k]) => S.filtros[k] != null).map(([k, t]) => `${t}: ${ctx.valorDeFiltro(k)}`); return a.length ? a.join("; ") : "Ninguno"; },
  iniciarSesion: () => S.auth.iniciarSesion(),
  mensajeError: e => (e instanceof ErrorFlujo ? mensajeFlujo(e) : String(e?.message || e)),
  temaOscuro: () => document.documentElement.dataset.bsTheme === "dark",
  // La respuesta de cada sección, sobre el marco: una frase que contesta a lo que se viene, con sus números que abren lo que los forma, y a la derecha lo
  // que se puede hacer o con qué se compara
  respuesta: ({ frase, apoyo = null, lado = null }) => h("div", { class: "casa-respuesta" }, h("div", { class: "casa-respuesta-cuerpo" },
    h("div", { class: "casa-dicho" }, h("p", { class: "casa-frase" }, frase), apoyo ? h("p", { class: "casa-apoyo" }, apoyo) : null), lado)),
  quitarFiltros: () => quitarFiltros()
};
const tiempo = crearTiempo(ctx, { preparar, ponerEstado, pintarEstado, estadoPagina, irASeccion, borrarDatos });
// El menú es vertical: una sección que está más abajo llega de abajo
const lugar = v => VISTAS.findIndex(([k]) => k === v);
const rumboA = v => (lugar(v) > lugar(S.vista) ? "baja" : lugar(v) < lugar(S.vista) ? "sube" : null);
// Un cambio dentro de la sección funde sólo su zona: la franja de filtros, el menú, las cifras y los demás controles quedan fuera y siguen
// recibiendo clics (estándar de movimiento 1.2.0, sección 6). En Oportunidades la zona es la tabla: las barras de las etapas también filtran, así
// que se actualizan en su lugar. Si entra o sale «Nada cumple estos filtros», cambia toda la sección. En el tablero no sale: la figura se queda, apagada, y lo dice ella
const sinElementos = (F = ctx.filtradas()) => !S.comparacion && CON_FILTROS.has(S.vista) && (S.vista !== "tablero" || !!sinEsaPersona()) && F.oportunidades.length + F.contratos.length === 0 && M.FILTROS.some(([k]) => S.filtros[k] != null);
function fundirZona(fn, zona = "#opTabla", rumbo = null) {
  if (S.comparacion && S.vista !== "registro") return fundir(fn, $("#vacio").hidden && !sinEsaPersona() ? $("#v-comparacion") : $("#principal"));
  const seccion = $(`#v-${S.vista}`);
  return fundirHacia(rumbo, fn, ($("#vacio").hidden && !sinElementos() ? $(zona, seccion) || $(".casa-zona", seccion) : null) || $("#principal"));
}
// Los valores se guardan en el momento del clic: cada uno cuenta aunque el cambio anterior todavía se esté fundiendo.
// ancla: la tarjeta de la gráfica pulsada; después de filtrar queda a la misma altura de la ventana (CM-06). sube: lo que viaja completo y el renglón que queda debajo
// del encabezado, cuando lo que se filtró no cabría a la vista
function filtrar(valores, ancla = null, sube = null) {
  Object.assign(S.filtros, valores); escribirDireccion();
  if (sube && !sinElementos()) return trasladar(sube.viaja, () => { render(); $("#principal").style.minHeight = ""; bajoElEncabezado(sube.renglon); anunciarConteo(); });
  return fundirZona(() => {
    const arriba = () => (ancla ? document.getElementById(ancla)?.getBoundingClientRect().top : null);
    const antes = arriba();
    render();
    // Si lo filtrado es tan corto que la página ya no puede bajar hasta ahí, se deja debajo el lugar que falta
    if (antes != null) acomodar(() => {
      const p = $("#principal");
      p.style.minHeight = "";
      if (arriba() == null) return;
      scrollBy(0, arriba() - antes);
      const falta = arriba() - antes;
      if (falta > 0.5) { p.style.minHeight = `${p.offsetHeight + falta}px`; scrollBy(0, falta); }
    });
    anunciarConteo();
  });
}
// N2: antes de que el control que se pulsó desaparezca, el foco pasa a uno que se queda: el primer filtro si el desplegable está abierto; si no, «Filtrar». Al
// quitar uno de los puestos pasa al que queda. Al comparar no hace falta: la comparación se dibuja otra vez y deja el foco en su título
function soltarFoco() {
  if (document.activeElement?.closest("#puestos, #vacio, #filtros .filtros-pie")) ($("#filtros").hidden ? $("#btnFiltros") : $('select[data-f="responsable"]')).focus({ preventScroll: true });
}
function quitarFiltros() { soltarFoco(); return filtrar(Object.fromEntries(M.FILTROS.map(([k]) => [k, null]))); }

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
// Al pulsarlo, el rayo de la entrada se carga mientras el navegador se va a la página de Microsoft; si no se pudo ir, el botón vuelve a pedirse
const botonMicrosoft = (accion, id = "btnMicrosoft") =>
  h("button", { class: "casa-acceso-ms", type: "button", id, onclick: async () => {
    window.casaAcceso?.estado("abriendo");
    try { await accion(); } catch (e) { window.casaAcceso?.estado("entrar"); throw e; }
  } }, logoMicrosoft(), h("span", {}, "Iniciar sesión con Microsoft"));

// estado: cargando, entrar, consentimiento, sinasignacion, sinrol, error, inactividad, configuracion
function pantallaAcceso(estado, { titulo, texto, acciones = [], detalle, progreso, nota } = {}) {
  const C = S.config;
  $("#app").hidden = true;
  $("#acceso").hidden = false;
  document.body.dataset.pantalla = "acceso";
  $("#acceso").dataset.estado = estado;
  $("#saltar").setAttribute("href", "#accesoPanel");
  const amb = $("#accesoAmbiente");
  if (C?.etiqueta) { amb.textContent = C.etiqueta; amb.hidden = false; } else amb.hidden = true;
  $("#accesoVersion").textContent = `Versión ${VERSION}`;
  vaciar($("#accesoCaja"),
    h("h1", {}, titulo), texto ? (Array.isArray(texto) ? texto.map(t => h("p", {}, t)) : h("p", {}, texto)) : null,
    acciones.length ? h("div", { class: "casa-acceso-acciones" }, acciones) : null,
    nota ? h("p", { class: "casa-acceso-nota" }, nota) : null,
    detalle ? h("p", { class: "casa-acceso-nota detalle-tecnico" }, detalle) : null);
  // La corriente llega al botón de Microsoft sólo si es lo que toca hacer; en los demás avisos el rayo se queda quieto
  window.casaAcceso?.estado(progreso ? "cargando" : acciones[0]?.classList.contains("casa-acceso-ms") ? "entrar" : "quieto");
  document.title = `${titulo} · Sistema comercial ERA`;
  const t = $("#accesoCaja h1");
  t.tabIndex = -1;
  if (!$("#acceso").contains(document.activeElement) || document.activeElement === document.body) t.focus({ preventScroll: true });
}
function mostrarSistema() {
  const ensenar = () => {
    $("#acceso").hidden = true;
    $("#app").hidden = false;
    document.body.dataset.pantalla = "sistema";
    $("#saltar").setAttribute("href", "#principal");
    document.title = "Sistema comercial ERA";
  };
  // El nombre viaja a su lugar en el menú y el índigo se recoge hasta el encabezado (mapa del director)
  if (window.casaAcceso) window.casaAcceso.abrir(ensenar, { nombre: ".casa-menu-marca .casa-menu-texto", logo: ".casa-menu-marca .casa-logo", marco: "#cabecera" }); else ensenar();
}
// Explica a la persona qué pedir y a quién: sólo un administrador global de Microsoft 365 lo concede, una vez para todos
function pantallaConsentimiento(e) {
  const C = S.config;
  const enlace = urlAprobacionAdministrador(C.entra);
  const codigo = (String(e?.errorMessage || "").match(/AADSTS\d+/) || [""])[0];
  const copiar = h("button", { class: "casa-boton casa-boton--accion", type: "button", id: "btnCopiarAprobacion", onclick: async ev => {
    const boton = ev.currentTarget;
    const texto = `Hola. Para usar el sistema comercial de ERA hace falta aprobar, una sola vez y para toda la organización, la aplicación «ERA Sistema Comercial» en Microsoft 365. Abre este enlace con tu cuenta de administrador global y elige «Aceptar»: ${enlace}\nTambién se puede hacer en el centro de administración de Microsoft Entra: Aplicaciones empresariales › ERA Sistema Comercial › Permisos › Conceder consentimiento de administrador.`;
    try { await navigator.clipboard.writeText(texto); boton.textContent = "Mensaje copiado"; anunciar("Se copió el mensaje para el administrador."); }
    catch {
      boton.textContent = "Copia el mensaje del cuadro";
      if (!$("#mensajeAprobacion")) {
        const area = h("textarea", { id: "mensajeAprobacion", class: "casa-entrada ac-mensaje", readonly: true, rows: "6", "aria-label": "Mensaje para el administrador" });
        area.value = texto;
        boton.closest(".casa-acceso-acciones").after(area);
        area.focus(); area.select();
      }
    }
  } }, "Copiar mensaje para el administrador");
  const paraQue = C.api?.usar ? "El sistema comercial necesita un permiso para leer y guardar los registros con tu cuenta." : "El sistema comercial usa Power Automate para leer y guardar los registros.";
  pantallaAcceso("consentimiento", {
    titulo: "Falta la aprobación del administrador",
    texto: [`${paraQue} En ERA, ese permiso lo aprueba un administrador de Microsoft 365 una sola vez para toda la organización; después nadie vuelve a ver este aviso.`,
      "Copia el mensaje y envíalo a un administrador global. Cuando te confirme, vuelve a iniciar sesión."],
    acciones: [copiar, botonMicrosoft(() => S.auth.iniciarSesion())],
    detalle: [e?.errorCode, codigo].filter(Boolean).length ? `Código de Microsoft: ${[e?.errorCode, codigo].filter(Boolean).join(", ")}` : ""
  });
  document.body.dataset.listo = "consentimiento";
}

/* ---------- Estados de la página ---------- */
function estadoPagina(titulo, texto, { boton, detalle, progreso } = {}) {
  for (const [k] of VISTAS) $("#v-" + k).hidden = true;
  $("#v-comparacion").hidden = true; $("#vacio").hidden = true; $("#avisoLectura").hidden = true;
  // Mientras se lee, renglones quietos en el lugar de los verdaderos: aparecen a los 300 milisegundos, así que una lectura corta no los enseña. El título ya es el de la
  // sección y en el tablero la figura guarda su lugar, para que al llegar los datos nada brinque
  if (progreso) pintarTitulo();
  const lugar = clase => h("div", { class: clase }), figura = progreso && S.vista === "tablero" && globalThis.casaFiguras?.anio;
  vaciar($("#v-estado"), figura ? h("div", { class: "casa-figura casa-anio", "aria-hidden": "true" }, lugar("casa-anio-arriba"), lugar("casa-meses"), lugar("casa-anio-abajo")) : null, h("div", { class: "casa-hoja estado-pagina" }, h("div", { class: "casa-vacio" }, h("h2", {}, titulo), h("p", {}, texto), detalle ? h("p", { class: "detalle-tecnico" }, detalle) : null,
    boton ? h("button", { class: "casa-boton casa-boton--accion", type: "button", onclick: boton.accion }, boton.texto) : null), progreso ? h("div", { class: "casa-cargando", "aria-hidden": "true" }, Array.from({ length: 6 }, () => h("i"))) : null));
  $("#v-estado").hidden = false;
  abrirFiltros(false); $("#filtrar").hidden = true; $("#puestos").hidden = true;
  // Aquí no hay datos a la vista: tampoco la hora en que se leyeron (revisión de código, R8)
  $$("[data-hora]").forEach(e => vaciar(e));
  tiempo.pintarBoton();
}

/* ---------- Lectura por el flujo RC_Consultar ---------- */
function preparar(crudo, { corte, pasado = false }) { return M.prepararDatos(crudo, { corte, pasado, moneda: S.config.tablero.moneda, semaforo: S.config.tablero.semaforo }); }
// animar: la lectura termina con un fundido (la primera, un reintento, «Actualizar» y la respuesta de «Confirmar y guardar»; la
// lectura del cambio de persona no lo lleva). vista: sección que se muestra al terminar, en la misma transición. Si la sección ya tenía
// datos y es la misma, se funde su zona; la primera lectura, un reintento, el acuse que llega de otra sección y el aviso de una lectura que
// falló funden la página.
// conservar: si la lectura falla y ya había datos, siguen en pantalla con su hora y un aviso, también si la sesión venció (no al cambiar de
// persona: serían los de otra; ni si el sistema dice que la cuenta no tiene permiso).
// Una respuesta que llega tarde no cambia lo que la persona está viendo o escribiendo: si pidió otra lectura, sólo cuenta la última; si ya está en
// otra sección o con una ficha abierta, los datos se ponen al día en su lugar, sin fundido; y el formulario en el que escribe no se vuelve a
// pintar. sigue: si la persona todavía está donde pidió la lectura. guardado: qué se guardó antes de esta lectura, para decirlo si falla.
// foco: la lectura salió de un botón que desaparece («Volver a intentar»); el foco pasa al título. fondo: confirma lo que ya se ve después de guardar; si
// dice lo mismo, sólo cambia la hora y nada se vuelve a dibujar. Devuelve si se leyó
let turno = 0, ultima = null;
const cargar = opciones => (ultima = leerDatos(opciones));
const escribiendo = () => S.vista === "registro" && !!$("#formRegistro, #confirmacion")?.contains(document.activeElement);
async function leerDatos({ silencioso = false, animar = !silencioso, sigue = null, guardado = null, rumbo = null, conservar = true, foco = false, fondo = false } = {}) {
  // En otro día no se toca lo que se ve: lo que se acaba de guardar se lee al volver a hoy
  if (ctx.enPasado()) { tiempo.guardadoFuera(); return true; }
  const esta = ++turno, seccion = S.vista, conDatos = silencioso && !!S.D, conAviso = !$("#avisoLectura").hidden;
  sigue ??= () => S.vista === seccion && !panelAbierto() && !escribiendo();
  S.cargando = true;
  document.body.dataset.listo = "cargando";
  let leido = false, igual = false;
  // Lo que cambia al terminar y la sección, en la misma transición
  const mostrar = cambio => {
    const pintar = () => {
      cambio(); $("#actualizando").hidden = true;
      if (conDatos && conservar && (igual || escribiendo() || (fondo && S.vista === "registro" && ctx.capturaQuieta()))) pintarHora(); else render();
      if (foco) (panelAbierto() ? $("#drCerrar") : $("#tituloVista")).focus({ preventScroll: true });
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
    igual = fondo && !!S.D && C.mismosDatos(S.crudo, crudo);
    if (igual) S.crudo.leidoEn = crudo.leidoEn;
    else { S.D = preparar(crudo, { corte: S.hoy }); S.crudo = crudo; }
    leido = true;
    tiempo.contarOtraVez();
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
// Lo que la máquina del tiempo pone a la vista: otro día, dos que se comparan u hoy. Una lectura que siga en camino ya no cuenta
function ponerEstado(estado) { turno++; ultima = Promise.resolve(true); S.cargando = false; Object.assign(S, estado); }
function pintarEstado() {
  for (const e of $$("#actualizando, #v-estado, #avisoLectura")) e.hidden = true;
  render();
  document.body.dataset.listo = "1";
}
// Lo que contestó el sistema cuando la persona ya estaba en otra cosa, un renglón por aviso. Lo que falló se queda hasta que la persona lo
// atiende y lo que llegue después va debajo, sin mover el suyo; lo que salió bien sólo reemplaza a lo que salió bien.
// falla: qué falló (el envío o la descarga), para retirar su aviso cuando se atiende por otro camino
const avisos = new Map();
function retirarAviso(falla) { sinMover(() => { avisos.get(falla)?.remove(); avisos.delete(falla); $("#avisoTardio").hidden = !avisos.size; }); }
function olvidarAvisos() { for (const falla of [...avisos.keys()]) retirarAviso(falla); }
// bien: lo que se guardó y no enseña su acuse completo, porque la persona regresó a donde estaba o siguió con el siguiente. acuse: sus datos, que van en
// el renglón. Se retira solo al ir a otra sección o al guardar lo siguiente
function avisar(texto, { falla = "nada", accion = null, bien = false, acuse = null } = {}) {
  // Al quitar un renglón sube el siguiente: el segundo clic de un doble clic caía en él y lo cerraba sin que se leyera
  const boton = (que, dice, hacer) => h("button", { type: "button", class: "casa-boton", dataset: { aviso: que }, onclick: e => { if (e.detail > 1) return; retirarAviso(falla); hacer(); } }, dice);
  const renglon = h("div", { class: `casa-mensaje ${bien ? "bien" : "falla"}`, id: acuse ? "acuse" : null, dataset: acuse ? { id: acuse.id, lista: acuse.lista, version: acuse.version ?? "" } : null }, h("p", {}, texto), accion ? boton("accion", accion.texto, accion.hacer) : null,
    boton("cerrar", "Cerrar", () => ($("#avisoTardio button") || (panelAbierto() ? $("#drCerrar") : $("#principal"))).focus({ preventScroll: true })));
  sinMover(() => { avisos.get(falla)?.remove(); avisos.set(falla, renglon); $("#avisoTardio").append(renglon); $("#avisoTardio").hidden = false; });
}

/* ---------- Barra lateral, cabecera y filtros ---------- */
const vistasDelRol = () => VISTAS.filter(([, , p]) => S.permisos[p]);
function pintarMenu() {
  // El menú sólo se arma otra vez si cambian sus opciones: así la marca de la sección actual viaja de una a otra
  const menu = $("#menu"), items = vistasDelRol().map(k0 => definicionVista(k0[0])), clave = items.map(d => d[1]).join("|");
  if (menu.dataset.items !== clave || !menu.firstChild) vaciar(menu, h("span", { class: "casa-menu-marca-actual", "aria-hidden": "true" }), h("div", { class: "casa-menu-grupo" },
    items.map(([k, t, , ic]) => h("button", { type: "button", class: "casa-menu-opcion", id: `menu-${k}`, dataset: { v: k }, onclick: e => elegirSeccion(k, e.detail === 0) }, icono(ic, "casa-icono"), h("span", { class: "casa-menu-texto" }, t)))));
  menu.dataset.items = clave;
  items.forEach(([k]) => { const b = $(`#menu-${k}`); if (k === S.vista) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current"); });
  ponerMarca();
}
// La marca es una sola pieza que se mueve a la opción actual. Se vuelve a medir si cambia el alto de las opciones (ventana baja o teléfono)
function ponerMarca() {
  const actual = $('#menu [aria-current="page"]'), marca = $(".casa-menu-marca-actual");
  if (marca) marca.hidden = !actual; // en una sección que el rol no tiene no se está en ninguna
  if (marca && actual?.offsetParent) marca.style.setProperty("--casa-y", `${actual.offsetTop}px`);
}
// Elegir en el menú: si es un riel que se abrió encima de la página, se pliega en ese momento, para no tapar el título, y vuelve a abrirse cuando el
// cursor sale y regresa (decisión de Leonardo Ramírez del 21 de diciembre de 2026). Con el teclado el foco va al título de la sección
function elegirSeccion(k, conTeclado) {
  fundirHacia(rumboA(k), () => {
    cerrarMenuMovil(); // antes de mover el foco: con el menú del teléfono abierto, el contenido no lo recibe
    if (k === "registro") ctx.entrarARegistro();
    mostrarVista(k);
    if (enRiel()) $("#lateral").classList.add("casa-menu--quieto");
    if (conTeclado) $("#tituloVista").focus({ preventScroll: true });
  }, $("#principal"));
}
function conectarMenuRecogido() {
  const lateral = $("#lateral"), soltar = () => lateral.classList.remove("casa-menu--quieto");
  // Se mira dónde está el cursor y no «pointerleave»: durante la transición el navegador avisa que salió aunque no se haya movido
  document.addEventListener("pointermove", e => { if (lateral.classList.contains("casa-menu--quieto") && e.clientX > lateral.getBoundingClientRect().right) soltar(); }, { passive: true });
  document.documentElement.addEventListener("mouseleave", soltar);
  lateral.addEventListener("focusin", e => { if (e.target.matches(":focus-visible")) soltar(); });
}
// Abierto y con nombres desde 1280 de ancho, salvo que la persona lo pliegue. Entre 721 y 1279 es un riel de íconos que se abre encima de la página
const ANCHA = matchMedia("(min-width:1280px)"), TELEFONO = matchMedia("(max-width:720px)");
const enRiel = () => $("#lateral").classList.contains("casa-menu--riel");
function pintarPlegado() {
  const plegado = leerPref("menuPlegado") === "1", b = $("#btnFijar");
  document.body.classList.toggle("casa-plegado", plegado && ANCHA.matches);
  $("#lateral").classList.toggle("casa-menu--riel", !TELEFONO.matches && (plegado || !ANCHA.matches));
  b.hidden = !ANCHA.matches;
  vaciar(b, icono("plegar", "casa-icono"), h("span", { class: "casa-menu-texto" }, plegado ? "Dejar el menú abierto" : "Plegar el menú"));
  ponerMarca();
}
// Menú del teléfono: mientras está abierto, lo que tapa no recibe el tabulador; al cerrarlo, el foco que quedaría dentro vuelve a su botón
function abrirMenuMovil(si) {
  const dentro = $("#lateral").contains(document.activeElement);
  $("#lateral").classList.toggle("casa-menu--abierto", si); velar($("#velo"), si);
  $("#btnMenu").setAttribute("aria-expanded", String(si));
  $("#cuerpo").inert = si;
  if (si) { ponerMarca(); $("#menu .casa-menu-opcion")?.focus(); } else if (dentro || document.activeElement === document.body) $("#btnMenu").focus({ preventScroll: true });
}
const menuAbierto = () => $("#lateral").classList.contains("casa-menu--abierto");
function cerrarMenuMovil() { if (menuAbierto()) abrirMenuMovil(false); }
function pintarSesion() {
  $("#sesion").hidden = false;
  $("#sesionNombre").textContent = S.sesion.nombre;
  $("#sesionRoles").textContent = S.sesion.roles.length ? Fm.listaY(S.sesion.roles) : "Sin rol asignado";
  vaciar($("#sesionMenu"), h("b", {}, S.sesion.nombre), h("small", {}, $("#sesionRoles").textContent));
  $("#sesionIniciales").textContent = String(S.sesion.nombre).split(/\s+/).filter(p => /^\p{Lu}/u.test(p)).slice(0, 2).map(p => p[0]).join("");
  // En la demostración y en el ambiente local la persona se cambia con «Ver como»: no hay sesión de Microsoft que cerrar. En el teléfono va en el menú
  for (const b of $$("#btnSesion, #btnSesionMenu")) b.hidden = S.config.modo === "demo" || S.config.modo === "local";
}
/* El filtro de responsable elige a una persona, no un nombre: se guarda su identificador, también en la dirección, y en cada fecha se lee con el nombre
   que tenía. Las ligas de antes traen el nombre: se cambia por la persona en cuanto hay datos donde buscarla */
const datosAlaVista = () => (S.comparacion ? [S.comparacion.despues.D, S.comparacion.antes.D] : [S.D]);
const datosConocidos = () => ctx.tiempoDeFicha.conocidos().filter(Boolean);
const suNombre = v => datosConocidos().map(D => D.usuarios.get(Number(v))?.nombre).find(Boolean);
const nombreDePersona = v => (/^\d+$/.test(v ?? "") ? suNombre(v) || `Persona ${v}` : v);
function buscarPersona() {
  const nombre = S.filtros.responsable, quienes = S.D && M.esNombre(nombre) ? M.seLlaman(nombre, datosConocidos()) : [];
  if (quienes.length === 1) { S.filtros.responsable = quienes[0]; escribirDireccion(); }
}
// Por qué con ese responsable no hay nada que enseñar: nadie se llama como dice la liga, o la persona no está entre las activas de la fecha
function sinEsaPersona() {
  const v = S.filtros.responsable, ELIGE = "Elige a la persona en «Responsable» o quita los filtros.";
  if (v == null || v === M.VACIOS.responsable) return null;
  if (M.esNombre(v)) {
    if (M.seLlaman(v, datosConocidos()).length > 1) return [`Más de una persona se llama «${v}»`, ELIGE];
    return [S.comparacion ? `En ninguna de las dos fechas alguien se llamaba «${v}»` : S.dia ? `Ese día nadie se llamaba «${v}»` : `Nadie se llama «${v}»`, ELIGE];
  }
  if (datosAlaVista().some(D => D.usuarios.has(Number(v)))) return null;
  const cuando = S.comparacion ? "en ninguna de las dos fechas" : S.dia ? "ese día" : "";
  return [`${suNombre(v) || "La persona elegida"} no ${S.comparacion || S.dia ? "estaba" : "está"} entre las personas activas${cuando && ` ${cuando}`}`, "Lo que tenga a su cargo aparece con «(Sin responsable)». Elige a otra persona o quita los filtros."];
}
const vacioPorFiltros = () => ["Nada cumple estos filtros", `Hay ${Fm.plural(S.D.oportunidades.length, "oportunidad", "oportunidades")} y ${Fm.plural(S.D.contratos.filter(c => c.activo).length, "contrato activo", "contratos activos")}. Quita un filtro para verlos.`];
function pintarVacio(texto) { $("#vacio").hidden = !texto; if (texto) { $("#vacio h2").textContent = texto[0]; $("#vacio p").textContent = texto[1]; } }

/* Los cinco filtros van en un desplegable del encabezado: casi siempre dicen «Todos». Lo que está puesto se ve debajo del título, con cuántos lo cumplen,
   y se quita de uno en uno. El desplegable se queda abierto al elegir, para poner varios; se cierra con Escape, al pulsar fuera o al salir con el tabulador */
function abrirFiltros(si, { foco = false } = {}) {
  const panel = $("#filtros"), boton = $("#btnFiltros");
  if (panel.hidden === !si) return;
  panel.hidden = !si; boton.setAttribute("aria-expanded", String(si));
  if (foco) (si ? $("select", panel) : boton).focus({ preventScroll: true });
}
function pintarPuestos() {
  const caja = $("#puestos"), puestos = M.FILTROS.filter(([k]) => S.filtros[k] != null);
  caja.hidden = !puestos.length || !CON_FILTROS.has(S.vista) || !S.D;
  repintar(caja, h("ul", { class: "casa-puestos", "aria-label": "Filtros puestos" }, puestos.map(([k, t]) => h("li", { class: "casa-puesto", id: `puesto-${k}` }, h("span", {}, `${t}: `, h("b", {}, ctx.valorDeFiltro(k))),
    h("button", { type: "button", dataset: { quitar: k }, "aria-label": `Quitar el filtro de ${t.toLowerCase()}`, onclick: () => { (puestos.length > 1 ? $(`[data-quitar="${puestos.find(([x]) => x !== k)[0]}"]`) : $("#btnFiltros")).focus({ preventScroll: true }); filtrar({ [k]: null }); } }, icono("cerrar", "casa-icono"))))),
    h("p", { class: "casa-apoyo", id: "conteoPuesto" }, $("#conteo").textContent), puestos.length > 1 ? h("button", { type: "button", class: "casa-boton casa-boton--llano casa-boton--chico", id: "btnQuitarTodos", onclick: quitarFiltros }, "Quitar todos") : null);
}
function pintarFiltros() {
  const visible = CON_FILTROS.has(S.vista) && !!S.D;
  $("#filtrar").hidden = !visible;
  if (!visible) { abrirFiltros(false); pintarPuestos(); return; }
  // Al comparar, los valores de cualquiera de las dos fechas
  const fotos = datosAlaVista();
  for (const [k] of M.FILTROS) {
    const sel = $(`select[data-f="${k}"]`);
    const valores = new Set(fotos.flatMap(D => { const base = M.filtrar(D, S.filtros, k); return [...base.oportunidades, ...base.contratos].map(x => x.f[k]); }));
    const leer = k === "responsable" ? nombresDistintos([...valores, S.filtros[k]]) : v => v;
    let opciones = [...valores];
    if (k === "etapa") opciones = [...new Set(fotos.flatMap(D => D.etapas.map(e => e.Etapa)))].filter(e => valores.has(e));
    else opciones.sort((a, b) => leer(a).localeCompare(leer(b), "es"));
    if (S.filtros[k] != null && !opciones.includes(S.filtros[k])) opciones.push(S.filtros[k]);
    repintar(sel, h("option", { value: "" }, "Todos"), opciones.map(o => h("option", { value: o }, leer(o))));
    sel.value = S.filtros[k] ?? "";
  }
  filtroDeEtapa();
  pintarConteo();
  const activos = M.FILTROS.filter(([k]) => S.filtros[k] != null).length;
  $("#btnQuitar").disabled = !activos;
  $("#btnFiltros").setAttribute("aria-label", activos ? `Filtrar. ${Fm.plural(activos, "filtro puesto", "filtros puestos")}` : "Filtrar");
}
// Dos personas con el mismo nombre se distinguen por su correo
function nombresDistintos(valores) {
  const nombres = [...new Set(valores)].map(nombreDePersona), correo = v => datosConocidos().map(D => D.usuarios.get(Number(v))?.correo).find(Boolean);
  return v => { const n = nombreDePersona(v); return nombres.filter(x => x === n).length > 1 && correo(v) ? `${n} (${correo(v)})` : n; };
}
// El contador de la franja describe la lista que se ve (prueba independiente del 21 de diciembre de 2026, F3): Cuentas, Actividades y
// Registros fijan el suyo con ctx.conteoFranja al pintarse; Reporte y Renovaciones cuentan oportunidades y contratos; Tablero y
// Oportunidades, oportunidades
const textoConteo = partes => partes.map(([n, total, uno, varios]) => `${Fm.numero(n)} de ${Fm.plural(total, uno, varios)}`).join(" y ");
function pintarConteo() {
  if (S.comparacion) { ponerConteo(""); return; } // la comparación dice cuántos cambiaron
  const F = ctx.filtradas();
  const ops = [F.oportunidades.length, S.D.oportunidades.length, "oportunidad", "oportunidades"];
  const partes = S.conteoVista?.vista === S.vista ? S.conteoVista.partes
    : ["reporte", "renovaciones"].includes(S.vista) ? [ops, [F.contratos.length, S.D.contratos.length, "contrato", "contratos"]] : [ops];
  ponerConteo(textoConteo(partes));
}
function ponerConteo(texto) { $("#conteo").textContent = texto; pintarPuestos(); }
ctx.conteoFranja = partes => { S.conteoVista = { vista: S.vista, partes }; ponerConteo(textoConteo(partes)); filtroDeEtapa(); };
// Las actividades y los contratos no tienen etapa: ahí ese filtro sólo podía dejar la lista en cero. Se ofrece si ya venía puesto, para poder quitarlo
function filtroDeEtapa() {
  const sinEtapa = S.vista === "actividades" || (S.vista === "registros" && ["Actividades", "Contratos"].includes(ctx.listaDeRegistros()));
  $('select[data-f="etapa"]').closest(".casa-campo").hidden = sinEtapa && S.filtros.etapa == null;
}
// El lector de pantalla oye el mismo contador que se lee en la franja: cuentas en Cuentas, actividades en Actividades
const anunciarConteo = () => { if (!$("#vacio").hidden && sinEsaPersona()) anunciar(`${$("#vacio h2").textContent}.`); else if (S.comparacion) anunciar($("#v-comparacion .era-c-cab p")?.textContent || ""); else if (S.D) anunciar(`Mostrando ${$("#conteo").textContent}.`); };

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

// La dirección manda: otra sección u otros filtros, escritos a mano o con las flechas del navegador. Si a la vez cambia el día, Edge sólo avisa con
// «popstate»; si no, con los dos, y la segunda vez ya no hay nada que cambiar. El día lo sigue la máquina del tiempo
function seguirDireccion() {
  const dice = () => JSON.stringify([S.vista, S.filtros]), antes = dice();
  if (!S.D) return;
  leerDireccion(); buscarPersona();
  if (dice() !== antes) { pintarMenu(); render(); }
}

/* ---------- Vistas ---------- */
let vistas = {};
function irASeccion(v) { S.vista = v; escribirDireccion(); pintarMenu(); }
// El foco pasa al contenido sólo cuando la persona elige una vista; al cargar la página queda al
// principio («Saltar al contenido», menú y filtros), defecto 8 de la auditoría
// La compuerta por rol está en el enrutador (render), no sólo en el menú: una vista no permitida
// muestra «Esta sección no está disponible para tu rol» y no se pinta (N1)
function mostrarVista(v, { foco = true } = {}) {
  if (v !== S.vista) for (const [falla, r] of [...avisos]) if (r.matches(".bien")) retirarAviso(falla); // ya se leyó en la sección donde salió
  irASeccion(VISTAS.some(([k]) => k === v) ? v : "tablero");
  // Sin datos (la primera lectura falló) la sección no se pinta, pero el título sí dice cuál se eligió
  if (S.D) render(); else pintarTitulo();
  if (foco) $("#principal").focus({ preventScroll: true });
}
// Título según el rol: quien no descarga ve «Registros» sin la promesa de descargas (N5)
function definicionVista(k) {
  const def = VISTAS.find(([x]) => x === k);
  if (k === "registros" && !S.permisos.descargar) return [def[0], "Registros", def[2], def[3]];
  return def;
}
// Un desplegable se reconoce por su identificador o por el de su tabla
const claveDesplegable = d => d.id || d.querySelector("table[id]")?.id;
// N2: qué control tenía el foco antes de repintar, para devolverlo al mismo. Se reconoce por su identificador o por su renglón: el dato que lo distingue y su lugar en él
const DE_RENGLON = ["id", "persona", "tipoCliente", "etapa", "grupo"];
function recordarFoco() {
  const a = document.activeElement;
  if (!a || a === document.body || !$("#principal").contains(a)) return null;
  const fila = a.closest("tr"), k = fila && DE_RENGLON.find(x => fila.dataset[x] != null);
  return { id: a.id || null, tabla: k ? a.closest("table[id]")?.id : null, k, v: k && fila.dataset[k], lugar: k ? $$("button, a", fila).indexOf(a) : -1, kpi: a.dataset?.kpi || null, marca: a.closest("#anio") && a.dataset.clave ? `#anio .${a.classList[0]}[data-clave="${a.dataset.clave}"]` : null, desplegable: a.matches("summary") ? claveDesplegable(a.parentElement) : null };
}
function devolverFoco(f) {
  // Si la vista ya puso el foco en un control propio (la confirmación, el acuse), se respeta
  const puesto = document.activeElement;
  if (!f || (puesto !== $("#principal") && $("#principal").contains(puesto) && puesto.offsetParent)) return;
  let destino = null;
  if (f.tabla) { const fila = $$(`#${f.tabla} tr`).find(r => r.dataset[f.k] === f.v); destino = fila && $$("button, a", fila)[f.lugar]; }
  if (!destino && f.kpi) destino = $$(`#principal [data-kpi="${f.kpi}"]`).find(b => b.offsetParent);
  if (!destino && f.desplegable) destino = $$("#principal details").find(d => claveDesplegable(d) === f.desplegable)?.querySelector("summary");
  if (!destino && f.marca) destino = $(f.marca);
  if (!destino && f.id) destino = document.getElementById(f.id);
  if (!destino || !destino.offsetParent) destino = $("#principal");
  destino.focus({ preventScroll: true });
}
// Un día que ya terminó no cambia: la hora en que se leyó no dice nada
const pintarHora = () => { for (const e of $$("[data-hora]")) e.textContent = ctx.enPasado() ? "" : `Datos de las ${Fm.hora(new Date(S.crudo.leidoEn))}`; };
const comparando = () => !!S.comparacion && S.vista !== "registro";
// Lo que ocupa el contenido: la sección o, en su lugar, su comparación
const claveVista = () => (comparando() ? `comparacion-${S.vista}` : S.vista);
// Lo que se desplaza por su cuenta y se vuelve a dibujar con su sección: la tabla de Registros, las etapas de Oportunidades y las tarjetas de cada una
const nombreCaja = e => e.id || e.ariaLabel;
const cajas = () => $$(".casa-tabla-caja, .board, .col-body", $(`#v-${S.vista}`)).filter(nombreCaja);
let filtrosPintados = null;
// La misma sección conserva su desplazamiento al repintarse; otra empieza arriba (CM-05 y CM-06). La primera vez no se toca. Con los mismos filtros es
// además la misma lista, recién leída o de otro día: sus cajas también siguen donde estaban
function render() {
  if (!S.D) return;
  buscarPersona();
  const principal = $("#principal"), antes = principal.dataset.vista, y = scrollY, clave = claveVista(), filtros = JSON.stringify(S.filtros);
  const lugares = antes === clave && filtros === filtrosPintados ? new Map(cajas().map(e => [nombreCaja(e), [e.scrollLeft, e.scrollTop]])) : null;
  filtrosPintados = filtros;
  document.body.dataset.tiempo = comparando() ? "comparar" : ctx.enPasado() ? "pasado" : "hoy";
  $("#btnActualizar").hidden = ctx.enPasado();
  tiempo.pintarBoton();
  pintarHora();
  pintarSeccion();
  principal.dataset.vista = clave;
  if (antes !== clave) principal.style.minHeight = "";
  if (lugares) for (const e of cajas()) e.scrollTo(...(lugares.get(nombreCaja(e)) || [0, 0]));
  if (antes) scrollTo(0, antes === clave ? y : 0);
  // «Nuevo registro» no se compara: al entrar, la cinta regresa a un solo día
  if (S.comparacion && S.vista === "registro") tiempo.dejarDeComparar();
}
// Título de la sección en el encabezado y en la pestaña, y en otro día de qué día es; devuelve si el rol la incluye
function pintarTitulo() {
  const permitida = vistasDelRol().some(([k]) => k === S.vista);
  const def = permitida ? definicionVista(S.vista) : [S.vista, "Sección no disponible"];
  const linea = permitida && tiempo.linea();
  vaciar($("#tituloVista"), def[1], linea ? h("small", { id: "subtituloVista" }, linea) : null);
  for (const e of $$("#regresar, #secciones")) e.hidden = true; // sólo en el formulario, que los pone al pintarse
  document.title = tiempo.pestana(def[1]) || `${def[1]} · Sistema comercial ERA`;
  return permitida;
}
function pintarSeccion() {
  const permitida = pintarTitulo(), comparar = permitida && comparando();
  $("#v-comparacion").hidden = !comparar;
  if (!comparar) vaciar($("#v-comparacion"));
  if (!permitida) {
    for (const [k] of VISTAS) $("#v-" + k).hidden = true;
    // La sección no permitida no se pinta ni conserva lo que tenía de otra persona
    vaciar($("#v-" + S.vista));
    $("#vacio").hidden = true;
    abrirFiltros(false); $("#filtrar").hidden = true; $("#puestos").hidden = true;
    vaciar($("#v-estado"), h("div", { class: "casa-hoja estado-pagina" }, h("div", { class: "casa-vacio" }, h("h2", { id: "noPermitida" }, "Esta sección no está disponible para tu rol"),
      h("p", {}, `Tu rol (${Fm.listaY(S.sesion.roles)}) no incluye «${(VISTAS.find(([k]) => k === S.vista) || [])[1] || "esta sección"}». Usa el menú para ir a las secciones que sí tienes.`),
      h("button", { class: "casa-boton casa-boton--accion", type: "button", id: "btnIrTablero", onclick: () => ctx.irA("tablero") }, "Ir al tablero general"))));
    $("#v-estado").hidden = false;
    // N16: el foco llega al contenido, como en las demás vistas
    $("#principal").focus({ preventScroll: true });
    anunciar("Esta sección no está disponible para tu rol.");
    return;
  }
  if ($("#noPermitida")) $("#v-estado").hidden = true;
  if (comparar) {
    const falta = sinEsaPersona();
    for (const [k] of VISTAS) $("#v-" + k).hidden = true;
    pintarVacio(falta);
    pintarFiltros();
    $("#v-comparacion").hidden = !!falta;
    if (falta) vaciar($("#v-comparacion")); else tiempo.pintarComparacion(definicionVista(S.vista)[1]);
    return;
  }
  const foco = recordarFoco(), desplegables = () => $$(`#v-${S.vista} details`);
  // «Ver los datos de la gráfica» sigue abierto al repintar la misma sección: cambio de tamaño, «Actualizar» o un filtro
  const abiertos = $("#principal").dataset.vista === claveVista() ? desplegables().filter(d => d.open).map(claveDesplegable) : [];
  pintarFiltros();
  const F = ctx.filtradas();
  const vacio = sinElementos(F);
  pintarVacio(vacio ? sinEsaPersona() || vacioPorFiltros() : null);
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
  vaciar($("#btnTema"), icono(oscuro ? "sol" : "luna", "casa-icono"));
  $("#btnTema").setAttribute("aria-label", oscuro ? "Cambiar al tema claro" : "Cambiar al tema oscuro");
}
function conectarControles() {
  const tema = leerPref("tema");
  document.documentElement.dataset.bsTheme = tema === "dark" || (tema == null && matchMedia("(prefers-color-scheme: dark)").matches) ? "dark" : "light";
  pintarTema();
  $("#btnTema").addEventListener("click", () => fundir(() => {
    const nuevo = ctx.temaOscuro() ? "light" : "dark";
    document.documentElement.dataset.bsTheme = nuevo; guardarPref("tema", nuevo); pintarTema();
  }));
  pintarPlegado();
  for (const m of [ANCHA, TELEFONO]) m.addEventListener("change", pintarPlegado);
  new ResizeObserver(ponerMarca).observe($("#menu"));
  for (const [id, trazo, nombre] of [["#ligaManual", "manual", "Manual de uso"], ["#ligaReportar", "reportar", "Reportar un problema"], ["#btnReportar", "reportar", "Reportar un problema"], ["#btnSesionMenu", "salir", "Cerrar sesión"]]) vaciar($(id), icono(trazo, "casa-icono"), h("span", { class: "casa-menu-texto" }, nombre));
  $("#btnReportar").addEventListener("click", () => { cerrarMenuMovil(); ctx.reportar(); });
  conectarMenuRecogido();
  // Sin fundido: todo el contenido se recorre 152 píxeles y durante el fundido se leería doble (MV-13 corregido). Al plegarlo con el
  // ratón se pliega en ese momento, igual que al elegir una sección; con el teclado sigue abierto mientras tenga el foco
  $("#btnFijar").addEventListener("click", e => { guardarPref("menuPlegado", leerPref("menuPlegado") === "1" ? "0" : "1"); pintarPlegado(); if (enRiel() && e.detail) $("#lateral").classList.add("casa-menu--quieto"); if (SEGUN_ANCHO.has(S.vista) && !S.comparacion) render(); });
  for (const [id, trazo] of [["#btnMenu", "menu"], ["#btnActualizar", "actualizar"], ["#drCerrar", "cerrar"]]) vaciar($(id), icono(trazo, "casa-icono"));
  // En el teléfono estos dos botones son sólo su ícono; el lector de pantalla oye su nombre
  for (const [id, trazo, nombre] of [["#btnFiltros", "embudo", "Filtrar"], ["#btnOtroDia", "actividades", "Ver otro día"]]) vaciar($(id), icono(trazo, "casa-icono"), h("span", { class: "boton-texto" }, nombre));
  $("#btnMenu").addEventListener("click", () => abrirMenuMovil(true));
  $("#velo").addEventListener("click", cerrarMenuMovil);
  $$("#filtros select").forEach(s => s.addEventListener("change", () => filtrar({ [s.dataset.f]: s.value || null })));
  $("#btnQuitar").addEventListener("click", quitarFiltros);
  $("#btnQuitarVacio").addEventListener("click", quitarFiltros);
  $("#btnFiltros").addEventListener("click", e => abrirFiltros($("#filtros").hidden, { foco: $("#filtros").hidden && e.detail === 0 }));
  document.addEventListener("pointerdown", e => { if (!e.target.closest("#filtrar")) abrirFiltros(false); });
  $("#filtrar").addEventListener("focusout", e => { if (e.relatedTarget && !e.relatedTarget.closest("#filtrar")) abrirFiltros(false); });
  $("#btnActualizar").addEventListener("click", () => { if (!S.cargando) cargar({ silencioso: true, animar: true }); });
  $("#btnReintentar").addEventListener("click", () => { if (!S.cargando) cargar({ silencioso: true, animar: true, foco: true }); });
  $("#btnEntrar").addEventListener("click", ctx.iniciarSesion);
  for (const b of $$("#btnSesion, #btnSesionMenu")) b.addEventListener("click", () => S.auth.cerrarSesion());
  $("#drCerrar").addEventListener("click", () => cerrarPanel(true));
  $("#scrim").addEventListener("click", () => cerrarPanel(true));
  document.addEventListener("keydown", e => { if (e.key === "Tab") requestAnimationFrame(() => mostrarFoco(document.activeElement)); });
  // Lo que queda fijo arriba: el encabezado, de uno o dos renglones según el ancho, y debajo los avisos. Lo que la página acomoda se detiene ahí. Abajo, los avisos
  // de lo que se guardó: la página les deja su lugar al final
  const fijo = e => (getComputedStyle(e).position === "sticky" ? e.offsetHeight : 0), raiz = document.documentElement.style, flota = $("#avisoTardio");
  const medir = new ResizeObserver(() => {
    const cabecera = fijo($("#cabecera")), alto = cabecera + fijo($("#avisos")), abajo = getComputedStyle(flota).position === "fixed" ? flota.offsetHeight : 0;
    raiz.setProperty("--alto-cabecera", `${cabecera}px`); raiz.scrollPaddingTop = alto ? `${alto + 8}px` : ""; raiz.setProperty("--lugar-avisos", `${abajo ? abajo + 32 : 0}px`);
  });
  for (const e of [$("#cabecera"), $("#avisos"), flota]) medir.observe(e);
  document.addEventListener("keydown", e => {
    if (e.key === "Escape" && panelAbierto()) cerrarPanel(true);
    else if (e.key === "Escape" && !$("#filtros").hidden) abrirFiltros(false, { foco: true });
    else if (e.key === "Escape" && menuAbierto()) cerrarMenuMovil();
    if (e.key === "Tab" && panelAbierto()) {
      const f = $$("#drawer button:not([disabled]), #drawer a[href], #drawer input, #drawer select, #drawer textarea").filter(el => el.offsetParent !== null);
      if (!f.length) return;
      const a = f[0], z = f[f.length - 1];
      if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); }
      else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
    }
  });
  for (const aviso of ["popstate", "hashchange"]) window.addEventListener(aviso, seguirDireccion);
  // La ficha se cierra al imprimir: el aviso de que los datos no están al día sale en la hoja, y con la ficha abierta está en ella. Al comparar se
  // imprime la comparación, y si la cinta reproduce se detiene en el día que sale en la hoja
  window.addEventListener("beforeprint", () => { ctx.tiempoDeFicha.pausar(); terminarCambios(); cerrarPanel(); if (S.D && S.vista !== "reporte" && !S.comparacion) mostrarVista("reporte"); });
  let reloj;
  window.addEventListener("resize", () => { if (!$("#btnMenu").offsetWidth) cerrarMenuMovil(); clearTimeout(reloj); reloj = setTimeout(() => { if (S.D && SEGUN_ANCHO.has(S.vista) && !S.comparacion) render(); }, 250); });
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
// De los datos leídos no queda nada, tampoco en lo que no se ve: las secciones y sus gráficas, la ficha, las opciones de los filtros (nombres de
// responsables), el contador, la hora, el anuncio y el título, que en otro día dice la fecha. Una lectura que siga en camino ya no trae nada a la página
function borrarDatos() {
  turno++; ultima = null;
  S.D = null; S.crudo = null; S.conteoVista = null;
  ctx.anio?.olvidar(); // la figura lleva nombres de cuentas
  for (const [k] of VISTAS) vaciar($("#v-" + k));
  for (const e of $$("#drTitulo, #drSub, #drCuerpo, #conteo, #puestos, #anuncio, [data-hora], #filtros select")) vaciar(e);
  $("#puestos").hidden = true;
  $("#vacio").hidden = true;
  pintarTitulo();
}
async function cerrarPorInactividad(limiteMs) {
  cerrarPanel();
  cerrarMenuMovil();
  // Se borran los datos de la pantalla y de la memoria de la página (también lo que se estaba capturando y los días que se vieron), y luego el token
  S.sesion = null; ctx.olvidarBorradores();
  const cierre = tiempo.terminar();
  borrarDatos();
  $("#avisoLectura").hidden = true; olvidarAvisos();
  for (const e of $$("#sesionNombre, #sesionRoles, #sesionIniciales, #sesionMenu, #menu, #tituloVista, #secciones, #regresar")) vaciar(e);
  for (const e of $$("#btnActualizar, #sesion, #rolSel, #btnSesion, #btnSesionMenu")) e.hidden = true;
  await cierre; // quita el día de la dirección
  history.replaceState(null, "", location.pathname + location.search);
  await S.auth.olvidar();
  pantallaAcceso("inactividad", {
    titulo: "La sesión se cerró por inactividad",
    texto: `Pasaron ${limiteMs % 60000 === 0 ? Fm.plural(limiteMs / 60000, "minuto", "minutos") : Fm.plural(Math.round(limiteMs / 1000), "segundo", "segundos")} sin actividad. Por seguridad se borraron de la pantalla los datos y la sesión de acceso; lo que no se guardó se perdió.`,
    acciones: [["demo", "local"].includes(S.config.modo)
      ? h("button", { class: "casa-boton casa-boton--accion", type: "button", id: "btnVolverEntrar", onclick: () => location.reload() }, "Volver a entrar")
      : botonMicrosoft(() => S.auth.iniciarSesion(), "btnVolverEntrar")]
  });
  document.title = "Sesión cerrada · Sistema comercial ERA";
  document.body.dataset.listo = "inactividad";
}

function aplicarSesion(sesion) {
  S.sesion = sesion;
  olvidarAvisos();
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
    // Lo que la persona anterior dejó pintado no se queda en la página, aunque no se vea. La sección a la vista se pinta con lo que se lea ahora
    const soltar = () => { ctx.anio?.olvidar(); for (const [k] of VISTAS) if (k !== S.vista) vaciar($("#v-" + k)); };
    if (!S.permisos.consultar) {
      await tiempo.terminar();
      borrarDatos(); $("#btnActualizar").hidden = true; vaciar($("#menu"));
      // El encabezado no sigue con el título de la sección anterior encima del aviso (recorrido local del 21 de diciembre de 2026)
      vaciar($("#tituloVista"), "Sin rol asignado");
      document.title = "Sin rol asignado · Sistema comercial ERA";
      estadoPagina("Tu cuenta no tiene un rol en el sistema comercial", "Pide al administrador que te asigne Registra o Consulta en la aplicación de Microsoft Entra ID.");
      document.body.dataset.listo = "sinrol";
      return;
    }
    if (!vistasDelRol().some(([k]) => k === S.vista)) S.vista = "tablero";
    soltar();
    pintarMenu();
    escribirDireccion();
    if (!(await tiempo.cambiarPersona())) await cargar({ silencioso: true, conservar: false });
    anunciar(`Ahora ves el sistema como ${S.sesion.nombre}.`);
  });
}

async function iniciar() {
  conectarControles();
  try {
    S.config = configuracion();
    // «Reportar un problema» aparece una sola vez: con la dirección de la mesa de servicio en la configuración, la abre; sin ella, prepara un correo
    // para quien atiende (src/vistas/incidencia.js)
    $("#btnReportar").hidden = !!window.eraReportar?.conectar($("#ligaReportar"), () => ({ url: S.config.mesaUrl, sistema: "comercial", ambiente: S.config.nombre, version: VERSION, pantalla: S.vista }));
    S.esquema = await (await fetch("esquema/listas.json", { cache: "no-store" })).json();
  } catch (e) {
    pantallaAcceso("error", { titulo: "No se pudo abrir el sistema comercial", texto: "La página no pudo leer su configuración. Vuelve a cargarla; si se repite, avisa al administrador del sistema comercial.", acciones: [h("button", { class: "casa-boton casa-boton--accion", type: "button", id: "btnRecargar", onclick: () => location.reload() }, "Volver a cargar")], detalle: `Detalle para el administrador: config/ o esquema/listas.json, ${/failed to fetch|networkerror|load failed/i.test(e?.message) ? "no hubo respuesta" : String(e?.message || e)}` });
    document.body.dataset.listo = "error";
    return;
  }
  const C = S.config;
  const franja = $("#franjaAmbiente"), dice = $("#franjaTexto");
  let fetchFlujos;
  if (C.modo === "demo") {
    const latencia = Number(new URLSearchParams(location.search).get("latencia") ?? C.demo.latenciaFlujosMs);
    S.servidor = crearServidorSimulado({ esquema: S.esquema, base: C.graph.base, sitio: C.sharepoint.sitio, listas: C.sharepoint.listas, tamanoPagina: C.demo.tamanoPagina, latenciaMs: C.demo.latenciaMs, hoyDia: S.corte });
    S.flujosSim = crearFlujosSimulados({ servidor: S.servidor, esquema: S.esquema, base: C.graph.base, sitio: C.sharepoint.sitio, listas: C.sharepoint.listas, latenciaMs: latencia, hoyIso: () => Fm.isoDeDia(S.corte) });
    S.auth = crearAutenticacionDemo(S.servidor);
    fetchFlujos = S.flujosSim.fetch;
    vaciar(dice, h("b", {}, "Demostración. "), "Los datos son inventados y nada se guarda.");
    franja.hidden = false;
    conectarSelectorPersonas("Ver como (demostración)");
    // Ganchos de la prueba automática: sólo existen en modo de demostración y sólo exponen datos inventados
    window.sistemaComercialDemo = {
      exportarListas: () => S.servidor.exportarListas(), corte: () => Fm.isoDeDia(S.corte), ejecuciones: () => S.flujosSim.ejecuciones(),
      // Hace que SharePoint simulado responda 429 o 503 en las siguientes solicitudes (estado «sin conexión»)
      limitar: o => S.servidor.limitar(o),
      // El siguiente guardado se hace completo y su respuesta espera a «f», o se pierde si «f» lanza un error (R1)
      alGuardar: f => S.flujosSim.alGuardar(f),
      sinMovimiento: n => S.flujosSim.sinMovimiento(n),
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
    try { S.auth = crearAutenticacionLocal(C); } catch (e) { pantallaAcceso("error", { titulo: "Este ambiente sólo funciona en el equipo", texto: "El ambiente local de pruebas se abre en http://127.0.0.1:18083/ después de arrancarlo con comercial/pruebas_locales/arrancar.py.", detalle: String(e.message) }); document.body.dataset.listo = "error"; return; }
    fetchFlujos = (...a) => fetch(...a);
    vaciar(dice, h("b", {}, `${C.etiqueta}. `), "Lo que guardes se queda en este equipo.");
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
    if (C.etiqueta) { vaciar(dice, h("b", {}, C.etiqueta + "."), " Los datos de este ambiente no son los de producción."); franja.hidden = false; }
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
    pantallaAcceso("sinrol", { titulo: "Tu cuenta no tiene un rol en el sistema comercial", texto: `Entraste como ${sesion.nombre}, pero tu cuenta no tiene asignado Registra ni Consulta. Pide al administrador del sistema comercial que te asigne uno.`, acciones: [h("button", { class: "casa-boton", type: "button", id: "btnOtraCuenta", onclick: () => S.auth.cerrarSesion() }, "Entrar con otra cuenta")] });
    document.body.dataset.listo = "sinrol";
    return;
  }
  mostrarSistema();
  S.flujos = crearClienteFlujos({ urls: C.flujos.urls, tiempo: C.flujos.tiempo, obtenerToken: () => S.auth.obtenerToken(), sesion: () => S.sesion, fetch: fetchFlujos, esquema: S.esquema, tiempoLimiteMs: C.flujos.tiempoLimiteMs });
  const fichas = crearFichas(ctx);
  Object.assign(ctx, { flujos: S.flujos, esquema: S.esquema, config: C, ...fichas });
  const registro = crearRegistro(ctx), incidencia = crearIncidencia(ctx);
  Object.assign(ctx, { formulario: registro.editar, completar: registro.completar, entrarARegistro: registro.entrar, capturaQuieta: registro.quieto, olvidarBorradores: () => { registro.olvidar(); incidencia.olvidar(); ctx.hoy.olvidar(); }, reportar: incidencia.abrir, reportando: incidencia.abierto });
  const registros = crearRegistros(ctx);
  ctx.verPorCompletar = lista => { registros.verPorCompletar(lista); return ctx.irA("registros"); };
  ctx.listaDeRegistros = registros.lista;
  ctx.hoy = crearHoy(ctx);
  ctx.anio = crearAnio(ctx);
  const consulta = crearVistasConsulta(ctx);
  const tablero = crearTablero(ctx);
  vistas = { ...consulta, tablero: tablero.vista, registro: registro.vista, registros: registros.vista };
  leerDireccion();
  if (!vistasDelRol().some(([k]) => k === S.vista)) S.vista = "tablero";
  pintarMenu();
  escribirDireccion();
  iniciarVigilancia();
  tiempo.montar();
  if (!(await tiempo.arrancar())) await cargar();
}

iniciar();
