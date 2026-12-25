// Panel «Reportar un problema», al pie del menú. No guarda ni manda nada por su cuenta: abre el correo de la persona con el reporte
// escrito, y ella lo envía. La dirección de quien atiende sale de la lista de personas que llega al iniciar sesión, nunca del código.
import { h, abrirPanel, panelAbierto, anunciar, $ } from "../dom.js";
import { VERSION } from "../version.js";
import { ultimoError } from "../flujos.js";
import { TIPOS, AFECTA, CUANDO, FALTA, faltantes, datosTecnicos, componer, enlaceCorreo } from "../incidencia.js";

const vacio = () => ({ tipo: "falla", quePaso: "", queHacia: "", afecta: "", cuando: "" });
function navegador() {
  const m = (navigator.userAgentData?.brands || []).find(b => /Edge|Chrome/.test(b.brand));
  return m ? `${m.brand} ${m.version} en ${navigator.userAgentData.platform || "otro sistema"}` : navigator.userAgent.slice(0, 160);
}

export function crearIncidencia(ctx) {
  const { S, Fm } = ctx;
  const demo = () => S.config.modo === "demo";
  let v = vacio(), contexto = null, preparado = false;
  // Quien atiende es alguien de hoy, también al ver otro día. Si la página se abrió en otro día y hoy no se ha leído, se busca en lo que se ve
  const responsable = () => [ctx.datosDeHoy(), S.D].map(D => D?.usuarios.get(Number(S.config.soporte?.persona))).find(Boolean) || null;

  // La sección, la hora y el error son los del momento en que se abre: es cuando la persona está viendo el problema
  function abrir() {
    if (preparado) olvidar(); // lo que ya se preparó no reaparece en el siguiente reporte
    ctx.tiempoDeFicha.pausar(); // con la reproducción andando, la sección cambiaría detrás de lo que se está escribiendo
    contexto = { version: VERSION, ambiente: S.config.nombre, seccion: $("#tituloVista").firstChild?.textContent || "", hora: Fm.fechaHora(new Date().toISOString()), error: ultimoError(), navegador: navegador() };
    return formulario();
  }

  function formulario(mal = []) {
    const campo = (clave, etiqueta, el, ayuda) => {
      const id = `inc_${clave}`, falta = mal.includes(clave), notas = [ayuda && `${id}_ayuda`, falta && `${id}_msg`].filter(Boolean).join(" ");
      el.id = id;
      if (notas) el.setAttribute("aria-describedby", notas);
      if (falta) el.setAttribute("aria-invalid", "true");
      el.addEventListener("input", () => { v[clave] = el.value; });
      return h("div", { class: `casa-campo campo${falta ? " invalido" : ""}` }, h("label", { for: id }, etiqueta), el,
        ayuda && h("span", { class: "casa-ayuda", id: `${id}_ayuda` }, ayuda), falta && h("span", { class: "casa-error-campo msg", id: `${id}_msg` }, FALTA[clave]));
    };
    const lista = (clave, opciones) => h("select", { class: "casa-entrada" }, !v[clave] && h("option", { value: "" }, "Elige una opción"), opciones.map(([k, t]) => h("option", { value: k, selected: k === v[clave] }, t)));
    const largo = clave => { const a = h("textarea", { class: "casa-entrada", rows: "3", maxlength: "2000" }); a.value = v[clave]; return a; };
    const quien = responsable();
    return abrirPanel("Reportar un problema", quien ? `Lo atiende ${quien.nombre}` : "",
      h("form", { id: "formIncidencia", class: "incidencia", novalidate: true, onsubmit: e => { e.preventDefault(); preparar(); } },
        campo("tipo", "¿De qué se trata?", lista("tipo", TIPOS)),
        campo("quePaso", "¿Qué pasó?", largo("quePaso"), "No escribas contraseñas ni datos personales. Para señalar un registro basta su identificador, por ejemplo OP-012."),
        campo("queHacia", "¿Qué estabas haciendo?", largo("queHacia")),
        campo("afecta", "¿A quién afecta?", lista("afecta", AFECTA)),
        campo("cuando", "¿Para cuándo hace falta?", lista("cuando", CUANDO)),
        tecnicos(),
        h("div", { class: "form-pie" }, h("button", { type: "submit", class: "casa-boton casa-boton--accion", id: "btnPrepararReporte" }, "Preparar el correo"))));
  }
  const tecnicos = () => h("div", { class: "inc-tecnicos" }, h("h3", {}, "Datos que se agregan solos"), h("dl", {}, datosTecnicos(contexto).map(([k, d]) => [h("dt", {}, k), h("dd", {}, d)])));

  async function copiar(texto) {
    try { await navigator.clipboard.writeText(texto); return true; } catch { return false; }
  }
  async function preparar() {
    const mal = faltantes(v);
    if (mal.length) { await formulario(mal); $(`#inc_${mal[0]}`)?.focus(); return; }
    const quien = responsable(), reporte = componer(v, contexto), { enlace, cabe } = enlaceCorreo(quien?.correo, reporte);
    if (!cabe) await copiar(reporte.cuerpo);
    // Pasa por la página para que un registro a medio capturar no la haga preguntar si la persona quiere salir (registro.js)
    const abrirCorreo = () => { if (demo()) return; const a = h("a", { href: enlace, hidden: true }); document.body.append(a); a.click(); a.remove(); };
    const texto = `${reporte.asunto}\n\n${reporte.cuerpo}`;
    preparado = true;
    await abrirPanel(demo() ? "Así saldría tu reporte" : "Falta enviarlo desde tu correo",
      demo() ? "En la demostración no se manda nada" : "",
      h("p", { id: "incAviso" }, demo() ? "En el sistema real se abre tu correo con este texto y sólo hay que enviarlo."
        : [`Se abre tu correo con el reporte${quien ? ` para ${quien.nombre}` : ". Escribe la dirección de quien administra el sistema"}. Revísalo y pulsa Enviar.`, cabe ? null : " Es largo: pégalo en el mensaje, ya está copiado."]),
      !demo() && h("p", { class: "casa-nota" }, `¿No se abrió? Copia el reporte y mándalo${quien?.correo ? ` a ${quien.correo}` : " a quien administra el sistema"}.`),
      h("pre", { class: "inc-texto", id: "incTexto", tabindex: "0", "aria-label": "Texto del reporte" }, texto),
      h("div", { class: "form-pie" },
        h("button", { type: "button", class: "casa-boton", id: "btnCorregirReporte", onclick: () => { preparado = false; formulario(); } }, "Corregir"),
        h("button", { type: "button", class: "casa-boton", id: "btnCopiarReporte", onclick: async e => {
          const b = e.currentTarget, bien = await copiar(texto);
          b.textContent = bien ? "Reporte copiado" : "Selecciona el texto y cópialo";
          anunciar(b.textContent + ".");
          if (!bien) getSelection().selectAllChildren($("#incTexto"));
        } }, "Copiar el reporte"),
        !demo() && h("button", { type: "button", class: "casa-boton casa-boton--accion", id: "btnAbrirCorreo", onclick: abrirCorreo }, "Abrir otra vez el correo")));
    abrirCorreo();
  }
  function olvidar() { v = vacio(); contexto = null; preparado = false; }
  // El panel es del reporte y no de una ficha: si la página cambia de día, se queda como está (src/vistas/tiempo.js)
  const abierto = () => panelAbierto() && !!$("#drCuerpo #formIncidencia, #drCuerpo #incTexto");
  return { abrir, olvidar, abierto };
}
