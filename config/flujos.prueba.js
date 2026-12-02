// URL de los flujos del ambiente de prueba: desde el 2 de diciembre de 2026, los flujos RC_…_SQL_Prueba del entorno «Vida Prueba»,
// que leen y escriben en Azure SQL (era_vida_pruebas) por procedimientos almacenados. Con autenticación de Microsoft Entra ID
// los URL no llevan firma (sig=) y no son secretos. Fuente: Comercial/Analisis/Implementacion/Base_SQL_v1/urls_flujos_sql_prueba.json.
export default {
  RC_Guardar: "https://dba880e161c7e8c7964d9b41f50e2c.08.environment.api.powerplatform.com:443/powerautomate/automations/direct/cu/14/workflows/a23e859f484747f0b773551a2dc8217d/triggers/manual/paths/invoke?api-version=1",
  RC_Consultar: "https://dba880e161c7e8c7964d9b41f50e2c.08.environment.api.powerplatform.com:443/powerautomate/automations/direct/cu/18/workflows/51edace416134dfca86df1cf7bdc5807/triggers/manual/paths/invoke?api-version=1",
  RC_ConsultarContactos: "https://dba880e161c7e8c7964d9b41f50e2c.08.environment.api.powerplatform.com:443/powerautomate/automations/direct/cu/12/workflows/6854191c917e468b99f0be44cdc734ae/triggers/manual/paths/invoke?api-version=1",
  RC_RegistrarDescarga: "https://dba880e161c7e8c7964d9b41f50e2c.08.environment.api.powerplatform.com:443/powerautomate/automations/direct/cu/12/workflows/e2a292c069dd4d15a871814d8f04c787/triggers/manual/paths/invoke?api-version=1"
};
