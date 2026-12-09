// Tablero general: las seis cifras (cada una abre cómo se forma) y gráficas de ApexCharts 4.7.0
// (vendor/apexcharts, licencia MIT) para la gestión: embudo por etapa, semáforo, cartera por
// cliente, concentración, renovaciones en el tiempo, próximos pasos vencidos y actividad por
// responsable. Los filtros afectan todas las gráficas; un clic en una barra filtra o abre el
// detalle. Cada gráfica trae su tabla de datos (accesible y comprobable por la prueba).
import { h, vaciar, $, icono, insignia, insigniaSeguimiento, capturado } from "../dom.js";
import { crearMeta } from "./meta.js";

// Verde y gris del semáforo con contraste de 5 a 1 contra el texto blanco de sus etiquetas; el ámbar se reserva
// para el estado «Amarillo» y no se usa en series de categorías
const COLORES = { violeta: "#6855FF", marino: "#0B2545", marinoOscuro: "#7C93B8", pizarra: "#7C93B8", pizarraClara: "#B8C2D6", ambar: "#E09B12", turquesa: "#0E9F9A", peligro: "#C50F1F", verde: "#2B7F3C", gris: "#646F84", lila: "#8F82FF" };
const TEXTO_OSCURO = "#1B1F27";
const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

export function crearTablero(ctx) {
  const { S, M, Fm } = ctx;
  const meta = crearMeta(ctx);
  let graficas = [];
  const destruir = () => { for (const g of graficas) { try { g.destroy(); } catch { /* ya destruida */ } } graficas = []; };

  function base(oscuro, extra = {}) {
    const fore = oscuro ? "#C9CED8" : "#4A5160";
    return {
      chart: { fontFamily: getComputedStyle(document.body).fontFamily, foreColor: fore, background: "transparent", toolbar: { show: false }, animations: { enabled: false }, parentHeightOffset: 0, zoom: { enabled: false }, ...extra.chart },
      theme: { mode: oscuro ? "dark" : "light" },
      grid: { borderColor: oscuro ? "#2E3440" : "#E6E8EE", strokeDashArray: 3 },
      tooltip: { theme: oscuro ? "dark" : "light" },
      legend: { position: "bottom", fontSize: "12px" },
      // N13: barras y sectores con opacidad 1, para que la etiqueta blanca quede sobre el color de marca (4.85 a 1)
      fill: { opacity: 1 },
      states: { hover: { filter: { type: "darken" } } }
    };
  }
  const unir = (a, b) => { const r = { ...a }; for (const [k, v] of Object.entries(b)) r[k] = v && typeof v === "object" && !Array.isArray(v) && a[k] && typeof a[k] === "object" ? unir(a[k], v) : v; return r; };
  function pintar(cont, opciones) {
    if (typeof window.ApexCharts !== "function") { vaciar(cont, h("p", { class: "muted" }, "No se cargó la biblioteca de gráficas; los datos están en la tabla de abajo.")); return; }
    const g = new window.ApexCharts(cont, unir(base(ctx.temaOscuro()), opciones));
    g.render();
    graficas.push(g);
  }
  // Tabla de datos de cada gráfica, dentro de un desplegable. El nombre de cada renglón es un botón
  // que hace lo mismo que pulsar la barra o el sector (operación por teclado, defecto 6)
  const tablaDatos = (id, titulos, filas, accion = null, verbo = "") => h("details", { class: "datos-grafica" }, h("summary", {}, "Ver los datos de la gráfica"),
    h("div", { class: "tbl-wrap" }, h("table", { id, class: "tabla-compacta" }, h("thead", {}, h("tr", {}, titulos.map((t, i) => h("th", { class: i ? "r" : "" }, t)))),
      h("tbody", {}, filas.map((f, n) => h("tr", { dataset: { clave: f[0] } }, f.map((c, i) => h("td", { class: i ? "r" : "" },
        i === 0 && accion ? h("button", { type: "button", class: "lnk fila-grafica", "aria-label": `${c}: ${verbo}`, onclick: () => accion(n) }, c) : c))))))));
  const tarjeta = (clase, id, titulo, sub, ...cuerpo) => h("section", { class: `tarjeta-sc ${clase}`, id, "aria-labelledby": `${id}-t` },
    h("div", { class: "tarjeta-cab" }, h("div", {}, h("h3", { id: `${id}-t` }, titulo), ...[sub].flat().filter(Boolean).map(s => (s instanceof Node ? s : h("p", { class: "sub" }, s))))), ...cuerpo);

  function cifras(F) {
    const c = M.calcularCifras(F);
    const sinDatos = !F.oportunidades.length && !F.contratos.length;
    const act = c.activos.elementos, ab = c.abiertas.elementos;
    const rec = c.recurrente.valor, una = c.unavez.valor, anual = c.anualizada.valor;
    const conMonto = ab.filter(x => x.ponderado != null && x.enMoneda).length;
    const fila = [
      ["activos", "Contratos activos", Fm.numero(c.activos.valor), "contratos", Fm.plural(new Set(act.map(x => x.campos.Cuenta)).size, "cuenta", "cuentas")],
      ["recurrente", "Ingreso recurrente mensual", Fm.milesEnteros(rec), "miles de dólares al mes", Fm.plural(c.recurrente.elementos.length, "contrato", "contratos")],
      ["unavez", "De una sola vez o porcentaje", Fm.milesEnteros(una), "miles de dólares", Fm.plural(c.unavez.elementos.length, "contrato", "contratos")],
      ["anualizada", "Cartera anualizada", Fm.milesEnteros(anual), "miles de dólares al año", act.length ? `${Fm.milesEnteros(rec)} por 12, más ${Fm.milesEnteros(una)}` : "Sin contratos activos en esta selección"],
      ["abiertas", "Oportunidades abiertas", Fm.numero(c.abiertas.valor), "oportunidades", `${Fm.numero(conMonto)} con monto y ${Fm.numero(ab.length - conMonto)} sin monto`],
      ["ponderado", "Pipeline ponderado", Fm.milesEnteros(c.ponderado.valor), "miles de dólares", Fm.plural(conMonto, "oportunidad con monto", "oportunidades con monto")]
    ];
    return fila.map(([k, l, val, u, d]) => {
      const hijos = [h("span", { class: "lbl" }, l), h("span", { class: "val", dataset: { valor: c[k].valor } }, sinDatos ? "—" : val), h("span", { class: "unit" }, u), sinDatos ? null : h("span", { class: "det" }, d)];
      return sinDatos ? h("div", { class: "kpi kpi-fija", dataset: { kpi: k } }, ...hijos)
        : h("button", { type: "button", class: "kpi", dataset: { kpi: k, valor: c[k].valor }, "aria-label": `${l}: ${val} ${u}. Ver los elementos que forman la cifra.`, onclick: e => { for (const b of document.querySelectorAll("#kpis .kpi")) b.classList.toggle("activa", b === e.currentTarget); ctx.abrirCifra(k); } }, icono("flecha", "flecha"), ...hijos);
    });
  }

  // Número que abre su detalle (panel con los mismos elementos y el mismo total); un cero no abre nada
  const numero = (texto, nombre, abrir, n = 1) => (n ? h("button", { type: "button", class: "num-link", "aria-label": `${nombre}: ${texto}. Ver los elementos.`, onclick: abrir }, texto) : h("span", { class: "num-cero" }, texto));
  const corteTxt = () => `Al ${Fm.fechaDeDia(S.corte)}, con los filtros aplicados`;

  // C-04: oportunidades abiertas y pipeline ponderado por tipo de cliente. El pie es la cifra del tablero y abre
  // el mismo detalle; la suma de los grupos (sin redondear) es el total
  function pipelineGrupos(F) {
    const G = M.pipelinePorGrupo(F);
    const c = M.calcularCifras(F);
    const fuera = M.carteraFueraDeClientes(F);
    const abrir = (g, campo) => () => ctx.abrirLista(`Oportunidades abiertas de ${g.t.toLowerCase()}`, corteTxt(), g.L, campo);
    return h("section", { class: "tarjeta-sc c5", id: "t-grupos", "aria-labelledby": "t-grupos-t" },
      h("div", { class: "tarjeta-cab" }, h("div", {}, h("h3", { id: "t-grupos-t" }, "Pipeline por tipo de cliente"),
        h("p", { class: "sub" }, "Oportunidades abiertas y pipeline ponderado en miles de dólares; clientes actuales son las cuentas con relación «Cliente». Pulsa un número para ver sus oportunidades"))),
      h("div", { class: "tbl-wrap" }, h("table", { class: "tabla-compacta", id: "pipelineGrupos" },
        h("thead", {}, h("tr", {}, h("th", {}, "Tipo de cliente"), h("th", { class: "r" }, "Abiertas"), h("th", { class: "r" }, "Ponderado"))),
        h("tbody", {}, G.map(g => h("tr", { dataset: { tipoCliente: g.k, n: g.n, ponderado: g.ponderado } }, h("td", {}, g.t),
          h("td", { class: "r" }, numero(Fm.numero(g.n), `Oportunidades abiertas de ${g.t.toLowerCase()}`, abrir(g, "anualizado"), g.n)),
          h("td", { class: "r" }, numero(Fm.milesEnteros(g.ponderado), `Pipeline ponderado de ${g.t.toLowerCase()}`, abrir(g, "ponderado"), g.n))))),
        h("tfoot", {}, h("tr", { dataset: { tipoCliente: "total", n: c.abiertas.valor, ponderado: c.ponderado.valor } }, h("td", {}, "Total"),
          h("td", { class: "r" }, numero(Fm.numero(c.abiertas.valor), "Oportunidades abiertas", () => ctx.abrirCifra("abiertas"), c.abiertas.valor)),
          h("td", { class: "r" }, numero(Fm.milesEnteros(c.ponderado.valor), "Pipeline ponderado", () => ctx.abrirCifra("ponderado"), c.abiertas.valor)))))),
      h("p", { class: "nota-filtro", id: "notaCartera" }, fuera.length
        ? [`La cartera es de clientes actuales; ${Fm.plural(fuera.length, "contrato activo es", "contratos activos son")} de cuentas que no están marcadas como cliente. `,
          h("button", { type: "button", class: "lnk", onclick: () => ctx.abrirLista("Contratos activos de cuentas que no son cliente", "Revisa la relación de la cuenta o el estado del contrato", fuera, "anualizado") }, "Ver cuáles")]
        : "La cartera (contratos activos) es de clientes actuales."));
  }

  // C-04: resumen del seguimiento comercial. Cada número abre su detalle; cada total cuadra con su cifra. Desde la
  // auditoría de la 1.4.0 (M6) no repite la dona del semáforo ni la gráfica de actividad por responsable
  function resumen(F) {
    const tipos = M.actividadPorTipo(F.actividades, S.corte, 30);
    const venc = M.vencidosPorGrupo(F.oportunidades, S.corte);
    const total = L => L.reduce((t, x) => t + x.n, 0);
    const bloque = (id, titulo, sub, cab, filas, pie) => h("div", { class: "res-bloque", id },
      h("h4", {}, titulo), h("p", { class: "sub" }, sub),
      h("table", { class: "tabla-res" }, h("thead", { class: "sr-only" }, h("tr", {}, h("th", {}, cab), h("th", {}, "Número"))),
        h("tbody", {}, filas.length ? filas : h("tr", {}, h("td", { colspan: "2", class: "muted" }, "Sin elementos con estos filtros."))),
        h("tfoot", {}, pie)));
    const fila = (clave, etiqueta, n, abrir, nombre = etiqueta) => h("tr", { dataset: { clave, n } }, h("td", {}, etiqueta), h("td", { class: "r" }, numero(Fm.numero(n), nombre, abrir, n)));
    const nAct = total(tipos), nVen = total(venc);
    const todas30 = tipos.flatMap(x => x.actividades);
    return h("section", { class: "tarjeta-sc c5", id: "t-resumen", "aria-labelledby": "t-resumen-t" },
      h("div", { class: "tarjeta-cab" }, h("div", {}, h("h3", { id: "t-resumen-t" }, "Resumen del seguimiento comercial"),
        h("p", { class: "sub" }, `${corteTxt()}. Pulsa un número para ver sus elementos.`))),
      h("div", { class: "res-rejilla" },
        bloque("resTipos", "Actividades por tipo", "Últimos 30 días", "Tipo de actividad",
          tipos.map(x => fila(x.tipo, x.tipo, x.n, () => ctx.abrirLista(`Actividades de los últimos 30 días: ${x.tipo}`, corteTxt(), x.actividades))),
          fila("total", "Total", nAct, () => ctx.abrirLista("Actividades de los últimos 30 días", corteTxt(), todas30), "Total de actividades de los últimos 30 días")),
        bloque("resVencidos", "Próximos pasos vencidos", "Por tipo de cliente; no cambian el semáforo", "Tipo de cliente",
          venc.map(x => fila(x.k, x.t, x.n, () => ctx.abrirLista(`Próximos pasos vencidos de ${x.t.toLowerCase()}`, "Oportunidades abiertas con la fecha del próximo paso antes de hoy", x.L))),
          fila("total", "Total", nVen, () => ctx.abrirLista("Próximos pasos vencidos", "Oportunidades abiertas con la fecha del próximo paso antes de hoy", venc.flatMap(x => x.L)), "Total de próximos pasos vencidos"))));
  }

  // Contador de registros por completar (migración del libro), sólo para quien registra; cuenta todas
  // las listas, sin los filtros del tablero, porque es trabajo pendiente de captura
  function avisoCompletar() {
    if (!S.permisos.capturar) return null;
    const grupos = [["Cuentas", S.D.cuentas, "cuenta", "cuentas"], ["Oportunidades", S.D.oportunidades, "oportunidad", "oportunidades"], ["Contratos", S.D.contratos, "contrato", "contratos"],
      ["Actividades", S.D.actividades, "actividad", "actividades"], ["Contactos", S.D.contactos || [], "contacto", "contactos"]].map(([l, L, s, p]) => [l, L.filter(x => x.campos?.CompletarDatos === true).length, s, p]).filter(([, n]) => n);
    const n = grupos.reduce((t, [, k]) => t + k, 0);
    if (!n) return null;
    return h("div", { class: "aviso-completar", id: "avisoCompletar", role: "note", dataset: { n } },
      h("p", {}, h("b", {}, `${Fm.plural(n, "registro por completar", "registros por completar")}`), ` (${Fm.listaY(grupos.map(([, k, s, p]) => Fm.plural(k, s, p)))}): vinieron del libro con datos incompletos. Al editarlos se piden los datos que faltan.`),
      h("div", { class: "aviso-acciones" }, grupos.map(([l, k]) => h("button", { type: "button", class: "btn", dataset: { lista: l }, onclick: () => ctx.verPorCompletar(l) }, `Ver ${l.toLowerCase()} por completar (${Fm.numero(k)})`))));
  }

  function vista(F) {
    destruir();
    const v = $("#v-tablero");
    const oscuro = ctx.temaOscuro();
    const marino = oscuro ? COLORES.marinoOscuro : COLORES.marino;
    // Datos de cada gráfica, con las mismas funciones del modelo
    const etapas = S.D.etapas.map(e => e.Etapa);
    const porEtapa = etapas.map(e => { const L = F.oportunidades.filter(o => o.etapa === e); return { e, L, n: L.length, anual: M.suma(L, "anualizado") }; });
    const sem = M.SEMAFOROS.map(s => { const L = F.oportunidades.filter(o => o.semaforo.estado === s); return { s, L, n: L.length }; });
    const cartera = M.carteraPorCuenta(F).slice(0, 10);
    const conc = M.concentracion(F, 5);
    const ren = M.renovacionesPorMes(F.contratos, S.corte, 12);
    const actividad = M.actividadPorResponsable(F.actividades, S.corte, 30);
    const vencidos = M.vencidosPorResponsable(F.oportunidades, S.corte);
    const proximos = F.oportunidades.filter(x => x.abierta && x.campos.FechaProximoPaso).sort((a, b) => String(a.campos.FechaProximoPaso).localeCompare(String(b.campos.FechaProximoPaso))).slice(0, 5);
    const etiquetaMes = b => `${MESES[b.mes].slice(0, 1).toUpperCase()}${MESES[b.mes].slice(1)} de ${b.anio}`;
    // Nombres largos en dos renglones (sin puntos suspensivos): la gráfica no corta ningún nombre
    const partir = (s, max = 22) => {
      s = String(s || "");
      if (s.length <= max) return s;
      const p = s.split(" ");
      let a = "";
      while (p.length && (a + " " + p[0]).trim().length <= max) a = (a + " " + p.shift()).trim();
      if (!a) a = p.shift();
      return [a, p.join(" ")];
    };
    const eje = { labels: { maxWidth: 180, style: { fontSize: "12px" } } };
    // Alto de cada barra: 32 píxeles, o 46 si algún nombre va en dos renglones
    // Ejes de conteo: sólo números enteros (con una oportunidad no aparecen 0.2, 0.4…)
    const ticks = ns => { const m = Math.max(0, ...ns); return m <= 6 ? Math.max(1, m) : undefined; };
    const entero = v => (Number.isInteger(Number(v)) ? Fm.numero(Number(v)) : "");
    const altoBarra = nombres => (nombres.some(n => Array.isArray(partir(n))) ? 46 : 34);

    // Lo que hace cada barra o sector; lo usan la gráfica (clic) y su tabla de datos (teclado)
    const acc = {
      embudo: i => ctx.alternarFiltro("etapa", porEtapa[i].e),
      semaforo: i => ctx.abrirLista(`Semáforo: ${sem[i].s}`, `Al ${Fm.fechaDeDia(S.corte)}, con los filtros aplicados`, sem[i].L),
      cartera: i => { const cu = S.D.cuentas.find(x => x.nombre === cartera[i].cuenta); if (cu) ctx.abrirCuenta(cu.id); },
      concentracion: i => { const p = conc.partes[i]; const cu = S.D.cuentas.find(x => x.nombre === p.cuenta); if (cu) ctx.abrirCuenta(cu.id); else ctx.abrirCifra("anualizada"); },
      renovaciones: i => { const b = ren[i]; ctx.abrirLista(`Vencen en ${etiquetaMes(b).toLowerCase()}`, "Contratos activos, con los filtros aplicados", b.contratos, "anualizado"); },
      vencidos: i => ctx.abrirLista(`Próximos pasos vencidos de ${vencidos[i].responsable}`, "Oportunidades abiertas con la fecha del próximo paso antes de hoy", vencidos[i].oportunidades),
      actividad: i => ctx.alternarFiltro("responsable", actividad[i].responsable)
    };
    // Sumas por etapa y por mes: sin decimales; montos por cliente: un decimal fijo (regla por tipo, N4)
    const cEmb = x => Fm.milesEnteros(x.anual), cMes = x => Fm.milesElemento(x.mensual), cUna = x => Fm.milesElemento(x.unaVez), cAn = x => Fm.milesElemento(x.anual), cConc = x => Fm.milesElemento(x.anual), cRen = x => Fm.milesEnteros(x.anual);

    const g = {};
    for (const k of ["embudo", "semaforo", "cartera", "concentracion", "renovaciones", "vencidos", "actividad"]) g[k] = h("div", { class: "grafica", id: `g-${k}`, role: "img" });
    g.embudo.setAttribute("aria-label", `Embudo por etapa: ${porEtapa.map(x => `${x.e} ${x.n}`).join(", ")}`);
    g.semaforo.setAttribute("aria-label", `Semáforo: ${sem.map(x => `${x.s} ${x.n}`).join(", ")}`);
    g.cartera.setAttribute("aria-label", "Cartera anualizada por cliente");
    g.concentracion.setAttribute("aria-label", "Concentración de la cartera anualizada");
    g.renovaciones.setAttribute("aria-label", "Vencimientos de contratos por mes");
    g.vencidos.setAttribute("aria-label", "Próximos pasos vencidos por responsable");
    g.actividad.setAttribute("aria-label", "Actividades de los últimos 30 días por responsable");

    const reglas = M.reglasSemaforo(S.D.umbrales);
    vaciar(v, h("h2", { class: "sr-only", id: "t-tablero" }, "Tablero general"),
      h("p", { class: "leyenda", id: "horaLectura" }, `Datos leídos a las ${Fm.hora(new Date(S.crudo.leidoEn))} del ${Fm.fechaDeDia(S.corte)}. `, "Pulsa una cifra para ver los elementos que la forman; pulsa una barra para filtrar o ver el detalle. Con el teclado, abre «Ver los datos de la gráfica» y elige un renglón."),
      avisoCompletar(),
      h("div", { class: "kpis", id: "kpis" }, cifras(F)),
      h("div", { class: "rejilla rejilla-primera" }, meta.tarjeta(F, "c7"), resumen(F)),
      h("div", { class: "rejilla" },
        tarjeta("c7", "t-embudo", "Embudo por etapa", "Oportunidades por etapa; pulsa una barra para filtrar todo el tablero", g.embudo,
          tablaDatos("d-embudo", ["Etapa", "Oportunidades", "Honorario anualizado (miles de dólares)"], porEtapa.map(x => [x.e, Fm.numero(x.n), cEmb(x)]), acc.embudo, "filtrar todo el tablero por esta etapa")),
        pipelineGrupos(F),
        tarjeta("c4", "t-semaforo", "Semáforo de seguimiento", `${reglas.Resumen} Pulsa un estado para ver sus oportunidades.`, g.semaforo,
          tablaDatos("d-semaforo", ["Estado", "Oportunidades"], sem.map(x => [x.s, Fm.numero(x.n)]), acc.semaforo, "ver sus oportunidades"),
          h("details", { class: "datos-grafica ayuda-semaforo", id: "ayudaSemaforo" }, h("summary", {}, "Cómo se calcula el semáforo"),
            h("ul", { class: "reglas" }, ["Verde", "Amarillo", "Rojo", "Cerrado", "Seguimiento", "ProximoPaso"].map(k => h("li", {}, reglas[k]))))),
        tarjeta("c8", "t-cartera", "Ingreso recurrente y cartera por cliente", "Miles de dólares al año de los contratos activos: recurrente (mensual por 12) y de una sola vez o porcentaje; los 10 clientes mayores", g.cartera,
          tablaDatos("d-cartera", ["Cliente", "Recurrente (miles al mes)", "Una sola vez o porcentaje (miles)", "Cartera anualizada (miles)"], cartera.map(x => [x.cuenta, cMes(x), cUna(x), cAn(x)]), acc.cartera, "ver la cuenta")),
        tarjeta("c4", "t-concentracion", "Concentración de la cartera", `Participación de los cinco clientes mayores en ${Fm.milesEnteros(conc.total)} miles de dólares al año`, g.concentracion,
          tablaDatos("d-concentracion", ["Cliente", "Participación", "Miles de dólares al año"], conc.partes.map(x => [x.cuenta, Fm.porcentajeFijo(x.participacion), cConc(x)]), acc.concentracion, "ver la cuenta")),
        tarjeta("c8", "t-renovaciones", "Renovaciones en los próximos 12 meses", "Cartera anualizada que vence cada mes; pulsa un mes para ver sus contratos", g.renovaciones,
          tablaDatos("d-renovaciones", ["Mes", "Contratos", "Miles de dólares al año"], ren.map(b => [etiquetaMes(b), Fm.numero(b.n), cRen(b)]), acc.renovaciones, "ver los contratos que vencen")),
        tarjeta("c6", "t-vencidos", "Próximos pasos vencidos por responsable", "Oportunidades abiertas con la fecha del próximo paso antes de hoy", g.vencidos,
          tablaDatos("d-vencidos", ["Responsable", "Vencidos"], vencidos.map(x => [x.responsable, Fm.numero(x.n)]), acc.vencidos, "ver sus próximos pasos vencidos")),
        tarjeta("c6", "t-actividad", "Actividad por responsable", "Reuniones, llamadas y correos de los últimos 30 días; pulsa una barra para filtrar", g.actividad,
          tablaDatos("d-actividad", ["Responsable", "Actividades"], actividad.map(x => [x.responsable, Fm.numero(x.n)]), acc.actividad, "filtrar todo el tablero por este responsable")),
        tarjeta("c12", "t-proximos", "Próximos pasos", ["Los cinco con fecha más antigua; los vencidos van primero", h("p", { class: "nota-filtro" }, "Lo que va entre comillas es texto capturado y se muestra tal cual.")],
          h("div", { class: "agenda", id: "r-agenda" }, proximos.length ? proximos.map(x => h("button", { type: "button", class: "ag", dataset: { id: x.id }, onclick: () => ctx.abrirOportunidad(x.id) },
            h("span", { class: "ad" }, Fm.fecha(x.campos.FechaProximoPaso)), h("span", { class: "am" }, h("b", {}, x.cuenta?.nombre || ""), capturado(x.campos.ProximoPaso || ""), h("span", {}, `${x.responsable || M.VACIOS.responsable} · ${x.etapa}`)), h("span", {}, insigniaSeguimiento(x)))) : h("p", { class: "muted" }, "Sin próximos pasos con fecha.")),
          h("div", { class: "tarjeta-pie" }, h("button", { type: "button", class: "lnk", onclick: () => ctx.irA("renovaciones") }, "Ver todos en Renovaciones y alertas")))));

    // Gráficas
    const altura = Math.max(260, porEtapa.length * 34 + 40);
    pintar(g.embudo, {
      chart: { type: "bar", height: altura, events: { dataPointSelection: (e, c, o) => acc.embudo(o.dataPointIndex) } },
      series: [{ name: "Oportunidades", data: porEtapa.map(x => x.n) }],
      xaxis: { categories: etapas.map(e => partir(e)), tickAmount: ticks(porEtapa.map(x => x.n)), labels: { formatter: entero } }, yaxis: eje,
      plotOptions: { bar: { horizontal: true, borderRadius: 4, barHeight: "68%", distributed: false, dataLabels: { position: "center" } } },
      // Una etapa sin oportunidades no lleva «0» encima de una barra vacía: el eje y la tabla ya lo dicen
      colors: [COLORES.violeta], dataLabels: { enabled: true, style: { colors: ["#fff"], fontWeight: 600 }, formatter: v => (v ? Fm.numero(v) : "") },
      tooltip: { x: { formatter: (v, o) => porEtapa[o.dataPointIndex].e }, y: { formatter: (v, o) => `${Fm.plural(v, "oportunidad", "oportunidades")} · ${Fm.milesEnteros(porEtapa[o.dataPointIndex].anual)} miles de dólares al año` } }
    });
    pintar(g.semaforo, {
      chart: { type: "donut", height: 300, events: { dataPointSelection: (e, c, o) => acc.semaforo(o.dataPointIndex) } },
      series: sem.map(x => x.n), labels: sem.map(x => x.s), colors: [COLORES.peligro, COLORES.ambar, COLORES.verde, COLORES.gris],
      dataLabels: { enabled: true, dropShadow: { enabled: false }, style: { colors: ["#fff", TEXTO_OSCURO, "#fff", "#fff"], fontWeight: 600 }, formatter: (v, o) => Fm.numero(o.w.config.series[o.seriesIndex]) },
      plotOptions: { pie: { donut: { size: "62%", labels: { show: true, total: { show: true, label: "Oportunidades", formatter: () => Fm.numero(F.oportunidades.length) } } } } }
    });
    pintar(g.cartera, {
      chart: { type: "bar", stacked: true, height: Math.max(260, cartera.length * altoBarra(cartera.map(x => x.cuenta)) + 60), events: { dataPointSelection: (e, c, o) => acc.cartera(o.dataPointIndex) } },
      series: [{ name: "Recurrente (mensual por 12)", data: cartera.map(x => +(x.mensual * 12 / 1000).toFixed(1)) }, { name: "De una sola vez o porcentaje", data: cartera.map(x => +(x.unaVez / 1000).toFixed(1)) }],
      xaxis: { categories: cartera.map(x => partir(x.cuenta)), labels: { formatter: v => Fm.numero(Number(v)) } }, yaxis: eje,
      plotOptions: { bar: { horizontal: true, borderRadius: 3, barHeight: "62%", dataLabels: { total: { enabled: true, formatter: v => Fm.milesEnteros(v * 1000), style: { fontWeight: 600, color: oscuro ? "#C9CED8" : "#4A5160" } } } } },
      colors: [COLORES.violeta, marino], dataLabels: { enabled: false },
      tooltip: { x: { formatter: (v, o) => cartera[o.dataPointIndex].cuenta }, y: { formatter: v => `${Fm.milesElemento(v * 1000)} miles de dólares al año` } }
    });
    pintar(g.concentracion, {
      chart: { type: "donut", height: 420, events: { dataPointSelection: (e, c, o) => acc.concentracion(o.dataPointIndex) } },
      series: conc.partes.map(x => +(x.anual / 1000).toFixed(1)), labels: conc.partes.map(x => x.cuenta),
      colors: [COLORES.violeta, marino, COLORES.lila, COLORES.pizarra, COLORES.pizarraClara, COLORES.gris],
      dataLabels: { enabled: false },
      plotOptions: { pie: { donut: { size: "60%", labels: { show: true, name: { fontSize: "12px", offsetY: -4 }, value: { fontSize: "20px", offsetY: 4 }, total: { show: true, label: "Miles al año", formatter: () => Fm.milesEnteros(conc.total) } } } } },
      legend: { position: "bottom", fontSize: "12px", formatter: (nombre, o) => `${nombre}: ${Fm.porcentajeFijo(conc.partes[o.seriesIndex].participacion)}` },
      tooltip: { y: { formatter: (v, o) => `${Fm.porcentajeFijo(conc.partes[o.seriesIndex].participacion)} · ${Fm.milesElemento(conc.partes[o.seriesIndex].anual)} miles de dólares al año` } }
    });
    // Con menos de 900 píxeles los doce meses no caben como columnas: se dibujan como barras horizontales
    const angosto = g.renovaciones.clientWidth > 0 && g.renovaciones.clientWidth < 900;
    const textoRen = oscuro ? "#C9CED8" : "#4A5160";
    pintar(g.renovaciones, {
      chart: { type: "bar", height: angosto ? ren.length * 30 + 60 : 280, events: { dataPointSelection: (e, c, o) => acc.renovaciones(o.dataPointIndex) } },
      series: [{ name: "Cartera que vence", data: ren.map(b => +(b.anual / 1000).toFixed(1)) }],
      xaxis: angosto
        ? { categories: ren.map(b => `${MESES[b.mes]} ${b.anio}`), labels: { formatter: v => (isFinite(Number(v)) ? Fm.numero(Number(v)) : v) } }
        : { categories: ren.map(b => [MESES[b.mes], String(b.anio)]), labels: { rotate: 0, hideOverlappingLabels: false, style: { fontSize: "12px" } } },
      yaxis: angosto ? eje : { labels: { formatter: v => Fm.numero(v) } },
      plotOptions: { bar: { horizontal: angosto, borderRadius: 4, columnWidth: "60%", barHeight: "60%", dataLabels: { position: "top" } } },
      colors: [marino], dataLabels: { enabled: true, offsetY: angosto ? -5 : -18, offsetX: angosto ? 26 : 0, style: { colors: [textoRen], fontWeight: 600 }, formatter: (v, o) => (ren[o.dataPointIndex].n ? Fm.milesEnteros(ren[o.dataPointIndex].anual) : "") },
      tooltip: { x: { formatter: (v, o) => etiquetaMes(ren[o.dataPointIndex]) }, y: { formatter: (v, o) => `${Fm.plural(ren[o.dataPointIndex].n, "contrato", "contratos")} · ${Fm.milesEnteros(ren[o.dataPointIndex].anual)} miles de dólares al año` } }
    });
    pintar(g.vencidos, {
      chart: { type: "bar", height: Math.max(220, vencidos.length * altoBarra(vencidos.map(x => x.responsable)) + 60), events: { dataPointSelection: (e, c, o) => acc.vencidos(o.dataPointIndex) } },
      series: [{ name: "Vencidos", data: vencidos.map(x => x.n) }], xaxis: { categories: vencidos.map(x => partir(x.responsable)), tickAmount: ticks(vencidos.map(x => x.n)), labels: { formatter: entero } }, yaxis: eje,
      plotOptions: { bar: { horizontal: true, borderRadius: 4, barHeight: "60%" } }, colors: [marino], tooltip: { x: { formatter: (v, o) => vencidos[o.dataPointIndex].responsable } },
      dataLabels: { enabled: true, style: { colors: [oscuro ? TEXTO_OSCURO : "#fff"], fontWeight: 600 }, formatter: v => Fm.numero(v) }, noData: { text: "Ningún próximo paso vencido" }
    });
    pintar(g.actividad, {
      chart: { type: "bar", height: Math.max(220, actividad.length * altoBarra(actividad.map(x => x.responsable)) + 60), events: { dataPointSelection: (e, c, o) => acc.actividad(o.dataPointIndex) } },
      series: [{ name: "Actividades", data: actividad.map(x => x.n) }], xaxis: { categories: actividad.map(x => partir(x.responsable)), tickAmount: ticks(actividad.map(x => x.n)), labels: { formatter: entero } }, yaxis: eje,
      plotOptions: { bar: { horizontal: true, borderRadius: 4, barHeight: "60%" } }, colors: [COLORES.violeta], tooltip: { x: { formatter: (v, o) => actividad[o.dataPointIndex].responsable } },
      dataLabels: { enabled: true, style: { colors: ["#fff"], fontWeight: 600 }, formatter: v => Fm.numero(v) }, noData: { text: "Sin actividades en los últimos 30 días" }
    });
    document.body.dataset.graficas = String(graficas.length);
  }

  return { vista };
}
