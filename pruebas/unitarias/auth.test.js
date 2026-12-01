// Prueba de src/auth.js con un MSAL falso: configuración, roles del token y caída a inicio
// interactivo. La biblioteca real se prueba sólo con el registro de la aplicación. Uso: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { crearAutenticacion, clasificarErrorAcceso, urlAprobacionAdministrador } from "../../src/auth.js";

globalThis.location = new URL("https://organizacion.github.io/era-comercial/index.html");

function msalFalso({ cuentas = [], silencioso }) {
  const registro = { llamadas: [] };
  class InteractionRequiredAuthError extends Error { constructor(c) { super(c); this.errorCode = c; } }
  class PublicClientApplication {
    constructor(config) { registro.config = config; }
    async initialize() { registro.llamadas.push("initialize"); }
    async handleRedirectPromise() { registro.llamadas.push("handleRedirectPromise"); return null; }
    getAllAccounts() { return cuentas; }
    setActiveAccount(c) { registro.activa = c; }
    async loginRedirect(r) { registro.llamadas.push(["loginRedirect", r]); }
    async acquireTokenSilent(r) { registro.llamadas.push(["acquireTokenSilent", r.scopes]); return silencioso(InteractionRequiredAuthError); }
    async acquireTokenRedirect(r) { registro.llamadas.push(["acquireTokenRedirect", r.scopes]); }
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

test("token en silencio y, si se requiere interacción, redirección a Entra ID", async () => {
  const cuenta = { tenantId: "inq-1", name: "P", idTokenClaims: { oid: "o" } };
  const ok = msalFalso({ cuentas: [cuenta], silencioso: () => ({ accessToken: "abc" }) });
  const a = crearAutenticacion(config, ok.msal);
  await a.iniciar();
  assert.equal(await a.obtenerToken(), "abc");
  const falla = msalFalso({ cuentas: [cuenta], silencioso: E => { throw new E("interaction_required"); } });
  const b = crearAutenticacion(config, falla.msal);
  await b.iniciar();
  const pendiente = b.obtenerToken();
  await new Promise(r => setTimeout(r, 10));
  assert.deepEqual(falla.registro.llamadas.at(-1), ["acquireTokenRedirect", config.flujos.alcances]);
  assert.ok(pendiente instanceof Promise);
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
