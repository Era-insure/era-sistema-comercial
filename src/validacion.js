// Formulario de preguntas del área comercial (1 de diciembre de 2026: validación del manual; 1.4.2: preguntas por ronda).
// Inicia sesión con Microsoft (mismo registro que el sistema), lee por el flujo RC_Validacion las preguntas abiertas
// (ordenadas de mayor a menor importancia) y las reglas, y guarda las respuestas por el mismo flujo en la lista
// ComValidacionRespuestas. Ningún contenido del negocio vive en esta página: todo llega del flujo, también el título de la
// ronda, la presentación y las capturas (columnas CapturaAntes y CapturaAhora, imágenes PNG en base64).
import cfg from "../config/validacion.js";
import { crearAutenticacion, crearAutenticacionInyectada, clasificarErrorAcceso, urlAprobacionAdministrador } from "./auth.js";
import { h, vaciar, $ } from "./dom.js";
import { VERSION } from "./version.js";

const S = { auth: null, sesion: null, preguntas: [], ronda: null, todas: false, orden: new Map(), previas: new Map(), cambios: new Map(), guardando: false };
const versionApp = `validacion ${VERSION}`;

function logoMicrosoft() {
  const NS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(NS, "svg");
  for (const [k, v] of [["viewBox", "0 0 21 21"], ["width", "21"], ["height", "21"], ["aria-hidden", "true"], ["focusable", "false"]]) svg.setAttribute(k, v);
  for (const [x, y, c] of [[1, 1, "#F25022"], [11, 1, "#7FBA00"], [1, 11, "#00A4EF"], [11, 11, "#FFB900"]]) {
    const r = document.createElementNS(NS, "rect");
    for (const [k, v] of [["x", x], ["y", y], ["width", 9], ["height", 9], ["fill", c]]) r.setAttribute(k, String(v));
    svg.append(r);
  }
  return svg;
}
const botonMicrosoft = () => h("button", { class: "btn-ms", type: "button", id: "btnMicrosoft", onclick: () => S.auth.iniciarSesion() }, logoMicrosoft(), h("span", {}, "Iniciar sesión con Microsoft"));

function caja(titulo, texto, acciones = [], detalle) {
  $("#formulario").hidden = true; $("#barra").hidden = true;
  const c = $("#caja"); c.hidden = false;
  vaciar(c, h("h1", { tabindex: "-1" }, titulo), [texto].flat().filter(Boolean).map(t => h("p", {}, t)),
    acciones.length ? h("div", { class: "ac-acciones" }, acciones) : null, detalle ? h("p", { class: "detalle-tecnico" }, detalle) : null);
  c.querySelector("h1").focus({ preventScroll: true });
  document.title = `${titulo} · Sistema comercial ERA`;
}

async function flujo(cuerpo) {
  const token = await S.auth.obtenerToken();
  const control = new AbortController();
  const reloj = setTimeout(() => control.abort(), cfg.flujos.tiempoLimiteMs);
  try {
    const r = await fetch(cfg.flujos.url, { method: "POST", signal: control.signal, headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ ...cuerpo, versionApp }) });
    const t = await r.text();
    return { estado: r.status, cuerpo: t ? JSON.parse(t) : {} };
  } finally { clearTimeout(reloj); }
}

/* ---------- Formulario ---------- */
function valorActual(clave) {
  return S.cambios.get(clave) || S.previas.get(clave) || { valida: "", respuesta: "", comentario: "" };
}
function anotar(clave, campo, valor) {
  const v = { ...valorActual(clave), [campo]: valor };
  S.cambios.set(clave, v);
  pintarAvance();
  if (!S.guardando) pintarPendientes();
}
function pintarPendientes() { const e = $("#estadoGuardado"); e.className = "va-estado"; e.textContent = `${S.cambios.size} sin guardar`; }
const cuantas = (L, una, varias) => `${L.length} ${L.length === 1 ? una : varias}`;
function pintarAvance() {
  const preg = S.preguntas.filter(p => p.Tipo === "Pregunta"), reg = S.preguntas.filter(p => p.Tipo === "Regla");
  const listo = p => { const v = valorActual(p.Title); return p.Tipo === "Pregunta" ? !!(v.respuesta || "").trim() : v.valida === "Sí" || v.valida === "No"; };
  $("#avance").textContent = [preg.length ? `${preg.filter(listo).length} de ${cuantas(preg, "pregunta", "preguntas")}` : "", reg.length ? `${reg.filter(listo).length} de ${cuantas(reg, "regla", "reglas")}` : ""].filter(Boolean).join(", ");
  $("#btnGuardar").disabled = S.guardando || S.cambios.size === 0;
}

/* Captura del libro: sólo se acepta una imagen PNG en base64. En pantallas angostas se recorre de lado para poder leerla. */
function captura(datos, pie, tema) {
  if (!/^[A-Za-z0-9+/]+=*$/.test(datos || "")) return null;
  const img = h("img", { alt: `${tema}. ${pie}`, src: `data:image/png;base64,${datos}` });
  return h("figure", { class: "va-captura" }, h("figcaption", {}, pie), h("div", { class: "va-lienzo", tabindex: "0", role: "region", "aria-label": `Captura. ${tema}. ${pie}` }, img));
}
// Lo contestado se dice con palabra; la hoja sólo la enseña cuando la pregunta ya tiene respuesta, y se quita si se borra
const contestada = () => h("span", { class: "casa-estado casa-estado--bien va-lista" }, "Contestada");
const marcar = (el, si) => el.closest(".va-tarjeta").classList.toggle("contestada", si);
function tarjetaRonda(p) {
  const v = valorActual(p.Title), id = `c-${p.Title}`, previa = S.previas.get(p.Title);
  const area = h("textarea", { id, class: "casa-entrada", rows: "3", maxlength: "4000", "aria-describedby": `q-${p.Title}`,
    oninput: e => { anotar(p.Title, "respuesta", e.target.value); marcar(e.target, !!e.target.value.trim()); } });
  area.value = v.respuesta || "";
  return h("article", { class: `va-tarjeta va-de-ronda${v.respuesta ? " contestada" : ""}`, dataset: { clave: p.Title } },
    h("div", { class: "va-encabezado" }, h("h2", { class: "va-tema" }, h("span", { class: "va-num" }, String(S.orden.get(p.Title))), h("span", {}, p.Tema)), contestada()),
    p.Motivo ? h("p", { class: "va-texto" }, p.Motivo) : null,
    captura(p.CapturaAntes, S.ronda.pieAntes, p.Tema), captura(p.CapturaAhora, S.ronda.pieAhora, p.Tema),
    h("p", { class: "va-pregunta", id: `q-${p.Title}` }, p.Texto), p.Nota ? h("p", { class: "va-texto" }, p.Nota) : null,
    h("label", { for: id }, "Tu respuesta"), area,
    previa ? h("p", { class: "va-previa" }, "Ya enviaste una respuesta; si la cambias, se guarda la nueva y la anterior queda en el historial.") : null);
}

function tarjeta(p) {
  const v = valorActual(p.Title);
  const id = `c-${p.Title}`;
  const cab = h("div", { class: "va-encabezado" }, h("span", { class: "va-clave" }, p.Title), h("span", { class: `casa-estado casa-estado--${{ Alta: "mal", Media: "ojo" }[p.Importancia] || "fin"}` }, `Importancia ${String(p.Importancia).toLowerCase()}`),
    p.Tipo === "Pregunta" ? h("span", { class: "va-fuente" }, `Prioridad ${S.orden.get(p.Title)}`) : null,
    S.todas ? h("span", { class: "casa-estado" }, `Responde: ${p.DirigidaA}`) : null, contestada());
  const previa = S.previas.get(p.Title);
  const nota = previa ? h("p", { class: "va-previa" }, "Ya enviaste una respuesta; si la cambias, se guarda la nueva y la anterior queda en el historial.") : null;
  if (p.Tipo === "Pregunta") {
    const area = h("textarea", { id, class: "casa-entrada", rows: "3", maxlength: "4000", oninput: e => { anotar(p.Title, "respuesta", e.target.value); marcar(e.target, !!e.target.value.trim()); } });
    area.value = v.respuesta || "";
    return h("article", { class: `va-tarjeta${v.respuesta ? " contestada" : ""}`, dataset: { clave: p.Title } }, cab, h("p", { class: "va-texto" }, p.Texto),
      p.Motivo ? h("p", { class: "va-motivo" }, `Por qué importa: ${p.Motivo}`) : null, h("p", { class: "va-fuente" }, `Fuente: ${p.Fuente}`),
      h("label", { for: id }, "Tu respuesta"), area, nota);
  }
  const nombre = `v-${p.Title}`;
  const opcion = val => {
    const r = h("input", { type: "radio", name: nombre, value: val, checked: v.valida === val, onchange: e => { anotar(p.Title, "valida", val); marcar(e.target, true); } });
    return h("label", {}, r, val === "Sí" ? "Sí, es correcta" : "No, hay que corregirla");
  };
  const com = h("textarea", { id, class: "casa-entrada", rows: "2", maxlength: "4000", oninput: e => anotar(p.Title, "comentario", e.target.value) });
  com.value = v.comentario || "";
  return h("article", { class: `va-tarjeta${v.valida ? " contestada" : ""}`, dataset: { clave: p.Title } }, cab, h("p", { class: "va-texto" }, p.Texto),
    h("p", { class: "va-motivo" }, p.Motivo), h("p", { class: "va-fuente" }, `Fuente: ${p.Fuente}`),
    h("fieldset", {}, h("legend", { class: "casa-oculto" }, `¿La regla ${p.Title} es correcta?`), h("div", { class: "va-opciones" }, opcion("Sí"), opcion("No"))),
    h("label", { for: id }, "Comentario (obligatorio si contestas que no)"), com, nota);
}

function mostrarFormulario(titulo) {
  $("#caja").hidden = true; $("#formulario").hidden = false; $("#barra").hidden = false;
  document.title = `${titulo} · Sistema comercial ERA`;
  pintarAvance();
  $("#formulario h1").focus({ preventScroll: true });
}
/* Una ronda: sólo las preguntas que el flujo entrega como vigentes, con su título, su presentación y sus capturas */
function pintarRonda(preg) {
  $("#subtitulo").textContent = S.ronda.titulo;
  document.body.classList.add("va-ronda");
  vaciar($("#formulario"),
    h("section", { class: "va-intro" }, h("h1", { tabindex: "-1" }, S.ronda.titulo),
      S.todas ? h("p", { class: "va-admin" }, `Vista de administrador: así las ve ${[...new Set(preg.map(p => p.DirigidaA))].join(" y ")}. Lo que escribas aquí se guarda con tu nombre.`) : null,
      (S.ronda.presentacion || []).map(t => h("p", {}, t)),
      h("p", {}, "Puedes guardar a medias y volver con la misma liga: tus respuestas se conservan."),
      h("p", { class: "va-desliza" }, "Desliza cada captura hacia un lado para ver el renglón completo.")),
    h("section", { class: "va-seccion", "aria-label": "Preguntas" }, preg.map(tarjetaRonda)));
  mostrarFormulario(S.ronda.titulo);
}

function pintarFormulario() {
  const preg = S.preguntas.filter(p => p.Tipo === "Pregunta").sort((a, b) => a.Prioridad - b.Prioridad);
  const reg = S.preguntas.filter(p => p.Tipo === "Regla").sort((a, b) => a.Prioridad - b.Prioridad);
  preg.forEach((p, i) => S.orden.set(p.Title, i + 1));
  if (!S.preguntas.length) { caja("Por ahora no tienes preguntas", "Si esperabas alguna, avisa a Leonardo Ramírez."); return; }
  if (S.ronda && preg.every(p => p.Tema)) { pintarRonda(preg); return; }
  const grupos = [];
  for (const r of reg) { const g = grupos.find(x => x.nombre === r.Grupo); if (g) g.reglas.push(r); else grupos.push({ nombre: r.Grupo, reglas: [r] }); }
  vaciar($("#formulario"),
    h("section", { class: "va-intro" }, h("h1", { tabindex: "-1" }, `Hola, ${S.sesion.nombre}`),
      S.todas
        ? h("p", { class: "va-admin" }, `Vista de administrador: ves lo de todos, ${cuantas(preg, "pregunta", "preguntas")} y ${cuantas(reg, "regla", "reglas")}, con quién responde cada una. Cada persona sólo ve las suyas.`)
        : h("p", {}, `Te ${preg.length + reg.length === 1 ? "toca" : "tocan"} ${cuantas(preg, "pregunta", "preguntas")} y ${cuantas(reg, "regla", "reglas")}. Responde primero las preguntas, que están de mayor a menor importancia, y después marca si cada regla es correcta. El manual de uso adjunto en el correo explica cada pantalla y cada regla con su fuente.`),
      h("p", {}, "Puedes guardar a medias y volver con la misma liga: tus respuestas se conservan. Cada envío queda registrado con tu nombre, la fecha y la hora.")),
    h("section", { class: "va-seccion", "aria-labelledby": "t-preguntas" }, h("h2", { id: "t-preguntas" }, `1. ${S.todas ? "Preguntas abiertas" : "Tus preguntas"} (${preg.length})`),
      h("p", {}, "Ordenadas de mayor a menor importancia. Si no sabes una respuesta, escribe quién la puede contestar."), preg.map(tarjeta)),
    h("section", { class: "va-seccion", "aria-labelledby": "t-reglas" }, h("h2", { id: "t-reglas" }, `2. ${S.todas ? "Reglas de negocio" : "Tus reglas por validar"} (${reg.length})`),
      h("p", {}, "Marca si cada regla describe bien cómo debe trabajar el área comercial. Si alguna no es correcta, explica en el comentario cómo debería ser."),
      grupos.map(g => [h("h3", { class: "va-grupo" }, g.nombre), g.reglas.map(tarjeta)])));
  mostrarFormulario("Validación del manual");
}

async function guardar() {
  const faltan = [...S.cambios].filter(([, v]) => v.valida === "No" && !(v.comentario || "").trim()).map(([k]) => k);
  const estado = $("#estadoGuardado");
  if (faltan.length) {
    estado.className = "va-estado error"; estado.textContent = `Escribe un comentario en ${faltan.join(", ")}: contestaste que no es correcta.`;
    document.querySelector(`[data-clave="${faltan[0]}"] textarea`)?.focus();
    return;
  }
  const enviado = new Map(S.cambios);
  const lote = [...enviado].map(([clave, v]) => ({ clave, valida: v.valida || "Sin respuesta", respuesta: v.respuesta || "", comentario: v.comentario || "" }));
  let fallo = false;
  S.guardando = true; pintarAvance();
  estado.className = "va-estado"; estado.textContent = "Guardando…";
  try {
    let guardadas = 0;
    for (let i = 0; i < lote.length; i += 200) {
      const r = await flujo({ accion: "guardar", respuestas: lote.slice(i, i + 200) });
      if (r.estado !== 200) throw new Error(r.cuerpo?.mensaje || `El servicio respondió ${r.estado}`);
      guardadas += r.cuerpo.guardadas;
    }
    for (const x of lote) S.previas.set(x.clave, { valida: x.valida === "Sin respuesta" ? "" : x.valida, respuesta: x.respuesta, comentario: x.comentario });
    // Lo que se escribió mientras se guardaba no se pierde: sigue pendiente para el siguiente envío
    for (const [clave, v] of enviado) if (S.cambios.get(clave) === v) S.cambios.delete(clave);
    estado.className = "va-estado ok"; estado.textContent = `Se guardaron ${guardadas} ${guardadas === 1 ? "respuesta" : "respuestas"}. Gracias.`;
    document.body.dataset.guardado = String(guardadas);
  } catch (e) {
    estado.className = "va-estado error"; estado.textContent = `No se guardó: ${e.name === "AbortError" ? "el servicio tardó demasiado" : String(e.message).replace(/\.\s*$/, "")}. Tus respuestas siguen en la página; vuelve a intentarlo.`;
    fallo = true;
  } finally { S.guardando = false; pintarAvance(); if (!fallo && S.cambios.size) pintarPendientes(); } // el aviso de error no se tapa
}

async function iniciar() {
  $("#btnGuardar").addEventListener("click", guardar);
  window.addEventListener("beforeunload", e => { if (S.cambios.size) { e.preventDefault(); e.returnValue = ""; } });
  const local = ["127.0.0.1", "localhost"].includes(location.hostname) && typeof window.__tokenPruebaLocal === "string";
  try { S.auth = local ? crearAutenticacionInyectada({ ...cfg, pruebaLocal: { roles: [] } }) : crearAutenticacion(cfg); }
  catch (e) { caja("No se cargó el inicio de sesión", "Vuelve a cargar la página; si se repite, avisa a Leonardo Ramírez.", [], String(e.message)); return; }
  try { S.sesion = await S.auth.iniciar(); }
  catch (e) {
    if (clasificarErrorAcceso(e) === "sinasignacion") { caja("Tu cuenta no tiene acceso a este formulario", "Pide acceso a Leonardo Ramírez.", [botonMicrosoft()], "Código de Microsoft: AADSTS50105"); return; }
    if (clasificarErrorAcceso(e) === "consentimiento") { caja("Falta la aprobación del administrador", "Avisa a Leonardo Ramírez; un administrador de Microsoft 365 la concede una sola vez.", [botonMicrosoft()], urlAprobacionAdministrador(cfg.entra)); return; }
    caja("No se pudo iniciar sesión", "Vuelve a intentarlo; si se repite, avisa a Leonardo Ramírez.", [botonMicrosoft()], e?.errorCode || ""); return;
  }
  if (!S.sesion) {
    caja("Preguntas del área comercial", ["Entra con tu cuenta profesional o educativa de ERA, la misma de Outlook y Teams.", "Sólo pueden responder las personas invitadas."], [botonMicrosoft()]);
    document.body.dataset.listo = "sesion"; return;
  }
  caja("Leyendo las preguntas", "Un momento…");
  try {
    const r = await flujo({ accion: "leer" });
    if (r.estado === 403 || r.estado === 401) { caja("Tu cuenta no está invitada a este formulario", "Si debes participar, avisa a Leonardo Ramírez.", []); document.body.dataset.listo = "sinpermiso"; return; }
    if (r.estado !== 200) throw new Error(r.cuerpo?.mensaje || `El servicio respondió ${r.estado}`);
    S.preguntas = r.cuerpo.preguntas || [];
    S.ronda = r.cuerpo.ronda || null;
    S.todas = r.cuerpo.todas === true;
    for (const x of r.cuerpo.respuestas || []) S.previas.set(x.Clave, { valida: x.Valida === "Sin respuesta" ? "" : x.Valida, respuesta: x.Respuesta || "", comentario: x.Comentario || "" });
    S.sesion.nombre = r.cuerpo.persona?.nombre || S.sesion.nombre;
    pintarFormulario();
    document.body.dataset.listo = "1";
  } catch (e) {
    caja("No se pudieron leer las preguntas", "Vuelve a cargar la página en un momento.", [h("button", { class: "casa-boton casa-boton--accion", type: "button", id: "btnRecargar", onclick: () => location.reload() }, "Volver a cargar")], String(e.message));
    document.body.dataset.listo = "error";
  }
}
iniciar();
