// Formulario de preguntas del área comercial (1 de diciembre de 2026; por rondas desde la 1.4.2).
// Mismo registro de Microsoft Entra ID que el sistema; flujo RC_Validacion de producción. Sin secretos: el URL del
// disparador no lleva firma y cada llamada exige el token de la persona (sólo Eduardo Mier, Pablo Monroy y Leonardo
// Ramírez). Las preguntas y reglas no están en este repositorio público: las entrega el flujo después de iniciar sesión.
export default {
  nombre: "validacion",
  entra: {
    inquilino: "08e983ed-9de9-4ef9-a751-f7dc53faf9be",
    cliente: "352849c6-46bd-4067-949f-7847fa86d6a6",
    redirectUri: "redirect.html",
    postLogoutRedirectUri: "./validacion.html"
  },
  flujos: {
    alcances: ["https://service.flow.microsoft.com//Flows.Read.Plans"],
    url: "https://default08e983ed9de94ef9a751f7dc53faf9.be.environment.api.powerplatform.com:443/powerautomate/automations/direct/cu/07/workflows/1ccddcc07e04463093ee903df9dd9d72/triggers/manual/paths/invoke?api-version=1",
    tiempoLimiteMs: 90000
  }
};
