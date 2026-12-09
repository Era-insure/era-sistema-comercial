// Pruebas del cliente de flujos y de los flujos simulados contra el contrato (flujos/CONTRATO.md).
// Uso: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { crearServidorSimulado } from "../../src/simulado/servidor.js";
import { crearFlujosSimulados } from "../../src/simulado/flujos.js";
import { crearClienteFlujos, ErrorFlujo, mensajeFlujo, camposHaciaFlujo, elementoDesdeFlujo } from "../../src/flujos.js";
import { dia, isoDeDia } from "../../src/formato.js";

const esquema = JSON.parse(readFileSync(new URL("../../esquema/listas.json", import.meta.url), "utf8"));
const B = "https://graph.microsoft.com/v1.0", SITIO = "demo.sharepoint.example:/sites/ComercialDemo", HOY = dia("2026-11-30");
const URLS = Object.fromEntries(["RC_Guardar", "RC_Consultar", "RC_ConsultarContactos", "RC_RegistrarDescarga"].map(n => [n, `https://flujos.demo.example/${n}`]));
function entorno() {
  const s = crearServidorSimulado({ esquema, base: B, sitio: SITIO, hoyDia: HOY });
  const f = crearFlujosSimulados({ servidor: s, esquema, base: B, sitio: SITIO, hoyIso: () => isoDeDia(HOY) });
  const cli = oid => crearClienteFlujos({ urls: URLS, obtenerToken: async () => s.token(oid), fetch: f.fetch, esquema, esperar: async () => {} });
  return { s, f, cli };
}

test("contrato: traducción de búsquedas y personas con «Id» y columnas reservadas fuera", () => {
  assert.deepEqual(camposHaciaFlujo(esquema, "Oportunidades", { Title: "x", Cuenta: 3, Responsable: 11, RegistradoPorNombre: "yo", FechaEntradaEtapa: "2026-01-01" }), { Title: "x", CuentaId: 3, ResponsableId: 11 });
  const el = elementoDesdeFlujo(esquema, "Oportunidades", { id: 4, version: "2.0", etag: "2", campos: { Title: "x", CuentaId: "3", FechaProximoPaso: "2026-12-31T06:00:00Z", RegistradoPorOid: "o", RegistradoPorNombre: "N" } });
  assert.equal(el.campos.Cuenta, 3);
  assert.equal(el.campos.FechaProximoPaso, "2026-12-31");
  assert.deepEqual(el.modificadoPor, { id: "o", nombre: "N" });
  assert.throws(() => camposHaciaFlujo(esquema, "Oportunidades", { Inventada: 1 }), /no está en el esquema/);
});

test("RC_Consultar y RC_ConsultarContactos: Registra recibe contactos; Consulta no; nadie recibe Movimientos", async () => {
  const { cli } = entorno();
  const r = await cli("demo-oid-registra").consultar({ conContactos: true });
  assert.equal(r.oportunidades.length, 46); // 45 hasta la 1.3.0; la 1.4.0 agrega la oportunidad de un aliado
  assert.equal(r.contactos.length, 36);
  assert.ok(!("movimientos" in r));
  assert.equal(r.usuarios.some(u => u.correo.startsWith("flujos@")), false);
  const c = await cli("demo-oid-consulta").consultar({ conContactos: true });
  assert.equal(c.contactos, null);
  assert.equal(c.cuentas.length, 30);
});

test("RC_Guardar: 403 «noAutorizado» de la guardia del flujo y 401 sin token; 400 por criterios de salida y lista o columna no permitida", async () => {
  const { cli, f, s } = entorno();
  await assert.rejects(cli("demo-oid-consulta").guardar({ lista: "Cuentas", campos: { Title: "x" } }), e => e.estado === 403 && e.codigo === "noAutorizado" && mensajeFlujo(e) === "Tu rol no permite guardar ni descargar. Pide al administrador que te asigne el rol Registra.");
  await assert.rejects(cli("demo-oid-sin-rol").consultar({}), e => e.sinPermiso);
  const reg = cli("demo-oid-registra");
  const cuenta = s.exportarListas().Cuentas[0].id;
  await assert.rejects(reg.guardar({ lista: "Oportunidades", campos: { Title: "P", Cuenta: cuenta, Responsable: 11, Etapa: "Propuesta enviada", ProximoPaso: "x", FechaProximoPaso: "2026-12-05" } }),
    e => e.estado === 400 && e.codigo === "validacion" && /Faltan los datos que exige la etapa/.test(e.message));
  const tok = s.token("demo-oid-registra");
  const directo = async cuerpo => { const r = await f.fetch(URLS.RC_Guardar, { method: "POST", headers: { authorization: `Bearer ${tok}` }, body: JSON.stringify(cuerpo) }); return { estado: r.status, cuerpo: await r.json() }; };
  assert.equal((await directo({ lista: "Movimientos", accion: "crear", campos: {} })).cuerpo.codigo, "listaNoPermitida");
  assert.equal((await directo({ lista: "Cuentas", accion: "crear", campos: { RegistradoPorNombre: "suplantado" } })).cuerpo.codigo, "columnaNoPermitida");
  assert.equal((await directo({ lista: "Cuentas", accion: "borrar", campos: {} })).cuerpo.codigo, "accionNoValida");
  const r = await f.fetch(URLS.RC_Guardar, { method: "POST", headers: { authorization: `Bearer ${tok}` }, body: JSON.stringify({ lista: "Cuentas", accion: "crear", campos: {} }) });
  // La plataforma responde siempre con el origen «*»; la protección es el token y la lista de personas del flujo
  assert.equal(r.headers.get("access-control-allow-origin"), "*");
  const sinToken = await f.fetch(URLS.RC_Consultar, { method: "POST", body: "{}" });
  assert.equal(sinToken.status, 401);
  assert.equal((await sinToken.json()).error.code, "DirectApiAuthorizationRequired");
  // Forma {error: "<código>"} también se entiende
  const c = crearClienteFlujos({ urls: URLS, obtenerToken: async () => "x", fetch: async () => new Response(JSON.stringify({ error: "noAutorizado" }), { status: 403 }), esquema });
  await assert.rejects(c.consultar({}), e => e.codigo === "noAutorizado" && e.sinPermiso);
});

test("RC_Guardar: alta y actualización con identidad del token, 409 con etiqueta vieja y movimiento en la bitácora", async () => {
  const { cli, s } = entorno();
  const reg = cli("demo-oid-registra");
  const cuenta = s.exportarListas().Cuentas[1].id;
  const alta = await reg.guardar({ lista: "Oportunidades", campos: { Title: "P", Cuenta: cuenta, Responsable: 11, Etapa: "Identificado", ProximoPaso: "x", FechaProximoPaso: "2026-12-05" } });
  assert.deepEqual([alta.version, alta.etag, alta.movimiento], ["1.0", "1", `Oportunidades-${alta.id}-1.0`]);
  const el = { id: alta.id, etag: alta.etag };
  const act = await reg.guardar({ lista: "Oportunidades", elemento: el, campos: { Etapa: "Primer contacto" } });
  assert.equal(act.version, "2.0");
  await assert.rejects(reg.guardar({ lista: "Oportunidades", elemento: el, campos: { Prioridad: "Baja" } }), e => e.conflicto && e.detalle.versionVigente === "2.0" && /Alguien más modificó/.test(mensajeFlujo(e)));
  const x = s.exportarListas();
  const op = x.Oportunidades.find(o => o.id === alta.id);
  assert.equal(op.creadoPorOid, "demo-oid-propietario-flujos");
  assert.equal(op.campos.RegistradoPorOid, "demo-oid-registra");
  assert.equal(op.campos.FechaEntradaEtapa, "2026-11-30");
  const mov = x.Movimientos.find(m => m.campos.Title === `Oportunidades-${alta.id}-2.0`);
  assert.deepEqual(JSON.parse(mov.campos.CamposCambiados).Etapa, { antes: "Identificado", despues: "Primer contacto" });
  assert.equal(mov.campos.RealizadoPorOid, "demo-oid-registra");
});

test("RC_RegistrarDescarga: Registra registra su descarga, Consulta recibe 403; el cliente no reintenta escrituras y valida el URL", async () => {
  const { cli, s } = entorno();
  await assert.rejects(cli("demo-oid-consulta").registrarDescarga({ lista: "Oportunidades", formato: "csv", filas: 3 }), e => e.estado === 403);
  const d = await cli("demo-oid-registra").registrarDescarga({ lista: "Oportunidades", formato: "csv", filas: 3, filtros: { etapa: "Negociación" } });
  assert.match(d.movimiento, /^Descarga-/);
  const mov = s.exportarListas().Movimientos.find(m => m.campos.Title === d.movimiento);
  assert.equal(mov.campos.Accion, "Descargar");
  assert.equal(JSON.parse(mov.campos.CamposCambiados).filas, 3);
  let llamadas = 0;
  const caido = crearClienteFlujos({ urls: URLS, obtenerToken: async () => "t", fetch: async () => { llamadas++; throw new TypeError("sin red"); }, esquema, esperar: async () => {} });
  await assert.rejects(caido.guardar({ lista: "Cuentas", campos: { Title: "x" } }), e => e.codigo === "red" && /conexión/.test(e.message));
  assert.equal(llamadas, 1);
  llamadas = 0;
  await assert.rejects(caido.consultar({}), e => e.codigo === "red");
  assert.equal(llamadas, 3);
  const firmado = crearClienteFlujos({ urls: { ...URLS, RC_Guardar: "https://prod.example/flujo?sig=abc" }, obtenerToken: async () => "t", fetch: async () => json(200, {}), esquema });
  await assert.rejects(firmado.guardar({ lista: "Cuentas", campos: { Title: "x" } }), e => e.codigo === "urlConFirma");
  const sinRespuesta = crearClienteFlujos({ urls: URLS, obtenerToken: async () => "t", fetch: async () => new Response(null, { status: 202 }), esquema });
  await assert.rejects(sinRespuesta.guardar({ lista: "Cuentas", campos: { Title: "x" } }), e => e instanceof ErrorFlujo && e.estado === 202);
});
const json = (estado, cuerpo) => new Response(JSON.stringify(cuerpo), { status: estado });

test("Contratos 1.4 y 1.5: versionApp (la versión de src/version.js) viaja en las cuatro solicitudes del front", async () => {
  const { VERSION } = await import("../../src/version.js");
  const cuerpos = [];
  const respuesta = { ok: true, id: 1, version: "1.0", etag: "1", movimiento: "x", listas: {}, usuarios: [] };
  const cli = crearClienteFlujos({ urls: URLS, obtenerToken: async () => "t", esquema, fetch: async (u, init) => { cuerpos.push([u.split("/").pop(), JSON.parse(init.body)]); return new Response(JSON.stringify(respuesta), { status: 200 }); } });
  await cli.consultar({ conContactos: true });
  await cli.guardar({ lista: "Cuentas", campos: { Title: "x" } });
  await cli.registrarDescarga({ lista: "Cuentas", formato: "csv", filas: 1 });
  assert.deepEqual(cuerpos.map(([n]) => n), ["RC_Consultar", "RC_ConsultarContactos", "RC_Guardar", "RC_RegistrarDescarga"]);
  assert.ok(cuerpos.every(([, c]) => c.versionApp === VERSION && !("VersionApp" in c)), JSON.stringify(cuerpos));
});
