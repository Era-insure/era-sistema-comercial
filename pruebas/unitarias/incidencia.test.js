import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { faltantes, tituloDe, componer, enlaceCorreo, datosTecnicos, LIMITE_ENLACE, PEGAR } from "../../src/incidencia.js";
import { crearClienteFlujos, ultimoError } from "../../src/flujos.js";

const V = { tipo: "falla", quePaso: "No guarda la cuenta. Sale un aviso rojo.", queHacia: "Registraba OP-012 & asociados", afecta: "medio", cuando: "alta" };
const C = { version: "1.6.0", ambiente: "produccion", seccion: "Nuevo registro", hora: "23 de diciembre de 2026, 13:00", error: "503 · RC_Guardar", navegador: "Microsoft Edge 143 en Windows" };

test("reporte: las cuatro respuestas hacen falta y los espacios no cuentan", () => {
  assert.deepEqual(faltantes(V), []);
  assert.deepEqual(faltantes({ tipo: "falla", quePaso: "  \n", queHacia: "", afecta: "", cuando: "" }), ["quePaso", "queHacia", "afecta", "cuando"]);
});
test("reporte: el asunto es la primera frase, sin cortar una palabra", () => {
  assert.equal(tituloDe(V.quePaso), "No guarda la cuenta");
  const largo = tituloDe("palabra ".repeat(30));
  assert.ok(largo.length <= 80 && largo.endsWith("palabra…"), largo);
});
test("reporte: lleva lo escrito y los datos técnicos; el ambiente sólo se dice si no es producción", () => {
  const { asunto, cuerpo } = componer(V, C);
  assert.equal(asunto, "Sistema comercial: algo falla. No guarda la cuenta");
  for (const x of [V.quePaso, V.queHacia, "A quién afecta: A una persona o una función", "Para cuándo hace falta: Hoy", "Sistema: Comercial, versión 1.6.0\n", "Sección: Nuevo registro", "Último error: 503 · RC_Guardar"]) assert.ok(cuerpo.includes(x), x);
  assert.equal(datosTecnicos({ ...C, ambiente: "prueba", error: "" })[0][1], "Comercial, versión 1.6.0 (prueba)");
  assert.equal(datosTecnicos({ ...C, error: "" }).find(([k]) => k === "Último error")[1], "Ninguno");
});
test("reporte: el enlace conserva acentos, saltos y el signo &; si no cabe en Windows, pide pegar el reporte", () => {
  const r = componer(V, C), { enlace, cabe } = enlaceCorreo("ana@example.com", r);
  const u = new URL(enlace);
  assert.equal(cabe, true); assert.equal(u.protocol + u.pathname, "mailto:ana@example.com");
  assert.equal(u.searchParams.get("subject"), r.asunto); assert.equal(u.searchParams.get("body"), r.cuerpo.replace(/\n/g, "\r\n"));
  const largo = enlaceCorreo("ana@example.com", componer({ ...V, quePaso: "á".repeat(2000) }, C));
  assert.equal(largo.cabe, false); assert.ok(largo.enlace.length <= LIMITE_ENLACE, String(largo.enlace.length));
  assert.equal(new URL(largo.enlace).searchParams.get("body"), PEGAR);
  // Una dirección con signos no agrega destinatarios ni copia oculta al correo
  assert.equal(new URL(enlaceCorreo("ana@example.com?bcc=otra@example.com", r).enlace).searchParams.get("bcc"), null);
});
test("reporte: el correo de quien atiende no está en ninguna configuración, sólo su identificador", async () => {
  for (const a of ["produccion", "prueba", "demo", "equipo"]) {
    const { default: c } = await import(`../../config/config.${a}.js`);
    assert.ok(Number.isInteger(c.soporte.persona), a);
  }
  for (const a of ["produccion", "prueba", "demo"]) assert.ok(!/[\w.]+@[\w.]+\.\w+/.test(readFileSync(new URL(`../../config/config.${a}.js`, import.meta.url), "utf8").replace(/@example\.com/g, "")), a);
});

const cliente = respuestas => {
  const esperas = []; let i = 0;
  const c = crearClienteFlujos({ urls: { RC_Consultar: "https://x.example/RC_Consultar", RC_Guardar: "https://x.example/RC_Guardar", RC_ConsultarContactos: "https://x.example/c", RC_RegistrarDescarga: "https://x.example/d" }, obtenerToken: async () => "t", esquema: JSON.parse(readFileSync(new URL("../../esquema/listas.json", import.meta.url), "utf8")), tiempoLimiteMs: 1000,
    fetch: async () => respuestas[Math.min(i++, respuestas.length - 1)](), esperar: async ms => { esperas.push(ms); } });
  return { c, esperas };
};
test("reporte: el último error guarda estado, código y operación, sin el mensaje ni datos", async () => {
  const { c } = cliente([() => new Response(JSON.stringify({ ok: false, codigo: "sinPermiso", mensaje: "Cuenta Inventada" }), { status: 403 })]);
  await assert.rejects(c.consultar({ conContactos: false }));
  assert.equal(ultimoError(), "403 · sinPermiso · RC_Consultar");
});
test("reporte: la mesa de servicio recibe la misma falla que el correo; sin código, el nombre de la operación", async t => {
  const recibio = [], dicho = []; globalThis.eraReportar = { anotar: (...a) => recibio.push(a) };
  t.after(() => { delete globalThis.eraReportar; });
  for (const r of [() => { throw new TypeError("sin red"); }, () => new Response("", { status: 202 }), () => new Response(JSON.stringify({ ok: false, codigo: "sinPermiso", mensaje: "Cuenta Inventada" }), { status: 403 }), () => new Response("{}", { status: 500 })]) {
    await assert.rejects(cliente([r]).c.intento("RC_Guardar", {})); dicho.push(ultimoError());
  }
  assert.deepEqual(recibio, [[0, "RC_Guardar"], [202, "sinRespuesta"], [403, "sinPermiso"], [500, "RC_Guardar"]]);
  assert.deepEqual(dicho, ["red · RC_Guardar", "202 · sinRespuesta · RC_Guardar", "403 · sinPermiso · RC_Guardar", "500 · RC_Guardar"]);
});
test("lecturas: sin «retry-after» se espera lo previsto entre intentos, no cero", async () => {
  const { c, esperas } = cliente([() => new Response("{}", { status: 503 })]);
  await assert.rejects(c.consultar({ conContactos: false }));
  assert.ok(esperas.length > 0 && esperas.every(ms => ms > 0), JSON.stringify(esperas));
  const con = cliente([() => new Response("{}", { status: 503, headers: { "retry-after": "2" } })]);
  await assert.rejects(con.c.consultar({ conContactos: false }));
  assert.ok(con.esperas.every(ms => ms === 2000), JSON.stringify(con.esperas));
});
