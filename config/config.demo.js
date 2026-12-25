// Modo de demostración: datos inventados, un servidor simulado de SharePoint y flujos simulados con
// las mismas reglas del contrato (flujos/CONTRATO.md). No inicia sesión, no llama a Microsoft 365 y
// no guarda nada: al recargar la página los datos vuelven a su estado inicial.
const URL_FLUJOS = "https://flujos.demo.example/";
export default {
  nombre: "demo",
  modo: "demo",
  etiqueta: "Demostración con datos inventados",
  // Mesa de servicio (plataforma/mesa-servicio): con su dirección, «Reportar un problema» abre la mesa. Vacía: prepara un correo
  mesaUrl: "",
  demo: { tamanoPagina: 25, latenciaMs: 30, latenciaFlujosMs: 120 },
  // Lo usan el servidor y los flujos simulados (el front no llama a Graph)
  graph: { base: "https://graph.microsoft.com/v1.0" },
  sharepoint: { sitio: "demo.sharepoint.example:/sites/ComercialDemo", listas: {} },
  flujos: {
    alcances: [],
    tiempoLimiteMs: 60000,
    urls: { RC_Guardar: URL_FLUJOS + "RC_Guardar", RC_Consultar: URL_FLUJOS + "RC_Consultar", RC_ConsultarContactos: URL_FLUJOS + "RC_ConsultarContactos", RC_RegistrarDescarga: URL_FLUJOS + "RC_RegistrarDescarga" }
  },
  // Quien atiende «Reportar un problema»: la persona inventada que administra
  soporte: { persona: 15 },
  // Cierre por inactividad (requisito R01). En la demostración, «?inactividad=<segundos>» lo acorta para la prueba
  sesion: { inactividadMin: 15, avisoSegundos: 60 },
  tablero: {
    moneda: "Dólares",
    // Semáforo de seguimiento propio (C-03): días desde el último seguimiento. Verde de 0 a «amarillo», amarillo
    // hasta «rojo» y rojo después. Los mismos en los tres ambientes
    semaforo: { amarillo: 15, rojo: 30 },
    // Meta anual inventada, como lo demás de la demostración
    metaAnualMilesDolares: 6000,
    metaOrigen: "inventada para la demostración"
  }
};
