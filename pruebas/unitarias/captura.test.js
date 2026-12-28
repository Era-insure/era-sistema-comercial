// Qué pide el formulario, qué falta, qué propone la página, qué sigue después de guardar y cómo se junta lo guardado con lo que ya se tenía
// (src/captura.js); y lo que hay que mover en el día (porMover, en src/modelo.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as C from "../../src/captura.js";
import * as M from "../../src/modelo.js";
import { columnasDeLista } from "../../src/datos.js";
import { RESERVADAS } from "../../src/flujos.js";
import { dia } from "../../src/formato.js";

const esquema = JSON.parse(readFileSync(new URL("../../esquema/listas.json", import.meta.url), "utf8"));
const columnas = lista => columnasDeLista(esquema, lista).filter(c => !RESERVADAS.has(c.interno) && !c.retirado);
const LISTAS = ["Oportunidades", "Cuentas", "Contactos", "Actividades", "Contratos"];
const CORTE = dia("2026-12-24"); // jueves

test("formulario: ninguna columna se pierde ni se repite, y lo obligatorio nunca queda plegado", () => {
  for (const lista of LISTAS) {
    const cols = columnas(lista), { grupos, primero, despues } = C.acomodar(lista, cols);
    assert.ok(grupos.every(([pregunta, L]) => pregunta && L.length), `${lista}: cada columna tiene su pregunta y sus campos`);
    assert.deepEqual([...primero, ...despues].map(c => c.interno).sort(), cols.map(c => c.interno).sort(), lista);
    assert.deepEqual(despues.filter(c => c.obligatorio).map(c => c.interno), [], `${lista}: obligatorio dentro de «Más datos»`);
  }
  // Una columna nueva del esquema se ve aunque nadie la haya acomodado
  const nueva = { interno: "Nueva", visible: "Nueva", tipo: "texto" };
  assert.ok(C.acomodar("Cuentas", [...columnas("Cuentas"), nueva]).primero.includes(nueva));
  // Los catálogos no se acomodan: van como los trae el esquema
  assert.deepEqual(C.acomodar("CatalogoEtapas", columnas("CatalogoEtapas")).despues, []);
});

test("qué falta: lo obligatorio del esquema y lo que exige la etapa, y nada más", () => {
  const cols = columnas("Oportunidades"), base = { Title: "x", Cuenta: 1, Etapa: "Identificado", Responsable: 11 };
  assert.deepEqual(C.faltantes("Oportunidades", cols, base), ["ProximoPaso", "FechaProximoPaso"]);
  assert.deepEqual(C.faltantes("Oportunidades", cols, { ...base, ProximoPaso: "Llamar", FechaProximoPaso: "2026-12-30" }), []);
  assert.deepEqual(C.faltantes("Oportunidades", cols, { ...base, Etapa: "Cerrado ganado" }), ["HonorarioEsperado", "TipoIngreso", "FechaEsperadaCierre"]);
  assert.deepEqual(C.faltantes("Oportunidades", cols, { ...base, Etapa: "Cerrado perdido", Responsable: null }), ["MotivoPerdida", "Responsable"]);
  assert.deepEqual(C.faltantes("Cuentas", columnas("Cuentas"), { Title: "x", Relacion: "Prospecto" }), ["TipoCuenta", "Pais", "ResponsableCuenta"]);
  // La misma cuenta que hace el formulario al revisar: un cero es un dato
  assert.deepEqual(C.faltantes("Oportunidades", cols, { ...base, Etapa: "Cerrado ganado", HonorarioEsperado: 0, TipoIngreso: "Una sola vez", FechaEsperadaCierre: "2027-01-01" }), []);
});

test("por completar: sólo lo marcado, con lo que le falta a cada uno, y las oportunidades primero", () => {
  const D = { cuentas: [{ id: 1, campos: { Title: "a", Relacion: "Cliente", Pais: "México", TipoCuenta: "Broker", CompletarDatos: true } }, { id: 2, campos: { Title: "b" } }],
    oportunidades: [{ id: 7, campos: { Title: "o", Cuenta: 1, Etapa: "Identificado", Responsable: 11, CompletarDatos: true } }], contratos: [], actividades: [], contactos: null };
  assert.deepEqual(C.porCompletar(D, columnas).map(p => [p.lista, p.x.id, p.faltan]), [["Oportunidades", 7, ["ProximoPaso", "FechaProximoPaso"]], ["Cuentas", 1, ["ResponsableCuenta"]]]);
});

test("por completar con filtros: lo que los cumple, y las cuentas y los contactos, por sus oportunidades y contratos", () => {
  const x = (id, Cuenta, pais, etapa) => ({ id, f: { pais, etapa }, campos: { Cuenta, CompletarDatos: true } });
  const D = { cuentas: [1, 2, 3].map(id => ({ id, campos: { CompletarDatos: true } })), contactos: [x(5, 1), x(6, 3)],
    oportunidades: [x(7, 1, "México", "Identificado"), x(8, 2, "Chile", "Identificado")], contratos: [x(9, 1, "México")], actividades: [x(10, 2, "Chile")] };
  const con = filtros => Object.fromEntries(C.LISTAS_POR_COMPLETAR.map(l => [l, C.porCompletar(M.conFiltros(D, filtros), columnas).filter(p => p.lista === l).map(p => p.x.id)]));
  assert.deepEqual(con({}), { Oportunidades: [7, 8], Cuentas: [1, 2, 3], Contratos: [9], Actividades: [10], Contactos: [5, 6] });
  assert.deepEqual(con({ pais: "México" }), { Oportunidades: [7], Cuentas: [1], Contratos: [9], Actividades: [], Contactos: [5] });
  assert.deepEqual(con({ etapa: "Identificado" }), { Oportunidades: [7, 8], Cuentas: [1, 2], Contratos: [], Actividades: [], Contactos: [5] }, "un contrato y una actividad no tienen etapa");
});

test("intenciones: cada una enseña lo suyo y propone lo que ya se sabe", () => {
  const de = C.INTENCIONES;
  assert.deepEqual(de.etapa.campos({ Etapa: "Identificado" }), ["Etapa", "ProximoPaso", "FechaProximoPaso"]);
  assert.deepEqual(de.etapa.campos({ Etapa: "Cerrado perdido" }), ["Etapa", "MotivoPerdida", "Competidor"]);
  assert.deepEqual(de.etapa.campos({ Etapa: "Negociación" }).slice(0, 4), ["Etapa", "HonorarioEsperado", "TipoIngreso", "FechaEsperadaCierre"]);
  assert.deepEqual([de.paso.campos({ Etapa: "Negociación" }), de.paso.pide], [["ProximoPaso", "FechaProximoPaso"], ["ProximoPaso"]]);
  assert.deepEqual([de.renovar.propone(), de.terminar.propone(), de.cliente.propone()], [{ EstadoContrato: "Vigente" }, { EstadoContrato: "Terminado" }, { Relacion: "Cliente" }]);
  // Lo que proponen son opciones que existen
  const opcion = (lista, k) => columnas(lista).find(c => c.interno === k).opciones;
  assert.ok(opcion("Contratos", "EstadoContrato").includes("Vigente") && opcion("Contratos", "EstadoContrato").includes("Terminado") && opcion("Cuentas", "Relacion").includes("Cliente"));
});

test("fechas a un clic: siempre un día hábil, también al pasar de mes", () => {
  const de = iso => C.fechasRapidas(dia(iso)).map(f => [f.texto, f.iso]);
  assert.deepEqual(de("2026-12-24"), [["Mañana", "2026-12-25"], ["En una semana", "2026-12-31"], ["En dos semanas", "2027-01-07"], ["En un mes", "2027-01-25"]]); // el 24 de enero es domingo
  assert.deepEqual(de("2026-12-25")[0], ["El lunes", "2026-12-28"]); // viernes
  assert.deepEqual(de("2026-12-26").slice(0, 2), [["El lunes", "2026-12-28"], ["En una semana", "2027-01-04"]]); // sábado
  assert.equal(de("2027-01-31")[3][1], "2027-03-01"); // no hay 31 de febrero: el 28, que es domingo, pasa al lunes
  for (let d = CORTE; d < CORTE + 400; d++) for (const f of C.fechasRapidas(d)) assert.ok(![0, 6].includes(new Date(f.dia * 864e5).getUTCDay()) && f.dia > d, f.iso);
  assert.deepEqual([C.unAnioMas("2026-12-31"), C.unAnioMas("2028-02-29"), C.unAnioMas(null)], ["2027-12-31", "2029-02-28", null]);
});

test("con quién se habla: la persona principal, la de la última actividad o la única de la cuenta; nunca una inactiva ni de otra cuenta", () => {
  const k = (id, Cuenta, Activo = true) => ({ id, campos: { Cuenta, Activo } }), o = (id, Cuenta, ContactoPrincipal = null) => ({ id, campos: { Cuenta, ContactoPrincipal } }), a = (id, Cuenta, Oportunidad, Contacto, Fecha) => ({ id, campos: { Cuenta, Oportunidad, Contacto, Fecha } });
  const D = { contactos: [k(1, 1), k(2, 1), k(3, 2), k(4, 3, false), k(5, 3)], oportunidades: [o(10, 1, 2), o(11, 1), o(12, 1, 3)], actividades: [a(1, 1, 11, 1, "2026-12-01"), a(2, 1, 11, 2, "2026-12-05"), a(3, 1, null, 1, "2026-12-20")] };
  const quien = (Cuenta, Oportunidad = null) => C.contactoProbable(D, { Cuenta, Oportunidad });
  assert.deepEqual([quien(1, 10), quien(1, 11), quien(1), quien(2), quien(3), quien(9), quien(1, 12)], [2, 2, 1, 3, 5, null, null]);
});

test("para no repetir: cuentas que se parecen y la oportunidad abierta del mismo servicio", () => {
  const cuentas = ["Seguros Valle Alto", "Aseguradora Río Manso", "QRZ"].map((nombre, i) => ({ id: i + 1, nombre }));
  const de = (t, id) => C.cuentasParecidas(cuentas, t, id).map(c => c.nombre);
  assert.deepEqual([de("valle"), de("Río"), de("RIO MANSO"), de("Seguros Valle Alto de México"), de("Seguros Valle Alto", 1), de("QRZ Seguros")], [["Seguros Valle Alto"], [], ["Aseguradora Río Manso"], ["Seguros Valle Alto"], [], []]);
  const o = (id, Cuenta, Servicio, abierta) => ({ id, abierta, campos: { Cuenta, Servicio } }), L = [o(1, 1, 5, false), o(2, 1, 5, true), o(3, 2, 5, true)];
  assert.deepEqual([C.mismaOportunidad(L, { Cuenta: 1, Servicio: 5 })?.id, C.mismaOportunidad(L, { Cuenta: 1, Servicio: 5 }, 2)?.id, C.mismaOportunidad(L, { Cuenta: 1, Servicio: null })?.id, C.mismaOportunidad(L, { Cuenta: 1, Servicio: 6 })?.id], [2, undefined, undefined, undefined]);
});

test("lo que se guardó queda en los datos que ya se tenían, igual que lo diría una lectura completa", () => {
  const cols = columnasDeLista(esquema, "Oportunidades"), quien = { nombre: "Ana", oid: "a" }, comun = { lista: "Oportunidades", clave: "oportunidades", columnas: cols, quien, hoy: CORTE, ahora: "2026-12-24T18:00:00Z" };
  const x = { lista: "Oportunidades", id: 5, version: "2.0", etag: "2", creado: "2026-11-01", modificado: "2026-11-02", campos: { ...Object.fromEntries(cols.map(c => [c.interno, null])), Title: "o", Etapa: "Identificado", FechaEntradaEtapa: "2026-11-01", CompletarDatos: true } };
  const crudo = { oportunidades: [x], contactos: null };
  const cambio = C.conGuardado(crudo, { ...comun, respuesta: { id: 5, version: "3.0", etag: "3" }, campos: { ProximoPaso: "Llamar" } }).oportunidades[0];
  assert.deepEqual([cambio.version, cambio.etag, cambio.creado, cambio.campos.ProximoPaso, cambio.campos.FechaEntradaEtapa, cambio.campos.CompletarDatos, cambio.campos.RegistradoPorNombre], ["3.0", "3", "2026-11-01", "Llamar", "2026-11-01", false, "Ana"]);
  assert.equal(C.conGuardado(crudo, { ...comun, respuesta: { id: 5, version: "3.0", etag: 3 }, campos: { Etapa: "Primer contacto" } }).oportunidades[0].campos.FechaEntradaEtapa, "2026-12-24"); // mover de etapa cuenta desde hoy
  const alta = C.conGuardado(crudo, { ...comun, respuesta: { id: 6, version: "1.0", etag: "1" }, campos: { Title: "nueva", Etapa: "Identificado" } }).oportunidades;
  assert.deepEqual([alta.length, alta[1].id, alta[1].campos.FechaEntradaEtapa, alta[1].campos.Competidor, x.version, crudo.oportunidades.length], [2, 6, "2026-12-24", null, "2.0", 1]); // lo que ya se tenía no se toca
  assert.equal(C.conGuardado(crudo, { ...comun, lista: "Contactos", clave: "contactos", respuesta: { id: 1 }, campos: {} }), crudo); // quien no lee los contactos no los tiene
});

test("la lectura que confirma: sólo cuenta como distinta si cambió algún dato, versión o persona", () => {
  const c = (extra = {}) => ({ leidoEn: "a", usuarios: [{ id: 1, nombre: "Ana" }], cuentas: [{ id: 1, version: "1.0", etag: "1", modificado: "x", campos: { Title: "a" } }, { id: 2, version: "1.0", etag: "1", campos: { Title: "b" } }], contactos: null, oportunidades: [], actividades: [], contratos: [], catalogoEtapas: [], catalogoServicios: [], ...extra });
  const otra = c({ leidoEn: "b" }); otra.cuentas.reverse(); otra.cuentas[1].modificado = "y";
  assert.ok(C.mismosDatos(c(), otra));
  for (const extra of [{ usuarios: [{ id: 1, nombre: "Anna" }] }, { cuentas: [{ id: 1, version: "2.0", etag: "2", campos: { Title: "a" } }] }, { contactos: [] }]) assert.ok(!C.mismosDatos(c(), c(extra)));
});

test("qué sigue después de guardar: el paso siguiente del trabajo, con lo que ya se sabe", () => {
  const cuenta = (id, Relacion) => ({ id, nombre: `C${id}`, campos: { Relacion, ResponsableCuenta: 11 } }), cuentas = [cuenta(1, "Prospecto"), cuenta(2, "Cliente")];
  const o = (id, Cuenta, etapa, extra = {}) => ({ id, etapa, abierta: !etapa.startsWith("Cerrado"), cuenta: cuentas.find(c => c.id === Cuenta), campos: { Title: "Servicio", Cuenta, Etapa: etapa, Responsable: 16, ...extra } });
  const D = { cuentaPorId: new Map(cuentas.map(c => [c.id, c])), contactos: [{ id: 3, campos: { Cuenta: 1 } }], oportunidades: [o(10, 1, "Identificado"), o(11, 1, "Cerrado ganado", { TipoIngreso: "Mensual recurrente", HonorarioEsperado: 15000, Servicio: 4 }), o(12, 2, "Cerrado ganado")],
    contratos: [{ id: 20, activo: true, campos: { Cuenta: 1, OportunidadOrigen: 12 } }, { id: 21, activo: true, campos: { Cuenta: 2 } }, { id: 22, activo: false, campos: { Cuenta: 1 } }] };
  const de = (lista, id, alta = true) => C.queSigue(D, lista, id, { alta }).map(p => p.clave);
  assert.deepEqual([de("Cuentas", 1), de("Cuentas", 1, false), de("Contactos", 3), de("Oportunidades", 10), de("Oportunidades", 10, false), de("Oportunidades", 11, false), de("Oportunidades", 12, false), de("Contratos", 20), de("Contratos", 21), de("Contratos", 22), de("Actividades", 1)],
    [["contacto", "oportunidad"], [], ["actividad", "oportunidad"], ["actividad"], [], ["contrato"], [], ["cliente"], [], [], []]);
  assert.deepEqual(C.contratoDesde(D.oportunidades[1]).con, { Cuenta: 1, OportunidadOrigen: 11, Servicio: 4, ResponsableCuenta: 11, Title: "Servicio", TipoIngreso: "Mensual recurrente", Honorario: 15000, Moneda: "Dólares", EstadoContrato: "Vigente" });
});

test("una actividad y su oportunidad: se enseña lo que se puede mover, y lo que la etapa nueva no usa se borra", () => {
  const antes = { Etapa: "Reunión realizada", ProximoPaso: "x", FechaProximoPaso: "2026-12-01", HonorarioEsperado: null }, ver = e => C.verEnSeguimiento(antes, { ...antes, Etapa: e });
  assert.deepEqual(ver("Reunión realizada"), ["ProximoPaso", "FechaProximoPaso", "Etapa"]);
  assert.deepEqual(ver("Propuesta enviada"), ["ProximoPaso", "FechaProximoPaso", "Etapa", "HonorarioEsperado", "TipoIngreso", "FechaEsperadaCierre"]);
  assert.deepEqual(ver("Cerrado perdido"), ["Etapa", "MotivoPerdida", "Competidor"]);
  assert.deepEqual(C.sinLoQueNoUsa({ Etapa: "Cerrado ganado", ProximoPaso: "x", FechaProximoPaso: "2026-12-01", Title: "o" }), { Etapa: "Cerrado ganado", ProximoPaso: null, FechaProximoPaso: null, Title: "o" });
});

test("conflicto de versión: lo mío queda sobre lo vigente y se dice qué cambió la otra persona", () => {
  const cols = ["a", "b", "c", "d"].map(interno => ({ interno })), antes = { a: 1, b: "x", c: null, d: "z" };
  assert.deepEqual(C.sobreLaVigente(cols, antes, { a: 2, b: "y", c: "", d: "z" }, { a: 1, b: "w", c: "nuevo", d: "z" }),
    { valores: { a: 2, b: "y", c: "nuevo", d: "z" }, otra: [{ interno: "b", valor: "w", choca: true }, { interno: "c", valor: "nuevo", choca: false }] });
  assert.deepEqual(C.sobreLaVigente(cols, antes, { ...antes, b: "w" }, { ...antes, b: "w" }).otra, [{ interno: "b", valor: "w", choca: false }]); // las dos pusieron lo mismo
});

test("qué mover: cada cosa una vez, y sus cuentas son las de los pasos vencidos, el semáforo y los plazos; el año por delante suma cada cifra", () => {
  const op = (id, Etapa, FechaProximoPaso, entrada, extra = {}) => ({ id, creado: "2026-01-01T12:00:00Z", campos: { Title: `o${id}`, Cuenta: 1, Etapa, FechaProximoPaso, FechaEntradaEtapa: entrada, Responsable: 11, ...extra } });
  const ct = (id, FechaVencimiento, EstadoContrato = "Vigente") => ({ id, campos: { Title: `c${id}`, Cuenta: 1, FechaVencimiento, EstadoContrato, TipoIngreso: "Una sola vez", Honorario: 1000 } });
  const crudo = { cuentas: [{ id: 1, campos: { Title: "Cuenta" } }], contactos: null, usuarios: [{ id: 11, nombre: "Ana" }], actividades: [], catalogoServicios: [],
    catalogoEtapas: [["Identificado", true], ["Cerrado perdido", false]].map(([Title, EsAbierta], i) => ({ id: i + 1, campos: { Title, EsAbierta, Orden: i } })),
    oportunidades: [op(1, "Identificado", "2026-12-20", "2026-12-20"), op(2, "Identificado", "2026-12-24", "2026-12-20"), op(3, "Identificado", "2026-12-25", "2026-12-20"), op(4, "Identificado", "2027-01-10", "2026-11-01"), op(5, "Identificado", "2026-12-01", "2026-11-01"), op(6, "Cerrado perdido", "2026-12-01", "2026-11-01"), op(7, "Identificado", null, "2026-12-20")],
    contratos: [ct(1, "2027-01-23"), ct(2, "2027-01-24"), ct(3, "2026-12-19"), ct(4, "2026-12-01", "Terminado"), ct(5, null), ct(6, "2026-11-30"), ct(7, "2027-12-01")] };
  const D = M.prepararDatos(crudo, { corte: CORTE }), P = M.porMover(D, CORTE), ve = L => L.map(p => [p.x.id, p.dias]);
  assert.deepEqual([ve(P.vencidos), ve(P.semana), ve(P.solas), ve(P.contratos)], [[[5, -23], [1, -4]], [[2, 0], [3, 1]], [[4, -53]], [[6, -24], [3, -5], [1, 30], [2, 31], [7, 342]]]);
  const plazos = Object.fromEntries(M.renovacionesPorPlazo(D.contratos).map(p => [p.k, p.L.length]));
  assert.equal(P.contratos.filter(p => M.porRenovar(p.x)).length, plazos.vencidos + plazos["0a30"]);
  assert.equal(P.vencidos.length, D.oportunidades.filter(o => M.pasoVencido(o, CORTE)).length);
  // El año por delante: doce meses desde el de hoy y, aparte, lo que no cae en ellos. Cada lado suma su cifra y ningún registro falta ni se repite
  const A = M.anioPorDelante(D, CORTE), lugares = [A.antes, ...A.meses, A.despues, A.sinFecha, A.sinMonto, A.sinSumar], c = M.calcularCifras(D), suma = k => lugares.reduce((t, m) => t + m[k], 0);
  assert.deepEqual([A.meses.length, A.meses[0].clave, A.meses[11].clave], [12, "2026-12", "2027-11"]);
  assert.deepEqual([A.antes, A.meses[0], A.meses[1], A.despues, A.sinFecha].map(m => m.contratos.map(x => x.id)), [[6], [3], [1, 2], [5, 7], []]);
  assert.deepEqual([suma("asegurado"), suma("potencial")], [c.anualizada.valor, c.ponderado.valor]);
  assert.deepEqual([lugares.flatMap(m => m.contratos).length, lugares.flatMap(m => m.oportunidades).length], [c.activos.valor, c.abiertas.valor]);
});

test("el año por delante cuenta a todos: lo que no cae en los doce meses, no tiene fecha, no tiene monto o no suma va en un solo grupo, y todos juntos dan el total", () => {
  const op = (id, mas) => ({ id, campos: { Title: `o${id}`, Cuenta: 1, Etapa: "Negociación", TipoIngreso: "Mensual recurrente", HonorarioEsperado: 1000, FechaEsperadaCierre: "2027-03-15", Moneda: "Dólares", ...mas } });
  const ct = (id, mas) => ({ id, campos: { Title: `c${id}`, Cuenta: 1, FechaVencimiento: "2027-03-01", EstadoContrato: "Vigente", TipoIngreso: "Una sola vez", Honorario: 1000, ...mas } });
  const D = M.prepararDatos({ cuentas: [{ id: 1, campos: { Title: "Cuenta" } }], contactos: null, usuarios: [], actividades: [], catalogoServicios: [],
    catalogoEtapas: [["Negociación", 0.75, true], ["Sin probabilidad", null, true], ["Cerrado ganado", 1, false]].map(([Title, Probabilidad, EsAbierta], i) => ({ id: i + 1, campos: { Title, Probabilidad, EsAbierta, Orden: i } })),
    oportunidades: [op(1), op(2, { FechaEsperadaCierre: "2026-11-30" }), op(3, { FechaEsperadaCierre: "2027-12-01" }), op(4, { FechaEsperadaCierre: null }), op(5, { HonorarioEsperado: null }), op(6, { HonorarioEsperado: null, FechaEsperadaCierre: null }), op(7, { Moneda: "Pesos mexicanos" }), op(8, { Etapa: "Sin probabilidad" }), op(9, { Etapa: "Cerrado ganado" })],
    contratos: [ct(1), ct(2, { Honorario: null }), ct(3, { Moneda: "Euros" }), ct(4, { FechaVencimiento: null }), ct(5, { EstadoContrato: "Terminado" })] }, { corte: CORTE });
  const A = M.anioPorDelante(D, CORTE), c = M.calcularCifras(D), G = { mes: A.meses[3], antes: A.antes, despues: A.despues, sinFecha: A.sinFecha, sinMonto: A.sinMonto, sinSumar: A.sinSumar }, ve = k => Object.fromEntries(Object.entries(G).map(([n, g]) => [n, g[k].map(x => x.id)]));
  assert.deepEqual(ve("oportunidades"), { mes: [1], antes: [2], despues: [3], sinFecha: [4], sinMonto: [5, 6], sinSumar: [7, 8] });
  // Un contrato sin vencimiento no se acaba en estos doce meses: va con lo de después
  assert.deepEqual(ve("contratos"), { mes: [1], antes: [], despues: [4], sinFecha: [], sinMonto: [2], sinSumar: [3] });
  // Lo que todavía no tiene monto pero sí fecha también se encuentra en su mes, sin contarse dos veces
  assert.deepEqual(A.meses.concat(A.antes, A.despues, A.sinFecha).filter(m => m.porDefinir.length).map(m => [m.clave, m.porDefinir.map(x => x.campos.Title)]), [["2027-03", ["c2", "o5"]]]);
  const todos = [...A.meses, A.antes, A.despues, A.sinFecha, A.sinMonto, A.sinSumar], suma = k => todos.reduce((t, m) => t + m[k], 0), cuantos = k => todos.reduce((t, m) => t + m[k].length, 0);
  assert.deepEqual([cuantos("oportunidades"), cuantos("contratos"), suma("potencial"), suma("asegurado")], [c.abiertas.valor, c.activos.valor, c.ponderado.valor, c.anualizada.valor]);
  assert.deepEqual([A.sinMonto.potencial, A.sinSumar.potencial, A.sinSumar.asegurado], [0, 0, 0]);
});

test("se cuentan oportunidades en lugar de dinero sólo cuando más de la mitad está en la primera etapa o más de la mitad no tiene monto", () => {
  const etapas = [["Ganada", false], ["Identificado", true], ["Negociación", true]].map(([Etapa, EsAbierta]) => ({ Etapa, EsAbierta })), op = (etapa, anualizado, abierta = true) => ({ etapa, anualizado, abierta });
  const varias = (...L) => L.flatMap(([n, ...x]) => Array.from({ length: n }, () => op(...x)));
  assert.equal(M.casiTodoEmpieza(varias([3, "Identificado", 1], [2, "Negociación", 1]), etapas), true);
  assert.equal(M.casiTodoEmpieza(varias([2, "Identificado", 1], [2, "Negociación", 1]), etapas), false);      // la mitad justa no es más de la mitad
  assert.equal(M.casiTodoEmpieza(varias([1, "Identificado", null], [2, "Negociación", null], [2, "Negociación", 1]), etapas), true);
  assert.equal(M.casiTodoEmpieza(varias([2, "Identificado", 1], [1, "Negociación", null], [2, "Negociación", 1]), etapas), false);
  assert.equal(M.casiTodoEmpieza(varias([1, "Negociación", 1], [5, "Ganada", null, false]), etapas), false);   // las cerradas no cuentan
  assert.equal(M.casiTodoEmpieza([], etapas), false);
});
