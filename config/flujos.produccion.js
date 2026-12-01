// URL de los flujos del ambiente de producción. Lo genera herramientas/configurar_flujos.py a partir del
// archivo de URL que entrega el ingeniero de flujos; no se edita a mano. Con autenticación de
// Microsoft Entra ID los URL no llevan firma (sig=) y no son secretos.
export default {
  RC_Guardar: "https://default08e983ed9de94ef9a751f7dc53faf9.be.environment.api.powerplatform.com:443/powerautomate/automations/direct/cu/19/workflows/837f80cad4534634bcd3639e1a2b215b/triggers/manual/paths/invoke?api-version=1",
  RC_Consultar: "https://default08e983ed9de94ef9a751f7dc53faf9.be.environment.api.powerplatform.com:443/powerautomate/automations/direct/cu/21/workflows/548573e548884bddb172cb1791c9d4eb/triggers/manual/paths/invoke?api-version=1",
  RC_ConsultarContactos: "https://default08e983ed9de94ef9a751f7dc53faf9.be.environment.api.powerplatform.com:443/powerautomate/automations/direct/cu/15/workflows/caf4b9b6735c4c7cbf99dd09125a9b88/triggers/manual/paths/invoke?api-version=1",
  RC_RegistrarDescarga: "https://default08e983ed9de94ef9a751f7dc53faf9.be.environment.api.powerplatform.com:443/powerautomate/automations/direct/cu/10/workflows/62ac393f539443df9db1fb4476460af8/triggers/manual/paths/invoke?api-version=1"
};
