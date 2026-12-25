// Máquina del tiempo en la página: ver el sistema como estaba al terminar un día y comparar dos. La cinta, la vista de la comparación y la
// historia de un registro son del módulo común (vendor/tiempo; contrato en plataforma/tiempo/CONTRATO.md). Aquí se lee cada día, se cambia lo
// que la página enseña y se elige la zona que se funde (mapa del director, plataforma/tiempo/DISENO.md, sección 8). Sólo existe con la API: los
// flujos de Power Automate no guardan historia que se pueda consultar. Y sólo para quien ve otro día (VEN_OTRO_DIA en src/modelo.js): a los demás la
// página no les enseña nada de esto ni lo pide; la API lo rechaza por su cuenta.
import { h, vaciar, $, fundir, fundirHacia, panelAbierto, cerrarPanel } from "../dom.js";
import { mensajeFlujo } from "../flujos.js";
import * as C from "../comparacion.js";

const MAX_FOTOS = 8;
const SOLO_ADMINISTRA = "Ver otro día es sólo para el administrador del sistema.";

// app: lo de la página que se usa aquí (src/app.js). ponerEstado cambia los datos que se ven; pintarEstado los enseña
export function crearTiempo(ctx, app) {
  const { S, M, Fm } = ctx;
  const T = () => globalThis.eraTiempo;
  const abierta = () => document.documentElement.classList.contains("era-t-abierta");
  let cinta = null, marco = null; // la cinta del módulo común y su elemento, que sale de la página cuando entra quien no ve otro día
  // Los días que ya se leyeron: uno que terminó no cambia, así que regresar a él no lo vuelve a pedir. El de hoy no se guarda
  const fotos = new Map();
  let deHoy = null;        // los últimos datos de hoy que se vieron: dan nombre a lo que se dio de alta después del día que se ve
  let porLeer = false;     // se guardó algo mientras se leía hoy: esa lectura ya no sirve
  let otraPersona = false; // se lee lo mismo para otra persona: ese cambio no lleva fundido, como en hoy
  let motivo = "";         // por qué falló la última lectura

  const existe = () => ctx.flujos.conHistoria && !!T();
  const permitido = () => existe() && !!S.sesion && S.permisos.otroDia;
  const hoy = () => cinta.datos().hoy;
  const volver = () => cinta.cerrar();

  /* ---------- Leer ---------- */
  // Toda lectura de otro día pasa por aquí. Si la API dice que la cuenta no lo ve, su rol cambió con la página abierta: deja de ofrecerse
  async function pedir(leer) {
    const sesion = S.sesion;
    try { return await leer(); }
    catch (e) { if (e?.estado === 403 && S.sesion === sesion && permitido()) await quitarPermiso(); throw e; }
  }
  const pasos = cuales => pedir(() => ctx.flujos.pasos(cuales));
  // Un día como quedó al terminar, con los mismos permisos de hoy. Con «al» cada registro trae la hora de su versión, también si el día es hoy
  async function leerFoto(dia) {
    const guardada = fotos.get(dia);
    if (guardada) { fotos.delete(dia); fotos.set(dia, guardada); return guardada; } // la que se acaba de usar es la última en salir
    const sesion = S.sesion, pasado = dia < hoy(), corte = Fm.dia(dia);
    const crudo = await pedir(() => ctx.flujos.consultar({ conContactos: S.permisos.verContactos, al: dia }));
    const foto = { dia, corte, crudo, D: app.preparar(crudo, { corte, pasado }) };
    if (pasado && S.sesion === sesion) { fotos.set(dia, foto); if (fotos.size > MAX_FOTOS) fotos.delete(fotos.keys().next().value); }
    return foto;
  }
  async function leerHoy() {
    let crudo;
    do { porLeer = false; crudo = await ctx.flujos.consultar({ conContactos: S.permisos.verContactos }); } while (porLeer);
    return { crudo, corte: S.hoy, D: app.preparar(crudo, { corte: S.hoy }), dia: null, comparacion: null };
  }
  async function leerComparacion(de, a, unDia) {
    const [antes, despues, crudos] = await Promise.all([leerFoto(de), leerFoto(a), pasos({ de, a })]);
    const nombrar = C.crearNombres(despues.D, antes.D, deHoy), conContactos = despues.D.contactosPermitidos;
    const traducidos = C.traducirPasos(crudos, { esquema: ctx.esquema, nombrar, conContactos });
    // La cifra que la persona eligió se conserva al cambiar las fechas
    return { ...despues, dia: null, comparacion: { de, a, unDia, antes, despues, pasos: traducidos, nombrar, conContactos, clave: S.comparacion?.clave ?? null } };
  }
  // La persona puede elegir otro día mientras se lee: entonces ya no se pinta nada. Si cambió de persona, el día se lee otra vez con su permiso
  async function leerYMostrar(modo, leer) {
    while (permitido()) {
      const sesion = S.sesion;
      let estado = null, falla = null;
      try { estado = await leer(); } catch (e) { falla = e; }
      if (!modo.vigente()) return;
      if (S.sesion !== sesion) continue;
      if (falla) throw explicar(falla);
      // La biblioteca avisa aquí si el cambio no se pudo pintar: la cinta lo dice y la fecha regresa a la que se ve
      try { await mostrar(estado, modo); } catch (e) { console.error("Máquina del tiempo:", e); throw new Error(mensajeFlujo(e)); }
      return;
    }
  }
  // La cinta dice qué no se pudo leer; aquí va el porqué, con las palabras del resto del sistema
  function explicar(e) {
    console.warn("Máquina del tiempo:", e?.codigo || e?.estado || e);
    motivo = mensajeFlujo(e);
    if (e?.estado === 401) ctx.avisar(motivo, { falla: "tiempo", accion: { texto: "Iniciar sesión", hacer: ctx.iniciarSesion } });
    // Al cambiar de persona la página ya no tiene los datos de la anterior
    if (!S.D && cinta.enPasado()) app.estadoPagina("No se pudieron leer los datos", motivo, { boton: { texto: "Volver a intentar", accion: () => cinta.repetir() } });
    return new Error(motivo);
  }

  /* ---------- Enseñar ---------- */
  // Los datos cambian antes de elegir la zona: si ese día no hay nada con los filtros puestos, cambia toda la sección. Al arrastrar y al reproducir
  // no hay fundido. Con una ficha abierta cambian juntas la página y la ficha, que se queda en su lugar, como al pasar de una ficha a otra; una que no se
  // puede volver a armar se cierra. «Reportar un problema» no es de ningún día: lo que se está escribiendo no se toca
  function mostrar(estado, { arrastrando, reproduciendo }) {
    const sinDatos = !S.D, comparaba = !!S.comparacion;
    if (estado.D === S.D && !comparaba && !estado.comparacion) return Promise.resolve(); // ese día ya es el que se ve
    if (S.D && !ctx.enPasado()) deHoy = S.D;
    app.ponerEstado(estado);
    const cambio = () => { app.pintarEstado(); if (panelAbierto() && !ctx.reportando() && !ctx.repintarFicha()) cerrarPanel(); };
    if (arrastrando || reproduciendo || otraPersona) return cambio();
    if (sinDatos || ctx.reportando()) return fundir(cambio);
    if (panelAbierto()) return fundirHacia("otra", cambio);
    if (comparaba || S.comparacion || S.vista === "registro") return fundir(cambio, $("#principal"));
    return ctx.fundirZona(cambio, "#opCuerpo");
  }
  const ver = (dia, modo) => leerYMostrar(modo, async () => (dia ? { ...await leerFoto(dia), comparacion: null } : leerHoy()));
  const comparar = (de, a, modo) => leerYMostrar(modo, async () => {
    const estado = await leerComparacion(de, a, modo.unDia);
    // «Nuevo registro» no se compara: la comparación se abre en el tablero
    if (modo.vigente() && S.vista === "registro") app.irASeccion("tablero");
    return estado;
  });

  // La comparación toma el lugar de la sección. Las dos fechas están completas en la memoria: al cambiar de sección o de filtros se vuelve a
  // armar sin leer nada
  function pintarComparacion(titulo) {
    const c = S.comparacion, v = $("#v-comparacion"), conFoco = v.contains(document.activeElement), t = T();
    const partes = C.listasDeSeccion(S.vista, ctx.listaDeRegistros()).map(lista => C.parteDe(lista, { antes: c.antes.D, despues: c.despues.D, pasos: c.pasos, filtros: { ...S.filtros },
      esquema: ctx.esquema, nombrar: c.nombrar, conContactos: c.conContactos, abrir: ctx.abrirCambio }));
    vaciar(v, h("p", { class: "solo-impresion" }, `${titulo}. ${t.textos.comparacion} Filtros: ${ctx.textoFiltros()}.`),
      t.comparacion({ de: c.de, a: c.a, hoy: hoy(), primer_dia: cinta.datos().primer_dia, unDia: c.unDia, partes, clave: C.cifraInicial(partes, t.comparar, c.clave),
        filtros: M.hayFiltros(S.filtros), alQuitarFiltros: () => ctx.quitarFiltros(), alCambiarFechas: (de, a) => cinta.comparar(de, a), alElegir: clave => { c.clave = clave; } }));
    // Lo que tenía el foco («Quitar filtros», «Comparar») se volvió a dibujar: pasa al título
    if (conFoco) $("h2", v).focus({ preventScroll: true });
  }
  // La línea de lectura de la cabecera y el título de la pestaña; en hoy no cambian
  const linea = () => (S.comparacion ? T().textos.comparacion : S.dia ? T().textos.asiEstaba(S.dia, cinta.datos().completa_desde) : null);
  const pestana = titulo => (S.dia ? T().textos.pestana(S.dia, titulo) : null);
  // En lugar de lo que escribe, una vez por pantalla. captura: la pantalla sólo sirve para capturar
  function soloLectura(captura = false) {
    const aviso = T().soloLectura(volver, captura);
    aviso.id = "soloConsulta"; // al repintar se reconoce por él
    return aviso;
  }

  /* ---------- Abrir, cerrar y cambiar de persona ---------- */
  const pintarBoton = () => { $("#btnOtroDia").hidden = !cinta || !permitido() || !S.D || abierta(); };
  // Quien no ve otro día no los pide: se entrega una historia vacía, con la que la cinta olvida la que tenía
  async function leerDias() {
    if (!permitido()) return { primer_dia: Fm.isoDeDia(S.hoy - 1), completa_desde: Fm.isoDeDia(S.hoy), hoy: Fm.isoDeDia(S.hoy), dias: [] };
    const sesion = S.sesion, dias = await pedir(ctx.flujos.dias);
    if (S.sesion !== sesion) throw new Error("Cambió la persona mientras se leían los días."); // los días con cambios dependen del permiso
    return dias;
  }
  // Los días con cambios se leen al abrir la cinta. hacer: abrirla o seguir la dirección de la página
  async function abrir(hacer) {
    const sesion = S.sesion;
    ctx.retirarAviso("tiempo");
    if (S.D) $("#actualizando").hidden = false;
    try { await hacer(); }
    catch (e) {
      if (S.sesion !== sesion || !permitido()) return;
      const accion = e?.estado === 401 ? { texto: "Iniciar sesión", hacer: ctx.iniciarSesion } : { texto: "Volver a intentar", hacer: () => abrir(hacer) };
      ctx.avisar(`No se pudo abrir otro día. ${mensajeFlujo(e)}`, { falla: "tiempo", accion });
    } finally { if (!S.cargando) $("#actualizando").hidden = true; }
  }
  function montar() {
    if (!existe()) return;
    // Va antes que el de la cinta: con «Atrás» o «Adelante» hacia una fecha, quien no ve otro día se queda en hoy y la cinta no se entera
    window.addEventListener("popstate", e => { if (permitido()) return; e.stopImmediatePropagation(); if (S.sesion) sinFecha(); });
    ponerCinta();
  }
  // La cinta se hace cuando entra la primera persona que ve otro día, y una sola vez: escucha la dirección mientras la página está abierta
  function ponerCinta() {
    if (!permitido()) return;
    const raiz = $("#cuerpo"), boton = $("#btnOtroDia");
    if (cinta) { raiz.append(marco); return; }
    // «Adelante» la abre sin mover el foco. Si estaba en el botón, se pierde al quitarlo: pasa a la fecha
    let enBoton = false;
    const leer = () => { enBoton = document.activeElement === boton; return leerDias(); };
    const alAbrir = () => { pintarBoton(); if (enBoton && document.activeElement === document.body) $(".era-t-dia").focus({ preventScroll: true }); };
    cinta = T().crear({ raiz, boton, leerDias: leer, ver, comparar, alAbrir, alCerrar: pintarBoton });
    marco = $(".era-tiempo", raiz);
    boton.addEventListener("click", () => { if (permitido()) abrir(() => cinta.abrir()); });
  }
  // Una liga con fecha abierta por quien no ve otro día: la página se queda en hoy y lo dice
  const avisarQueNo = () => ctx.avisar(SOLO_ADMINISTRA, { falla: "tiempo" });
  const fechaDeLaLiga = () => T().esDia(new URLSearchParams(location.search).get("dia"));
  function sinFecha() { if (fechaDeLaLiga()) { quitarFecha(); avisarQueNo(); } }
  function quitarFecha() {
    const u = new URL(location.href);
    for (const k of ["dia", "hasta"]) u.searchParams.delete(k);
    if (u.href !== location.href) history.replaceState(history.state, "", u);
  }
  const leyendo = () => app.estadoPagina("Leyendo los datos", "Se leen los registros como estaban ese día.", { progreso: true });
  // Al abrir la página con un día en la dirección. Devuelve si ya hay datos a la vista; si no, la página lee los de hoy
  async function arrancar() {
    if (!existe() || !fechaDeLaLiga()) return false;
    if (!permitido()) { sinFecha(); return false; }
    leyendo();
    await abrir(() => cinta.arrancar());
    return !!S.D;
  }
  function olvidar() { fotos.clear(); deHoy = null; ctx.olvidarFichas(); }
  // Otra persona puede ver otras cosas: nada de lo leído se queda, y el día o la comparación se leen otra vez con su permiso. Quien no ve otro día
  // regresa a hoy. Devuelve si aquí se atendió; en hoy la página lee como siempre
  async function cambiarPersona() {
    if (!permitido()) { await salir(); return false; }
    olvidar();
    ponerCinta();
    if (!cinta.enPasado()) return false;
    S.D = null; S.crudo = null; S.comparacion = null;
    vaciar($("#v-comparacion"));
    leyendo();
    await cinta.releer().catch(() => {}); // sin los días, la línea se queda como estaba
    otraPersona = true;
    try { await cinta.repetir(); } finally { otraPersona = false; }
    return true;
  }
  // La página deja el pasado sin leer nada, y de lo que se vio no queda nada: ni aquí, ni en las fichas, ni en la cinta, que sale de la página. El
  // módulo común no tiene cómo deshacerla: con la historia vacía olvida la que tenía, y la misma regresa cuando entra quien sí ve otro día
  async function terminar() {
    olvidar();
    Object.assign(S, { dia: null, comparacion: null, corte: S.hoy });
    document.body.dataset.tiempo = "hoy";
    vaciar($("#v-comparacion"));
    if (cinta) {
      await cinta.releer();
      await cinta.cerrar();
      marco.remove();
      quitarFecha();
    }
    pintarBoton();
  }
  // Lo mismo con la persona dentro: si estaba en otro día, tampoco se quedan los datos con que se pintó, y la página lee los de hoy
  async function salir() {
    const pasado = ctx.enPasado();
    if (pasado) cerrarPanel();
    await terminar();
    if (pasado) app.borrarDatos();
  }
  async function quitarPermiso() {
    S.permisos = { ...S.permisos, otroDia: false };
    await salir();
    avisarQueNo();
    if (!S.D) await ctx.recargar({ conservar: false });
    if (!document.activeElement?.offsetParent) $("#principal").focus({ preventScroll: true }); // lo tenía la cinta, que ya no está
  }

  /* ---------- Lo que usan las vistas y las fichas ---------- */
  // «Ver ese día» en una ficha. Devuelve los datos de ese día cuando no son los de la página, que sólo pasa al comparar: la comparación no se mueve.
  // En los demás casos la página va a ese día, con la ficha, y devuelve nulo. Falla con el motivo; vacío si la persona ya eligió otro día
  async function fichaEn(dia) {
    motivo = "";
    // El foco se queda en la ficha, que sigue abierta
    if (!abierta()) await cinta.abrir(null, true).catch(e => { throw new Error(mensajeFlujo(e)); });
    const cual = await cinta.fichaEn(dia);
    if (cual === false) throw new Error(motivo);
    if (!S.comparacion) return null;
    const fecha = cual || hoy();
    return fecha === S.comparacion.a ? null : leerFoto(fecha);
  }
  Object.assign(ctx, {
    lineaDeLectura: linea,
    // Una lista vacía porque no hay ninguno, o ese día no había, no por los filtros ni por la búsqueda
    sinRegistros: varios => (S.D[varios]?.length ? null : ctx.enPasado() ? T().textos.sinRegistros(varios) : `Todavía no hay ${varios}.`),
    // Lo que escribe o descarga: su aviso en otro día, y nada si el rol no lo tiene
    soloHoy: (permiso, hacer) => (!S.permisos[permiso] ? null : ctx.enPasado() ? soloLectura() : hacer()),
    avisoDeCaptura: () => soloLectura(true),
    // Lo que sólo se puede hacer en hoy, desde donde se esté
    enHoy: async hacer => { if (!ctx.enPasado() || await volver()) hacer(); },
    volverAHoy: volver,
    // Los datos de hoy, también mientras se ve otro día; nulo si la página se abrió en otro día y no los ha leído
    datosDeHoy: () => (ctx.enPasado() ? deHoy : S.D),
    tiempoDeFicha: {
      hay: () => !!cinta && permitido(), fichaEn, pasos,
      textos: () => T().textos, largo: dia => T().largo(dia), diaDePaso: p => T().diaDePaso(p), historia: cfg => T().historia(cfg), enfocarPaso: caja => T().enfocarPaso(caja),
      completaDesde: () => cinta.datos()?.completa_desde,
      // Donde se busca el nombre de lo que señala un paso: lo que está a la vista, hoy y los días ya leídos
      conocidos: () => [S.D, S.comparacion?.antes.D, deHoy, ...[...fotos.values()].map(f => f.D)],
      // Quien abre una ficha, escribe un reporte o imprime dejó de mirar la reproducción: se detiene en el día que está a la vista. Que está andando lo
      // dice su propio botón, también antes de que dé el primer paso
      pausar: () => { if (abierta() && marco?.querySelector(".era-t-linea [aria-label='Pausar']")) cinta.ir(cinta.dia() || hoy()); }
    }
  });
  return {
    montar, arrancar, pintarBoton, pintarComparacion, linea, pestana, cambiarPersona, terminar,
    dejarDeComparar: () => cinta.dejarDeComparar(),
    // Se guardó algo mientras se veía otro día: al volver a hoy se lee completo
    guardadoFuera: () => { porLeer = true; },
    // Con la cinta abierta en hoy, lo que se acaba de guardar también cuenta en sus barras
    contarOtraVez: () => { if (abierta()) cinta.releer().catch(() => {}); }
  };
}
