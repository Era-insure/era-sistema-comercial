// La máquina del tiempo en la página: la copia del módulo común (vendor/tiempo) y las reglas que se comprueban sin navegador.
// Uso: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import * as M from "../../src/modelo.js";
import * as Fm from "../../src/formato.js";
import * as C from "../../src/comparacion.js";

const raiz = new URL("../../", import.meta.url);
const leer = r => readFileSync(new URL(r, raiz), "utf8");
const sha256 = t => createHash("sha256").update(t.replace(/\r\n/g, "\n"), "utf8").digest("hex");

// Un defecto del módulo se corrige en plataforma/tiempo y se vuelve a copiar con herramientas/copiar_tiempo.py, que anota la huella de lo que
// copió. Si esta prueba falla, alguien cambió la copia
test("máquina del tiempo: la copia es idéntica al módulo del que se tomó y dice de qué confirmación salió", () => {
  const huellas = JSON.parse(leer("vendor/huellas.json")).archivos, rutas = ["vendor/tiempo/tiempo.css", "vendor/tiempo/tiempo.js"];
  for (const ruta of rutas) {
    const texto = leer(ruta), h = huellas[ruta];
    assert.equal(sha256(texto), h.sha256_origen, `${ruta} cambió respecto de plataforma/tiempo`);
    assert.notEqual(sha256(texto + " "), h.sha256_origen, "un cambio de contenido sí se detecta");
    assert.match(h.origen, /^Rama \S+, confirmación [0-9a-f]{7,}$/);
  }
  assert.equal(huellas[rutas[0]].origen, huellas[rutas[1]].origen, "la hoja y el programa salen de la misma confirmación");
  assert.match(leer(rutas[1]), new RegExp(`version: '${huellas[rutas[1]].version.replaceAll(".", "\\.")}'`));
});

test("máquina del tiempo: la hoja va antes de ui/sistema.css, que liga sus colores, y el programa después del movimiento y antes de src/app.js", () => {
  const html = leer("index.html");
  const orden = ["vendor/movimiento/movimiento.css", "vendor/tiempo/tiempo.css", "ui/sistema.css", "vendor/movimiento/movimiento.js", "vendor/tiempo/tiempo.js", "src/app.js"].map(x => html.search(new RegExp(`(?:href|src)="${x}"`)));
  assert.ok(orden.every(i => i > 0), "falta un recurso");
  assert.deepEqual(orden, [...orden].sort((a, b) => a - b));
});

/* ---------- Qué se compara y cómo se lee ---------- */

const esquema = JSON.parse(leer("esquema/listas.json"));
// El módulo común, sin navegador: se carga como lo hace su propia prueba
const T = (() => { const m = { exports: {} }; new Function("module", leer("vendor/tiempo/tiempo.js"))(m); return m.exports; })();
const SIN_FILTROS = { responsable: null, pais: null, relacion: null, tipo: null, etapa: null };
const catalogoEtapas = (cambios = {}) => esquema.listas.find(l => l.nombre === "CatalogoEtapas").carga_inicial.map((e, i) => ({ lista: "CatalogoEtapas", id: i + 1, campos: { Title: e.Etapa, ...e, ...cambios[e.Etapa] } }));
const usuarios = [{ id: 1, nombre: "Ana Inventada" }, { id: 2, nombre: "Beto Inventado" }];
const cuenta = (id, campos = {}) => ({ lista: "Cuentas", id, versionUtc: "v1", campos: { Title: `Cuenta inventada ${id}`, Pais: "México", Relacion: "Prospecto", TipoCuenta: "Broker", ResponsableCuenta: 1, ...campos } });
const oportunidad = (id, campos = {}, versionUtc = "v1") => ({ lista: "Oportunidades", id, versionUtc, creado: "2026-01-10T18:00:00Z", campos: { Title: `Trabajo inventado ${id}`, Cuenta: 1, Responsable: 1, Etapa: "Propuesta enviada", TipoIngreso: "Una sola vez", Moneda: "Dólares", HonorarioEsperado: 100000, FechaEntradaEtapa: "2026-01-10", ...campos } });
const contrato = (id, campos = {}, versionUtc = "v1") => ({ lista: "Contratos", id, versionUtc, campos: { Title: `Contrato inventado ${id}`, Cuenta: 1, ResponsableCuenta: 1, TipoIngreso: "Mensual recurrente", Moneda: "Dólares", Honorario: 10000, EstadoContrato: "Vigente", ...campos } });
const foto = (dia, datos) => M.prepararDatos({ usuarios, catalogoEtapas: catalogoEtapas(datos.etapas), catalogoServicios: [{ id: 3, campos: { Title: "Auditoría inventada" } }], cuentas: [cuenta(1)], contactos: [], oportunidades: [], contratos: [], actividades: [], ...datos }, { corte: Fm.dia(dia), pasado: true });
const parte = (lista, antes, despues, mas = {}) => C.parteDe(lista, { antes, despues, pasos: [], filtros: SIN_FILTROS, esquema, nombrar: C.crearNombres(despues, antes), conContactos: true, ...mas });
const cuadreDe = p => T.comparar(p.antes, p.despues, p.cfg);
// Lo que se lee de un registro, en su orden; nulo si no está entre los que cambiaron
const porQue = (p, id) => { const c = cuadreDe(p).cambios.find(x => x.llave === String(id)); return c ? p.cfg.sinEditar(c) : ""; };
const diceQue = (p, id) => cuadreDe(p).cambios.find(c => c.llave === String(id))?.campos.map(x => { const en = v => (v == null ? "sin dato" : p.cfg.campos.find(f => f.clave === x.campo).formato?.(v) ?? v); return `${x.nombre}: de ${en(x.antes)} a ${en(x.despues)}`; }) ?? null;

test("comparar: cada sección compara lo que enseña, con las cifras del tablero y en su orden; «Nuevo registro» no se compara", () => {
  assert.deepEqual(C.listasDeSeccion("oportunidades"), ["Oportunidades"]);
  assert.deepEqual(C.listasDeSeccion("registros", "Contactos"), ["Contactos"]);
  assert.deepEqual(C.listasDeSeccion("registro"), []);
  const F = foto("2026-05-01", {});
  const cifras = C.listasDeSeccion("tablero").flatMap(l => parte(l, F, F).cfg.medidas);
  assert.deepEqual(cifras.map(m => m.clave), Object.keys(M.CIFRAS));
  assert.deepEqual(cifras.map(m => m.unidad), ["contratos", "miles de dólares al mes", "miles de dólares", "miles de dólares al año", "oportunidades", "miles de dólares"]);
  assert.deepEqual(cifras.map(m => m.conteo), [true, false, false, false, true, false]);
  for (const v of ["tablero", "oportunidades", "cuentas", "actividades", "renovaciones", "reporte"]) assert.ok(C.listasDeSeccion(v).length, v);
});

test("comparar: con un filtro puesto, quien cambió de responsable «cambió» y salió de la cifra; no se eliminó", () => {
  const antes = foto("2026-05-01", { oportunidades: [oportunidad(1), oportunidad(2)] }), despues = foto("2026-06-01", { oportunidades: [oportunidad(1), oportunidad(2, { Responsable: 2 }, "v2")] });
  const r = cuadreDe(parte("Oportunidades", antes, despues, { filtros: { ...SIN_FILTROS, responsable: "1" } }));
  assert.equal(r.cambios.length, 1);
  const [c] = r.cambios;
  assert.deepEqual([c.llave, c.clase, c.editado, c.efecto.abiertas.clase, c.efecto.ponderado.delta], ["2", "cambio", true, "sale", -50]);
  assert.deepEqual(c.campos, [{ campo: "Responsable", nombre: "Responsable", antes: 1, despues: 2 }]);
  assert.deepEqual(r.cuadre.map(x => [x.clave, x.inicial, x.final, x.cuadra]), [["abiertas", 2, 1, true], ["ponderado", 100, 50, true]]);
});

test("comparar: lo que cambió sin que nadie lo editara dice por qué, con la causa que existe en este sistema", () => {
  const O = [oportunidad(1)];
  const deCatalogo = parte("Oportunidades", foto("2026-05-01", { oportunidades: O }), foto("2026-06-01", { oportunidades: O, etapas: { "Propuesta enviada": { Probabilidad: 0.55 } } })), porCatalogo = cuadreDe(deCatalogo);
  assert.equal(porQue(deCatalogo, 1), "Nadie la editó: cambió por el catálogo de etapas");
  assert.deepEqual([porCatalogo.cambios[0].editado, porCatalogo.cambios[0].efecto.ponderado.delta], [false, 5]);
  assert.deepEqual(diceQue(deCatalogo, 1), ["Catálogo de etapas, probabilidad: de 50 % a 55 %"]);
  const enMexico = { ...SIN_FILTROS, pais: "México" };
  const enColombia = { cuentas: [cuenta(1, { Pais: "Colombia" })] };
  const deCuenta = parte("Oportunidades", foto("2026-05-01", { oportunidades: O }), foto("2026-06-01", { oportunidades: O, ...enColombia }), { filtros: enMexico }), porCuenta = cuadreDe(deCuenta);
  assert.equal(porCuenta.cambios[0].editado, false);
  assert.equal(porQue(deCuenta, 1), "Nadie la editó: cambió por un dato de su cuenta");
  const deLosDos = parte("Oportunidades", foto("2026-05-01", { oportunidades: [oportunidad(1), oportunidad(2, { Cuenta: 2 })], cuentas: [cuenta(1), cuenta(2)] }),
    foto("2026-06-01", { oportunidades: [oportunidad(1), oportunidad(2, { Cuenta: 2 })], cuentas: [cuenta(1, { Pais: "Colombia" }), cuenta(2)], etapas: { "Propuesta enviada": { Probabilidad: 0.55 } } }), { filtros: enMexico });
  assert.deepEqual([porQue(deLosDos, 1), porQue(deLosDos, 2)], ["Nadie la editó: cambió por un dato de su cuenta", "Nadie la editó: cambió por el catálogo de etapas"], "cada renglón dice sólo lo suyo");
  assert.deepEqual([diceQue(deLosDos, 1), diceQue(deLosDos, 2)], [["País de su cuenta: de México a Colombia"], ["Catálogo de etapas, probabilidad: de 50 % a 55 %"]]);
  const K = [contrato(1)], deContrato = parte("Contratos", foto("2026-05-01", { contratos: K }), foto("2026-06-01", { contratos: K, ...enColombia }), { filtros: enMexico });
  assert.deepEqual([cuadreDe(deContrato).cambios[0].editado, porQue(deContrato, 1)], [false, "Nadie lo editó: cambió por un dato de su cuenta"]);
  assert.deepEqual(porCuenta.cambios[0].campos, [{ campo: "cuenta-pais", nombre: "País de su cuenta", antes: "México", despues: "Colombia", sinEdicion: true }]);
});

// Prueba independiente del 23 de diciembre de 2026: a quien cambió de nombre se le iban todos sus registros, con una causa falsa
test("comparar: el filtro de responsable es la persona; que cambie de nombre no mueve ninguna cifra ni hace cambiar ningún registro", () => {
  const datos = { cuentas: [cuenta(1), cuenta(2)], contactos: [{ lista: "Contactos", id: 5, versionUtc: "v1", campos: { Title: "Contacto inventado", Cuenta: 1 } }], oportunidades: [oportunidad(1), oportunidad(2, { Cuenta: 2, Responsable: 2 })],
    contratos: [contrato(1), contrato(2, { Cuenta: 2, ResponsableCuenta: 2 })], actividades: [{ lista: "Actividades", id: 7, versionUtc: "v1", campos: { Title: "Actividad inventada", Cuenta: 1, Responsable: 1, Fecha: "2026-04-01" } }] };
  const otroNombre = [{ id: 1, nombre: "Ana Inventada Soto" }, usuarios[1]];
  const antes = foto("2026-05-01", datos), despues = foto("2026-06-01", { ...datos, usuarios: otroNombre });
  const deAna = { filtros: { ...SIN_FILTROS, responsable: "1" } };
  for (const lista of Object.keys(C.REGISTROS)) {
    const r = cuadreDe(parte(lista, antes, despues, deAna));
    assert.deepEqual([r.cambios.length, r.cuadre[0].inicial, r.cuadre.every(c => c.inicial === c.final && c.cuadra)], [0, 1, true], lista);
  }
  // Lo que sí cambió de manos se sigue diciendo
  const conCambio = parte("Oportunidades", antes, foto("2026-06-01", { ...datos, usuarios: otroNombre, oportunidades: [oportunidad(1), oportunidad(2, { Cuenta: 2, Responsable: 1 }, "v2")] }), deAna);
  assert.deepEqual(cuadreDe(conCambio).cambios.map(c => [c.llave, c.efecto.abiertas.clase]), [["2", "entra"]]);
  assert.deepEqual(diceQue(conCambio, 2), ["Responsable: de Beto Inventado a Ana Inventada Soto"]);
  // Dos personas con el mismo nombre siguen siendo dos
  const homonimas = foto("2026-06-01", { ...datos, usuarios: [usuarios[0], { id: 2, nombre: "Ana Inventada" }] });
  assert.deepEqual(cuadreDe(parte("Oportunidades", antes, homonimas, deAna)).cuadre.map(c => [c.inicial, c.final]), [[1, 1], [50, 50]]);
  assert.deepEqual(M.actividadPorResponsable([...homonimas.actividades, { ...homonimas.actividades[0], f: { responsable: "2" } }], Fm.dia("2026-04-10"), 30).map(x => [x.persona, x.responsable, x.n]), [["1", "Ana Inventada", 1], ["2", "Ana Inventada", 1]]);
});

test("comparar: a quien se dio de baja se le quitan sus registros a la vista, como en el tablero de ese día, y se dice que fue por eso", () => {
  const datos = { oportunidades: [oportunidad(1), oportunidad(2, { Responsable: 2 })], contratos: [contrato(1), contrato(2, { ResponsableCuenta: 2 })], actividades: [{ lista: "Actividades", id: 7, versionUtc: "v1", campos: { Title: "Actividad inventada", Cuenta: 1, Responsable: 1, Fecha: "2026-04-01" } }] };
  const con = foto("2026-05-01", datos), sinAna = foto("2026-06-01", { ...datos, usuarios: [usuarios[1]] }), VACIO = M.VACIOS.responsable, id = { Oportunidades: 1, Contratos: 1, Actividades: 7 };
  for (const lista of Object.keys(id)) {
    const de = (antes, despues, responsable) => { const p = parte(lista, antes, despues, { filtros: { ...SIN_FILTROS, responsable } }), r = cuadreDe(p); return [r.cuadre[0].inicial, r.cuadre[0].final, r.cambios.length, diceQue(p, id[lista]), porQue(p, id[lista]).replace(/^Nadie l[ao] editó/, "")]; };
    const BAJA = [["Su responsable se dio de baja: de Ana Inventada a (Sin responsable)"], ": cambió por la baja de su responsable"], REGRESO = [["Su responsable volvió a estar activo: de (Sin responsable) a Ana Inventada"], ": cambió por el regreso de su responsable"];
    assert.deepEqual(de(con, sinAna, VACIO), [0, 1, 1, ...BAJA], `${lista}: entra sin responsable`);
    assert.deepEqual(de(con, sinAna, "1"), [1, 0, 1, ...BAJA], `${lista}: sale de los de Ana`);
    assert.deepEqual(de(sinAna, con, "1"), [0, 1, 1, ...REGRESO], `${lista}: regresa`);
    assert.deepEqual(de(con, sinAna, null), [2 - (lista === "Actividades"), 2 - (lista === "Actividades"), 0, null, ""], `${lista}: sin filtro no cambia nada`);
  }
  // Si además alguien lo editó, no parece obra suya
  const editada = parte("Oportunidades", con, foto("2026-06-01", { ...datos, usuarios: [usuarios[1]], oportunidades: [oportunidad(1, { Prioridad: "Alta" }, "v2")] }), { filtros: { ...SIN_FILTROS, responsable: VACIO } });
  assert.deepEqual(diceQue(editada, 1), ["Su responsable se dio de baja: de Ana Inventada a (Sin responsable)", "Prioridad: de sin dato a Alta"]);
});

test("filtro de responsable: una liga con el nombre lleva a esa persona, y no elige por nadie si hay dos o ninguna", () => {
  const antes = foto("2026-05-01", {}), hoy = foto("2026-06-01", { usuarios: [{ id: 1, nombre: "Ana Inventada Soto" }, usuarios[1], { id: 3, nombre: "Beto Inventado" }] });
  assert.deepEqual([M.esNombre("Ana Inventada"), M.esNombre("1"), M.esNombre(M.VACIOS.responsable), M.esNombre(null)], [true, false, false, false]);
  assert.deepEqual(M.seLlaman("Ana Inventada", [hoy, antes]), ["1"], "así se llamaba en otra de las fechas leídas");
  assert.deepEqual([M.seLlaman("Beto Inventado", [antes, hoy]), M.seLlaman("Beto Inventado", [hoy, antes]), M.seLlaman("Nadie", [hoy, antes])], [["2"], ["2", "3"], []]);
});

// La misma prueba: una edición que no mueve la cifra tapaba que la había movido el catálogo
test("comparar: todo lo que entra en una cifra se dice, y va primero", () => {
  const conCatalogo = { etapas: { "Propuesta enviada": { Probabilidad: 0.79 } } };
  const dice = (a, b, catalogo = conCatalogo, filtros = SIN_FILTROS) => { const p = parte("Oportunidades", foto("2026-05-01", { oportunidades: a }), foto("2026-06-01", { oportunidades: b, ...catalogo }), { filtros }); return diceQue(p, 1); };
  const una = [oportunidad(1)], PROBABILIDAD = "Catálogo de etapas, probabilidad: de 50 % a 79 %";
  assert.deepEqual(dice(una, [oportunidad(1, { Competidor: "Competidor Inventado" }, "v2")]), [PROBABILIDAD, "Competidor: de sin dato a «Competidor Inventado»"]);
  assert.deepEqual(dice(una, [oportunidad(1, { HonorarioEsperado: 200000, Prioridad: "Alta" }, "v2")]), ["Honorario esperado de ERA: de 100 miles a 200 miles", PROBABILIDAD, "Prioridad: de sin dato a Alta"]);
  // El cambio de etapa es de la persona; del catálogo es sólo lo que cambió en la etapa que tiene ahora
  assert.deepEqual(dice([oportunidad(1, { Etapa: "Identificado" })], [oportunidad(1, {}, "v2")]), ["Etapa: de Identificado a Propuesta enviada", PROBABILIDAD]);
  assert.deepEqual(dice(una, [oportunidad(1, { Etapa: "Negociación" }, "v2")]), ["Etapa: de Propuesta enviada a Negociación"]);
  // Si la etapa deja de contar como abierta, la oportunidad sale de las dos cifras: se dice eso y no una probabilidad que ya no entra en ninguna
  assert.deepEqual(dice(una, una, { etapas: { "Propuesta enviada": { Probabilidad: 0.79, EsAbierta: false } } }), ["Catálogo de etapas, cuenta como abierta: de sí a no"]);
  // Lo que no entra en ninguna cifra no hace cambiar a quien nadie tocó: sin monto, en otra moneda o ya cerrada
  for (const campos of [{ HonorarioEsperado: null }, { HonorarioEsperado: 0 }, { Moneda: "Euros" }]) assert.deepEqual(dice([oportunidad(1, campos)], [oportunidad(1, campos)]), null, JSON.stringify(campos));
  assert.deepEqual(dice([oportunidad(1, { Etapa: "Cerrado perdido" })], [oportunidad(1, { Etapa: "Cerrado perdido" })], { etapas: { "Cerrado perdido": { Probabilidad: 0.1 } } }), null);
  // Con un filtro, primero lo que la hizo entrar; si salió, la probabilidad ya no cuenta para ella
  const deBeto = { ...SIN_FILTROS, responsable: "2" }, deAna = { ...SIN_FILTROS, responsable: "1" }, aBeto = [oportunidad(1, { Responsable: 2, Prioridad: "Alta" }, "v2")];
  assert.deepEqual(dice(una, aBeto, conCatalogo, deBeto), ["Responsable: de Ana Inventada a Beto Inventado", PROBABILIDAD, "Prioridad: de sin dato a Alta"]);
  assert.deepEqual(dice(una, aBeto, conCatalogo, deAna), ["Responsable: de Ana Inventada a Beto Inventado", "Prioridad: de sin dato a Alta"]);
  // En un contrato, cada dato con el que se calcula la cartera es suyo
  const deContrato = campos => diceQue(parte("Contratos", foto("2026-05-01", { contratos: [contrato(1)] }), foto("2026-06-01", { contratos: [contrato(1, { FechaInicio: "2026-02-01", ...campos }, "v2")] })), 1);
  const INICIO = "Inicio: de sin dato a 1 de febrero de 2026";
  assert.deepEqual(deContrato({ Honorario: 12000 }), ["Honorario: de 10 miles a 12 miles", INICIO]);
  assert.deepEqual(deContrato({ TipoIngreso: "Una sola vez" }), ["Tipo de ingreso: de Mensual recurrente a Una sola vez", INICIO]);
  assert.deepEqual(deContrato({ Moneda: "Euros" }), ["Moneda: de Dólares a Euros", INICIO]);
  assert.deepEqual(deContrato({ EstadoContrato: "Terminado" }), ["Estado: de Vigente a Terminado", INICIO]);
  // Cada dato que la definición de una cifra dice usar está entre los que se comparan
  for (const c of Object.values(M.CIFRAS)) {
    const nombres = parte(c.tipo === "contratos" ? "Contratos" : "Oportunidades", foto("2026-05-01", {}), foto("2026-06-01", {})).cfg.campos.map(x => x.nombre);
    const deCatalogo = { "Es abierta": "Catálogo de etapas, cuenta como abierta", Probabilidad: "Catálogo de etapas, probabilidad" };
    for (const k of c.columnas) assert.ok(nombres.includes(deCatalogo[k] || k), `${c.titulo}: ${k}`);
  }
});

// Que alguien haya editado un registro no quiere decir que eso movió la cifra: se separa con la cuenta, y sólo se dice «habría cambiado igual aunque nadie lo editara» si la cuenta lo comprueba
test("comparar: si alguien editó un registro, se distingue lo que movió su edición de lo que movió otra cosa", () => {
  const una = [oportunidad(1)], sube = { "Propuesta enviada": { Probabilidad: 0.79 } };
  // [qué parte de la cifra cambió sin la edición, por qué, los datos que movió otra cosa]
  const CIFRA = { Oportunidades: "ponderado", Contratos: "anualizada", Cuentas: "cuentas" };
  const separa = (lista, a, b, filtros = SIN_FILTROS) => {
    const p = parte(lista, foto("2026-05-01", a), foto("2026-06-01", b), { filtros }), c = cuadreDe(p).cambios[0], ajenos = c.campos.filter(x => x.sinEdicion).map(x => x.nombre);
    assert.equal(c.editado, true);
    return [c.efecto[CIFRA[lista]].sinEdicion, ajenos.length ? p.cfg.causa(c) : null, ajenos];
  };
  const deUna = (campos, etapas = sube, a = una) => separa("Oportunidades", { oportunidades: a }, { oportunidades: [oportunidad(1, campos, "v2")], etapas });
  const CATALOGO = "el catálogo de etapas", PROBABILIDAD = "Catálogo de etapas, probabilidad", NO = [null, null, []];
  assert.deepEqual(deUna({ Competidor: "Competidor Inventado" }), ["todo", CATALOGO, [PROBABILIDAD]]);
  assert.deepEqual(deUna({ HonorarioEsperado: 200000 }), ["parte", CATALOGO, [PROBABILIDAD]]);
  assert.deepEqual(deUna({ HonorarioEsperado: 200000 }, {}), NO, "el catálogo no cambió");
  assert.deepEqual(deUna({}, sube, [oportunidad(1, { Etapa: "Identificado" })]), NO, "la movieron de etapa: aunque la probabilidad de la nueva también cambió, sin la edición la cifra seguiría igual");
  assert.deepEqual(deUna({ Prioridad: "Alta" }, { "Propuesta enviada": { EsAbierta: false } }), ["todo", CATALOGO, ["Catálogo de etapas, cuenta como abierta"]]);
  // Con el filtro de responsable, su baja; con uno de la cuenta, el dato de la cuenta y no el cambio de cuenta
  const deAna = { ...SIN_FILTROS, responsable: "1" }, enMexico = { ...SIN_FILTROS, pais: "México" }, editado = { contratos: [contrato(1, { Honorario: 12000 }, "v2")] }, antes = { contratos: [contrato(1)] };
  assert.deepEqual(separa("Contratos", antes, { ...editado, usuarios: [usuarios[1]] }, deAna), ["todo", "la baja de su responsable", ["Su responsable se dio de baja"]]);
  assert.deepEqual(separa("Contratos", antes, { ...editado, cuentas: [cuenta(1, { Pais: "Colombia" })] }, enMexico), ["todo", "un dato de su cuenta", ["País de su cuenta"]]);
  assert.deepEqual(separa("Contratos", { ...antes, cuentas: [cuenta(1), cuenta(2, { Pais: "Colombia" })] }, { contratos: [contrato(1, { Cuenta: 2 }, "v2")], cuentas: [cuenta(1), cuenta(2, { Pais: "Colombia" })] }, enMexico), NO, "lo pasaron a otra cuenta");
  assert.deepEqual(separa("Contratos", { ...antes, cuentas: [cuenta(1), cuenta(2, { Pais: "Colombia" })] }, { contratos: [contrato(1, { Cuenta: 2 }, "v2")], cuentas: [cuenta(1, { Relacion: "Cliente" }), cuenta(2, { Pais: "Colombia" })] },
    { ...enMexico, relacion: "Prospecto" }), NO, "también cambió la cuenta que tenía, pero lo que se lee es el país de la nueva");
  // Dos causas a la vez se dicen juntas, y se lee bien después de «cambió por» y de «Bastó»
  assert.deepEqual(separa("Contratos", antes, { ...editado, usuarios: [usuarios[1]], cuentas: [cuenta(1, { Pais: "Colombia" })] }, { ...enMexico, responsable: "1" }),
    ["todo", "la baja de su responsable y un dato de su cuenta", ["Su responsable se dio de baja", "País de su cuenta"]]);
  // Si hicieron falta las dos cosas, no se le quita la suya a quien editó
  assert.deepEqual(separa("Contratos", { contratos: [contrato(1, { ResponsableCuenta: 2 })], cuentas: [cuenta(1, { Pais: "Colombia" })] }, { contratos: [contrato(1, {}, "v2")] }, { ...enMexico, responsable: "1" }), NO);
  // A una cuenta la mueven sus oportunidades y sus contratos
  assert.deepEqual(separa("Cuentas", { oportunidades: [oportunidad(1, { Responsable: 2 })] }, { oportunidades: [oportunidad(1, {}, "v2")], cuentas: [{ ...cuenta(1, { Notas: "Nota inventada" }), versionUtc: "v2" }] }, deAna), ["todo", "lo que pasó en sus oportunidades o en sus contratos", ["Sus oportunidades y contratos con estos filtros"]]);
});

// Una cuenta y un contacto se ven con un filtro por lo que está ligado a esa cuenta. Se dice lo que de verdad los hizo entrar o salir, no lo más común
test("comparar: por qué entró o salió una cuenta o un contacto que nadie editó: la baja de una persona, un dato de su cuenta, sus oportunidades o, si no se puede comprobar, otro registro ligado", () => {
  const contacto = (id, campos = {}) => ({ lista: "Contactos", id, versionUtc: "v1", campos: { Title: `Contacto inventado ${id}`, Cuenta: 1, ...campos } }), k = { contactos: [contacto(5)] };
  const por = (lista, filtro, a, b, id = lista === "Cuentas" ? 1 : 5) => {
    const p = parte(lista, foto("2026-05-01", { ...k, ...a }), foto("2026-06-01", { ...k, ...b }), { filtros: { ...SIN_FILTROS, ...filtro } });
    assert.equal(cuadreDe(p).cambios.find(c => c.llave === String(id)).editado, false);
    return [porQue(p, id).replace(/^Nadie l[ao] editó: cambió por /, ""), diceQue(p, id)];
  };
  const una = { oportunidades: [oportunidad(1)] }, sinAna = { usuarios: [usuarios[1]] }, cliente = { cuentas: [{ ...cuenta(1, { Relacion: "Cliente" }), versionUtc: "v2" }] };
  const BAJA = ["la baja de su responsable", ["Su responsable se dio de baja: de Ana Inventada a (Sin responsable)"]];
  assert.deepEqual(por("Cuentas", { responsable: M.VACIOS.responsable }, una, { ...una, ...sinAna }), BAJA, "entra");
  assert.deepEqual(por("Cuentas", { responsable: "1" }, una, { ...una, ...sinAna }), BAJA, "sale");
  assert.deepEqual(por("Contactos", { responsable: "1" }, una, { oportunidades: [oportunidad(1, { Notas: "Nota inventada" }, "v2")], ...sinAna }), BAJA, "la oportunidad también se editó, pero eso no lo movió");
  assert.deepEqual(por("Cuentas", { responsable: "1" }, { ...una, ...sinAna }, una), ["el regreso de su responsable", ["Su responsable volvió a estar activo: de (Sin responsable) a Ana Inventada"]]);
  assert.deepEqual(por("Contactos", { relacion: "Prospecto" }, una, { ...una, ...cliente }), ["un dato de su cuenta", ["Relación de su cuenta con ERA: de Prospecto a Cliente"]]);
  const deBeto = { oportunidades: [oportunidad(1, { Responsable: 2 }, "v2")] };
  assert.deepEqual(por("Cuentas", { responsable: "1" }, una, deBeto), ["lo que pasó en sus oportunidades o en sus contratos", ["Sus oportunidades y contratos con estos filtros: de 1 a 0"]]);
  assert.deepEqual(por("Contactos", { responsable: "1" }, {}, una), ["lo que pasó en las oportunidades o en los contratos de su cuenta", ["Oportunidades y contratos de su cuenta con estos filtros: de 0 a 1"]]);
  // Hicieron falta las dos: con una sola seguiría saliendo
  assert.deepEqual(por("Contactos", { responsable: "2", relacion: "Cliente" }, una, { ...deBeto, ...cliente }), ["un dato de su cuenta y por lo que pasó en las oportunidades o en los contratos de su cuenta",
    ["Relación de su cuenta con ERA: de Prospecto a Cliente", "Oportunidades y contratos de su cuenta con estos filtros: de 0 a 1"]]);
  // Sin versión nueva y con otra cuenta: nada de lo que se puede comprobar lo explica
  assert.deepEqual(por("Contactos", { responsable: "1" }, { ...una, contactos: [contacto(5, { Cuenta: 9 })] }, una).map(x => [x].flat()[0]), ["otro registro ligado", "Cumple los filtros: de no a sí"]);
  // Alguien lo pasó a otra cuenta y entró por eso. Lo que además pasó en la que tenía no lo trajo, y no se dice
  const dosCuentas = { cuentas: [cuenta(1), cuenta(2)] }, movido = parte("Contactos", foto("2026-05-01", { ...k, ...dosCuentas, ...una }), foto("2026-06-01", { ...dosCuentas, ...sinAna, contactos: [{ ...contacto(5, { Cuenta: 2 }), versionUtc: "v2" }],
    oportunidades: [oportunidad(1, { Responsable: 2 }, "v2"), oportunidad(2, { Cuenta: 2, Responsable: null })] }), { filtros: { ...SIN_FILTROS, responsable: M.VACIOS.responsable } });
  assert.deepEqual(cuadreDe(movido).cambios.map(c => [c.llave, c.editado, c.campos.map(x => x.nombre)]), [["5", true, ["Cuenta"]]]);
  // Dos cuentas, cada una por lo suyo
  const cuentas = { cuentas: [cuenta(1), cuenta(2)] }, p = parte("Cuentas", foto("2026-05-01", { ...cuentas, oportunidades: [oportunidad(1), oportunidad(2, { Cuenta: 2, Responsable: 2 })] }),
    foto("2026-06-01", { ...cuentas, ...sinAna, oportunidades: [oportunidad(1), oportunidad(2, { Cuenta: 2, Responsable: null }, "v2")] }), { filtros: { ...SIN_FILTROS, responsable: M.VACIOS.responsable } });
  assert.deepEqual([1, 2].map(id => porQue(p, id)), ["Nadie la editó: cambió por la baja de su responsable", "Nadie la editó: cambió por lo que pasó en sus oportunidades o en sus contratos"]);
  assert.deepEqual([1, 2].map(id => diceQue(p, id)), [BAJA[1], ["Sus oportunidades y contratos con estos filtros: de 0 a 1"]]);
});

// La regla que manda: cada cifra de la comparación es la del tablero de su fecha con los mismos filtros, también si alguien cambió de nombre o se dio de baja
test("comparar: el cuadre de cada cifra es la del tablero en las dos fechas, con datos, personas y filtros al azar, y nada cambia sin decir por qué", () => {
  let semilla = 7; const azar = () => (semilla = (semilla * 16807) % 2147483647) / 2147483647, uno = L => L[Math.floor(azar() * L.length)];
  const ETAPAS = catalogoEtapas().map(e => e.campos.Title), TIPOS = ["Mensual recurrente", "Una sola vez", "Porcentaje de lo recuperado", null];
  const monto = () => (azar() < 0.1 ? null : Math.round(azar() * 9e7) / 100), dinero = () => ({ TipoIngreso: uno(TIPOS), Moneda: azar() < 0.1 ? "Euros" : "Dólares" });
  const datos = () => ({
    cuentas: [1, 2, 3].map(id => cuenta(id, { Pais: uno(["México", "Colombia", null]), Relacion: uno(["Cliente", "Prospecto"]) })),
    contactos: [1, 2, 3].map(id => ({ lista: "Contactos", id, versionUtc: "v1", campos: { Title: `Contacto inventado ${id}`, Cuenta: id } })),
    // Cada una puede llamarse de otra forma o estar dada de baja; las dos primeras, además, llamarse igual
    usuarios: [{ id: 1, nombre: uno(["Ana Inventada", "Ana Inventada Soto"]) }, { id: 2, nombre: uno(["Beto Inventado", "Ana Inventada"]) }, { id: 3, nombre: "Carla Inventada" }].filter(() => azar() < 0.8),
    etapas: { "Negociación": { Probabilidad: uno([0.6, 0.7]), EsAbierta: azar() < 0.9 }, "Propuesta enviada": { Probabilidad: uno([0.5, 0.79]) } }
  });
  // Los registros de la segunda fecha son los de la primera, con cambios en algunos: los demás se quedan en su versión
  const sigue = (L, cambia) => L.filter(() => azar() < 0.95).map(x => (azar() < 0.4 ? { ...x, versionUtc: "v2", campos: { ...x.campos, ...cambia() } } : x));
  const oportunidades = () => Array.from({ length: 30 }, (_, i) => oportunidad(i + 1, otraOportunidad())), otraOportunidad = () => ({ Cuenta: 1 + Math.floor(azar() * 3), Responsable: uno([1, 2, 3, null]), Etapa: uno(ETAPAS), HonorarioEsperado: monto(), ...dinero() });
  const contratos = () => Array.from({ length: 20 }, (_, i) => contrato(i + 1, otroContrato())), otroContrato = () => ({ Cuenta: 1 + Math.floor(azar() * 3), ResponsableCuenta: uno([1, 2, 3]), EstadoContrato: uno(["Vigente", "En renovación", "Terminado"]), Honorario: monto(), ...dinero() });
  const actividades = () => Array.from({ length: 12 }, (_, i) => ({ lista: "Actividades", id: i + 1, versionUtc: "v1", campos: { Title: "Actividad inventada", Fecha: "2026-04-01", ...otraActividad() } })), otraActividad = () => ({ Cuenta: 1 + Math.floor(azar() * 3), Responsable: uno([1, 2, 3, null]) });
  const usados = Object.fromEntries(M.FILTROS.map(([k]) => [k, 0])), causas = new Set();
  let cifras = 0, sinEditar = 0, editados = 0, separados = 0;
  for (let n = 0; n < 400; n++) {
    const de = { ...datos(), oportunidades: oportunidades(), contratos: contratos(), actividades: actividades() };
    const a = { ...datos(), oportunidades: sigue(de.oportunidades, otraOportunidad), contratos: sigue(de.contratos, otroContrato), actividades: sigue(de.actividades, otraActividad) };
    a.cuentas = a.cuentas.map((x, i) => (JSON.stringify(x) === JSON.stringify(de.cuentas[i]) ? x : { ...x, versionUtc: "v2" })); // el dato de una cuenta no cambia sin una versión nueva
    const antes = foto("2026-05-01", de), despues = foto("2026-06-01", a);
    const filtros = { ...SIN_FILTROS, responsable: azar() < 0.5 ? uno(["1", "2", "3", M.VACIOS.responsable]) : null, pais: azar() < 0.3 ? uno(["México", M.VACIOS.pais]) : null, relacion: azar() < 0.2 ? "Cliente" : null, tipo: azar() < 0.1 ? "Broker" : null, etapa: azar() < 0.2 ? uno(ETAPAS) : null };
    for (const k of Object.keys(usados)) usados[k] += filtros[k] != null;
    const F = [antes, despues].map(D => M.filtrar(D, filtros)), tablero = F.map(M.calcularCifras);
    // Las listas sin cifra en el tablero se cuentan como en su sección
    const enSeccion = [antes, despues].map((D, i) => ({ ...F[i], ...M.conCuentas(D, F[i], filtros) }));
    for (const lista of Object.keys(C.REGISTROS)) {
      const p = parte(lista, antes, despues, { filtros }), r = cuadreDe(p);
      for (const c of r.cuadre) {
        const k = M.CIFRAS[c.clave]?.unidad ? 1000 : 1, dice = i => (M.CIFRAS[c.clave] ? tablero[i][c.clave].valor : enSeccion[i][c.clave].length) / k;
        cifras++;
        assert.ok(c.cuadra, `${c.clave}: diferencia ${c.diferencia}`);
        assert.ok(Math.abs(c.inicial - dice(0)) < 0.00001 && Math.abs(c.final - dice(1)) < 0.00001, `${lista}, ${c.clave}, ${JSON.stringify(filtros)}: ${c.inicial} y ${c.final}, no ${dice(0)} y ${dice(1)}`);
      }
      // Con los registros de esta lista como estaban en la primera fecha: lo que dice que no fue por una edición lo habría movido igual
      const intactos = foto("2026-06-01", { ...a, [C.REGISTROS[lista].datos]: de[C.REGISTROS[lista].datos] }), sin = new Map(cuadreDe(parte(lista, antes, intactos, { filtros })).cambios.map(c => [c.llave, c]));
      for (const c of r.cambios) for (const [clave, e] of Object.entries(c.efecto)) {
        if (c.editado !== true || c.clase !== "cambio") continue;
        editados++; separados += !!e.sinEdicion;
        const igual = sin.get(c.llave)?.efecto[clave];
        if (e.sinEdicion) assert.ok(igual && p.cfg.causa(c), `${lista} ${c.llave}: dice que no fue por una edición`);
        if (e.sinEdicion === "todo") assert.ok(igual.despues === e.despues || Math.abs(igual.despues - e.despues) < 1e-9, `${lista} ${c.llave}: ${igual.despues} y ${e.despues}`);
        if (!igual) assert.ok(!c.campos.some(x => x.sinEdicion) || Object.values(c.efecto).some(x => x.sinEdicion), `${lista} ${c.llave}: se lo quita a quien lo editó`);
      }
      for (const c of r.cambios.filter(x => x.editado === false)) { sinEditar++; causas.add(p.cfg.sinEditar(c)); assert.ok(diceQue(p, c.llave).length && p.cfg.sinEditar(c).includes(": cambió por "), `${lista} ${c.llave}: cambió, nadie lo editó y no se dice por qué`); }
    }
  }
  assert.ok(Object.values(usados).every(v => v > 20) && sinEditar > 500 && separados > 200 && editados > 2 * separados, JSON.stringify({ usados, sinEditar, editados, separados }));
  for (const c of ["la baja de su responsable", "el regreso de su responsable", "un dato de su cuenta", "el catálogo de etapas"]) assert.ok([...causas].some(t => t.includes(c)), c);
});

test("comparar: empieza por la cifra que se venía viendo o por la primera que cambió", () => {
  const antes = foto("2026-05-01", { oportunidades: [oportunidad(1)], contratos: [contrato(1)] }), despues = foto("2026-06-01", { oportunidades: [oportunidad(1)], contratos: [contrato(1, { Honorario: 12000 }, "v2")] });
  const partes = [parte("Contratos", antes, despues), parte("Oportunidades", antes, despues)];
  assert.equal(C.cifraInicial(partes, T.comparar), "anualizada", "cambiaron el ingreso recurrente y la cartera: se empieza por la que forma la meta");
  assert.equal(C.cifraInicial(partes, T.comparar, "ponderado"), "ponderado");
  const sinMonto = foto("2026-06-01", { oportunidades: [oportunidad(1)], contratos: [contrato(1), contrato(2, { Honorario: null })] });
  assert.equal(C.cifraInicial([parte("Contratos", antes, sinMonto), parte("Oportunidades", antes, sinMonto)], T.comparar), "activos", "ninguna de la meta cambió: la primera que sí");
  assert.equal(C.cifraInicial([parte("Oportunidades", antes, despues)], T.comparar, "recurrente"), "ponderado", "sin cambios y sin esa cifra en la sección, la de la meta");
});

test("las cuentas y los contactos que se ven con filtros son los de las oportunidades y los contratos que los cumplen", () => {
  const D = foto("2026-05-01", { cuentas: [cuenta(1), cuenta(2), cuenta(3)], contactos: [{ lista: "Contactos", id: 5, campos: { Title: "Contacto inventado", Cuenta: 2 } }, { lista: "Contactos", id: 6, campos: { Title: "Otro", Cuenta: 3 } }], oportunidades: [oportunidad(1, { Cuenta: 2, Responsable: 2 })], contratos: [contrato(1)] });
  const con = filtros => { const r = M.conCuentas(D, M.filtrar(D, filtros), filtros); return [r.cuentas.map(c => c.id), r.contactos.map(c => c.id)]; };
  assert.deepEqual(con(SIN_FILTROS), [[1, 2, 3], [5, 6]]);
  assert.deepEqual(con({ ...SIN_FILTROS, responsable: "2" }), [[2], [5]]);
  assert.deepEqual(M.conCuentas({ ...D, contactos: null }, M.filtrar(D, SIN_FILTROS), SIN_FILTROS).contactos, [], "sin permiso para ver contactos no hay ninguno");
});

/* ---------- Los pasos, en palabras ---------- */

const paso = (campos, mas = {}) => ({ tipo: "Oportunidad", id: "1", cuando_utc: "2026-05-01T18:00:00Z", quien: "Ana Inventada", actividad: "COM-O15", actividad_nombre: "Oportunidad actualizada", evento: 9, campos, ...mas });
const cambio = (campo, antes, despues) => ({ campo, nombre: campo, antes, despues });
const textos = (pasos, mas = {}) => C.traducirPasos(pasos, { esquema, conContactos: true, nombrar: C.crearNombres(foto("2026-05-01", {}), foto("2026-06-01", { cuentas: [cuenta(1), cuenta(4)] })), ...mas })[0].campos.map(c => [c.antes, c.despues]);

test("historia: cada dato se lee con su nombre y no con su identificador; lo que no se encuentra se dice sin adivinar", () => {
  assert.deepEqual(textos([paso([cambio("CuentaId", 1, 4), cambio("CuentaId", 1, 77), cambio("ServicioId", null, 3), cambio("ResponsableId", 1, 8)])]),
    [["Cuenta inventada 1", "Cuenta inventada 4"], ["Cuenta inventada 1", "Cuenta 77"], [null, "Auditoría inventada"], ["Ana Inventada", "Persona 8"]]);
  assert.deepEqual(textos([paso([cambio("Etapa", "Identificado", "Negociación"), cambio("HonorarioEsperado", 35000, 41500.5), cambio("FechaProximoPaso", "2026-05-02", null), cambio("PorcentajeHonorario", 20, 25)])]),
    [["Identificado", "Negociación"], ["35 miles", "41.5 miles"], ["2 de mayo de 2026", null], ["20", "25"]]);
  assert.deepEqual(textos([paso([cambio("RenovacionAutomatica", false, true)], { tipo: "Contrato" })]), [["no", "sí"]]);
  assert.deepEqual(textos([paso([cambio("OportunidadId", null, 12)], { tipo: "Actividad" })]), [[null, "OP-012"]]);
});
test("historia: un importe que cambió menos que el redondeo se dice completo, y un texto largo dice cuántos caracteres tiene", () => {
  assert.deepEqual(textos([paso([cambio("HonorarioEsperado", 35000, 35001)])]), [["35,000", "35,001"]]);
  const largo = "palabra ".repeat(30).trim();
  const [[a, b]] = textos([paso([cambio("ProximoPaso", largo, `${largo} más`)])]);
  assert.match(a, /^«palabra .*palabra…» \(239 caracteres\)$/);
  assert.match(b, /\(243 caracteres\)$/);
  assert.deepEqual(textos([paso([cambio("ProximoPaso", "Llamar\n  mañana", "")])]), [["«Llamar mañana»", null]]);
});
test("historia: quien no ve los contactos tampoco se entera de sus cambios; un dato que el esquema no conoce se enseña como llegó", () => {
  const p = [paso([cambio("ContactoPrincipalId", 1, 2), cambio("Prioridad", "Alta", "Baja")])];
  assert.deepEqual(textos(p, { conContactos: false }), [["Alta", "Baja"]]);
  assert.equal(textos(p).length, 2);
  assert.ok(!parte("Oportunidades", foto("2026-05-01", {}), foto("2026-06-01", {}), { conContactos: false }).cfg.campos.some(c => c.clave === "ContactoPrincipal"));
  assert.deepEqual(textos([paso([cambio("Nuevo", 1, 2)]), paso([])]), [[1, 2]]);
});
test("historia: el alta se dice con su sustantivo; lo que llegó con la carga de datos no dice que alguien lo creó", () => {
  assert.equal(C.textoDeAlta("Oportunidades", [paso([])]), "Se creó la oportunidad");
  assert.equal(C.textoDeAlta("Contratos", [paso([])]), "Se creó el contrato");
  assert.equal(C.textoDeAlta("Cuentas", [paso([], { evento: null, quien: null, actividad_nombre: "Registro cargado al sistema" })]), "Registro cargado al sistema");
});
