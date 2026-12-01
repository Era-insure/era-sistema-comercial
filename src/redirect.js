// Script de la página puente (redirect.html). Va en archivo propio porque la política de
// seguridad de contenido no permite scripts en línea.
"use strict";
if (window.msalRedirectBridge && typeof window.msalRedirectBridge.broadcastResponseToMainFrame === "function") {
  window.msalRedirectBridge.broadcastResponseToMainFrame().catch(function (e) {
    document.body.textContent = "No se pudo completar el inicio de sesión. Cierra esta pestaña y vuelve a abrir el sistema comercial.";
    console.error("Página puente de inicio de sesión:", e && e.errorCode ? e.errorCode : e);
  });
} else {
  document.body.textContent = "No se cargó la biblioteca de inicio de sesión.";
}
