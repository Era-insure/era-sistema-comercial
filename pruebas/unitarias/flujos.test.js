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

// Contrato 1.5: lo que la migración cargó incompleto no pasó por las reglas de la lista. La demostración trae los mismos huecos que el libro
test("por completar: la carga entra con huecos, guardar exige llenarlos y quitar sólo la marca no inventa ningún cambio", async () => {
  const { cli, s } = entorno(), reg = cli("demo-oid-registra");
  const leer = async () => Object.fromEntries((await reg.consultar({})).oportunidades.map(o => [o.id, o]));
  let D = await leer();
  const marcadas = Object.values(D).filter(o => o.campos.CompletarDatos === true), sinPaso = marcadas.find(o => !o.campos.ProximoPaso), entera = marcadas.find(o => o.campos.ProximoPaso && o.campos.FechaEsperadaCierre);
  assert.ok(sinPaso && entera, "la demostración trae una oportunidad sin próximo paso y otra a la que sólo le falta la confirmación");
  // Con un hueco obligatorio todavía vacío no se guarda, aunque lo que se mande esté bien
  await assert.rejects(reg.guardar({ lista: "Oportunidades", elemento: sinPaso, campos: { Prioridad: "Alta" } }), e => e.estado === 400 && e.codigo === "validacion");
  await reg.guardar({ lista: "Oportunidades", elemento: sinPaso, campos: { ProximoPaso: "Llamar", FechaProximoPaso: "2026-12-05" } });
  // A la que ya tiene todo se le quita la marca sin mandar campos: queda una versión nueva y el movimiento no dice que cambió el nombre ni otro dato
  const r = await reg.guardar({ lista: "Oportunidades", elemento: entera, campos: {} });
  D = await leer();
  assert.deepEqual([sinPaso, entera].map(o => D[o.id].campos.CompletarDatos), [false, false]);
  const sin = c => Object.fromEntries(Object.entries(c).filter(([k]) => !/^RegistradoPor|^CompletarDatos$/.test(k)));
  assert.deepEqual(sin(D[entera.id].campos), sin(entera.campos));
  const mov = s.exportarListas().Movimientos.find(m => m.campos.Title === r.movimiento);
  assert.deepEqual([mov.campos.Accion, Object.keys(JSON.parse(mov.campos.CamposCambiados)).filter(k => k !== "CompletarDatos")], ["Actualizar", []]);
});

// R1 de la revisión de código del 21 de diciembre de 2026: una confirmación no se guarda dos veces (contrato 1.6)
const CLAVE = "3f0c1d7e-5a1b-4c7e-9a52-0d6f1b2c3d4e";
const perdida = () => { throw new TypeError("Se perdió la respuesta."); };
const deEsta = (s, lista, titulo) => {
  const x = s.exportarListas(), ids = x[lista].filter(e => e.campos.Title === titulo).map(e => e.id);
  return [ids.length, x.Movimientos.filter(m => m.campos.ListaElemento === lista && ids.includes(m.campos.IdElemento)).length];
};

test("Contrato 1.6: el cliente manda claveEnvio sólo cuando el formulario la trae", async () => {
  const cuerpos = [];
  const cli = crearClienteFlujos({ urls: URLS, obtenerToken: async () => "t", esquema, fetch: async (u, init) => { cuerpos.push(JSON.parse(init.body)); return json(200, { ok: true, id: 1 }); } });
  await cli.guardar({ lista: "Cuentas", campos: { Title: "x" }, claveEnvio: CLAVE });
  await cli.guardar({ lista: "Cuentas", campos: { Title: "x" } });
  assert.deepEqual(cuerpos.map(c => c.claveEnvio), [CLAVE, undefined]);
});

test("claveEnvio: reintentar después de una respuesta perdida devuelve lo ya guardado, en el alta y en la actualización", async () => {
  const { cli, s, f } = entorno();
  const reg = cli("demo-oid-registra"), alta = { lista: "Contactos", campos: { Title: "Repetida", Cuenta: s.exportarListas().Cuentas[0].id }, claveEnvio: CLAVE };
  f.alGuardar(perdida);
  await assert.rejects(reg.guardar(alta), e => e.codigo === "red");
  assert.deepEqual(deEsta(s, "Contactos", "Repetida"), [1, 1]);
  const r = await reg.guardar(alta);
  assert.deepEqual([r.version, r.movimiento], ["1.0", `Contactos-${r.id}-1.0`]);
  // La actualización repetida no es un conflicto con «alguien más»: es el mismo envío
  const cambio = { lista: "Contactos", elemento: { id: r.id, etag: r.etag }, campos: { Puesto: "Dirección" }, claveEnvio: CLAVE.replace("3f", "4a") };
  f.alGuardar(perdida);
  await assert.rejects(reg.guardar(cambio), e => e.codigo === "red");
  assert.equal((await reg.guardar(cambio)).version, "2.0");
  assert.deepEqual(deEsta(s, "Contactos", "Repetida"), [1, 2]);
});

test("claveEnvio: dos envíos simultáneos hacen un solo registro y reciben la misma respuesta; sin clave se guarda como en el contrato 1.5", async () => {
  const { cli, s } = entorno();
  const reg = cli("demo-oid-registra"), campos = titulo => ({ Title: titulo, Cuenta: s.exportarListas().Cuentas[0].id });
  const [a, b] = await Promise.all([1, 2].map(() => reg.guardar({ lista: "Contactos", campos: campos("Simultánea"), claveEnvio: CLAVE })));
  assert.deepEqual(a, b);
  assert.deepEqual(deEsta(s, "Contactos", "Simultánea"), [1, 1]);
  await Promise.all([1, 2].map(() => reg.guardar({ lista: "Contactos", campos: campos("Sin clave") })));
  assert.deepEqual(deEsta(s, "Contactos", "Sin clave"), [2, 2]);
});

test("claveEnvio: un rechazo no la gasta; con otros datos, de otra persona o mal formada no guarda y dice por qué", async () => {
  const { cli, s, f } = entorno();
  const reg = cli("demo-oid-registra"), Cuenta = s.exportarListas().Cuentas[0].id, envio = campos => ({ lista: "Contactos", campos, claveEnvio: CLAVE });
  const negar = f.fetch(URLS.RC_Guardar, { method: "POST", headers: { authorization: `Bearer ${s.token("demo-oid-registra")}` }, body: JSON.stringify({ lista: "Contactos", accion: "crear", campos: { RegistradoPorNombre: "suplantado" }, claveEnvio: CLAVE }) });
  assert.equal((await (await negar).json()).codigo, "columnaNoPermitida");
  const r = await reg.guardar(envio({ Title: "Corregida", Cuenta }));
  await assert.rejects(reg.guardar(envio({ Title: "Otra", Cuenta })), e => e.conflicto && e.codigo === "envioRepetido" && e.detalle.id === r.id && e.detalle.version === "1.0" && /sí se guardó/.test(mensajeFlujo(e)));
  await assert.rejects(cli("demo-oid-administra").guardar(envio({ Title: "Corregida", Cuenta })), e => e.codigo === "envioRepetido" && !("id" in e.detalle));
  await assert.rejects(reg.guardar({ ...envio({ Title: "Mal", Cuenta }), claveEnvio: "no-es-una-clave" }), e => e.estado === 400 && e.codigo === "claveEnvioNoValida");
  assert.deepEqual([deEsta(s, "Contactos", "Corregida"), deEsta(s, "Contactos", "Otra"), deEsta(s, "Contactos", "Mal")], [[1, 1], [0, 0], [0, 0]]);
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

test("una lectura que falló no se repite si la página ya es de otra persona: saldría a su nombre y con sus permisos", async () => {
  const personas = { ana: { nombre: "Ana" }, carla: { nombre: "Carla" } };
  // cambiaA: quién queda en la página mientras se espera para volver a intentar
  async function leer(cambiaA) {
    let quien = personas.carla;
    const salieron = [];
    const cli = crearClienteFlujos({ urls: URLS, tiempo: { dias: "https://api.example/api/v1/tiempo/dias" }, esquema, sesion: () => quien, obtenerToken: async () => quien.nombre,
      fetch: async (u, o) => { salieron.push(o.headers.authorization); if (salieron.length === 1) throw new TypeError("sin red"); return json(200, { dias: [] }); },
      esperar: async () => { quien = cambiaA; } });
    const r = await cli.dias().then(() => "leyó", e => e.codigo);
    return [r, salieron];
  }
  assert.deepEqual(await leer(personas.carla), ["leyó", ["Bearer Carla", "Bearer Carla"]]);
  assert.deepEqual(await leer(personas.ana), ["red", ["Bearer Carla"]]);
  assert.deepEqual(await leer(null), ["red", ["Bearer Carla"]]); // la sesión se cerró por inactividad
});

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

test("ambiente local: la API puede ir por http sólo dentro del equipo (127.0.0.1 o localhost); cualquier otro http se niega", async () => {
  const pedidos = [];
  const cliente = base => crearClienteFlujos({ urls: { RC_Guardar: `${base}/api/v1/guardar` }, obtenerToken: async () => "local:registra", fetch: async (u, o) => { pedidos.push([u, o.headers.authorization]); return json(200, { ok: true, id: 1 }); }, esquema });
  for (const base of ["http://127.0.0.1:18083", "http://localhost:18083", "http://127.0.0.1"]) assert.equal((await cliente(base).guardar({ lista: "Cuentas", campos: { Title: "x" } })).id, 1);
  assert.deepEqual(pedidos[0], ["http://127.0.0.1:18083/api/v1/guardar", "Bearer local:registra"]);
  for (const base of ["http://comercial.example", "http://127.0.0.1.example.com", "http://localhost.example:18083", "http://10.0.0.5:18083"])
    await assert.rejects(cliente(base).guardar({ lista: "Cuentas", campos: { Title: "x" } }), e => e.codigo === "urlInsegura", base);
  assert.equal(pedidos.length, 3);
});

const cliente = respuestas => {
  const esperas = []; let i = 0;
  const c = crearClienteFlujos({ urls: { RC_Consultar: "https://x.example/RC_Consultar", RC_Guardar: "https://x.example/RC_Guardar", RC_ConsultarContactos: "https://x.example/c", RC_RegistrarDescarga: "https://x.example/d" }, obtenerToken: async () => "t", esquema: JSON.parse(readFileSync(new URL("../../esquema/listas.json", import.meta.url), "utf8")), tiempoLimiteMs: 1000,
    fetch: async () => respuestas[Math.min(i++, respuestas.length - 1)](), esperar: async ms => { esperas.push(ms); } });
  return { c, esperas };
};
test("las listas y los contactos se piden a la vez: se espera la lectura más larga, no la suma", async () => {
  const pedidas = [], soltar = [], respuesta = url => new Response(JSON.stringify({ ok: true, leidoEn: "2026-12-24T18:00:00Z", listas: url.endsWith("contactos") ? { Contactos: [] } : {}, usuarios: [] }), { status: 200 });
  const cliente = crearClienteFlujos({ urls: { RC_Consultar: "https://x/listas", RC_ConsultarContactos: "https://x/contactos" }, obtenerToken: async () => "t", esquema, fetch: url => { pedidas.push(url); return new Promise(r => soltar.push(() => r(respuesta(url)))); } });
  const lectura = cliente.consultar({ conContactos: true });
  await new Promise(r => setTimeout(r, 5));
  assert.deepEqual(pedidas.sort(), ["https://x/contactos", "https://x/listas"]); // las dos, sin que ninguna haya contestado
  soltar.forEach(f => f());
  assert.deepEqual((await lectura).contactos, []);
});

test("las dos lecturas a la vez dejan cada una su línea en la bitácora: ninguna se rechaza ni se repite", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date("2026-11-30T18:00:00Z") }); // las dos en el mismo segundo, por lenta que esté la máquina
  const { s, f, cli } = entorno(), deConsulta = () => s.exportarListas().Movimientos.filter(m => m.campos.Accion === "Consultar").map(m => m.campos.Title), antes = deConsulta().length;
  await cli("demo-oid-registra").consultar({ conContactos: true });
  const lineas = deConsulta().slice(antes);
  assert.deepEqual([f.ejecuciones().map(e => e.flujo).sort(), lineas.length, new Set(lineas).size], [["RC_Consultar", "RC_ConsultarContactos"], 2, 2]);
});

test("si el flujo guardó el registro y no su movimiento, es un guardado: vale para las cinco listas, en el alta y en el cambio, y dice lo que le falta", async () => {
  const { cli, s, f } = entorno(), reg = cli("demo-oid-registra"), X = s.exportarListas(), Cuenta = X.Cuentas[0].id, Contacto = X.Contactos.find(k => k.campos.Cuenta === Cuenta)?.id ?? X.Contactos[0].id, quien = X.Cuentas[0].campos.ResponsableCuenta;
  const altas = {
    Cuentas: { Pais: "México", TipoCuenta: "Reaseguradora", Relacion: "Prospecto", ResponsableCuenta: quien }, Contactos: { Cuenta },
    Oportunidades: { Cuenta, Etapa: "Identificado", Responsable: quien, ProximoPaso: "Llamar", FechaProximoPaso: "2026-12-10" },
    Actividades: { Cuenta, Contacto, Fecha: "2026-11-30", TipoActividad: "Llamada", Responsable: quien }, Contratos: { Cuenta, TipoIngreso: "Mensual recurrente", EstadoContrato: "Vigente", ResponsableCuenta: quien }
  };
  const PREFIJO = { Cuentas: "CU", Contactos: "CO", Oportunidades: "OP", Actividades: "AC", Contratos: "CT" };
  for (const [lista, campos] of Object.entries(altas)) {
    const Title = `Sin su movimiento, ${lista}`, movimientos = () => s.exportarListas().Movimientos.filter(m => m.campos.ListaElemento === lista).length, antes = movimientos();
    f.sinMovimiento();
    const r = await reg.guardar({ lista, campos: { Title, ...campos } }), id = `${PREFIJO[lista]}-${String(r.id).padStart(3, "0")}`;
    assert.deepEqual([r.ok, r.accion, r.version, r.etag, r.movimiento, r.aviso], [true, "crear", null, null, null, `Se guardó ${id} pero no su movimiento; el administrador ya fue avisado.`], lista);
    const el = s.exportarListas()[lista].filter(x => x.campos.Title === Title);
    assert.deepEqual([el.length, el[0].id, movimientos() - antes], [1, r.id, 0], lista);
    f.sinMovimiento();
    const cambio = await reg.guardar({ lista, elemento: { id: r.id, etag: (await reg.consultar({ conContactos: true }))[{ Cuentas: "cuentas", Contactos: "contactos", Oportunidades: "oportunidades", Actividades: "actividades", Contratos: "contratos" }[lista]].find(x => x.id === r.id).etag }, campos: { Title: `${Title}, otra vez` } });
    assert.deepEqual([cambio.id, cambio.accion, cambio.aviso.slice(0, 16), s.exportarListas()[lista].find(x => x.id === r.id).campos.Title, movimientos() - antes], [r.id, "actualizar", `Se guardó ${id}`, `${Title}, otra vez`, 0], lista);
  }
  // Sin saber cuál quedó no se puede seguir con él: se dice tal cual
  const sinId = crearClienteFlujos({ urls: URLS, obtenerToken: async () => "t", esquema, fetch: async () => new Response(JSON.stringify({ ok: false, codigo: "bitacora", mensaje: "Se guardó, pero no su movimiento." }), { status: 500 }) });
  await assert.rejects(sinId.guardar({ lista: "Cuentas", campos: { Title: "x" } }), e => e.codigo === "bitacora" && mensajeFlujo(e) === "Se guardó, pero no su movimiento.");
});

test("una falla que el sistema no explica pide volver a intentarlo y no nombra la pieza que falló; la que sí explica se dice tal cual", () => {
  const dice = (estado, codigo, mensaje) => mensajeFlujo(new ErrorFlujo({ estado, codigo, mensaje })), NO = "El sistema no respondió. Vuelve a intentarlo.";
  assert.deepEqual([dice(500, "sharepoint", "SharePoint no respondió como se esperaba."), dice(500, "sql", "No se pudo guardar en la base de datos; intenta de nuevo."), dice(500, "", "")], [NO, NO, NO]);
  for (const [estado, codigo, mensaje] of [[500, "bitacora", "Se guardó OP-046 pero no su movimiento; el administrador ya fue avisado."], [503, "sinServicio", "El sistema no está disponible en este momento. Vuelve a intentarlo en unos minutos."], [400, "validacion", "Falta el honorario."]])
    assert.equal(dice(estado, codigo, mensaje), mensaje);
});

test("con los flujos apagados, como el día del cambio, la página dice que está cerrado y no el texto en inglés de Power Automate", async () => {
  const texto = JSON.stringify({ error: { code: "WorkflowTriggerIsNotEnabled", message: "Could not execute workflow 'x' trigger 'manual' with state 'Disabled': trigger is not enabled." } });
  for (const status of [400, 404, 409, 502]) {
    const { c } = cliente([() => new Response(texto, { status })]);
    for (const pide of [() => c.consultar({ conContactos: false }), () => c.guardar({ lista: "Cuentas", campos: { Title: "x" } })])
      await assert.rejects(pide(), e => mensajeFlujo(e) === "El sistema está cerrado por un cambio. El administrador te avisa cuándo se abre y en qué dirección.");
  }
});

test("lecturas: sin «retry-after» se espera lo previsto entre intentos, no cero", async () => {
  const { c, esperas } = cliente([() => new Response("{}", { status: 503 })]);
  await assert.rejects(c.consultar({ conContactos: false }));
  assert.ok(esperas.length > 0 && esperas.every(ms => ms > 0), JSON.stringify(esperas));
  const con = cliente([() => new Response("{}", { status: 503, headers: { "retry-after": "2" } })]);
  await assert.rejects(con.c.consultar({ conContactos: false }));
  assert.ok(con.esperas.every(ms => ms === 2000), JSON.stringify(con.esperas));
});

test("si el servidor pide esperar más de 10 segundos, la lectura no se repite sola: la persona ve el aviso enseguida", async () => {
  const responde = segundos => cliente([() => new Response(JSON.stringify({ ok: false, codigo: "sinServicio", mensaje: "El sistema no está disponible en este momento." }), { status: 503, headers: { "retry-after": segundos } })]);
  const sinBase = responde("30"), ocupado = responde("5");
  await assert.rejects(sinBase.c.consultar({ conContactos: false }), e => e.codigo === "sinServicio" && mensajeFlujo(e) === "El sistema no está disponible en este momento.");
  await assert.rejects(ocupado.c.consultar({ conContactos: false }));
  assert.deepEqual([sinBase.esperas, ocupado.esperas], [[], [5000, 5000]]);
});
