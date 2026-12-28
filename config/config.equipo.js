// Ambiente local de pruebas: la API del sistema comercial (comercial/backend) corre en su imagen de Docker en el equipo
// (APP_ENV=local, AUTH_MODE=local) contra el PostgreSQL 18 local, con datos inventados. Lo arranca
// comercial/pruebas_locales/arrancar.py en http://127.0.0.1:18083/, con esta página (ver comercial/GUIA_DE_PRUEBAS.md).
// Sin Microsoft Entra ID: el selector «Ver como» elige una persona inventada por rol y la API la reconoce por
// «Bearer local:<clave>», cosa que sólo acepta con AUTH_MODE=local. La página sólo admite esta autenticación en
// 127.0.0.1 o localhost; en los demás ambientes el inicio de sesión sigue siendo el de Microsoft. Nada de esto es secreto.
export default {
  nombre: "local",
  modo: "local",
  autenticacion: "local",
  etiqueta: "Ambiente local de pruebas con datos inventados",
  // Mesa de servicio (plataforma/mesa-servicio): con su dirección, «Reportar un problema» abre la mesa. Vacía: prepara un correo
  mesaUrl: "",
  // Las mismas personas inventadas que la API (comercial/backend/app/auth.py, USUARIOS_LOCALES)
  personasLocales: [
    { clave: "registra", nombre: "Ana Inventada", correo: "ana.inventada@example.com", roles: ["Registra"] },
    { clave: "consulta", nombre: "Beto Inventado", correo: "beto.inventado@example.com", roles: ["Consulta"] },
    { clave: "administra", nombre: "Carla Inventada", correo: "carla.inventada@example.com", roles: ["Administra"] },
    { clave: "sinrol", nombre: "Darío Inventado", correo: "dario.inventado@example.com", roles: [] }
  ],
  flujos: { alcances: [], tiempoLimiteMs: 60000, urls: {} },
  // La API en el equipo; config.js arma las direcciones de cada operación (conApi). Sólo http en 127.0.0.1 o localhost
  api: { usar: true, base: "http://127.0.0.1:18083", alcances: [] },
  // Quien atiende «Reportar un problema»: la persona inventada que administra
  soporte: { persona: 95 },
  // Cierre por inactividad (requisito R01). En este ambiente, «?inactividad=<segundos>» lo acorta para probarlo
  sesion: { inactividadMin: 15, avisoSegundos: 60 },
  tablero: {
    moneda: "Dólares",
    // Los mismos valores que los ambientes de prueba y producción
    semaforo: { amarillo: 15, rojo: 30 },
    // Meta anual inventada, como lo demás de este ambiente
    metaAnualMilesDolares: 6000,
    metaOrigen: "inventada para la demostración"
  }
};
