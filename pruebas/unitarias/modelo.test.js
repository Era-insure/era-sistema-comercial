// Pruebas de las reglas puras del modelo. Uso: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as M from "../../src/modelo.js";
import { celdaCsv, dia, miles, milesDe, milesEnteros, milesElemento, porcentaje, porcentajeFijo } from "../../src/formato.js";

const esquema = JSON.parse(readFileSync(new URL("../../esquema/listas.json", import.meta.url), "utf8"));
const matriz = esquema.permisos_sharepoint.matriz;

test("permisos de SharePoint según la matriz del esquema: las personas sólo leen", () => {
  for (const l of ["Cuentas", "Oportunidades", "Actividades", "Contratos", "Movimientos", "CatalogoEtapas"]) {
    assert.deepEqual(M.capacidades(matriz, l, ["Registra"]), { leer: true, agregar: false, editar: false, eliminar: false }, l);
  }
  assert.equal(M.capacidades(matriz, "Contactos", ["Consulta"]).leer, false);
  assert.equal(M.capacidades(matriz, "Movimientos", ["Consulta"]).leer, false);
  assert.equal(M.capacidades(matriz, "Contactos", ["Registra"]).leer, true);
  assert.equal(M.capacidades(matriz, "Oportunidades", ["Administra"]).editar, true);
  assert.deepEqual(M.capacidadesNivel("Nivel inventado"), { leer: false, agregar: false, editar: false, eliminar: false });
  assert.deepEqual(M.capacidades(matriz, "ListaQueNoExiste", ["Administra"]), { leer: false, agregar: false, editar: false, eliminar: false });
});

test("roles del token tolerantes a ausencia, vacío y valores desconocidos", () => {
  assert.deepEqual(M.rolesValidos(undefined), []);
  assert.deepEqual(M.rolesValidos([]), []);
  assert.deepEqual(M.rolesValidos(["Otro", "Consulta", "Valida"]), ["Consulta"]);
  assert.deepEqual(M.rolesValidos("Registra"), []);
});

test("lo que muestra la interfaz a cada rol", () => {
  const p = r => M.permisosInterfaz([r]);
  assert.deepEqual(p("Registra"), { consultar: true, capturar: true, verContactos: true, descargar: true, administrar: false, otroDia: false });
  assert.deepEqual(p("Consulta"), { consultar: true, capturar: false, verContactos: false, descargar: false, administrar: false, otroDia: false });
  assert.deepEqual(p("Administra"), { consultar: true, capturar: true, verContactos: true, descargar: true, administrar: true, otroDia: true });
  assert.equal(M.permisosInterfaz([]).consultar, false);
});

test("otro día sólo lo ve el administrador del sistema; con dos roles basta con que uno sea ése", () => {
  const ve = (...roles) => M.permisosInterfaz(roles).otroDia;
  assert.deepEqual(M.VEN_OTRO_DIA, ["Administra"]);
  assert.deepEqual([ve(), ve("Otro"), ve("administra"), ve("Registra"), ve("Consulta"), ve("Registra", "Consulta")], Array(6).fill(false));
  assert.deepEqual([ve("Administra"), ve("Registra", "Administra"), ve("Consulta", "Administra"), ve("Registra", "Consulta", "Administra")], Array(4).fill(true));
  // Los demás permisos no cambian por verlo o no: con dos roles son los de los dos
  assert.deepEqual(M.permisosInterfaz(["Registra", "Consulta"]), { consultar: true, capturar: true, verContactos: true, descargar: true, administrar: false, otroDia: false });
});

const etapas = M.catalogoEtapas(esquema.listas.find(l => l.nombre === "CatalogoEtapas").carga_inicial.map((e, i) => ({ id: i + 1, campos: { Title: e.Etapa, ...e } })));

test("honorario anualizado y ponderado en unidades completas", () => {
  assert.equal(M.anualizado("Mensual recurrente", 35000), 420000);
  assert.equal(M.anualizado("Una sola vez", 60000), 60000);
  assert.equal(M.anualizado("Porcentaje de lo recuperado", 45000), 45000);
  assert.equal(M.anualizado("Mensual recurrente", null), null);
  assert.equal(M.ponderado({ TipoIngreso: "Mensual recurrente", HonorarioEsperado: 10000, Etapa: "Propuesta enviada" }, etapas), 60000);
  assert.equal(M.ponderado({ TipoIngreso: "Una sola vez", HonorarioEsperado: 80000, Etapa: "Negociación" }, etapas), 60000);
  assert.equal(M.ponderado({ TipoIngreso: null, HonorarioEsperado: null, Etapa: "Identificado" }, etapas), null);
  assert.equal(miles(235000), "235");
  assert.equal(miles(20255500), "20,256");
  // N4: una regla por tipo de cifra. Cifras y totales sin decimales; montos de un elemento o de una
  // cuenta con un decimal, y sin él cuando son enteros; porcentajes con un decimal fijo
  assert.equal(milesEnteros(1617800), "1,618");
  assert.equal(miles(7500), "8");
  assert.equal(milesElemento(7500), "7.5");
  assert.equal(milesElemento(45000), "45");
  assert.equal(milesElemento(1440000), "1,440");
  assert.equal(milesElemento(1376300), "1,376.3");
  assert.deepEqual([milesDe(40000, "Euros"), milesDe(420000, "Pesos mexicanos"), milesDe(7500, "Dólares")], ["40 miles de euros", "420 miles de pesos mexicanos", "7.5 miles de dólares"]);
  // N18: decimal sólo si el porcentaje no es entero; la dona de concentración usa el decimal fijo
  assert.equal(porcentaje(0.05), "5 %");
  assert.equal(porcentaje(1), "100 %");
  assert.equal(porcentaje(0.467), "46.7 %");
  assert.equal(porcentajeFijo(0.23), "23.0 %");
});

test("dependencias del formulario por etapa", () => {
  assert.deepEqual(M.camposExigidosPorEtapa("Identificado"), ["ProximoPaso", "FechaProximoPaso"]);
  assert.deepEqual(M.camposExigidosPorEtapa("Propuesta enviada"), ["HonorarioEsperado", "TipoIngreso", "FechaEsperadaCierre", "ProximoPaso", "FechaProximoPaso"]);
  assert.deepEqual(M.camposExigidosPorEtapa("Cerrado perdido"), ["MotivoPerdida"]);
  assert.deepEqual(M.camposExigidosPorEtapa("Cerrado ganado"), ["HonorarioEsperado", "TipoIngreso", "FechaEsperadaCierre"]);
  assert.deepEqual([...M.camposVisiblesPorEtapa("Cerrado perdido").ocultos].sort(), ["FechaProximoPaso", "ProximoPaso"]);
  assert.deepEqual([...M.camposVisiblesPorEtapa("Negociación").ocultos].sort(), ["Competidor", "MotivoPerdida"]);
  assert.deepEqual(M.faltantesEtapa({ Etapa: "Negociación", HonorarioEsperado: 0, TipoIngreso: "Una sola vez", ProximoPaso: "x", FechaProximoPaso: "2026-12-01" }), ["FechaEsperadaCierre"]);
});

// Versión 1.4.0 (C-03): la regla del libro (próximo paso vencido en rojo; sin próximo paso en amarillo) se
// sustituyó a propósito por el semáforo de seguimiento propio; esta prueba reemplaza a la anterior
test("semáforo de seguimiento propio: sólo por días, con sus límites (15 y 30) y el motivo", () => {
  const corte = dia("2026-11-30");
  const s = (d, tipo = "actividad", u) => M.semaforo({ etapaAbierta: true, seguimiento: { dia: corte - d, tipo }, corte, umbrales: u });
  assert.equal(M.semaforo({ etapaAbierta: false, seguimiento: { dia: corte, tipo: "actividad" }, corte }).estado, "Cerrado");
  assert.deepEqual([0, 15, 16, 30, 31, 90].map(d => s(d).estado), ["Verde", "Verde", "Amarillo", "Amarillo", "Rojo", "Rojo"]);
  // Sin ninguna fecha de seguimiento (ni siquiera el alta) se marca en rojo y lo dice
  assert.equal(M.semaforo({ etapaAbierta: true, seguimiento: null, corte }).estado, "Rojo");
  assert.match(M.semaforo({ etapaAbierta: true, seguimiento: null, corte }).motivo, /ninguna fecha de seguimiento/);
  // El motivo dice cuántos días y desde qué tipo de seguimiento
  assert.equal(s(20).motivo, "Pasaron 20 días desde la última actividad registrada con la oportunidad, el 10 de noviembre de 2026 (amarillo: de 16 a 30 días).");
  assert.equal(s(1, "cuenta").motivo, "Pasó 1 día desde la última actividad registrada con su cuenta sin oportunidad, el 29 de noviembre de 2026 (verde: de 0 a 15 días).");
  assert.equal(s(0, "etapa").motivo, "El último seguimiento es de hoy: la entrada a la etapa actual, el 30 de noviembre de 2026 (verde: de 0 a 15 días).");
  assert.match(s(40, "alta").motivo, /^Pasaron 40 días desde el alta de la oportunidad, .*\(rojo: más de 30 días\)\.$/);
  assert.deepEqual([s(20).dias, s(20).tipo], [20, "actividad"]);
  // Umbrales de la configuración; si no son válidos se usan 15 y 30
  assert.deepEqual([7, 8, 20, 21].map(d => s(d, "actividad", { amarillo: 7, rojo: 20 }).estado), ["Verde", "Amarillo", "Amarillo", "Rojo"]);
  assert.deepEqual(M.umbralesSemaforo({ amarillo: 30, rojo: 15 }), { amarillo: 15, rojo: 30 });
  assert.deepEqual(M.umbralesSemaforo(undefined), { amarillo: 15, rojo: 30 });
  // Leyendas con los umbrales vigentes y la aclaración del próximo paso
  assert.equal(M.REGLAS_SEMAFORO.Amarillo, "Amarillo: de 16 a 30 días sin seguimiento.");
  assert.equal(M.reglasSemaforo({ amarillo: 7, rojo: 20 }).Resumen, "Días desde el último seguimiento propio: verde de 0 a 7, amarillo de 8 a 20 y rojo más de 20.");
  assert.match(M.REGLAS_SEMAFORO.ProximoPaso, /no cambia el color/);
});

test("último seguimiento: actividad de la oportunidad, de la cuenta sin oportunidad, entrada a la etapa o alta", () => {
  const corte = dia("2026-11-30");
  const u = o => M.ultimoSeguimiento({ corte, ...o });
  assert.deepEqual(u({ actividad: corte - 20, cuenta: corte - 5, etapa: corte - 40, alta: corte - 60 }), { dia: corte - 5, tipo: "cuenta" });
  assert.deepEqual(u({ actividad: corte - 20, cuenta: null, etapa: corte - 3, alta: corte - 60 }), { dia: corte - 3, tipo: "etapa" });
  // Con fechas iguales gana la actividad de la oportunidad, luego la de la cuenta y luego el cambio de etapa
  assert.deepEqual(u({ actividad: corte - 2, cuenta: corte - 2, etapa: corte - 2 }), { dia: corte - 2, tipo: "actividad" });
  assert.deepEqual(u({ cuenta: corte - 2, etapa: corte - 2 }), { dia: corte - 2, tipo: "cuenta" });
  // El alta sólo cuenta si no hay nada más; las fechas después del corte no cuentan
  assert.deepEqual(u({ alta: corte - 50 }), { dia: corte - 50, tipo: "alta" });
  assert.deepEqual(u({ actividad: corte + 3, etapa: corte - 10, alta: corte - 50 }), { dia: corte - 10, tipo: "etapa" });
  assert.equal(u({ actividad: corte + 1, alta: corte + 1 }), null);
  // Las actividades sin oportunidad cuentan para la cuenta; las que tienen oportunidad, sólo para su oportunidad
  const acts = [
    { campos: { Cuenta: 1, Oportunidad: null, Fecha: "2026-11-25" } }, { campos: { Cuenta: 1, Oportunidad: 7, Fecha: "2026-11-29" } },
    { campos: { Cuenta: 2, Oportunidad: null, Fecha: "2026-12-05" } }, { campos: { Cuenta: 1, Oportunidad: null, Fecha: "2026-11-10" } }
  ];
  assert.deepEqual([...M.ultimaActividadPorCuenta(acts, corte)], [[1, dia("2026-11-25")]]);
  assert.deepEqual([...M.ultimoContactoPorOportunidad(acts, corte)], [[7, dia("2026-11-29")]]);
});

test("diferencias entre dos juegos de campos, columna por columna", () => {
  const cols = [{ interno: "Etapa", visible: "Etapa" }, { interno: "HonorarioEsperado", visible: "Honorario esperado de ERA" }, { interno: "ProximoPaso", visible: "Próximo paso" }];
  const d = M.diferencias(cols, { Etapa: "Identificado", HonorarioEsperado: null, ProximoPaso: "" }, { Etapa: "Propuesta enviada", HonorarioEsperado: 50000, ProximoPaso: null });
  assert.deepEqual(d.map(x => x.interno), ["Etapa", "HonorarioEsperado"]);
  assert.equal(M.diferencias(cols, null, { Etapa: "Identificado" }).length, 1);
});

function datos() {
  const corte = dia("2026-11-30");
  const crudo = {
    catalogoEtapas: esquema.listas.find(l => l.nombre === "CatalogoEtapas").carga_inicial.map((e, i) => ({ id: i + 1, campos: { Title: e.Etapa, ...e } })),
    catalogoServicios: [{ id: 1, campos: { Title: "Ajuste en sitio", TipoIngresoHabitual: "Una sola vez" } }],
    usuarios: [{ id: 11, nombre: "Persona A" }, { id: 16, nombre: "Persona B" }],
    cuentas: [{ id: 1, campos: { Title: "Cuenta A", Pais: "México", Relacion: "Cliente", TipoCuenta: "Aseguradora" } }, { id: 2, campos: { Title: "Cuenta B", Pais: "Colombia", Relacion: "Cliente", TipoCuenta: "Broker" } }],
    oportunidades: [
      { id: 1, version: "1.0", campos: { Cuenta: 1, Etapa: "Propuesta enviada", TipoIngreso: "Mensual recurrente", HonorarioEsperado: 10000, Moneda: "Dólares", Responsable: 11, ProximoPaso: "x", FechaProximoPaso: "2026-11-20" } },
      { id: 2, version: "1.0", campos: { Cuenta: 1, Etapa: "Identificado", Responsable: 16, ProximoPaso: "y", FechaProximoPaso: "2026-12-20" } },
      { id: 3, version: "1.0", campos: { Cuenta: 2, Etapa: "Negociación", TipoIngreso: "Una sola vez", HonorarioEsperado: 999999, Moneda: "Euros", Responsable: 11, ProximoPaso: "z", FechaProximoPaso: "2026-11-01" } },
      { id: 4, version: "1.0", campos: { Cuenta: 2, Etapa: "Cerrado perdido", TipoIngreso: "Una sola vez", HonorarioEsperado: 5000, MotivoPerdida: "Precio", Responsable: 16 } }
    ],
    contratos: [
      { id: 1, version: "1.0", campos: { Cuenta: 1, TipoIngreso: "Mensual recurrente", Honorario: 120000, EstadoContrato: "Vigente", FechaVencimiento: "2027-04-15" } },
      { id: 2, version: "1.0", campos: { Cuenta: 2, TipoIngreso: "Una sola vez", Honorario: 60000, EstadoContrato: "En renovación", FechaVencimiento: "2026-12-30" } },
      { id: 3, version: "1.0", campos: { Cuenta: 2, TipoIngreso: "Mensual recurrente", Honorario: 7500, EstadoContrato: "Terminado" } }
    ],
    actividades: [
      { id: 1, campos: { Cuenta: 1, Oportunidad: 2, Fecha: "2026-11-25", TipoActividad: "Llamada", Responsable: 16 } },
      { id: 2, campos: { Cuenta: 1, Oportunidad: 1, Fecha: "2026-10-01", TipoActividad: "Correo", Responsable: 11 } }
    ],
    contactos: null
  };
  return { D: M.prepararDatos(crudo, { corte }), corte, crudo };
}

test("lo que un cambio al catálogo de etapas mueve en el tablero, antes de guardarlo", () => {
  const { crudo, corte } = datos(), copia = JSON.stringify(crudo);
  const idDe = t => crudo.catalogoEtapas.find(e => e.campos.Title === t).id;
  const efecto = (t, campos) => { const e = M.efectoEtapa(crudo, idDe(t), campos, { corte }); return [e.abiertas, e.cifras.map(c => [c.clave, c.antes, c.ahora])]; };
  assert.deepEqual(efecto("Identificado", { PlazoDias: null }), [0, []]);
  assert.deepEqual(efecto("Identificado", { PlazoDias: null, EsAbierta: false }), [-1, [["abiertas", 3, 2]]]);
  assert.deepEqual(efecto("Propuesta enviada", { EsAbierta: false }), [-1, [["abiertas", 3, 2], ["ponderado", 60000, 0]]]);
  assert.deepEqual(efecto("Cerrado perdido", { EsAbierta: true }), [1, [["abiertas", 3, 4]]]);
  assert.deepEqual(efecto("Propuesta enviada", { Probabilidad: 0.25 }), [0, [["ponderado", 60000, 30000]]]);
  assert.equal(JSON.stringify(crudo), copia); // sólo calcula: los datos leídos no se tocan
});

test("lo desmarcado en «Activo» ya no se ofrece, salvo que sea lo que el registro ya tiene", () => {
  const s = [{ id: 1, campos: { Title: "Vigente", Activo: true } }, { id: 2, campos: { Title: "Retirado", Activo: false } }, { id: 3, campos: { Title: "Sin dato" } }];
  const ids = elegido => M.elegibles(s, elegido).map(x => x.id);
  assert.deepEqual(ids(), [1, 3]);
  assert.deepEqual(ids(""), [1, 3]);
  assert.deepEqual(ids("2"), [1, 2, 3], "al editar un registro que ya lo tenía, no se pierde");
  assert.deepEqual(M.elegibles(undefined), []);
});

test("cifras del tablero con una sola definición, sólo en la moneda del tablero", () => {
  const { D } = datos();
  const c = M.calcularCifras(M.filtrar(D, {}));
  assert.equal(c.activos.valor, 2);
  assert.equal(c.recurrente.valor, 120000);
  assert.equal(c.unavez.valor, 60000);
  assert.equal(c.anualizada.valor, 120000 * 12 + 60000);
  assert.equal(c.abiertas.valor, 3);
  assert.equal(c.ponderado.valor, 120000 * 0.5);
  assert.equal(c.ponderado.fueraDeMoneda, 1);
  const cf = M.calcularCifras(M.filtrar(D, { etapa: "Identificado" }));
  assert.equal(cf.activos.valor, 0);
  assert.equal(cf.abiertas.valor, 1);
  assert.equal(M.filtrar(D, { responsable: "16" }).actividades.length, 1);
});

test("agregados de las gráficas: cartera, concentración, renovaciones, actividad y vencidos", () => {
  const { D, corte } = datos();
  const F = M.filtrar(D, {});
  const cart = M.carteraPorCuenta(F);
  assert.deepEqual(cart.map(x => [x.cuenta, x.mensual, x.unaVez, x.anual]), [["Cuenta A", 120000, 0, 1440000], ["Cuenta B", 0, 60000, 60000]]);
  assert.equal(cart.reduce((t, x) => t + x.anual, 0), M.calcularCifras(F).anualizada.valor);
  const conc = M.concentracion(F, 1);
  assert.equal(conc.total, 1500000);
  assert.deepEqual(conc.partes.map(p => p.cuenta), ["Cuenta A", "Otros"]);
  assert.ok(Math.abs(conc.partes.reduce((t, p) => t + p.participacion, 0) - 1) < 1e-9);
  const ren = M.renovacionesPorMes(F.contratos, corte, 6);
  assert.equal(ren.length, 6);
  assert.equal(ren.find(b => b.clave === "2026-12").n, 1);
  assert.equal(ren.reduce((t, b) => t + b.n, 0), 2); // diciembre de 2026 y abril de 2027 caen en los 6 meses
  assert.deepEqual(M.actividadPorResponsable(F.actividades, corte, 30).map(x => [x.responsable, x.n]), [["Persona B", 1]]);
  assert.deepEqual(M.vencidosPorResponsable(F.oportunidades, corte).map(x => [x.responsable, x.n]), [["Persona A", 2]]);
  assert.equal(M.alertasRenovacion(F.contratos).length, 1);
  const plazos = M.renovacionesPorPlazo(D.contratos);
  assert.equal(plazos.find(p => p.k === "0a30").L.length, 1);
  assert.equal(plazos.find(p => p.k === "mas90").L.length, 1);
});

// Datos para C-03, C-04 y C-08: tres cuentas (cliente, prospecto y aliado) y oportunidades con distintos seguimientos
function datos14() {
  const corte = dia("2026-11-30");
  const crudo = {
    catalogoEtapas: esquema.listas.find(l => l.nombre === "CatalogoEtapas").carga_inicial.map((e, i) => ({ id: i + 1, campos: { Title: e.Etapa, ...e } })),
    catalogoServicios: [], usuarios: [{ id: 11, nombre: "Persona A" }, { id: 16, nombre: "Persona B" }],
    cuentas: [{ id: 1, campos: { Title: "Cliente A", Relacion: "Cliente" } }, { id: 2, campos: { Title: "Prospecto B", Relacion: "Prospecto" } }, { id: 3, campos: { Title: "Aliado C", Relacion: "Aliado" } }],
    oportunidades: [
      // Próximo paso vencido, pero con actividad hace 3 días: verde (el vencido ya no pone rojo)
      { id: 1, creado: "2026-09-01T15:00:00Z", campos: { Cuenta: 1, Etapa: "Propuesta enviada", TipoIngreso: "Mensual recurrente", HonorarioEsperado: 10000, Responsable: 11, ProximoPaso: "x", FechaProximoPaso: "2026-11-20", FechaEntradaEtapa: "2026-10-01" } },
      // Sin actividades propias; la cuenta tuvo una actividad sin oportunidad hace 20 días: amarillo por la cuenta
      { id: 2, creado: "2026-09-01T15:00:00Z", campos: { Cuenta: 2, Etapa: "Negociación", TipoIngreso: "Una sola vez", HonorarioEsperado: 80000, Responsable: 16, ProximoPaso: "y", FechaProximoPaso: "2026-11-29", FechaEntradaEtapa: "2026-09-15" } },
      // Cambió de etapa hace 2 días: el semáforo se reinicia aunque su última actividad sea de hace 60
      { id: 3, creado: "2026-08-01T15:00:00Z", campos: { Cuenta: 2, Etapa: "Reunión agendada", Responsable: 16, ProximoPaso: "z", FechaProximoPaso: "2026-12-10", FechaEntradaEtapa: "2026-11-28" } },
      // Sin actividades ni fecha de entrada a la etapa: cuenta el alta (de hace 40 días en México)
      { id: 4, creado: "2026-10-22T03:00:00Z", campos: { Cuenta: 3, Etapa: "Identificado", Responsable: 11, ProximoPaso: "w", FechaProximoPaso: "2026-12-01" } },
      { id: 5, creado: "2026-09-01T15:00:00Z", campos: { Cuenta: 1, Etapa: "Cerrado ganado", TipoIngreso: "Una sola vez", HonorarioEsperado: 5000, Responsable: 11, FechaEntradaEtapa: "2026-11-27" } }
    ],
    contratos: [
      { id: 1, campos: { Cuenta: 1, TipoIngreso: "Mensual recurrente", Honorario: 100000, EstadoContrato: "Vigente" } },
      { id: 2, campos: { Cuenta: 2, TipoIngreso: "Una sola vez", Honorario: 30000, EstadoContrato: "Vigente" } }
    ],
    actividades: [
      { id: 1, campos: { Cuenta: 1, Oportunidad: 1, Fecha: "2026-11-27", TipoActividad: "Llamada", Responsable: 11 } },
      { id: 2, campos: { Cuenta: 2, Oportunidad: null, Fecha: "2026-11-10", TipoActividad: "Correo", Responsable: 16 } },
      { id: 3, campos: { Cuenta: 2, Oportunidad: 3, Fecha: "2026-10-01", TipoActividad: "Correo", Responsable: 16 } },
      { id: 4, campos: { Cuenta: 1, Oportunidad: null, Fecha: "2026-12-02", TipoActividad: "Llamada", Responsable: 11 } }
    ],
    contactos: null
  };
  return { D: M.prepararDatos(crudo, { corte, semaforo: { amarillo: 15, rojo: 30 } }), corte };
}

test("semáforo de seguimiento con los datos completos: vencido no pone rojo, cuenta, cambio de etapa y alta", () => {
  const { D } = datos14();
  const op = id => D.oportunidades.find(o => o.id === id);
  assert.deepEqual([1, 2, 3, 4, 5].map(id => [op(id).semaforo.estado, op(id).semaforo.tipo, op(id).diasSinSeguimiento]),
    [["Verde", "actividad", 3], ["Amarillo", "cuenta", 20], ["Verde", "etapa", 2], ["Rojo", "alta", 40], ["Cerrado", null, 3]]);
  // La actividad de la cuenta con fecha posterior al corte no cuenta (la del 2 de diciembre)
  assert.equal(op(1).seguimiento.dia, dia("2026-11-27"));
  assert.deepEqual([op(1).grupo, op(2).grupo, op(4).grupo], ["actuales", "prospectos", "aliados"]);
});

test("pipeline por tipo de cliente, embudo por grupo, resumen del seguimiento y cambios de etapa recientes", () => {
  const { D, corte } = datos14();
  const F = M.filtrar(D, {});
  const c = M.calcularCifras(F);
  const G = M.pipelinePorGrupo(F);
  assert.deepEqual(G.map(g => [g.k, g.n, g.ponderado]), [["actuales", 1, 120000 * 0.5], ["prospectos", 2, 80000 * 0.75], ["aliados", 1, 0]]);
  assert.equal(G.reduce((t, g) => t + g.n, 0), c.abiertas.valor);
  assert.equal(G.reduce((t, g) => t + g.ponderado, 0), c.ponderado.valor);
  assert.deepEqual(M.GRUPOS_CLIENTE.map(g => g[1]), ["Clientes actuales", "Prospectos", "Aliados y cuentas sin relación"]);
  const emb = M.embudoPorGrupo(F, D.etapas).filter(x => x.n);
  assert.ok(emb.every(x => Object.values(x.grupos).reduce((t, n) => t + n, 0) === x.n));
  assert.equal(M.carteraFueraDeClientes(F).length, 1);
  // Resumen: actividades por tipo de los últimos 30 días (la del 1 de octubre y la del 2 de diciembre no entran)
  assert.deepEqual(M.actividadPorTipo(F.actividades, corte, 30).map(x => [x.tipo, x.n]), [["Correo", 1], ["Llamada", 1]]);
  const sem = M.abiertasPorSemaforo(F.oportunidades);
  assert.deepEqual(sem.map(x => [x.s, x.n]), [["Rojo", 1], ["Amarillo", 1], ["Verde", 2]]);
  assert.equal(sem.reduce((t, x) => t + x.n, 0), c.abiertas.valor);
  assert.deepEqual(M.vencidosPorGrupo(F.oportunidades, corte).map(x => [x.k, x.n]), [["actuales", 1], ["prospectos", 1], ["aliados", 0]]);
  // Cambios de etapa de los últimos 7 días, el más reciente primero; la cerrada también cuenta
  assert.deepEqual(M.cambiosEtapaRecientes(F.oportunidades, corte, 7).map(x => [x.o.id, x.alta]), [[3, false], [5, false]]);
});

test("avance contra la meta anual: asegurado, potencial, faltante o excedente, sólo en dólares", () => {
  const { D } = datos14();
  const F = M.filtrar(D, {});
  const c = M.calcularCifras(F);
  const a = M.avanceMeta(F, 1500);
  assert.equal(a.meta, 1500000);
  assert.equal(a.asegurado, c.anualizada.valor);
  assert.equal(a.potencial, c.ponderado.valor);
  assert.equal(a.asegurado, 100000 * 12 + 30000);
  assert.equal(a.potencial, 60000 + 60000);
  assert.equal(a.faltante, 1500000 - 1230000 - 120000);
  assert.equal(a.excedente, 0);
  assert.ok(Math.abs(a.pctAsegurado + a.pctPotencial + a.faltante / a.meta - 1) < 1e-12);
  assert.equal(a.cubierta, false);
  assert.equal("pctTotal" in a, false); // M1: sin porcentaje combinado de lo firme y lo probable
  assert.deepEqual([M.DEFINICION_META.asegurado.cifra, M.DEFINICION_META.potencial.cifra], ["anualizada", "ponderado"]);
  const b = M.avanceMeta(F, 1000);
  assert.deepEqual([b.faltante, b.excedente, b.cubierta], [0, 350000, true]);
  assert.equal(M.avanceMeta(F, null).meta, null);
});

test("configuración: sin meta en prueba y producción hasta confirmar qué mide; inventada en la demostración; el semáforo es el mismo", async () => {
  for (const amb of ["prueba", "produccion"]) {
    const texto = readFileSync(new URL(`../../config/config.${amb}.js`, import.meta.url), "utf8");
    assert.match(texto, /metaAnualMilesDolares: null\r?\n/, amb);
    assert.match(texto, /semaforo: \{ amarillo: 15, rojo: 30 \}/, amb);
  }
  const demo = (await import("../../config/config.demo.js")).default;
  assert.deepEqual([demo.tablero.metaAnualMilesDolares, demo.tablero.metaOrigen, demo.tablero.semaforo], [6000, "inventada para la demostración", { amarillo: 15, rojo: 30 }]);
});

test("cambios de etapa recientes: «alta» sólo si la oportunidad sigue en su primera versión (recorrido local, 21 de diciembre de 2026)", () => {
  // Se creó en «Identificado» y el mismo día pasó a «Propuesta enviada» (versión 2.0): no se dio de alta en «Propuesta enviada»
  const hoy = "2026-12-21";
  const op = (id, version) => ({ id, version, creado: "2026-12-21T17:00:00Z", cuenta: { nombre: "Cuenta inventada" }, campos: { FechaEntradaEtapa: hoy } });
  const L = M.cambiosEtapaRecientes([op(1, "2.0"), op(2, "1.0"), op(3, null)], dia(hoy), 7);
  assert.deepEqual(L.map(x => [x.o.id, x.alta]), [[1, false], [2, true], [3, true]]);
});

test("contratos: el vencimiento no puede ser anterior al inicio (prueba independiente del 21 de diciembre de 2026, F1)", () => {
  const mensaje = "El vencimiento no puede ser anterior al inicio del contrato.";
  assert.deepEqual(M.erroresEntreCampos("Contratos", { FechaInicio: "2026-12-31", FechaVencimiento: "2026-12-11" }), { FechaVencimiento: mensaje });
  assert.deepEqual(M.erroresEntreCampos("Contratos", { FechaInicio: "2026-12-15", FechaVencimiento: "2026-12-15" }), {});
  assert.deepEqual(M.erroresEntreCampos("Contratos", { FechaInicio: "2026-12-15", FechaVencimiento: null }), {});
  assert.deepEqual(M.erroresEntreCampos("Contratos", { FechaInicio: null, FechaVencimiento: "2026-01-01" }), {});
  // Sólo aplica a contratos
  assert.deepEqual(M.erroresEntreCampos("Oportunidades", { FechaInicio: "2026-12-31", FechaVencimiento: "2026-12-11" }), {});
});

test("pipeline ponderado: la tarjeta y su detalle cuentan las mismas oportunidades y las mismas con monto (prueba independiente, F2)", () => {
  // Tres oportunidades abiertas, una sin monto y otra en otra moneda: la cifra suma una; el detalle lista las tres
  const L = [{ enMoneda: true, ponderado: 1000 }, { enMoneda: true, ponderado: null }, { enMoneda: false, ponderado: 500 }];
  assert.equal(M.conMonto(L, "ponderado"), 1);
  assert.equal(M.suma(L, "ponderado"), 1000);
  assert.equal(M.fueraDeMoneda(L, "ponderado"), 1);
});

test("CSV: un texto que empieza como fórmula no se ejecuta al abrirlo en Excel; los números, las fechas y los teléfonos quedan igual", () => {
  const formulas = { '=HYPERLINK("https://ejemplo.invalid","Ver")': `"'=HYPERLINK(""https://ejemplo.invalid"",""Ver"")"`, "=1+1": "'=1+1", "+A1": "'+A1", "-A1+2": "'-A1+2", "@SUM(A1)": "'@SUM(A1)", "\t=1+1": "'\t=1+1", "\r=1+1": `"'\r=1+1"`, "- pendiente": "'- pendiente" };
  assert.deepEqual(Object.fromEntries(Object.keys(formulas).map(k => [k, celdaCsv(k)])), formulas);
  const iguales = [-12.5, 0, 1200, "-12.5", "15 de enero de 2027", "2027-01-15", "+52 55 0000 0000", "Cuenta inventada = 2", ""];
  assert.deepEqual(iguales.map(celdaCsv), iguales.map(String));
  assert.deepEqual([null, undefined, "uno, dos", 'dice "sí"', "a;b", "uno\ndos"].map(celdaCsv), ["", "", '"uno, dos"', '"dice ""sí"""', '"a;b"', '"uno\ndos"']);
  // La descarga usa esta función y ninguna otra
  assert.match(readFileSync(new URL("../../src/vistas/registros.js", import.meta.url), "utf8"), /f\.map\(Fm\.celdaCsv\)\.join\(","\)/);
});
