// Prueba de src/auth.js con un MSAL falso: configuración, roles del token y caída a inicio
// interactivo. La biblioteca real se prueba sólo con el registro de la aplicación. Uso: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { crearAutenticacion, clasificarErrorAcceso, urlAprobacionAdministrador } from "../../src/auth.js";

globalThis.location = new URL("https://organizacion.github.io/era-comercial/index.html");

function msalFalso({ cuentas = [], silencioso, emergente = () => ({ accessToken: "emergente" }), redireccion = () => {} }) {
  const registro = { llamadas: [] };
  class InteractionRequiredAuthError extends Error { constructor(c) { super(c); this.errorCode = c; } }
  class ErrorMsal extends Error { constructor(c) { super(`${c}: See https://aka.ms/msal.js.errors#${c} for details`); this.errorCode = c; } }
  class PublicClientApplication {
    constructor(config) { registro.config = config; }
    async initialize() { registro.llamadas.push("initialize"); }
    async handleRedirectPromise() { registro.llamadas.push("handleRedirectPromise"); return null; }
    getAllAccounts() { return cuentas; }
    setActiveAccount(c) { registro.activa = c; }
    getActiveAccount() { return registro.activa ?? null; }
    async clearCache() { registro.llamadas.push("clearCache"); }
    async loginRedirect(r) { registro.llamadas.push(["loginRedirect", r]); }
    async acquireTokenSilent(r) { registro.llamadas.push(["acquireTokenSilent", r.scopes]); return silencioso(InteractionRequiredAuthError); }
    async acquireTokenRedirect(r) { registro.llamadas.push(["acquireTokenRedirect", r.scopes]); return redireccion(ErrorMsal); }
    async acquireTokenPopup(r) { registro.llamadas.push(["acquireTokenPopup", r.scopes]); await new Promise(res => setTimeout(res, 5)); return emergente(ErrorMsal); }
    async logoutRedirect() { registro.llamadas.push("logoutRedirect"); }
  }
  return { msal: { PublicClientApplication, InteractionRequiredAuthError, LogLevel: { Error: 0, Warning: 1 } }, registro };
}
const config = {
  entra: { inquilino: "inq-1", cliente: "cli-1", redirectUri: "redirect.html", postLogoutRedirectUri: "./" },
  flujos: { alcances: ["https://service.flow.microsoft.com//.default"] }
};

test("configura MSAL con la página puente absoluta, la autoridad del inquilino y sessionStorage", async () => {
  const { msal, registro } = msalFalso({ cuentas: [] });
  const a = crearAutenticacion(config, msal);
  assert.equal(await a.iniciar(), null);
  assert.deepEqual(registro.llamadas.slice(0, 2), ["initialize", "handleRedirectPromise"]);
  assert.equal(registro.config.auth.clientId, "cli-1");
  assert.equal(registro.config.auth.authority, "https://login.microsoftonline.com/inq-1");
  assert.equal(registro.config.auth.redirectUri, "https://organizacion.github.io/era-comercial/redirect.html");
  assert.equal(registro.config.cache.cacheLocation, "sessionStorage");
  assert.equal(registro.config.system.loggerOptions.piiLoggingEnabled, false);
  assert.equal("clientSecret" in registro.config.auth, false);
  await a.iniciarSesion();
  assert.equal(registro.llamadas[2][0], "loginRedirect");
});

test("los roles salen de la notificación «roles» del token de identificación; otra cuenta del inquilino no entra", async () => {
  const cuentas = [
    { tenantId: "otro", name: "Ajena", username: "x@example.com", idTokenClaims: { roles: ["Administra"] } },
    { tenantId: "inq-1", name: "Persona", username: "p@example.com", idTokenClaims: { oid: "oid-1", roles: ["Consulta", "Desconocido"] } }
  ];
  const { msal } = msalFalso({ cuentas });
  const s = await crearAutenticacion(config, msal).iniciar();
  assert.equal(s.oid, "oid-1");
  assert.deepEqual(s.roles, ["Consulta"]);
  const sinRoles = await crearAutenticacion(config, msalFalso({ cuentas: [{ tenantId: "inq-1", name: "P", idTokenClaims: {} }] }).msal).iniciar();
  assert.deepEqual(sinRoles.roles, []);
});

const cuentaP = { tenantId: "inq-1", name: "P", idTokenClaims: { oid: "o" } };
const requiere = E => { throw new E("interaction_required"); };
const cuenta_ = (reg, nombre) => reg.llamadas.filter(l => Array.isArray(l) && l[0] === nombre).length;

test("token en silencio y, si se requiere interacción, renovación en ventana emergente sin salir de la página", async () => {
  const ok = msalFalso({ cuentas: [cuentaP], silencioso: () => ({ accessToken: "abc" }) });
  const a = crearAutenticacion(config, ok.msal);
  await a.iniciar();
  assert.equal(await a.obtenerToken(), "abc");
  const falla = msalFalso({ cuentas: [cuentaP], silencioso: requiere });
  const b = crearAutenticacion(config, falla.msal);
  await b.iniciar();
  assert.equal(await b.obtenerToken(), "emergente");
  assert.equal(cuenta_(falla.registro, "acquireTokenRedirect"), 0);
});

test("varias solicitudes a la vez abren una sola renovación y todas reciben el token", async () => {
  const m = msalFalso({ cuentas: [cuentaP], silencioso: requiere });
  const a = crearAutenticacion(config, m.msal);
  await a.iniciar();
  const tokens = await Promise.all([a.obtenerToken(), a.obtenerToken(), a.obtenerToken()]);
  assert.deepEqual(tokens, ["emergente", "emergente", "emergente"]);
  assert.equal(cuenta_(m.registro, "acquireTokenPopup"), 1);
});

test("renovar con otra cuenta: no se manda nada a su nombre y la página se vuelve a cargar con ella; con la misma, todo sigue", async () => {
  let recargas = 0, entra;
  globalThis.location.reload = () => { recargas++; };
  const otra = { tenantId: "inq-1", name: "Otra", idTokenClaims: { oid: "o-2", roles: ["Administra"] } };
  const m = msalFalso({ cuentas: [cuentaP, otra], silencioso: requiere, emergente: () => ({ accessToken: `token de ${entra.name}`, account: entra }) });
  const a = crearAutenticacion(config, m.msal);
  assert.equal((await a.iniciar()).nombre, "P");
  entra = otra;
  await assert.rejects(a.obtenerToken(), e => e.name === "ErrorSesion" && /con la cuenta de P y entraste con la de Otra: no se mandó nada/.test(e.message));
  assert.equal(recargas, 1);
  // Al volver a cargar, la página abre con la nueva, aunque la caché guarde las dos
  assert.deepEqual((await crearAutenticacion(config, m.msal).iniciar()).roles, ["Administra"]);
  // Quien no dejó que se recargara vuelve a intentarlo con su cuenta y sigue donde estaba
  entra = { ...cuentaP };
  assert.equal(await a.obtenerToken(), "token de P");
  assert.equal(recargas, 1);
  assert.equal((await crearAutenticacion(config, m.msal).iniciar()).nombre, "P");
});

test("la sesión se cierra por inactividad mientras se renueva: el token que llega ya no se usa", async () => {
  const m = msalFalso({ cuentas: [cuentaP], silencioso: requiere, emergente: () => ({ accessToken: "tarde", account: cuentaP }) });
  const a = crearAutenticacion(config, m.msal);
  await a.iniciar();
  const pendiente = a.obtenerToken();
  await new Promise(r => setTimeout(r, 1));
  await a.olvidar();
  await assert.rejects(pendiente, /No hay sesión iniciada/);
  await assert.rejects(a.obtenerToken(), /No hay sesión iniciada/);
});

test("ventana emergente bloqueada: renovación por redirección", async () => {
  const m = msalFalso({ cuentas: [cuentaP], silencioso: requiere, emergente: E => { throw new E("popup_window_error"); } });
  const a = crearAutenticacion(config, m.msal);
  await a.iniciar();
  const pendiente = a.obtenerToken();
  await new Promise(r => setTimeout(r, 30));
  assert.equal(cuenta_(m.registro, "acquireTokenRedirect"), 1);
  assert.ok(pendiente instanceof Promise);
});

test("marca colgada de una interacción anterior (interaction_in_progress): se limpia y se reintenta una vez", async () => {
  const borradas = [];
  globalThis.sessionStorage = { removeItem: k => borradas.push(k) };
  let veces = 0;
  const m = msalFalso({ cuentas: [cuentaP], silencioso: requiere, emergente: E => { if (veces++ === 0) throw new E("interaction_in_progress"); return { accessToken: "segundo" }; } });
  const a = crearAutenticacion(config, m.msal);
  await a.iniciar();
  assert.equal(await a.obtenerToken(), "segundo");
  assert.deepEqual(borradas, ["msal.interaction.status"]);
  assert.equal(m.registro.llamadas.filter(l => l === "handleRedirectPromise").length, 2);
  // Si la marca persiste, no hay ciclo: mensaje para la persona, sin el código técnico de MSAL
  const n = msalFalso({ cuentas: [cuentaP], silencioso: requiere, emergente: E => { throw new E("interaction_in_progress"); } });
  const b = crearAutenticacion(config, n.msal);
  await b.iniciar();
  await assert.rejects(b.obtenerToken(), e => e.name === "ErrorSesion" && /Espera unos segundos/.test(e.message) && !/aka\.ms|interaction_in_progress/.test(e.message));
  assert.equal(cuenta_(n.registro, "acquireTokenPopup"), 2);
  delete globalThis.sessionStorage;
});

test("la persona cierra la ventana de Microsoft: aviso de que sus datos siguen en la página", async () => {
  const m = msalFalso({ cuentas: [cuentaP], silencioso: requiere, emergente: E => { throw new E("user_cancelled"); } });
  const a = crearAutenticacion(config, m.msal);
  await a.iniciar();
  await assert.rejects(a.obtenerToken(), e => e.name === "ErrorSesion" && /siguen en la página/.test(e.message));
  // La siguiente solicitud vuelve a intentar (no queda una renovación vieja guardada)
  await assert.rejects(a.obtenerToken(), /siguen en la página/);
  assert.equal(cuenta_(m.registro, "acquireTokenPopup"), 2);
});

test("otro error de MSAL en silencio: mensaje en español con el código entre paréntesis", async () => {
  const m = msalFalso({ cuentas: [cuentaP], silencioso: () => { const e = new Error("network_error: See https://aka.ms/x"); e.errorCode = "network_error"; throw e; } });
  const a = crearAutenticacion(config, m.msal);
  await a.iniciar();
  await assert.rejects(a.obtenerToken(), e => e.name === "ErrorSesion" && e.codigo === "network_error" && /^No se pudo renovar tu sesión de Microsoft \(network_error\)/.test(e.message));
});

test("autenticación inyectada: sólo en 127.0.0.1 o localhost con «pruebaLocal»; el cierre borra el token", async () => {
  const { crearAutenticacionInyectada } = await import("../../src/auth.js");
  const carga = Buffer.from(JSON.stringify({ name: "Persona de prueba", upn: "persona@example.com", oid: "oid-1", tid: "t-1" })).toString("base64url");
  const token = `e.${carga}.f`;
  const entorno = h => ({ location: { hostname: h, reload() {} }, atob: s => Buffer.from(s, "base64").toString("binary"), __tokenPruebaLocal: token });
  assert.throws(() => crearAutenticacionInyectada({ pruebaLocal: { roles: ["Administra"] } }, entorno("organizacion.github.io")), /copia local/);
  assert.throws(() => crearAutenticacionInyectada({}, entorno("127.0.0.1")), /copia local/);
  const e = entorno("127.0.0.1");
  const a = crearAutenticacionInyectada({ pruebaLocal: { roles: ["Administra", "Inventado"] } }, e);
  assert.deepEqual(await a.iniciar(), { nombre: "Persona de prueba", usuario: "persona@example.com", oid: "oid-1", roles: ["Administra"], inquilino: "t-1" });
  assert.equal(await a.obtenerToken(), token);
  await a.olvidar();
  await assert.rejects(a.obtenerToken(), /No hay sesión/);
  assert.equal(e.__tokenPruebaLocal, undefined);
});

test("clasifica la falta de aprobación del administrador, la falta de asignación y los demás errores", () => {
  assert.equal(clasificarErrorAcceso({ errorCode: "access_denied", errorMessage: "AADSTS65004: User declined to consent to access the app." }), "consentimiento");
  assert.equal(clasificarErrorAcceso({ errorCode: "invalid_request", errorMessage: "AADSTS90094: Admin consent is required." }), "consentimiento");
  assert.equal(clasificarErrorAcceso({ errorCode: "consent_required" }), "consentimiento");
  assert.equal(clasificarErrorAcceso({ errorCode: "access_denied", errorMessage: "AADSTS50105: Your administrator has configured the application to block users unless they are specifically granted access." }), "sinasignacion");
  assert.equal(clasificarErrorAcceso({ errorCode: "interaction_in_progress" }), "error");
  assert.equal(clasificarErrorAcceso(null), "error");
});

test("el enlace de aprobación del administrador apunta al inquilino y a la aplicación", () => {
  assert.equal(urlAprobacionAdministrador({ inquilino: "inq-1", cliente: "cli-1" }), "https://login.microsoftonline.com/inq-1/adminconsent?client_id=cli-1");
});

test("autenticación del ambiente local: sólo en el equipo, persona por rol con «?persona=», token «local:<clave>» y selector", async () => {
  const { crearAutenticacionLocal } = await import("../../src/auth.js");
  const config = (await import("../../config/config.equipo.js")).default;
  const entorno = (h, busqueda = "") => ({ location: { hostname: h, search: busqueda, pathname: "/", reload() {}, assign(u) { this.asignada = u; } } });
  assert.throws(() => crearAutenticacionLocal(config, entorno("organizacion.github.io")), /sólo funciona en el equipo/);
  assert.throws(() => crearAutenticacionLocal({ personasLocales: [] }, entorno("127.0.0.1")), /sólo funciona en el equipo/);
  const a = crearAutenticacionLocal(config, entorno("127.0.0.1"));
  assert.deepEqual(await a.iniciar(), { nombre: "Ana Inventada", usuario: "ana.inventada@example.com", oid: "registra", roles: ["Registra"], inquilino: "local" });
  assert.equal(await a.obtenerToken(), "local:registra");
  assert.deepEqual(a.usuarios().map(u => [u.oid, u.roles.join()]), [["registra", "Registra"], ["consulta", "Consulta"], ["administra", "Administra"], ["sinrol", ""]]);
  assert.deepEqual(a.cambiarUsuario("consulta").roles, ["Consulta"]);
  assert.equal(await a.obtenerToken(), "local:consulta");
  const b = crearAutenticacionLocal(config, entorno("localhost", "?persona=sinrol"));
  assert.deepEqual((await b.iniciar()).roles, []);
  assert.equal(b.actual(), "sinrol");
  await b.olvidar();
  await assert.rejects(b.obtenerToken(), /No hay sesión/);
  // Una clave desconocida en la dirección no inventa una persona: queda la primera
  assert.equal(crearAutenticacionLocal(config, entorno("127.0.0.1", "?persona=director")).actual(), "registra");
});
