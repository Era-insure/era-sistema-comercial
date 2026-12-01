// URL de los flujos del ambiente de prueba. Lo genera herramientas/configurar_flujos.py a partir del
// archivo de URL que entrega el ingeniero de flujos; no se edita a mano. Con autenticación de
// Microsoft Entra ID los URL no llevan firma (sig=) y no son secretos.
export default {
  RC_Guardar: "https://default08e983ed9de94ef9a751f7dc53faf9.be.environment.api.powerplatform.com:443/powerautomate/automations/direct/cu/03/workflows/65c4719fcd3d416b9f3ad13097ba0182/triggers/manual/paths/invoke?api-version=1",
  RC_Consultar: "https://default08e983ed9de94ef9a751f7dc53faf9.be.environment.api.powerplatform.com:443/powerautomate/automations/direct/cu/04/workflows/2aca764d1ebd47cca4ab5ff8beb4db0c/triggers/manual/paths/invoke?api-version=1",
  RC_ConsultarContactos: "https://default08e983ed9de94ef9a751f7dc53faf9.be.environment.api.powerplatform.com:443/powerautomate/automations/direct/cu/09/workflows/a9706fc0c53248e6a49a59c33be7f3e6/triggers/manual/paths/invoke?api-version=1",
  RC_RegistrarDescarga: "https://default08e983ed9de94ef9a751f7dc53faf9.be.environment.api.powerplatform.com:443/powerautomate/automations/direct/cu/24/workflows/31e8e745bbb84759a766dd4ac2f3f397/triggers/manual/paths/invoke?api-version=1"
};
