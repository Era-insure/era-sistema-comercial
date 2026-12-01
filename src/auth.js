// Inicio de sesión con Microsoft Entra ID mediante MSAL Browser 5 (vendor/msal-browser.min.js,
// copia fija con integridad SHA-384). Flujo de código de autorización con PKCE (el único que
// admite MSAL Browser), loginRedirect, acquireTokenSilent con caída a redirección interactiva y
// caché en sessionStorage. El único token que pide la página es el de Power Automate (audiencia
// https://service.flow.microsoft.com/), porque lee y escribe por flujos. Los roles salen de la
// notificación «roles» del token de identificación y sólo deciden qué se muestra: quien autoriza
// es el flujo (usuarios permitidos en su disparador).
import { rolesValidos } from "./modelo.js";

const RESPALDO_INTERACTIVO = new Set([
  "interaction_required", "login_required", "consent_required", "no_tokens_found", "refresh_token_expired",
  "monitor_window_timeout", "timed_out", "token_refresh_required", "bad_token", "no_account_error"
]);

// Errores de la respuesta de Microsoft que significan «falta la aprobación del administrador»:
// AADSTS65001 (sin consentimiento), AADSTS65004 (la persona volvió sin consentir), AADSTS90094 y
// AADSTS90008 (la política del inquilino exige a un administrador). La política de ERA
// (microsoft-user-default-recommended) no deja que cada persona consienta el permiso de Power Automate.
const CONSENTIMIENTO = /AADSTS(65001|65004|90094|90008)\b/;
export function clasificarErrorAcceso(e) {
  const texto = `${e?.errorCode || ""} ${e?.errorMessage || ""} ${e?.subError || ""} ${e?.message || ""}`;
  if (CONSENTIMIENTO.test(texto) || e?.errorCode === "consent_required") return "consentimiento";
  if (/AADSTS50105\b/.test(texto)) return "sinasignacion"; // la persona no está asignada a la aplicación
  if (e?.errorCode === "access_denied" || /\baccess_denied\b/.test(texto)) return "consentimiento";
  return "error";
}
// Enlace de aprobación de administrador (concede en nombre de toda la organización los permisos
// configurados en el registro de la aplicación; se abre con una cuenta de administrador global)
export const urlAprobacionAdministrador = ({ inquilino, cliente }) =>
  `https://login.microsoftonline.com/${encodeURIComponent(inquilino)}/adminconsent?client_id=${encodeURIComponent(cliente)}`;

export function crearAutenticacion(config, msal = globalThis.msal) {
  if (!msal || typeof msal.PublicClientApplication !== "function") throw new Error("No se cargó la biblioteca de inicio de sesión (vendor/msal-browser.min.js).");
  const { inquilino, cliente, redirectUri, postLogoutRedirectUri } = config.entra;
  const alcances = config.flujos.alcances;
  const pca = new msal.PublicClientApplication({
    auth: {
      clientId: cliente,
      authority: `https://login.microsoftonline.com/${inquilino}`,
      // URI absoluta: debe coincidir exactamente (incluida la subruta del repositorio) con la registrada
      redirectUri: new URL(redirectUri, location.href).href,
      postLogoutRedirectUri: new URL(postLogoutRedirectUri, location.href).href
    },
    cache: { cacheLocation: "sessionStorage" },
    system: {
      loggerOptions: {
        piiLoggingEnabled: false,
        logLevel: msal.LogLevel.Error,
        loggerCallback: (nivel, mensaje, contienePii) => { if (!contienePii && nivel === msal.LogLevel.Error) console.error("Inicio de sesión:", mensaje); }
      }
    }
  });
  let cuenta = null;

  const sesion = c => ({
    nombre: c.name || c.username, usuario: c.username, oid: c.idTokenClaims?.oid || c.localAccountId,
    roles: rolesValidos(c.idTokenClaims?.roles), inquilino: c.tenantId
  });

  return {
    modo: "sharepoint",
    // Atiende la respuesta de la redirección (obligatorio antes de cualquier otra llamada) y
    // devuelve la sesión o null si hay que iniciar sesión
    async iniciar() {
      await pca.initialize();
      const r = await pca.handleRedirectPromise();
      if (r && r.account) cuenta = r.account;
      if (!cuenta) cuenta = pca.getAllAccounts().find(a => a.tenantId === inquilino) || null;
      if (cuenta) pca.setActiveAccount(cuenta);
      return cuenta ? sesion(cuenta) : null;
    },
    iniciarSesion: () => pca.loginRedirect({ scopes: alcances, prompt: "select_account" }),
    async obtenerToken() {
      if (!cuenta) throw new Error("No hay sesión iniciada.");
      try {
        return (await pca.acquireTokenSilent({ scopes: alcances, account: cuenta })).accessToken;
      } catch (e) {
        // Cookies de terceros bloqueadas o token de actualización vencido (24 horas en una
        // aplicación de una sola página): se vuelve a pedir inicio interactivo
        if (e instanceof msal.InteractionRequiredAuthError || RESPALDO_INTERACTIVO.has(e?.errorCode)) {
          await pca.acquireTokenRedirect({ scopes: alcances, account: cuenta });
          return new Promise(() => {}); // la página se va a Entra ID
        }
        throw e;
      }
    },
    cerrarSesion: () => pca.logoutRedirect({ account: cuenta }),
    // Cierre por inactividad (requisito R01): borra los tokens de la caché de la pestaña sin salir
    // de la página; para volver a entrar se pide inicio de sesión otra vez
    async olvidar() {
      const c = cuenta;
      cuenta = null;
      try { await pca.clearCache(c ? { account: c } : undefined); } catch (e) { console.warn("Limpieza de la sesión:", e?.errorCode || e); }
    }
  };
}

// Autenticación del modo de demostración: sin Entra ID; el selector de rol elige una persona
// inventada y el token es una marca que sólo entiende el servidor simulado
export function crearAutenticacionDemo(servidor) {
  const usuarios = servidor.usuarios().filter(u => !u.interno);
  let actual = usuarios[0];
  const sesion = u => ({ nombre: u.nombre, usuario: u.correo, oid: u.oid, roles: rolesValidos(u.roles), inquilino: "demostración", idSitio: u.id });
  return {
    modo: "demo",
    usuarios: () => usuarios.map(u => ({ oid: u.oid, nombre: u.nombre, roles: u.roles.slice() })),
    async iniciar() { return sesion(actual); },
    cambiarUsuario(oid) { actual = usuarios.find(u => u.oid === oid) || actual; return sesion(actual); },
    iniciarSesion() {},
    async obtenerToken() { if (!actual) throw new Error("No hay sesión iniciada."); return servidor.token(actual.oid); },
    cerrarSesion() {},
    async olvidar() { actual = null; }
  };
}

// Autenticación inyectada: SÓLO para la prueba de punta a punta contra los flujos reales de prueba
// sin registro de la aplicación. La prueba sirve una copia temporal en 127.0.0.1 cuya configuración
// declara «autenticacion: "inyectada"» y pone un token de Azure CLI (audiencia de Power Automate) en
// window.__tokenPruebaLocal. Fuera de 127.0.0.1 o localhost, o sin esa configuración, se niega.
export function crearAutenticacionInyectada(config, entorno = globalThis) {
  const anfitrion = entorno.location?.hostname;
  if (!["127.0.0.1", "localhost"].includes(anfitrion) || !config.pruebaLocal) throw new Error("La autenticación inyectada sólo funciona en una copia local de prueba.");
  let token = typeof entorno.__tokenPruebaLocal === "string" ? entorno.__tokenPruebaLocal : null;
  const reclamos = t => {
    const parte = t.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    const bin = entorno.atob(parte + "===".slice((parte.length + 3) % 4));
    return JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, c => c.charCodeAt(0))));
  };
  return {
    modo: "pruebaLocal",
    async iniciar() {
      if (!token) return null;
      const r = reclamos(token);
      return { nombre: r.name || r.upn, usuario: r.upn || r.unique_name || "", oid: r.oid, roles: rolesValidos(config.pruebaLocal.roles), inquilino: r.tid };
    },
    iniciarSesion: () => entorno.location.reload(),
    async obtenerToken() { if (!token) throw new Error("No hay sesión iniciada."); return token; },
    cerrarSesion() {},
    async olvidar() { token = null; try { delete entorno.__tokenPruebaLocal; } catch { entorno.__tokenPruebaLocal = undefined; } }
  };
}
