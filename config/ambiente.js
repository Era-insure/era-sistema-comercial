// Ambiente que carga la página publicada. El flujo de despliegue reescribe este archivo
// («demo», «prueba» o «produccion»); en el repositorio queda en «demo» para que nadie
// apunte por error a las listas reales al abrir la página en su equipo. Cuando la página la sirve
// la API, este archivo lo arma ella (comercial/backend/app/pagina.py).
export const AMBIENTE = "demo";
