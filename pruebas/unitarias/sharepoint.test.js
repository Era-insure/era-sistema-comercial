// Pruebas de la capa de SharePoint: cliente de Graph, repositorio y servidor simulado (que hace
// cumplir el esquema como SharePoint: las personas sólo leen; escribe el dueño de los flujos).
// Uso: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { crearClienteGraph, ErrorGraph, mensajeParaPersona } from "../../src/graph.js";
import { crearRepositorio, fechaDesdeGraph } from "../../src/datos.js";
import { crearServidorSimulado, MENSAJE_ACCESO_DENEGADO } from "../../src/simulado/servidor.js";
import { dia } from "../../src/formato.js";

const BASE = "https://graph.microsoft.com/v1.0";
const SITIO = "demo.sharepoint.example:/sites/ComercialDemo";
const DUENO = "demo-oid-propietario-flujos";
const esquema = JSON.parse(readFileSync(new URL("../../esquema/listas.json", import.meta.url), "utf8"));
const nuevo = () => crearServidorSimulado({ esquema, base: BASE, sitio: SITIO, tamanoPagina: 25, latenciaMs: 0, hoyDia: dia("2026-11-30") });
const json = (estado, cuerpo, enc = {}) => new Response(cuerpo == null ? null : JSON.stringify(cuerpo), { status: estado, headers: { "content-type": "application/json", ...enc } });

function cliente(s, oid) {
  return async (metodo, ruta, cuerpo, extra = {}) => {
    const r = await s.fetch(BASE + ruta, { method: metodo, headers: { authorization: `Bearer ${s.token(oid)}`, "content-type": "application/json", ...extra }, body: cuerpo ? JSON.stringify(cuerpo) : undefined });
    const texto = await r.text();
    return { estado: r.status, cuerpo: texto ? JSON.parse(texto) : null, encabezados: r.headers };
  };
}
const L = s => `/sites/${s.sitioId}/lists`;
function falso(respuestas) {
  const llamadas = [];
  const fetch = async (url, init) => {
    llamadas.push({ url, metodo: init.method, encabezados: init.headers });
    const r = respuestas.shift();
    if (r instanceof Error) throw r;
    return typeof r === "function" ? r(url, init) : r;
  };
  return { fetch, llamadas };
}
const nuevoCliente = (f, extra = {}) => {
  const esperas = [];
  return { c: crearClienteGraph({ base: BASE, obtenerToken: async () => "t", fetch: f.fetch, esperar: async ms => { esperas.push(ms); }, ...extra }), esperas };
};

test("Graph: lectura con reintentos 2, 5 y 10 segundos, Retry-After, y escrituras de un solo intento", async () => {
  const f = falso([json(503, {}, { "retry-after": "7" }), json(500, {}), json(200, { value: [1] })]);
  const { c, esperas } = nuevoCliente(f);
  assert.deepEqual(await c.leer("/a"), { value: [1] });
  assert.deepEqual(esperas, [7000, 5000]);
  const f2 = falso([429, 429, 429, 429].map(() => json(429, { error: { code: "TooManyRequests" } }, { "retry-after": "2" })));
  const r2 = nuevoCliente(f2);
  await assert.rejects(r2.c.leer("/a"), e => e.estado === 429 && e.reintentarEn === 2);
  assert.equal(f2.llamadas.length, 4);
  const f3 = falso([json(429, {}, { "retry-after": "3" })]);
  const r3 = nuevoCliente(f3);
  await assert.rejects(r3.c.crear("/items", { Title: "x" }), e => e.estado === 429);
  assert.equal(f3.llamadas.length, 1);
  assert.match(mensajeParaPersona(new ErrorGraph({ estado: 429, reintentarEn: 3 })), /esperar 3 segundos/);
  assert.throws(() => r3.c.actualizarCampos("/items/1/fields", { Title: "y" }, null), /etiqueta de entidad/);
});

test("Graph: corte por tiempo límite, lotes de 20 y @odata.nextLink hasta el final", async () => {
  const colgada = () => (url, init) => new Promise((_, rechazar) => init.signal.addEventListener("abort", () => rechazar(new DOMException("corte", "AbortError"))));
  const f = falso([colgada(), colgada(), colgada(), colgada()]);
  await assert.rejects(nuevoCliente(f, { tiempoLimiteMs: 20 }).c.leer("/a"), e => e.codigo === "timeout");
  const lotes = [];
  const responder = (url, init) => { const reqs = JSON.parse(init.body).requests; lotes.push(reqs.length); return json(200, { responses: reqs.map(r => ({ id: r.id, status: 200, body: { n: r.id } })) }); };
  const r = await nuevoCliente(falso([responder, responder, responder])).c.lote(Array.from({ length: 45 }, (_, i) => ({ ruta: `/x/${i}` })));
  assert.deepEqual(lotes, [20, 20, 5]);
  assert.equal(r[44].cuerpo.n, "45");
  const f4 = falso([json(200, { value: [1, 2], "@odata.nextLink": `${BASE}/p2` }), json(200, { value: [3] })]);
  assert.deepEqual(await nuevoCliente(f4).c.leerTodo("/p1"), [1, 2, 3]);
});

test("SharePoint simulado: las personas sólo leen; cualquier escritura directa es acceso denegado", async () => {
  const s = nuevo();
  const registra = cliente(s, "demo-oid-registra"), consulta = cliente(s, "demo-oid-consulta");
  const r = await registra("POST", `${L(s)}/Oportunidades/items`, { fields: { Title: "directo" } });
  assert.equal(r.estado, 403);
  assert.equal(r.cuerpo.error.message, MENSAJE_ACCESO_DENEGADO);
  const op = s.exportarListas().Oportunidades[0];
  assert.equal((await registra("PATCH", `${L(s)}/Oportunidades/items/${op.id}/fields`, { Prioridad: "Alta" })).estado, 403);
  const mov = s.exportarListas().Movimientos[0];
  for (const quien of [registra, consulta]) {
    assert.equal((await quien("PATCH", `${L(s)}/Movimientos/items/${mov.id}/fields`, { Accion: "Crear" })).estado, 403);
    assert.equal((await quien("DELETE", `${L(s)}/Movimientos/items/${mov.id}`)).estado, 403);
  }
  assert.equal((await consulta("GET", `${L(s)}/Contactos/items`)).estado, 403);
  assert.equal((await consulta("GET", `${L(s)}/Movimientos/items`)).estado, 403);
  assert.equal((await registra("GET", `${L(s)}/Contactos/items`)).estado, 200);
  assert.equal((await cliente(s, "oid-que-no-existe")("GET", `${L(s)}/Cuentas/items`)).estado, 401);
});

test("SharePoint simulado: validación de lista, columnas, título único, etiqueta de entidad y versiones (como dueño de los flujos)", async () => {
  const s = nuevo();
  const dueno = cliente(s, DUENO);
  const cuenta = s.exportarListas().Cuentas[0].id;
  const base = { Title: "Oportunidad de prueba", CuentaLookupId: cuenta, ResponsableLookupId: 11, Etapa: "Propuesta enviada", ProximoPaso: "Llamar", FechaProximoPaso: "2026-12-05" };
  const mala = await dueno("POST", `${L(s)}/Oportunidades/items`, { fields: base });
  assert.equal(mala.estado, 400);
  assert.match(mala.cuerpo.error.message, /Faltan los datos que exige la etapa/);
  const ok = await dueno("POST", `${L(s)}/Oportunidades/items`, { fields: { ...base, HonorarioEsperado: 30000, TipoIngreso: "Mensual recurrente", FechaEsperadaCierre: "2027-01-31" } });
  assert.equal(ok.estado, 201);
  assert.equal(ok.cuerpo.fields.FechaEsperadaCierre, "2027-01-31T06:00:00Z");
  assert.equal((await dueno("POST", `${L(s)}/Oportunidades/items`, { fields: { ...base, Etapa: "Etapa inventada" } })).estado, 400);
  assert.match((await dueno("POST", `${L(s)}/Oportunidades/items`, { fields: { ...base, Etapa: "Identificado", Inventada: 1 } })).cuerpo.error.message, /not recognized/);
  const nombre = s.exportarListas().Cuentas[0].campos.Title;
  const dup = await dueno("POST", `${L(s)}/Cuentas/items`, { fields: { Title: nombre, Pais: "México", TipoCuenta: "Broker", Relacion: "Prospecto", ResponsableCuentaLookupId: 11 } });
  assert.match(dup.cuerpo.error.message, /no admite duplicados/);
  const id = ok.cuerpo.id;
  const leido = await dueno("GET", `${L(s)}/Oportunidades/items/${id}`);
  assert.equal((await dueno("PATCH", `${L(s)}/Oportunidades/items/${id}/fields`, { Prioridad: "Alta" }, { "if-match": leido.cuerpo.eTag })).estado, 200);
  assert.equal((await dueno("PATCH", `${L(s)}/Oportunidades/items/${id}/fields`, { Prioridad: "Baja" }, { "if-match": leido.cuerpo.eTag })).estado, 412);
  const vs = await dueno("GET", `${L(s)}/Oportunidades/items/${id}/versions?$expand=fields`);
  assert.deepEqual(vs.cuerpo.value.map(v => v.id), ["2.0", "1.0"]);
});

test("datos sintéticos: escribió el dueño de los flujos, la persona real está en RegistradoPor y cada escritura tiene su movimiento", () => {
  const x = nuevo().exportarListas();
  assert.equal(x.Cuentas.length, 30);
  assert.equal(x.Oportunidades.length, 46); // 45 hasta la 1.3.0; la 1.4.0 agrega la oportunidad de un aliado
  assert.equal(x.Contratos.length, 10);
  assert.ok(x.Oportunidades.every(o => o.creadoPorOid === DUENO && o.campos.RegistradoPorOid && o.campos.RegistradoPorOid !== DUENO));
  const escrituras = ["Cuentas", "Contactos", "Oportunidades", "Actividades", "Contratos"].reduce((t, l) => t + x[l].reduce((u, e) => u + Number(e.version.split(".")[0]), 0), 0);
  assert.equal(x.Movimientos.length, escrituras);
  for (const c of x.Contactos) {
    assert.match(c.campos.Correo, /@example\.com$/);
    assert.match(c.campos.Title, / (Prueba|Muestra|Ensayo|Simulado)$/);
  }
});

test("repositorio: lee con paginación y lotes; escribe con la etiqueta vigente y detecta la vieja", async () => {
  const s = nuevo();
  const graph = crearClienteGraph({ base: BASE, obtenerToken: async () => s.token(DUENO), fetch: s.fetch, esperar: async () => {} });
  const repo = crearRepositorio({ graph, esquema, sitio: SITIO, listas: {} });
  const d = await repo.leerTodo();
  assert.equal(d.oportunidades.length, 46); // 45 hasta la 1.3.0; la 1.4.0 agrega la oportunidad de un aliado
  assert.equal(d.usuarios.length, 7);
  assert.equal(d.oportunidades[0].modificadoPor.id, d.oportunidades[0].campos.RegistradoPorOid);
  const nueva = await repo.crear("Oportunidades", { Title: "Prueba", Cuenta: d.cuentas[0].id, Responsable: 11, Etapa: "Identificado", ProximoPaso: "Llamar", FechaProximoPaso: "2026-12-10" });
  const v2 = await repo.actualizar("Oportunidades", nueva, { Prioridad: "Alta" });
  assert.equal(v2.version, "2.0");
  await assert.rejects(repo.actualizar("Oportunidades", nueva, { Prioridad: "Baja" }), e => e.estado === 412);
  assert.equal(fechaDesdeGraph("2027-01-31T06:00:00Z", "America/Mexico_City"), "2027-01-31");
});
