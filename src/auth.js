// Inicio de sesión con Microsoft Entra ID mediante MSAL Browser 5 (vendor/msal-browser.min.js,
// copia fija con integridad SHA-384). Flujo de código de autorización con PKCE (el único que
// admite MSAL Browser), loginRedirect, acquireTokenSilent con renovación interactiva en ventana emergente (y redirección si el navegador la bloquea) y
// caché en sessionStorage. El único token que pide la página es el de quien le da los datos: la API
// del sistema (permiso «api://<cliente>/Acceso») o Power Automate (audiencia
// https://service.flow.microsoft.com/). Los roles salen de la notificación «roles» del token de
// identificación y sólo deciden qué se muestra: quien autoriza es la API, o el flujo (usuarios
// permitidos en su disparador).
import { rolesValidos } from "./modelo.js";

const RESPALDO_INTERACTIVO = new Set([
  "interaction_required", "login_required", "consent_required", "no_tokens_found", "refresh_token_expired",
  "monitor_window_timeout", "timed_out", "token_refresh_required", "bad_token", "no_account_error"
]);

// Ventana emergente bloqueada o imposible de abrir: se renueva por redirección
const SIN_VENTANA = new Set(["popup_window_error", "empty_window_error", "block_nested_popups"]);
// Marca de MSAL Browser 5 en sessionStorage de una interacción en curso
const CLAVE_INTERACCION = "msal.interaction.status";

// Error de sesión con texto para la persona; conserva el código de MSAL para el diagnóstico
export class ErrorSesion extends Error {
  constructor(mensaje, codigo) { super(mensaje); this.name = "ErrorSesion"; this.codigo = codigo || ""; }
}
export function errorSesion(e) {
  if (e instanceof ErrorSesion) return e;
  const codigo = e?.errorCode || "";
  if (codigo === "user_cancelled") return new ErrorSesion("Se cerró la ventana de Microsoft antes de terminar de renovar la sesión. Tus datos siguen en la página; vuelve a intentarlo.", codigo);
  if (codigo === "interaction_in_progress") return new ErrorSesion("Microsoft todavía está renovando tu sesión. Espera unos segundos y vuelve a intentarlo; si se repite, vuelve a cargar la página.", codigo);
  if (!codigo) return e instanceof Error ? e : new Error(String(e));
  return new ErrorSesion(`No se pudo renovar tu sesión de Microsoft (${codigo}). Vuelve a intentarlo; si se repite, cierra sesión y vuelve a entrar.`, codigo);
}

// Errores de la respuesta de Microsoft que significan «falta la aprobación del administrador»:
// AADSTS65001 (sin consentimiento), AADSTS65004 (la persona volvió sin consentir), AADSTS90094 y
// AADSTS90008 (la política del inquilino exige a un administrador). La política de ERA
// (microsoft-user-default-recommended) no deja que cada persona consienta el permiso.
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
  let renovacion = null;

  // Una marca de «interacción en curso» que quedó de un intento abandonado en esta pestaña (por
  // ejemplo, se volvió atrás desde la página de Microsoft) impide renovar la sesión
  // (interaction_in_progress). Sólo se llega aquí cuando esta página no tiene ninguna interacción
  // propia en curso: se atiende la respuesta pendiente y, si la marca sigue, se retira.
  async function limpiarInteraccionColgada() {
    try { await pca.handleRedirectPromise(); } catch (e) { console.warn("Inicio de sesión pendiente:", e?.errorCode || e); }
    try { globalThis.sessionStorage?.removeItem(CLAVE_INTERACCION); } catch { /* sin almacenamiento */ }
  }

  // Al renovar se puede elegir otra cuenta. Su token no se usa: la página sigue con el nombre, el rol y los
  // datos de la persona anterior, y lo que estaba por guardarse saldría a nombre de la nueva. Se vuelve a
  // cargar con la cuenta nueva; si había algo escrito, el navegador pregunta antes, y quien prefiere quedarse
  // conserva su sesión y lee qué pasó
  function comprobarCuenta(nueva) {
    if (!cuenta) throw new Error("No hay sesión iniciada."); // se cerró por inactividad mientras se renovaba
    const antes = sesion(cuenta), ahora = sesion(nueva);
    pca.setActiveAccount(nueva);
    if (ahora.oid === antes.oid) { cuenta = nueva; return; }
    globalThis.location.reload();
    throw new ErrorSesion(`Esta página está abierta con la cuenta de ${antes.nombre} y entraste con la de ${ahora.nombre}: no se mandó nada. Vuelve a cargar la página para seguir con la cuenta nueva, o vuelve a intentarlo y elige la de ${antes.nombre}.`, "otra_cuenta");
  }

  // Renovación interactiva: primero en ventana emergente, para no salir de la página y no perder lo
  // capturado; si el navegador bloquea la ventana, por redirección
  async function renovarInteractivo(reintento = false) {
    const pedido = { scopes: alcances, account: cuenta };
    try {
      const r = await pca.acquireTokenPopup(pedido);
      if (r?.account) comprobarCuenta(r.account);
      return r.accessToken;
    } catch (e) {
      const codigo = e?.errorCode;
      if (codigo === "interaction_in_progress" && !reintento) { await limpiarInteraccionColgada(); return renovarInteractivo(true); }
      if (SIN_VENTANA.has(codigo)) {
        try { await pca.acquireTokenRedirect(pedido); }
        catch (e2) {
          if (e2?.errorCode !== "interaction_in_progress" || reintento) throw errorSesion(e2);
          await limpiarInteraccionColgada();
          await pca.acquireTokenRedirect(pedido);
        }
        return new Promise(() => {}); // la página se va a Microsoft
      }
      throw errorSesion(e);
    }
  }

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
      // Primero la activa: después de entrar con otra al renovar, la caché todavía guarda las dos
      if (!cuenta) cuenta = [pca.getActiveAccount(), ...pca.getAllAccounts()].find(a => a?.tenantId === inquilino) || null;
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
        // aplicación de una sola página): se vuelve a pedir inicio interactivo, una sola vez
        // aunque varias solicitudes lo necesiten al mismo tiempo
        if (e instanceof msal.InteractionRequiredAuthError || RESPALDO_INTERACTIVO.has(e?.errorCode)) {
          if (!renovacion) renovacion = renovarInteractivo().finally(() => { renovacion = null; });
          return renovacion;
        }
        throw errorSesion(e);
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
    iniciarSesion: () => globalThis.location.reload(),
    async obtenerToken() { if (!actual) throw new Error("No hay sesión iniciada."); return servidor.token(actual.oid); },
    cerrarSesion() {},
    async olvidar() { actual = null; }
  };
}

// Autenticación del ambiente local de pruebas (config/config.equipo.js): sin Entra ID. Una persona inventada por rol, elegida con el
// selector «Ver como» o con «?persona=<clave>» en la dirección; el token es «local:<clave>», que sólo acepta la API con
// AUTH_MODE=local. Fuera de 127.0.0.1 o localhost, o sin personas en la configuración, se niega.
export function crearAutenticacionLocal(config, entorno = globalThis) {
  const anfitrion = entorno.location?.hostname;
  const personas = Array.isArray(config.personasLocales) ? config.personasLocales : [];
  if (!["127.0.0.1", "localhost"].includes(anfitrion) || !personas.length) throw new Error("La autenticación local sólo funciona en el equipo (127.0.0.1 o localhost).");
  const pedida = new URLSearchParams(entorno.location?.search || "").get("persona");
  let actual = personas.find(p => p.clave === pedida) || personas[0];
  const sesion = p => ({ nombre: p.nombre, usuario: p.correo, oid: p.clave, roles: rolesValidos(p.roles), inquilino: "local" });
  return {
    modo: "local",
    usuarios: () => personas.map(p => ({ oid: p.clave, nombre: p.nombre, roles: p.roles.slice() })),
    actual: () => actual?.clave ?? null,
    async iniciar() { return actual ? sesion(actual) : null; },
    cambiarUsuario(clave) { actual = personas.find(p => p.clave === clave) || actual; return sesion(actual); },
    iniciarSesion: () => entorno.location.reload(),
    async obtenerToken() { if (!actual) throw new Error("No hay sesión iniciada."); return `local:${actual.clave}`; },
    // «Entrar con otra cuenta»: vuelve a la primera persona (el selector cambia a las demás)
    cerrarSesion: () => entorno.location.assign(entorno.location.pathname),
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
