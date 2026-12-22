// Avance contra la meta comercial anual (C-08). La meta vive en la configuración del tablero
// (tablero.metaAnualMilesDolares); la fijó la Gerencia Comercial el 8 de diciembre de 2026. Qué mide cada parte está en
// una sola definición (DEFINICION_META y avanceMeta en modelo.js): hoy, asegurado = cartera anualizada de los contratos
// activos y potencial = pipeline ponderado de las oportunidades abiertas, en dólares y con los filtros aplicados.
// Presentación según la auditoría del director de la 1.4.0: titular de estado (M2), sin porcentaje combinado (M1),
// marca de la meta con su nombre (M3), tinta neutra propia de la meta (M4) y cada cifra con su detalle (B1).
import { h, abrirPanel } from "../dom.js";

export function crearMeta(ctx) {
  const { S, M, Fm } = ctx;
  const metaMiles = () => ctx.config?.tablero?.metaAnualMilesDolares ?? S.config?.tablero?.metaAnualMilesDolares ?? null;
  const anio = () => new Date(S.corte * 864e5).getUTCFullYear();
  const hayFiltros = () => M.FILTROS.some(([k]) => S.filtros[k] != null);
  const mil = Fm.milesEnteros;

  // Frase de estado: con la meta por cubrir dice cuánto falta; con la meta cubierta, cuánto cubre lo asegurado y,
  // aparte, cuánto suma el pipeline ponderado
  function estado(av) {
    // 1.4.1 (n1): el titular no mezcla lo asegurado con el pipeline ponderado, igual que el caso cubierto
    // 1.4.1 (p3): sin cartera asegurada con estos filtros no se escribe «cubre el 0 %»
    if (!(av.asegurado > 0)) return { titular: `No hay cartera asegurada con estos filtros para la meta de ${anio()}`,
      secundaria: av.potencial > 0 ? `Con el pipeline ponderado faltarían ${mil(av.faltante)} miles de dólares para llegar a ${mil(av.meta)}.`
        : `Tampoco hay pipeline ponderado; la meta de ${mil(av.meta)} miles de dólares está por cubrir.` };
    if (!av.cubierta) return { titular: `La cartera asegurada cubre el ${Fm.porcentaje(av.pctAsegurado).replace(" ", "\u00a0")} de la meta de ${anio()}`,
      secundaria: `Con el pipeline ponderado faltarían ${mil(av.faltante)} miles de dólares para llegar a ${mil(av.meta)}.` };
    // Espacio de no separación entre la cifra y «%»: en el teléfono el titular no los parte en dos renglones
    return { titular: `La cartera asegurada cubre el ${Fm.porcentaje(av.pctAsegurado).replace(" ", " ")} de la meta de ${anio()}`,
      secundaria: `Con el pipeline ponderado, ${mil(av.total)} miles de dólares: ${mil(av.excedente)} por encima de ${mil(av.meta)}.` };
  }

  // Gráfica de bala en tinta neutra: asegurado y potencial sobre una pista que mide la meta (o el total, si lo
  // supera); la meta es una raya con su nombre encima. Imagen con nombre accesible; las cifras van escritas aparte
  function barra(av, id) {
    const escala = Math.max(av.meta, av.total) || 1;
    const pos = v => Math.min(100, (v / escala) * 100);
    const a = h("span", { class: "meta-seg meta-asegurado" }), p = h("span", { class: "meta-seg meta-potencial" });
    a.style.width = `${pos(av.asegurado).toFixed(2)}%`; p.style.width = `${pos(av.potencial).toFixed(2)}%`;
    const x = pos(av.meta);
    const marca = h("span", { class: "meta-marca", "aria-hidden": "true" });
    const etiqueta = h("span", { class: `meta-marca-etq${x > 80 ? " a-la-izquierda" : x < 20 ? " a-la-derecha" : ""}`, "aria-hidden": "true" }, `Meta: ${mil(av.meta)}`);
    marca.style.left = `${x.toFixed(2)}%`; etiqueta.style.left = `${x.toFixed(2)}%`;
    const resto = av.cubierta ? `${mil(av.excedente)} por encima de la meta` : `faltan ${mil(av.faltante)}`;
    return h("div", { class: "meta-barra", id, role: "img", "aria-label": `Meta de ${mil(av.meta)} miles de dólares: asegurado ${mil(av.asegurado)} (${Fm.porcentaje(av.pctAsegurado)} de la meta), potencial ${mil(av.potencial)} (${Fm.porcentaje(av.pctPotencial)}); ${resto} miles de dólares.` },
      etiqueta, h("span", { class: "meta-pista" }, a, p), marca);
  }

  // B1: ficha de formación del faltante o del excedente, con la meta, las dos cifras (que abren su propio detalle),
  // la operación escrita y los filtros
  function abrirFormacion(av) {
    const valor = av.cubierta ? av.excedente : av.faltante;
    const op = av.cubierta ? `${mil(av.asegurado)} + ${mil(av.potencial)} − ${mil(av.meta)} = ${mil(valor)}` : `${mil(av.meta)} − ${mil(av.asegurado)} − ${mil(av.potencial)} = ${mil(valor)}`;
    const r = v => Math.round(v / 1000);
    const cuadra = (av.cubierta ? r(av.asegurado) + r(av.potencial) - r(av.meta) : r(av.meta) - r(av.asegurado) - r(av.potencial)) === r(valor);
    const enlace = (parte, texto) => h("button", { type: "button", class: "lnk", onclick: () => ctx.abrirCifra(M.DEFINICION_META[parte].cifra) }, texto);
    abrirPanel(av.cubierta ? "Por encima de la meta" : "Faltante para la meta", "Cómo se forma la cifra",
      h("dl", { class: "ficha" },
        h("dt", {}, "Definición"), h("dd", {}, av.cubierta ? "Asegurado más potencial, menos la meta." : "La meta menos el asegurado y el potencial."),
        h("dt", {}, "Meta anual"), h("dd", {}, `${mil(av.meta)} miles de dólares de ${anio()}: configuración del tablero, fijada por la Gerencia Comercial el 8 de diciembre de 2026.`),
        h("dt", {}, "Asegurado"), h("dd", {}, enlace("asegurado", `${mil(av.asegurado)} miles de dólares`), h("span", { class: "cap" }, M.DEFINICION_META.asegurado.texto)),
        h("dt", {}, "Potencial"), h("dd", {}, enlace("potencial", `${mil(av.potencial)} miles de dólares`), h("span", { class: "cap" }, M.DEFINICION_META.potencial.texto)),
        h("dt", {}, "Operación"), h("dd", { id: "metaOperacion" }, `${op} miles de dólares`, cuadra ? null : h("span", { class: "cap" }, "Las cifras van redondeadas a miles; el resultado se calcula sin redondear.")),
        h("dt", {}, "Filtros"), h("dd", {}, ctx.textoFiltros()),
        h("dt", {}, "Fecha de corte"), h("dd", {}, Fm.fechaDeDia(S.corte))),
      h("p", { class: "dr-tot", id: "drTot", dataset: { n: 1, valor } }, h("span", {}, "Total: ", h("b", {}, mil(valor)), " miles de dólares")));
  }

  // Cifra con su leyenda; en el tablero cada número abre su detalle
  function cifra(clave, titulo, valor, pct, definicion, accion) {
    const v = mil(valor);
    const ley = clave === "excedente" ? null : h("span", { class: `meta-ley meta-${clave}`, "aria-hidden": "true" });
    return h("div", { class: "meta-c", dataset: { meta: clave, valor } },
      h("span", { class: "meta-t" }, ley, titulo),
      h("span", { class: "meta-v" }, accion && v !== "0" ? h("button", { type: "button", class: "num-link", "aria-label": `${titulo}: ${v} miles de dólares. Ver cómo se forma la cifra.`, onclick: accion }, v) : h("b", {}, v),
        h("span", { class: "meta-u" }, " miles de dólares", pct != null ? h("span", { class: "meta-pct" }, ` · ${Fm.porcentaje(pct)} de la meta`) : null)),
      h("span", { class: "meta-d" }, definicion));
  }

  function cifras(av, conAcciones) {
    const D = M.DEFINICION_META;
    const ab = k => (conAcciones ? () => ctx.abrirCifra(D[k].cifra) : null);
    const ultima = av.cubierta
      ? cifra("excedente", "Por encima de la meta", av.excedente, null, "Asegurado más potencial, menos la meta.", conAcciones ? () => abrirFormacion(av) : null)
      : cifra("faltante", "Faltante", av.faltante, null, "La meta menos el asegurado y el potencial.", conAcciones ? () => abrirFormacion(av) : null);
    return h("div", { class: "meta-cifras" },
      cifra("asegurado", "Asegurado", av.asegurado, av.pctAsegurado, D.asegurado.texto, ab("asegurado")),
      cifra("potencial", "Potencial", av.potencial, av.pctPotencial, D.potencial.texto, ab("potencial")),
      ultima);
  }

  function notas(av) {
    const n = [];
    if (av.fueraDeMoneda) n.push(av.fueraDeMoneda === 1 ? "1 contrato u oportunidad en otra moneda no se suma: no se convierte de moneda."
      : `${Fm.numero(av.fueraDeMoneda)} contratos u oportunidades en otra moneda no se suman: no se convierten de moneda.`);
    if (hayFiltros()) n.push("Con filtros, el avance es sólo de la selección; la meta es de toda ERA.");
    return n;
  }

  // Tarjeta del tablero general
  function tarjeta(F, clase = "") {
    const m = metaMiles();
    const t = `Meta comercial de ${anio()}`;
    if (!(Number(m) > 0)) return h("section", { class: `tarjeta-sc ${clase}`, id: "t-meta", "aria-labelledby": "t-meta-t" }, h("h2", { id: "t-meta-t" }, t), h("p", { class: "muted" }, "La meta anual no está en la configuración de este ambiente."));
    const av = M.avanceMeta(F, m);
    const e = estado(av);
    return h("section", { class: `tarjeta-sc ${clase} meta`, id: "t-meta", "aria-labelledby": "t-meta-t", dataset: { meta: av.meta, asegurado: av.asegurado, potencial: av.potencial, cubierta: String(av.cubierta) } },
      // A la izquierda, lo que hay que saber; a la derecha, con qué se sostiene
      h("div", { class: "meta-dice" }, h("h2", { id: "t-meta-t" }, t),
        h("p", { class: "meta-titular", id: "metaTitular" }, e.titular),
        h("p", { class: "meta-secundaria", id: "metaSecundaria" }, e.secundaria)),
      h("div", { class: "meta-prueba" }, barra(av, "metaBarra"), cifras(av, true)),
      // 1.4.1 (p1): las notas van juntas en un bloque al pie de la tarjeta
      h("div", { class: "meta-notas" }, h("p", { class: "nota-filtro" }, `Meta anual: ${mil(av.meta)} miles de dólares, fijada por la Gerencia Comercial el 8 de diciembre de 2026.`), notas(av).map(x => h("p", { class: "nota-filtro" }, x))));
  }

  // Franja del reporte para Dirección: la misma cuenta y la misma frase, sin acciones
  function franjaReporte(F) {
    const m = metaMiles();
    if (!(Number(m) > 0)) return null;
    const av = M.avanceMeta(F, m);
    const e = estado(av);
    return h("section", { class: "rep-meta", id: "repMeta", "aria-labelledby": "repMeta-t", dataset: { meta: av.meta, asegurado: av.asegurado, potencial: av.potencial } },
      h("h3", { id: "repMeta-t" }, e.titular), h("p", { class: "sub meta-secundaria" }, e.secundaria),
      barra(av, "repMetaBarra"), cifras(av, false),
      ...notas(av).map(x => h("p", { class: "sub" }, x)));
  }

  return { tarjeta, franjaReporte, estado };
}
