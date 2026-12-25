// Vistas de consulta: Oportunidades (embudo y tablero por etapa), Cuentas, Actividades, Renovaciones y alertas, y Reporte para Dirección. Todas calculan con las
// mismas funciones del modelo, así que cada cifra tiene una sola definición y cuadra entre vistas. Cada una empieza por su respuesta, en el marco, y sigue con lo
// que la sostiene, en la hoja.
import { h, vaciar, repintar, $, barra, boton, liga, numero as num, seccion, segmento, insigniaSeguimiento, capturado } from "../dom.js";
import { crearMeta } from "./meta.js";

// Cuántos renglones enseña cada lista larga antes de ofrecer el resto
const VENCIDOS = 8, PROXIMOS = 10, CAMBIOS = 10, ACTIVIDADES = 30;

export function crearVistasConsulta(ctx) {
  const { S, M, Fm } = ctx, meta = crearMeta(ctx), mil = Fm.milesEnteros;
  const D = () => S.D, en = (hoy, antes) => (S.D.pasado ? antes : hoy);
  const alCorte = () => `Al ${Fm.fechaDeDia(S.corte)}, con los filtros aplicados`;
  // La acción de la sección va en el marco, en naranja; en otro día no se ofrece y en la hoja se dice por qué
  const accion = (id, texto, hacer) => (ctx.puede("capturar") ? boton(texto, hacer, { tipo: "accion", id }) : null);
  const soloConsulta = () => (ctx.enPasado() ? ctx.soloHoy("capturar", () => null) : null);
  const oculto = texto => h("span", { class: "casa-oculto" }, texto);
  // Una lista que enseña sólo una parte lo dice y ofrece el resto
  const verMas = (id, texto, hacer, mas = {}) => h("div", { class: "pie-lista" }, liga(texto, hacer, { id, ...mas }));

  // En las tablas por etapa, los renglones redondeados a miles pueden no sumar su total: entonces una nota lo dice, como en «Por tipo de cliente» (D-31). Cada suma
  // es [listas de oportunidades que se suman, lista del total]
  const porEtapa = ops => D().etapas.map(e => ops.filter(x => x.etapa === e.Etapa));
  const notaRedondeo = (atributos, sumas) => (sumas.every(([partes, total, columnas = ["anualizado", "ponderado"]]) => columnas.every(k => Fm.sumaRedonda(partes.map(L => M.suma(L, k)), M.suma(total, k)))) ? null : h("p", { class: "casa-nota", ...atributos }, Fm.NOTA_REDONDEO));

  /* ---------- Oportunidades: embudo y tablero por etapa ---------- */
  function oportunidades(F) {
    const c = M.calcularCifras(F), L = c.abiertas.elementos, n = L.length, conMonto = M.conMonto(L, "anualizado"), anual = M.suma(L, "anualizado");
    const abiertas = num(Fm.plural(n, "oportunidad abierta", "oportunidades abiertas"), () => ctx.abrirCifra("abiertas"), `Oportunidades abiertas: ${Fm.numero(n)}`, { dataset: { kpi: "abiertas", valor: n } });
    const frase = !n ? `No ${en("hay", "había")} oportunidades abiertas` : !conMonto ? [abiertas, ", todavía sin monto"]
      : [abiertas, ` ${n === 1 ? en("vale", "valía") : en("valen", "valían")} `, num(mil(anual), () => ctx.abrirLista("Honorario anualizado de las oportunidades abiertas", alCorte(), L, "anualizado"), `Honorario anualizado de las oportunidades abiertas: ${mil(anual)}`), " miles de dólares al año"];
    const apoyo = conMonto ? [conMonto < n ? `${Fm.numero(conMonto)} con monto. ` : "", `Por la probabilidad de su etapa ${en("pueden", "podían")} entrar `, num(mil(c.ponderado.valor), () => ctx.abrirCifra("ponderado"), `Lo que puede entrar: ${mil(c.ponderado.valor)}`, { dataset: { kpi: "ponderado", valor: c.ponderado.valor } }), "."] : null;
    const cuerpo = $("#opCuerpo") || h("div", { id: "opCuerpo", class: "casa-zona" });
    repintar($("#v-oportunidades"), ctx.respuesta({ frase, apoyo, lado: accion("btnNuevaOportunidad", "Nueva oportunidad", () => ctx.formulario("Oportunidades")) }),
      h("div", { class: "casa-hoja" }, soloConsulta(), h("div", { class: "barra-hoja" }, segmento("Cómo ver las oportunidades", [["embudo", "Embudo"], ["tablero", "Tablero por etapa"]], S.subvista, k => { S.subvista = k; ctx.fundirZona(() => oportunidades(ctx.filtradas()), "#opCuerpo"); }, "sub"), h("div", { class: "casa-lado-derecho", id: "boardNav", hidden: true })), cuerpo));
    (S.subvista === "tablero" ? tablero : embudo)(F, cuerpo);
  }

  // Cada etapa es un renglón: su barra, que filtra, y lo que vale. Las barras se quedan en la página al filtrar, para poder volver a pulsarlas; lo que se funde es la
  // lista de la etapa elegida, debajo. Si la lista no se vería, el embudo sube y viaja completo hasta que el renglón elegido queda debajo del encabezado
  function elegirEtapa(k) {
    const lejos = S.filtros.etapa !== k && $("#e-tabla tbody").getBoundingClientRect().bottom > innerHeight * 0.6;
    return ctx.alternarFiltro("etapa", k, "e-tabla", lejos ? { viaja: "#e-tabla", renglon: () => $(`#e-tabla tr[data-etapa="${CSS.escape(k)}"]`) } : null);
  }
  function embudo(F, cont) {
    const base = ctx.filtradas("etapa"), ops = base.oportunidades, eleccion = S.filtros.etapa ?? null, vacia = S.filtros.etapa == null && !ops.length ? ctx.sinRegistros("oportunidades") : null;
    const items = D().etapas.map(e => { const L = ops.filter(x => x.etapa === e.Etapa); return { k: e.Etapa, L, n: L.length, v: L.length, texto: Fm.numero(L.length), cerrada: !e.EsAbierta, vacia: !L.length, anual: M.suma(L, "anualizado"), pon: e.EsAbierta ? M.suma(L, "ponderado") : null, prob: e.Probabilidad, conMonto: M.conMonto(L, "anualizado") > 0, dice: `${e.Etapa}: ${Fm.plural(L.length, "oportunidad", "oportunidades")}. ${eleccion === e.Etapa ? "Quitar el filtro." : "Filtrar por esta etapa."}` }; });
    const maximo = Math.max(1, ...items.map(i => i.n)), importe = (i, k) => (i.n && !i.conMonto ? h("span", { class: "casa-t-3" }, "sin monto") : mil(i[k]));
    const abiertas = ops.filter(x => x.abierta), cerradas = ops.filter(x => !x.abierta), cartera = base.contratos.filter(x => x.activo);
    // Lo cerrado ya entró o ya no va a entrar: «Puede entrar» sólo lo dice lo que sigue abierto, y es el mismo número de la frase
    const grupos = [["abiertas", "Oportunidades abiertas", abiertas], ["cerradas", "Oportunidades cerradas", cerradas], ["total", "Total de oportunidades", ops], ["cartera", "Cartera activa (contratos)", cartera]];
    const suma = (t, L, campo, etq) => { const texto = mil(M.suma(L, campo)); return num(texto, () => ctx.abrirLista(`${t}: ${etq}`, "Elementos que forman el importe, con los filtros aplicados", L, campo), `${t}: ${etq} ${texto} miles de dólares`); };
    const filtrar = i => elegirEtapa(i.k), elegidas = eleccion ? F.oportunidades : null;
    if (vacia) { vaciar(cont, h("p", { class: "casa-nota" }, vacia)); return; }
    repintar(cont, h("div", { class: "casa-tabla-caja", role: "region", tabindex: "0", "aria-label": "Oportunidades por etapa; desplaza con las flechas" }, h("table", { id: "e-tabla", class: `casa-tabla embudo${eleccion ? " con-eleccion" : ""}` },
      h("thead", {}, h("tr", {}, h("th", {}, "Etapa y número de oportunidades"), h("th", { class: "casa-n e-prob" }, "Probabilidad"), h("th", { class: "casa-n" }, "Al año"), h("th", { class: "casa-n" }, "Puede entrar"))),
      h("tbody", {}, items.map((i, n) => h("tr", { dataset: { etapa: i.k, n: i.n, anual: i.anual, pon: i.pon ?? "" } }, h("td", { class: "e-barra" }, barra(i, { id: `e-${n}`, max: maximo, eleccion, alPulsar: filtrar })),
        h("td", { class: "casa-n e-prob casa-t-2" }, Fm.porcentaje(i.prob)), h("td", { class: "casa-n" }, importe(i, "anual")), h("td", { class: "casa-n" }, i.cerrada ? "" : importe(i, "pon"))))),
      // Con una etapa elegida lo que sigue es su lista: los totales son de todas
      eleccion ? null : h("tfoot", {}, grupos.map(([k, t, L]) => h("tr", { dataset: { grupo: k, n: L.length, anual: M.suma(L, "anualizado"), pon: k === "abiertas" ? M.suma(L, "ponderado") : "" } },
        h("th", { scope: "row" }, h("div", { class: "barra-pie" }, h("span", { class: "barra-nombre" }, t), num(Fm.numero(L.length), () => ctx.abrirLista(t, "Elementos que se cuentan, con los filtros aplicados", L), `${t}: ${Fm.numero(L.length)}`))), h("td", { class: "e-prob" }),
        h("td", { class: "casa-n" }, suma(t, L, "anualizado", "honorario anualizado")), h("td", { class: "casa-n" }, k === "abiertas" ? suma(t, L, "ponderado", "honorario ponderado") : "")))))),
      h("p", { class: "casa-nota unidad" }, "Los importes van en miles de dólares al año."),
      eleccion ? null : notaRedondeo({ id: "e-notaRedondeo" }, [[porEtapa(abiertas), abiertas], [porEtapa(cerradas), cerradas, ["anualizado"]], [porEtapa(ops), ops, ["anualizado"]], [[abiertas, cerradas], ops, ["anualizado"]]]),
      h("div", { class: "casa-zona", id: "opTabla" }, elegidas ? seccion("deLaEtapa", eleccion, { nota: Fm.plural(elegidas.length, "oportunidad", "oportunidades") }, tablaDeOportunidades(elegidas)) : null));
  }
  function tablaDeOportunidades(L) {
    return h("table", { class: "casa-tabla casa-tabla--fichas pasos con-nombre", id: "deLaEtapaLista" }, h("thead", {}, h("tr", {}, h("th", {}, "Cuenta"), h("th", {}, "Próximo paso"), h("th", {}, "Responsable"), h("th", {}, "Seguimiento"), h("th", { class: "casa-n" }, "Al año"))),
      h("tbody", {}, L.slice().sort((a, b) => (b.anualizado ?? -1) - (a.anualizado ?? -1) || String(a.cuenta?.nombre).localeCompare(String(b.cuenta?.nombre), "es")).map(x => h("tr", { dataset: { id: x.id } },
        h("td", { class: "p-cuenta" }, h("button", { type: "button", class: "casa-abre", onclick: () => ctx.abrirOportunidad(x.id) }, x.cuenta?.nombre || ""), h("small", {}, x.campos.Title)),
        h("td", { class: "p-paso" }, x.campos.ProximoPaso || x.abierta ? ctx.hoy.elPaso(x) : null, x.campos.FechaProximoPaso ? h("small", {}, `${ctx.hoy.cuando(Fm.dia(x.campos.FechaProximoPaso) - S.corte)}`) : null),
        h("td", { class: "p-quien casa-t-2" }, x.responsable || M.VACIOS.responsable), h("td", { class: "p-cuando" }, insigniaSeguimiento(x)), h("td", { class: "casa-n p-monto" }, x.anualizado == null ? h("span", { class: "casa-t-3" }, "sin monto") : `${Fm.milesElemento(x.anualizado)}${x.enMoneda ? "" : ` miles de ${x.moneda.toLowerCase()}`}`)))));
  }

  // 1.4.1 (m1, visto bueno de Leonardo del 9/12/2026): la probabilidad es igual en toda la etapa; se escribe una vez
  // en el encabezado de la columna. Las etapas cerradas no la llevan.
  function probEtapa(e, L) {
    const p = D().etapas.find(x => x.Etapa === e)?.Probabilidad;
    // Toda columna lleva el renglón (las cerradas dicen «Etapa cerrada») para que las primeras tarjetas empiecen a la misma altura
    if (!L.some(x => x.abierta)) return h("p", { class: "col-prob", dataset: { prob: "" } }, "Etapa cerrada");
    return h("p", { class: "col-prob", dataset: { prob: p ?? "" } }, p != null ? `${Fm.porcentaje(p)} de probabilidad` : "Sin probabilidad en el catálogo");
  }

  // Cada columna enseña sus primeras tarjetas y ofrece las demás ahí mismo: así la página se recorre con una sola barra. completas: las etapas que se pidieron enteras
  const TARJETAS = 5, completas = new Set();
  const suPaso = n => (n < 0 ? `Su paso venció hace ${Fm.plural(-n, "día", "días")}` : n === 0 ? `Su paso es para ${D().hoy}` : `Siguiente paso en ${Fm.plural(n, "día", "días")}`);
  function tablero(F, cont) {
    const ninguna = ctx.sinRegistros("oportunidades");
    if (ninguna) { vaciar(cont, h("p", { class: "casa-nota" }, ninguna)); return; }
    const etapas = D().etapas.map(e => e.Etapa);
    const conE = etapas.filter(e => F.oportunidades.some(x => x.etapa === e)), sinE = etapas.filter(e => !conE.includes(e));
    const board = h("div", { class: "board", id: "board", role: "region", tabindex: "0", "aria-label": "Columnas del tablero; desplaza con las flechas" });
    vaciar($("#boardNav"), boton("Anterior", () => { board.scrollLeft -= board.clientWidth * 0.8; }, { tipo: "chico", id: "btnAnt", "aria-label": "Ver las columnas anteriores" }), boton("Siguiente", () => { board.scrollLeft += board.clientWidth * 0.8; }, { tipo: "chico", id: "btnSig", "aria-label": "Ver las columnas siguientes" }));
    vaciar(cont, h("div", { class: "board-wrap", id: "boardWrap" }, board), h("p", { class: "casa-nota", id: "leyendaSemaforo" }, M.reglasSemaforo(D().umbrales).Resumen), sinE.length ? h("p", { class: "casa-nota", id: "sinRenglones" }, `Sin oportunidades: ${Fm.listaY(sinE)}.`) : null);
    for (const e of conE) {
      const L = F.oportunidades.filter(x => x.etapa === e).sort((a, b) => (b.anualizado ?? -1) - (a.anualizado ?? -1) || String(a.cuenta?.nombre).localeCompare(String(b.cuenta?.nombre), "es"));
      const todas = completas.has(e), sobran = L.length - TARJETAS;
      const cuerpo = h("div", { class: "col-body" }, (todas ? L : L.slice(0, TARJETAS)).map(x => h("button", { type: "button", class: "tcard", dataset: { id: x.id }, onclick: () => ctx.abrirOportunidad(x.id) },
        h("span", { class: "tn" }, x.cuenta?.nombre || ""), h("span", { class: "tc" }, x.campos.Title),
        h("span", { class: "tf" }, h("span", {}, x.responsable || M.VACIOS.responsable), x.anualizado != null ? h("span", { class: "tm" }, `${Fm.milesElemento(x.anualizado)}${x.enMoneda ? "" : ` miles de ${x.moneda.toLowerCase()}`} al año`) : h("span", { class: "casa-t-3" }, "sin monto")),
        // Los dos plazos dicen de qué son: hace cuánto nadie la sigue y para cuándo es su próximo paso
        h("span", { class: "tf" }, insigniaSeguimiento(x, "frase"), x.campos.FechaProximoPaso && x.abierta ? h("span", { class: "casa-t-3" }, suPaso(Fm.dia(x.campos.FechaProximoPaso) - S.corte)) : null))),
        sobran > 0 ? liga(todas ? "Ver menos" : `Ver ${sobran === 1 ? "la que falta" : `las ${sobran} que faltan`}`, () => { todas ? completas.delete(e) : completas.add(e); ctx.fundirZona(() => { const x = board.scrollLeft; oportunidades(ctx.filtradas()); $("#board").scrollLeft = x; $(`.col[data-etapa="${CSS.escape(e)}"] .ver-tarjetas`)?.focus({ preventScroll: true }); }, "#opCuerpo"); }, { class: "casa-liga ver-tarjetas", "aria-expanded": String(todas) }) : null);
      const col = h("section", { class: "col", "aria-label": `${e}: ${Fm.plural(L.length, "tarjeta", "tarjetas")}`, dataset: { etapa: e, n: L.length, ver: Math.min(L.length, todas ? L.length : TARJETAS) } },
        h("div", { class: "col-head" }, h("h3", {}, h("span", {}, e), h("span", { class: "col-n" }, Fm.numero(L.length))),
          probEtapa(e, L), h("p", { class: "casa-nota" }, M.conMonto(L, "anualizado") ? `${mil(M.suma(L, "anualizado"))} miles de dólares al año` : "Sin monto")), cuerpo);
      board.append(col);
    }
    requestAnimationFrame(() => { if (board.isConnected) desplazamiento(board); });
    board.addEventListener("scroll", () => desplazamiento(board), { passive: true });
  }
  function desplazamiento(board) {
    const hay = board.scrollWidth > board.clientWidth + 1;
    $("#boardNav").hidden = !hay;
    $("#boardWrap").classList.toggle("mas", hay && board.scrollLeft + board.clientWidth < board.scrollWidth - 2);
    $("#btnAnt").disabled = board.scrollLeft <= 0;
    $("#btnSig").disabled = board.scrollLeft + board.clientWidth >= board.scrollWidth - 2;
  }

  /* ---------- Cuentas ---------- */
  // Un renglón por empresa, en grupos según su relación con ERA. Sus oportunidades, contratos y contactos están en su ficha; si la búsqueda encontró a una persona, el
  // renglón dice a quién
  const VARIAS = { Cliente: "Clientes", Prospecto: "Prospectos", Aliado: "Aliados" };
  function cuentas(F) {
    const todas = M.conCuentas(D(), F, S.filtros).cuentas, q = S.buscar.trim(), v = $("#v-cuentas");
    const personas = c => (D().contactosPermitidos ? D().contactos.filter(k => k.campos.Cuenta === c.id) : []), hallados = c => (q ? personas(c).filter(k => M.buscar(k.campos.Title, q)) : []);
    const datos = todas.filter(c => !q || M.buscar(c.nombre, q) || hallados(c).length).map(c => {
      const ops = F.oportunidades.filter(o => o.campos.Cuenta === c.id && o.abierta), cts = D().contratos.filter(x => x.campos.Cuenta === c.id && x.activo), alMes = x => x.campos.TipoIngreso === "Mensual recurrente";
      return { c, ops, cts, mensual: M.suma(cts.filter(alMes), "monto"), unaVez: M.suma(cts.filter(x => !alMes(x)), "monto"), hay: hallados(c) };
    }).sort((a, b) => b.mensual - a.mensual || b.unaVez - a.unaVez || b.ops.length - a.ops.length || a.c.nombre.localeCompare(b.c.nombre, "es"));
    ctx.conteoFranja([[datos.length, D().cuentas.length, "cuenta", "cuentas"]]);
    const de = r => todas.filter(c => (c.campos.Relacion || null) === r), nCl = de("Cliente").length, nPr = de("Prospecto").length, filtrar = r => () => ctx.alternarFiltro("relacion", r);
    // Con el filtro de relación puesto sólo se cuenta lo filtrado: «0 prospectos» diría que no hay ninguno
    const con = S.filtros.relacion;
    const frase = !todas.length ? `No ${en("hay", "había")} cuentas` : con ? num(Fm.plural(todas.length, con.toLowerCase(), (VARIAS[con] || con).toLowerCase()), filtrar(con), `${VARIAS[con] || con}: ${todas.length}. Quitar el filtro`) : [num(Fm.plural(nCl, "cliente", "clientes"), filtrar("Cliente"), `Clientes: ${nCl}. Filtrar`), " y ", num(Fm.plural(nPr, "prospecto", "prospectos"), filtrar("Prospecto"), `Prospectos: ${nPr}. Filtrar`)];
    const ninguna = q ? `Ninguna cuenta se llama «${q}».` : "Ninguna cuenta cumple estos filtros."; // a la vista, donde iría la lista; el lector de pantalla la oye en el conteo, que siempre está
    const busca = h("input", { id: "buscaCuenta", class: "casa-entrada", type: "search", autocomplete: "off", placeholder: D().contactosPermitidos ? "Buscar cuenta o contacto" : "Buscar cuenta", value: S.buscar, oninput: e => { S.buscar = e.target.value; cuentas(ctx.filtradas()); } });
    const claves = [...Object.keys(VARIAS), ...new Set(datos.map(x => x.c.campos.Relacion || null).filter(r => !VARIAS[r]))], cifra = (x, como = Fm.milesElemento) => (x ? como(x) : h("span", { class: "casa-t-3" }, "0"));
    const renglon = ({ c, ops, cts, mensual, unaVez, hay }) => h("tr", { class: "acc", dataset: { id: c.id, mensual, unavez: unaVez } },
      h("td", { class: "c-nombre" }, h("button", { type: "button", class: "casa-abre", onclick: () => ctx.abrirCuenta(c.id) }, c.nombre), h("small", {}, [c.campos.TipoCuenta, c.campos.Pais].filter(Boolean).join(", ") || "Sin tipo ni país"), hay.length ? h("small", { class: "c-hallado" }, `${hay.length === 1 ? "Contacto" : "Contactos"}: ${Fm.listaY(hay.map(k => k.campos.Title))}`) : null),
      h("td", { class: "c-quien casa-t-2" }, c.responsable || M.VACIOS.responsable), h("td", { class: "casa-n c-ops" }, cifra(ops.length, Fm.numero), h("span", { class: "casa-en-ficha" }, ops.length === 1 ? " oportunidad" : " oportunidades")), h("td", { class: "casa-n c-cts" }, cifra(cts.length, Fm.numero), h("span", { class: "casa-en-ficha" }, cts.length === 1 ? " contrato" : " contratos")),
      h("td", { class: "casa-n c-mes" }, cifra(mensual), h("span", { class: "casa-en-ficha" }, " al mes")), h("td", { class: "casa-n c-vez" }, cifra(unaVez), h("span", { class: "casa-en-ficha" }, " de una vez")));
    repintar(v, ctx.respuesta({ frase, apoyo: todas.length ? `${con ? "" : `${Fm.plural(todas.length, "cuenta", "cuentas")} en total; `}${Fm.numero(new Set(F.oportunidades.filter(o => o.abierta).map(o => o.campos.Cuenta)).size)} con oportunidades abiertas.` : null, lado: accion("btnNuevaCuenta", "Nueva cuenta", () => ctx.formulario("Cuentas")) }),
      h("div", { class: "casa-hoja" }, soloConsulta(), h("div", { class: "barra-hoja" }, h("label", { class: "casa-oculto", for: "buscaCuenta" }, "Buscar"), busca, h("span", { class: "casa-nota", id: "cuentasConteo", role: "status" }, q ? (datos.length ? `${Fm.plural(datos.length, "cuenta", "cuentas")} con «${q}»` : h("span", { class: "casa-oculto" }, ninguna)) : Fm.plural(datos.length, "cuenta", "cuentas"))),
        h("div", { class: "casa-zona", id: "cuentas", dataset: { n: datos.length } }, datos.length ? h("table", { class: "casa-tabla casa-tabla--fichas cuentas", id: "tablaCuentas" },
          h("thead", {}, h("tr", {}, h("th", {}, "Cuenta"), h("th", {}, "Responsable"), h("th", { class: "casa-n" }, "Oportunidades abiertas"), h("th", { class: "casa-n" }, "Contratos activos"), h("th", { class: "casa-n" }, "Al mes"), h("th", { class: "casa-n" }, "De una sola vez"))),
          claves.map(r => [r, datos.filter(x => (x.c.campos.Relacion || null) === r)]).filter(([, L]) => L.length).map(([r, L]) => h("tbody", { dataset: { relacion: r || "" } }, h("tr", { class: "casa-grupo" }, h("th", { colspan: "6", scope: "rowgroup" }, h("b", {}, VARIAS[r] || r || "Sin relación"), " ", Fm.numero(L.length))), L.map(renglon))))
          : h("div", { id: "sinCuentas" }, h("p", { class: "casa-nota" }, ctx.sinRegistros("cuentas") || ninguna),
            q && ctx.puede("capturar") ? h("div", { class: "pie-lista" }, liga(`Agregar «${q}» como cuenta nueva`, () => ctx.formulario("Cuentas", null, { Title: q }), { id: "btnAgregarCuenta" })) : null)),
        datos.length ? h("p", { class: "casa-nota unidad" }, "Los importes van en miles de dólares.") : null));
  }

  /* ---------- Actividades ---------- */
  let todasLasActividades = false; // la persona pidió ver las que no caben en la primera parte
  function actividades(F) {
    const v = $("#v-actividades"), TODAS = "Todos los tipos";
    // El tipo elegido siempre es una opción, aunque lo que se ve no tenga ninguna: si no, diría «Todos los tipos» con el filtro puesto
    const tipos = [...new Set([...D().actividades.map(a => a.campos.TipoActividad), S.tipoActividad].filter(Boolean))].sort((a, b) => a.localeCompare(b, "es"));
    const sel = h("select", { class: "casa-entrada", id: "filtroTipoActividad", "aria-label": "Tipo de actividad", onchange: e => { S.tipoActividad = e.target.value || null; todasLasActividades = false; ctx.fundirZona(() => actividades(ctx.filtradas())); } }, h("option", { value: "" }, TODAS), tipos.map(t => h("option", { value: t, selected: S.tipoActividad === t }, t)));
    const L = F.actividades.filter(a => !S.tipoActividad || a.campos.TipoActividad === S.tipoActividad).sort((a, b) => String(b.campos.Fecha).localeCompare(String(a.campos.Fecha)) || b.id - a.id);
    const ultimas = L.filter(a => Fm.dia(a.campos.Fecha) >= S.corte - 30 && Fm.dia(a.campos.Fecha) <= S.corte), ver = todasLasActividades ? L : L.slice(0, ACTIVIDADES), meses = [...new Set(ver.map(a => String(a.campos.Fecha).slice(0, 7)))];
    ctx.conteoFranja([[L.length, D().actividades.length, "actividad", "actividades"]]);
    const frase = !L.length ? "Sin actividades" : [num(Fm.plural(ultimas.length, "actividad", "actividades"), () => ctx.abrirLista("Actividades de los últimos 30 días", alCorte(), ultimas), `Actividades de los últimos 30 días: ${Fm.numero(ultimas.length)}`), " en los últimos 30 días"];
    const mesLargo = k => { const [a, m] = k.split("-").map(Number); return m ? `${Fm.MESES[m - 1][0].toUpperCase()}${Fm.MESES[m - 1].slice(1)} de ${a}` : "Sin fecha"; };
    const renglon = a => h("tr", { dataset: { id: a.id } }, h("td", { class: "a-fecha" }, Fm.fechaCorta(a.campos.Fecha, S.corte), h("small", {}, a.campos.TipoActividad || "")),
      h("td", { class: "a-cuenta" }, h("button", { type: "button", class: "casa-abre", onclick: () => ctx.abrir(a) }, a.cuenta?.nombre || "(Sin cuenta)"), h("small", {}, a.campos.Oportunidad ? D().oportunidades.find(o => o.id === a.campos.Oportunidad)?.campos.Title || "" : "")), h("td", { class: "a-que" }, capturado(a.campos.Title)), h("td", { class: "a-quien casa-t-2" }, a.responsable || M.VACIOS.responsable));
    repintar(v, ctx.respuesta({ frase, apoyo: L.length ? `${Fm.numero(L.length)} en total; la más reciente, el ${Fm.fecha(L[0].campos.Fecha)}.` : null, lado: accion("btnRegistrarActividad", "Registrar actividad", () => ctx.formulario("Actividades")) }),
      h("div", { class: "casa-hoja" }, soloConsulta(), h("div", { class: "barra-hoja" }, sel, h("span", { class: "casa-nota", id: "actConteo", dataset: { n: L.length, ultimos30: ultimas.length } }, ver.length < L.length ? `Las ${ver.length} más recientes de ${Fm.numero(L.length)}` : Fm.plural(L.length, "actividad", "actividades"))),
        h("div", { class: "casa-zona" }, !L.length ? h("p", { class: "casa-nota" }, ctx.sinRegistros("actividades") || "Ninguna actividad cumple estos filtros.")
          : h("table", { id: "tablaActividades", class: "casa-tabla casa-tabla--fichas actividades" }, h("thead", {}, h("tr", {}, h("th", {}, "Fecha"), h("th", {}, "Cuenta"), h("th", {}, "Qué pasó"), h("th", {}, "Responsable"))),
            meses.map(k => [k, ver.filter(a => String(a.campos.Fecha).slice(0, 7) === k)]).map(([k, de]) => h("tbody", {}, h("tr", { class: "casa-grupo" }, h("th", { colspan: "4", scope: "rowgroup" }, h("b", {}, mesLargo(k)), " ", Fm.numero(de.length))), de.map(renglon)))),
        ver.length < L.length ? verMas("btnTodasActividades", `Ver las ${Fm.numero(L.length)}`, () => { todasLasActividades = true; actividades(ctx.filtradas()); }) : null)));
  }

  /* ---------- Renovaciones y alertas ---------- */
  // Debajo de un importe que no va en dólares, en qué va: la tabla dice «miles de dólares» y su total no lo suma
  const otraMoneda = x => (x.enMoneda ? null : [" ", h("small", {}, `miles de ${x.moneda.toLowerCase()}`)]);
  // C-03: oportunidades que entraron a su etapa en los últimos 7 días (por la fecha de entrada a la etapa). Cada cambio reinicia el semáforo; el correo diario de
  // alertas trae además los cambios del último día hábil
  const DIAS_CAMBIOS = 7;
  function cambiosEtapa(F) {
    const L = M.cambiosEtapaRecientes(F.oportunidades, S.corte, DIAS_CAMBIOS), altas = L.filter(x => x.alta).length;
    return seccion("cambiosEtapa", "Cambios de etapa", { nota: `De los últimos ${DIAS_CAMBIOS} días${L.length > CAMBIOS ? `, los ${CAMBIOS} más recientes de ${Fm.numero(L.length)}` : ""}` },
      L.length ? h("table", { class: "casa-tabla cambios", id: "cambiosLista", dataset: { n: L.length, altas } }, h("tbody", {}, L.slice(0, CAMBIOS).map(({ o, dia: d, alta }) => h("tr", { dataset: { id: o.id, etapa: o.etapa, dia: Fm.isoDeDia(d) } },
        h("td", {}, h("button", { type: "button", class: "casa-abre", onclick: () => ctx.abrirOportunidad(o.id) }, o.cuenta?.nombre || "(Sin cuenta)"), h("small", { class: "cambio-etapa" }, alta ? "Alta en " : "Entró a ", h("b", {}, o.etapa))), h("td", { class: "k-cuando" }, Fm.fechaCorta(Fm.isoDeDia(d), S.corte), h("small", {}, o.responsable || M.VACIOS.responsable))))))
        : h("p", { class: "casa-nota" }, "Ninguna oportunidad cambió de etapa."),
      L.length > CAMBIOS ? verMas("btnTodosCambios", `Ver los ${Fm.numero(L.length)} cambios`, () => ctx.abrirLista(`Cambios de etapa de los últimos ${DIAS_CAMBIOS} días`, alCorte(), L.map(x => x.o))) : null);
  }

  // En el teléfono los cinco van en un renglón, con su nombre corto
  const PLAZO_CORTO = { vencidos: "Vencidos", "0a30": "30 días", "31a60": "31 a 60", "61a90": "61 a 90", mas90: "Más" };
  // Los plazos son la orilla del marco y la hoja trae los contratos del que se elija. Si al elegir no se ven los plazos y el principio de la lista, los plazos suben y
  // viajan completos; si quedaron arriba, la página regresa a ellos. Si ya se ven, sólo se funde la zona
  function elegirPlazo(plazo, foco) {
    const fin = $("#ren").getBoundingClientRect().bottom, lejos = fin > innerHeight * 0.6, tapados = fin <= Math.max(0, $("#cabecera").getBoundingClientRect().bottom);
    S.plazo = plazo;
    const pinta = () => {
      renovaciones(ctx.filtradas());
      $(`#ren .plazo[data-b="${foco}"]`).focus({ preventScroll: true });
      if (lejos || tapados) $("#ren").scrollIntoView({ block: "start" });
    };
    return lejos ? ctx.trasladar("#ren", pinta) : tapados ? ctx.fundir(pinta) : ctx.fundirZona(pinta, "#renZona");
  }

  function renovaciones(F) {
    const seleccion = M.hayFiltros(S.filtros) ? " de esta selección" : "", plazos = M.renovacionesPorPlazo(F.contratos), sel = plazos.find(p => p.k === S.plazo), v = $("#v-renovaciones"), P = M.porMover(F, S.corte), alertas = M.alertasRenovacion(F.contratos);
    // En el mismo orden que en el tablero, también los que vencen el mismo día
    const porVencer = P.contratos.map(p => p.x), lista = sel ? porVencer.filter(x => sel.L.includes(x)) : porVencer, tocan = porVencer.filter(M.porRenovar);
    // Cada paso va en un solo grupo: lo vencido y, aparte, lo que viene
    const viene = F.oportunidades.filter(x => x.abierta && Fm.dia(x.campos.FechaProximoPaso) >= S.corte).map(x => ({ x, dias: Fm.dia(x.campos.FechaProximoPaso) - S.corte })).sort((a, b) => a.dias - b.dias || String(a.x.cuenta?.nombre || "").localeCompare(String(b.x.cuenta?.nombre || ""), "es"));
    const verPasos = (id, L, titulo, sub) => verMas(id, `Ver los ${Fm.numero(L.length)} ${titulo.toLowerCase()}`, () => ctx.abrirLista(titulo, sub, L.map(p => p.x)));
    const contratos = num(Fm.plural(tocan.length, "contrato", "contratos"), () => ctx.abrirLista("Contratos por renovar", `Vencidos o que vencen en ${M.POR_VENCER} días, con los filtros aplicados`, tocan, "anualizado"), `Contratos por renovar: ${Fm.numero(tocan.length)}`);
    const pasos = num(Fm.plural(P.vencidos.length, "próximo paso", "próximos pasos"), () => ctx.abrirLista("Próximos pasos vencidos", `Oportunidades abiertas con la fecha del próximo paso antes de ${D().hoy}`, P.vencidos.map(p => p.x)), `Próximos pasos vencidos: ${Fm.numero(P.vencidos.length)}`);
    const frase = tocan.length && P.vencidos.length ? [contratos, " por renovar y ", pasos, P.vencidos.length === 1 ? " vencido" : " vencidos"] : tocan.length ? [contratos, " por renovar y ningún paso vencido"] : P.vencidos.length ? ["Ningún contrato por renovar y ", pasos, P.vencidos.length === 1 ? " vencido" : " vencidos"] : `Nada ${en("vence", "vencía")} en los próximos ${M.POR_VENCER} días`;
    repintar(v, ctx.respuesta({ frase, apoyo: tocan.length ? `Los contratos vencidos o que vencen en ${M.POR_VENCER} días valen ${mil(M.suma(tocan, "anualizado"))} miles de dólares al año.` : null }),
      h("div", { class: "casa-borde casa-borde-arriba plazos", id: "ren", role: "group", "aria-label": "Contratos por plazo de vencimiento" }, plazos.map(p => h("button", { type: "button", class: "plazo", dataset: { b: p.k, n: p.L.length, valor: M.suma(p.L, "monto") }, "aria-pressed": String(S.plazo === p.k), onclick: () => elegirPlazo(p.k, p.k) },
        h("b", {}, Fm.numero(p.L.length)), h("span", { class: "largo" }, p.t), h("span", { class: "corto" }, PLAZO_CORTO[p.k]), h("small", {}, p.L.length ? `${mil(M.suma(p.L, "anualizado"))} al año` : "")))),
      h("div", { class: "casa-hoja" }, soloConsulta(), h("div", { class: "casa-dos" }, h("div", { class: "casa-zona", id: "renZona" }, seccion("contratosPorVencer", "Contratos", { nota: sel ? sel.t : "Por fecha de vencimiento", lado: sel ? liga("Ver todos los plazos", () => elegirPlazo(null, sel.k), { id: "btnTodosPlazos" }) : null },
        lista.length ? h("table", { id: "renTabla", class: "casa-tabla casa-tabla--fichas por-vencer" }, h("thead", {}, h("tr", {}, h("th", {}, "Cuenta"), h("th", {}, "Vence"), h("th", { class: "casa-n" }, "Honorario"))),
          h("tbody", {}, lista.map(x => h("tr", { dataset: { id: x.id, monto: x.monto } }, h("td", { class: "v-cuenta" }, h("button", { type: "button", class: "casa-abre", onclick: () => ctx.abrirContrato(x.id) }, x.cuenta?.nombre || ""), h("small", {}, `${x.campos.TipoIngreso || "Sin tipo de ingreso"}, ${String(x.campos.EstadoContrato || "sin estado").toLowerCase()}`)),
            h("td", { class: "v-cuando" }, h("span", { class: x.diasAlVencimiento < 0 ? "casa-t-mal" : null }, ctx.hoy.cuando(x.diasAlVencimiento)), h("small", {}, Fm.fecha(x.campos.FechaVencimiento)), ctx.hoy.renovar(x)), h("td", { class: "casa-n v-monto" }, x.monto == null ? h("span", { class: "casa-t-3" }, "Sin monto") : [Fm.milesElemento(x.monto), h("span", { class: "casa-en-ficha" }, x.campos.TipoIngreso === "Mensual recurrente" ? " al mes" : ""), otraMoneda(x)])))),
          h("tfoot", {}, [["Mensual recurrente", lista.filter(x => x.campos.TipoIngreso === "Mensual recurrente"), " al mes"], ["Una sola vez o porcentaje", lista.filter(x => x.campos.TipoIngreso !== "Mensual recurrente"), ""]].filter(([, L]) => L.length).map(([e, L, u]) => h("tr", { dataset: { pie: e } }, h("th", { colspan: "2", scope: "row" }, e), h("td", { class: "casa-n" }, `${mil(M.suma(L, "monto"))}${u}`)))))
          : h("p", { class: "casa-nota" }, ctx.sinRegistros("contratos") || `Ningún contrato activo${seleccion} vence en ${sel ? "ese plazo" : "una fecha conocida"}.`), lista.length ? h("p", { class: "casa-nota unidad" }, lista.every(x => x.enMoneda) ? "Miles de dólares." : "Miles de dólares; lo que va en otra moneda no se suma.") : null,
        alertas.length ? h("p", { class: "casa-nota", id: "alertasRenovacion", dataset: { n: alertas.length } }, `${en("Hoy", "Ese día")} ${alertas.length === 1 ? "avisa" : "avisan"}, por vencer en 90, 60 o 30 días exactos: `, alertas.map((c, i) => [i ? "; " : "", liga(c.cuenta?.nombre || "", () => ctx.abrirContrato(c.id)), `, en ${c.diasAlVencimiento} días`]), ".") : null)), cambiosEtapa(F)),
      seccion("proximosPasos", "Próximos pasos", {}, P.vencidos.length + viene.length ? ctx.hoy.tablaDePasos("pasosLista", "Próximos pasos con fecha", [["vencidos", "Vencidos", P.vencidos.length > VENCIDOS ? `los ${VENCIDOS} más antiguos de ${Fm.numero(P.vencidos.length)}` : Fm.numero(P.vencidos.length), P.vencidos.slice(0, VENCIDOS)], ["viene", `De ${D().hoy} en adelante`, viene.length > PROXIMOS ? `los ${PROXIMOS} más cercanos de ${Fm.numero(viene.length)}` : Fm.numero(viene.length), viene.slice(0, PROXIMOS)]], true)
        : h("p", { class: "casa-nota" }, ctx.sinRegistros("oportunidades") || `Ningún próximo paso${seleccion} tiene fecha.`),
      P.vencidos.length > VENCIDOS ? verPasos("btnTodosVencidos", P.vencidos, "Próximos pasos vencidos", `Oportunidades abiertas con la fecha del próximo paso antes de ${D().hoy}`) : null, viene.length > PROXIMOS ? verPasos("btnTodosProximos", viene, "Próximos pasos", `Oportunidades abiertas con próximo paso de ${D().hoy} en adelante`) : null)));
  }

  /* ---------- Reporte para Dirección ---------- */
  function cifrasReporte(F) {
    const c = M.calcularCifras(F);
    const rec = c.recurrente.valor, una = c.unavez.valor;
    const ab = c.abiertas.elementos, conMonto = ab.filter(x => x.ponderado != null && x.enMoneda).length;
    return [
      ["activos", "Contratos activos", Fm.numero(c.activos.valor), "contratos", Fm.plural(new Set(c.activos.elementos.map(x => x.campos.Cuenta)).size, "cuenta", "cuentas")],
      ["recurrente", "Ingreso recurrente mensual", Fm.milesEnteros(rec), "miles de dólares al mes", Fm.plural(c.recurrente.elementos.length, "contrato", "contratos")],
      ["unavez", "De una sola vez o porcentaje", Fm.milesEnteros(una), "miles de dólares", Fm.plural(c.unavez.elementos.length, "contrato", "contratos")],
      ["anualizada", "Cartera anualizada", Fm.milesEnteros(c.anualizada.valor), "miles de dólares al año", Fm.porDoceMas(rec, una)],
      ["abiertas", "Oportunidades abiertas", Fm.numero(c.abiertas.valor), "oportunidades", `${Fm.numero(conMonto)} con monto`],
      ["ponderado", "Pipeline ponderado", Fm.milesEnteros(c.ponderado.valor), "miles de dólares", Fm.plural(conMonto, "oportunidad con monto", "oportunidades con monto")]
    ].map(([k, l, val, u, d]) => h("div", { class: "rep-cifra", dataset: { cifra: k, valor: c[k].valor } }, h("span", { class: "lbl" }, l), h("span", { class: "val" }, val), h("span", { class: "unit" }, u), h("span", { class: "det" }, d)));
  }
  function reporte(F) {
    const v = $("#v-reporte");
    const etapas = D().etapas.map(e => { const L = F.oportunidades.filter(x => x.etapa === e.Etapa); return { e: e.Etapa, n: L.length, anual: M.suma(L, "anualizado"), pon: M.suma(L, "ponderado"), sm: L.length > 0 && !L.some(x => x.anualizado != null && x.enMoneda) }; }).filter(i => i.n);
    const abiertas = F.oportunidades.filter(x => x.abierta);
    const ren = M.porMover(F, S.corte).contratos.map(p => p.x);
    const pasos = abiertas.filter(x => x.campos.FechaProximoPaso).sort((a, b) => String(a.campos.FechaProximoPaso).localeCompare(String(b.campos.FechaProximoPaso)));
    // Versión 1.4.0: siete próximos pasos (antes diez) para que la franja de la meta y el pipeline por tipo de
    // cliente quepan en la misma hoja A4; el resto sigue en Renovaciones y alertas
    const MAX = 7;
    // N14: la tabla de renovaciones del reporte lista hasta 10 contratos y, si hay más, dice cuántos faltan
    const MAX_REN = 10;
    const sem = M.SEMAFOROS.map(s => [s, F.oportunidades.filter(x => x.semaforo.estado === s).length]);
    const c = M.calcularCifras(F);
    const G = M.pipelinePorGrupo(F);
    const gr = Object.fromEntries(G.map(g => [g.k, g]));
    const p1 = h("p", {}, "La cartera recurrente es de ", h("strong", {}, `${Fm.milesEnteros(c.recurrente.valor)} miles de dólares al mes`), ` y la cartera anualizada de ${Fm.milesEnteros(c.anualizada.valor)} miles de dólares.`);
    // C-04: la lectura del pipeline separa clientes actuales y prospectos (y dice dónde quedan los aliados)
    const parteGrupo = g => `${Fm.milesEnteros(g.ponderado)} en ${Fm.numero(g.n)} de ${g.t.toLowerCase()}`;
    const p2 = h("p", { id: "repLecturaPipeline" }, "El pipeline ponderado es de ", h("strong", {}, `${Fm.milesEnteros(c.ponderado.valor)} miles de dólares`), ` en ${Fm.plural(abiertas.length, "oportunidad abierta", "oportunidades abiertas")}: `,
      `${parteGrupo(gr.actuales)} y ${parteGrupo(gr.prospectos)}`, gr.aliados.n ? `; ${parteGrupo(gr.aliados)}.` : ".");
    const venc = pasos.filter(x => Fm.dia(x.campos.FechaProximoPaso) < S.corte).length;
    const p3 = h("p", {}, h("strong", {}, `${Fm.numero(venc)} de ${Fm.numero(pasos.length)}`), ` próximos pasos con fecha están vencidos al ${Fm.fechaDeDia(S.corte)}.`);
    // Un formato por columna en las tablas del reporte (defecto 10)
    const fmAnual = Fm.milesEnteros, fmPon = Fm.milesEnteros, fmRen = Fm.milesElemento;
    // Dos gráficas para Dirección, en HTML para que se impriman en la misma hoja (defecto 9b)
    const maxN = Math.max(1, ...etapas.map(i => i.n));
    // C-04: cada barra del embudo se divide por tipo de cliente; el número de cada parte va dentro de su tramo
    // (si cabe) y la leyenda da los totales de cada grupo
    const porGrupo = Object.fromEntries(M.embudoPorGrupo(F, D().etapas).map(x => [x.e, x.grupos]));
    const conGrupo = M.GRUPOS_CLIENTE.filter(([k]) => k !== "aliados" || etapas.some(i => porGrupo[i.e]?.aliados));
    const graficaEmbudo = h("div", { class: "rep-barras", id: "repGraficaEmbudo", role: "img", "aria-label": `Oportunidades por etapa y tipo de cliente: ${etapas.map(i => `${i.e} ${i.n} (${conGrupo.map(([k, t]) => `${t.toLowerCase()} ${porGrupo[i.e][k]}`).join(", ")})`).join("; ")}` },
      etapas.map(i => {
        const b = h("span", { class: "rep-barra rep-barra-grupos" });
        b.style.width = `${(i.n / maxN) * 100}%`;
        for (const [k] of conGrupo) {
          const n = porGrupo[i.e][k];
          if (!n) continue;
          const s = h("span", { class: `rep-tramo tramo-${k}`, dataset: { grupo: k, n } }, h("span", { class: "tramo-num" }, Fm.numero(n)));
          s.style.flexGrow = String(n);
          b.append(s);
        }
        return h("div", { class: "rep-fila", dataset: { etapa: i.e } }, h("span", { class: "rep-etq" }, i.e), h("span", { class: "rep-pista" }, b), h("span", { class: "rep-num" }, Fm.numero(i.n)));
      }));
    const leyendaGrupos = h("p", { class: "rep-leyenda", id: "repLeyendaGrupos" }, conGrupo.map(([k, t]) => h("span", { class: `rep-ley-g tramo-${k}` }, `${t}: ${Fm.numero(etapas.reduce((s, i) => s + porGrupo[i.e][k], 0))} (${Fm.plural(gr[k].n, "abierta", "abiertas")})`)));
    const totalSem = sem.reduce((s, [, n]) => s + n, 0) || 1;
    const graficaSemaforo = h("div", { class: "rep-semaforo", id: "repGraficaSemaforo", role: "img", "aria-label": `Semáforo: ${sem.map(([s, n]) => `${s} ${n}`).join(", ")}` },
      h("div", { class: "rep-apilada" }, sem.filter(([, n]) => n).map(([s, n]) => { const seg = h("span", { class: `rep-seg seg-${s}` }, (n / totalSem) >= 0.1 ? Fm.numero(n) : ""); seg.style.flexGrow = String(n); return seg; })),
      h("p", { class: "rep-leyenda" }, sem.map(([s, n]) => h("span", { class: `rep-ley seg-${s}` }, `${s}: ${Fm.numero(n)}`))));
    repintar(v, h("div", { class: "casa-hoja" }, h("div", { class: "barra-hoja casa-no-imprime" }, h("p", { class: "casa-nota" }, "Una hoja A4 horizontal, con los filtros puestos."), h("div", { class: "casa-lado-derecho" }, boton("Imprimir o guardar el reporte", () => window.print(), { tipo: "accion", id: "btnImprimir" }))),
      h("div", { class: "casa-zona" }, h("article", { class: "rep", id: "rep" },
        h("div", { class: "rep-h" }, h("div", {}, h("h2", { id: "t-reporte" }, "Pipeline comercial de ERA"), h("p", { class: "casa-nota" }, ctx.lineaDeLectura() || `Al ${Fm.fechaDeDia(S.corte)}; datos leídos a las ${Fm.hora(new Date(S.crudo.leidoEn))}`)),
          h("p", { class: "casa-nota" }, `Filtros: ${ctx.textoFiltros()}`)),
        h("div", { class: "rep-cifras", id: "repKpis" }, cifrasReporte(F)),
        meta.franjaReporte(F),
        h("div", { class: "lectura" }, p1, p2, p3),
        h("div", { class: "rep-cols" },
          h("div", {}, h("h3", {}, "Embudo"), h("div", { class: "tw" }, h("table", { id: "repEmbudo" }, h("thead", {}, h("tr", {}, h("th", {}, "Etapa"), h("th", { class: "casa-n" }, "Oportunidades"), h("th", { class: "casa-n" }, "Honorario anualizado", h("small", {}, "miles de dólares")), h("th", { class: "casa-n" }, "Honorario ponderado", h("small", {}, "miles de dólares")))),
            h("tbody", {}, etapas.map(i => h("tr", {}, h("td", {}, i.e), h("td", { class: "casa-n" }, Fm.numero(i.n)), h("td", { class: "casa-n" }, i.sm ? "—" : fmAnual(i.anual)), h("td", { class: "casa-n" }, i.sm ? "—" : fmPon(i.pon))))),
            h("tfoot", {}, [["abiertas", "Oportunidades abiertas", abiertas, "ponderado"], ["total", "Total de oportunidades", F.oportunidades, "ponderado"], ["cartera", "Cartera activa (contratos)", F.contratos.filter(x => x.activo), null]].map(([k, t, L, campo]) =>
              h("tr", { dataset: { grupo: k, n: L.length } }, h("td", {}, t), h("td", { class: "casa-n" }, Fm.numero(L.length)), h("td", { class: "casa-n" }, Fm.milesEnteros(M.suma(L, "anualizado"))), h("td", { class: "casa-n" }, campo ? Fm.milesEnteros(M.suma(L, campo)) : "No aplica")))))),
            etapas.some(i => i.sm) ? h("p", { class: "casa-nota", id: "repNotaSinMonto" }, "«—»: etapa sin monto en dólares.") : null,
            notaRedondeo({ class: "casa-nota", id: "repNotaRedondeo" }, [[porEtapa(abiertas), abiertas], [porEtapa(F.oportunidades), F.oportunidades]]),
            h("h3", {}, "Pipeline por tipo de cliente"),
            h("div", { class: "tw" }, h("table", { id: "repGrupos" },
              h("thead", {}, h("tr", {}, h("th", {}, "Tipo de cliente"), h("th", { class: "casa-n" }, "Oportunidades abiertas"), h("th", { class: "casa-n" }, "Pipeline ponderado", h("small", {}, "miles de dólares")))),
              h("tbody", {}, G.map(g => h("tr", { dataset: { tipoCliente: g.k, n: g.n, ponderado: g.ponderado } }, h("td", {}, g.t), h("td", { class: "casa-n" }, Fm.numero(g.n)), h("td", { class: "casa-n" }, Fm.milesEnteros(g.ponderado))))),
              h("tfoot", {}, h("tr", { dataset: { tipoCliente: "total", n: c.abiertas.valor, ponderado: c.ponderado.valor } }, h("td", {}, "Total"), h("td", { class: "casa-n" }, Fm.numero(c.abiertas.valor)), h("td", { class: "casa-n" }, Fm.milesEnteros(c.ponderado.valor)))))),
            Fm.sumaRedonda(G.map(g => g.ponderado), c.ponderado.valor) ? null : h("p", { class: "casa-nota" }, Fm.NOTA_REDONDEO),
            h("h3", {}, "Semáforo de seguimiento"), h("p", { class: "casa-nota" }, M.reglasSemaforo(D().umbrales).Resumen), graficaSemaforo),
          h("div", {}, h("h3", {}, "Oportunidades por etapa y tipo de cliente, con las cerradas"), graficaEmbudo, leyendaGrupos,
            h("h3", {}, "Renovaciones"), h("p", { class: "casa-nota" }, "Contratos activos por vencimiento, en miles de dólares"),
            ren.length ? [h("div", { class: "tw" }, h("table", { id: "repRenovaciones", dataset: { n: Math.min(MAX_REN, ren.length), total: ren.length } }, h("thead", {}, h("tr", {}, h("th", {}, "Cuenta"), h("th", {}, "Vencimiento"), h("th", { class: "col-tipo" }, "Tipo"), h("th", { class: "casa-n" }, "Honorario"))),
              h("tbody", {}, ren.slice(0, MAX_REN).map(x => h("tr", {}, h("td", {}, x.cuenta?.nombre || ""), h("td", { class: "nw" }, Fm.fecha(x.campos.FechaVencimiento)), h("td", { class: "nw col-tipo" }, M.tipoCorto(x.campos.TipoIngreso)), h("td", { class: "casa-n" }, x.monto == null ? "Sin monto" : [fmRen(x.monto), otraMoneda(x)])))))),
              ren.length > MAX_REN ? h("p", { class: "casa-nota", id: "repRenMas" }, `Y ${Fm.plural(ren.length - MAX_REN, "contrato más", "contratos más")} en Renovaciones y alertas.`) : null] : h("p", { class: "casa-nota" }, "Sin contratos con vencimiento.")),
          h("div", { class: "rep-ancho" }, h("h3", {}, "Próximos pasos"),
            pasos.length ? h("div", { class: "tw", role: "region", tabindex: "0", "aria-label": "Próximos pasos; desplaza con las flechas" }, h("table", { id: "repPasos", class: "tabla-fija", dataset: { n: Math.min(MAX, pasos.length), total: pasos.length } },
              h("colgroup", {}, h("col", { class: "c-fecha" }), h("col", { class: "c-cuenta" }), h("col", { class: "c-paso" }), h("col", { class: "c-resp" }), h("col", { class: "c-sem" })),
              h("thead", {}, h("tr", {}, h("th", {}, "Fecha"), h("th", {}, "Cuenta"), h("th", {}, "Paso"), h("th", {}, "Responsable"), h("th", {}, "Días sin seguimiento"))),
              h("tbody", {}, pasos.slice(0, MAX).map(x => h("tr", {}, h("td", { class: "nw" }, Fm.fecha(x.campos.FechaProximoPaso), Fm.dia(x.campos.FechaProximoPaso) < S.corte ? h("span", { class: "rep-vencido" }, "Vencido") : null), h("td", {}, x.cuenta?.nombre || ""), h("td", {}, x.campos.ProximoPaso ? capturado(x.campos.ProximoPaso) : ctx.hoy.sinPaso(x)), h("td", {}, x.responsable || M.VACIOS.responsable), h("td", {}, insigniaSeguimiento(x, "dias")))),
                pasos.length > MAX ? h("tr", {}, h("td", { colspan: "5" }, `Y ${Fm.plural(pasos.length - MAX, "paso más", "pasos más")}; el resto está en Renovaciones y alertas.`)) : null))) : h("p", { class: "casa-nota" }, "Sin próximos pasos con fecha.")))))));
  }

  return { oportunidades, cuentas, actividades, renovaciones, reporte };
}
