// Ambiente de prueba: Microsoft Entra ID y flujos de Power Automate de prueba (listas «Com…Prueba»
// en el sitio de Información y Operación). El front sólo pide un token para Power Automate: lee y
// escribe por flujos. Sin secretos: el identificador de la aplicación (cliente) no es secreto y una
// aplicación de una sola página no lleva secreto de cliente. Inquilino y aplicación del registro de
// Entra ID del 1 de diciembre de 2026 (una sola aplicación para prueba y producción); los URL de los flujos vienen de config/flujos.prueba.js.
import urls from "./flujos.prueba.js";
export default {
  nombre: "prueba",
  modo: "sharepoint",
  etiqueta: "Ambiente de prueba",
  // Mesa de servicio (plataforma/mesa-servicio): con su dirección, «Reportar un problema» abre la mesa. Vacía: prepara un correo
  mesaUrl: "",
  entra: {
    inquilino: "08e983ed-9de9-4ef9-a751-f7dc53faf9be",
    cliente: "352849c6-46bd-4067-949f-7847fa86d6a6",
    // Página puente de MSAL 5; se registra en Entra ID con la ruta exacta, incluidas mayúsculas
    redirectUri: "redirect.html",
    postLogoutRedirectUri: "./"
  },
  flujos: {
    // Audiencia exacta del token: https://service.flow.microsoft.com/ (con diagonal final). Se pide el
    // permiso delegado Flows.Read.Plans de Power Automate. Por sí mismo no exige administrador (el permiso «User» sí),
    // pero la política de consentimiento de ERA (microsoft-user-default-recommended) no deja que cada persona lo
    // consienta: un administrador global lo aprueba una vez para toda la organización (1 de diciembre de 2026); el disparador sólo valida aud, iss, tid y oid del token. Registro de la
    // aplicación del 1 de diciembre de 2026: Comercial/Analisis/Implementacion/Entra_ID_v1/registro_entra.json
    alcances: ["https://service.flow.microsoft.com//Flows.Read.Plans"],
    tiempoLimiteMs: 60000,
    urls
  },
  // API nueva del sistema comercial (comercial/backend). Apagada: la página sigue con los flujos de Power Automate.
  // Para encenderla: «usar: true», la dirección pública de la API (Front Door, con https) y el permiso que exponga su
  // registro en Microsoft Entra ID. La API valida el token y usa los roles Registra, Consulta y Administra.
  api: {
    usar: false,
    base: "<dirección pública de la API, por ejemplo https://comercial.<dominio>>",
    alcances: ["<permiso de la API en Microsoft Entra ID, por ejemplo api://<aplicación>/Comercial.Usar>"]
  },
  // Quien atiende «Reportar un problema»: su identificador en el sitio de SharePoint. Su correo llega con los datos al iniciar sesión y no se escribe aquí
  soporte: { persona: 9 },
  // Cierre por inactividad (requisito R01): minutos sin actividad y aviso previo en segundos
  sesion: { inactividadMin: 15, avisoSegundos: 60 },
  tablero: {
    moneda: "Dólares",
    // Semáforo de seguimiento propio (C-03): días desde el último seguimiento. Verde de 0 a «amarillo», amarillo
    // hasta «rojo» y rojo después. Los mismos en los tres ambientes
    semaforo: { amarillo: 15, rojo: 30 },
    // Meta anual en miles de dólares. Sin meta, el tablero no la compara: se retiró el 23 de diciembre de 2026, hasta confirmar qué mide
    metaAnualMilesDolares: null
  }
};
