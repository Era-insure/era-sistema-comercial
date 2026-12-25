// Tablero general. De arriba abajo: el año por delante (vistas/anio.js), qué hay que mover hoy (vistas/hoy.js) y cómo va, una parte a la vez: oportunidades,
// cartera y seguimiento. Cada cantidad es una barra con su valor escrito, que abre lo que la forma o filtra; no hace falta otra biblioteca ni una
// tabla aparte. Los filtros afectan todo.
import { h, repintar, $, barras, seccion, segmento, liga, numero as num } from "../dom.js";
import { crearMeta } from "./meta.js";

const CLIENTES = 10;
const TONO = { Rojo: "mal", Amarillo: "ojo", Verde: "bien", Cerrado: "fin" };

export function crearTablero(ctx) {
  const { S, M, Fm } = ctx, meta = ctx.meta = crearMeta(ctx), mil = Fm.milesEnteros;
  let parte = "oportunidades"; // la de «Cómo va» que se está viendo
  const corteTxt = () => `Al ${Fm.fechaDeDia(S.corte)}, con los filtros aplicados`;
  const antesDe = () => `Oportunidades abiertas con la fecha del próximo paso antes de ${S.D.hoy}`;
  const suma = L => L.reduce((t, x) => t + x.n, 0);
  // Con un filtro puesto falta en lo que se eligió, no en el sistema: los contratos y las actividades no tienen etapa, y ese filtro los deja fuera
  const elegida = () => (M.hayFiltros(S.filtros) ? " de esta selección" : "");
  // Una cifra escrita con sus palabras. Si es cero no se pulsa: no hay nada que ver
  const cifra = (k, valor, texto, nombre) => (valor ? num(texto, () => ctx.abrirCifra(k), nombre, { dataset: { kpi: k, valor } }) : h("span", { dataset: { kpi: k, valor } }, texto));
  const abrirNumero = (n, nombre, abrir) => num(Fm.numero(n), abrir, `${nombre}: ${Fm.numero(n)}`);
  const titulo = (...hijos) => h("h3", { class: "casa-h3" }, hijos);

  /* ---------- Oportunidades: por etapa y por tipo de cliente ---------- */
  // Las barras enseñan todas las etapas aunque haya una elegida: así se puede pasar a otra. La elegida es la que cuenta en lo demás
  function oportunidades(F) {
    const c = M.calcularCifras(F), todas = ctx.filtradas("etapa").oportunidades, conMonto = M.conMonto(c.abiertas.elementos, "ponderado"), G = M.pipelinePorGrupo(F), V = M.vencidosPorGrupo(F.oportunidades, S.corte);
    const ninguna = todas.length ? null : ctx.sinRegistros("oportunidades") || "Sin oportunidades en esta selección.";
    const etapas = S.D.etapas.map(e => { const L = todas.filter(o => o.etapa === e.Etapa), con = M.conMonto(L, "anualizado"), al = mil(M.suma(L, "anualizado"));
      return { k: e.Etapa, v: L.length, texto: Fm.numero(L.length), apoyo: !L.length ? null : con ? `${al} al año` : "sin monto", cerrada: !e.EsAbierta, vacia: !L.length, dice: `${e.Etapa}: ${Fm.plural(L.length, "oportunidad", "oportunidades")}, ${con ? `${al} miles de dólares al año` : "sin monto"}. Filtrar por esta etapa.` }; });
    const abrir = (g, campo) => () => ctx.abrirLista(`Oportunidades abiertas de ${g.t.toLowerCase()}`, corteTxt(), g.L, campo);
    const fila = (k, t, n, potencial, vencidos, abre) => h("tr", { dataset: { tipoCliente: k, n, ponderado: potencial } }, h("th", { scope: "row" }, t), h("td", { class: "casa-n" }, num(Fm.numero(n), abre[0], `Oportunidades abiertas de ${t.toLowerCase()}: ${Fm.numero(n)}`)),
      h("td", { class: "casa-n" }, num(mil(potencial), abre[1], `Lo que puede entrar de ${t.toLowerCase()}: ${mil(potencial)}`)), h("td", { class: "casa-n" }, abrirNumero(vencidos, `Próximos pasos vencidos de ${t.toLowerCase()}`, abre[2])));
    return h("div", { class: "casa-dos" },
      h("div", {}, titulo(cifra("abiertas", c.abiertas.valor, Fm.plural(c.abiertas.valor, "oportunidad abierta", "oportunidades abiertas"), `Oportunidades abiertas: ${Fm.numero(c.abiertas.valor)}`), c.abiertas.valor ? `, ${Fm.numero(conMonto)} con monto` : ""),
        ninguna ? h("p", { class: "casa-nota" }, ninguna) : barras("g-embudo", "Oportunidades por etapa", etapas, i => ctx.alternarFiltro("etapa", i.k, "comoVa"), { eleccion: S.filtros.etapa ?? null })),
      h("div", {}, titulo("Por tipo de cliente"),
        h("table", { class: "casa-tabla cifras", id: "pipelineGrupos" }, h("thead", {}, h("tr", {}, h("th", {}, h("span", { class: "casa-oculto" }, "Tipo de cliente")), h("th", { class: "casa-n" }, "Abiertas"), h("th", { class: "casa-n" }, "Puede entrar"), h("th", { class: "casa-n" }, "Pasos vencidos"))),
          h("tbody", {}, G.map((g, i) => fila(g.k, g.t, g.n, g.ponderado, V[i].n, [abrir(g, "anualizado"), abrir(g, "ponderado"), () => ctx.abrirLista(`Próximos pasos vencidos de ${g.t.toLowerCase()}`, antesDe(), V[i].L)]))),
          h("tfoot", {}, fila("total", "Total", c.abiertas.valor, c.ponderado.valor, suma(V), [() => ctx.abrirCifra("abiertas"), () => ctx.abrirCifra("ponderado"), () => ctx.abrirLista("Próximos pasos vencidos", antesDe(), V.flatMap(x => x.L))]))),
        Fm.sumaRedonda(G.map(g => g.ponderado), c.ponderado.valor) ? null : h("p", { class: "casa-nota" }, Fm.NOTA_REDONDEO)));
  }

  /* ---------- Cartera: cuánto pesa cada cliente y si se repite ---------- */
  function cartera(F) {
    const c = M.calcularCifras(F), L = M.carteraPorCuenta(F), total = M.concentracion(F, 1).total, fuera = M.carteraFueraDeClientes(F), resto = L.slice(CLIENTES), otros = resto.reduce((t, x) => t + x.anual, 0);
    const ninguna = L.length ? null : ctx.sinRegistros("contratos") || (F.contratos.some(x => x.activo) ? "Ningún contrato activo tiene su monto en dólares." : "Sin contratos activos en esta selección.");
    const seRepite = x => (x.mensual && x.unaVez ? `${Fm.milesElemento(x.unaVez)} no se repite` : x.mensual ? `${Fm.milesElemento(x.mensual)} al mes` : "de una sola vez");
    const quienes = L.slice(0, CLIENTES).map(x => ({ k: x.cuenta, id: x.contratos[0].campos.Cuenta, v: x.anual, texto: Fm.milesElemento(x.anual), apoyo: [h("span", { class: "peso" }, Fm.porcentajeFijo(total ? x.anual / total : 0)), seRepite(x)],
      dice: `${x.cuenta}: ${Fm.milesElemento(x.anual)} miles de dólares al año, el ${Fm.porcentajeFijo(total ? x.anual / total : 0)} de la cartera; ${seRepite(x)}. Ver la cuenta.` }));
    return h("div", {}, titulo(cifra("activos", c.activos.valor, Fm.plural(c.activos.valor, "contrato activo", "contratos activos"), `Contratos activos: ${Fm.numero(c.activos.valor)}`), c.activos.valor ? [": ", cifra("recurrente", c.recurrente.valor, `${mil(c.recurrente.valor)} al mes`, `Ingreso recurrente: ${mil(c.recurrente.valor)} miles de dólares al mes`),
      " y ", cifra("unavez", c.unavez.valor, mil(c.unavez.valor), `De una sola vez o porcentaje: ${mil(c.unavez.valor)} miles de dólares`), " que no se repiten"] : ""),
    ninguna ? h("p", { class: "casa-nota" }, ninguna) : h("div", { class: "barras-anchas" }, barras("g-cartera", "Cartera al año por cliente", quienes, i => ctx.abrirCuenta(i.id))),
    resto.length ? h("p", { class: "casa-nota", id: "otrosClientes" }, `${Fm.plural(resto.length, "cliente más suma", "clientes más suman")} `, num(Fm.milesElemento(otros), () => ctx.abrirLista("Contratos de los demás clientes", corteTxt(), resto.flatMap(x => x.contratos), "anualizado"), `Los demás clientes: ${Fm.milesElemento(otros)}`), ` al año, el ${Fm.porcentajeFijo(otros / total)}.`) : null,
    fuera.length ? h("p", { class: "casa-nota", id: "notaCartera" }, `${Fm.plural(fuera.length, "contrato activo es de una cuenta que no está marcada", "contratos activos son de cuentas que no están marcadas")} como cliente. `, liga("Ver cuáles", () => ctx.abrirLista("Contratos activos de cuentas que no son cliente", "Revisa la relación de la cuenta o el estado del contrato", fuera, "anualizado"))) : null);
  }

  /* ---------- Seguimiento: el semáforo, qué se ha hecho y quién ---------- */
  function seguimiento(F) {
    const reglas = M.reglasSemaforo(S.D.umbrales), sem = M.SEMAFOROS.map(s => { const L = F.oportunidades.filter(o => o.semaforo.estado === s); return { k: s, L, v: L.length, texto: Fm.numero(L.length), tono: TONO[s], vacia: !L.length, dice: `${s}: ${Fm.plural(L.length, "oportunidad", "oportunidades")}. Ver cuáles.` }; });
    const tipos = M.actividadPorTipo(F.actividades, S.corte, 30), nAct = suma(tipos), act = M.actividadPorResponsable(F.actividades, S.corte, 30), venc = M.vencidosPorResponsable(F.oportunidades, S.corte), sinHacer = `Sin actividades${elegida()} en los últimos 30 días.`;
    const personas = [...new Map([...act, ...venc].map(x => [x.persona, x.responsable])).entries()].map(([persona, responsable]) => ({ persona, responsable, a: act.find(x => x.persona === persona), v: venc.find(x => x.persona === persona) }))
      .sort((x, y) => (y.v?.n || 0) - (x.v?.n || 0) || (y.a?.n || 0) - (x.a?.n || 0) || x.responsable.localeCompare(y.responsable, "es"));
    const ultimas = tipo => `Actividades de los últimos 30 días${tipo ? `: ${tipo}` : ""}`;
    return h("div", { class: "casa-dos" },
      h("div", {}, titulo("Semáforo de seguimiento"), F.oportunidades.length ? barras("g-semaforo", "Oportunidades por color del semáforo", sem, i => ctx.abrirLista(`Semáforo: ${i.k}`, corteTxt(), i.L)) : h("p", { class: "casa-nota" }, ctx.sinRegistros("oportunidades") || "Sin oportunidades en esta selección."),
        h("p", { class: "casa-nota" }, reglas.Resumen, S.D.pasado ? " Son los plazos de hoy." : ""),
        h("details", { class: "desplegado", id: "ayudaSemaforo" }, h("summary", {}, "Cómo se calcula el semáforo"), h("ul", {}, ["Verde", "Amarillo", "Rojo", "Cerrado", "Seguimiento", "ProximoPaso"].map(k => h("li", {}, reglas[k]))))),
      h("div", {}, titulo(nAct ? num(Fm.plural(nAct, "actividad", "actividades"), () => ctx.abrirLista(ultimas(), corteTxt(), tipos.flatMap(x => x.actividades)), `Actividades de los últimos 30 días: ${Fm.numero(nAct)}`) : "Actividades", " en los últimos 30 días"),
        tipos.length ? barras("g-tipos", "Actividades por tipo", tipos.map(x => ({ k: x.tipo, v: x.n, L: x.actividades, texto: Fm.numero(x.n), dice: `${x.tipo}: ${Fm.plural(x.n, "actividad", "actividades")}. Ver cuáles.` })), i => ctx.abrirLista(ultimas(i.k), corteTxt(), i.L)) : h("p", { class: "casa-nota" }, sinHacer),
        personas.length ? h("table", { class: "casa-tabla cifras", id: "porResponsable" }, h("thead", {}, h("tr", {}, h("th", {}, "Responsable"), h("th", { class: "casa-n" }, "Actividades"), h("th", { class: "casa-n" }, "Pasos vencidos"))),
          h("tbody", {}, personas.map(({ persona, responsable, a, v }) => h("tr", { dataset: { persona, actividades: a?.n || 0, vencidos: v?.n || 0 } }, h("th", { scope: "row" }, liga(responsable, () => ctx.alternarFiltro("responsable", persona, "comoVa"), { "aria-label": `Filtrar por ${responsable}` })),
            h("td", { class: "casa-n" }, abrirNumero(a?.n || 0, `Actividades de ${responsable}`, () => ctx.abrirLista(`${ultimas()}: ${responsable}`, corteTxt(), a.actividades))), h("td", { class: "casa-n" }, abrirNumero(v?.n || 0, `Próximos pasos vencidos de ${responsable}`, () => ctx.abrirLista(`Próximos pasos vencidos de ${responsable}`, antesDe(), v.oportunidades))))))) : null));
  }

  const PARTES = { oportunidades, cartera, seguimiento };
  function comoVa(F) {
    const cambiar = k => { parte = k; return ctx.fundirZona(() => { $("#comoVa").replaceWith(comoVa(ctx.filtradas())); $(`#va-${k}`).focus({ preventScroll: true }); }, "#comoVaZona"); };
    return seccion("comoVa", S.D.pasado ? "Cómo iba" : "Cómo va", { clase: "aparte", lado: segmento("Qué parte se ve", [["oportunidades", "Oportunidades"], ["cartera", "Cartera"], ["seguimiento", "Seguimiento"]], parte, cambiar, "va") },
      h("div", { class: "casa-zona", id: "comoVaZona", dataset: { parte } }, PARTES[parte](F)), h("p", { class: "casa-nota unidad" }, "Los importes van en miles de dólares al año, salvo que se diga otra cosa."));
  }

  // Arriba, el año por delante; en la hoja, lo de hoy o lo del mes que se eligió. Sin la figura (si su archivo no cargó) lo mismo se dice en una frase
  const vista = F => repintar($("#v-tablero"), ctx.anio.tablero(F) || meta.respuesta(F), h("div", { class: "casa-hoja casa-zona", id: "tableroHoja" }, ctx.anio.delMes(F) || ctx.hoy.vista(F), comoVa(F)));
  return { vista };
}
