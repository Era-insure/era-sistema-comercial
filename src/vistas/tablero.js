// Tablero general: las seis cifras (cada una abre cómo se forma) y gráficas de ApexCharts 4.7.0
// (vendor/apexcharts, licencia MIT) para la gestión: embudo por etapa, semáforo, cartera por
// cliente, concentración, renovaciones en el tiempo, próximos pasos vencidos y actividad por
// responsable. Los filtros afectan todas las gráficas; un clic en una barra filtra o abre el
// detalle. Cada gráfica trae su tabla de datos (accesible y comprobable por la prueba).
import { h, vaciar, repintar, $, $$, ampliarGrafica, icono, insignia } from "../dom.js";
import { crearMeta } from "./meta.js";

// Las series van en los colores de la marca; rojo, amarillo, verde y gris son sólo del semáforo. ApexCharts no lee variables de la hoja de
// estilos: son los mismos valores de ui/sistema.css. La dona de concentración lleva los suyos en orden: dos vecinos nunca se confunden
const PALETA = {
  claro: { principal: "#4B22F3", segunda: "#140D56", tinta: "#4A4580", cuadricula: "#EBE8F8", dona: ["#4B22F3", "#A99FFF", "#140D56", "#6556FD", "#BDB8DA", "#6B6790"] },
  oscuro: { principal: "#6556FD", segunda: "#D3CCFF", tinta: "#BDB8DA", cuadricula: "#2B2645", dona: ["#6556FD", "#A99FFF", "#F3F2FB", "#8F84FF", "#D3CCFF", "#6B6790"] }
};
const SEMAFORO = { rojo: "#C50F1F", amarillo: "#E8B200", verde: "#2B7F3C", gris: "#6B6790", sobreAmarillo: "#140D56" };
const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

export function crearTablero(ctx) {
  const { S, M, Fm } = ctx;
  const meta = crearMeta(ctx);
  let graficas = [];
  const destruir = () => { for (const g of graficas) { try { g.destroy(); } catch { /* ya destruida */ } } graficas = []; };

  function base(oscuro, extra = {}) {
    const color = PALETA[oscuro ? "oscuro" : "claro"];
    return {
      chart: { fontFamily: fuente, foreColor: color.tinta, background: "transparent", toolbar: { show: false }, animations: { enabled: false }, parentHeightOffset: 0, zoom: { enabled: false }, ...extra.chart },
      theme: { mode: oscuro ? "dark" : "light" },
      grid: { borderColor: color.cuadricula, strokeDashArray: 0 },
      tooltip: { theme: oscuro ? "dark" : "light" },
      // La leyenda no cambia el dibujo: sin una serie, o con el centro de la dona en un solo sector, los totales dejan de cuadrar con la
      // tabla. En las donas abre la ficha del sector, con «legendClick» (revisión de código del 21 de diciembre de 2026, R5)
      legend: { position: "bottom", fontSize: "12px", markers: { strokeWidth: 0 }, onItemClick: { toggleDataSeries: false } },
      // N13: barras y sectores con opacidad 1, para que la etiqueta blanca quede sobre el color de marca (4.85 a 1)
      fill: { opacity: 1 },
      states: { hover: { filter: { type: "none" } }, active: { filter: { type: "none" } } }
    };
  }
  const unir = (a, b) => { const r = { ...a }; for (const [k, v] of Object.entries(b)) r[k] = v && typeof v === "object" && !Array.isArray(v) && a[k] && typeof a[k] === "object" ? unir(a[k], v) : v; return r; };
  // Se leen una sola vez por repintado: cada lectura obliga al navegador a recalcular los estilos de la página
  // superficie: el color de la tarjeta, que es el contorno de los sectores de las donas (en oscuro ApexCharts lo ponía blanco)
  let fuente = "", superficie = "";
  // Barras de 14 píxeles, sin importar cuántos renglones haya: el dibujo mide el alto de la gráfica menos 30
  const grosor = (n, alto) => `${Math.min(60, Math.round(1400 * n / (alto - 30)))}%`;
  // Barras horizontales con su número escrito al final: el eje y la cuadrícula repetirían lo mismo, así que no se dibujan. La
  // orilla derecha guarda lugar para el número de la barra más larga
  const SIN_EJE = { labels: { show: false }, axisBorder: { show: false }, axisTicks: { show: false } };
  const LIMPIA = { show: false, padding: { top: -18, bottom: -8, left: 4, right: 44 } };
  const alFinal = tinta => ({ enabled: true, textAnchor: "start", offsetX: 8, style: { colors: [tinta], fontWeight: 600, fontSize: "13px" } });
  // ApexCharts pega al eje, encima de su barra, la etiqueta que es más ancha que la barra: todas van a 8 píxeles de su final (CM-11)
  const separarEtiquetas = cont => { const textos = $$("text.apexcharts-datalabel", cont); $$("path.apexcharts-bar-area", cont).forEach((b, i) => textos[i]?.setAttribute("x", Number(b.getAttribute("cx")) + 8)); };
  // En las columnas ApexCharts pone el cuadro emergente encima de la mitad de la columna que se señala: se aparta a su lado, a 8 píxeles
  const apartarCuadro = (e, grafica, o) => requestAnimationFrame(() => {
    const cuadro = $(".apexcharts-tooltip", grafica.el), barra = $(`path.apexcharts-bar-area[j="${o.dataPointIndex}"]`, grafica.el);
    if (!cuadro || !barra) return;
    cuadro.style.marginLeft = "0px";
    const c = cuadro.getBoundingClientRect(), b = barra.getBoundingClientRect();
    if (c.right > b.left - 8 && c.left < b.right + 8) cuadro.style.marginLeft = `${c.left + c.right > b.left + b.right ? b.right + 8 - c.left : b.left - 8 - c.right}px`;
  });
  // Dibujar las siete gráficas ocupa casi todo el tiempo de un filtro y al filtrar casi nunca se ven todas. Cada una aparta su alto y se
  // dibuja cuando la página ya está colocada (la llama render): en ese momento, las que se ven; las demás, una por una, sin detener la página
  let pendientes = [], turno = 0;
  function pintar(cont, opciones, tipo, alDibujar) {
    if (typeof window.ApexCharts !== "function") { vaciar(cont, h("p", { class: "muted" }, "No se cargó la biblioteca de gráficas; los datos están en la tabla de abajo.")); return; }
    cont.style.minHeight = `${opciones.chart.height}px`;
    pendientes.push([cont, () => crear(cont, opciones, tipo, alDibujar)]);
  }
  function dibujar() {
    const mio = ++turno, cola = pendientes;
    pendientes = [];
    // Primero se mide todo y después se dibuja: así una gráfica no obliga a recalcular la página para la siguiente
    const seVe = cola.map(([cont]) => { const r = cont.getBoundingClientRect(); return r.bottom > -300 && r.top < innerHeight + 300; });
    cola.forEach(([, crearla], i) => { if (seVe[i]) crearla(); });
    const resto = cola.filter((x, i) => !seVe[i]);
    const seguir = () => {
      if (mio !== turno || S.vista !== "tablero") return;
      if (!resto.length) { document.body.dataset.graficas = String(graficas.length); return; }
      resto.shift()[1]();
      setTimeout(seguir);
    };
    if (resto.length) setTimeout(seguir); else seguir();
  }
  // tipo: cómo responde cada marca al cursor y al foco («fila», «columna» o «sector»); se vuelve a marcar cada vez que se redibuja
  function crear(cont, opciones, tipo, alDibujar) {
    const marcar = () => { ampliarGrafica(cont, tipo); alDibujar?.(cont); };
    const g = new window.ApexCharts(cont, unir(unir(base(ctx.temaOscuro()), opciones), { chart: { events: { mounted: marcar, updated: marcar } } }));
    // En pantallas angostas ApexCharts achica el lienzo de las donas pero deja la leyenda donde iba: sobresale de la gráfica
    // y se encima con «Ver los datos de la gráfica». Se reserva abajo lo que sobresalga (recorrido local, 390 píxeles)
    Promise.resolve(g.render()).then(() => {
      const lienzo = cont.querySelector(".apexcharts-canvas"), leyenda = cont.querySelector(".apexcharts-legend");
      if (!lienzo || !leyenda) return;
      const sobra = leyenda.getBoundingClientRect().bottom - lienzo.getBoundingClientRect().bottom;
      cont.style.paddingBottom = sobra > 0.5 ? `${Math.ceil(sobra) + 4}px` : "";
    }).catch(() => { /* la gráfica se destruyó antes de terminar de dibujarse */ });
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
    const conMonto = M.conMonto(ab, "ponderado");
    const fila = [
      ["activos", "Contratos activos", Fm.numero(c.activos.valor), "contratos", Fm.plural(new Set(act.map(x => x.campos.Cuenta)).size, "cuenta", "cuentas")],
      ["recurrente", "Ingreso recurrente mensual", Fm.milesEnteros(rec), "miles de dólares al mes", Fm.plural(c.recurrente.elementos.length, "contrato", "contratos")],
      ["unavez", "De una sola vez o porcentaje", Fm.milesEnteros(una), "miles de dólares", Fm.plural(c.unavez.elementos.length, "contrato", "contratos")],
      ["anualizada", "Cartera anualizada", Fm.milesEnteros(anual), "miles de dólares al año", act.length ? Fm.porDoceMas(rec, una) : "Sin contratos activos en esta selección"],
      ["abiertas", "Oportunidades abiertas", Fm.numero(c.abiertas.valor), "oportunidades", `${Fm.numero(conMonto)} con monto y ${Fm.numero(ab.length - conMonto)} sin monto`],
      // Mismo criterio que su detalle: las oportunidades abiertas, y de ellas cuántas tienen monto (las que suman)
      ["ponderado", "Pipeline ponderado", Fm.milesEnteros(c.ponderado.valor), "miles de dólares", `${Fm.plural(c.ponderado.elementos.length, "oportunidad abierta", "oportunidades abiertas")}, ${Fm.numero(conMonto)} con monto`]
    ];
    return fila.map(([k, l, val, u, d]) => {
      const hijos = [h("span", { class: "lbl" }, l), h("span", { class: "val", dataset: { valor: c[k].valor } }, sinDatos ? "—" : val), h("span", { class: "unit" }, u), sinDatos ? null : h("span", { class: "det" }, d)];
      return sinDatos ? h("div", { class: "kpi kpi-fija", dataset: { kpi: k } }, ...hijos)
        : h("button", { type: "button", class: "kpi", dataset: { kpi: k, valor: c[k].valor }, "aria-label": `${l}: ${val} ${u}. Ver los elementos que forman la cifra.`, onclick: e => { for (const b of document.querySelectorAll("#kpis .kpi")) b.classList.toggle("activa", b === e.currentTarget); ctx.abrirCifra(k); } }, icono("flecha", "flecha"), ...hijos);
    });
  }

  // Número que abre su detalle (panel con los mismos elementos y el mismo total); un cero no abre nada
  const numero = (texto, nombre, abrir, n = 1) => (n && texto !== "0" ? h("button", { type: "button", class: "num-link", "aria-label": `${nombre}: ${texto}. Ver los elementos.`, onclick: abrir }, texto) : h("span", { class: "num-cero" }, texto));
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
        h("p", { class: "sub" }, "Miles de dólares. Clientes actuales son las cuentas con relación «Cliente»."))),
      h("div", { class: "tbl-wrap" }, h("table", { class: "tabla-compacta", id: "pipelineGrupos" },
        h("thead", {}, h("tr", {}, h("th", {}, "Tipo de cliente"), h("th", { class: "r" }, "Abiertas"), h("th", { class: "r" }, "Ponderado"))),
        h("tbody", {}, G.map(g => h("tr", { dataset: { tipoCliente: g.k, n: g.n, ponderado: g.ponderado } }, h("td", {}, g.t),
          h("td", { class: "r" }, numero(Fm.numero(g.n), `Oportunidades abiertas de ${g.t.toLowerCase()}`, abrir(g, "anualizado"), g.n)),
          h("td", { class: "r" }, numero(Fm.milesEnteros(g.ponderado), `Pipeline ponderado de ${g.t.toLowerCase()}`, abrir(g, "ponderado"), g.n))))),
        h("tfoot", {}, h("tr", { dataset: { tipoCliente: "total", n: c.abiertas.valor, ponderado: c.ponderado.valor } }, h("td", {}, "Total"),
          h("td", { class: "r" }, numero(Fm.numero(c.abiertas.valor), "Oportunidades abiertas", () => ctx.abrirCifra("abiertas"), c.abiertas.valor)),
          h("td", { class: "r" }, numero(Fm.milesEnteros(c.ponderado.valor), "Pipeline ponderado", () => ctx.abrirCifra("ponderado"), c.abiertas.valor)))))),
      Fm.sumaRedonda(G.map(g => g.ponderado), c.ponderado.valor) ? null : h("p", { class: "nota-filtro" }, Fm.NOTA_REDONDEO),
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
    return h("section", { class: "tarjeta-sc c8", id: "t-resumen", "aria-labelledby": "t-resumen-t" },
      h("div", { class: "tarjeta-cab" }, h("div", {}, h("h3", { id: "t-resumen-t" }, "Resumen del seguimiento comercial"),
        h("p", { class: "sub" }, "Pulsa un número para ver sus elementos."))),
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
      h("p", {}, h("b", {}, `${Fm.plural(n, "registro por completar", "registros por completar")}`), n === 1 ? ": vino del libro con datos incompletos." : ": vinieron del libro con datos incompletos."),
      h("div", { class: "aviso-acciones" }, grupos.map(([l, k, s, p]) => h("button", { type: "button", class: "btn", dataset: { lista: l }, "aria-label": `Ver ${Fm.plural(k, s, p)} por completar`, onclick: () => ctx.verPorCompletar(l) }, `Ver ${Fm.plural(k, s, p)}`))));
  }

  const seccion = t => h("h2", { class: "seccion" }, t);
  function vista(F) {
    destruir();
    pendientes = [];
    delete document.body.dataset.graficas;
    const v = $("#v-tablero");
    const oscuro = ctx.temaOscuro();
    const color = PALETA[oscuro ? "oscuro" : "claro"];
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
    const altoBarra = nombres => (nombres.some(n => Array.isArray(partir(n))) ? 46 : 34);

    // Lo que hace cada barra o sector; lo usan la gráfica (clic) y su tabla de datos (teclado)
    const acc = {
      embudo: i => ctx.alternarFiltro("etapa", porEtapa[i].e, "t-embudo"),
      semaforo: i => ctx.abrirLista(`Semáforo: ${sem[i].s}`, `Al ${Fm.fechaDeDia(S.corte)}, con los filtros aplicados`, sem[i].L),
      cartera: i => { const cu = S.D.cuentas.find(x => x.nombre === cartera[i].cuenta); if (cu) ctx.abrirCuenta(cu.id); },
      concentracion: i => { const p = conc.partes[i]; const cu = S.D.cuentas.find(x => x.nombre === p.cuenta); if (cu) ctx.abrirCuenta(cu.id); else ctx.abrirCifra("anualizada"); },
      renovaciones: i => { const b = ren[i]; ctx.abrirLista(`Vencen en ${etiquetaMes(b).toLowerCase()}`, "Contratos activos, con los filtros aplicados", b.contratos, "anualizado"); },
      vencidos: i => ctx.abrirLista(`Próximos pasos vencidos de ${vencidos[i].responsable}`, "Oportunidades abiertas con la fecha del próximo paso antes de hoy", vencidos[i].oportunidades),
      actividad: i => ctx.alternarFiltro("responsable", actividad[i].responsable, "t-actividad")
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
    repintar(v, h("h2", { class: "sr-only", id: "t-tablero" }, "Tablero general"),
      h("p", { class: "leyenda", id: "horaLectura" }, `Cifras al ${Fm.fechaDeDia(S.corte)}. `, "Pulsa una cifra o una barra para ver lo que la forma."),
      // La meta es lo primero y lo único con fondo de color; las seis cifras y lo pendiente de captura van enseguida
      meta.tarjeta(F),
      h("div", { class: "kpis", id: "kpis" }, cifras(F)),
      avisoCompletar(),
      h("div", { class: "zona" }, seccion("Oportunidades"), h("div", { class: "rejilla" },
        tarjeta("c7", "t-embudo", "Embudo por etapa", ["Número de oportunidades; en gris, las cerradas. Pulsa una barra para filtrar el tablero."], g.embudo,
          tablaDatos("d-embudo", ["Etapa", "Oportunidades", "Honorario anualizado (miles de dólares)"], porEtapa.map(x => [x.e, Fm.numero(x.n), cEmb(x)]), acc.embudo, "filtrar todo el tablero por esta etapa")),
        pipelineGrupos(F)),
      seccion("Cartera"), h("div", { class: "rejilla" },
        tarjeta("c7", "t-cartera", "Ingreso recurrente y cartera por cliente", "Miles de dólares al año de los contratos activos; los 10 clientes mayores", g.cartera,
          tablaDatos("d-cartera", ["Cliente", "Recurrente (miles al mes)", "Una sola vez o porcentaje (miles)", "Cartera anualizada (miles)"], cartera.map(x => [x.cuenta, cMes(x), cUna(x), cAn(x)]), acc.cartera, "ver la cuenta")),
        tarjeta("c5", "t-concentracion", "Concentración de la cartera", "Participación de los cinco clientes mayores", g.concentracion,
          tablaDatos("d-concentracion", ["Cliente", "Participación", "Miles de dólares al año"], conc.partes.map(x => [x.cuenta, Fm.porcentajeFijo(x.participacion), cConc(x)]), acc.concentracion, "ver la cuenta")),
        tarjeta("c12", "t-renovaciones", "Renovaciones en los próximos 12 meses", "Cartera anualizada que vence cada mes, en miles de dólares", g.renovaciones,
          tablaDatos("d-renovaciones", ["Mes", "Contratos", "Miles de dólares al año"], ren.map(b => [etiquetaMes(b), Fm.numero(b.n), cRen(b)]), acc.renovaciones, "ver los contratos que vencen"))),
      seccion("Seguimiento"), h("div", { class: "rejilla" },
        tarjeta("c4", "t-semaforo", "Semáforo de seguimiento", reglas.Resumen, g.semaforo,
          tablaDatos("d-semaforo", ["Estado", "Oportunidades"], sem.map(x => [x.s, Fm.numero(x.n)]), acc.semaforo, "ver sus oportunidades"),
          h("details", { class: "datos-grafica ayuda-semaforo", id: "ayudaSemaforo" }, h("summary", {}, "Cómo se calcula el semáforo"),
            h("ul", { class: "reglas" }, ["Verde", "Amarillo", "Rojo", "Cerrado", "Seguimiento", "ProximoPaso"].map(k => h("li", {}, reglas[k]))))),
        resumen(F),
        tarjeta("c6", "t-vencidos", "Próximos pasos vencidos por responsable", "Oportunidades abiertas con fecha anterior a hoy", g.vencidos,
          tablaDatos("d-vencidos", ["Responsable", "Vencidos"], vencidos.map(x => [x.responsable, Fm.numero(x.n)]), acc.vencidos, "ver sus próximos pasos vencidos")),
        tarjeta("c6", "t-actividad", "Actividad por responsable", "Últimos 30 días. Pulsa una barra para filtrar el tablero.", g.actividad,
          tablaDatos("d-actividad", ["Responsable", "Actividades"], actividad.map(x => [x.responsable, Fm.numero(x.n)]), acc.actividad, "filtrar todo el tablero por este responsable")),
        tarjeta("c12", "t-proximos", "Próximos pasos", "Los cinco con fecha más antigua; los vencidos van primero. Lo que va entre comillas es texto capturado.",
          h("div", { class: "agenda", id: "r-agenda" }, proximos.length ? proximos.map(ctx.itemAgenda) : h("p", { class: "muted" }, "Sin próximos pasos con fecha.")),
          h("div", { class: "tarjeta-pie" }, h("button", { type: "button", class: "lnk", onclick: () => ctx.irA("renovaciones") }, "Ver todos en Renovaciones y alertas"))))));

    // Gráficas
    fuente = getComputedStyle(document.body).fontFamily; superficie = getComputedStyle($("#t-embudo")).backgroundColor;
    const altura = Math.max(200, porEtapa.length * 36 + 30);
    const alto = (nombres, minimo) => Math.max(minimo, nombres.length * altoBarra(nombres) + 30);
    const altoCartera = alto(cartera.map(x => x.cuenta), 200) + 30, altoVencidos = alto(vencidos.map(x => x.responsable), 130), altoActividad = alto(actividad.map(x => x.responsable), 130);
    // Las etapas cerradas van en el gris de «Cerrado» del semáforo: el morado es lo que sigue en juego
    const cerrada = new Set(S.D.etapas.filter(e => !e.EsAbierta).map(e => e.Etapa));
    const { tinta } = color; // texto de los totales y del centro de las donas, nunca del color del estado
    pintar(g.embudo, {
      chart: { type: "bar", height: altura, events: { dataPointSelection: (e, c, o) => acc.embudo(o.dataPointIndex) } },
      series: [{ name: "Oportunidades", data: porEtapa.map(x => x.n) }],
      xaxis: { categories: etapas.map(e => partir(e)), ...SIN_EJE }, yaxis: eje, grid: LIMPIA, legend: { show: false },
      plotOptions: { bar: { horizontal: true, borderRadius: 1, barHeight: grosor(porEtapa.length, altura), distributed: true, dataLabels: { position: "top" } } },
      // Una etapa sin oportunidades no lleva «0» junto a una barra vacía: la tabla ya lo dice
      colors: etapas.map(e => (cerrada.has(e) ? SEMAFORO.gris : color.principal)), dataLabels: { ...alFinal(tinta), formatter: v => (v ? Fm.numero(v) : "") },
      tooltip: { x: { formatter: (v, o) => porEtapa[o.dataPointIndex].e }, y: { formatter: (v, o) => `${Fm.plural(v, "oportunidad", "oportunidades")} · ${Fm.milesEnteros(porEtapa[o.dataPointIndex].anual)} miles de dólares al año` } }
    }, "fila", separarEtiquetas);
    pintar(g.semaforo, {
      stroke: { colors: [superficie] },
      chart: { type: "donut", height: 290, events: { dataPointSelection: (e, c, o) => acc.semaforo(o.dataPointIndex), legendClick: (c, i) => acc.semaforo(i) } },
      series: sem.map(x => x.n), labels: sem.map(x => x.s), colors: [SEMAFORO.rojo, SEMAFORO.amarillo, SEMAFORO.verde, SEMAFORO.gris],
      dataLabels: { enabled: true, dropShadow: { enabled: false }, style: { colors: ["#fff", SEMAFORO.sobreAmarillo, "#fff", "#fff"], fontWeight: 600 }, formatter: (v, o) => Fm.numero(o.w.config.series[o.seriesIndex]) },
      plotOptions: { pie: { donut: { size: "72%", labels: { show: true, name: { fontSize: "13px", offsetY: 20, color: tinta }, value: { fontSize: "30px", fontWeight: 600, offsetY: -14, formatter: v => Fm.numero(Number(v)) }, total: { show: true, label: "Oportunidades", color: tinta, formatter: () => Fm.numero(F.oportunidades.length) } } } } }
    }, "sector");
    pintar(g.cartera, {
      chart: { type: "bar", stacked: true, height: altoCartera, events: { dataPointSelection: (e, c, o) => acc.cartera(o.dataPointIndex) } },
      series: [{ name: "Recurrente (mensual por 12)", data: cartera.map(x => +(x.mensual * 12 / 1000).toFixed(1)) }, { name: "De una sola vez o porcentaje", data: cartera.map(x => +(x.unaVez / 1000).toFixed(1)) }],
      xaxis: { categories: cartera.map(x => partir(x.cuenta)), ...SIN_EJE }, yaxis: eje,
      plotOptions: { bar: { horizontal: true, borderRadius: 1, barHeight: grosor(cartera.length, altoCartera), dataLabels: { total: { enabled: true, offsetX: 6, formatter: v => Fm.milesEnteros(v * 1000), style: { fontWeight: 600, fontSize: "13px", color: tinta } } } } },
      colors: [color.principal, color.segunda], dataLabels: { enabled: false },
      // El total va a la derecha de la barra más larga: con margen para que no se corte en pantallas angostas
      grid: LIMPIA, legend: { position: "top", horizontalAlign: "left", offsetX: -34 },
      tooltip: { x: { formatter: (v, o) => cartera[o.dataPointIndex].cuenta }, y: { formatter: v => `${Fm.milesElemento(v * 1000)} miles de dólares al año` } }
    }, "fila");
    pintar(g.concentracion, {
      stroke: { colors: [superficie] },
      chart: { type: "donut", height: 410, events: { dataPointSelection: (e, c, o) => acc.concentracion(o.dataPointIndex), legendClick: (c, i) => acc.concentracion(i) } },
      series: conc.partes.map(x => +(x.anual / 1000).toFixed(1)), labels: conc.partes.map(x => x.cuenta),
      // Cada color se distingue del siguiente, también el último del primero (separación de 17 o más; el mínimo es 15)
      colors: color.dona,
      dataLabels: { enabled: false },
      plotOptions: { pie: { donut: { size: "72%", labels: { show: true, name: { fontSize: "13px", offsetY: 20, color: tinta, formatter: n => { const p = conc.partes.find(x => x.cuenta === n); return p ? Fm.porcentajeFijo(p.participacion) : n; } }, value: { fontSize: "30px", fontWeight: 600, offsetY: -14, formatter: v => Fm.milesElemento(Number(v) * 1000) }, total: { show: true, label: "Miles al año", color: tinta, formatter: () => Fm.milesEnteros(conc.total) } } } } },
      legend: { position: "bottom", fontSize: "12px", formatter: (nombre, o) => `${nombre}: ${Fm.porcentajeFijo(conc.partes[o.seriesIndex].participacion)}` },
      tooltip: { y: { formatter: (v, o) => `${Fm.porcentajeFijo(conc.partes[o.seriesIndex].participacion)} · ${Fm.milesElemento(conc.partes[o.seriesIndex].anual)} miles de dólares al año` } }
    }, "sector");
    // Con menos de 900 píxeles los doce meses no caben como columnas: se dibujan como barras horizontales
    const angosto = g.renovaciones.clientWidth > 0 && g.renovaciones.clientWidth < 900;
    pintar(g.renovaciones, {
      chart: { type: "bar", height: angosto ? ren.length * 30 + 30 : 240, events: { dataPointSelection: (e, c, o) => acc.renovaciones(o.dataPointIndex), ...(angosto ? {} : { mouseMove: apartarCuadro }) } },
      series: [{ name: "Cartera que vence", data: ren.map(b => +(b.anual / 1000).toFixed(1)) }],
      xaxis: angosto
        ? { categories: ren.map(b => `${MESES[b.mes]} ${b.anio}`), ...SIN_EJE }
        : { categories: ren.map(b => [MESES[b.mes], String(b.anio)]), labels: { rotate: 0, hideOverlappingLabels: false, style: { fontSize: "12px" } } },
      // Cada columna lleva su importe escrito arriba: el eje de importes sobra; queda la línea de los meses
      yaxis: angosto ? eje : { show: false },
      grid: angosto ? LIMPIA : { yaxis: { lines: { show: false } }, padding: { left: 8, right: 8 } },
      plotOptions: { bar: { horizontal: angosto, borderRadius: angosto ? 1 : 3, columnWidth: "36%", barHeight: "46%", dataLabels: { position: "top" } } },
      colors: [color.segunda], dataLabels: { enabled: true, textAnchor: angosto ? "start" : "middle", offsetY: angosto ? 0 : -24, offsetX: angosto ? 8 : 0, style: { colors: [tinta], fontWeight: 600 }, formatter: (v, o) => (ren[o.dataPointIndex].n ? Fm.milesEnteros(ren[o.dataPointIndex].anual) : "") },
      tooltip: { x: { formatter: (v, o) => etiquetaMes(ren[o.dataPointIndex]) }, y: { formatter: (v, o) => `${Fm.plural(ren[o.dataPointIndex].n, "contrato", "contratos")} · ${Fm.milesEnteros(ren[o.dataPointIndex].anual)} miles de dólares al año` } }
    }, angosto ? "fila" : "columna", angosto ? separarEtiquetas : null);
    pintar(g.vencidos, {
      chart: { type: "bar", height: altoVencidos, events: { dataPointSelection: (e, c, o) => acc.vencidos(o.dataPointIndex) } },
      series: [{ name: "Vencidos", data: vencidos.map(x => x.n) }], xaxis: { categories: vencidos.map(x => partir(x.responsable)), ...SIN_EJE }, yaxis: eje, grid: LIMPIA,
      plotOptions: { bar: { horizontal: true, borderRadius: 1, barHeight: grosor(vencidos.length, altoVencidos), dataLabels: { position: "top" } } }, colors: [color.segunda], tooltip: { x: { formatter: (v, o) => vencidos[o.dataPointIndex].responsable } },
      dataLabels: { ...alFinal(tinta), formatter: v => Fm.numero(v) }, noData: { text: "Ningún próximo paso vencido" }
    }, "fila", separarEtiquetas);
    pintar(g.actividad, {
      chart: { type: "bar", height: altoActividad, events: { dataPointSelection: (e, c, o) => acc.actividad(o.dataPointIndex) } },
      series: [{ name: "Actividades", data: actividad.map(x => x.n) }], xaxis: { categories: actividad.map(x => partir(x.responsable)), ...SIN_EJE }, yaxis: eje, grid: LIMPIA,
      plotOptions: { bar: { horizontal: true, borderRadius: 1, barHeight: grosor(actividad.length, altoActividad), dataLabels: { position: "top" } } }, colors: [color.principal], tooltip: { x: { formatter: (v, o) => actividad[o.dataPointIndex].responsable } },
      dataLabels: { ...alFinal(tinta), formatter: v => Fm.numero(v) }, noData: { text: "Sin actividades en los últimos 30 días" }
    }, "fila", separarEtiquetas);
    ctx.alColocar = dibujar;
  }

  return { vista };
}
