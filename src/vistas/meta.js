// La respuesta del tablero: cuánto del año está asegurado y cuánto puede entrar. Con meta anual (C-08) dice qué parte cubre y la dibuja; sin ella, que es como
// está en producción mientras se confirma qué mide, dice cuánto suma y no le falta nada: ni barra ni naranja.
// La meta vive en la configuración del tablero (tablero.metaAnualMilesDolares), con su origen (tablero.metaOrigen). Qué mide cada parte está en una sola
// definición (DEFINICION_META y avanceMeta en modelo.js): hoy, asegurado = cartera anualizada de los contratos activos y lo que puede entrar = pipeline
// ponderado de las oportunidades abiertas, en dólares y con los filtros puestos. Lo firme y lo probable nunca se suman en un solo porcentaje (M1).
import { h, liga, numero as num } from "../dom.js";

export function crearMeta(ctx) {
  const { S, M, Fm } = ctx, mil = Fm.milesEnteros;
  const origen = () => ctx.config?.tablero?.metaOrigen ?? S.config.tablero.metaOrigen;
  const metaMiles = () => ctx.config?.tablero?.metaAnualMilesDolares ?? S.config?.tablero?.metaAnualMilesDolares ?? null;
  // La meta es la de hoy también al ver otro día: no guarda historia, y se dice
  const anio = () => new Date(S.hoy * 864e5).getUTCFullYear();
  const hayFiltros = () => M.hayFiltros(S.filtros);
  const t = (hoy, antes) => (S.D?.pasado ? antes : hoy);
  // Espacio de no separación entre la cifra y «%»: en el teléfono la frase no los parte en dos renglones
  const pct = v => Fm.porcentaje(v).replace(" ", "\u00a0");

  // Lo que no entra en estas cifras se cuenta y se abre: si no, lo asegurado y lo que puede entrar parecerían de todo lo registrado
  const enOtraMoneda = c => ["anualizada", "ponderado"].flatMap(k => c[k].elementos.filter(x => !x.enMoneda && x[M.CIFRAS[k].campo] != null));
  const sinHonorario = c => [...c.anualizada.elementos, ...c.abiertas.elementos].filter(x => x.anualizado == null);
  const cuantos = L => [["Contratos", "contrato", "contratos"], ["Oportunidades", "oportunidad", "oportunidades"]].map(([lista, uno, varios]) => [L.filter(x => x.lista === lista).length, uno, varios]).filter(([n]) => n).map(x => Fm.plural(...x)).join(" y ");

  // La frase y su apoyo. cifra(texto, clave): cómo se escribe un número; en el tablero abre lo que lo forma y en el reporte es texto
  function dicho(F, cifra) {
    const m = metaMiles(), av = M.avanceMeta(F, m), n = av.cifras.abiertas.valor, conFiltros = hayFiltros() ? " con estos filtros" : "", notas = [];
    // Si ninguna oportunidad tiene monto, ya lo dice la frase del apoyo
    const ajenos = enOtraMoneda(av.cifras), sinMonto = sinHonorario(av.cifras).filter(x => av.potencial > 0 || x.lista === "Contratos");
    if (ajenos.length) notas.push([" ", cifra(cuantos(ajenos), "otraMoneda"), ` en otra moneda no se ${ajenos.length === 1 ? "suma" : "suman"}.`]);
    if (sinMonto.length) notas.push([" ", cifra(cuantos(sinMonto), "sinMonto"), " todavía sin monto."]);
    const asegurado = cifra(mil(av.asegurado), "anualizada"), potencial = cifra(mil(av.potencial), "ponderado"), abiertas = cifra(Fm.plural(n, "oportunidad abierta", "oportunidades abiertas"), "abiertas");
    if (!av.meta) {
      const frase = av.asegurado > 0 ? [`La cartera asegurada ${t("suma", "sumaba")} `, asegurado, " miles de dólares al año"] : `No ${t("hay", "había")} cartera asegurada${conFiltros}`;
      const apoyo = !n ? `${av.asegurado > 0 ? "No" : "Tampoco"} ${t("hay", "había")} oportunidades abiertas.`
        : !(av.potencial > 0) ? [`${t("Hay", "Había")} `, abiertas, ", todavía sin monto."] : [`${t("Pueden", "Podían")} entrar `, potencial, av.asegurado > 0 ? " más, de " : " miles de dólares al año, de ", abiertas, "."];
      return { av, frase, apoyo: [apoyo, notas] };
    }
    if (hayFiltros()) notas.push(" La meta es de toda ERA.");
    if (S.D?.pasado) notas.push(" Se compara con la meta de hoy.");
    const meta = mil(av.meta), frase = av.asegurado > 0 ? [`La cartera asegurada ${t("cubre", "cubría")} el `, cifra(pct(av.pctAsegurado), "anualizada"), ` de la meta de ${anio()}`] : `No ${t("hay", "había")} cartera asegurada${conFiltros} para la meta de ${anio()}`;
    const apoyo = av.cubierta ? ["Con lo que puede entrar son ", potencial, " más: ", cifra(`${mil(av.excedente)} miles de dólares`, "meta"), ` por encima de ${meta}.`]
      : av.potencial > 0 ? ["Con los ", potencial, " que pueden entrar faltarían ", cifra(`${mil(av.faltante)} miles de dólares`, "meta"), ` para llegar a ${meta}.`] : [`Tampoco ${t("hay", "había")} nada por entrar: faltan `, cifra(`${mil(av.faltante)} miles de dólares`, "meta"), "."];
    return { av, frase, apoyo: [apoyo, notas] };
  }

  // Gráfica de bala: lo asegurado y lo que puede entrar sobre una pista que mide la meta, o el total si la rebasa. La raya naranja es la meta, la única señal
  // naranja del tablero. Es una imagen con nombre; sus tres partes van escritas debajo
  function barra(av, id) {
    const escala = Math.max(av.meta, av.total) || 1, pos = v => `${Math.min(100, (v / escala) * 100).toFixed(2)}%`;
    const a = h("i", { class: "meta-asegurado" }), p = h("i", { class: "meta-potencial" }), raya = h("i", { class: "meta-raya" });
    a.style.width = pos(av.asegurado); p.style.width = pos(av.potencial); raya.style.left = pos(av.meta);
    const resto = av.cubierta ? `${mil(av.excedente)} por encima` : `faltan ${mil(av.faltante)}`;
    return h("div", { class: "meta-barra", id, role: "img", "aria-label": `Meta de ${mil(av.meta)} miles de dólares: asegurado ${mil(av.asegurado)}, el ${Fm.porcentaje(av.pctAsegurado)}; puede entrar ${mil(av.potencial)}, el ${Fm.porcentaje(av.pctPotencial)}; ${resto}.` }, h("span", {}, a, p), raya);
  }
  const parte = (clave, valor, texto) => h("div", { class: `meta-parte meta-parte--${clave}`, dataset: { meta: clave } }, h("b", {}, valor), h("span", {}, texto));
  const dibujo = (av, id) => h("div", { class: "meta", id: `${id}Caja`, dataset: { meta: av.meta, asegurado: av.asegurado, potencial: av.potencial, cubierta: String(av.cubierta) } }, barra(av, id),
    h("div", { class: "meta-partes" }, parte("asegurado", pct(av.pctAsegurado), "asegurado"), parte("potencial", pct(av.pctPotencial), "puede entrar"), parte("meta", mil(av.meta), "meta")));

  function respuesta(F) {
    const c = M.calcularCifras(F), nombres = { anualizada: "Cartera asegurada", ponderado: "Lo que puede entrar", abiertas: "Oportunidades abiertas", meta: "Lo que falta o sobra para la meta", sinMonto: "Todavía sin monto", otraMoneda: "En otra moneda, sin sumar" };
    const lista = (k, L, ...importe) => [() => ctx.abrirLista(nombres[k], `Al ${Fm.fechaDeDia(S.corte)}, con los filtros aplicados`, L, ...importe), { [k]: "1" }];
    const abre = k => (k === "meta" ? [abrirFormacion, { meta: "resto" }] : k === "sinMonto" ? lista(k, sinHonorario(c)) : k === "otraMoneda" ? lista(k, enOtraMoneda(c), "anualizado", "miles, en su moneda") : [() => ctx.abrirCifra(k), { kpi: k, valor: c[k].valor }]);
    const { av, frase, apoyo } = dicho(F, (texto, k) => { const [alPulsar, dataset] = abre(k); return num(texto, alPulsar, `${nombres[k]}: ${texto}`, { dataset }); });
    return ctx.respuesta({ frase, apoyo, lado: av.meta ? dibujo(av, "metaBarra") : null });
  }

  // En la ficha de lo asegurado y en la de lo que puede entrar: qué parte de la meta es, y lo que falta. Con un filtro no se compara: la meta es de toda ERA
  function contra(clave) {
    const parte = Object.keys(M.DEFINICION_META).find(k => M.DEFINICION_META[k].cifra === clave), av = parte && metaMiles() && !hayFiltros() ? M.avanceMeta(ctx.filtradas(), metaMiles()) : null;
    return av && [`${pct(parte === "asegurado" ? av.pctAsegurado : av.pctPotencial)} de ${mil(av.meta)} miles de dólares, la meta de ${anio()}. `, liga(av.cubierta ? "Ver por cuánto se rebasa" : "Ver cuánto falta", abrirFormacion, { id: "btnContraMeta" })];
  }

  // B1: cómo se forma lo que falta o lo que sobra, con la meta, las dos cifras (que abren su propio detalle), la operación escrita y los filtros
  const abrirFormacion = () => ctx.mostrarFicha(formacion);
  function formacion() {
    const av = M.avanceMeta(ctx.filtradas(), metaMiles()), valor = av.cubierta ? av.excedente : av.faltante;
    const op = av.cubierta ? `${mil(av.asegurado)} + ${mil(av.potencial)} − ${mil(av.meta)} = ${mil(valor)}` : `${mil(av.meta)} − ${mil(av.asegurado)} − ${mil(av.potencial)} = ${mil(valor)}`;
    const r = v => Math.round(v / 1000);
    const cuadra = (av.cubierta ? r(av.asegurado) + r(av.potencial) - r(av.meta) : r(av.meta) - r(av.asegurado) - r(av.potencial)) === r(valor);
    const enlace = (k, texto) => liga(texto, () => ctx.abrirCifra(M.DEFINICION_META[k].cifra));
    return { titulo: av.cubierta ? "Por encima de la meta" : "Falta para la meta", sub: "Cómo se forma la cifra", contenido: [
      h("p", { class: "dr-tot", id: "drTot", dataset: { n: 1, valor } }, h("span", {}, "Total: ", h("b", {}, mil(valor)), " miles de dólares")),
      h("dl", { class: "casa-ficha" },
        h("dt", {}, "Definición"), h("dd", {}, av.cubierta ? "Lo asegurado más lo que puede entrar, menos la meta." : "La meta menos lo asegurado y lo que puede entrar."),
        h("dt", {}, "Meta anual"), h("dd", {}, `${mil(av.meta)} miles de dólares de ${anio()}: configuración del tablero, ${origen()}.`),
        h("dt", {}, "Asegurado"), h("dd", {}, enlace("asegurado", `${mil(av.asegurado)} miles de dólares`), h("span", { class: "cap" }, M.DEFINICION_META.asegurado.texto)),
        h("dt", {}, "Puede entrar"), h("dd", {}, enlace("potencial", `${mil(av.potencial)} miles de dólares`), h("span", { class: "cap" }, M.DEFINICION_META.potencial.texto)),
        h("dt", {}, "Operación"), h("dd", { id: "metaOperacion" }, `${op} miles de dólares`, cuadra ? null : h("span", { class: "cap" }, "Las cifras van redondeadas a miles; el resultado se calcula sin redondear.")),
        h("dt", {}, "Filtros"), h("dd", {}, ctx.textoFiltros()),
        h("dt", {}, "Fecha de corte"), h("dd", {}, Fm.fechaDeDia(S.corte)))] };
  }

  // Franja del reporte para Dirección: la misma frase y el mismo dibujo, sin nada que pulsar. Sin meta el reporte ya lo dice en su lectura. Con un filtro, como en el
  // tablero, no se compara: la meta es de toda ERA
  function franjaReporte(F) {
    if (!(Number(metaMiles()) > 0)) return null;
    if (hayFiltros()) {
      const av = M.avanceMeta(F, null);
      return h("section", { class: "rep-meta", id: "repMeta", "aria-labelledby": "repMeta-t", dataset: { asegurado: av.asegurado, potencial: av.potencial } },
        h("div", {}, h("h3", { id: "repMeta-t" }, `${mil(av.asegurado)} asegurado y ${mil(av.potencial)} puede entrar, de lo filtrado`), h("p", { class: "casa-nota" }, "En miles de dólares al año. La meta es de toda ERA: con un filtro no se compara.")));
    }
    const { av, frase, apoyo } = dicho(F, texto => texto);
    return h("section", { class: "rep-meta", id: "repMeta", "aria-labelledby": "repMeta-t", dataset: { meta: av.meta, asegurado: av.asegurado, potencial: av.potencial } },
      h("div", {}, h("h3", { id: "repMeta-t" }, frase), h("p", { class: "casa-nota" }, apoyo)), dibujo(av, "repMetaBarra"));
  }
  return { respuesta, franjaReporte, contra };
}
