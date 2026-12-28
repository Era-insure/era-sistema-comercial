# Cómo usa el front los flujos

Versión 1.8 · 25 de diciembre de 2026 · Elaboró: Leonardo Ramírez

Complemento de `CONTRATO.md` (versión 1.8) para quien construye o prueba los flujos: qué llama el front, cuándo y qué hace con cada respuesta. Las definiciones de los flujos no están en este repositorio; las escribe el ingeniero de flujos en su carpeta.

## Dónde está cada cosa

| Pieza | Archivo |
| --- | --- |
| Cliente de los flujos (token, corte por tiempo, reintentos de lectura, traducción de campos) | `src/flujos.js` |
| Flujos simulados con las mismas reglas (para la demostración y las pruebas) | `src/simulado/flujos.js` |
| URL de los flujos por ambiente | `config/flujos.prueba.js` y `config/flujos.produccion.js`, generados con `herramientas/configurar_flujos.py` |
| Pruebas del contrato | `pruebas/unitarias/flujos.test.js` y `pruebas/unitarias/controles.test.js` (concordancia, requisito R19) |

## Llamadas

| Momento | Flujo | Cuerpo que manda el front | Qué hace con la respuesta |
| --- | --- | --- | --- |
| Al abrir y con «Actualizar» | RC_Consultar | `{"listas": [las seis]}` | Calcula todo con `src/modelo.js`. Si falla por red o 429, 502, 503 o 504, reintenta a los 2 y a los 5 segundos, o cuando diga `Retry-After` si no pasa de 10; después muestra «Volver a intentar» |
| Al abrir, sólo Registra y Administra | RC_ConsultarContactos | `{}` | Con 401 o 403 sigue sin contactos (la persona no los ve). Cada consulta deja su línea «Consultar» en Movimientos |
| «Confirmar y guardar» | RC_Guardar | `{lista, accion, id, etag, campos, claveEnvio}` con búsquedas y personas como `<Campo>Id` | 200: acuse y recarga. 400: muestra `mensaje`. 401: pide volver a iniciar sesión. 403 (`noAutorizado` de la guardia del flujo o `sinPermisoCatalogo`): «Acceso denegado» con el `mensaje`. 404 `noEncontrado`: muestra el `mensaje`. 409: ofrece «Cargar la versión vigente». Nunca reintenta una escritura por su cuenta; mientras espera, los botones dicen «Guardando…» y no se pueden pulsar, y si la persona vuelve a confirmar manda la misma `claveEnvio` |
| Antes de cada descarga (sólo Registra y Administra) | RC_RegistrarDescarga | `{lista, formato, filas, filtros, columnas, archivo}` | Sólo con 200 genera el archivo, con la marca de origen y el `movimiento` devuelto |

Toda llamada lleva además `versionApp` con la versión de `src/version.js` (contratos 1.4 y 1.5, minería de procesos); el flujo la guarda en la columna `VersionApp` de Movimientos y escribe el código de actividad: el front no escribe códigos ni muestra los campos de minería.

«Completar datos»: los registros que la migración cargó incompletos llegan con `CompletarDatos` en Sí. El front muestra la insignia «Completar datos», un filtro en Registros y un contador en el Tablero para quien registra; al editar uno de ellos exige lo que pide la etapa y las obligatorias, y RC_Guardar lo deja en No al guardar.

## Reglas que el front da por hechas

| Regla | Por qué importa |
| --- | --- |
| `etag` es el número de versión interno (`owshiddenversion`) como texto | El front lo devuelve tal cual al actualizar; el flujo escribe con `IF-MATCH` |
| Fechas sin hora como `AAAA-MM-DD` | El formulario y los filtros comparan días sin zona horaria |
| `mensaje` en español y para la persona | Se muestra como texto, sin cambiarlo |
| La plataforma responde `Access-Control-Allow-Origin: *` y la solicitud previa con 204 (comprobado) | El front no manda cookies ni usa `credentials: "include"`; la protección es el token y la lista de personas de cada flujo |
| El cuerpo nunca trae la identidad | El flujo la toma del token; un cuerpo con `RegistradoPor*` se rechaza con 400 `columnaNoPermitida` |

## Cómo probar un flujo real contra el front

| Paso | Acción |
| --- | --- |
| 1 | Con el archivo `urls_prueba.json` del ingeniero de flujos, correr `python -X utf8 -I herramientas/configurar_flujos.py --revisar` |
| 2 | Sin errores, correr el mismo comando sin `--revisar` para escribir `config/flujos.prueba.js` |
| 3 | En el equipo, sin registro de la aplicación: `python -X utf8 pruebas/flujos_reales/prueba_front_flujos_reales.py --salida <carpeta>` (token de Azure CLI inyectado sólo en una copia temporal servida en 127.0.0.1). Con el registro de la aplicación: publicar con el ambiente `prueba` y abrir la página con una cuenta de cada rol |
| 4 | Recorrer los casos de la sección 9 del contrato y anotar el resultado en el informe de pruebas |

## Qué ve la persona ante cada respuesta

| Respuesta del flujo | Qué muestra la página | Qué puede hacer la persona |
| --- | --- | --- |
| 200 de RC_Guardar | Acuse con identificador, lista, operación, versión, movimiento en la bitácora, fecha y hora y quién guardó | «Ver la ficha» o registrar otro del mismo tipo |
| 400 `validacion` | El `mensaje` del flujo en un recuadro que la página lleva a la vista; los datos capturados se conservan | Completar lo que pide la etapa y volver a revisar |
| 401 | «La sesión venció o falta el token de acceso: vuelve a iniciar sesión.» | Iniciar sesión otra vez; nada se reintenta solo |
| 403 `noAutorizado` o `sinPermisoCatalogo` | El `mensaje` del flujo | Pedir el acceso al administrador del sistema |
| 409 `conflicto` | «Alguien más modificó este elemento después de que lo abriste.» y el botón «Seguir con la versión vigente» | Seguir: lo que escribió queda encima de la versión vigente y el campo dice qué puso la otra persona |
| 409 `envioRepetido` | «Ya se había guardado.» con el registro y la versión que quedaron, y el botón «Seguir con la versión vigente» | Seguir y hacer ahí el cambio |
| 500 `bitacora` | Lo mismo que con un guardado: el acuse, o la pantalla a la que tocaba regresar, con «OP-046 quedó guardado, pero sin su movimiento en el historial. El administrador ya fue avisado; no hay que repetirlo.» El registro ya está: los flujos no reconocen la clave de envío y mandarlo otra vez haría otro | Seguir con su trabajo |
| 500 `sharepoint` u otra falla sin explicación | «No se guardó: el sistema no respondió. Lo que escribiste sigue aquí; vuelve a intentarlo.» | Volver a guardar |
| `WorkflowTriggerIsNotEnabled` de la plataforma (el flujo está apagado) | «El sistema está cerrado por un cambio. El administrador te avisa cuándo se abre y en qué dirección.» | Esperar el aviso |
| Sin respuesta en 60 segundos | Aviso de que el flujo no respondió y de revisar en Registros si el registro quedó | Revisar en Registros antes de volver a guardar |
| Rechazo de RC_RegistrarDescarga | «No se descargó…» con el motivo; no se genera ningún archivo | Pedir el acceso o descargar otra lista |

## Diferencias entre el contrato y los flujos de prueba

Ninguna vigente al 1 de diciembre de 2026. Las dos que se vieron el 30 de noviembre quedaron corregidas en los flujos y comprobadas desde el front: RC_Consultar_Prueba devuelve en `usuarios` a las cuatro personas permitidas aunque las listas estén vacías, y RC_RegistrarDescarga_Prueba registra la descarga de Contactos de Administra (caso FR12). Por la decisión del 30 de noviembre de 2026, RC_RegistrarDescarga_Prueba sólo acepta a Registra y Administra; Consulta recibe 403 y la página no le muestra las descargas.

## Producción

`config/flujos.produccion.js` se genera con `python -X utf8 -I herramientas/configurar_flujos.py --ambiente produccion`, que lee `Flujos_Power_Automate_v1/urls_produccion.json` cuando el ingeniero de flujos lo entrega. Desde el 1 de diciembre de 2026 el archivo existe y `config/flujos.produccion.js` tiene los cuatro URL de producción. La prueba contra producción es de sólo lectura: `pruebas/flujos_reales/prueba_produccion_lectura.py` bloquea cualquier llamada a RC_Guardar y RC_RegistrarDescarga.
