// Pruebas de las reglas puras del modelo. Uso: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as M from "../../src/modelo.js";
import { dia, miles, milesEnteros, milesElemento, porcentaje, porcentajeFijo } from "../../src/formato.js";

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
  assert.deepEqual(p("Registra"), { consultar: true, capturar: true, verContactos: true, descargar: true, administrar: false });
  assert.deepEqual(p("Consulta"), { consultar: true, capturar: false, verContactos: false, descargar: false, administrar: false });
  assert.deepEqual(p("Administra"), { consultar: true, capturar: true, verContactos: true, descargar: true, administrar: true });
  assert.equal(M.permisosInterfaz([]).consultar, false);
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
  // cuenta con un decimal fijo; porcentajes con un decimal fijo
  assert.equal(milesEnteros(1617800), "1,618");
  assert.equal(miles(7500), "8");
  assert.equal(milesElemento(7500), "7.5");
  assert.equal(milesElemento(45000), "45.0");
  assert.equal(milesElemento(1376300), "1,376.3");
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

test("semáforo con las reglas del libro y sus límites", () => {
  const corte = dia("2026-11-30");
  const s = o => M.semaforo({ etapaAbierta: true, proximoPaso: "Llamar", fechaProximoPaso: null, corte, ...o }).estado;
  assert.equal(M.semaforo({ etapaAbierta: false, corte }).estado, "Cerrado");
  assert.equal(s({ fechaProximoPaso: "2026-11-29", ultimoContacto: corte }), "Rojo");
  assert.equal(s({ fechaProximoPaso: "2026-11-30", ultimoContacto: corte }), "Verde");
  assert.equal(s({ ultimoContacto: corte - 31 }), "Rojo");
  assert.equal(s({ ultimoContacto: corte - 30 }), "Amarillo");
  assert.equal(s({ ultimoContacto: corte - 16 }), "Amarillo");
  assert.equal(s({ ultimoContacto: corte - 15 }), "Verde");
  assert.equal(s({ proximoPaso: null, ultimoContacto: corte }), "Amarillo");
  assert.equal(s({ ultimoContacto: null }), "Amarillo");
  assert.match(M.semaforo({ etapaAbierta: true, proximoPaso: "x", fechaProximoPaso: "2026-10-13", ultimoContacto: corte, corte }).motivo, /venció hace 48 días/);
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
  return { D: M.prepararDatos(crudo, { corte }), corte };
}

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
  assert.equal(M.filtrar(D, { responsable: "Persona B" }).actividades.length, 1);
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
