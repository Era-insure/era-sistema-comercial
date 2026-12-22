// Vistas de consulta: Oportunidades (embudo y tablero por etapa), Cuentas, Actividades,
// Renovaciones y alertas, y Reporte para Dirección. Todas calculan con las mismas funciones del
// modelo, así que cada cifra tiene una sola definición y cuadra entre vistas.
import { h, vaciar, repintar, $, ampliarEtapa, barras, insigniaSeguimiento, capturado, icono } from "../dom.js";
import { crearMeta } from "./meta.js";

export function crearVistasConsulta(ctx) {
  const { S, M, Fm } = ctx;
  const D = () => S.D;
  const meta = crearMeta(ctx);
  const cab = (id, titulo, sub, ...extra) => h("div", { class: "cab-vista" }, h("div", {}, h("h2", { id, class: "sr-only" }, titulo), sub ? h("p", { class: "sub" }, sub) : null), ...extra);
  const tarjeta = (clase, titulo, sub, ...cuerpo) => h("div", { class: `tarjeta-sc ${clase}` }, h("div", { class: "tarjeta-cab" }, h("div", {}, h("h3", {}, titulo), ...[sub].flat().filter(Boolean).map(s => (s instanceof Node ? s : h("p", { class: "sub" }, s))))), ...cuerpo);

  // Fecha del próximo paso como dato (no como estado): vencido, hoy o en N días
  function datoFecha(iso) {
    const d = Fm.dia(iso);
    if (d == null) return h("span", { class: "dato-fecha" }, "Sin fecha");
    const n = d - S.corte;
    if (n < 0) return h("span", { class: "dato-fecha tarde" }, `Vencido hace ${Fm.plural(-n, "día", "días")}`);
    if (n === 0) return h("span", { class: "dato-fecha" }, "Hoy");
    return h("span", { class: "dato-fecha" }, `En ${Fm.plural(n, "día", "días")}`);
  }
  function notaFiltro(clave, total) {
    if (S.filtros[clave] == null) return null;
    const nombre = M.FILTROS.find(f => f[0] === clave)[1].toLowerCase();
    const otros = M.FILTROS.filter(([k]) => k !== clave && S.filtros[k] != null).map(([, t]) => t.toLowerCase());
    return h("p", { class: "nota-filtro" }, `No aplica el filtro de ${nombre}; muestra las ${Fm.numero(total)} oportunidades ${otros.length ? "con el filtro de " + Fm.listaY(otros) : "de la lista"}.`);
  }
  function itemAgenda(x) {
    return h("button", { type: "button", class: "ag", dataset: { id: x.id }, onclick: () => ctx.abrirOportunidad(x.id) },
      h("span", { class: "ad" }, Fm.fecha(x.campos.FechaProximoPaso), h("small", {}, datoFecha(x.campos.FechaProximoPaso))),
      h("span", { class: "am" }, h("b", {}, x.cuenta?.nombre || ""), capturado(x.campos.ProximoPaso || "Sin próximo paso"), h("span", {}, `${x.responsable || M.VACIOS.responsable} · ${x.etapa}`)),
      h("span", {}, insigniaSeguimiento(x)));
  }

  /* ---------- Oportunidades: embudo y tablero por etapa ---------- */
  function oportunidades(F) {
    const cuerpo = $("#opCuerpo") || h("div", { id: "opCuerpo", class: "zona" });
    repintar($("#v-oportunidades"), h("h2", { id: "t-oportunidades", class: "sr-only" }, "Oportunidades"),
      h("div", { class: "pestanas-vista", role: "group", "aria-label": "Cómo ver las oportunidades" },
        [["embudo", "Embudo"], ["tablero", "Tablero por etapa"]].map(([k, t]) => h("button", { type: "button", class: "btn", id: `sub-${k}`, "aria-pressed": String(S.subvista === k), onclick: () => { S.subvista = k; ctx.fundirZona(() => oportunidades(ctx.filtradas()), "#opCuerpo"); } }, t))),
      cuerpo);
    (S.subvista === "tablero" ? tablero : embudo)(F, cuerpo);
  }

  function embudo(F, cont) {
    const base = ctx.filtradas("etapa");
    const ops = base.oportunidades;
    const items = D().etapas.map(e => {
      const L = ops.filter(x => x.etapa === e.Etapa);
      return { k: e.Etapa, L, n: L.length, anual: M.suma(L, "anualizado"), pon: M.suma(L, "ponderado"), conMonto: L.some(x => x.anualizado != null && x.enMoneda), prob: e.Probabilidad };
    });
    const cConteo = h("div", { class: "bars", id: "e-conteo" }), cValor = h("div", { class: "bars", id: "e-valor" });
    const fmCol = { anual: Fm.milesEnteros, pon: Fm.milesEnteros };
    const celda = (i, k) => (i.n === 0 ? fmCol[k](0) : !i.conMonto ? h("span", { class: "muted" }, "—") : fmCol[k](i[k]));
    const abiertas = ops.filter(x => x.abierta), cerradas = ops.filter(x => !x.abierta), cartera = base.contratos.filter(x => x.activo);
    const grupos = [["abiertas", "Oportunidades abiertas", abiertas], ["cerradas", "Oportunidades cerradas", cerradas], ["total", "Total de oportunidades", ops], ["cartera", "Cartera activa (contratos)", cartera]];
    // Cada número del pie abre los elementos que lo forman; un cero no se pulsa (CM-02), como en el tablero
    const enlaceNumero = (texto, nombre, abrir) => (texto === "0" ? h("span", { class: "num-cero" }, texto) : h("button", { type: "button", class: "num-link", "aria-label": `${nombre}. Ver elementos.`, onclick: abrir }, texto));
    const conteoLink = (t, L) => enlaceNumero(Fm.numero(L.length), `${t}: ${Fm.numero(L.length)}`, () => ctx.abrirLista(t, "Elementos que se cuentan, con los filtros aplicados", L));
    const numLink = (t, L, campo, etq) => { const texto = Fm.milesEnteros(M.suma(L, campo)); return enlaceNumero(texto, `${t}: ${etq} ${texto} miles de dólares`, () => ctx.abrirLista(`${t}: ${etq}`, "Elementos que forman el importe, con los filtros aplicados", L, campo)); };
    // La gráfica de conteo nunca dice «Sin monto»: su texto es siempre el número de oportunidades
    const filtrar = ancla => k => ctx.alternarFiltro("etapa", k, ancla);
    barras(cConteo, items.map(i => ({ k: i.k, n: i.n, v: i.n })), { seleccion: S.filtros.etapa, unidad: "oportunidades", alPulsar: filtrar("e-conteo") });
    barras(cValor, items.map(i => ({ k: i.k, n: i.n, v: i.anual, conMonto: i.conMonto })), { seleccion: S.filtros.etapa, formato: x => fmCol.anual(x), unidad: "miles de dólares", conMonto: true, alPulsar: filtrar("e-valor") });
    // Las barras se pueden volver a pulsar: se quedan en la página, y lo que se funde al pulsarlas es la tabla. La nota del filtro va una sola
    // vez y debajo de las dos gráficas; arriba empujaba las barras 20 píxeles y el segundo clic caía en la etapa de junto
    const nota = notaFiltro("etapa", ops.length);
    repintar(cont, h("div", { class: "rejilla", id: "opEmbudo" },
      tarjeta("c6", "Oportunidades por etapa", "Número de oportunidades; pulsa una etapa para filtrar", cConteo),
      tarjeta("c6", "Honorario anualizado por etapa", "Miles de dólares; «Sin monto» si ninguna oportunidad de la etapa tiene monto en dólares", cValor),
      h("div", { class: "c12 zona", id: "opTabla" }, nota, h("div", { class: "tbl-wrap", role: "region", tabindex: "0", "aria-label": "Tabla del embudo; desplaza con las flechas" }, h("table", { id: "e-tabla", class: "tabla-compacta" },
        h("thead", {}, h("tr", {}, h("th", {}, "Etapa"), h("th", { class: "r" }, "Oportunidades"), h("th", { class: "r col-opcional" }, "Probabilidad"), h("th", { class: "r" }, "Honorario anualizado", h("small", {}, "miles de dólares")), h("th", { class: "r" }, "Honorario ponderado", h("small", {}, "miles de dólares")))),
        h("tbody", {}, items.map(i => h("tr", { dataset: { etapa: i.k, n: i.n, anual: i.anual, pon: i.pon } }, h("td", {}, i.k), h("td", { class: "r" }, Fm.numero(i.n)), h("td", { class: "r col-opcional" }, Fm.porcentaje(i.prob)), h("td", { class: "r" }, celda(i, "anual")), h("td", { class: "r" }, celda(i, "pon"))))),
        h("tfoot", {}, grupos.map(([k, t, L]) => h("tr", { dataset: { grupo: k, n: L.length, anual: M.suma(L, "anualizado"), pon: k === "cartera" ? "" : M.suma(L, "ponderado") } },
          h("td", {}, t), h("td", { class: "r" }, conteoLink(t, L)), h("td", { class: "col-opcional" }),
          h("td", { class: "r" }, numLink(t, L, "anualizado", "honorario anualizado")),
          h("td", { class: "r" }, k === "cartera" ? h("span", { class: "muted" }, "No aplica") : numLink(t, L, "ponderado", "honorario ponderado"))))))))));
    ampliarEtapa(cont);
  }

  // 1.4.1 (m1, visto bueno de Leonardo del 9/12/2026): la probabilidad es igual en toda la etapa; se escribe una vez
  // en el encabezado de la columna. Las etapas cerradas no la llevan.
  function probEtapa(e, L) {
    const p = D().etapas.find(x => x.Etapa === e)?.Probabilidad;
    // Toda columna lleva el renglón (las cerradas dicen «Etapa cerrada») para que las primeras tarjetas empiecen a la misma altura
    if (!L.some(x => x.abierta)) return h("p", { class: "col-prob", dataset: { prob: "" } }, "Etapa cerrada");
    return h("p", { class: "col-prob", dataset: { prob: p ?? "" } }, p != null ? `${Fm.porcentaje(p)} de probabilidad` : "Sin probabilidad en el catálogo");
  }

  function tablero(F, cont) {
    const etapas = D().etapas.map(e => e.Etapa);
    const conE = etapas.filter(e => F.oportunidades.some(x => x.etapa === e)), sinE = etapas.filter(e => !conE.includes(e));
    const board = h("div", { class: "board", id: "board", role: "region", tabindex: "0", "aria-label": "Columnas del tablero; desplaza con las flechas" });
    const nav = h("div", { class: "board-nav", id: "boardNav", hidden: true },
      h("button", { class: "btn", type: "button", id: "btnAnt", "aria-label": "Ver las columnas anteriores", onclick: () => { board.scrollLeft -= board.clientWidth * 0.8; } }, "Anterior"),
      h("button", { class: "btn", type: "button", id: "btnSig", "aria-label": "Ver las columnas siguientes", onclick: () => { board.scrollLeft += board.clientWidth * 0.8; } }, "Siguiente"));
    vaciar(cont, h("div", { class: "cab-vista" }, h("p", { class: "sub" }, S.permisos.capturar ? "Pulsa una tarjeta para ver la oportunidad; desde su ficha puedes editarla o cambiarla de etapa." : "Sólo lectura. Pulsa una tarjeta para ver la oportunidad completa."), nav),
      h("div", { class: "board-wrap", id: "boardWrap" }, board),
      sinE.length ? h("p", { class: "sin-renglones", id: "sinRenglones" }, `Sin oportunidades: ${Fm.listaY(sinE)}.`) : null);
    for (const e of conE) {
      const L = F.oportunidades.filter(x => x.etapa === e).sort((a, b) => (b.anualizado ?? -1) - (a.anualizado ?? -1) || String(a.cuenta?.nombre).localeCompare(String(b.cuenta?.nombre), "es"));
      const cuerpo = h("div", { class: "col-body", role: "region", tabindex: "0", "aria-label": `Tarjetas de ${e}; desplaza con las flechas` }, L.map(x => h("button", { type: "button", class: "tcard", dataset: { id: x.id }, onclick: () => ctx.abrirOportunidad(x.id) },
        h("span", { class: "tn" }, x.cuenta?.nombre || ""), h("span", { class: "tc" }, x.campos.Title),
        h("span", { class: "tf" }, h("span", {}, x.responsable || M.VACIOS.responsable)),
        h("span", { class: "tsem" }, insigniaSeguimiento(x)),
        x.anualizado != null ? h("span", { class: "tc num" }, `${Fm.milesElemento(x.anualizado)} miles de ${x.enMoneda ? "dólares" : x.moneda.toLowerCase()} al año`) : null,
        h("span", { class: "tc tipo-ingreso", dataset: { tipo: x.campos.TipoIngreso || "" } }, M.tipoCorto(x.campos.TipoIngreso)),
        x.campos.FechaProximoPaso ? h("span", { class: "tc" }, datoFecha(x.campos.FechaProximoPaso)) : null)));
      const aviso = h("div", { class: "col-aviso", hidden: true });
      const col = h("section", { class: "col", "aria-label": `${e}: ${Fm.plural(L.length, "tarjeta", "tarjetas")}`, dataset: { etapa: e, n: L.length } },
        h("div", { class: "col-head" }, h("h3", {}, h("span", {}, e), h("span", { class: "num muted" }, Fm.numero(L.length))),
          probEtapa(e, L), h("p", { class: "sub" }, L.some(x => x.anualizado != null && x.enMoneda) ? `${Fm.miles(M.suma(L, "anualizado"))} miles de dólares al año` : "Sin monto")), cuerpo, aviso);
      cuerpo.addEventListener("scroll", () => col.classList.toggle("corta", cuerpo.scrollTop + cuerpo.clientHeight < cuerpo.scrollHeight - 1), { passive: true });
      col._aviso = { aviso, cuerpo, L, e };
      board.append(col);
    }
    requestAnimationFrame(() => medirTablero(board));
    board.addEventListener("scroll", () => desplazamiento(board), { passive: true });
  }
  // Cuántas tarjetas caben a la vista en cada columna: si no caben todas, degradado y aviso al pie
  function medirTablero(board) {
    for (const col of board.querySelectorAll(".col")) {
      const { aviso, cuerpo, L, e } = col._aviso;
      const visibles = [...cuerpo.children].filter(t => t.offsetTop + t.offsetHeight <= cuerpo.scrollTop + cuerpo.clientHeight + 1).length;
      const corta = cuerpo.scrollHeight > cuerpo.clientHeight + 1;
      col.classList.toggle("corta", corta);
      aviso.hidden = !corta;
      if (corta) vaciar(aviso, h("span", {}, `A la vista, ${visibles} de ${L.length}; desplaza o abre los registros.`),
        h("button", { type: "button", class: "lnk", dataset: { verRegistros: e }, onclick: () => ctx.irA("registros", { etapa: e }) }, `Ver las ${L.length} en Registros`));
    }
    desplazamiento(board);
  }
  function desplazamiento(board) {
    const hay = board.scrollWidth > board.clientWidth + 1;
    $("#boardNav").hidden = !hay;
    $("#boardWrap").classList.toggle("mas", hay && board.scrollLeft + board.clientWidth < board.scrollWidth - 2);
    $("#btnAnt").disabled = board.scrollLeft <= 0;
    $("#btnSig").disabled = board.scrollLeft + board.clientWidth >= board.scrollWidth - 2;
  }

  /* ---------- Cuentas ---------- */
  function cuentas(F) {
    const v = $("#v-cuentas");
    const ids = new Set([...F.oportunidades, ...F.contratos].map(x => x.campos.Cuenta));
    const hayFiltros = M.FILTROS.some(([k]) => S.filtros[k] != null);
    let L = D().cuentas.filter(c => !hayFiltros || ids.has(c.id));
    const q = S.buscar.trim();
    const contactosDe = c => (D().contactosPermitidos ? D().contactos.filter(k => k.campos.Cuenta === c.id) : []);
    if (q) L = L.filter(c => M.buscar(c.nombre, q) || contactosDe(c).some(k => M.buscar(k.campos.Title, q)));
    const datos = L.map(c => {
      const ops = F.oportunidades.filter(o => o.campos.Cuenta === c.id), cts = D().contratos.filter(x => x.campos.Cuenta === c.id && x.activo);
      const rec = cts.filter(x => x.campos.TipoIngreso === "Mensual recurrente"), otros = cts.filter(x => x.campos.TipoIngreso !== "Mensual recurrente");
      return { c, ops, cts, mensual: M.suma(rec, "monto"), unaVez: M.suma(otros, "monto"), nRec: rec.length, nOtros: otros.length };
    }).sort((a, b) => (b.cts.length > 0) - (a.cts.length > 0) || b.mensual - a.mensual || b.ops.length - a.ops.length || a.c.nombre.localeCompare(b.c.nombre, "es"));
    ctx.conteoFranja([[datos.length, D().cuentas.length, "cuenta", "cuentas"]]);
    const busca = h("input", { id: "buscaCuenta", class: "form-control", type: "search", placeholder: D().contactosPermitidos ? "Buscar cuenta o contacto" : "Buscar cuenta", value: S.buscar,
      oninput: e => { S.buscar = e.target.value; cuentas(ctx.filtradas()); } });
    repintar(v, cab("t-cuentas", "Cuentas", D().contactosPermitidos ? "Cada empresa con sus contactos, oportunidades y contratos" : "Cada empresa con sus oportunidades y contratos; tu rol no ve los contactos",
      // En el mismo lugar que «Registrar actividad» (decisión de Leonardo Ramírez del 21 de diciembre de 2026)
      S.permisos.capturar ? h("button", { type: "button", class: "btn btn-primary", id: "btnNuevaCuenta", onclick: () => ctx.formulario("Cuentas") }, "Nueva cuenta") : null),
      h("div", { class: "acc-tools" }, h("label", { class: "sr-only", for: "buscaCuenta" }, "Buscar"), busca,
        h("span", { class: "conteo", id: "cuentasConteo" }, Fm.plural(datos.length, "cuenta", "cuentas"))),
      h("div", { class: "zona" }, h("div", { class: "acc-list", id: "cuentas", dataset: { n: datos.length } }, datos.length ? datos.map(({ c, ops, cts, mensual, unaVez, nRec, nOtros }) => {
        const ks = contactosDe(c);
        return h("article", { class: "acc", dataset: { id: c.id, mensual, unavez: unaVez } },
          h("div", { class: "acc-h" }, h("div", {}, h("h3", {}, h("button", { type: "button", class: "lnk", onclick: () => ctx.abrirCuenta(c.id) }, c.nombre)), h("p", { class: "sub" }, [c.campos.TipoCuenta, c.campos.Pais].filter(Boolean).join(", "))),
            c.campos.Relacion === "Cliente" ? h("span", { class: "chip" }, "Cliente") : h("span", { class: "muted" }, c.campos.Relacion || "")),
          h("div", { class: "acc-facts" },
            D().contactosPermitidos ? h("span", {}, Fm.plural(ks.length, "contacto", "contactos")) : null,
            h("span", {}, Fm.plural(ops.length, "oportunidad", "oportunidades")), h("span", {}, Fm.plural(cts.length, "contrato activo", "contratos activos")),
            h("span", {}, `Responsable: ${c.responsable || M.VACIOS.responsable}`),
            nRec ? h("span", { class: "acc-mensual" }, `${Fm.milesElemento(mensual)} miles de dólares al mes`) : null,
            nOtros ? h("span", { class: "acc-unavez" }, `${Fm.milesElemento(unaVez)} miles de dólares de una sola vez o porcentaje`) : null),
          ops.map(x => h("button", { type: "button", class: "acc-opp", dataset: { id: x.id }, onclick: () => ctx.abrirOportunidad(x.id) },
            h("span", { class: "on" }, `${Fm.identificador("Oportunidades", x.id)} · ${x.etapa}`), h("span", { class: "oc" }, x.campos.Title),
            h("span", { class: "ov" }, insigniaSeguimiento(x), x.anualizado != null ? h("span", { class: "num" }, `${Fm.milesElemento(x.anualizado)} miles de ${x.enMoneda ? "dólares" : x.moneda.toLowerCase()} al año`) : null))),
          ks.length ? h("p", { class: "sub" }, `Contactos: ${Fm.listaY(ks.map(k => k.campos.Title))}`) : null);
      }) : h("p", { class: "muted" }, "Ninguna cuenta coincide con la búsqueda."))));
  }

  /* ---------- Actividades ---------- */
  function actividades(F) {
    const v = $("#v-actividades");
    const tipos = [...new Set(D().actividades.map(a => a.campos.TipoActividad).filter(Boolean))].sort((a, b) => a.localeCompare(b, "es"));
    const sel = h("select", { class: "form-select", id: "filtroTipoActividad", onchange: e => { S.tipoActividad = e.target.value || null; ctx.fundirZona(() => actividades(ctx.filtradas())); } },
      h("option", { value: "" }, "Todos los tipos"), tipos.map(t => h("option", { value: t, selected: S.tipoActividad === t }, t)));
    const L = F.actividades.filter(a => !S.tipoActividad || a.campos.TipoActividad === S.tipoActividad).sort((a, b) => String(b.campos.Fecha).localeCompare(String(a.campos.Fecha)));
    const ultimos30 = L.filter(a => Fm.dia(a.campos.Fecha) >= S.corte - 30 && Fm.dia(a.campos.Fecha) <= S.corte).length;
    ctx.conteoFranja([[L.length, D().actividades.length, "actividad", "actividades"]]);
    repintar(v, cab("t-actividades", "Actividades", "Reuniones, llamadas, correos y eventos con fecha; las más recientes primero",
      S.permisos.capturar ? h("button", { type: "button", class: "btn btn-primary", id: "btnRegistrarActividad", onclick: () => ctx.formulario("Actividades") }, "Registrar actividad") : null),
      h("div", { class: "herramientas-reg" }, h("label", { class: "fld" }, h("span", {}, "Tipo de actividad"), sel),
        h("span", { class: "conteo", id: "actConteo", dataset: { n: L.length, ultimos30 } }, `${Fm.plural(L.length, "actividad", "actividades")}; ${Fm.numero(ultimos30)} en los últimos 30 días`)),
      h("div", { class: "zona" }, h("div", { class: "tbl-wrap", role: "region", tabindex: "0", "aria-label": "Tabla de actividades; desplaza con las flechas" }, h("table", { id: "tablaActividades", class: "tabla-ficha" },
        h("thead", {}, h("tr", {}, h("th", {}, "Cuenta y resumen"), h("th", {}, "Fecha y tipo"), h("th", {}, "Responsable"))),
        h("tbody", {}, L.map(a => h("tr", { dataset: { id: a.id } },
          h("td", {}, h("button", { type: "button", class: "row-link", onclick: () => ctx.abrir(a) }, a.cuenta?.nombre || ""), h("div", {}, capturado(a.campos.Title))),
          h("td", { class: "nw" }, `${Fm.fecha(a.campos.Fecha)} · ${a.campos.TipoActividad || ""}`),
          h("td", {}, a.responsable || M.VACIOS.responsable))))))));
  }

  /* ---------- Renovaciones y alertas ---------- */
  // C-03: oportunidades que entraron a su etapa en los últimos 7 días (por la fecha de entrada a la etapa). Cada
  // cambio reinicia el semáforo; el correo diario de alertas trae además los cambios del último día hábil
  const DIAS_CAMBIOS = 7, MAX_CAMBIOS = 10;
  function cambiosEtapa(F) {
    const L = M.cambiosEtapaRecientes(F.oportunidades, S.corte, DIAS_CAMBIOS);
    const verTodos = () => ctx.abrirLista(`Cambios de etapa de los últimos ${DIAS_CAMBIOS} días`, `Al ${Fm.fechaDeDia(S.corte)}, con los filtros aplicados`, L.map(x => x.o));
    return tarjeta("c12", "Cambios de etapa recientes", `Oportunidades que entraron a su etapa en los últimos ${DIAS_CAMBIOS} días; cada cambio reinicia el semáforo`,
      h("div", { id: "cambiosEtapa", dataset: { n: L.length } },
        h("p", { class: "sub cambios-conteo" }, `${L.length === 1 ? "1 oportunidad cambió" : `${Fm.numero(L.length)} oportunidades cambiaron`} de etapa desde el ${Fm.fechaDeDia(S.corte - DIAS_CAMBIOS)}`,
          L.some(x => x.alta) ? ` (${Fm.plural(L.filter(x => x.alta).length, "es alta nueva", "son altas nuevas")})` : "", "."),
        L.length ? h("ul", { class: "alerta-lista cambios" }, L.slice(0, MAX_CAMBIOS).map(({ o, dia: d, alta }) => h("li", { dataset: { id: o.id, etapa: o.etapa, dia: Fm.isoDeDia(d) } },
          h("button", { type: "button", class: "lnk", onclick: () => ctx.abrirOportunidad(o.id) }, o.cuenta?.nombre || "(Sin cuenta)"),
          h("span", { class: "cambio-etapa" }, ` ${alta ? "se dio de alta en" : "entró a"} «`, h("b", {}, o.etapa), `» el ${Fm.fechaDeDia(d)}`),
          h("span", { class: "cambio-detalle" }, " · ", capturado(o.campos.Title || ""), ` · ${o.responsable || M.VACIOS.responsable}`)))) : h("p", { class: "muted" }, `Ninguna oportunidad cambió de etapa en los últimos ${DIAS_CAMBIOS} días.`),
        L.length > MAX_CAMBIOS ? h("div", { class: "tarjeta-pie" }, h("button", { type: "button", class: "lnk", id: "btnTodosCambios", onclick: verTodos }, `Ver los ${Fm.numero(L.length)} cambios`)) : null));
  }

  // Los plazos y su lista, que empieza debajo de ellos, se ven juntos. Si no caben a la vista, los plazos suben y viajan completos; si quedaron
  // arriba (se pulsó «Ver todos los plazos» al final de la lista), la página regresa a ellos. Si ya se ven, sólo se funde la zona
  function elegirPlazo(plazo, foco) {
    const fin = $("#ren").getBoundingClientRect().bottom;
    const lejos = fin > innerHeight * 0.6, tapados = fin <= Math.max(0, $(".sc-cabecera").getBoundingClientRect().bottom);
    S.plazo = plazo;
    const pinta = () => {
      renovaciones(ctx.filtradas());
      $(`#ren .ren-b[data-b="${foco}"]`).focus({ preventScroll: true });
      if (lejos || tapados) $("#ren").scrollIntoView({ block: "start" });
    };
    return lejos ? ctx.trasladar("#ren", pinta) : (tapados ? ctx.fundir : ctx.fundirZona)(pinta);
  }

  function renovaciones(F) {
    const v = $("#v-renovaciones");
    const plazos = M.renovacionesPorPlazo(F.contratos);
    const sel = plazos.find(p => p.k === S.plazo);
    const lista = (sel ? sel.L : plazos.flatMap(p => p.L)).slice().sort((a, b) => a.diasAlVencimiento - b.diasAlVencimiento);
    const pasos = F.oportunidades.filter(x => x.abierta && x.campos.FechaProximoPaso).sort((a, b) => String(a.campos.FechaProximoPaso).localeCompare(String(b.campos.FechaProximoPaso)));
    const vencidos = pasos.filter(x => Fm.dia(x.campos.FechaProximoPaso) < S.corte);
    const alertas = M.alertasRenovacion(F.contratos);
    repintar(v, cab("t-renovaciones", "Renovaciones y alertas", "Contratos activos por fecha de vencimiento y próximos pasos de las oportunidades abiertas. Las alertas son las mismas del correo que llega cada mañana."),
      h("p", { class: "leyenda" }, "Pulsa un plazo para ver sus contratos."),
      h("div", { class: "ren", id: "ren" }, plazos.map(p => h("button", { type: "button", class: "ren-b", dataset: { b: p.k, n: p.L.length, valor: M.suma(p.L, "monto") }, "aria-pressed": String(S.plazo === p.k), onclick: () => elegirPlazo(p.k, p.k) },
        icono("flecha", "flecha"), h("span", { class: "lbl" }, p.t), h("span", { class: "val" }, Fm.numero(p.L.length)), h("span", { class: "det" }, p.L.length ? `${Fm.miles(M.suma(p.L, "anualizado"))} miles de dólares al año` : "Sin contratos")))),
      h("div", { class: "zona" }, h("div", { class: "rejilla" },
        tarjeta("c5", sel ? `Renovaciones: ${sel.t.toLowerCase()}` : "Renovaciones", "Contratos activos con fecha de vencimiento",
          lista.length ? h("div", { class: "tbl-wrap", role: "region", tabindex: "0", "aria-label": "Renovaciones; desplaza con las flechas" }, h("table", { id: "renTabla", class: "tabla-ficha" },
            h("thead", {}, h("tr", {}, h("th", {}, "Contrato"), h("th", {}, "Vencimiento"), h("th", { class: "r" }, "Honorario", h("small", {}, "miles de dólares")))),
            h("tbody", {}, lista.map(x => h("tr", { dataset: { monto: x.monto } }, h("td", {}, h("button", { type: "button", class: "row-link", onclick: () => ctx.abrirContrato(x.id) }, x.cuenta?.nombre || ""), h("div", { class: "sub" }, `${x.campos.TipoIngreso} · ${x.campos.EstadoContrato}`)),
              h("td", { class: "nw" }, Fm.fecha(x.campos.FechaVencimiento), h("div", { class: "sub" }, x.diasAlVencimiento < 0 ? h("span", { class: "dato-fecha tarde" }, `Venció hace ${Fm.plural(-x.diasAlVencimiento, "día", "días")}`) : `En ${Fm.plural(x.diasAlVencimiento, "día", "días")}`)),
              h("td", { class: "r" }, Fm.milesElemento(x.monto))))),
            h("tfoot", {}, ...[["Mensual recurrente", lista.filter(x => x.campos.TipoIngreso === "Mensual recurrente"), "al mes"], ["Una sola vez o porcentaje", lista.filter(x => x.campos.TipoIngreso !== "Mensual recurrente"), ""]].filter(([, L]) => L.length).map(([e, L, u]) => h("tr", { dataset: { pie: e } }, h("td", { colspan: "2" }, e), h("td", { class: "r" }, `${Fm.milesEnteros(M.suma(L, "monto"))}${u ? " " + u : ""}`)))))) : h("p", { class: "muted" }, "Sin contratos con vencimiento en esta selección."),
          sel ? h("div", { class: "tarjeta-pie" }, h("button", { type: "button", class: "lnk", id: "btnTodosPlazos", onclick: () => elegirPlazo(null, sel.k) }, "Ver todos los plazos")) : null),
        tarjeta("c7 alertas-hoy", "Alertas de hoy", "Lo mismo que dice el correo diario de alertas",
          h("h4", {}, `Próximos pasos vencidos: ${Fm.numero(vencidos.length)}`),
          vencidos.length ? h("ul", { class: "alerta-lista", id: "alertasVencidos" }, vencidos.slice(0, 8).map(x => h("li", { class: "tarde" }, h("button", { type: "button", class: "lnk", onclick: () => ctx.abrirOportunidad(x.id) }, x.cuenta?.nombre || ""), " · ", capturado(x.campos.ProximoPaso || ""), " · ", datoFecha(x.campos.FechaProximoPaso), ` · ${x.responsable || M.VACIOS.responsable}`))) : h("p", { class: "muted" }, "Ningún próximo paso vencido."),
          vencidos.length > 8 ? h("div", { class: "tarjeta-pie" }, h("button", { type: "button", class: "lnk", id: "btnTodosVencidos", onclick: () => ctx.abrirLista("Próximos pasos vencidos", "Oportunidades abiertas con la fecha del próximo paso antes de hoy", vencidos) }, `Ver los ${Fm.numero(vencidos.length)} próximos pasos vencidos`)) : null,
          h("h4", {}, `Contratos que vencen exactamente en 90, 60 o 30\u00a0días:\u00a0${Fm.numero(alertas.length)}`),
          alertas.length ? h("ul", { class: "alerta-lista", id: "alertasRenovacion" }, alertas.map(c => h("li", {}, h("button", { type: "button", class: "lnk", onclick: () => ctx.abrirContrato(c.id) }, c.cuenta?.nombre || ""), ` · vence en ${c.diasAlVencimiento} días (${Fm.fecha(c.campos.FechaVencimiento)})`))) : h("p", { class: "muted" }, "Ningún contrato cae hoy en esos plazos.")),
        cambiosEtapa(F),
        tarjeta("c12", "Próximos pasos con fecha", [`${Fm.plural(pasos.length, "paso", "pasos")}; ${Fm.numero(vencidos.length)} con fecha antes de hoy`, h("p", { class: "nota-filtro" }, "Lo que va entre comillas es texto capturado y se muestra tal cual.")],
          h("div", { class: "agenda", id: "agenda", dataset: { n: pasos.length, vencidos: vencidos.length } }, pasos.length ? pasos.map(itemAgenda) : h("p", { class: "muted" }, "Sin próximos pasos con fecha en esta selección."))))));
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
    ].map(([k, l, val, u, d]) => h("div", { class: "kpi kpi-fija", dataset: { kpi: k, valor: c[k].valor } }, h("span", { class: "lbl" }, l), h("span", { class: "val" }, val), h("span", { class: "unit" }, u), h("span", { class: "det" }, d)));
  }
  function reporte(F) {
    const v = $("#v-reporte");
    const etapas = D().etapas.map(e => { const L = F.oportunidades.filter(x => x.etapa === e.Etapa); return { e: e.Etapa, n: L.length, anual: M.suma(L, "anualizado"), pon: M.suma(L, "ponderado"), sm: L.length > 0 && !L.some(x => x.anualizado != null && x.enMoneda) }; }).filter(i => i.n);
    const abiertas = F.oportunidades.filter(x => x.abierta);
    const ren = M.renovacionesPorPlazo(F.contratos).flatMap(p => p.L).sort((a, b) => a.diasAlVencimiento - b.diasAlVencimiento);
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
    repintar(v, h("div", { class: "cab-vista no-print" }, h("div", {}, h("h2", { id: "t-reporte-x", class: "sr-only" }, "Reporte para Dirección"), h("p", { class: "sub" }, "Una hoja A4 horizontal con los filtros aplicados")),
      h("button", { type: "button", class: "btn btn-primary", id: "btnImprimir", onclick: () => window.print() }, "Imprimir o guardar el reporte")),
      h("div", { class: "zona" }, h("article", { class: "rep", id: "rep" },
        h("div", { class: "rep-h" }, h("div", {}, h("h2", { id: "t-reporte" }, "Pipeline comercial de ERA"), h("p", { class: "sub" }, `Al ${Fm.fechaDeDia(S.corte)}; datos leídos a las ${Fm.hora(new Date(S.crudo.leidoEn))}`)),
          h("p", { class: "sub" }, `Filtros: ${ctx.textoFiltros()}`)),
        h("div", { class: "kpis", id: "repKpis" }, cifrasReporte(F)),
        meta.franjaReporte(F),
        h("div", { class: "lectura" }, p1, p2, p3),
        h("div", { class: "rep-cols" },
          h("div", {}, h("h3", {}, "Embudo"), h("div", { class: "tw" }, h("table", { class: "tabla-compacta", id: "repEmbudo" }, h("thead", {}, h("tr", {}, h("th", {}, "Etapa"), h("th", { class: "r" }, "Oportunidades"), h("th", { class: "r" }, "Honorario anualizado", h("small", {}, "miles de dólares")), h("th", { class: "r" }, "Honorario ponderado", h("small", {}, "miles de dólares")))),
            h("tbody", {}, etapas.map(i => h("tr", {}, h("td", {}, i.e), h("td", { class: "r" }, Fm.numero(i.n)), h("td", { class: "r" }, i.sm ? "—" : fmAnual(i.anual)), h("td", { class: "r" }, i.sm ? "—" : fmPon(i.pon))))),
            h("tfoot", {}, [["abiertas", "Oportunidades abiertas", abiertas, "ponderado"], ["total", "Total de oportunidades", F.oportunidades, "ponderado"], ["cartera", "Cartera activa (contratos)", F.contratos.filter(x => x.activo), null]].map(([k, t, L, campo]) =>
              h("tr", { dataset: { grupo: k, n: L.length } }, h("td", {}, t), h("td", { class: "r" }, Fm.numero(L.length)), h("td", { class: "r" }, Fm.milesEnteros(M.suma(L, "anualizado"))), h("td", { class: "r" }, campo ? Fm.milesEnteros(M.suma(L, campo)) : "No aplica")))))),
            etapas.some(i => i.sm) ? h("p", { class: "sub", id: "repNotaSinMonto" }, "«—»: etapa sin monto en dólares.") : null,
            h("h3", {}, "Pipeline por tipo de cliente"),
            h("div", { class: "tw" }, h("table", { class: "tabla-compacta", id: "repGrupos" },
              h("thead", {}, h("tr", {}, h("th", {}, "Tipo de cliente"), h("th", { class: "r" }, "Oportunidades abiertas"), h("th", { class: "r" }, "Pipeline ponderado", h("small", {}, "miles de dólares")))),
              h("tbody", {}, G.map(g => h("tr", { dataset: { tipoCliente: g.k, n: g.n, ponderado: g.ponderado } }, h("td", {}, g.t), h("td", { class: "r" }, Fm.numero(g.n)), h("td", { class: "r" }, Fm.milesEnteros(g.ponderado))))),
              h("tfoot", {}, h("tr", { dataset: { tipoCliente: "total", n: c.abiertas.valor, ponderado: c.ponderado.valor } }, h("td", {}, "Total"), h("td", { class: "r" }, Fm.numero(c.abiertas.valor)), h("td", { class: "r" }, Fm.milesEnteros(c.ponderado.valor)))))),
            Fm.sumaRedonda(G.map(g => g.ponderado), c.ponderado.valor) ? null : h("p", { class: "sub" }, Fm.NOTA_REDONDEO),
            h("h3", {}, "Semáforo de seguimiento"), h("p", { class: "sub" }, M.reglasSemaforo(D().umbrales).Resumen), graficaSemaforo),
          h("div", {}, h("h3", {}, "Oportunidades por etapa y tipo de cliente, con las cerradas"), graficaEmbudo, leyendaGrupos,
            h("h3", {}, "Renovaciones"), h("p", { class: "sub" }, "Contratos activos por vencimiento"),
            ren.length ? [h("div", { class: "tw" }, h("table", { class: "tabla-compacta", id: "repRenovaciones", dataset: { n: Math.min(MAX_REN, ren.length), total: ren.length } }, h("thead", {}, h("tr", {}, h("th", {}, "Cuenta"), h("th", {}, "Vencimiento"), h("th", { class: "col-tipo" }, "Tipo"), h("th", { class: "r" }, "Honorario", h("small", {}, "miles de dólares")))),
              h("tbody", {}, ren.slice(0, MAX_REN).map(x => h("tr", {}, h("td", {}, x.cuenta?.nombre || ""), h("td", { class: "nw" }, Fm.fecha(x.campos.FechaVencimiento)), h("td", { class: "nw col-tipo" }, M.tipoCorto(x.campos.TipoIngreso)), h("td", { class: "r" }, fmRen(x.monto))))))),
              ren.length > MAX_REN ? h("p", { class: "sub", id: "repRenMas" }, `Y ${Fm.plural(ren.length - MAX_REN, "contrato más", "contratos más")} en Renovaciones y alertas.`) : null] : h("p", { class: "muted" }, "Sin contratos con vencimiento.")),
          h("div", { class: "rep-ancho" }, h("h3", {}, "Próximos pasos"),
            pasos.length ? h("div", { class: "tw", role: "region", tabindex: "0", "aria-label": "Próximos pasos; desplaza con las flechas" }, h("table", { id: "repPasos", class: "tabla-fija", dataset: { n: Math.min(MAX, pasos.length), total: pasos.length } },
              h("colgroup", {}, h("col", { class: "c-fecha" }), h("col", { class: "c-cuenta" }), h("col", { class: "c-paso" }), h("col", { class: "c-resp" }), h("col", { class: "c-sem" })),
              h("thead", {}, h("tr", {}, h("th", {}, "Fecha"), h("th", {}, "Cuenta"), h("th", {}, "Paso"), h("th", {}, "Responsable"), h("th", {}, "Seguimiento"))),
              h("tbody", {}, pasos.slice(0, MAX).map(x => h("tr", {}, h("td", { class: "nw" }, Fm.fecha(x.campos.FechaProximoPaso), Fm.dia(x.campos.FechaProximoPaso) < S.corte ? h("span", { class: "dato-fecha tarde rep-vencido" }, "Vencido") : null), h("td", {}, x.cuenta?.nombre || ""), h("td", {}, capturado(x.campos.ProximoPaso || "")), h("td", {}, x.responsable || M.VACIOS.responsable), h("td", {}, insigniaSeguimiento(x)))),
                pasos.length > MAX ? h("tr", {}, h("td", { colspan: "5" }, `Y ${Fm.plural(pasos.length - MAX, "paso más", "pasos más")}; el resto está en Renovaciones y alertas.`)) : null))) : h("p", { class: "muted" }, "Sin próximos pasos con fecha."))))));
  }

  return { oportunidades, cuentas, actividades, renovaciones, reporte, datoFecha, itemAgenda };
}
