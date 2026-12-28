# Progreso de la construcción del sistema comercial web

Elaboró: Leonardo Ramírez · Inicio: 30 de noviembre de 2026 · Especificación: diseño técnico del sistema comercial web, versión 1 (secciones 3 a 10), esquema de 8 listas y auditoría del director de diseño sobre el front versión 2.

Una etapa se marca terminada sólo cuando sus archivos están escritos y probados.

| Etapa | Contenido | Estado | Evidencia |
| --- | --- | --- | --- |
| 1 | Estructura, configuración por ambiente, esquema sin nombres de personas, logo y README inicial | Terminada (15:14; `config/config.js` guardado a las 15:13:52 y probado enseguida) | `config/` carga en Node; demo sin pendientes, prueba con 3 valores por llenar; esquema con 8 listas y 77 columnas, sin nombres de personas |
| 2 | `src/modelo.js` y `src/formulas.js`: estados de validación, ponderado, semáforo, permisos y criterios de salida, con pruebas unitarias en Node | Terminada (15:18; pruebas corridas tras guardar los archivos de prueba a las 15:18:39) | `npm test`: 17 de 17, entre ellas las 512 combinaciones de etapa y campos contra la fórmula del esquema y el ciclo completo de validación |
| 3 | Servidor simulado en memoria (misma matriz de permisos y misma validación de lista del esquema) y datos sintéticos | Terminada (15:23) | `npm test`: 24 de 24; el servidor responde 403 «accessDenied» a Consulta en Contactos, a Valida al editar, a Registra al validar y a todos al editar o borrar la bitácora; 400 con el mensaje de la validación de lista; 412 con etiqueta vieja; versiones; paginación de 25; lotes de 20; 429 con Retry-After |
| 4 | `src/auth.js` (MSAL 5, PKCE, redirección, `sessionStorage`) y `src/graph.js` (paginación, reintentos sólo en lecturas, `If-Match`, lotes de 20, versiones) | Terminada (15:27) | `npm test`: 37 de 37. Lecturas con 3 reintentos (2, 5 y 10 segundos) y Retry-After; 403 y 404 sin reintento; corte por tiempo límite; escrituras de un intento aunque haya 429; If-Match obligatorio y 412 detectado; lotes de 20, 20 y 5; `src/datos.js` lee las 9 listas contra el servidor simulado; MSAL configurado con página puente absoluta, `sessionStorage`, sin secreto y caída a redirección |
| 5 | Vistas de consulta reutilizando el front versión 2, con los obligatorios de la segunda y la tercera auditoría (conteo del Embudo sin «Sin monto», Detalle con indicio de columnas, Tablero con aviso y encabezados alineados, pasos del reporte a lo ancho, objetivos de 32 píxeles, regiones desplazables con nombre, total del embudo del reporte) | Terminada (15:44) | Recorrido de humo con Edge sin ventana: 5 roles por todas sus vistas, cero errores de consola; capturas revisadas de Resumen, Tablero, Detalle, Reporte, Registro y Validación. La política de seguridad de contenido bloqueó la evaluación de texto de Playwright: se prueba con esperas por selector, sin desactivarla |
| 6 | Captura por rol con formularios generados desde el esquema | Sustituida por la etapa 14 (escritura por flujos y formulario con dependencias) | `src/vistas/registro.js` de la primera arquitectura |
| 7 | Bandeja de validación con cambios desde la última versión validada | Retirada: el usuario decidió que no hay validación ni aprobación | Se quita en la etapa 14 |
| 8 | `herramientas/aprovisionar_listas.py` y `herramientas/migrar_excel.py` en modo simulado | Terminada (15:50) | Aprovisionamiento simulado: 34 operaciones de Graph y 50 de SharePoint, fórmula de validación traducida a nombres visibles, candado de producción probado sin conexión. Migración simulada: 7 de 7 comprobaciones (52 filas, 48 cuentas, 9 contratos, 43 abiertas, 235 mil dólares al mes); 63 pendientes antes de cargar; resultado con datos personales sólo en la carpeta temporal. `pruebas/buscar_datos_reales.py`: cero hallazgos en el repositorio y la carpeta de pruebas, y detecta las cuatro categorías sembradas |
| 9 | Pruebas de punta a punta con Playwright en modo demostración | Primera corrida sobre la primera arquitectura: 179 de 188 (15:58 a 16:03); se rehace en la etapa 16 | Fallas: conteo de un caso de conflicto mal planteado, página puente con script antes del cuerpo, botón de orden de 25 píxeles, reporte en dos hojas, desbordes e importes fuera de pantalla a 390 píxeles |
| 10 | Documentación final: README, SECURITY, flujos de GitHub Actions e informe de pruebas | Terminada en la etapa 17 (23:16) | Ver la etapa 17 |

## Cambios de arquitectura del 30 de noviembre de 2026 (por indicación del usuario, transmitida por el coordinador)

1. Las escrituras dejan de ir por Graph: cada formulario envía su JSON a un flujo de Power Automate con disparador HTTP y autenticación de Entra ID, y el flujo escribe en SharePoint.
2. No hay validación ni aprobación: se retiran la bandeja, la lista Validaciones y el rol Valida. Roles: Registra (captura y consulta), Consulta (tablero y alertas) y Administra. La lista Movimientos registra cada escritura y cada descarga.
3. Un flujo genérico de escritura (RC_Guardar), uno de lectura (RC_Consultar) para que el front sólo necesite token de Power Automate, uno para registrar descargas, y los programados de alertas y exportación.
4. Interfaz sobre un repositorio de código abierto: Tabler, ApexCharts y SheetJS desde el registro de npm, con barra lateral plegable, tablero general con gráficas, formulario con dependencias y registros con descargas; controles del libro «The Operational Auditing Handbook».

| Etapa | Contenido | Estado | Evidencia |
| --- | --- | --- | --- |
| 11 | Esquema versión 2 (sin Validaciones, con Movimientos y columnas de identidad) y `herramientas/aprovisionar_listas.py` con sufijo configurable, simulado por omisión e idempotente | Terminada (16:12); avisado al coordinador para revisión antes de correr | Simulación: 8 listas, 101 columnas con títulos, 34 operaciones de Graph y 9 de SharePoint; candados de producción, sitio y permisos probados sin conexión |
| 12 | Bibliotecas de interfaz desde npm (`npm pack` con límite de 120 segundos, integridad contra `npm view`), copiadas a `vendor/` con su SHA-384 | Terminada (17:47) | Tabler 1.7.5, ApexCharts 4.7.0 y SheetJS 0.18.5: integridad del paquete igual a la del registro en los tres. ApexCharts 8.8.2 se descartó porque desde la 5.1.0 su licencia es dual (gratuita sólo bajo 2 millones de dólares de ingresos) y la 5.0.0 es ambigua; la 4.7.0 es MIT sin ambigüedad. Una consulta de npm se colgó (proceso detenido, sin restos). Huellas en `vendor/huellas.json` |
| 13 | `src/flujos.js` (token de Power Automate y POST sin reintentos a ciegas) y simulador de flujos con las mismas reglas (usuarios por flujo, listas permitidas, 200, 400, 403, 409) | Terminada (18:29) | Contrato `flujos/CONTRATO.md` versión 1.1. `npm test`: 27 de 27, entre ellas 5 de flujos (403 de la plataforma para Consulta y sin rol, 400 por criterios de salida, lista, columna y acción no permitidas, 409 con etiqueta vieja, identidad del token en RegistradoPor y Movimientos, descarga registrada, escrituras de un intento y lecturas con dos reintentos, URL con firma rechazado) |
| 14 | Interfaz nueva: barra lateral plegable; Tablero general con gráficas y filtros; Oportunidades; Cuentas; Actividades; Renovaciones y alertas; Nuevo registro con dependencias; Registros y descargas; Reporte para Dirección | Terminada (18:29); se prueba a fondo en la etapa 16 | Recorrido de humo con Registra y Consulta por todas sus vistas: 7 gráficas, cero errores de consola; capturas revisadas en claro, oscuro y 390 píxeles. Ajustes tras revisarlas: primer campo marcado en rojo sin tocarlo, etiquetas encimadas en la concentración, meses abreviados en las renovaciones y cabecera fija demasiado alta en el teléfono |
| 15 | Carpeta `flujos/` con el contrato y la guía de uso desde el front (las definiciones de los flujos las escribe el ingeniero de Power Platform en su carpeta); tabla de controles del libro de auditoría operativa en el README | Terminada (23:16) | `flujos/CONTRATO.md` 1.2; `flujos/USO_DESDE_EL_FRONT.md` con lo que ve la persona ante cada respuesta y las dos diferencias vigentes con los flujos de prueba; README con los 45 controles (24 probados, 4 hechos en los flujos de prueba, todos con su prueba; ninguno «probado» sin prueba, revisado con un script) y la lista de lo que falta para publicar |
| 16 | Pruebas unitarias y de punta a punta con la arquitectura nueva | Terminada (23:14) | Unitarias 37 de 37; demostración 143 de 143 (23:02 a 23:05); contra los flujos reales 24 de 24 (23:05 a 23:14); huellas sin diferencias; cero datos reales |
| 17 | Documentación final, informe de pruebas y nota de sesión | Terminada (23:16), salvo la nota de sesión en `Memoria/Sesiones/`, que queda para el coordinador porque esta sesión sólo escribe en el repositorio y en la carpeta de pruebas | `Informe_pruebas_sistema_comercial_web_v1_2026-11-30.md` en la carpeta de pruebas; este archivo |

## Cierre del 30 de noviembre de 2026 (segundo constructor, desde las 22:39)

| Hora | Avance | Evidencia |
| --- | --- | --- |
| 22:39 | Lectura del estado: contrato 1.2, `src/flujos.js`, `config/flujos.prueba.js` (los cuatro URL iguales a `urls_prueba.json`; `herramientas/configurar_flujos.py --revisar` sin errores), README con los 45 controles, guía de uso de los flujos y prueba contra los flujos reales de las 19:42 (18 de 18) | `flujos/CONTRATO.md`, `flujos/USO_DESDE_EL_FRONT.md` |
| 22:42 | Punta a punta en demostración repetida con el simulador alineado: 134 de 134 (las dos fallas de las 19:46, J07 y N02, quedaron corregidas por el constructor anterior en la prueba) | `resultados.json` de la carpeta de pruebas |
| 22:43 | Flujos reales consultados de nuevo: RC_Consultar_Prueba sigue devolviendo `usuarios` vacío con las listas vacías (diferencia ya anotada en el contrato, sección 4); no se cambia nada en Microsoft 365 | Consulta directa con el token de Azure CLI, sin imprimirlo |
| 22:47 | Prueba ampliada: bloque T (texto visible de cada barra, sector y total de las siete gráficas contra la cuenta independiente, y ningún nombre de eje cortado) y bloque U (sin abreviaturas propias en textos, nombres accesibles, títulos y ejemplos, con control negativo que sí detecta seis abreviaturas sembradas). Corrección: los nombres largos de los ejes salían cortados con puntos suspensivos («Despacho Legal Puerto Nu...»); ahora van en dos renglones y la ventana emergente muestra el nombre completo. Corrida de control: 142 de 142 | `src/vistas/tablero.js`; `pruebas/e2e/prueba_e2e.py` |
| 22:57 | Contra los flujos reales con la prueba ampliada (semilla de un contrato recurrente y de una oportunidad con monto; FR17 a FR21: texto visible de las seis cifras contra la cuenta en Python con RC_Consultar directo, texto de las gráficas, objetivos de 32 píxeles, abreviaturas y 390 píxeles): 23 de 24. La falla FR18 fue un defecto real del front que la demostración no veía: el embudo dibujaba «0» sobre las etapas vacías. Corregido junto con el eje de conteo con decimales (0.2, 0.4…) y «1 de 1 oportunidades». Limpieza: cero elementos PRUEBA-SINT; la bitácora se conserva | `pruebas/flujos_reales/prueba_front_flujos_reales.py` |
| 22:57 | Pulido visual con la rúbrica del director: etiquetas de los sectores con contraste de 5 a 1 (texto oscuro sobre ámbar, turquesa y lila; verde y gris del semáforo más oscuros), el ámbar reservado al estado «Amarillo» (la serie «una sola vez» y su cifra pasan a azul pizarra), totales de la cartera legibles en oscuro, barras de 46 píxeles cuando el nombre va en dos renglones, renovaciones en barras horizontales a menos de 560 píxeles de ancho, cifras del Reporte alineadas a la derecha con su unidad, búsqueda de Registros sin texto cortado y a lo ancho en el teléfono, «ERA» en mayúsculas en el criterio de la etapa | `src/vistas/tablero.js`, `src/vistas/consulta.js`, `src/vistas/registro.js`, `src/app.js`, `ui/sistema.css` |
| 23:14 | Corridas finales: unitarias 37 de 37, demostración 143 de 143 con el libro (sin datos reales), flujos reales 24 de 24 con limpieza de 6 elementos PRUEBA-SINT. Capturas de corridas anteriores movidas a `capturas/previas/` | Carpeta de pruebas |
| 23:16 | Etapas 15 y 17: guía de uso de los flujos ampliada, README (controles C06, C10 y C22 con sus pruebas nuevas y lista de lo que falta para publicar) e informe de pruebas con la lectura propia de la rúbrica (ningún criterio debajo de 4.5; la auditoría independiente queda pendiente) | `flujos/USO_DESDE_EL_FRONT.md`, `README.md`, informe |

## Segunda vuelta: auditoría del director del sistema web (rechazado con 3.3 de 5), desde las 23:35

| Hora | Avance | Evidencia |
| --- | --- | --- |
| 23:35 | Lectura de la auditoría (`Auditoria_director_diseno_sistema_web_v1_2026-11-30.md`, defectos 1 a 14 y decisión 15: Consulta sólo visualiza). Copia de las pruebas de la primera versión en la carpeta de pruebas (`scripts_v1/`) antes de cambiarlas | Carpeta de pruebas |
| 23:47 | Correcciones en el código: pie de «Contratos activos» en dos renglones (1); expresión regular de «ERA» con los caracteres de control sustituidos por el límite de palabra (2); resumen de errores que se recalcula (3); estado vacío de Registros, mensaje de descarga que caduca con la búsqueda, la lista o los filtros, y descargas deshabilitadas sin registros (4); textos sin «flujo», «SharePoint», «RC_» ni «token» (5); botón por renglón en la tabla de datos de cada gráfica (6); cifras con borde neutro y gráficas en violeta y azul marino, sin turquesa y con el rojo sólo en el semáforo (7); foco al principio al cargar (8); reporte con nota condicionada, columnas de próximos pasos ajustadas, colores en la impresión y dos gráficas (9); cifras y totales sin decimales y un formato por columna (10); franja de demostración en una línea con el selector de persona (11); «Quitar filtros» sin opacidad (12); textos de 12 píxeles (13); CSV con títulos arriba y marca al final, hora de 24 horas (14); Consulta sin descargas en la interfaz, en el esquema 2.3 y en el flujo simulado (15). Pruebas unitarias 37 de 37 | `src/`, `ui/sistema.css`, `esquema/listas.json` 2.3 |
| 00:02 | Prueba de punta a punta versión 2 a medio ajustar cuando se cortó la sesión (iteración de las 23:57: 155 de 158). El equipo se suspendió; la corrida que quedó colgada se detuvo a las 07:14 junto con sus procesos | Bitácora de la iteración en la carpeta temporal |
| 07:33 | Prueba versión 2 en demostración: 176 de 176. Bloques nuevos: Y (cruce de todas las cifras repetidas entre vistas y sus paneles; sin «Total 399»), V (las siete gráficas por teclado), W y D14 (estados vacíos y resumen de errores), U02 (cero términos técnicos para Registra y Consulta), Z (colores, cifras sin decimales y un formato por columna, franja, contraste de «Quitar filtros», textos de 12 píxeles), J12 a J15 (reporte), A06 (foco inicial), G10 y G11 (Consulta sin descargas; mensaje que caduca), D03b (texto visible «ERA»). Controles negativos: la revisión de términos y la de textos chicos detectan lo sembrado | `pruebas/e2e/prueba_e2e.py` |
| 07:35 | Los flujos reales ya devuelven a las cuatro personas en `usuarios` y aceptan la descarga de Contactos de Administra (comprobado con llamada directa). Prueba contra los flujos reales versión 2: siembra un contacto inventado y descarga Contactos (FR12), marca de origen al final del CSV (FR11), cifras sin decimales (FR17) | `pruebas/flujos_reales/prueba_front_flujos_reales.py` |
| 07:47 | Contra los flujos reales, versión 2: 24 de 24 (07:39 a 07:47), con limpieza de los datos PRUEBA-SINT | `corrida_v2_2026-12-01/flujos_reales/` en la carpeta de pruebas |
| 07:50 | Demostración versión 2 con el libro: 177 de 177 (07:47 a 07:50); unitarias 37 de 37; huellas sin diferencias. Una corrida previa (07:38) encontró nombres de personas que esta vuelta había escrito en el esquema, el contrato y el README; se quitaron. Contrato 1.3, guía de uso y README actualizados (Consulta sólo visualiza; sin diferencias vigentes con los flujos de prueba) | `corrida_v2_2026-12-01/` |
| 07:51 | Informe de la segunda vuelta con cada defecto, su corrección y su prueba; el de la primera vuelta se conserva | `Informe_pruebas_sistema_comercial_web_v2_2026-12-01.md` |

## Tercera vuelta: segunda auditoría del director (rechazado con 4.33 de 5; Accesibilidad 3.8), desde las 08:08

| Hora | Avance | Evidencia |
| --- | --- | --- |
| 08:10 | Lectura de `Auditoria_director_diseno_sistema_web_v2_2026-12-01.md` (N1 a N12 y parciales 4, 5, 6, 10 y 15; decisión N11 del coordinador: Consulta sí imprime o guarda el reporte). Copia de las pruebas de la versión 2 en `scripts_v2/` y del código de la versión 2 fuera de OneDrive para comprobar que las pruebas nuevas fallan con los defectos | Carpeta de pruebas |
| 08:16 | Correcciones: N1 compuerta por rol en el enrutador (`render`): una vista no permitida, aunque se escriba en la dirección, muestra «Esta sección no está disponible para tu rol», no se pinta y se vacía; el rechazo 403 dice «Tu rol no permite guardar ni descargar»; N2 el foco vuelve al mismo control o renglón de la tabla de datos tras repintar, y «Quitar filtros» lo pasa al primer filtro; N3 la cifra principal del reporte usa el violeta claro del tema en oscuro y la etiqueta «Ver como» el texto principal; N4 una regla por tipo de cifra (cifras y sumas sin decimales; montos de un elemento o de una cuenta con un decimal fijo; porcentajes con un decimal fijo); N5 «Registros» sin promesa de descargas para Consulta; N6 razón de las descargas deshabilitadas; N7 subtítulo oculto en el teléfono; N8 dona mayor sin etiquetas en el anillo y porcentajes en la leyenda; N9 selector de persona a lo ancho en el teléfono; N10 «Descargar CSV (texto separado por comas)»; N12 resumen de cada actividad de demostración con su propio tipo | `src/`, `ui/sistema.css` |
| 08:25 | Prueba versión 3 en demostración: 193 de 193. Bloques nuevos: N1 (Consulta escribe `#vista=registro`), N2 (foco después de filtrar con el teclado y de «Quitar filtros»), N3 (contraste medido de todo el texto propio en claro y oscuro, Registra y Consulta), N4 (decimales por tipo en todas las vistas y porcentajes), N5, N6, N7, N8, N9, N10, N11 y N12. La sonda de contraste reproduce en la versión 2 los dos fallos del director (4.15 y 3.12) y pasa en la 3 | `pruebas/e2e/prueba_e2e.py` |
| 08:35 | La prueba versión 3 corrida sobre el código de la versión 2: 173 de 189, con fallas en N1, N2, N3, N4, N6, N7, N8, N9, N10, N12, T04 y R21-03 (las pruebas nuevas fallan con los defectos y pasan con la corrección). Se agregó además el pie de la tabla de Renovaciones separado por tipo de ingreso (sumaba mensualidades con pagos de una sola vez, como el «Total 399») | `corrida` temporal |
| 08:37 | Contrato 1.4: `VersionApp` (versión de `src/version.js`) en el cuerpo de las cuatro solicitudes del front, para el registro de eventos de minería de procesos; el código de actividad lo escribe el flujo. `herramientas/configurar_flujos.py --ambiente produccion` lee `Flujos_Power_Automate_v1/urls_produccion.json` cuando exista; hoy no existe y no escribe nada. Pruebas: unitaria (38 de 38), VA01 en demostración y FR22 contra los flujos reales | `src/flujos.js`, `flujos/CONTRATO.md` 1.4 |
| 08:48 | Flujos reales versión 3: 24 de 25; FR22 confirma que los cuatro flujos reales aceptan `VersionApp`. FR15 falló por un elemento PRUEBA-SINT ajeno creado a las 08:42 durante la corrida (no lo creó esta prueba); se borró con la herramienta de limpieza | `corrida_v3_2026-12-01/flujos_reales/` |
| 08:53 | Demostración versión 3: 194 de 195; la falla era de la prueba (leía el pie «244.0 al mes» como renglón); corregida a las 09:07 | `corrida_v3_2026-12-01/` |
| 09:24 | Corridas finales de la versión 3: demostración 195 de 195 (09:07 a 09:13), flujos reales 25 de 25 (09:13 a 09:24), unitarias 38 de 38, huellas sin diferencias, cero datos reales. Informe de la tercera vuelta; los anteriores se conservan | `Informe_pruebas_sistema_comercial_web_v3_2026-12-01.md`, `corrida_v3_2026-12-01/` |

## Cuarta vuelta: tercera auditoría del director (rechazado con 4.43 de 5; Accesibilidad 3.8), desde las 09:42

| Hora | Avance | Evidencia |
| --- | --- | --- |
| 09:43 | Lectura de `Auditoria_director_diseno_sistema_web_v3_2026-12-01.md` (N13 a N18). Copia de las pruebas de la versión 3 en `scripts_v3/` y del código de la versión 3 fuera de OneDrive | Carpeta de pruebas |
| 09:44 | Correcciones: N13 relleno con opacidad 1 en todas las gráficas; N14 la tabla de renovaciones del reporte lista hasta 10 contratos y, si hay más, dice «Y N contratos más en Renovaciones y alertas»; N15 franja del teléfono en dos renglones (aviso con «Más información» y selector; la etiqueta queda como nombre accesible); N16 foco en el contenido al llegar a «Sección no disponible»; N17 pies que repiten una cifra del Tablero sin decimales; N18 porcentajes con decimal sólo si no son enteros, salvo la dona de concentración (decimal fijo) | `src/`, `ui/sistema.css` |
| 09:58 | Medición nueva del contraste de todas las etiquetas dentro de las gráficas (texto SVG y leyendas) contra el color compuesto debajo de su centro, con cada gráfica traída a la vista: en la versión 3 encuentra el 3.75 a 1 del embudo y de la actividad en claro y 4.28 a 1 de vencidos en oscuro; en la versión 4, cero fallas en claro y oscuro | Sonda de la carpeta temporal |
| 10:12 | Pruebas versión 4: N13-01 (contraste de todas las etiquetas de las gráficas, ambos temas), N14-01 (renglones de renovaciones, próximos pasos y embudo del reporte contra sus cifras) y N14-02 (los mismos renglones en el PDF de una hoja), N15-01, N16-01, N17-01 y N18-01. Corridas sobre el código de la versión 3: 193 de 201, con fallas en N13, N14, N15, N17, N18 (porcentajes «5.0 %»), N4 (pie «244.0») y en los casos que cambian de formato; N16 se comprobó aparte (BODY en la versión 3, el contenido en la 4). Sobre el código nuevo: 200 de 201 a las 10:05 (la falla era de la prueba: contaba los porcentajes de la dona, que llevan decimal fijo por diseño) | `pruebas/e2e/prueba_e2e.py`, `scripts_v3/` |
| 10:17 | Demostración versión 4 con el libro: 202 de 202 (10:13 a 10:17); cero datos reales | `corrida_v4_2026-12-01/` |
| 10:47 | Flujos reales versión 4: 25 de 25 (10:36 a 10:47). Antes, dos intentos sin terminar: corte de conexión del servidor (10:18) y 500 de RC_Guardar_Prueba al alta desde la página (10:28), justo después de que los flujos se volvieran a desplegar (10:01); a las 10:35 la llamada directa con y sin `VersionApp` dio 200 con `codigoActividad` y la corrida siguiente pasó completa. Informe de la cuarta vuelta; huellas sin diferencias | `Informe_pruebas_sistema_comercial_web_v4_2026-12-01.md` |

## Pulido final: cuarta auditoría del director (aprobado con 4.57), desde las 11:10

| Hora | Avance | Evidencia |
| --- | --- | --- |
| 11:10 | Sólo los tres menores de `Auditoria_director_diseno_sistema_web_v4_2026-12-01.md`. Copia de las pruebas de la versión 4 en `scripts_v4/` y del código de la versión 4 fuera de OneDrive. N19: etiquetas de la gráfica de cartera sin decimales. N20: a 390 píxeles la franja dice «Datos inventados; nada se guarda.». N21: en Registros las celdas de monto vacías dicen «Sin monto» (o «En otra moneda»); en Contratos el conteo dice cuántos son activos y el estado del contrato que no suma lo dice («Terminado; no suma a la cartera») | `src/vistas/tablero.js`, `src/app.js`, `src/vistas/registros.js`, `ui/sistema.css` |
| 11:25 | Prueba versión 5 (N19-01, N20-01, N21-01, N21-02 y T03 ajustada): 205 de 205 sobre el código nuevo (11:11 a 11:18) y 200 de 205 sobre el de la versión 4 (fallan las cinco) | `pruebas/e2e/prueba_e2e.py` |
| 11:46 | Demostración versión 5 con el libro: 206 de 206 (11:26 a 11:38). Contra los flujos reales, dos intentos sin cerrar: a las 11:46, 13 de 16 (el botón «Nueva oportunidad» no respondió a tiempo) y a las 11:58, 24 de 25 (el navegador se cerró mientras esperaba el cierre por inactividad); se repite en la corrida de la versión 6 | `corrida_v5_2026-12-01/` |

## Producción y contrato 1.5 (flujos versión 2 del ingeniero), desde las 11:47

| Hora | Avance | Evidencia |
| --- | --- | --- |
| 11:47 | Lectura de `Flujos_Power_Automate_v1/Leeme.md` secciones 9 a 12 y `urls_produccion.json`. Hallazgo: los flujos leen la versión del front en `versionApp` (minúscula inicial) y el front de la versión 1.4 la mandaba como `VersionApp`, así que los eventos quedaban «sin versión»; se corrige en el contrato 1.5 | `generar_flujos_v2.py`, línea 156 |
| 11:57 | Contrato 1.5 y esquema 2.4: clave `versionApp`; columna `CompletarDatos` reservada en las cinco listas de datos (el simulador la deja en No en toda escritura, como RC_Guardar); obligatorias que ahora exige RC_Guardar marcadas en el esquema; campos de minería de Movimientos, que el front no muestra. Unitarias 38 de 38 | `flujos/CONTRATO.md`, `esquema/listas.json`, `src/flujos.js`, `src/simulado/` |
| 12:00 | Interfaz: contador «registros por completar» en el Tablero sólo para quien registra, con un botón por lista; filtro «Completar datos» en Registros e insignia junto al identificador; insignia y aviso en la ficha; aviso en el formulario al editar un registro marcado. Datos de demostración con algunos registros marcados | `src/vistas/`, `ui/sistema.css` |
| 12:02 | `config/flujos.produccion.js` generado con `herramientas/configurar_flujos.py --ambiente produccion` desde `urls_produccion.json` | `config/` |
| 12:06 | Prueba de sólo lectura contra producción (`pruebas/flujos_reales/prueba_produccion_lectura.py`): 9 de 9. Cifras de la página iguales a la cuenta hecha con RC_Consultar de producción (48 cuentas, 43 oportunidades abiertas, 9 contratos, 235 miles al mes); contador 56 (12 cuentas, 39 oportunidades, 4 contratos y 1 actividad), igual a la conciliación del ingeniero; RC_Guardar y RC_RegistrarDescarga bloqueados en el navegador y sin ningún intento; sin capturas ni nombres en los resultados | Carpeta temporal |
| 12:16 | Demostración con las pruebas versión 6 (CD01 a CD07 y VA01 con `versionApp`): 212 de 212 | `pruebas/e2e/prueba_e2e.py` |
| 12:49 | Regresión de la versión 6: flujos reales de prueba 26 de 26 (12:35 a 12:47; incluye FR22 con `versionApp` y FR23, que lee con RC_ConsultarMovimientos de prueba el evento del alta hecha desde la página: VersionApp 1.0.0 y COM-C01), producción sólo lectura 9 de 9 (12:48 a 12:49), unitarias 38 de 38. La corrida de demostración de las 12:18 pasó 209 casos y se cortó al cerrar el navegador (el controlador de Playwright perdió la conexión con el equipo muy cargado); se repite | `corrida_v6_2026-12-01/` |
| 13:27 | Segunda repetición de la demostración: 209 casos sin fallas hasta el bloque N; se cortó al reiniciarse Orca (13:31), sin resultados escritos | Bitácora temporal |

## Registro de Entra ID, modo local y publicación en la cuenta personal de GitHub, desde las 13:33

| Hora | Avance | Evidencia |
| --- | --- | --- |
| 13:34 | `config/config.prueba.js` y `config/config.produccion.js` con el registro de `Entra_ID_v1/registro_entra.json` (inquilino 08e983ed…, aplicación 352849c6…, una sola para prueba y producción) y el alcance `https://service.flow.microsoft.com//Flows.Read.Plans`; los roles salen de la notificación «roles» del token (Registra, Consulta y Administra). Unitarias 38 de 38 | `config/` |
| 13:40 | `herramientas/abrir_local.py`: sirve el repositorio en `http://127.0.0.1:8000/` con el ambiente de prueba entregado al navegador (sin tocar `config/ambiente.js`) para iniciar sesión real; se niega a compartir un puerto ocupado (hay otro servidor de la sesión de pruebas manuales en el 8000 desde las 12:12, que no se tocó). Prueba `pruebas/e2e/prueba_abrir_local.py` (en el puerto 8765): 4 de 4; MSAL pide la aplicación y el inquilino del registro, `Flows.Read.Plans`, PKCE y la URI de retorno exacta | `herramientas/`, `pruebas/e2e/` |
| 13:45 | `publicar.yml` con la variable del repositorio `SUBRUTA` (si falta, el nombre del repositorio), revisión de rutas absolutas y la URI de retorno a registrar en el resumen de la ejecución; README para la organización Era-insure de GitHub y sección «Abrir en el equipo con inicio de sesión real»; pruebas N02 y N03 ajustadas a la configuración ya llena | `.github/workflows/publicar.yml`, `README.md` |
| 14:05 | Regresión final de la versión 7: demostración con el libro 213 de 213 (13:43 a 13:52), sólo lectura contra producción 9 de 9 (14:02 a 14:05; un intento a las 13:52 se quedó al cerrar el navegador después de PR06), modo local 4 de 4. Informes de las versiones 6 y 7 | `corrida_v7_2026-12-01/`, `Informe_pruebas_sistema_comercial_web_v6_2026-12-01.md` y `_v7_` |

## Versión 1.4.0 (9 de diciembre de 2026)

Cambios C-03, C-04 y C-08 del documento «Cambios por la validación del Gerente Comercial» del 8 de diciembre de 2026, aprobados el mismo día. Sin publicar: sin commit ni etiqueta; queda probado en el disco para la revisión de Leonardo Ramírez.

| Hora | Avance | Evidencia |
| --- | --- | --- |
| 08:05 | Lectura de AGENTS.md, README, este archivo, el documento de cambios y las bitácoras del ingeniero y del tester. Línea base: unitarias 45 de 45 | `npm test` |
| 08:20 | C-03 en el modelo: último seguimiento (actividad de la oportunidad, actividad de la cuenta sin oportunidad, entrada a la etapa o alta), color sólo por días (umbrales en `tablero.semaforo`, 15 y 30 en los tres ambientes), motivo con días y tipo de seguimiento, leyendas en `reglasSemaforo`. El próximo paso vencido ya no pone rojo. C-04: grupo de cliente por la relación de la cuenta, pipeline por grupo, embudo por grupo, resumen del seguimiento. C-08: `avanceMeta` con la meta `tablero.metaAnualMilesDolares` = 1500 | `src/modelo.js`, `src/formato.js` (`diaLocal`), `config/` |
| 08:30 | Vistas: tablero con avance contra la meta, pipeline por tipo de cliente y resumen del seguimiento (cada número abre su detalle); semáforo con la probabilidad de la etapa en tarjetas y ficha; «Cambios de etapa recientes» en Renovaciones y alertas; reporte con franja de la meta, pipeline por tipo de cliente, embudo dividido por grupo y lectura separada; «Días sin seguimiento» en Registros | `src/vistas/`, `src/dom.js`, `ui/sistema.css` |
| 08:35 | Datos de demostración: cuatro actividades sólo con la cuenta, una oportunidad de un aliado y dos oportunidades en rojo, con valores fijos fuera del generador. Las pruebas que fijaban 45 oportunidades pasan a 46 (cambio a propósito) | `src/simulado/datos_sinteticos.js` |
| 08:40 | El reporte pasó a dos hojas A4: semáforo a la columna izquierda, meta en un renglón y cifra con su unidad en la hoja impresa, y próximos pasos del reporte de 10 a 7 (el resto sigue en Renovaciones y alertas). Una hoja | Humo con `page.pdf()` |
| 08:45 | Base de prueba: respaldo de la definición vigente del procedimiento de alertas en `C:/era_bk/comercial/2026-12-09_com_alertas_antes/` (con su huella SHA-256); sección «Cambios de etapa del último día hábil» (COM-O11 a COM-O18) y columna de conteo; prueba de programados 13 de 13 (3 casos nuevos), sin dejar datos | `Base_SQL_v1/com_programados_v1.sql`, `Base_SQL_v1/probar_programados_com.py` |
| 09:00 | Prueba de punta a punta: cuenta independiente con la regla nueva; bloques nuevos S01 a S05, G01 a G04, R01 a R05, M01 a M03, E01, J16 a J18 y K05 (32 capturas de lo nuevo). Fallan con el código de la 1.3.0 (5 de 42 en los bloques nuevos) y pasan con la 1.4.0. Dos defectos míos corregidos: atributo `data-grupo` repetido en el reporte (J09) y capturas durante el repintado | `pruebas/e2e/prueba_e2e.py` |
| 09:18 | Corridas finales: unitarias 50 de 50; punta a punta 241 de 241 (09:07 a 09:14); flujos reales de prueba 29 de 29 (FR24 y FR25 nuevos); huellas sin diferencias; datos reales 0 hallazgos sin el libro (con el libro: 6, los 3 de la 1.3.0 y los 3 comentarios de configuración con el nombre del Gerente Comercial que pide la especificación); minería de prueba 11 de 11 (269 eventos) | Carpeta temporal `C:/tmp_com14/` |

Expectativas que cambiaron a propósito: la cuenta independiente del semáforo de la prueba de punta a punta (C04, T02 e Y06 la usan) y la prueba unitaria del semáforo siguen la regla nueva; el tamaño de los datos de demostración (45 a 46 oportunidades) en tres pruebas unitarias.

Pendiente: revisión del director de diseño; confirmar con el Gerente Comercial la forma de ligar la probabilidad con el semáforo, la medida de la meta (la cartera anualizada ya supera 1,500 miles de dólares) y el año de la meta; regenerar el paquete de Dataptics con el procedimiento de alertas nuevo; publicar (etiqueta `v1.4.0`).
### Correcciones de la auditoría del director de la 1.4.0 (rechazada con 3.52 de 5), 9 de diciembre de 2026, desde las 09:35

Auditoría: `Comercial/Analisis/05_Pruebas/Prueba_sistema_comercial_web_v1_2026-11-30/Auditoria_director_v14_2026-12-09.md`. Se aplicaron B1, B2, M1 a M9 y m3 a m8; m1 (probabilidad en el encabezado de la columna) espera el visto bueno de Leonardo Ramírez y m2 se resolvió con M6. Qué mide la meta no cambió (asegurado = cartera anualizada; potencial = pipeline ponderado): queda en una sola definición (`DEFINICION_META` y `avanceMeta` en `src/modelo.js`).

| Defecto | Corrección | Prueba |
| --- | --- | --- |
| B1 | «Por encima de la meta» y «Faltante» se pulsan y abren su ficha de formación: meta de la configuración, asegurado y potencial enlazados a sus cifras, operación escrita, filtros y fecha de corte | B1 |
| B2 | El tablero dice «Datos leídos a las HH:MM del …» | B2 |
| M1 | Sin porcentaje combinado: sólo el de cada parte | M01, J18, unitaria de la meta |
| M2 | Titular de estado de 22 píxeles («La cartera asegurada cubre el 205.5 % de la meta de 2026» o «Faltan N miles de dólares…») y línea secundaria; el mismo texto en el reporte | M01, M03, J18 |
| M3 y m7 | Marca de la meta con su nombre «Meta: 1,500», contorno de 1 píxel de la superficie; la leyenda ya no usa la raya para el excedente | M04 |
| M4 y m8 | Gráfica de bala en tinta neutra con variables propias (`--meta-asegurado`, `--meta-potencial`, `--meta-pista`, `--meta-marca`); violeta y azul marino sólo para los grupos; colores con su contraste documentado | Contraste N3 y N13 |
| M5 | Leyenda del embudo del reporte con las abiertas de cada grupo y título «…, con las cerradas» | J17 |
| M6 | El resumen queda con «Actividades por tipo» y «Próximos pasos vencidos» junto a la meta; el pipeline por tipo pasa a la fila del embudo. R02 y R03 se retiraron a propósito | R06 |
| M7 | En el reporte, «Vencido» junto a la fecha de los pasos vencidos y la columna se llama «Seguimiento» | J19 |
| M8 | Tramos del embudo y unidades a 8.5 píxeles en la hoja impresa | J10 (una hoja) |
| M9 | Insignia «Verde · 12 días» («Rojo · sin fecha») con nombre accesible «Seguimiento en verde: 12 días sin seguimiento»; la ficha dice «Seguimiento:» y la probabilidad sólo en su renglón; en la tarjeta la probabilidad sigue aparte | S01, S03 |
| m3 | Encabezados «Abiertas» y «Ponderado»; la unidad en el subtítulo | G01 |
| m4 y m5 | Conteo en párrafo («8 oportunidades cambiaron de etapa… (1 es alta nueva)»); la etapa nueva en seminegrita y el título capturado en secundario | E01 |
| m6 | Ranura de 2 píxeles entre tramos; aliados en oscuro `#5A6172` (diferencia 17.0 con la pizarra, validador de dataviz). J14 lee ahora el tramo de clientes actuales | J14 |

Defectos propios encontrados al corregir: el texto para lector de pantalla de la insignia ampliaba la página a 390 píxeles dentro de la tabla desplazable del reporte (`.st{position:relative}`); el reporte volvió a dos hojas y se recuperó con la meta en un renglón, las notas a la derecha y más ancho para la lectura del pipeline. Ningún nombre de persona nuevo en el código.

Corridas finales (10:18 a 10:30): unitarias 50 de 50; punta a punta 244 de 244; flujos reales de prueba 29 de 29; huellas sin diferencias; datos reales sin el libro 0 hallazgos; minería de prueba 11 de 11 (327 eventos). La base no cambió en esta vuelta. Capturas y PDF en `C:/tmp_com14/v14_auditoria/`.

## Versión 1.4.1 (9 de diciembre de 2026)

Ajustes de presentación aprobados por Leonardo Ramírez («dale», 9 de diciembre de 2026) sobre la 1.4.0 publicada. La definición de la meta no cambia (asegurado = cartera anualizada; potencial = pipeline ponderado) hasta que Leonardo confirme si la meta de 1,500 miles de dólares es de negocio nuevo.

| Defecto | Corrección | Prueba |
| --- | --- | --- |
| m1 | La probabilidad sale de cada tarjeta del tablero por etapa y va una vez en el encabezado de la columna («5 % de probabilidad»); las columnas de etapas cerradas dicen «Etapa cerrada» y las abiertas sin probabilidad en el catálogo lo dicen | S03, J01 |
| n1 | Meta sin cubrir: titular «La cartera asegurada cubre el X % de la meta de 2026» y secundaria «Con el pipeline ponderado faltarían N miles de dólares para llegar a 1,500» | M03 |
| n2 y p1 | La meta y el pipeline por tipo de cliente ocupan el alto de su renglón; las notas de la meta van juntas en un bloque al pie, con 12 píxeles de separación | Auditoría del director |
| n3 | «Verde · hoy» cuando el seguimiento es del día; nombre accesible «Seguimiento en verde: seguimiento de hoy» | S01, S03 |
| n4 y p2 | El número del tramo del embudo del reporte se oculta sólo si el tramo mide menos de 14 píxeles, con una consulta de contenedor que se resuelve en pantalla y en la hoja impresa | J21 |
| n5 | «Seguimiento:» de la ficha con `aria-hidden`: el lector de pantalla no lo repite | Auditoría del director |
| p3 | Sin cartera asegurada con los filtros, el titular dice «No hay cartera asegurada con estos filtros…» en lugar de «cubre el 0 %» | Función `frases` de la prueba |
| p4 | En la hoja impresa la etiqueta «Meta: 1,500» queda 2 píxeles arriba de la marca | Auditoría del director |
| Limpieza | Se quitaron `semaforoConProbabilidad`, `.sem-prob` y `.tsem .prob`, sin uso | Unitarias |

Fuera de esta versión: n6 (el archivo de tokens es el de Power Apps de Vida y no tiene tema oscuro). Auditorías: `Comercial/Analisis/05_Pruebas/Prueba_sistema_comercial_web_v1_2026-11-30/Auditoria_director_v141_2026-12-09.md` (4.60, aprobada; p1 a p4 corregidos después).

## Versión 1.4.2 (22 de diciembre de 2026)

Pedido de Leonardo Ramírez: usar la misma liga del formulario (`validacion.html`) para una ronda nueva, sólo con esas preguntas y con capturas. El sistema no cambia; sólo cambia el formulario.

| Cambio | Detalle | Prueba |
| --- | --- | --- |
| Rondas | La página enseña sólo lo que el flujo entrega como ronda vigente: título, presentación, preguntas numeradas y capturas. Nada de eso vive en el repositorio | V02 a V05, V18 |
| Capturas | Imágenes PNG que llegan del flujo; otro contenido no se dibuja. En pantallas angostas se recorren de lado | V05, V15, V20, V21, V24 |
| Aviso de error tapado | Si el guardado fallaba, el aviso se borraba al instante y sólo se leía «sin guardar». Ahora se queda | V13 |
| Texto escrito mientras guarda | Se daba por guardado sin haberse enviado. Ahora queda pendiente para el siguiente envío | V12 |
| Barra fija | Ya no tapa la respuesta que recibe el foco | V22 |

Prueba nueva: `pruebas/e2e/prueba_formulario.py`, con el flujo simulado y datos inventados.

## Versión 1.5.0: mejoras de la auditoría y mapa de movimiento (21 de diciembre de 2026)

Pedido de Leonardo Ramírez: «mejora todo» e «itera hasta terminar todo». Especificación: `Comercial/Analisis/03_Arquitectura/Diseno_Comercial_movimiento_v1_2026-12-21.md`, en la carpeta del proyecto. Se construyeron las 21 mejoras (CM-01 a CM-21), los 33 usos de movimiento (MV-01 a MV-33) y las tres decisiones de Leonardo Ramírez del mismo día (P-01 a P-03). El estado y la prueba de cada identificador están en `backend/SOLICITUD_DE_CAMBIOS.md`.

Correcciones de la revisión de código (22 de diciembre de 2026). La página ya no guarda dos veces una confirmación: manda una clave de envío que la API reconoce al reintentar (contrato 1.6, migración 006 del backend). Además: la leyenda no apaga series, el centro de las dos donas usa el formato del sistema y responde al teclado, sin datos no hay hora de lectura y el foco no se pierde al registrar otro ni al cerrar el menú del teléfono. La versión sigue en 1.5.0. Cada punto, con su prueba y su resultado, está en `backend/SOLICITUD_DE_CAMBIOS.md`, «Qué se corrigió después de la revisión de código».

Correcciones de la segunda auditoría del director de diseño y de la prueba independiente (22 de diciembre de 2026). Lo escrito en «Nuevo registro» ya no se borra al cambiar el tema, «Actualizar» o ir a otra sección; si falla la lectura, los datos siguen a la vista con su hora; un monto o una fecha que no se entiende se marca en su campo; ni un doble clic ni la tecla Entrar repetida guardan sin ver la confirmación; una respuesta que llega tarde no cambia lo que la persona está viendo o escribiendo, sólo da su aviso, y el tablero dibuja primero las gráficas que se ven. Los cambios dentro de una sección funden sólo la zona que cambia (biblioteca de movimiento 1.2.0), así que los clics seguidos en los filtros cuentan todos. La versión sigue en 1.5.0. Los 36 puntos del director y los 20 defectos de la prueba, con su prueba y su resultado, están en `backend/SOLICITUD_DE_CAMBIOS.md`. Queda pendiente el botón «Atrás» del navegador, que espera a Leonardo.

Rediseño de las ocho pantallas (22 de diciembre de 2026, pedido del usuario al ver la página). El tablero se lee en orden: la meta, seis cifras en una sola franja y tres secciones (Oportunidades, Cartera y Seguimiento). Las gráficas llevan el número al final de la barra y ya no repiten ejes; las etapas cerradas van en el gris de «Cerrado» del semáforo; los filtros caben en una línea; los próximos pasos del tablero dicen «Vencido hace N días», y en pantallas anchas el encabezado y los filtros empiezan donde empieza el contenido. No hay movimiento nuevo ni cambian las cifras. Auditoría de diseño: aprobado con cambios, 4.4 de 5, con sus correcciones hechas. Tres pruebas cambiaron porque cambió el diseño: R06 (el resumen va en «Seguimiento»), CM-15 (la franja de filtros mide 61 píxeles, no 85) y MV-25 (las renovaciones se ven en filas a 1024 y en columnas desde 1366). El servidor de las pruebas conserva las conexiones (HTTP/1.1): antes abría una por archivo y Windows las agotaba (`ERR_NO_BUFFER_SPACE`).

Pendientes de la prueba final (22 de diciembre de 2026). Esta carpeta ya es la versión 1.5.0 final. Un doble clic en una descarga baja un solo archivo y deja un solo movimiento (D-27); las tablas por etapa dicen por qué sus renglones no suman el total cuando es por redondeo (D-31), y el aviso de algo que falló se queda hasta que se atiende, también con una ficha abierta. La versión sigue en 1.5.0.

## Versión 1.6.0 (23 de diciembre de 2026)

Pedidos de Leonardo Ramírez del mismo día, después de publicar la 1.5.0.

| Cambio | Detalle | Prueba |
| --- | --- | --- |
| Aviso antes de cambiar una etapa | Al guardar una etapa del catálogo con «Es abierta» sin marcar, el tablero dejó de contar sus oportunidades y nadie lo supo hasta verlo. Ahora la confirmación dice cuánto cambian las cifras | R21-05, R21-06 y unitaria de `efectoEtapa` |
| Reportar un problema | Panel al pie del menú que prepara un correo con lo escrito y los datos técnicos | R22-01 a R22-10 y `incidencia.test.js` |
| Manual de uso | Página del propio sitio, con capturas de la demostración | `prueba_manual.py` |
| Meta anual | Prueba y producción quedan sin meta, porque no está confirmado si es de negocio nuevo o de toda la cartera. La de la demostración es inventada | R23-01, R23-03 |
| Textos de prueba en la demostración | El texto con código de la prueba de seguridad sólo aparece con «?codigo=1» en la dirección | H01, R23-02 |
| Reintentos de lectura | Si el servidor no decía cuánto esperar, los reintentos salían de inmediato; ahora esperan 2 y 5 segundos, como estaba previsto. No afectaba los guardados | `incidencia.test.js` |

No cambian los flujos, las listas ni los permisos.

## Versión 1.7.0 (23 de diciembre de 2026)

Pedidos de Leonardo Ramírez del mismo día: manual por casos, con transiciones claras y los colores de la homologación de los sistemas, y lo mismo para el sistema, en demostración y en producción.

| Cambio | Detalle | Prueba |
| --- | --- | --- |
| Paleta homologada | Índigo, morado, lila y naranja en lugar del azul marino y el violeta anteriores. El naranja es la acción de la pantalla, una por pantalla; el amarillo del semáforo cambia para no confundirse con él | `paleta.test.js`, PAL-01, PAL-02, CM-09, CM-10, CM-14, CM-17, Z03, J14 |
| Transiciones con dirección | Vertical entre secciones, horizontal entre pasos y desde la derecha la ficha; primero sale lo anterior y después llega lo nuevo. La marca del menú viaja al renglón elegido | MV-01 a MV-33 |
| Reporte impreso | Desde el tema oscuro salían «Vencido» y las insignias en tonos claros sobre papel; ahora la hoja siempre sale clara. Y si se imprime mientras se pasa al reporte, ya no salen hojas en blanco | PAL-02, N14-03 |
| Manual por casos | 33 casos en 6 ramas; se llega respondiendo «¿Qué pasó?» | `prueba_manual.py` |
| «Activo» en los catálogos | Un servicio o un contacto que se desmarca deja de ofrecerse en registros nuevos; los que ya lo tenían lo conservan | R21-07 y unitaria de `elegibles` |
| Otra cuenta al renovar la sesión | Si al renovar entraba otra persona, lo que estaba por guardarse salía a su nombre. Ahora no se manda nada y la página se vuelve a cargar con la cuenta nueva | `auth.test.js` |

No cambian los flujos, las listas ni los permisos.

## Versión 1.7.1 (25 de diciembre de 2026)

| Cambio | Detalle | Prueba |
| --- | --- | --- |
| Un registro que queda sin su movimiento | Si el flujo guardaba el registro y fallaba el historial, la página decía «No se guardó»; al repetirlo quedaba dos veces. Ahora dice que ya quedó, qué le falta y que no hay que repetirlo | `prueba_sin_movimiento.py` y unitaria del cliente de flujos |

No cambian los flujos, las listas, los permisos ni el diseño.

## Versión 1.8.0: la máquina del tiempo y la API (23 de diciembre de 2026)

| Versión | Qué es | Dónde está |
| --- | --- | --- |
| 1.6.0 | Aviso al cambiar una etapa, «Reportar un problema» y manual | Publicada el 23 de diciembre de 2026 |
| 1.7.0 | Lo anterior con la paleta homologada, las transiciones con dirección y el manual por casos | Publicada el 24 de diciembre de 2026 |
| 1.8.0 | Lo anterior con la máquina del tiempo y la API propia | Va dentro de la 1.9.0 |

La página ya enseña la historia que guarda la base. «Ver otro día» lleva el tablero, las listas, el reporte y las fichas a cualquier día desde que hay datos. «Comparar» explica la diferencia entre dos fechas, cifra por cifra y registro por registro. Cada ficha trae sus cambios, con persona y hora. En otro día sólo se consulta. Todo esto existe sólo con la API: con los flujos de Power Automate no aparece. Y es sólo para el administrador del sistema (rol Administra), por lo que dijo Leonardo Ramírez al verlo el 23 de diciembre: los demás usan el sistema como si no existiera, y la API también se lo niega.

También cambió en hoy: una gráfica sin renglones dice por qué está vacía en lugar de dibujar una escala; en el teléfono los controles bajan a su renglón cuando el título no cabe; al cerrar una ficha el foco vuelve a su registro aunque la página se haya vuelto a pintar; con «Actualizar», la tabla de Registros y las etapas siguen donde estaban, y al cambiar de persona en la demostración o en el ambiente local no queda nada de lo que veía la anterior. El filtro «Responsable» guarda a la persona y no su nombre: si cambia de nombre sigue siendo ella, y la dirección acepta los dos. «Tipo de actividad» ya no dice «Todos los tipos» con un tipo puesto cuando su lista crece.

La cinta, la comparación y la historia son el módulo común `plataforma/tiempo` 2.1.8, copiado sin cambios. Los controles y la evidencia están en el repositorio interno, con la API.

## Versión 1.9.0: la casa común de ERA, el año por delante y capturar en menos pasos (24 de diciembre de 2026)

| Tema | Cómo queda | Cómo se comprueba |
| --- | --- | --- |
| Casa común | El menú con nombres, el encabezado, los filtros en un botón, la hoja, las fichas y los colores son los de `plataforma/diseno`, copiados sin cambios a `vendor/diseno`. La página ya no trae Tabler ni ApexCharts: las barras son botones con su valor escrito | M01, M04, PAL-01, CM-13 a CM-17, `verificar_huellas.py` |
| El año por delante | El tablero abre con los doce meses que siguen: hasta cuándo dura cada contrato y qué puede entrar. Cada mes abre lo suyo. Lo que no se puede dibujar se cuenta y se abre, y desde ahí se le pone el monto o la fecha | AN-01 a AN-12; `anioPorDelante` y `casiTodoEmpieza` en las unitarias |
| Sin meta | Es como está el sistema real: las dos cifras van en miles de dólares, sin raya ni naranja. Si casi todo va empezando, abajo va un cuadro por oportunidad | AN-03, AN-08 a AN-10, R23-01 |
| Para mover hoy | Lo vencido, lo de esta semana y lo que nadie ha seguido, una vez cada cosa y con su acción al lado; empieza por lo de la persona. A un lado, los contratos por renovar de todos, con el nombre de quien los tiene a su cargo si no es quien mira | MOV-01 a MOV-06 |
| Capturar | Tres columnas que caben a 1366 por 768, cuenta con buscador, nombre propuesto por el servicio y fechas a un clic. Cada intención pide sólo lo suyo | ALTA-01 a ALTA-11, BUS-01 a BUS-05, INT-01 a INT-09 |
| Actividad y siguiente paso | Se escriben juntos y se confirman una vez; son dos envíos con su clave | SEG-01 a SEG-10, K10 y K11 del recorrido |
| Completar | Lo marcado se recorre uno detrás de otro, con dos clics por cada uno. La marca sólo se quita cuando ya no falta nada, y el movimiento dice únicamente lo que cambió | COM-01 a COM-06, INT-09, K12 del recorrido |
| Renovaciones | Cada paso sale una sola vez y cada lista dice qué parte enseña | REN-01 a REN-04 |
| Conflicto de versión | Lo escrito se conserva encima de la versión vigente y el campo dice qué puso la otra persona | INT-07 |
| Avisos | Lo que contestó el sistema cuando la persona ya estaba en otra cosa se lee abajo, sin mover nada ni tapar el botón de guardar | Avisos 1 a 7 |
| Imprimir | Una hoja, también con una ficha abierta, desde otro día y mientras la cinta reproduce, que se detiene en el día que sale | N14-01 a N14-05, Z09, T163 y T164 del recorrido de la máquina del tiempo |

### El registro quedó y su movimiento no

| Tema | Detalle |
| --- | --- |
| Qué pasaba | Los flujos escriben el registro y después su movimiento. Si el segundo falla contestan 500 «bitacora» con el identificador (sección 3 del contrato). La página decía «No se guardó.» y, enseguida, «Se guardó OP-046 pero no su movimiento»; desde otra sección, sólo que no se guardó. Repetirlo hacía otro registro, porque los flujos no reconocen la clave de envío |
| Desde cuándo | Desde la 1.0.0 hasta la 1.7.0; lo corrigió la 1.7.1. Con la API no pasa: guarda las dos cosas o ninguna |
| Cómo queda | Es un guardado: la página sigue al acuse, o a lo que tocaba, y dice «OP-046 quedó guardado, pero sin su movimiento en el historial». Si eran dos guardados, el segundo se hace y el primero no se repite. `src/flujos.js` y `src/vistas/registro.js` |
| Cómo se comprueba | SEG-11 a SEG-15, en las cinco listas, al registrar y al editar, con uno y con dos guardados y desde otra sección; `prueba_sin_movimiento.py`, que es la misma prueba de la corrección a la 1.7.0; y una unitaria. El flujo simulado contesta igual que el real |

### Importes en otra moneda y datos que vinieron vacíos

| Tema | Detalle |
| --- | --- |
| Qué pasaba | La ficha de una oportunidad de 40,000 euros decía «40 miles de dólares», y un contrato en pesos salía bajo «miles de dólares» en Renovaciones y en el reporte. Los totales no lo sumaban, así que los renglones no daban el total. Un contrato que vino del libro sin tipo de ingreso decía «null, vigente» |
| Desde cuándo | Desde la 1.0.0 hasta la 1.7.1 |
| Cómo queda | «35 miles de pesos mexicanos», «Sin tipo de ingreso, vigente» y «Sin monto». Al capturar un contrato en otra moneda, la figura dice que no suma en dólares. No cambia ningún cálculo. `src/formato.js`, `src/vistas/fichas.js`, `consulta.js`, `hoy.js` y `anio.js` |
| Cómo se comprueba | MON-01 a MON-03, en el tablero, Renovaciones, las fichas, el formulario y el reporte impreso |

### Un próximo paso con fecha y sin texto

| Tema | Detalle |
| --- | --- |
| Qué pasaba | Algunas oportunidades vinieron del libro con la fecha de su próximo paso y sin decir cuál es. En «Alertas de hoy» salían como «» y el nombre del responsable, y en el reporte, con la celda vacía |
| Desde cuándo | Desde la 1.0.0 hasta la 1.7.1 |
| Cómo queda | «Sin próximo paso escrito» en el tablero, Renovaciones, la etapa, la ficha y el reporte. Quien registra tiene «Escribirlo» al lado: pide sólo el paso y su fecha, y al guardar regresa a la lista. `INTENCIONES.paso` en `src/captura.js`, `src/vistas/hoy.js`, `consulta.js`, `fichas.js` y `registro.js` |
| Cómo se comprueba | PASO-01 y PASO-02, con quien registra y con quien consulta |

### Revisión de diseño de la 1.9.0, punto por punto

| Punto | Cómo queda | Cómo se comprueba |
| --- | --- | --- |
| Para mover hoy, «De todos» | El responsable va debajo del próximo paso; ninguna columna se queda sin lugar, en las ocho secciones, con cada rol y de 1024 a 1440 | COL-01 |
| Reporte en oscuro | Cada tramo de las barras tiene su color en cada tema y su número se lee | REP-01 |
| Oportunidades, «Puede entrar» | Sólo lo dice lo que sigue abierto, así que es un solo total. No cambia ningún cálculo; en el reporte, «Honorario ponderado» sigue en todos los renglones | X02b, D-31 |
| Acuse | En una columna; primero lo que sigue, después la ficha y al final empezar otro | DIS-04, INT-05 |
| Un mes elegido | Las dos listas usan todo el ancho y la fecha no se parte | COL-01 |
| Una etapa elegida | Su renglón queda debajo del encabezado, con el principio de su lista a la vista; las demás barras se apagan y los totales, que son de todas, no se dibujan | DIS-06 |
| Renovaciones en el teléfono | Los cinco plazos en un renglón | DIS-07 |
| Ficha de una cifra | Se llama como lo que se pulsó y dice su nombre en el reporte; primero el total y la lista, y plegado, de dónde sale | DIS-08 |
| Nada cumple los filtros | La figura se queda, apagada, y lo dice; en las demás secciones, cuánto hay y cómo volver a verlo | AN-07e |
| Registros | La búsqueda y las descargas en un renglón desde 1281; el nombre completo y «Incompleto» debajo, con el mismo alto | DIS-10 |
| Confirmar | La hoja empieza debajo del encabezado y los datos caben | DIS-12 |
| Tarjetas por etapa | Sin una barra de desplazamiento por columna: las cinco primeras y las demás ahí mismo. Cada plazo dice de qué es | J02 a J04, S03 |
| Semáforo | Donde la insignia dice días, su nombre accesible y la leyenda dicen el color con su palabra | S01, S03 |
| Importes | Sin «.0» cuando son enteros; con uno, si lo tienen | formato en las unitarias |
| Nombres | El nombre arriba y, debajo, el identificador y lo que lo distingue, con comas | CM-02a, DIS-08b |
| Cuentas sin resultado, o con su filtro | Una salida para agregarla; sólo se cuenta lo filtrado | DIS-17, DIS-18 |
| Leyendo, sección no disponible | El título ya es el de la sección y la figura guarda su lugar; el menú no marca otra | DIS-22, DIS-23 |
| Reporte con un filtro | Como el tablero: dice lo filtrado y no lo compara con la meta, que es de toda ERA | DIS-25 |
| Si algo falla | «El sistema no respondió», qué hacer y que lo escrito sigue ahí | DIS-26, DIS-27 |

Clics y datos para lo de todos los días, medidos con el mismo guion en la 1.8.0 y en ésta, están en `docs/Clics_por_tarea.md`.

No cambian los flujos, las listas, los permisos, lo que se guarda ni los códigos de los eventos.

## Versión 1.10.0: la entrada nueva, lo que falta capturar según los filtros y dos defectos de seguridad corregidos (28 de diciembre de 2026)

| Tema | Cómo queda | Cómo se comprueba |
| --- | --- | --- |
| La entrada | Lo que se ve antes de iniciar sesión y mientras el sistema abre es la pieza que comparten los tres sistemas (`vendor/diseno/acceso.css` y `acceso.js`): el rayo de ERA completo, el nombre «Comercial» y el botón de Microsoft, con el contorno que dice qué toca hacer. Al abrir, el nombre y el logotipo viajan a su lugar en el menú. Se puede detener, se detiene sola al minuto y con «reducir movimiento» no se mueve. Los estados, los avisos y sus botones son los de antes | P-01, P-04 y P-04-b; N03-01 y sus anchos |
| «Faltan datos en…» | Contaba todo aunque hubiera filtros. Ahora cuenta lo que los cumple: el número del tablero, el de cada lista en Registros y los que van saliendo con «Completarlos» son los mismos, y los textos dicen «con estos filtros» | COM-07 a COM-09; `conFiltros` en las unitarias |
| De dónde toma su servidor | Los mismos archivos sirven en dos lugares. En GitHub Pages siguen con los flujos y SharePoint. Cuando la página sale de la API, `config/ambiente.js` lo arma ella y trae el registro de Microsoft Entra ID, el permiso y la dirección de la mesa de servicio; nada pasa por Power Automate | `config.test.js` |
| Lo que lee la persona con la API | El aviso de privacidad de los contactos dice que se guardan en la base de datos del sistema, y la pantalla de aprobación ya no habla de Power Automate. Con los flujos, los dos textos son los de antes | `config.test.js` |
| Si no hay servicio | Cuando el servidor pide esperar más de 10 segundos, la lectura no se repite sola: el aviso sale enseguida, con su botón. Antes la página se quedaba quieta lo que el servidor pidiera, dos veces | `flujos.test.js` |
| Con los flujos apagados | Si los flujos se apagan por un cambio, quien abra o guarde lee que el sistema está cerrado por un cambio, y no el texto en inglés de Power Automate | `flujos.test.js` |
| La sesión, si el equipo estuvo suspendido | Una tecla o un clic al despertar reiniciaban un plazo que ya se había cumplido, y la sesión se quedaba abierta. Ahora se cierra, o sale el aviso si todavía queda tiempo. Tampoco la deja abierta «Seguir trabajando», si el equipo se suspendió con el aviso a la vista. El defecto venía de la 1.9.0 | `inactividad.test.js`; R01-07 |
| La descarga en CSV | Un texto que empieza como fórmula, por ejemplo una cuenta llamada `=HYPERLINK(…)`, se escribe con un apóstrofo, y Excel no lo ejecuta al abrir el archivo. Los números negativos, las fechas y los teléfonos quedan igual. El defecto venía de la 1.9.0 | `modelo.test.js` |

No cambian los flujos, las listas, los permisos, lo que se guarda ni los códigos de los eventos.
