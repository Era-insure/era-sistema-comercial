// Pruebas de los requisitos de la matriz de controles del libro de auditoría operativa que se
// comprueban sin navegador: R06 (clasificación de datos), R13 (marca de origen, partes puras),
// R19 (concordancia entre esquema, contrato y columnas que usa el front) y R21 (catálogos sólo por
// Administra, con movimiento). R01 y la marca dentro del archivo se prueban en pruebas/e2e.
// Uso: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { crearServidorSimulado } from "../../src/simulado/servidor.js";
import { crearFlujosSimulados } from "../../src/simulado/flujos.js";
import { crearClienteFlujos, FLUJOS, LISTAS_DE_DATOS, LISTAS_CATALOGO, RESERVADAS } from "../../src/flujos.js";
import { claseColumna, puedeDescargar, sello, LEYENDA_COPIA } from "../../src/vistas/registros.js";
import { prepararDatos, ROLES } from "../../src/modelo.js";
import { dia, isoDeDia } from "../../src/formato.js";

const raiz = new URL("../../", import.meta.url);
const leer = r => readFileSync(new URL(r, raiz), "utf8");
const esquema = JSON.parse(leer("esquema/listas.json"));
const contrato = leer("flujos/CONTRATO.md");
const B = "https://graph.microsoft.com/v1.0", SITIO = "demo.sharepoint.example:/sites/ComercialDemo", HOY = dia("2026-11-30");
const URLS = Object.fromEntries(Object.values(FLUJOS).map(n => [n, `https://flujos.demo.example/${n}`]));
function entorno() {
  const s = crearServidorSimulado({ esquema, base: B, sitio: SITIO, hoyDia: HOY });
  const f = crearFlujosSimulados({ servidor: s, esquema, base: B, sitio: SITIO, hoyIso: () => isoDeDia(HOY) });
  const cli = oid => crearClienteFlujos({ urls: URLS, obtenerToken: async () => s.token(oid), fetch: f.fetch, esquema, esperar: async () => {} });
  const directo = async (oid, flujo, cuerpo) => { const r = await f.fetch(URLS[flujo], { method: "POST", headers: { authorization: `Bearer ${s.token(oid)}` }, body: JSON.stringify(cuerpo) }); return { estado: r.status, cuerpo: await r.json() }; };
  return { s, cli, directo };
}
const CLASES = ["personal", "comercial confidencial", "bitácora", "catálogo"];
const seccion = (titulo, siguiente) => { const i = contrato.indexOf(titulo); assert.ok(i >= 0, `falta la sección «${titulo}» en el contrato`); const j = siguiente ? contrato.indexOf(siguiente, i + 1) : contrato.length; return contrato.slice(i, j); };
const enumeracion = (texto, propiedad) => { const m = texto.match(new RegExp(`"${propiedad}"[^\\n]*?"enum": \\[([^\\]]*)\\]`)); assert.ok(m, `sin enumeración de «${propiedad}»`); return JSON.parse(`[${m[1]}]`); };
const igualesSinOrden = (a, b, msg) => assert.deepEqual([...a].sort(), [...b].sort(), msg);

/* ---------- R06: clasificación ---------- */
test("R06: cada lista y cada columna tienen una clase válida; ninguna queda sin clasificar", () => {
  for (const l of esquema.listas) {
    assert.ok(CLASES.includes(l.clasificacion), `${l.nombre} sin clase válida`);
    for (const c of l.columnas) {
      const clase = c.clasificacion || l.clasificacion;
      assert.ok(CLASES.includes(clase), `${l.nombre}.${c.interno} sin clase`);
    }
  }
  igualesSinOrden(Object.keys(esquema.clasificacion_de_datos.descargas), CLASES, "la regla de descargas cubre las cuatro clases");
  assert.equal(esquema.listas.find(l => l.nombre === "Contactos").clasificacion, "personal");
  assert.equal(esquema.listas.find(l => l.nombre === "Movimientos").clasificacion, "bitácora");
  assert.deepEqual(esquema.clasificacion_de_datos.descargas["bitácora"], [], "la bitácora no se descarga");
  for (const l of esquema.listas) for (const c of l.columnas) if (/^(RegistradoPor|RealizadoPor)(Correo|Nombre)$/.test(c.interno)) assert.equal(c.clasificacion || l.clasificacion, "personal", `${l.nombre}.${c.interno}`);
});

test("R06: la clase decide la descarga en el front y en el flujo RC_RegistrarDescarga", async () => {
  assert.equal(puedeDescargar(esquema, ["Consulta"], "personal"), false);
  assert.equal(puedeDescargar(esquema, ["Registra"], "personal"), true);
  assert.equal(puedeDescargar(esquema, ["Administra"], "bitácora"), false);
  assert.equal(puedeDescargar(esquema, ["Consulta"], "comercial confidencial"), false);
  assert.equal(puedeDescargar(esquema, ["Registra"], "comercial confidencial"), true);
  assert.equal(claseColumna(esquema, "Oportunidades", "registrado"), "personal");
  assert.equal(claseColumna(esquema, "Oportunidades", "contacto"), "personal");
  assert.equal(claseColumna(esquema, "Oportunidades", "etapa"), "comercial confidencial");
  const { s, directo } = entorno();
  const consulta = await directo("demo-oid-consulta", "RC_RegistrarDescarga", { lista: "Contactos", formato: "csv", filas: 3 });
  // Consulta sólo visualiza: RC_RegistrarDescarga no la tiene entre sus personas (decisión del 30 de noviembre de 2026)
  assert.equal(consulta.estado, 403);
  assert.equal(consulta.cuerpo.codigo, "noAutorizado");
  const consultaOtra = await directo("demo-oid-consulta", "RC_RegistrarDescarga", { lista: "Oportunidades", formato: "csv", filas: 3 });
  assert.equal(consultaOtra.estado, 403);
  const registra = await directo("demo-oid-registra", "RC_RegistrarDescarga", { lista: "Contactos", formato: "csv", filas: 3, archivo: "Sistema_comercial_Contactos_2026-11-30_120000_v1.0.0.csv" });
  assert.equal(registra.estado, 200);
  const mov = s.exportarListas().Movimientos.find(m => m.campos.Title === registra.cuerpo.movimiento);
  assert.equal(JSON.parse(mov.campos.CamposCambiados).archivo, "Sistema_comercial_Contactos_2026-11-30_120000_v1.0.0.csv");
  assert.equal((await directo("demo-oid-administra", "RC_RegistrarDescarga", { lista: "Movimientos", formato: "csv", filas: 1 })).cuerpo.codigo, "listaNoPermitida");
});

/* ---------- R13: partes puras de la marca de origen ---------- */
test("R13: el nombre del archivo lleva fecha y hora; la leyenda es «Copia no controlada»", () => {
  assert.equal(sello(new Date(2026, 10, 30, 8, 5, 9)), "2026-11-30_080509");
  assert.equal(LEYENDA_COPIA, "Copia no controlada");
  assert.match(leer("src/vistas/registros.js"), /Sistema_comercial_\$\{lista\}_\$\{sello\(ahora\)\}_v\$\{VERSION\}/);
});

/* ---------- R19: concordancia entre esquema, contrato y front ---------- */
test("R19: los flujos del esquema, del front y del contrato son los mismos", () => {
  const delEsquema = esquema.escritura.flujos.map(f => f.nombre);
  for (const n of Object.values(FLUJOS)) assert.ok(delEsquema.includes(n), `${n} falta en el esquema`);
  for (const n of delEsquema) assert.ok(contrato.includes(`## `) && new RegExp(`^## [0-9a-z ]+\\. ${n}\\b`, "m").test(contrato), `${n} sin sección en el contrato`);
});

test("R19: listas permitidas de RC_Guardar, RC_Consultar y RC_RegistrarDescarga concuerdan", () => {
  const g = esquema.escritura.flujos.find(f => f.nombre === "RC_Guardar");
  igualesSinOrden(g.listas_permitidas, LISTAS_DE_DATOS, "RC_Guardar: datos esquema/front");
  igualesSinOrden(g.catalogos_solo_administra, LISTAS_CATALOGO, "RC_Guardar: catálogos esquema/front");
  igualesSinOrden(enumeracion(seccion("## 3. RC_Guardar", "## 4. RC_Consultar"), "lista"), [...LISTAS_DE_DATOS, ...LISTAS_CATALOGO], "RC_Guardar: contrato");
  const consultar = enumeracion(seccion("## 4. RC_Consultar", "## 4 bis."), "listas");
  assert.ok(!consultar.includes("Contactos") && !consultar.includes("Movimientos"), "RC_Consultar no devuelve datos personales ni bitácora");
  const fuenteSim = leer("src/simulado/flujos.js");
  igualesSinOrden(JSON.parse(fuenteSim.match(/const LISTAS_CONSULTA = (\[[^\]]*\])/)[1]), consultar, "RC_Consultar: simulador/contrato");
  igualesSinOrden(JSON.parse(leer("src/flujos.js").match(/const LISTAS_CONSULTA = (\[[^\]]*\])/)[1]), consultar, "RC_Consultar: front/contrato");
  const descarga = enumeracion(seccion("## 5. RC_RegistrarDescarga", "## 6."), "lista");
  igualesSinOrden(JSON.parse(fuenteSim.match(/const LISTAS_DESCARGA = (\[[^\]]*\])/)[1]), descarga, "RC_RegistrarDescarga: simulador/contrato");
  for (const l of descarga) assert.ok(esquema.listas.some(x => x.nombre === l), `${l} no está en el esquema`);
  const mov = esquema.listas.find(l => l.nombre === "Movimientos").columnas.find(c => c.interno === "ListaElemento").opciones;
  for (const l of [...LISTAS_DE_DATOS, ...LISTAS_CATALOGO]) assert.ok(mov.includes(l), `Movimientos.ListaElemento sin ${l}`);
});

test("R19: columnas reservadas, búsquedas con «Id» y códigos de error del flujo están en el contrato", () => {
  const s3 = seccion("## 3. RC_Guardar", "## 4. RC_Consultar");
  for (const r of RESERVADAS) assert.ok(s3.includes(`\`${r}\``), `${r} no aparece como reservada en el contrato`);
  const refs = new Set(esquema.listas.filter(l => LISTAS_DE_DATOS.includes(l.nombre)).flatMap(l => l.columnas.filter(c => ["busqueda", "persona"].includes(c.tipo)).map(c => `${c.interno}Id`)));
  for (const r of refs) assert.ok(s3.includes(`\`${r}\``), `${r} falta en la regla de búsquedas del contrato`);
  const codigos = new Set([...leer("src/simulado/flujos.js").matchAll(/error\(\d{3}, "(\w+)"/g)].map(m => m[1]));
  assert.ok(codigos.size >= 8);
  for (const c of codigos) assert.ok(contrato.includes(`\`${c}\``), `el código «${c}» del flujo simulado no está en el contrato`);
});

test("R19: toda columna que lee el front existe en el esquema", () => {
  const internos = new Set(["Title", ...esquema.listas.flatMap(l => l.columnas.map(c => c.interno))]);
  const archivos = ["src/modelo.js", "src/app.js", ...readdirSync(new URL("src/vistas/", raiz)).map(f => `src/vistas/${f}`)];
  const usadas = new Map();
  for (const a of archivos) for (const m of leer(a).matchAll(/campos(?:\?)?\.([A-Z][A-Za-z]+)/g)) usadas.set(m[1], a);
  assert.ok(usadas.size >= 25, `se esperaban muchas columnas, hubo ${usadas.size}`);
  for (const [c, a] of usadas) assert.ok(internos.has(c), `${a} usa la columna «${c}», que no está en el esquema`);
});

test("R19: las columnas del formulario salen del esquema y los roles del front son los del esquema", () => {
  assert.match(leer("src/vistas/registro.js"), /columnasDeLista\(ctx\.esquema, lista\)/);
  igualesSinOrden(ROLES, esquema.roles_aplicacion.map(r => r.valor), "roles");
});

/* ---------- R21: catálogos sólo por Administra ---------- */
test("R21: Registra no cambia catálogos (403) y Administra sí, con movimiento antes y después", async () => {
  const { s, cli } = entorno();
  const reg = cli("demo-oid-registra"), adm = cli("demo-oid-administra");
  const leido = await adm.consultar({ conContactos: false });
  const etapa = leido.catalogoEtapas.find(e => e.campos.Title === "Propuesta enviada");
  await assert.rejects(reg.guardar({ lista: "CatalogoEtapas", elemento: etapa, campos: { Probabilidad: 0.9 } }), e => e.estado === 403 && e.codigo === "sinPermisoCatalogo");
  await assert.rejects(cli("demo-oid-consulta").guardar({ lista: "CatalogoServicios", campos: { Title: "x" } }), e => e.estado === 403);
  assert.equal(s.exportarListas().CatalogoEtapas.find(e => e.id === etapa.id).campos.Probabilidad, etapa.campos.Probabilidad, "sin cambio tras el rechazo");
  const r = await adm.guardar({ lista: "CatalogoEtapas", elemento: etapa, campos: { Probabilidad: 0.55 } });
  assert.equal(r.version, "2.0");
  const mov = s.exportarListas().Movimientos.find(m => m.campos.Title === r.movimiento);
  assert.equal(mov.campos.ListaElemento, "CatalogoEtapas");
  assert.equal(mov.campos.RealizadoPorOid, "demo-oid-administra");
  assert.deepEqual(JSON.parse(mov.campos.CamposCambiados).Probabilidad, { antes: etapa.campos.Probabilidad, despues: 0.55 });
  // El cambio llega al cálculo de todos
  const D = prepararDatos(await reg.consultar({ conContactos: true }), { corte: HOY, moneda: "Dólares" });
  assert.equal(D.etapas.find(e => e.Etapa === "Propuesta enviada").Probabilidad, 0.55);
  const alta = await adm.guardar({ lista: "CatalogoServicios", campos: { Title: "Servicio de prueba", Activo: true } });
  assert.ok(s.exportarListas().Movimientos.some(m => m.campos.Title === alta.movimiento && m.campos.Accion === "Crear"));
});
