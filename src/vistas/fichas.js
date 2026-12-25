// Fichas del panel lateral: cómo se forma cada cifra y el detalle de oportunidades, cuentas,
// contratos y contactos, con las acciones que el rol puede intentar (el flujo decide si las acepta).
// Con la máquina del tiempo cada registro trae además su historia, y desde ella la ficha va al día de cualquiera de sus pasos.
import { h, vaciar, $, $$, liga, insigniaSeguimiento, capturado, enlaceSeguro, enlaceCorreo, abrirPanel, cambiarPanel, panelAbierto, olvidarOrigen, fundirHacia } from "../dom.js";
import { columnasDeLista } from "../datos.js";
import { mensajeFlujo } from "../flujos.js";
import { MONTOS, TEXTOS_LIBRES } from "../modelo.js";
import { REGISTROS, nombreDe, crearNombres, traducirPasos, textoDeAlta } from "../comparacion.js";
import { contratoDe, contratoDesde, faltantes } from "../captura.js";

const NOMBRE_CAMPO = { monto: ["Honorario", "miles de dólares"], anualizado: ["Honorario anualizado", "miles de dólares"], ponderado: ["Honorario ponderado", "miles de dólares"] };
// «Completar datos» se dice arriba de la ficha, y sólo si hace falta
const OCULTAS = new Set(["RegistradoPorOid", "RegistradoPorCorreo", "RegistradoPorNombre", "CompletarDatos"]);

export function crearFichas(ctx) {
  const { S, M, Fm, tiempoDeFicha: tiempo } = ctx;
  // actual: la ficha abierta, para volver a armarla con los datos de otro día. propia: los datos de otro día que sólo enseña la ficha, cuando la
  // página está comparando y no se mueve. ancla: el paso de la historia que se pulsó, para que quede a la misma altura. cajaHistoria: donde se lee la
  // historia de la última ficha que se armó
  let actual = null, propia = null, ancla = null, cajaHistoria = null, vuelta = 0;
  const historias = new Map();
  const D = () => (propia || S).D, corte = () => (propia || S).corte;
  const columnas = lista => columnasDeLista(ctx.esquema, lista).filter(c => !c.retirado);

  // Debajo del nombre, qué registro es y lo que lo distingue: «CT-001, mensual recurrente, vigente»
  const detalleDe = x => [Fm.identificador(x.lista, x.id), ...(x.lista === "Oportunidades" ? [x.etapa || M.VACIOS.etapa] : x.lista === "Contratos" ? [(x.campos.TipoIngreso || "Sin tipo de ingreso").toLowerCase(), String(x.campos.EstadoContrato).toLowerCase()]
    : x.lista === "Actividades" ? [String(x.campos.TipoActividad).toLowerCase(), Fm.fecha(x.campos.Fecha)] : [x.campos.Relacion])].filter(Boolean).join(", ");
  // Un contacto abre su propia ficha (antes abría la de su cuenta y no había cómo verlo ni editarlo desde Registros; recorrido local
  // del 21 de diciembre de 2026); una actividad abre su oportunidad o, si no tiene, su cuenta
  const abrir = (x, foto = null) => {
    const propiaFicha = x.lista === "Contactos" ? D().contactosPermitidos : x.lista !== "Actividades", { Oportunidad: op, Cuenta: cu } = x.campos || {};
    if (propiaFicha) abrirRegistro(x.lista, x.id, foto); else if (op) abrirRegistro("Oportunidades", op, foto); else if (cu) abrirRegistro("Cuentas", cu, foto);
  };
  const montoTexto = (x, campo, fm = Fm.miles) => {
    const v = x[campo];
    if (v == null) return h("span", { class: "casa-t-3" }, "Sin monto");
    return x.enMoneda ? fm(v) : `${fm(v)} (${x.moneda}; no se suma)`;
  };

  // Listado de elementos con total; por debajo de 600 píxeles cada renglón es una tarjeta
  // pie: renglones [texto, valor, unidad] que sustituyen al «Total» cuando sumar la columna no tiene
  // sentido (contratos activos: mensualidades y pagos de una sola vez no se suman; defecto 1). nombre: cómo se llama cada uno; en la ficha de una cuenta no es la
  // cuenta, que sería la misma en todos
  function tablaElementos(L, { campo = null, titulo = null, pie = null, nombre: llamar = nombreDe } = {}) {
    const lista = campo ? L.slice().sort((a, b) => (b[campo] ?? -Infinity) - (a[campo] ?? -Infinity)) : L;
    const total = campo ? M.suma(lista, campo) : null;
    const fm = Fm.milesElemento;
    const [nombre, unidad] = titulo || (campo ? NOMBRE_CAMPO[campo] : []);
    const filasPie = pie
      ? pie.map(([t, v, u], i) => h("tr", { dataset: { pie: i } }, h("td", {}, t), h("td", { class: "casa-n", dataset: { total: v } }, `${Fm.milesEnteros(v)} ${u}`)))
      : [h("tr", {}, h("td", {}, "Total"), h("td", { class: "casa-n", dataset: { total } }, Fm.milesEnteros(total)))];
    return h("div", { class: "casa-tabla-caja" }, h("table", { class: "casa-tabla casa-tabla--fichas elementos" },
      h("thead", {}, h("tr", {}, h("th", {}, "Elemento"), campo ? h("th", { class: "casa-n" }, nombre, h("small", {}, unidad)) : null)),
      h("tbody", {}, lista.map(x => h("tr", { dataset: { id: x.id, lista: x.lista } },
        h("td", {}, h("button", { type: "button", class: "casa-abre", onclick: () => abrir(x) }, llamar(x)), h("small", {}, detalleDe(x))),
        campo ? h("td", { class: "casa-n" }, montoTexto(x, campo, fm)) : null))),
      campo && filasPie.length ? h("tfoot", {}, ...filasPie) : null));
  }

  // Al abrirla se llama como lo que se pulsó. El nombre con que sale en el reporte y en las descargas va siempre debajo
  const AL_PULSAR = { anualizada: () => "Asegurado", ponderado: () => (S.D.pasado ? "Podía entrar" : "Puede entrar") };
  function deCifra(clave) {
    const c = M.CIFRAS[clave], F = ctx.filtradas(), L = c.seleccion(F), v = c.valor(L), fuera = c.campo ? M.fueraDeMoneda(L, c.campo) : 0;
    // Cuántos de los elementos tienen monto, con la misma regla que lo que dice el tablero (F2)
    const conMonto = c.campo ? M.conMonto(L, c.campo) : L.length;
    const contra = ctx.meta.contra(clave), nombre = AL_PULSAR[clave]?.();
    return { titulo: nombre || c.titulo, sub: `${nombre ? `${c.titulo} al` : "Al"} ${Fm.fechaDeDia(S.corte)}${M.hayFiltros(S.filtros) ? ", con los filtros aplicados" : ""}`, contenido: [
      h("p", { class: "dr-tot", id: "drTot", dataset: { n: L.length, valor: v, conMonto } },
        h("span", {}, "Elementos: ", h("b", {}, Fm.numero(L.length)), conMonto < L.length ? ` (${Fm.numero(conMonto)} con monto)` : null),
        c.unidad ? h("span", {}, "Total: ", h("b", {}, Fm.milesEnteros(v)), ` ${c.unidad}`) : null),
      contra ? h("p", { class: "motivo", id: "fichaMeta" }, contra) : null,
      fuera ? h("p", { class: "motivo", id: "fichaOtraMoneda" }, `${Fm.plural(fuera, "elemento está en otra moneda y no se suma", "elementos están en otra moneda y no se suman")}.`) : null,
      clave === "activos" ? tablaElementos(L, {
        campo: c.campo, titulo: ["Honorario (mensual o de una sola vez)", "miles de dólares"],
        pie: [["Mensual recurrente", M.suma(L.filter(x => x.campos.TipoIngreso === "Mensual recurrente"), "monto"), "miles de dólares al mes"],
              ["Una sola vez o porcentaje", M.suma(L.filter(x => x.campos.TipoIngreso !== "Mensual recurrente"), "monto"), "miles de dólares"]]
      }) : tablaElementos(L, { campo: c.campo }),
      h("details", { class: "desplegado", id: "fichaDeDonde" }, h("summary", {}, "De dónde sale"), h("dl", { class: "casa-ficha" }, h("dt", {}, "Definición"), h("dd", {}, c.definicion), h("dt", {}, "Fuente"), h("dd", {}, c.fuente),
        h("dt", {}, "Columnas"), h("dd", {}, c.columnas.map(x => `«${x}»`).join(", ")), h("dt", {}, "Filtros"), h("dd", {}, ctx.textoFiltros())))] };
  }
  const abrirCifra = clave => mostrarFicha(() => deCifra(clave));

  // Una lista es de los datos con que se abrió: al cambiar de día se cierra
  // unidad: lo que se enseña no se suma, cada importe va en la suya y la lista no lleva total
  function abrirLista(titulo, sub, L, campo = null, unidad = null) {
    const total = campo && !unidad;
    mostrarFicha(() => ({ titulo, sub, contenido: [
      h("p", { class: "dr-tot", id: "drTot", dataset: { n: L.length, valor: total ? M.suma(L, campo) : L.length } },
        h("span", {}, "Elementos: ", h("b", {}, Fm.numero(L.length))), total ? h("span", {}, "Total: ", h("b", {}, Fm.milesEnteros(M.suma(L, campo))), " miles de dólares") : null),
      tablaElementos(L, unidad ? { campo, titulo: [NOMBRE_CAMPO[campo][0], unidad], pie: [] } : { campo })] }), { fija: true });
  }

  // Valor legible de una columna del esquema
  function valorCampo(col, v, x) {
    if (v == null || v === "") return null;
    switch (col.tipo) {
      case "busqueda": {
        if (col.lista_origen === "Cuentas") { const c = D().cuentaPorId.get(Number(v)); return c ? h("button", { type: "button", class: "casa-liga", onclick: () => abrirRegistro("Cuentas", c.id) }, c.nombre) : `Cuenta ${v}`; }
        if (col.lista_origen === "Contactos") { if (!D().contactosPermitidos) return null; const k = D().contactos.find(c => c.id === Number(v)); return k ? h("button", { type: "button", class: "casa-liga", onclick: () => abrirRegistro("Contactos", k.id) }, k.campos.Title) : null; }
        if (col.lista_origen === "CatalogoServicios") return D().servicios.get(Number(v)) || `Servicio ${v}`;
        if (col.lista_origen === "Oportunidades") { const o = D().oportunidades.find(y => y.id === Number(v)); return o ? h("button", { type: "button", class: "casa-liga", onclick: () => abrirRegistro("Oportunidades", o.id) }, `${Fm.identificador("Oportunidades", o.id)}, ${o.campos.Title}`) : null; }
        return String(v);
      }
      case "persona": return D().usuarios.get(Number(v))?.nombre || `Persona ${v}`;
      case "fecha": return Fm.fecha(v);
      case "fecha_hora": return Fm.fechaHora(v);
      case "si_no": return v ? "Sí" : "No";
      case "hipervinculo": return enlaceSeguro(v);
      case "numero":
        if (MONTOS.has(col.interno)) return h("span", {}, Fm.milesDe(v, x?.moneda || "Dólares"), h("span", { class: "cap" }, `Guardado en unidades completas: ${Fm.numero2(v)}`));
        return Fm.numero2(v);
      default:
        if (col.interno === "Correo") return enlaceCorreo(v);
        if (TEXTOS_LIBRES.has(col.interno)) return capturado(v);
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
  const listaDefinicion = pares => h("dl", { class: "casa-ficha" }, pares.map(([t, v]) => [h("dt", {}, t), h("dd", {}, v)]));
  const noCapturado = sin => (sin.length ? h("p", { class: "no-cap", id: "noCapturado" }, `No capturado: ${Fm.listaY(sin)} (${Fm.plural(sin.length, "campo", "campos")}).`) : null);
  const pieAuditoria = x => h("p", { class: "casa-nota" }, `Último cambio: ${x.campos.RegistradoPorNombre || "una persona sin registrar"}, ${Fm.fechaHora(x.modificado)}. Versión ${x.version}.`);
  // Un registro que vino incompleto del libro: qué le falta y cómo ponerlo, antes que lo demás
  function porCompletar(lista, x) {
    if (x.campos?.CompletarDatos !== true) return null;
    const cols = columnas(lista), faltan = faltantes(lista, cols, x.campos).map(k => cols.find(c => c.interno === k).visible.toLowerCase());
    return h("div", { class: "casa-aviso casa-aviso--ojo", id: "fichaCompletar", role: "note" }, h("p", {}, h("b", {}, "Completar datos. "), faltan.length ? `Falta ${Fm.listaY(faltan)}.` : "Ya no le falta nada: sólo hay que confirmarlo."),
      ctx.puede("capturar") ? h("button", { type: "button", class: "casa-boton", id: "btnCompletarFicha", onclick: () => ctx.formulario(lista, x, null, { intencion: "completar" }) }, faltan.length ? "Completar" : "Confirmar") : null);
  }
  function acciones(botones) { const b = botones.filter(Boolean); return b.length ? h("div", { class: "dr-acciones" }, b) : null; }
  const boton = (texto, accion, primario = false) => h("button", { type: "button", class: `casa-boton${primario ? " casa-boton--accion" : ""}`, onclick: accion }, texto);

  // Lo que toca con una oportunidad: darle seguimiento, moverla o, si ya se ganó, registrar su contrato
  function accionesDeOportunidad(x) {
    const editar = boton("Editar oportunidad", () => ctx.formulario("Oportunidades", x)), etapa = boton("Cambiar de etapa", () => ctx.formulario("Oportunidades", x, null, { intencion: "etapa" }));
    if (x.abierta) return [boton("Registrar actividad", () => ctx.formulario("Actividades", null, { Cuenta: x.campos.Cuenta, Oportunidad: x.id, Responsable: x.campos.Responsable }), true), etapa, editar];
    const contrato = x.etapa === "Cerrado ganado" ? contratoDe(D(), x.id) : null, desde = contratoDesde(x);
    return [x.etapa !== "Cerrado ganado" ? null : contrato ? boton("Ver su contrato", () => abrirRegistro("Contratos", contrato.id)) : boton(desde.texto, () => ctx.formulario(desde.lista, null, desde.con), true), etapa, editar];
  }

  // Las cuatro fichas de un registro: lo que dicen con los datos de D(), o nulo si ese día no existía
  function deOportunidad(id) {
    const x = D().oportunidades.find(o => o.id === id);
    if (!x) return null;
    const sem = x.semaforo;
    const { con, sin } = camposFicha("Oportunidades", x);
    const derivados = [
      ["Probabilidad de la etapa", x.info?.Probabilidad != null ? Fm.porcentaje(x.info.Probabilidad) : "Sin probabilidad en el catálogo"],
      ["Honorario anualizado", x.anualizado != null ? Fm.milesDe(x.anualizado, x.moneda) : null],
      ["Honorario ponderado", x.ponderado != null ? Fm.milesDe(x.ponderado, x.moneda) : null],
      ["Último seguimiento", x.abierta && x.seguimiento ? `${Fm.fechaDeDia(x.seguimiento.dia)} (${x.diasSinSeguimiento === 0 ? D().hoy : `hace ${Fm.plural(x.diasSinSeguimiento, "día", "días")}`}; ${M.ORIGEN_SEGUIMIENTO_CORTO[x.seguimiento.tipo]})` : null],
      ["Días en la etapa", x.campos.FechaEntradaEtapa ? `${Fm.numero(corte() - Fm.dia(x.campos.FechaEntradaEtapa))}${x.info?.PlazoDias ? `; el catálogo da ${x.info.PlazoDias} días de plazo para la alerta` : ""}` : null]
    ].filter(p => p[1] != null);
    const acts = D().actividades.filter(a => a.campos.Oportunidad === x.id).sort((a, b) => String(b.campos.Fecha).localeCompare(String(a.campos.Fecha)));
    const paso = dia => { const n = dia - corte(); return n < 0 ? `Venció hace ${Fm.plural(-n, "día", "días")}` : n === 0 ? `Es para ${D().hoy}` : `En ${Fm.plural(n, "día", "días")}`; };
    const sigue = x.abierta ? h("div", { class: "proximo", id: "fichaProximo" }, h("span", { class: "casa-t-2" }, "Próximo paso"), h("b", {}, x.campos.ProximoPaso ? capturado(x.campos.ProximoPaso) : ctx.hoy.sinPaso(x)),
      x.campos.FechaProximoPaso ? h("span", { class: "casa-t-2" }, `${paso(Fm.dia(x.campos.FechaProximoPaso))}, ${Fm.fecha(x.campos.FechaProximoPaso)}`) : null, x.campos.ProximoPaso ? null : ctx.hoy.escribirPaso(x, { class: "casa-liga", id: "btnEscribirPaso" })) : null;
    return { titulo: nombreDe(x), sub: `${Fm.identificador("Oportunidades", x.id)}, ${x.campos.Title}`, contenido: [
      porCompletar("Oportunidades", x), sigue,
      ctx.puede("capturar") ? acciones(accionesDeOportunidad(x)) : null,
      h("p", { class: "motivo", id: "fichaSemaforo" }, h("span", { class: "fs-etq", "aria-hidden": "true" }, "Seguimiento:"), " ", insigniaSeguimiento(x), " ", h("span", { class: "casa-t-3" }, `al ${Fm.fechaDeDia(corte())}`)),
      h("p", { class: "motivo", id: "fichaMotivo" }, sem.motivo),
      // Sin monto no se ve en lo que puede entrar: se dice aquí, y se pone sin abrir los quince campos
      x.abierta && x.anualizado == null ? h("p", { class: "motivo", id: "fichaSinMonto" }, "Todavía no tiene monto, así que no suma en lo que puede entrar. ", ctx.puede("capturar") ? liga("Poner el monto", () => ctx.formulario("Oportunidades", x, null, { intencion: "monto" }), { id: "btnPonerMonto" }) : null) : null,
      h("h3", {}, "Actividades"),
      acts.length ? h("ul", { class: "historial" }, acts.map(a => h("li", {}, capturado(a.campos.Title), h("small", {}, [`${a.campos.TipoActividad}, ${Fm.fecha(a.campos.Fecha)}`, a.responsable].filter(Boolean).join(". "))))) : h("p", { class: "casa-nota" }, "No hay actividades registradas para esta oportunidad."),
      h("h3", {}, "Datos"), listaDefinicion([...con, ...derivados]), noCapturado(sin),
      x.abierta ? h("details", { class: "desplegado", id: "fichaReglaSemaforo" }, h("summary", {}, "Cómo se calcula el semáforo"), h("p", { class: "casa-nota" }, `${M.reglasSemaforo(D().umbrales).Resumen} ${M.REGLAS_SEMAFORO.ProximoPaso}`)) : null,
      seccionHistoria("Oportunidades", id), pieAuditoria(x)] };
  }

  function deCuenta(id) {
    const x = D().cuentaPorId.get(id);
    if (!x) return null;
    const { con, sin } = camposFicha("Cuentas", x);
    const ops = D().oportunidades.filter(o => o.campos.Cuenta === x.id);
    const cts = D().contratos.filter(c => c.campos.Cuenta === x.id);
    const ks = D().contactosPermitidos ? D().contactos.filter(k => k.campos.Cuenta === x.id) : null;
    return { titulo: x.nombre, sub: [Fm.identificador("Cuentas", x.id), x.campos.TipoCuenta].filter(Boolean).join(", "), contenido: [
      porCompletar("Cuentas", x),
      ctx.puede("capturar") ? acciones([
        boton("Registrar actividad", () => ctx.formulario("Actividades", null, { Cuenta: x.id }), true),
        boton("Nueva oportunidad", () => ctx.formulario("Oportunidades", null, { Cuenta: x.id, Responsable: x.campos.ResponsableCuenta })),
        boton("Agregar contacto", () => ctx.formulario("Contactos", null, { Cuenta: x.id })),
        boton("Editar cuenta", () => ctx.formulario("Cuentas", x))
      ]) : null,
      listaDefinicion(con), noCapturado(sin), seccionHistoria("Cuentas", id),
      h("h3", {}, "Contactos"),
      ks == null ? h("p", { class: "casa-aviso" }, "Los contactos son datos personales: sólo los ven Registra y Administra.")
        : ks.length ? h("ul", { class: "historial" }, ks.map(k => h("li", {}, h("button", { type: "button", class: "casa-liga", onclick: () => abrirRegistro("Contactos", k.id) }, k.campos.Title), h("small", {}, [k.campos.Puesto, k.campos.PapelDecision].filter(Boolean).join(", "))))) : h("p", { class: "casa-nota" }, "Sin contactos registrados."),
      h("h3", {}, "Oportunidades"), ops.length ? tablaElementos(ops, { campo: "anualizado", nombre: o => o.campos.Title }) : h("p", { class: "casa-nota" }, "Sin oportunidades."),
      h("h3", {}, "Contratos"), cts.length ? tablaElementos(cts, { campo: "monto", nombre: c => c.campos.Title }) : h("p", { class: "casa-nota" }, "Sin contratos."),
      pieAuditoria(x)] };
  }

  function deContrato(id) {
    const x = D().contratos.find(c => c.id === id);
    if (!x) return null;
    const { con, sin } = camposFicha("Contratos", x);
    return { titulo: nombreDe(x), sub: `${Fm.identificador("Contratos", x.id)}, ${x.campos.Title}`, contenido: [
      porCompletar("Contratos", x),
      ctx.puede("capturar") ? acciones([
        x.activo ? boton("Renovar", () => ctx.formulario("Contratos", x, null, { intencion: "renovar" }), true) : null,
        x.activo ? boton("Terminar", () => ctx.formulario("Contratos", x, null, { intencion: "terminar" })) : null,
        boton("Editar contrato", () => ctx.formulario("Contratos", x), !x.activo)
      ]) : null,
      listaDefinicion([...con, ["Honorario anualizado", x.anualizado != null ? Fm.milesDe(x.anualizado, x.moneda) : "Sin monto"], ["Tiempo para el vencimiento", x.diasAlVencimiento == null ? "Sin fecha" : x.diasAlVencimiento < 0 ? `Venció hace ${Fm.plural(-x.diasAlVencimiento, "día", "días")}` : Fm.plural(x.diasAlVencimiento, "día", "días")]]),
      noCapturado(sin), seccionHistoria("Contratos", id), pieAuditoria(x)] };
  }

  function deContacto(id) {
    const x = D().contactosPermitidos && D().contactos.find(c => c.id === id);
    if (!x) return null;
    const { con, sin } = camposFicha("Contactos", x);
    return { titulo: x.campos.Title, sub: [Fm.identificador("Contactos", x.id), x.cuenta?.nombre].filter(Boolean).join(", "), contenido: [
      porCompletar("Contactos", x),
      ctx.puede("capturar") ? acciones([
        x.cuenta && x.campos.Activo !== false ? boton("Registrar actividad", () => ctx.formulario("Actividades", null, { Cuenta: x.campos.Cuenta, Contacto: x.id }), true) : null,
        boton("Editar contacto", () => ctx.formulario("Contactos", x), !x.cuenta || x.campos.Activo === false)
      ]) : null,
      listaDefinicion(con), noCapturado(sin), seccionHistoria("Contactos", id), pieAuditoria(x)] };
  }

  /* ---------- Abrir una ficha y cambiarla de día ---------- */
  const ARMAR = { Oportunidades: deOportunidad, Cuentas: deCuenta, Contratos: deContrato, Contactos: deContacto };
  // El día que enseña la ficha, o nulo si es hoy. Desde una comparación, la segunda fecha o el día que se eligió en la historia
  const diaVisto = () => (propia ? (propia.D.pasado ? propia.dia : null) : S.comparacion ? (S.D.pasado ? S.comparacion.a : null) : S.dia);
  // armar(): lo que dice la ficha con los datos que se ven en ese momento, o nulo si no hay nada que enseñar. foto: los datos con que se abre, si no
  // son los de la página. fija: no se puede volver a armar en otro día
  function mostrarFicha(armar, { lista = null, id = null, foto = null, fija = false } = {}) {
    if (!panelAbierto()) { propia = foto; historias.clear(); }
    const c = armar();
    if (!c) return;
    tiempo.pausar();
    vuelta++; ancla = null;
    actual = fija ? null : { armar, lista, id, titulo: c.titulo, sub: c.sub };
    abrirPanel(c.titulo, c.sub, lineaDia(fija), c.contenido);
  }
  const abrirRegistro = (lista, id, foto = null) => mostrarFicha(() => ARMAR[lista](Number(id)), { lista, id: Number(id), foto });
  // Un renglón de la comparación se lee en la segunda fecha; el que ya no está en ella, en la primera
  const abrirCambio = c => abrir(c.despues || c.antes, c.despues ? null : S.comparacion.antes);

  // El cajón tapa la cinta: la ficha dice de qué día es y ofrece volver. Desde una comparación no: volver la quitaría
  function lineaDia(sinBoton) {
    const dia = diaVisto();
    return dia && h("div", { class: "casa-aviso", id: "fichaDia" }, h("p", {}, tiempo.textos().asiEstaba(dia, tiempo.completaDesde())), sinBoton || S.comparacion ? null : botonHoy());
  }
  const botonHoy = () => h("button", { type: "button", class: "casa-boton", id: "btnFichaHoy", onclick: () => ctx.volverAHoy() }, "Volver a hoy");
  // El registro se dio de alta después del día que se ve: se dice cuándo, y su historia sigue ahí para ir a otro día
  function noExistia() {
    const alta = leerHistoria(actual.lista, actual.id).pasos?.[0], creado = alta && tiempo.diaDePaso(alta);
    return { titulo: actual.titulo, sub: actual.sub, contenido: [
      h("p", { class: "motivo", id: "noExistia" }, tiempo.textos().noExistia(diaVisto(), creado)),
      acciones([creado ? boton(`Ver el ${tiempo.largo(creado)}`, () => verDia(creado), true) : null, S.comparacion ? null : botonHoy()]),
      seccionHistoria(actual.lista, actual.id)] };
  }
  // La ficha abierta, con los datos que ahora se ven. Devuelve si se pudo: una lista no se vuelve a armar
  function rehacer() {
    const c = actual?.armar(), otra = !c && actual?.lista ? noExistia() : null;
    if (!c && !otra) return false;
    if (c) Object.assign(actual, { titulo: c.titulo, sub: c.sub });
    cambiarPanel((c || otra).titulo, (c || otra).sub, c ? lineaDia() : null, (c || otra).contenido);
    if (ancla) {
      const caja = $("#drCuerpo"), li = $$("#fichaHistoria li:not(.era-h-corte)")[ancla.indice];
      if (li) caja.scrollTop += li.getBoundingClientRect().top - ancla.arriba;
      tiempo.enfocarPaso(caja); // «Ver ese día» ya no está: ahí dice que es el día que se ve
      ancla = null;
    }
    return true;
  }

  /* ---------- Historia de un registro ---------- */
  // Los pasos se piden al abrir la ficha y sirven para cualquier día. Llegan completos: el módulo común separa los que son posteriores al que se ve
  function leerHistoria(lista, id, otraVez = false) {
    const clave = `${lista} ${id}`;
    if (historias.has(clave) && !otraVez) return historias.get(clave);
    const mia = { pasos: null, falla: null };
    historias.set(clave, mia);
    tiempo.pasos({ tipo: REGISTROS[lista].tipo, id }).then(p => { mia.pasos = p; }, e => { console.warn("Historia:", e?.codigo || e?.estado || e); mia.falla = mensajeFlujo(e); }).then(() => {
      if (historias.get(clave) !== mia || actual?.lista !== lista || actual.id !== id) return;
      // La respuesta puede llegar cuando la ficha ya está armada y todavía no entra al cajón: se pinta en su caja, esté o no a la vista
      if (panelAbierto() && $("#noExistia")) rehacer(); else pintarHistoria(cajaHistoria, lista, id);
    });
    return mia;
  }
  function seccionHistoria(lista, id) {
    if (!tiempo.hay()) return null; // quien no ve otro día no la tiene, y con los flujos de Power Automate no hay historia que leer
    return cajaHistoria = pintarHistoria(h("div", { id: "fichaHistoria" }), lista, id);
  }
  function pintarHistoria(caja, lista, id) {
    const { pasos, falla } = leerHistoria(lista, id), traducir = () => traducirPasos(pasos, { esquema: ctx.esquema, nombrar: crearNombres(D(), ...tiempo.conocidos()), conContactos: D().contactosPermitidos })
      .map(p => ({ ...p, campos: p.campos?.map((c, i) => i ? { ...c, nombre: `\n${c.nombre || c.campo}` } : c) })); // cada cambio en su renglón: ui/sistema.css respeta el salto
    return vaciar(caja, h("h3", {}, "Historia"),
      pasos ? tiempo.historia({ pasos: traducir(), dia: diaVisto(), creado: textoDeAlta(lista, pasos), verDia })
        : falla ? [h("p", { class: "casa-nota", role: "alert" }, `No se pudo leer la historia. ${falla}`), boton("Volver a intentar", () => { leerHistoria(lista, id, true); pintarHistoria(caja, lista, id); $("#drCerrar").focus(); })]
          : h("p", { class: "casa-nota" }, "Leyendo la historia…"));
  }
  // «Ver ese día»: la página va a ese día con la ficha abierta. Al comparar, sólo cambia la ficha
  async function verDia(dia) {
    const esta = ++vuelta, ficha = actual, pulsado = document.activeElement?.closest("#drCuerpo button"), li = pulsado?.closest("#fichaHistoria li");
    $("#fallaDia")?.remove();
    ancla = li ? { indice: $$("#fichaHistoria li:not(.era-h-corte)").indexOf(li), arriba: li.getBoundingClientRect().top } : null;
    const texto = pulsado?.textContent, espera = setTimeout(() => { if (pulsado && esta === vuelta) pulsado.textContent = "Leyendo…"; }, 300);
    try {
      const foto = await tiempo.fichaEn(dia);
      if (esta !== vuelta || actual !== ficha || !panelAbierto()) return;
      if (S.comparacion) { propia = foto; await fundirHacia("otra", rehacer); }
      else if (ancla) { ancla = null; tiempo.enfocarPaso($("#drCuerpo")); } // ya era el día que se ve: nada cambió
    } catch (e) {
      if (esta !== vuelta || !e.message) return;
      ancla = null;
      // Junto a lo que se pulsó; el botón sigue ahí para repetirlo
      (li || $("#drCuerpo .dr-acciones")).append(h("p", { class: "aviso-ficha", id: "fallaDia", role: "alert" }, `No se pudo leer el ${tiempo.largo(dia)}. ${e.message}`));
    } finally {
      clearTimeout(espera);
      if (pulsado?.isConnected) pulsado.textContent = texto;
    }
  }

  return {
    abrirCifra, abrirLista, abrirCambio, mostrarFicha, tablaElementos, abrir,
    abrirOportunidad: id => abrirRegistro("Oportunidades", id), abrirCuenta: id => abrirRegistro("Cuentas", id), abrirContrato: id => abrirRegistro("Contratos", id), abrirContacto: id => abrirRegistro("Contactos", id),
    // La página cambió de día: la ficha, con ella
    repintarFicha: () => { propia = null; return rehacer(); },
    // El cajón tampoco guarda lo que decía, aunque no se vea; al que sigue abierto sólo se le quita la historia
    olvidarFichas: () => {
      cajaHistoria?.remove();
      if (!panelAbierto()) { olvidarOrigen(); for (const e of $$("#drTitulo, #drSub, #drCuerpo")) vaciar(e); }
      vuelta++; actual = null; propia = null; ancla = null; cajaHistoria = null; historias.clear();
    }
  };
}
