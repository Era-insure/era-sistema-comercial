// Registros y descargas: tabla de cada lista con búsqueda, filtros (los de la barra superior) y
// orden; descarga a Excel (SheetJS 0.18.5, vendor/sheetjs) o CSV de lo filtrado. Antes de generar
// el archivo se registra la descarga en Movimientos con el flujo RC_RegistrarDescarga; si el flujo
// no responde 200, no se descarga nada (pista de auditoría de las salidas).
// Requisito R06: la clasificación de esquema/listas.json decide qué se descarga (una lista o una
// columna de clase «personal» sólo la descargan Registra y Administra; la bitácora no se descarga).
// Requisito R13: cada archivo lleva marca de origen (persona, fecha y hora, filtros, leyenda «Copia
// no controlada», versión del sistema y movimiento) y la fecha y hora en el nombre.
import { h, repintar, $, $$, insignia, capturado, anunciar } from "../dom.js";
import { VERSION } from "../version.js";

export const LEYENDA_COPIA = "Copia no controlada";
// Clase de una columna de la tabla: la de su columna de origen en el esquema o, si no tiene, la de
// su lista; «contacto» muestra datos de la lista Contactos
const ORIGEN_COLUMNA = { registrado: "RegistradoPorNombre", contacto: "@Contactos" };
export function claseColumna(esquema, lista, clave) {
  const l = esquema.listas.find(x => x.nombre === lista);
  const o = ORIGEN_COLUMNA[clave];
  if (o && o.startsWith("@")) return esquema.listas.find(x => x.nombre === o.slice(1)).clasificacion;
  if (o) return l.columnas.find(c => c.interno === o)?.clasificacion || l.clasificacion;
  return l.clasificacion;
}
export function puedeDescargar(esquema, roles, clase) {
  const permitidos = esquema.clasificacion_de_datos?.descargas?.[clase] || [];
  return (roles || []).some(r => permitidos.includes(r));
}
// Fecha y hora local para el nombre del archivo: 2026-11-30_1842
export function sello(d) {
  const n = (x, k = 2) => String(x).padStart(k, "0");
  return `${d.getFullYear()}-${n(d.getMonth() + 1)}-${n(d.getDate())}_${n(d.getHours())}${n(d.getMinutes())}${n(d.getSeconds())}`;
}

export function crearRegistros(ctx) {
  const { S, M, Fm } = ctx;
  const D = () => S.D;
  let lista = "Oportunidades", buscar = "", orden = { k: "id", dir: 1 }, mensaje = null, soloCompletar = false;
  const porCompletar = x => x.campos?.CompletarDatos === true;

  const contacto = id => D().contactos?.find(c => c.id === id)?.campos.Title || "";
  const COLUMNAS = {
    Oportunidades: [
      ["id", "Identificador", 96, x => Fm.identificador("Oportunidades", x.id)], ["cuenta", "Cuenta", 200, x => x.cuenta?.nombre || ""],
      ["responsable", "Responsable", 170, x => x.responsable || M.VACIOS.responsable], ["etapa", "Etapa", 150, x => x.etapa],
      ["prob", "Probabilidad", 112, x => x.info?.Probabilidad ?? null, "p"], ["ponderado", "Honorario ponderado", 136, x => (x.enMoneda ? x.ponderado : null), "m"],
      ["proximo", "Próximo paso", 250, x => x.campos.ProximoPaso || "", "c"], ["fproximo", "Fecha del próximo paso", 180, x => x.campos.FechaProximoPaso || null, "f"],
      ["semaforo", "Semáforo de hoy", 120, x => x.semaforo.estado, "s"], ["contacto", "Contacto principal", 180, x => contacto(x.campos.ContactoPrincipal), "", "contactos"],
      ["pais", "País", 120, x => x.f.pais], ["relacion", "Relación con ERA", 140, x => x.f.relacion], ["tipo", "Tipo de cuenta", 170, x => x.f.tipo],
      ["servicio", "Servicio", 260, x => x.servicio || ""], ["honorario", "Honorario esperado", 136, x => (x.enMoneda ? x.monto : null), "m"],
      ["tipoIngreso", "Tipo de ingreso", 170, x => x.campos.TipoIngreso || ""], ["anualizado", "Honorario anualizado", 136, x => (x.enMoneda ? x.anualizado : null), "m"],
      ["dias", "Días sin seguimiento", 136, x => (x.abierta ? x.diasSinSeguimiento : null), "n"], ["version", "Versión", 90, x => x.version], ["registrado", "Última escritura por", 200, x => x.campos.RegistradoPorNombre || ""]
    ],
    Cuentas: [
      ["id", "Identificador", 96, x => Fm.identificador("Cuentas", x.id)], ["nombre", "Cuenta", 220, x => x.nombre], ["relacion", "Relación con ERA", 140, x => x.campos.Relacion || ""],
      ["tipo", "Tipo de cuenta", 180, x => x.campos.TipoCuenta || ""], ["pais", "País", 120, x => x.campos.Pais || ""], ["responsable", "Responsable", 180, x => x.responsable || M.VACIOS.responsable],
      ["grupo", "Dentro o fuera del grupo", 160, x => x.campos.DentroGrupo || ""], ["origen", "Origen", 140, x => x.campos.Origen || ""], ["version", "Versión", 90, x => x.version]
    ],
    Actividades: [
      ["id", "Identificador", 96, x => Fm.identificador("Actividades", x.id)], ["cuenta", "Cuenta", 200, x => x.cuenta?.nombre || ""], ["fecha", "Fecha", 170, x => x.campos.Fecha || null, "f"],
      ["tipoAct", "Tipo de actividad", 160, x => x.campos.TipoActividad || ""], ["resumen", "Resumen", 280, x => x.campos.Title || "", "c"],
      ["oportunidad", "Oportunidad", 110, x => (x.campos.Oportunidad ? Fm.identificador("Oportunidades", x.campos.Oportunidad) : "")], ["responsable", "Responsable", 180, x => x.responsable || M.VACIOS.responsable],
      ["siguiente", "Siguiente paso acordado", 250, x => x.campos.SiguientePasoAcordado || "", "c"]
    ],
    Contratos: [
      ["id", "Identificador", 96, x => Fm.identificador("Contratos", x.id)], ["cuenta", "Cuenta", 200, x => x.cuenta?.nombre || ""], ["estado", "Estado", 200, x => (x.activo ? x.campos.EstadoContrato || "" : `${x.campos.EstadoContrato || "Sin estado"}; no suma a la cartera`)],
      ["tipoIngreso", "Tipo de ingreso", 180, x => x.campos.TipoIngreso || ""], ["honorario", "Honorario", 120, x => (x.enMoneda ? x.monto : null), "m"], ["anualizado", "Honorario anualizado", 140, x => (x.enMoneda ? x.anualizado : null), "m"],
      ["vencimiento", "Vencimiento", 170, x => x.campos.FechaVencimiento || null, "f"], ["responsable", "Responsable", 180, x => x.responsable || M.VACIOS.responsable],
      ["servicio", "Servicio", 260, x => x.servicio || ""]
    ],
    Contactos: [
      ["id", "Identificador", 96, x => Fm.identificador("Contactos", x.id)], ["nombre", "Nombre", 200, x => x.campos.Title || ""], ["cuenta", "Cuenta", 200, x => x.cuenta?.nombre || ""],
      ["puesto", "Puesto", 200, x => x.campos.Puesto || "", "c"], ["papel", "Papel en la decisión", 150, x => x.campos.PapelDecision || ""], ["correo", "Correo", 230, x => x.campos.Correo || ""],
      ["telefono", "Teléfono", 150, x => x.campos.Telefono || ""], ["activo", "Activo", 90, x => (x.campos.Activo ? "Sí" : "No")]
    ]
  };
  // Nombre de cada lista para el contador de la franja de filtros (prueba independiente del 21 de diciembre de 2026, F3)
  const NOMBRES = { Oportunidades: ["oportunidad", "oportunidades"], Cuentas: ["cuenta", "cuentas"], Actividades: ["actividad", "actividades"], Contratos: ["contrato", "contratos"], Contactos: ["contacto", "contactos"] };
  const listasDelRol = () => ["Oportunidades", "Cuentas", "Actividades", "Contratos", ...(D().contactosPermitidos ? ["Contactos"] : [])];

  function elementos(F) {
    const hayFiltros = M.FILTROS.some(([k]) => S.filtros[k] != null);
    const ids = new Set([...F.oportunidades, ...F.contratos].map(x => x.campos.Cuenta));
    const L = { Oportunidades: F.oportunidades, Contratos: F.contratos, Actividades: F.actividades,
      Cuentas: D().cuentas.filter(c => !hayFiltros || ids.has(c.id)), Contactos: (D().contactos || []).filter(k => !hayFiltros || ids.has(k.campos.Cuenta)) }[lista];
    const cols = COLUMNAS[lista].filter(c => c[5] !== "contactos" || D().contactosPermitidos);
    const q = buscar.trim();
    const conBusqueda = q ? L.filter(x => cols.some(c => M.buscar(c[3](x) ?? "", q))) : L;
    const filtrados = soloCompletar ? conBusqueda.filter(porCompletar) : conBusqueda;
    const col = cols.find(c => c[0] === orden.k) || cols[0];
    return { cols, filas: filtrados.slice().sort((a, b) => {
      const x = col[3](a), y = col[3](b);
      if ((x == null || x === "") && (y == null || y === "")) return 0; if (x == null || x === "") return 1; if (y == null || y === "") return -1;
      return (typeof x === "number" ? x - y : String(x).localeCompare(String(y), "es", { numeric: true })) * orden.dir;
    }) };
  }

  // Firma de lo que se ve: un mensaje de descarga sólo vale para la lista, la búsqueda y los filtros
  // con que se hizo (defecto 4: no queda un mensaje obsoleto)
  const firma = () => JSON.stringify([lista, buscar.trim(), S.filtros, soloCompletar]);
  function vista(F) {
    if (!listasDelRol().includes(lista)) lista = "Oportunidades";
    if (mensaje && mensaje.firma !== firma()) mensaje = null;
    const v = $("#v-registros");
    const { cols, filas } = elementos(F);
    const [uno, varios] = NOMBRES[lista];
    ctx.conteoFranja([[filas.length, ({ Oportunidades: D().oportunidades, Contratos: D().contratos, Actividades: D().actividades, Cuentas: D().cuentas, Contactos: D().contactos || [] })[lista].length, uno, varios]]);
    const formatoColumna = Object.fromEntries(cols.filter(c => c[4] === "m").map(c => [c[0], Fm.milesElemento]));
    const permisos = M.permisosInterfaz(S.sesion.roles);
    const fija = c => (c[0] === "id" ? "fija" : cols.indexOf(c) === 1 ? "fija2" : "");
    const celda = (x, c) => {
      const val = c[3](x), t = c[4];
      if (c[0] === "id") return h("td", { class: "fija" }, h("button", { type: "button", class: "row-link", onclick: () => ctx.abrir({ ...x, lista }) }, val));
      if (t === "s") return h("td", {}, insignia(val));
      if (t === "m") return h("td", { class: "r" }, val == null ? h("span", { class: "sin-monto" }, x.enMoneda === false && x.monto != null ? "En otra moneda" : "Sin monto") : formatoColumna[c[0]](val));
      if (t === "p") return h("td", { class: "r" }, val == null ? "" : Fm.porcentaje(val));
      if (t === "n") return h("td", { class: "r" }, val == null ? "" : Fm.numero(val));
      if (t === "f") return h("td", {}, val ? Fm.fecha(val) : "");
      if (t === "c") return h("td", { title: val }, val ? h("span", { class: "c1" }, capturado(val)) : "");
      // «Completar datos» al principio de la segunda columna fija (en la del identificador quedaba escondida); el renglón sigue de 44 píxeles
      if (cols.indexOf(c) === 1 && porCompletar(x) && !soloCompletar) return h("td", { class: fija(c), title: val }, h("div", { class: "c-completar" }, h("span", { class: "chip chip-completar" }, "Completar datos"), h("span", { class: "c1" }, val)));
      return h("td", { class: fija(c), title: val }, h("span", { class: "c1" }, val));
    };
    const tabla = h("table", { id: "tabla", dataset: { n: filas.length, lista } },
      h("colgroup", {}, cols.map(c => { const e = h("col"); e.style.width = c[2] + "px"; return e; })),
      h("thead", {}, h("tr", {}, cols.map(c => {
        const s = orden.k === c[0] ? (orden.dir > 0 ? "ascending" : "descending") : "none";
        return h("th", { class: `${["m", "p", "n"].includes(c[4]) ? "r " : ""}${fija(c)}`, "aria-sort": s },
          h("button", { type: "button", dataset: { k: c[0] }, onclick: () => { orden = { k: c[0], dir: orden.k === c[0] ? -orden.dir : 1 }; vista(ctx.filtradas()); $(`#tabla th button[data-k="${c[0]}"]`).focus(); } },
            h("span", {}, c[1], c[4] === "m" ? h("small", {}, "miles de dólares") : null), h("span", { "aria-hidden": "true" }, s === "ascending" ? "↑" : s === "descending" ? "↓" : "")));
      }))),
      h("tbody", {}, filas.map(x => h("tr", {}, cols.map(c => celda(x, c))))),
      h("tfoot", {}, h("tr", {}, cols.map((c, i) => h("td", { class: `${fija(c)}${c[4] === "m" ? " r" : ""}` },
        i === 1 ? `Total: ${Fm.numero(filas.length)}` : c[4] === "m" ? Fm.milesElemento(filas.reduce((t, x) => t + (c[3](x) || 0), 0)) : "")))));
    tabla.style.width = cols.reduce((t, c) => t + c[2], 0) + "px";
    const wrap = h("div", { class: "tbl-wrap reg-wrap", id: "regWrap", role: "region", tabindex: "0", "aria-label": "Tabla de registros; desplaza con las flechas" }, tabla);
    wrap.style.setProperty("--segunda-fija", `${cols[1][2]}px`);
    const claseLista = ctx.esquema.listas.find(x => x.nombre === lista).clasificacion;
    const listaPermitida = permisos.descargar && puedeDescargar(ctx.esquema, S.sesion.roles, claseLista);
    const vacia = filas.length === 0;
    const razonSinDescarga = !listaPermitida ? "Tu rol no descarga esta clase de datos." : vacia ? "No hay registros que descargar con esta búsqueda y estos filtros." : "";
    const omitidas = cols.filter(c => !puedeDescargar(ctx.esquema, S.sesion.roles, claseColumna(ctx.esquema, lista, c[0])));
    const selLista = h("select", { class: "form-select", id: "selLista", onchange: e => { lista = e.target.value; orden = { k: "id", dir: 1 }; mensaje = null; ctx.fundirZona(() => vista(ctx.filtradas())); } },
      listasDelRol().map(l => h("option", { value: l, selected: l === lista }, l)));
    // «Completar datos»: registros que la migración cargó incompletos (contrato 1.5)
    const selCompletar = h("label", { class: "fld" }, h("span", {}, "Completar datos"),
      h("select", { class: "form-select", id: "selCompletar", onchange: e => { soloCompletar = e.target.value === "1"; mensaje = null; ctx.fundirZona(() => vista(ctx.filtradas())); } },
        h("option", { value: "", selected: !soloCompletar }, "Todos"), h("option", { value: "1", selected: soloCompletar }, "Sólo por completar")));
    const busca = h("input", { type: "search", class: "form-control", id: "buscaRegistros", placeholder: "Buscar en todas las columnas", value: buscar, oninput: e => { buscar = e.target.value; mensaje = null; vista(ctx.filtradas()); } });
    const hayFiltros = M.FILTROS.some(([k]) => S.filtros[k] != null);
    // Consulta sólo visualiza: sin botones de descarga (el flujo de descargas también la rechaza)
    const botones = permisos.descargar ? h("div", { class: "sc-controles" },
      h("button", { type: "button", class: "btn btn-primary", id: "btnExcel", disabled: !listaPermitida || vacia, title: razonSinDescarga || "Descargar lo que se ve en un libro de Excel", "aria-describedby": "notaClase", onclick: e => descargar("xlsx", cols, filas, e.currentTarget) }, "Descargar Excel"),
      h("button", { type: "button", class: "btn", id: "btnCsv", disabled: !listaPermitida || vacia, title: razonSinDescarga || "Descargar lo que se ve como texto separado por comas (CSV), que abren Excel y otros programas", "aria-describedby": "notaClase", onclick: e => descargar("csv", cols, filas, e.currentTarget) }, "Descargar CSV (texto separado por comas)")) : null;
    const nota = !permisos.descargar
      ? h("p", { class: "nota-clase", id: "notaClase", dataset: { clase: claseLista, omitidas: 0, sinDescarga: "1" } }, "Tu rol consulta los registros en pantalla; las descargas las hacen las personas que registran.")
      : h("p", { class: "nota-clase", id: "notaClase", dataset: { clase: claseLista, omitidas: omitidas.length } },
        `Clasificación de la lista: ${claseLista}. `,
        !listaPermitida ? "Tu rol no descarga esta clase de datos." : vacia ? "No hay registros que descargar con esta búsqueda y estos filtros." : omitidas.length ? `La descarga omite ${omitidas.length === 1 ? "la columna" : `las ${omitidas.length} columnas`} con datos personales (${omitidas.map(c => c[1]).join(", ")}).` : "La descarga incluye todas las columnas de la tabla.",
        " Cada archivo lleva la marca de origen y la leyenda «", LEYENDA_COPIA, "».");
    // Sin resultados: ni tabla ni leyenda de columnas, un estado vacío con la forma de salir (defecto 4)
    const vacio = h("div", { class: "estado-vacio", id: "vacioRegistros", role: "status" },
      h("p", {}, buscar.trim() ? "Ningún registro coincide con la búsqueda. Borra la búsqueda o quita los filtros." : soloCompletar ? "Ningún registro de esta lista está por completar." : "Ningún registro cumple los filtros aplicados. Quita los filtros para ver todos."),
      h("div", { class: "form-pie" },
        buscar.trim() ? h("button", { type: "button", class: "btn", id: "btnBorrarBusqueda", onclick: () => { buscar = ""; mensaje = null; vista(ctx.filtradas()); $("#buscaRegistros")?.focus(); } }, "Borrar la búsqueda") : null,
        hayFiltros ? h("button", { type: "button", class: "btn", id: "btnQuitarDesdeVacio", onclick: () => ctx.quitarFiltros() }, "Quitar los filtros") : null));
    const pieTexto = permisos.descargar ? "Pulsa un título para ordenar y un identificador para ver el texto completo. Cada descarga queda registrada en el historial de movimientos." : "Pulsa un título para ordenar y un identificador para ver el texto completo.";
    repintar(v, h("div", { class: "cab-vista" }, h("div", {}, h("h2", { id: "t-registros", class: "sr-only" }, "Registros y descargas"), h("p", { class: "sub" }, pieTexto)), botones),
      nota,
      h("div", { class: "herramientas-reg" }, h("label", { class: "fld" }, h("span", {}, "Lista"), selLista), h("label", { class: "fld" }, h("span", {}, "Buscar"), busca), selCompletar,
        h("span", { class: "conteo", id: "regConteo" }, `${Fm.plural(filas.length, "registro", "registros")} con los filtros aplicados` + (lista === "Contratos" ? `; ${Fm.plural(filas.filter(x => x.activo).length, "activo", "activos")} (vigentes o en renovación, los que cuenta la cartera) y ${Fm.plural(filas.filter(x => !x.activo).length, "que no suma", "que no suman")}` : ""))),
      h("div", { class: "zona" }, mensaje ? h("div", { class: mensaje.ok ? "form-ok" : "form-error", id: "mensajeDescarga", role: "status" }, mensaje.texto, mensaje.accion ? h("div", {}, mensaje.accion) : null) : null,
        vacia ? vacio : h("p", { class: "leyenda-desplazamiento", id: "leyendaColumnas", hidden: true }),
        vacia ? null : h("div", { class: "reg-envoltura", id: "regEnvoltura" }, wrap)));
    if (!vacia) { wrap.addEventListener("scroll", indicio, { passive: true }); requestAnimationFrame(indicio); }
  }
  // Sombra a la derecha y leyenda con las columnas que quedan fuera de la vista
  function indicio() {
    const wrap = $("#regWrap"); if (!wrap) return;
    const borde = wrap.scrollLeft + wrap.clientWidth;
    const fuera = $$("#tabla thead th", wrap).filter(th => th.offsetLeft + th.offsetWidth / 2 > borde).length;
    $("#regEnvoltura").classList.toggle("mas-derecha", fuera > 0);
    const ley = $("#leyendaColumnas");
    ley.hidden = fuera === 0;
    ley.dataset.fuera = fuera;
    ley.textContent = fuera ? `Desplaza hacia la derecha para ver ${fuera === 1 ? "la columna restante" : `las ${fuera} columnas restantes`}.` : "";
  }

  // Primero el registro en la bitácora; sólo con respuesta 200 se genera el archivo
  async function descargar(formato, colsTabla, filas, boton) {
    const claseLista = ctx.esquema.listas.find(x => x.nombre === lista).clasificacion;
    if (!M.permisosInterfaz(S.sesion.roles).descargar || !puedeDescargar(ctx.esquema, S.sesion.roles, claseLista) || !filas.length) return;
    const cols = colsTabla.filter(c => puedeDescargar(ctx.esquema, S.sesion.roles, claseColumna(ctx.esquema, lista, c[0])));
    const conFoco = document.activeElement === boton;
    boton.disabled = true;
    const ahora = new Date();
    const nombre = `Sistema_comercial_${lista}_${sello(ahora)}_v${VERSION}.${formato}`;
    // Hora de 24 horas: sin «p. m.» ni punto doble al cerrar la frase (defecto 14)
    const fechaHora = new Intl.DateTimeFormat("es-MX", { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).format(ahora).replace(",", " a las");
    const titulos = cols.map(c => (c[4] === "m" ? `${c[1]} (miles de dólares)` : c[1]));
    const valor = (x, c) => { const v = c[3](x); if (c[4] === "m") return v == null ? null : Math.round(v / 100) / 10; if (c[4] === "f") return v ? Fm.fecha(v) : null; return v ?? null; };
    const filtros = Object.fromEntries(Object.entries(S.filtros).filter(([, v]) => v != null));
    // La lista, los filtros y la búsqueda son los del momento en que se pidió: la persona puede cambiarlos antes de que llegue la respuesta
    const pedida = lista, buscado = buscar, filtrosDichos = ctx.textoFiltros(), sesion = S.sesion;
    try {
      const r = await ctx.flujos.registrarDescarga({ lista, formato, filas: filas.length, filtros: { ...filtros, ...(buscar ? { buscar } : {}) }, columnas: titulos, archivo: nombre });
      if (S.sesion !== sesion) return;
      const filtrosTexto = filtrosDichos + (buscado ? `; búsqueda: ${buscado}` : "");
      // Marca de origen (requisito R13): una línea arriba de los datos y, en Excel, la hoja «Origen»
      const marca = `${LEYENDA_COPIA}. Sistema comercial ERA, versión ${VERSION}. Descargó: ${S.sesion.nombre} (${S.sesion.usuario}). Fecha y hora: ${fechaHora}. Filtros: ${filtrosTexto}. Movimiento en la bitácora: ${r.movimiento || "sin dato"}`.replace(/\.*$/, "") + ".";
      const aoa = [titulos, ...filas.map(x => cols.map(c => valor(x, c)))];
      if (formato === "xlsx") {
        if (typeof window.XLSX === "undefined") throw new Error("No se cargó la biblioteca de Excel.");
        const libro = window.XLSX.utils.book_new();
        const hoja = window.XLSX.utils.aoa_to_sheet([[marca], ...aoa]);
        hoja["!autofilter"] = { ref: window.XLSX.utils.encode_range({ s: { r: 1, c: 0 }, e: { r: aoa.length, c: Math.max(0, titulos.length - 1) } }) };
        window.XLSX.utils.book_append_sheet(libro, hoja, pedida.slice(0, 31));
        window.XLSX.utils.book_append_sheet(libro, window.XLSX.utils.aoa_to_sheet([
          ["Leyenda", LEYENDA_COPIA + ": vale sólo como consulta a la fecha y hora indicadas; la fuente es el sistema comercial de ERA."],
          ["Sistema", `Sistema comercial ERA, versión ${VERSION}`], ["Descargó", `${S.sesion.nombre} (${S.sesion.usuario})`], ["Fecha y hora", fechaHora],
          ["Lista", pedida], ["Clasificación", claseLista], ["Filtros", filtrosDichos], ["Búsqueda", buscado || "Ninguna"], ["Registros", filas.length],
          ["Columnas omitidas por clasificación", colsTabla.length - cols.length], ["Fecha de corte", Fm.fechaDeDia(S.corte)], ["Montos", "En miles de dólares"],
          ["Movimiento en la bitácora", r.movimiento || ""], ["Archivo", nombre]]), "Origen");
        window.XLSX.writeFile(libro, nombre);
      } else {
        const celda = v => { const s = v == null ? "" : String(v); return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
        // Títulos en la primera línea (Excel y Power Query los leen) y la marca de origen en la última (defecto 14)
        const texto = "\uFEFF" + [...aoa, [marca]].map(f => f.map(celda).join(",")).join("\r\n");
        const url = URL.createObjectURL(new Blob([texto], { type: "text/csv;charset=utf-8" }));
        const a = h("a", { href: url, download: nombre });
        document.body.append(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
      mensaje = { ok: true, firma: firma(), texto: `Descarga de ${Fm.plural(filas.length, "registro", "registros")} en ${formato === "xlsx" ? "Excel" : "texto separado por comas (CSV)"} registrada en el historial de movimientos (${r.movimiento}).` };
      if (S.vista === "registros") anunciar(mensaje.texto);
    } catch (e) {
      if (S.sesion !== sesion) return;
      mensaje = { ok: false, firma: firma(), texto: `No se descargó: ${ctx.mensajeError(e)}`, accion: e?.estado === 401 ? h("button", { type: "button", class: "btn", id: "btnEntrarDescarga", onclick: () => ctx.iniciarSesion() }, "Iniciar sesión") : null };
    }
    // En otra sección no se toca nada: sólo el aviso
    if (S.vista !== "registros") { ctx.avisar(mensaje.texto, mensaje.ok || !mensaje.accion ? null : { texto: "Iniciar sesión", hacer: () => ctx.iniciarSesion() }); mensaje = null; return; }
    // La sección se vuelve a pintar: el foco regresa a donde estaba, que es el botón (apagado mientras tanto) si la persona no se movió
    const activo = document.activeElement, regresa = activo === document.body ? (conFoco ? boton.id : "") : activo.id;
    vista(ctx.filtradas());
    if (regresa && document.activeElement === document.body) document.getElementById(regresa)?.focus({ preventScroll: true });
  }

  // Desde el Tablero: abre la lista con sólo los registros por completar
  function verPorCompletar(nombre) { lista = nombre; soloCompletar = true; buscar = ""; mensaje = null; }
  return { vista, verPorCompletar };
}
