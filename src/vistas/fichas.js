// Fichas del panel lateral: cómo se forma cada cifra y el detalle de oportunidades, cuentas,
// contratos y contactos, con las acciones que el rol puede intentar (el flujo decide si las acepta).
import { h, insigniaSeguimiento, capturado, enlaceSeguro, enlaceCorreo, abrirPanel } from "../dom.js";
import { columnasDeLista } from "../datos.js";

const NOMBRE_CAMPO = { monto: ["Honorario", "miles de dólares"], anualizado: ["Honorario anualizado", "miles de dólares"], ponderado: ["Honorario ponderado", "miles de dólares"] };
const TEXTOS_LIBRES = new Set(["ProximoPaso", "Competidor", "Notas", "OrigenDetalle", "Resultado", "SiguientePasoAcordado", "MotivoSalud", "Puesto", "OrigenDato", "GrupoEmpresarial"]);
const MONTOS = new Set(["HonorarioEsperado", "Honorario", "MontoCliente"]);
const OCULTAS = new Set(["RegistradoPorOid", "RegistradoPorCorreo", "RegistradoPorNombre"]);

export function crearFichas(ctx) {
  const { S, M, Fm } = ctx;
  const D = () => S.D;
  const columnas = lista => columnasDeLista(ctx.esquema, lista).filter(c => !c.retirado);

  const nombreDe = x => (x.lista === "Cuentas" ? x.nombre : x.cuenta?.nombre || "(Sin cuenta)");
  const rotulo = x => `${Fm.identificador(x.lista, x.id)} · ${nombreDe(x)}`;
  const detalleDe = x => (x.lista === "Oportunidades" ? x.etapa || M.VACIOS.etapa : x.lista === "Contratos" ? `${x.campos.TipoIngreso || "Sin tipo de ingreso"} · ${x.campos.EstadoContrato}` : x.lista === "Actividades" ? `${Fm.fecha(x.campos.Fecha)} · ${x.campos.TipoActividad}` : x.campos.Relacion || "");
  // Un contacto abre su propia ficha (antes abría la de su cuenta y no había cómo verlo ni editarlo desde Registros; recorrido local
  // del 21 de diciembre de 2026); una actividad abre su oportunidad o, si no tiene, su cuenta
  const abrir = x => (x.lista === "Oportunidades" ? abrirOportunidad(x.id) : x.lista === "Contratos" ? abrirContrato(x.id) : x.lista === "Cuentas" ? abrirCuenta(x.id) : x.lista === "Contactos" && D().contactosPermitidos ? abrirContacto(x.id) : x.campos?.Oportunidad ? abrirOportunidad(x.campos.Oportunidad) : x.campos?.Cuenta && abrirCuenta(x.campos.Cuenta));
  const montoTexto = (x, campo, fm = Fm.miles) => {
    const v = x[campo];
    if (v == null) return h("span", { class: "muted" }, "Sin monto");
    return x.enMoneda ? fm(v) : `${fm(v)} (${x.moneda}; no se suma)`;
  };

  // Listado de elementos con total; por debajo de 600 píxeles cada renglón es una tarjeta
  // pie: renglones [texto, valor, unidad] que sustituyen al «Total» cuando sumar la columna no tiene
  // sentido (contratos activos: mensualidades y pagos de una sola vez no se suman; defecto 1)
  function tablaElementos(L, { campo = null, titulo = null, pie = null } = {}) {
    const lista = campo ? L.slice().sort((a, b) => (b[campo] ?? -Infinity) - (a[campo] ?? -Infinity)) : L;
    const total = campo ? M.suma(lista, campo) : null;
    const fm = Fm.milesElemento;
    const [nombre, unidad] = titulo || (campo ? NOMBRE_CAMPO[campo] : []);
    const filasPie = pie
      ? pie.map(([t, v, u], i) => h("tr", { dataset: { pie: i } }, h("td", { colspan: "2" }, t), h("td", { class: "r", dataset: { total: v } }, `${Fm.milesEnteros(v)} ${u}`)))
      : [h("tr", {}, h("td", { colspan: "2" }, "Total"), h("td", { class: "r", dataset: { total } }, Fm.milesEnteros(total)))];
    return h("div", { class: "tbl-wrap" }, h("table", { class: "tabla-ficha" },
      h("thead", {}, h("tr", {}, h("th", {}, "Elemento"), h("th", {}, "Etapa o tipo"), campo ? h("th", { class: "r" }, nombre, h("small", {}, unidad)) : null)),
      h("tbody", {}, lista.map(x => h("tr", { dataset: { id: x.id, lista: x.lista } },
        h("td", {}, h("button", { type: "button", class: "row-link", onclick: () => abrir(x) }, rotulo(x))),
        h("td", {}, detalleDe(x)),
        campo ? h("td", { class: "r" }, montoTexto(x, campo, fm)) : null))),
      campo ? h("tfoot", {}, ...filasPie) : null));
  }

  function abrirCifra(clave) {
    const c = M.CIFRAS[clave], F = ctx.filtradas(), L = c.seleccion(F), v = c.valor(L), fuera = c.campo ? M.fueraDeMoneda(L, c.campo) : 0;
    // Cifras que suman un monto: cuántos de los elementos tienen monto, con la misma regla que la tarjeta (F2)
    const conMonto = c.unidad && c.campo ? M.conMonto(L, c.campo) : L.length;
    abrirPanel(c.titulo, "Cómo se forma la cifra",
      h("dl", { class: "ficha" },
        h("dt", {}, "Definición"), h("dd", {}, c.definicion),
        h("dt", {}, "Fuente"), h("dd", {}, c.fuente),
        h("dt", {}, "Columnas"), h("dd", {}, c.columnas.map(x => `«${x}»`).join(", ")),
        h("dt", {}, "Filtros"), h("dd", {}, ctx.textoFiltros()),
        h("dt", {}, "Fecha de corte"), h("dd", {}, Fm.fechaDeDia(S.corte)),
        fuera ? h("dt", {}, "Otra moneda") : null, fuera ? h("dd", {}, `${Fm.plural(fuera, "elemento está en otra moneda y no se suma", "elementos están en otra moneda y no se suman")}.`) : null),
      h("p", { class: "dr-tot", id: "drTot", dataset: { n: L.length, valor: v, conMonto } },
        h("span", {}, "Elementos: ", h("b", {}, Fm.numero(L.length)), conMonto < L.length ? ` (${Fm.numero(conMonto)} con monto)` : null),
        c.unidad ? h("span", {}, "Total: ", h("b", {}, Fm.milesEnteros(v)), ` ${c.unidad}`) : null),
      clave === "activos" ? tablaElementos(L, {
        campo: c.campo, titulo: ["Honorario (mensual o de una sola vez)", "miles de dólares"],
        pie: [["Mensual recurrente", M.suma(L.filter(x => x.campos.TipoIngreso === "Mensual recurrente"), "monto"), "miles de dólares al mes"],
              ["Una sola vez o porcentaje", M.suma(L.filter(x => x.campos.TipoIngreso !== "Mensual recurrente"), "monto"), "miles de dólares"]]
      }) : tablaElementos(L, { campo: c.campo }));
  }

  function abrirLista(titulo, sub, L, campo = null) {
    abrirPanel(titulo, sub,
      h("p", { class: "dr-tot", id: "drTot", dataset: { n: L.length, valor: campo ? M.suma(L, campo) : L.length } },
        h("span", {}, "Elementos: ", h("b", {}, Fm.numero(L.length))), campo ? h("span", {}, "Total: ", h("b", {}, Fm.milesEnteros(M.suma(L, campo))), " miles de dólares") : null),
      tablaElementos(L, { campo }));
  }

  // Valor legible de una columna del esquema
  function valorCampo(col, v, x) {
    if (v == null || v === "") return null;
    switch (col.tipo) {
      case "busqueda": {
        if (col.lista_origen === "Cuentas") { const c = D().cuentaPorId.get(Number(v)); return c ? h("button", { type: "button", class: "lnk", onclick: () => abrirCuenta(c.id) }, c.nombre) : `Cuenta ${v}`; }
        if (col.lista_origen === "Contactos") { if (!D().contactosPermitidos) return null; const k = D().contactos.find(c => c.id === Number(v)); return k ? h("button", { type: "button", class: "lnk", onclick: () => abrirContacto(k.id) }, k.campos.Title) : null; }
        if (col.lista_origen === "CatalogoServicios") return D().servicios.get(Number(v)) || `Servicio ${v}`;
        if (col.lista_origen === "Oportunidades") { const o = D().oportunidades.find(y => y.id === Number(v)); return o ? h("button", { type: "button", class: "lnk", onclick: () => abrirOportunidad(o.id) }, `${Fm.identificador("Oportunidades", o.id)} · ${o.campos.Title}`) : null; }
        return String(v);
      }
      case "persona": return D().usuarios.get(Number(v))?.nombre || `Persona ${v}`;
      case "fecha": return Fm.fecha(v);
      case "fecha_hora": return Fm.fechaHora(v);
      case "si_no": return v ? "Sí" : "No";
      case "hipervinculo": return enlaceSeguro(v);
      case "numero":
        if (MONTOS.has(col.interno)) return h("span", {}, `${Fm.milesElemento(v)} miles de ${x?.moneda && x.moneda !== "Dólares" ? x.moneda.toLowerCase() : "dólares"}`, h("span", { class: "cap" }, `Guardado en unidades completas: ${Fm.numero2(v)}`));
        return Fm.numero2(v);
      default:
        if (col.interno === "Correo") return enlaceCorreo(v);
        if (TEXTOS_LIBRES.has(col.interno)) return h("span", {}, capturado(v), h("span", { class: "cap" }, "Texto capturado tal cual"));
        return String(v);
    }
  }
  function camposFicha(lista, x) {
    const con = [], sin = [];
    for (const c of columnas(lista).filter(c => c.interno !== "Title" && !OCULTAS.has(c.interno))) {
      if (c.interno === "ContactoPrincipal" && !D().contactosPermitidos) continue;
      const v = valorCampo(c, x.campos[c.interno], x);
      (v == null ? sin : con).push([c.visible, v]);
    }
    return { con, sin: sin.map(s => s[0]) };
  }
  const listaDefinicion = pares => h("dl", { class: "ficha" }, pares.map(([t, v]) => [h("dt", {}, t), h("dd", {}, v)]));
  const noCapturado = sin => (sin.length ? h("p", { class: "no-cap", id: "noCapturado" }, `No capturado: ${Fm.listaY(sin)} (${Fm.plural(sin.length, "campo", "campos")}).`) : null);
  const pieAuditoria = x => h("div", {}, x.campos?.CompletarDatos === true ? h("p", { class: "aviso-completar", role: "note" }, h("span", { class: "chip chip-completar" }, "Completar datos"), " Vino del libro con datos incompletos; al editarlo se piden los que faltan.") : null, h("p", { class: "sub" }, `Versión ${x.version}. Última escritura por ${x.campos.RegistradoPorNombre || "una persona sin registrar"} el ${Fm.fechaHora(x.modificado)}; el historial de movimientos guarda quién, cuándo y qué cambió.`));
  function acciones(botones) { const b = botones.filter(Boolean); return b.length ? h("div", { class: "dr-acciones" }, b) : null; }
  const boton = (texto, accion, primario = false) => h("button", { type: "button", class: `btn${primario ? " btn-primary" : ""}`, onclick: accion }, texto);

  function abrirOportunidad(id) {
    const x = D().oportunidades.find(o => o.id === Number(id));
    if (!x) return;
    const sem = x.semaforo;
    const { con, sin } = camposFicha("Oportunidades", x);
    const derivados = [
      ["Probabilidad de la etapa", x.info?.Probabilidad != null ? Fm.porcentaje(x.info.Probabilidad) : "Sin probabilidad en el catálogo"],
      ["Honorario anualizado", x.anualizado != null ? `${Fm.milesElemento(x.anualizado)} miles de dólares` : null],
      ["Honorario ponderado", x.ponderado != null ? `${Fm.milesElemento(x.ponderado)} miles de dólares` : null],
      ["Último seguimiento", x.abierta && x.seguimiento ? `${Fm.fechaDeDia(x.seguimiento.dia)} (${x.diasSinSeguimiento === 0 ? "hoy" : `hace ${Fm.plural(x.diasSinSeguimiento, "día", "días")}`}; ${M.ORIGEN_SEGUIMIENTO_CORTO[x.seguimiento.tipo]})` : null],
      ["Días en la etapa", x.campos.FechaEntradaEtapa ? `${Fm.numero(S.corte - Fm.dia(x.campos.FechaEntradaEtapa))}${x.info?.PlazoDias ? `; el catálogo da ${x.info.PlazoDias} días de plazo para la alerta` : ""}` : null]
    ].filter(p => p[1] != null);
    const acts = D().actividades.filter(a => a.campos.Oportunidad === x.id).sort((a, b) => String(b.campos.Fecha).localeCompare(String(a.campos.Fecha)));
    abrirPanel(nombreDe(x), `${Fm.identificador("Oportunidades", x.id)} · ${x.campos.Title}`,
      h("p", { class: "motivo", id: "fichaSemaforo" }, h("span", { class: "fs-etq", "aria-hidden": "true" }, "Seguimiento:"), " ", insigniaSeguimiento(x), " ", h("span", { class: "muted" }, `· al ${Fm.fechaDeDia(S.corte)}`)),
      h("p", { class: "motivo", id: "fichaMotivo" }, `${sem.estado}: ${sem.motivo}`),
      x.abierta ? h("p", { class: "motivo muted", id: "fichaReglaSemaforo" }, `${M.reglasSemaforo(D().umbrales).Resumen} ${M.REGLAS_SEMAFORO.ProximoPaso}`) : null,
      acciones([
        S.permisos.capturar ? boton("Editar oportunidad", () => ctx.formulario("Oportunidades", x), true) : null,
        S.permisos.capturar ? boton("Registrar actividad", () => ctx.formulario("Actividades", null, { Cuenta: x.campos.Cuenta, Oportunidad: x.id, Responsable: x.campos.Responsable })) : null
      ]),
      listaDefinicion([...con, ...derivados]), noCapturado(sin),
      h("h3", {}, "Actividades"),
      acts.length ? h("ul", { class: "historial" }, acts.map(a => h("li", {}, `${Fm.fecha(a.campos.Fecha)} · ${a.campos.TipoActividad}`, h("div", {}, capturado(a.campos.Title)), h("small", {}, a.responsable || "")))) : h("p", { class: "muted" }, "No hay actividades registradas para esta oportunidad."),
      pieAuditoria(x));
  }

  function abrirCuenta(id) {
    const x = D().cuentas.find(c => c.id === Number(id));
    if (!x) return;
    const { con, sin } = camposFicha("Cuentas", x);
    const ops = D().oportunidades.filter(o => o.campos.Cuenta === x.id);
    const cts = D().contratos.filter(c => c.campos.Cuenta === x.id);
    const ks = D().contactosPermitidos ? D().contactos.filter(k => k.campos.Cuenta === x.id) : null;
    abrirPanel(x.nombre, `${Fm.identificador("Cuentas", x.id)} · ${x.campos.TipoCuenta || ""}`,
      acciones([
        S.permisos.capturar ? boton("Editar cuenta", () => ctx.formulario("Cuentas", x), true) : null,
        S.permisos.capturar ? boton("Agregar contacto", () => ctx.formulario("Contactos", null, { Cuenta: x.id })) : null,
        S.permisos.capturar ? boton("Nueva oportunidad", () => ctx.formulario("Oportunidades", null, { Cuenta: x.id, Responsable: x.campos.ResponsableCuenta })) : null
      ]),
      listaDefinicion(con), noCapturado(sin),
      h("h3", {}, "Contactos"),
      ks == null ? h("p", { class: "aviso-rol" }, "Los contactos son datos personales: sólo los ven Registra y Administra.")
        : ks.length ? h("ul", { class: "historial" }, ks.map(k => h("li", {}, h("button", { type: "button", class: "lnk", onclick: () => abrirContacto(k.id) }, k.campos.Title), h("small", {}, [k.campos.Puesto, k.campos.PapelDecision].filter(Boolean).join(" · "))))) : h("p", { class: "muted" }, "Sin contactos registrados."),
      h("h3", {}, "Oportunidades"), ops.length ? tablaElementos(ops, { campo: "anualizado" }) : h("p", { class: "muted" }, "Sin oportunidades."),
      h("h3", {}, "Contratos"), cts.length ? tablaElementos(cts, { campo: "monto" }) : h("p", { class: "muted" }, "Sin contratos."),
      pieAuditoria(x));
  }

  function abrirContrato(id) {
    const x = D().contratos.find(c => c.id === Number(id));
    if (!x) return;
    const { con, sin } = camposFicha("Contratos", x);
    abrirPanel(nombreDe(x), `${Fm.identificador("Contratos", x.id)} · ${x.campos.Title}`,
      acciones([S.permisos.capturar ? boton("Editar contrato", () => ctx.formulario("Contratos", x), true) : null]),
      listaDefinicion([...con, ["Honorario anualizado", x.anualizado != null ? `${Fm.milesElemento(x.anualizado)} miles de dólares` : "Sin monto"], ["Tiempo para el vencimiento", x.diasAlVencimiento == null ? "Sin fecha" : x.diasAlVencimiento < 0 ? `Venció hace ${Fm.plural(-x.diasAlVencimiento, "día", "días")}` : Fm.plural(x.diasAlVencimiento, "día", "días")]]),
      noCapturado(sin), pieAuditoria(x));
  }

  function abrirContacto(id) {
    if (!D().contactosPermitidos) return;
    const x = D().contactos.find(c => c.id === Number(id));
    if (!x) return;
    const { con, sin } = camposFicha("Contactos", x);
    abrirPanel(x.campos.Title, `${Fm.identificador("Contactos", x.id)} · ${x.cuenta?.nombre || ""}`,
      acciones([S.permisos.capturar ? boton("Editar contacto", () => ctx.formulario("Contactos", x), true) : null]),
      listaDefinicion(con), noCapturado(sin), pieAuditoria(x));
  }

  return { abrirCifra, abrirLista, abrirOportunidad, abrirCuenta, abrirContrato, abrirContacto, tablaElementos, rotulo, abrir };
}
