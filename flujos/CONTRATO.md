# Contrato de los flujos de Power Automate del sistema comercial

Versión 1.8 · 25 de diciembre de 2026 · Elaboró: Leonardo Ramírez · Estado: la 1.6 agrega `claveEnvio` a RC_Guardar, la 1.7, la lectura con fecha (sección 5 bis) y la 1.8 deja de mandarle a Consulta el identificador del contacto (sección 4); las tres las cumple la API (`comercial/backend`); los flujos de Power Automate siguen en la 1.5. Los flujos de prueba existen y se probaron (carpeta hermana `Flujos_Power_Automate_v1/`, 32 de 32 el 30 de noviembre de 2026); esta versión recoge lo comprobado. Producción: creada y cargada el 1 de diciembre de 2026 (ver `Flujos_Power_Automate_v1/Leeme.md`, secciones 10, 11 y 13; esta línea se corrigió el mismo día).

Este documento es lo que el front espera de cada flujo y lo que cada flujo puede esperar del front. Quien construye los flujos trabaja contra él; si un punto no se puede cumplir en Power Automate, se corrige aquí primero y después en el front. Lo que la documentación oficial no confirma está marcado «por probar en la prueba de concepto».

## 1. Reglas comunes

| Tema | Regla |
| --- | --- |
| Flujos | RC_Guardar (escribe), RC_Consultar (lee las listas sin datos personales), RC_ConsultarContactos (lee los contactos), RC_RegistrarDescarga (deja constancia de una descarga), RC_Alertas (programado) y RC_Exportar (programado). Dueño de todos: el administrador del sistema, con Power Automate Premium (el disparador HTTP es premium) |
| Disparador de los cuatro con solicitud HTTP | «Cuando se recibe una solicitud HTTP», método POST, «Quién puede desencadenar el flujo» = «Usuarios específicos de mi inquilino», con los correos de las personas permitidas en «Usuarios permitidos». Fuente: [Add OAuth authentication for HTTP request triggers](https://learn.microsoft.com/power-automate/oauth-authentication) |
| Token que manda el front | `Authorization: Bearer <token>` de Microsoft Entra ID con `aud` exactamente `https://service.flow.microsoft.com/` (con la diagonal final), más `iss`, `tid` y `oid` (misma fuente). El front lo pide con MSAL; el alcance exacto en el registro de la aplicación (por ejemplo, `https://service.flow.microsoft.com//.default` o el permiso delegado de Power Automate) es **por probar**. Azure CLI sí obtiene un token con esa audiencia y `scp` = `user_impersonation` (comprobado por el coordinador antes de las 16:12 del 30 de noviembre de 2026): con él se probaron los flujos desde Python y el front de punta a punta contra los flujos de prueba. Sin token la plataforma responde 401 `DirectApiAuthorizationRequired` con su propio cuerpo (`{"error": {"code", "message"}}`) |
| Guardia de cada flujo | Además de «Usuarios específicos de mi inquilino», cada flujo compara el `oid` de quien llama (sección 2) con su propia lista de personas permitidas (`Parametros.Permitidos`: oid, nombre y rol) y, si no está, responde 403 `{"ok": false, "codigo": "noAutorizado", "mensaje": "Tu cuenta no está autorizada para este flujo."}`. Motivo: con la cuenta del dueño del flujo no se pudo comprobar que la plataforma rechace a quien no está en «Usuarios permitidos». Las dos listas deben coincidir. El front entiende también la forma corta `{"error": "noAutorizado"}` |
| Dirección del flujo | El URL del disparador va en `config/flujos.<ambiente>.js`, que genera `herramientas/configurar_flujos.py` a partir del archivo de URL de prueba del ingeniero de flujos. Con autenticación de Entra ID no debe llevar firma (`sig=`): el front se niega a usar un URL que la traiga |
| Nombres de las listas | El front y los flujos hablan con el **nombre lógico** (`Cuentas`, `Contactos`, `Oportunidades`, `Actividades`, `Contratos`, `Movimientos`, `CatalogoEtapas`, `CatalogoServicios`). El flujo traduce al nombre de SharePoint = «Com» + nombre corto + sufijo del ambiente: `ComCuentasPrueba`, `ComContactosPrueba`, `ComOportunidadesPrueba`, `ComActividadesPrueba`, `ComContratosPrueba`, `ComMovimientosPrueba`, `ComEtapasPrueba` y `ComServiciosPrueba` en el sitio de Información y Operación. Sufijo y sitio van como parámetros del flujo |
| Escritura en SharePoint | Con la conexión de SharePoint del dueño del flujo y la acción «Enviar una solicitud HTTP a SharePoint» (conector estándar). Por eso «Creado por» y «Modificado por» de SharePoint muestran al dueño: la persona real se escribe en `RegistradoPorOid`, `RegistradoPorCorreo` y `RegistradoPorNombre` de cada elemento y en la lista Movimientos |
| Codificación | Cuerpos en JSON UTF-8. Fechas sin hora como `AAAA-MM-DD`; fechas con hora en ISO 8601 con zona (`2026-11-30T16:20:00Z`). Montos en unidades completas de su moneda (35000, no 35). Búsquedas y personas con su identificador numérico de SharePoint |
| Encabezados de toda respuesta | `Content-Type: application/json; charset=utf-8` y `Cache-Control: no-store`. `Access-Control-Allow-Origin` lo pone la plataforma, siempre `*` (sustituye el que ponga el flujo) |
| CORS | Comprobado: la solicitud previa `OPTIONS` responde 204 y el POST 200 desde una página en otro origen (Edge, 30 de noviembre de 2026). El origen no se puede restringir: la protección no es el origen sino el token de Entra ID con la audiencia exacta y la lista de personas de cada flujo. El front no usa cookies ni `credentials: "include"`, así que `*` no expone sesiones del navegador |
| Tiempo | El flujo responde en menos de 2 minutos; el front corta la espera a los 60 segundos y nunca repite una escritura por su cuenta. Si la persona vuelve a confirmar el mismo formulario, manda la misma `claveEnvio` (sección 3) |
| Clasificación de los datos | Cada lista y columna tiene su clase en `esquema/listas.json` («clasificacion»): `personal` (Contactos y la identidad de quien registra), `comercial confidencial` (Cuentas, Oportunidades, Actividades y Contratos), `bitácora` (Movimientos) y `catálogo` (etapas y servicios). La clase decide quién descarga qué (`clasificacion_de_datos.descargas`) y la revisan los flujos RC_Guardar (catálogos) y RC_RegistrarDescarga (requisitos R06 y R21 de la matriz de controles) |
| Parámetros de personas | `CorreosAdministra` (personas del rol Administra) y `CorreosRegistraAdministra` (Registra y Administra). Son listas de correos en minúsculas; el flujo compara el correo de la identidad (sección 2) con ellas. Se actualizan junto con los usuarios permitidos del disparador |
| Versión del front (`VersionApp`) | Desde la versión 1.4, el cuerpo de **toda** solicitud del front a RC_Consultar, RC_ConsultarContactos, RC_Guardar y RC_RegistrarDescarga lleva `"versionApp": "<versión de src/version.js>"` (por ejemplo `"1.0.0"`; corregido en la versión 1.5: la clave del cuerpo es `versionApp`, la columna de Movimientos es `VersionApp`; si falta, el flujo escribe «sin versión»), para el registro de eventos de minería de procesos (AGENTS.md, «Minería de procesos en todos los sistemas»; catálogo `Comercial/Analisis/Herramientas/Registro_eventos/catalogo_actividades_comercial.json`, campo `VersionApp` de Movimientos). El flujo la copia a cada evento que escribe; el código de actividad lo escribe el flujo, nunca el front. Los esquemas de los disparadores no deben rechazar propiedades adicionales (sin `additionalProperties: false`) |
| Forma de los errores | `{"ok": false, "codigo": "<código>", "mensaje": "<texto para la persona, en español>", "detalle": { … }}`. El front muestra `mensaje` tal cual (como texto, nunca como HTML). En los cuatro flujos con solicitud HTTP, un cuerpo que no es JSON o no cumple el esquema del disparador responde 400 `jsonInvalido` (con la validación de esquema del disparador activada en su configuración) |
| Errores que sólo contesta la API, en cualquiera de sus rutas | 413 `cuerpoGrande`: la solicitud pasa de 1 megabyte. 503 `sinServicio`, con `Retry-After: 30`: la base no responde, o no se pudo comprobar la sesión con Microsoft (la sesión no venció). 503 `ocupado`, con `Retry-After: 5`: la solicitud pasó de 30 segundos en la base, o esperó más de 10 a que terminara otra. Sólo `ocupado` deja movimiento (COM-R90, «Error»). El front repite solo la lectura que recibe un 503, siempre que no se le pida esperar más de 10 segundos; un guardado nunca lo repite por su cuenta |
| Flujo apagado | La plataforma responde `{"error": {"code": "WorkflowTriggerIsNotEnabled", …}}`, en inglés. El front dice que el sistema está cerrado por un cambio. Fuente: [Troubleshoot Power Apps flow integration issues](https://learn.microsoft.com/troubleshoot/power-platform/power-apps/connections/best-practices-when-updating-a-flow) |

## 2. Cómo obtiene el flujo la identidad de quien llama

El flujo necesita `oid`, correo y nombre de quien llamó para escribir `RegistradoPor*` y Movimientos. Nunca se toma del cuerpo de la solicitud (lo controla el navegador).

| Opción | Cómo | Estado |
| --- | --- | --- |
| A | Leer el encabezado `Authorization` en las salidas del disparador y decodificar el token | Descartada: Power Automate rechaza `IncludeAuthorizationHeadersInOutputs` y el encabezado no llega a las salidas |
| B (en uso) | La plataforma agrega `x-ms-user-id` (oid), `x-ms-user-email` y `x-ms-tenant-id` a las salidas del disparador. Un llamador que manda esos encabezados falsos no los impone: la plataforma los sobrescribe (comprobado). `x-ms-user-name` sí lo puede poner el llamador y no se usa: el nombre sale de la lista de personas del flujo | Comprobada el 30 de noviembre de 2026 |
| C (respaldo) | Un flujo de escritura por persona autorizada | No hace falta |

Expresiones de la opción B:

```text
Oid     = triggerOutputs()?['headers']?['x-ms-user-id']
Correo  = toLower(triggerOutputs()?['headers']?['x-ms-user-email'])
Nombre  = el de la persona con ese oid en Parametros.Permitidos
```

Si `Oid` sale vacío, el flujo responde 500 con `codigo` = `sinIdentidad` y no escribe nada; si el oid no está en `Parametros.Permitidos`, 403 `noAutorizado`.

## 3. RC_Guardar

Escribe un alta o una actualización en una de las cinco listas de datos, o en uno de los dos catálogos cuando quien llama es del rol Administra, y deja el movimiento.

| Tema | Valor |
| --- | --- |
| Usuarios permitidos | Personas del rol Registra y del rol Administra (sus correos en el disparador) |
| Listas permitidas | `Cuentas`, `Contactos`, `Oportunidades`, `Actividades`, `Contratos` para Registra y Administra; `CatalogoEtapas` y `CatalogoServicios` sólo si el correo de quien llama está en `CorreosAdministra` (si no: 403 `sinPermisoCatalogo`, sin escribir nada). Cualquier otra lista: 400 `listaNoPermitida` |
| Columnas permitidas | Las del esquema de esa lista (`esquema/listas.json`) excepto `RegistradoPorOid`, `RegistradoPorCorreo`, `RegistradoPorNombre`, `FechaEntradaEtapa`, `IdLegado` y `CompletarDatos`, que escribe el flujo o la migración. Una columna desconocida o reservada: 400 `columnaNoPermitida` |

Cuerpo de la solicitud:

```json
{
  "lista": "Oportunidades",
  "accion": "actualizar",
  "id": 46,
  "etag": "3",
  "campos": { "Etapa": "Propuesta enviada", "HonorarioEsperado": 30000, "TipoIngreso": "Mensual recurrente", "FechaEsperadaCierre": "2027-02-26", "CuentaId": 12, "ResponsableId": 11 },
  "claveEnvio": "3f0c1d7e-5a1b-4c7e-9a52-0d6f1b2c3d4e"
}
```

Esquema JSON del cuerpo (para el disparador):

```json
{
  "type": "object",
  "required": ["lista", "accion", "campos"],
  "properties": {
    "lista": { "type": "string", "enum": ["Cuentas", "Contactos", "Oportunidades", "Actividades", "Contratos", "CatalogoEtapas", "CatalogoServicios"] },
    "accion": { "type": "string", "enum": ["crear", "actualizar"] },
    "id": { "type": ["integer", "null"] },
    "etag": { "type": ["string", "null"] },
    "campos": { "type": "object" },
    "claveEnvio": { "type": ["string", "null"] }
  }
}
```

| Campo | Regla |
| --- | --- |
| `campos` | Nombres internos del esquema. Búsquedas y personas con el sufijo `Id` y el número (`CuentaId`, `ContactoPrincipalId`, `ServicioId`, `OportunidadId`, `ContactoId`, `OportunidadOrigenId`, `ResponsableId`, `ResponsableCuentaId`), como los pide la interfaz REST de SharePoint. `null` borra el valor |
| `id` y `etag` | Obligatorios para `actualizar`; `etag` es el texto que devolvió RC_Consultar (la versión interna `owshiddenversion` del elemento). El flujo escribe con `IF-MATCH: "<etag>"` |
| `claveEnvio` | Opcional, desde la versión 1.6. Un UUID que el front crea cuando la persona llega a la revisión del formulario y que conserva mientras sea el mismo formulario, también después de un error. La misma clave nunca se guarda dos veces: con los mismos datos y la misma persona se responde lo que ya se guardó, sin otro registro ni otro movimiento, aunque los dos envíos lleguen a la vez; con otros datos o de otra persona, 409 `envioRepetido`. Un envío rechazado no gasta la clave. Sin clave se guarda como en la versión 1.5. La API la cumple con una llave única en la base; los flujos de Power Automate no la revisan, y ahí volver a confirmar después de una respuesta perdida todavía puede guardar dos veces |

Qué hace el flujo, en orden:

1. Identidad de quien llama (sección 2).
2. Revisa lista, acción y columnas; si falta `id` o `etag` al actualizar: 400 `faltaVersion`. Si la lista es un catálogo y el correo no está en `CorreosAdministra`: 403 `sinPermisoCatalogo`.
3. Al actualizar: lee el elemento (para calcular «antes» y saber si cambió la etapa).
4. Agrega `RegistradoPorOid`, `RegistradoPorCorreo` y `RegistradoPorNombre` (los catálogos no tienen esas columnas: quién cambió queda sólo en Movimientos); en Oportunidades, `FechaEntradaEtapa` = hoy al crear o cuando cambia la etapa.
5. Escribe con «Enviar una solicitud HTTP a SharePoint»: alta `POST _api/web/lists/getbytitle('<lista>')/items`; actualización `POST …/items(<id>)` con `X-HTTP-Method: MERGE` e `IF-MATCH: "<etag>"`. Encabezados `Accept: application/json;odata=nometadata` y `Content-Type: application/json;odata=nometadata`.
6. Si SharePoint responde 412: 409 `conflicto`. Si responde 400 (columna obligatoria vacía, opción inválida o validación de la lista, que es la que hace cumplir los criterios de salida por etapa): 400 `validacion` con el mensaje de SharePoint.
7. Lee la versión resultante (`OData__UIVersionString` y `owshiddenversion`).
8. Crea el movimiento en `Movimientos`: `Title` = `<Lista>-<Id>-<Versión>`, `ListaElemento` (incluye `CatalogoEtapas` y `CatalogoServicios` desde la versión 2.1 del esquema), `IdElemento`, `Accion` (`Crear` o `Actualizar`), `VersionResultante`, `RealizadoPor*`, `FechaMovimiento` = ahora, `CamposCambiados` = `{"campo": {"antes": …, "despues": …}}` (en un alta, sólo `despues`).
9. Responde.

Respuestas:

| Código | Cuándo | Cuerpo |
| --- | --- | --- |
| 200 | Escrito y con su movimiento | `{"ok": true, "id": 46, "version": "4.0", "etag": "4", "movimiento": "Oportunidades-46-4.0", "mensaje": "Se guardó la oportunidad 46, versión 4.0."}` (el front arma su acuse con `id`, `version` y `movimiento`; no depende del texto de `mensaje`) |
| 200 | Con la API, desde la versión 1.7: los datos ya eran ésos, aunque los mande otra persona. No crea versión ni movimiento, y la etiqueta sigue sirviendo | La misma forma, con la versión que ya estaba: `{"ok": true, "id": 46, "version": "4.0", "etag": "4", "movimiento": "Oportunidades-46-4.0", "mensaje": "No había cambios que guardar: la oportunidad 46 sigue en la versión 4.0."}`. La página no llega a pedirlo: sin cambios no ofrece confirmar |
| 400 | `listaNoPermitida`, `accionNoValida`, `columnaNoPermitida`, `faltaVersion`, `claveEnvioNoValida` (no es un UUID) o `validacion` (también una fecha que no es `AAAA-MM-DD`) | `{"ok": false, "codigo": "validacion", "mensaje": "Faltan los datos que exige la etapa: …"}`. SharePoint sólo devuelve «List data validation failed» (y el conector lo entrega como 502): el flujo responde 400 con el mensaje de la validación que está en el esquema |
| 404 | `noEncontrado`: actualizar un identificador que no existe | Forma de error común |
| 401 | Sin token o token inválido; lo responde la plataforma (`DirectApiAuthorizationRequired`) | Cuerpo de la plataforma; el front pide volver a iniciar sesión |
| 403 | `noAutorizado`: la guardia del flujo no encuentra a la persona | Forma de error común; el front muestra el `mensaje` |
| 403 | `sinPermisoCatalogo`: un catálogo pedido por alguien que no es de Administra (lo responde el flujo) | `{"ok": false, "codigo": "sinPermisoCatalogo", "mensaje": "Los catálogos de etapas y servicios sólo los cambia quien administra el sistema."}` |
| 409 | `conflicto`: la versión cambió desde que se leyó | `{"ok": false, "codigo": "conflicto", "mensaje": "Alguien más modificó este elemento después de que lo abriste.", "detalle": {"versionVigente": "5.0", "etag": "5"}}` |
| 409 | `envioRepetido`: la `claveEnvio` ya guardó otros datos (la respuesta se perdió y la persona cambió algo antes de reintentar) | `{"ok": false, "codigo": "envioRepetido", "mensaje": "El intento anterior sí se guardó: es la cuenta 31, versión 1.0, con los datos de ese momento. Carga la versión vigente para hacer el cambio.", "detalle": {"id": 31, "version": "1.0"}}`. Si la clave es de otra persona, sin `detalle` |
| 500 | `sinIdentidad`, `bitacora` (se escribió el elemento pero no el movimiento: el flujo además avisa al administrador por correo) o `sharepoint` (error de SharePoint no previsto) | `{"ok": false, "codigo": "bitacora", "mensaje": "Se guardó OP-046 pero no su movimiento; el administrador ya fue avisado.", "detalle": {"id": 46}}` |

## 4. RC_Consultar

Devuelve las listas sin datos personales para el tablero. Así la página sólo necesita un token de Power Automate.

| Tema | Valor |
| --- | --- |
| Usuarios permitidos | Personas de los roles Registra, Consulta y Administra |
| Listas que devuelve | `Cuentas`, `Oportunidades`, `Actividades`, `Contratos`, `CatalogoEtapas` y `CatalogoServicios`. Nunca `Contactos` (va en RC_ConsultarContactos) ni `Movimientos` (no se expone a la interfaz; el administrador la consulta en SharePoint) |

Cuerpo de la solicitud y su esquema:

```json
{ "listas": ["Cuentas", "Oportunidades", "Actividades", "Contratos", "CatalogoEtapas", "CatalogoServicios"] }
```

```json
{
  "type": "object",
  "properties": {
    "listas": { "type": "array", "items": { "type": "string", "enum": ["Cuentas", "Oportunidades", "Actividades", "Contratos", "CatalogoEtapas", "CatalogoServicios"] } }
  }
}
```

`usuarios` trae siempre a todas las personas de `Parametros.Permitidos` con su identificador del sitio, además de las que aparecen en los elementos: el front sólo puede elegir responsables de esa lista (comprobado en RC_Consultar_Prueba el 1 de diciembre de 2026: con las listas vacías devuelve a las cuatro personas). Si `listas` falta, devuelve las seis. Cada consulta deja una línea resumida en Movimientos: `Title` = `Consulta-<AAAAMMDDhhmmss>-<oid corto>-<aleatorio>`, `ListaElemento` = `Varias`, `Accion` = `Consultar` y las listas leídas en `CamposCambiados` (requisito R18). Tarda de 6 a 25 segundos en prueba; el front espera hasta 60. Qué hace: identidad; por cada lista, `GET _api/web/lists/getbytitle('<lista>')/items?$top=5000&$select=…` siguiendo `odata.nextLink` hasta el final; las personas se expanden (`$expand=Responsable&$select=ResponsableId,Responsable/Title,Responsable/EMail`) para armar `usuarios`; las fechas sin hora se devuelven como `AAAA-MM-DD` en la zona del sitio (Ciudad de México); `etag` es `owshiddenversion` como texto y `version` es `OData__UIVersionString`.

Respuesta 200:

```json
{
  "ok": true,
  "leidoEn": "2026-11-30T16:20:00Z",
  "listas": {
    "Oportunidades": [
      { "id": 46, "version": "3.0", "etag": "3", "creado": "2026-11-02T15:00:00Z", "modificado": "2026-11-28T18:10:00Z",
        "campos": { "Title": "…", "CuentaId": 12, "ContactoPrincipalId": 7, "Etapa": "Propuesta enviada", "HonorarioEsperado": 30000, "FechaProximoPaso": "2026-12-10",
                    "ResponsableId": 11, "RegistradoPorOid": "…", "RegistradoPorNombre": "…" } }
    ]
  },
  "usuarios": [ { "id": 11, "nombre": "…", "correo": "…" } ]
}
```

Desde la versión 1.8, la API no manda `ContactoPrincipalId` (Oportunidades) ni `ContactoId` (Actividades) a quien no ve los contactos, es decir, al rol Consulta: la clave no viene, ni vacía. Los flujos la mandan a todos. La página funciona igual con las dos respuestas, porque a ese rol no le enseña el contacto en ninguna parte.

| Código | Cuándo | Cuerpo |
| --- | --- | --- |
| 400 | `listaNoPermitida` (por ejemplo, si piden `Contactos`) | Forma de error común |
| 401 o 403 | Plataforma (persona no permitida) | Cuerpo de la plataforma |
| 500 | Error de lectura en SharePoint | Forma de error común |

## 4 bis. RC_ConsultarContactos

Devuelve la lista Contactos (datos personales). La restricción la hace cumplir la plataforma en el disparador, no un parámetro del flujo (decisión del coordinador del 30 de noviembre de 2026).

| Tema | Valor |
| --- | --- |
| Usuarios permitidos | Sólo personas de Registra y Administra |
| Cuerpo | `{}` (sin propiedades) |

Respuesta 200: `{"ok": true, "leidoEn": "…", "listas": {"Contactos": [ … mismo formato que RC_Consultar … ]}}`. Errores: 401 o 403 de la plataforma (el front lo interpreta como «tu rol no ve los contactos» y sigue sin ellos) y 500 con la forma común.

## 5. RC_RegistrarDescarga

Deja constancia de cada descarga de registros (no recibe los datos descargados).

| Tema | Valor |
| --- | --- |
| Usuarios permitidos | Sólo Registra y Administra (decisión de Leonardo Ramírez del 30 de noviembre de 2026: las personas del rol Consulta sólo visualizan). A Consulta el flujo le responde 403 `noAutorizado` y la interfaz no le muestra los botones de descarga |
| Clasificación | La lista `Contactos` (clase `personal`) sólo la registra quien esté en `CorreosRegistraAdministra`; si no: 403 `sinPermisoDescarga`. `Movimientos` (bitácora) nunca se descarga desde el front. Comprobado el 1 de diciembre de 2026: Administra registra la descarga de Contactos. |

```json
{ "lista": "Oportunidades", "formato": "xlsx", "filas": 45, "filtros": { "etapa": "Negociación" }, "columnas": ["Identificador", "Cuenta", "Etapa"], "archivo": "Sistema_comercial_Oportunidades_2026-11-30_184210_v1.0.0.xlsx" }
```

```json
{
  "type": "object",
  "required": ["lista", "formato", "filas"],
  "properties": {
    "lista": { "type": "string", "enum": ["Cuentas", "Contactos", "Oportunidades", "Actividades", "Contratos"] },
    "formato": { "type": "string", "enum": ["xlsx", "csv"] },
    "filas": { "type": "integer", "minimum": 0 },
    "filtros": { "type": "object" },
    "columnas": { "type": "array", "items": { "type": "string" } },
    "archivo": { "type": "string" }
  }
}
```

Qué hace: identidad; crea en Movimientos `Title` = `Descarga-<AAAAMMDDhhmmss>-<primeros 8 caracteres del oid>`, `ListaElemento` = la lista, `IdElemento` = 0, `Accion` = `Descargar`, `RealizadoPor*`, `FechaMovimiento` y `CamposCambiados` = `{"formato", "filas", "filtros", "columnas", "archivo"}`. El nombre del archivo lleva la fecha y la hora de la descarga y la versión del sistema; el archivo lleva además la marca de origen (persona, fecha y hora, filtros, leyenda «Copia no controlada» y el `movimiento` que devuelve este flujo), que arma el front (requisito R13). `filtros` lleva los que estaban puestos, como se leen en la pantalla; con el de responsable va su nombre y además `responsableId`, el identificador de la persona, porque el nombre puede cambiar.

| Código | Cuerpo |
| --- | --- |
| 200 | `{"ok": true, "movimiento": "Descarga-20261130162000-1a2b3c4d", "mensaje": "Descarga registrada."}` |
| 400 | Forma de error común (`listaNoPermitida`, `formatoNoValido`, `filasNoValidas`) |
| 401 o 403 | Plataforma |
| 403 | `sinPermisoDescarga` (forma de error común): clase de datos que el rol no descarga |
| 500 | Forma de error común |

El front descarga el archivo sólo después de recibir 200; si el registro falla, no descarga y muestra el mensaje.

## 5 bis. Lectura con fecha (sólo la API)

Los flujos de Power Automate no guardan historia que se pueda consultar, así que esto sólo lo cumple la API. La página enseña «Ver otro día» sólo cuando sus datos vienen de ella, y sólo al administrador del sistema (rol Administra). Reglas comunes de los tres sistemas: `plataforma/tiempo/CONTRATO.md`.

| Tema | Regla |
| --- | --- |
| Fecha | `al`, opcional: un día (`"2026-10-15"`, al cierre de ese día en la Ciudad de México) o una hora con zona (`"2026-10-15T18:30:00Z"`, con lo que pasó en ese instante). Va en el cuerpo de `POST /api/v1/consultar` y `POST /api/v1/consultar-contactos`, y como parámetro en `GET /api/v1/catalogos`, `/personas` y `/listas/{lista}/{id}/versiones` |
| Sin `al` | La respuesta de siempre, sin una clave más |
| Con `al` | La misma forma, con los registros, los catálogos y las personas como estaban. Cada registro agrega `version_utc`, la hora en que empezó la versión leída, y la respuesta agrega `"tiempo": {"al", "hasta_utc", "completa_desde", "valor_de_hoy"}`. `valor_de_hoy` va vacío: en Comercial todo lo que se lee tiene historia |
| Días con cambios | `GET /api/v1/tiempo/dias` → `{"primer_dia", "completa_desde", "hoy", "dias": [{"dia", "cambios", "personas"}]}`. Cuenta altas, cambios y bajas de las cinco listas y de los dos catálogos; no cuenta consultas, descargas, rechazos ni la sincronización de personas |
| Pasos | `GET /api/v1/tiempo/pasos?de=&a=&tipo=&id=` → `{"de", "a", "pasos": [{"tipo", "id", "cuando_utc", "quien", "actividad", "actividad_nombre", "evento", "campos": [{"campo", "nombre", "antes", "despues"}]}]}`, lo que pasó después de `de` y hasta `a`, del más antiguo al más reciente. Todos los parámetros son opcionales; sin fechas da toda la historia. `tipo` es `Cuenta`, `Contacto`, `Oportunidad`, `Actividad`, `Contrato`, `Etapa` o `Servicio`. Los datos que son una referencia (cuenta, responsable, servicio) van con su identificador, como en la consulta. El alta va con `campos` vacío |
| Quién | El de la persona del evento escrito en la misma transacción. Un registro que llegó con la carga de datos va con `quien` nulo y «Registro cargado al sistema»: no se atribuye a quien lo editó en el sistema anterior |
| Permisos | Sólo Administra. A los demás roles, los días, los pasos, las versiones de un registro (traigan o no `al`) y cualquier otra lectura con `al` les responden 403 `noAutorizado`, «Ver otro día es sólo para el administrador del sistema.», aunque la fecha no valga; lo demás, sin `al`, con los permisos de siempre. Si algún día se abre a un rol que no ve los contactos, tampoco los verá aquí ni que cambiaron: no cuentan en los días, no salen en los pasos y `tipo=Contacto` responde 403 |
| Fechas que no se admiten | 422 `fechaNoValida`, `fechaFutura` y `fueraDeHistoria` (el mensaje dice cuál es el primer día). La página muestra `mensaje` tal cual |
| Escrituras | `guardar` y `registrar-descarga` no aceptan `al`: 422 `soloLectura`, sin escribir nada |
| Bitácora | Cada lectura queda como consulta (COM-D41), con `al` en el detalle; los pasos llevan además `de`. Cada rechazo por permiso, como COM-R90. No hay códigos nuevos |

## 6. RC_Alertas (programado)

| Tema | Valor |
| --- | --- |
| Disparador | «Periodicidad», todos los días hábiles a las 7:00, zona «(UTC-06:00) Ciudad de México» |
| Destinatarios | Parámetro `CorreosAlertas`. Diseño: las personas de Registra y Consulta. Vigente desde el 1 de diciembre de 2026: sólo Leonardo Ramírez, hasta que él ordene activarlas para todos (generador de flujos, `rc_alertas`) |
| Lee | Oportunidades, Contratos, Cuentas, CatalogoEtapas (no escribe nada) |
| Envío | «Enviar un correo electrónico (V2)» de Office 365 Outlook (estándar); opcional, mensaje en Teams |

Contenido, con las mismas reglas del front (`src/modelo.js`):

| Sección | Regla |
| --- | --- |
| Próximos pasos vencidos | Oportunidades en etapa abierta (catálogo `EsAbierta`) con `FechaProximoPaso` anterior a hoy, agrupadas por responsable, con días de atraso |
| Renovaciones | Contratos en «Vigente» o «En renovación» cuyo vencimiento cae exactamente en 90, 60 o 30 días, y la lista de todos los que vencen en 90 días o menos |
| Resumen diario | Ingreso recurrente mensual (contratos activos «Mensual recurrente»), cartera anualizada, oportunidades abiertas y pipeline ponderado, en miles de dólares |

Sin solicitud HTTP: no aplica CORS ni identidad. Si una lectura falla, el correo del día dice qué sección no se pudo calcular.

## 7. RC_Exportar (programado)

| Tema | Valor |
| --- | --- |
| Disparador | «Periodicidad», todos los días a las 6:00, Ciudad de México |
| Salida | Biblioteca propia `ComExportaciones<sufijo>` (en prueba `ComExportacionesPrueba`), con herencia rota y sólo Propietarios: carpeta `Datos` (Cuentas, Oportunidades, Actividades, Contratos y catálogos), `Restringido` (Contactos), `Bitacora` (Movimientos) y `Latidos` (constancia diaria de RC_Exportar y RC_Alertas). Un CSV por lista con «Crear tabla CSV» y «Crear archivo»: `Comercial_<lista>_<AAAA-MM-DD>.csv`; el flujo comprueba que cada archivo existe y que sus filas son las de la lista, y avisa por correo al administrador si algo falta |
| Uso | Respaldo diario y fuente del asistente de prospección |

## 8. Historial

| Versión | Fecha | Cambio |
| --- | --- | --- |
| 1 | 30 de noviembre de 2026 | Primera versión |
| 1.1 | 30 de noviembre de 2026 | Contactos en un flujo aparte (RC_ConsultarContactos) en lugar del parámetro `CorreosConContactos`; Movimientos fuera de la interfaz; URL de los flujos generados desde el archivo del ingeniero |
| 1.2 | 30 de noviembre de 2026 | Con lo comprobado en los flujos de prueba: identidad por la opción B (encabezados `x-ms-user-id` y `x-ms-user-email` de la plataforma); `Access-Control-Allow-Origin: *` de la plataforma, solicitud previa 204, protección por token y lista de personas; guardia de cada flujo con 403 `noAutorizado` y 401 de la plataforma sin token; validación de lista como 400 con el mensaje del esquema; 404 `noEncontrado` (antes 400 `noExiste`); `filasNoValidas`; línea `Consultar` con lista `Varias` en Movimientos; exportaciones en la biblioteca `ComExportaciones<sufijo>`; texto de `mensaje` de éxito. Además, por la matriz de controles del libro de auditoría operativa: los catálogos de etapas y servicios se cambian por RC_Guardar sólo con el rol Administra (parámetro `CorreosAdministra`, 403 `sinPermisoCatalogo`) y quedan en Movimientos (requisito R21); clasificación de datos y 403 `sinPermisoDescarga` en RC_RegistrarDescarga (requisito R06); `archivo` en el cuerpo de la descarga (requisito R13); códigos `noExiste` (400) y `sharepoint` (500) de RC_Guardar y `jsonInvalido` (400, común) documentados (lo encontró la prueba de concordancia del requisito R19); `Contactos` agregada a la enumeración de RC_RegistrarDescarga, que el front ya usaba |

| 1.3 | 1 de diciembre de 2026 | RC_RegistrarDescarga sólo para Registra y Administra (Consulta sólo visualiza; 403 `noAutorizado`); `usuarios` completo y descarga de Contactos comprobados en los flujos de prueba; el CSV lleva los títulos en la primera línea y la marca de origen en la última |

| 1.4 | 1 de diciembre de 2026 | `VersionApp` en el cuerpo de cada solicitud del front (minería de procesos); los flujos la copian al evento y escriben el código de actividad del catálogo; configuración de producción generada desde `urls_produccion.json` cuando el ingeniero de flujos lo entregue |

| 1.5 | 1 de diciembre de 2026 | Con los flujos versión 2 y producción: clave `versionApp` en el cuerpo (la 1.4 decía `VersionApp`); columna `CompletarDatos` (sí o no) en las cinco listas de datos, que sólo pone la migración, exime la validación de la lista y las obligatorias que la migración no trae, y que toda escritura del front deja en No (reservada: el front no la manda); obligatorias que ya no exige SharePoint y sí RC_Guardar (País, Tipo de cuenta y Responsable de la cuenta; Responsable de la oportunidad y de la actividad; Cuenta de la actividad; Tipo de ingreso y Responsable del contrato), con 400 `validacion` y su mensaje; respuesta 200 de RC_Guardar con `codigoActividad` y `completarDatos`; campos de minería de Movimientos (ClaveEvento, IdCaso, TipoCaso, CodigoActividad, Actividad, FechaHora, FechaSuceso, UsuarioCorreo, Resultado, Motivo, EtapaAnterior, EtapaNueva, ObjetosRelacionados, VersionApp, VersionFlujo, Origen e IdEjecucion), que el front no muestra; RC_ConsultarMovimientos (sólo el administrador) devuelve `{movimientos: [{id, fields}], total, listas}` para el exportador de minería; URL de producción en `urls_produccion.json` |

| 1.6 | 21 de diciembre de 2026 | `claveEnvio` opcional en RC_Guardar: una confirmación no se guarda dos veces; 400 `claveEnvioNoValida` y 409 `envioRepetido`. La cumplen la API y la demostración; los flujos de Power Automate la reciben y no la usan. El 23 de diciembre de 2026 se agregaron los errores 413 y 503 de la API (sección 1) |

| 1.7 | 22 de diciembre de 2026 | Lectura con fecha (sección 5 bis): `al` en las consultas, días con cambios y pasos entre dos fechas; 422 `fechaNoValida`, `fechaFutura`, `fueraDeHistoria` y `soloLectura`. Guardar sin cambiar nada no crea versión ni movimiento (sección 3). Sólo la cumple la API. El 23 de diciembre de 2026, las versiones de un registro quedaron sólo para Administra también sin fecha: enseñan cómo estuvo y quién lo cambió. La página no las pide |

| 1.8 | 25 de diciembre de 2026 | La API no le manda a Consulta de qué contacto es cada oportunidad y cada actividad (sección 4). Sólo la cumple la API |

## 9. Lo que queda por probar en la prueba de concepto

| Punto | Cómo se prueba |
| --- | --- |
| Alcance de MSAL para la audiencia de Power Automate en el registro de la aplicación | Pedir el token desde la página y revisar `aud` en la consola de MSAL (sin publicar el token). Sigue por probar: no hay registro de la aplicación |
| Solicitud previa CORS del disparador | Comprobado: 204 y POST 200 desde otro origen |
| Identidad de quien llama | Comprobado: opción B |
| Mensaje de la validación de lista | Comprobado: el flujo responde 400 con el mensaje del esquema |
| Conflicto de versión | Comprobado: 409 antes de escribir; la rama del 412 de SharePoint no se pudo provocar desde el flujo |
| «Usuarios específicos de mi inquilino» con una cuenta que no es la del dueño | Por probar con la cuenta de una persona de Registra o Consulta; mientras tanto la guardia del flujo hace cumplir la lista |
| Descargas de Contactos | Comprobado el 1 de diciembre de 2026 (prueba del front contra los flujos reales, caso FR12) |
| `usuarios` con todas las personas permitidas | Comprobado el 1 de diciembre de 2026 |
