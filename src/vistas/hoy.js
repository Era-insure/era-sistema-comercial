// «Para mover hoy»: lo que pide atención, una vez cada cosa y con su acción al lado, y los contratos que siguen por renovar. Va en el tablero con las mismas
// reglas que Renovaciones y alertas (porMover, en src/modelo.js). Quien sólo consulta lo ve sin acciones.
import { h, $, boton, liga, seccion, segmento, capturado } from "../dom.js";

// Cuántos renglones enseña cada grupo antes de «Ver los…»
const A_LA_VISTA = { vencidos: 5, semana: 3, solas: 3 }, CONTRATOS = 5;

export function crearHoy(ctx) {
  const { S, M, Fm } = ctx;
  // deQuien: «mio» o «todos»; nulo hasta que la persona elige. todo: pidió ver la lista completa
  const como = { deQuien: null, todo: false };
  const dias = n => Fm.plural(n, "día", "días");
  const cuando = n => (n == null ? "Sin fecha" : n < 0 ? `Venció hace ${dias(-n)}` : n === 0 ? (S.D.pasado ? "Ese día" : "Hoy") : `En ${dias(n)}`);

  /* ---------- Lo que se hace con cada cosa, sin abrir su ficha ---------- */
  const registrar = x => (ctx.puede("capturar") ? boton("Registrar actividad", () => ctx.formulario("Actividades", null, { Cuenta: x.campos.Cuenta, Oportunidad: x.id, Responsable: x.campos.Responsable }),
    { tipo: "chico llano", clase: "casa-encima registrar", "aria-label": `Registrar actividad: ${x.cuenta?.nombre || ""}` }) : null);
  // Sólo en los que ya vencieron o vencen en 30 días: antes todavía no toca
  const renovar = x => (ctx.puede("capturar") && M.porRenovar(x) ? liga("Renovar", () => ctx.formulario("Contratos", x, null, { intencion: "renovar" }), { class: "casa-liga casa-encima renovar", "aria-label": `Renovar: ${x.cuenta?.nombre || ""}` }) : null);

  // Un próximo paso con fecha y sin texto, como vinieron algunos del libro, no dice qué toca hacer: se dice que falta y se escribe desde ahí
  const sinPaso = x => (x.campos.FechaProximoPaso ? "Sin próximo paso escrito" : "Sin próximo paso");
  const escribirPaso = (x, resto = {}) => (ctx.puede("capturar") ? liga("Escribirlo", () => ctx.formulario("Oportunidades", x, null, { intencion: "paso" }), { class: "casa-liga casa-encima escribir", "aria-label": `Escribir el próximo paso: ${x.cuenta?.nombre || ""}`, ...resto }) : null);
  const elPaso = x => (x.campos.ProximoPaso ? capturado(x.campos.ProximoPaso) : [h("span", { class: "casa-t-3" }, sinPaso(x)), x.campos.FechaProximoPaso ? [" ", escribirPaso(x)] : null]);

  /* ---------- Renglones ---------- */
  // Una oportunidad con su próximo paso. conNombre: de quién es, cuando la lista es de todos: «debajo» del paso donde no cabe otra columna, o en la suya. debajo y
  // accion: lo que va bajo la cuenta y lo que se hace con ella, si no son la etapa y registrar una actividad
  function renglonDePaso({ x, dias: n }, grupo, conNombre, { debajo = y => y.etapa, accion: hacer = registrar } = {}) {
    const accion = hacer(x);
    return h("tr", { class: "mover", dataset: { id: x.id, grupo, dias: n } },
      h("td", { class: "p-cuenta" }, h("button", { type: "button", class: "casa-abre", onclick: () => ctx.abrirOportunidad(x.id) }, x.cuenta?.nombre || "(Sin cuenta)"), h("small", {}, debajo(x))),
      h("td", { class: "p-paso" }, elPaso(x), conNombre === "debajo" ? h("small", {}, x.responsable || M.VACIOS.responsable) : null),
      conNombre === true ? h("td", { class: "p-quien casa-t-2" }, x.responsable || M.VACIOS.responsable) : null,
      h("td", { class: "p-cuando" }, grupo === "solas" ? `${dias(-n)} sin seguimiento` : cuando(n), grupo === "solas" || n == null ? null : h("small", {}, Fm.fechaCorta(x.campos.FechaProximoPaso, S.corte))),
      accion ? h("td", { class: "p-accion" }, accion) : null);
  }
  // Una tabla de pasos en grupos: [clave, título, qué parte se ve, renglones]
  function tablaDePasos(id, nombre, grupos, conNombre, renglon) {
    const columnas = 3 + (conNombre === true ? 1 : 0) + (ctx.puede("capturar") ? 1 : 0);
    return h("table", { class: `casa-tabla casa-tabla--fichas pasos${conNombre === true ? " con-nombre" : ""}`, id, "aria-label": nombre }, h("thead", {}, h("tr", {}, h("th", {}, "Cuenta"), h("th", {}, "Próximo paso"), conNombre === true ? h("th", {}, "Responsable") : null, h("th", {}, "Fecha"),
      ctx.puede("capturar") ? h("th", {}, h("span", { class: "casa-oculto" }, "Acción")) : null)),
    grupos.filter(([, , , L]) => L.length).map(([k, titulo, parte, L]) => h("tbody", { dataset: { grupo: k } }, titulo ? h("tr", { class: "casa-grupo" }, h("th", { colspan: String(columnas), scope: "rowgroup" }, h("b", {}, titulo), " ", parte)) : null, L.map(p => renglonDePaso(p, k, conNombre, renglon)))));
  }
  const importe = x => (x.monto == null ? "Sin monto" : `${Fm.milesElemento(x.monto)}${x.enMoneda ? "" : ` miles de ${x.moneda.toLowerCase()}`}${x.campos.TipoIngreso === "Mensual recurrente" ? " al mes" : x.campos.TipoIngreso ? " de una sola vez" : ", sin tipo de ingreso"}`);
  // conNombre: dice además quién lo tiene a su cargo
  const renglonDeContrato = ({ x, dias: n }, conNombre = false) => h("tr", { dataset: { id: x.id, dias: n } },
    h("td", { class: "k-cuenta" }, h("button", { type: "button", class: "casa-abre", onclick: () => ctx.abrirContrato(x.id) }, x.cuenta?.nombre || "(Sin cuenta)"), h("small", {}, importe(x)), conNombre ? h("small", { class: "k-quien" }, x.responsable || M.VACIOS.responsable) : null),
    h("td", { class: "k-cuando" }, h("span", { class: n < 0 ? "casa-t-mal" : null }, cuando(n)), h("small", {}, Fm.fechaCorta(x.campos.FechaVencimiento, S.corte)), renovar(x)));

  /* ---------- La parte del tablero ---------- */
  // De quién se enseña al abrir: lo de la persona si tiene algo a su cargo; si no, todo. Con el filtro de responsable puesto no se pregunta
  function vista(F) {
    const P = M.porMover(F, S.corte), yo = ctx.miPersona(), CLAVES = ["vencidos", "semana", "solas"];
    const cuenta = Q => CLAVES.reduce((t, k) => t + Q[k].length, 0), mias = Object.fromEntries(CLAVES.map(k => [k, P[k].filter(p => p.x.f.responsable === yo)])), n = cuenta(P), nMias = cuenta(mias);
    const elegible = S.filtros.responsable == null && nMias > 0 && nMias < n, deQuien = elegible ? como.deQuien ?? "mio" : "todos", V = deQuien === "mio" ? mias : P, ver = cuenta(V);
    const cambiar = (nuevo, foco) => { Object.assign(como, nuevo); ctx.fundirZona(() => { $("#paraHoy").replaceWith(vista(ctx.filtradas())); $(foco)?.focus({ preventScroll: true }); }, "#paraHoy"); };
    const cuantos = k => (como.todo ? V[k].length : Math.min(V[k].length, A_LA_VISTA[k])), corto = CLAVES.some(k => cuantos(k) < V[k].length);
    const acota = (k, uno, varios) => (cuantos(k) < V[k].length ? varios : uno).replace("#", Fm.numero(cuantos(k))).replace("##", "").replace("$", Fm.numero(V[k].length));
    const hasta = Fm.fechaCorta(Fm.isoDeDia(S.corte + M.ESTA_SEMANA), S.corte), hoyDice = S.D.pasado ? "De ese día" : "De hoy";
    const grupos = [["vencidos", "Vencidos", acota("vencidos", "$", "los # más antiguos de $")], ["semana", `${hoyDice} al ${hasta}`, acota("semana", "$", "los # primeros de $")], ["solas", "Sin seguimiento", acota("solas", "$", "las # con más días, de $")]]
      .map(([k, t, parte]) => [k, t, parte, V[k].slice(0, cuantos(k))]);
    // Lo que se dice si no hay nada: que no hay oportunidades o contratos, que los filtros no dejan ninguno o que nada toca en estos días
    const seleccion = M.hayFiltros(S.filtros) ? " de esta selección" : "", hayAbiertas = F.oportunidades.some(o => o.abierta), activos = F.contratos.filter(c => c.activo);
    const nadaQueMover = hayAbiertas ? "Nada por mover: ningún paso vencido ni para los siete días siguientes." : ctx.sinRegistros("oportunidades") || `Ninguna oportunidad abierta${seleccion}.`;
    const nadaPorRenovar = ctx.sinRegistros("contratos") || `Ningún contrato activo${seleccion}${activos.length ? " tiene vencimiento" : ""}.`;
    // Los contratos no siguen a «Lo mío»: el que vence esta semana lo ve cualquiera, con el nombre de quien lo tiene a su cargo si no es quien mira
    const siguen = P.contratos.slice(0, CONTRATOS), izquierda = seccion("moverHoy", S.D.pasado ? "Para mover ese día" : "Para mover hoy", {
      lado: elegible ? segmento("De quién", [["mio", `Lo mío, ${nMias}`], ["todos", `De todos, ${n}`]], deQuien, k => cambiar({ deQuien: k, todo: false }, `#mover-${k}`), "mover") : null },
    ver ? tablaDePasos("moverLista", "Oportunidades por mover", grupos, deQuien === "todos" && S.filtros.responsable == null && "debajo") : h("p", { class: "casa-nota", id: "nadaQueMover" }, nadaQueMover),
    h("div", { class: "pie-lista" }, corto || como.todo ? liga(como.todo ? "Ver menos" : `Ver ${ver === 1 ? "el que falta" : `los ${Fm.numero(ver)}`}`, () => cambiar({ todo: !como.todo }, "#btnMoverTodo"), { id: "btnMoverTodo", "aria-expanded": String(como.todo) }) : null,
      // Los pasos que vienen después y los contratos que vencen más adelante están en su sección. Al estrenar el sistema, lo que toca es registrar la primera
      hayAbiertas || activos.length ? liga("Ver lo que viene después", () => ctx.irA("renovaciones"), { id: "btnLoQueViene" })
        : !S.D.oportunidades.length && ctx.puede("capturar") ? boton("Registrar la primera oportunidad", () => ctx.formulario("Oportunidades"), { id: "btnPrimera" }) : null));
    Object.assign(izquierda.dataset, { n, mias: nMias, ver });
    return h("div", { class: "casa-zona", id: "paraHoy" }, h("div", { class: "casa-dos" }, izquierda,
      h("div", {}, seccion("porRenovar", "Contratos por renovar", { nota: P.contratos.length > siguen.length ? `Los ${siguen.length} que siguen, de ${Fm.numero(P.contratos.length)}` : null },
        siguen.length ? h("table", { class: "casa-tabla contratos", id: "porRenovarLista", "aria-label": "Contratos por renovar" }, h("tbody", {}, siguen.map(p => renglonDeContrato(p, p.x.f.responsable !== yo && S.filtros.responsable == null)))) : h("p", { class: "casa-nota" }, nadaPorRenovar)), faltanDatos())));
  }

  // Lo que vino del libro sin todos sus datos, sólo para quien registra. Cuenta lo que cumple los filtros: lo mismo que enseña Registros al pulsar cada número y
  // que recorre «Completarlos». No urge, así que es una línea y no un aviso
  function faltanDatos() {
    if (!ctx.puede("capturar")) return null;
    const V = M.conFiltros(S.D, S.filtros);
    const de = [["Cuentas", V.cuentas, "cuenta", "cuentas"], ["Oportunidades", V.oportunidades, "oportunidad", "oportunidades"], ["Contratos", V.contratos, "contrato", "contratos"], ["Actividades", V.actividades, "actividad", "actividades"], ["Contactos", V.contactos, "contacto", "contactos"]]
      .map(([l, L, uno, varios]) => [l, L.filter(x => x.campos?.CompletarDatos === true).length, uno, varios]).filter(([, n]) => n), n = de.reduce((t, [, k]) => t + k, 0);
    return n ? h("p", { class: "casa-nota faltan", id: "avisoCompletar", dataset: { n } }, "Faltan datos en ", de.map(([l, k, uno, varios], i) => [i ? (i === de.length - 1 ? " y " : ", ") : "", h("button", { type: "button", class: "casa-num", dataset: { lista: l }, onclick: () => ctx.verPorCompletar(l) }, Fm.plural(k, uno, varios))]), ". ",
      liga(n === 1 ? "Completarlo" : "Completarlos", () => ctx.completar(), { id: "btnCompletar" })) : null;
  }
  const paso = x => { const d = Fm.dia(x.campos.FechaProximoPaso); return `${x.campos.ProximoPaso || sinPaso(x)}${d == null ? "" : `, ${cuando(d - S.corte).toLowerCase()}`}`; };
  return { vista, tablaDePasos, renglonDeContrato, renovar, cuando, importe, paso, elPaso, sinPaso, escribirPaso, olvidar: () => Object.assign(como, { deQuien: null, todo: false }) };
}
