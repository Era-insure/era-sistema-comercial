# Sistema comercial de ERA · front web

Versión 1.10.0 · 28 de diciembre de 2026 · Elaboró: Leonardo Ramírez

| Versión | Qué es | Dónde está |
| --- | --- | --- |
| 1.6.0 | Aviso al cambiar una etapa, «Reportar un problema» y manual | Publicada el 23 de diciembre de 2026 |
| 1.7.0 | Lo anterior con la paleta homologada, las transiciones con dirección y el manual por casos | Publicada el 24 de diciembre de 2026 |
| 1.7.1 | Un registro que queda sin su movimiento cuenta como guardado | Publicada el 25 de diciembre de 2026 |
| 1.8.0 | Lo anterior con la máquina del tiempo y la API propia | No se publicó sola: va dentro de la 1.9.0. La máquina del tiempo sólo aparece con la API, que esta página todavía no usa |
| 1.9.0 | Lo anterior con la casa común de ERA, el año por delante, lo que hay que mover hoy y el formulario según lo que se va a hacer | Publicada el 25 de diciembre de 2026 |
| 1.10.0 | Lo anterior con la entrada que comparten los tres sistemas, «Faltan datos en…» según los filtros, la sesión que se cierra también cuando el equipo estuvo suspendido y el CSV sin fórmulas | Ésta |

El avance por versión está en `PROGRESO.md`.

### Historial

Versión 1.0.1, 1 de diciembre de 2026, 17:15: publicado en https://era-insure.github.io/era-sistema-comercial/ (ambiente de prueba) y con producción creada y cargada (listas «Com…» y flujos «RC_…», versión 2.2 de RC_Guardar, RC_Consultar y RC_ConsultarContactos). El párrafo siguiente describe el estado anterior a la publicación y se conserva como historial.

Desde la versión 1.2.0 (2 de diciembre de 2026) el ambiente de prueba ya no usa SharePoint: la página llama a los flujos `RC_…_SQL_Prueba` del entorno «Vida Prueba», que leen y escriben en Azure SQL de la base de conocimiento de Dataptics por procedimientos almacenados (decisión de Leonardo Ramírez del mismo día). La estructura de la base no se publica en este repositorio. Producción sigue en SharePoint hasta su migración.

Estado: probado en modo de demostración con datos inventados y, de punta a punta, contra los flujos reales del ambiente de prueba (listas «Com…Prueba» y flujos «RC_…_Prueba», que crearon el coordinador y el ingeniero de flujos) con un token de Azure CLI inyectado sólo en una copia local. Falta el registro de la aplicación en Microsoft Entra ID, sin el cual la página publicada no puede iniciar sesión; producción no existe. El avance por etapa está en `PROGRESO.md` y el informe de pruebas en la carpeta de pruebas del proyecto.

## Qué es

Página web estática (HTML, CSS y JavaScript sin servidor propio) para registrar y consultar la actividad comercial de ERA: cuentas, contactos, oportunidades, actividades y contratos. Los datos viven en listas de SharePoint; la página lee y escribe sólo por flujos de Power Automate con autenticación de Microsoft Entra ID. Reemplaza el libro de Excel del pipeline como lugar de captura.

## Arquitectura

| Capa | Qué hace | Dónde |
| --- | --- | --- |
| Página | Tablero, vistas de consulta, formulario con dependencias, registros y descargas, reporte para Dirección | `index.html`, `src/`, `ui/`, publicada en GitHub Pages |
| Inicio de sesión | MSAL Browser 5.30.0, código de autorización con PKCE, página puente `redirect.html`, caché en `sessionStorage`; pide sólo un token con audiencia `https://service.flow.microsoft.com/` | `src/auth.js` |
| Lectura y escritura | Flujos RC_Consultar, RC_ConsultarContactos, RC_Guardar y RC_RegistrarDescarga con disparador HTTP y «Usuarios específicos de mi inquilino»; RC_Alertas y RC_Exportar programados | Contrato en `flujos/CONTRATO.md` (versión 1.6) y uso en `flujos/USO_DESDE_EL_FRONT.md` |
| Datos | Ocho listas «Com…» (sufijo `Prueba` en el ambiente de prueba) con validación de columna y de lista, versiones y permisos de sólo lectura para las personas | `esquema/listas.json` (versión 2.4) y `herramientas/aprovisionar_listas.py` |
| Cálculo | Una sola definición de cada cifra: anualizado, ponderado, semáforo de seguimiento, grupos de cliente, meta, cartera, concentración, renovaciones y actividad | `src/modelo.js` |

## Estructura del repositorio

| Carpeta o archivo | Contenido |
| --- | --- |
| `index.html`, `redirect.html` | Página y página puente de inicio de sesión, con política de seguridad de contenido e integridad de subrecursos |
| `manual.html`, `manual/` | Manual de uso, con capturas de la demostración. Se abre desde el pie del menú |
| `config/` | Ambiente publicado (`ambiente.js`, en el repositorio siempre `demo`) y configuración de demostración, prueba y producción. Cuando la página sale de la API, ese archivo lo arma ella (`comercial/backend/app/pagina.py`) con el registro de Microsoft Entra ID y la dirección de la mesa de servicio |
| `esquema/listas.json` | Listas, columnas, validaciones, permisos, roles, flujos y clasificación de datos |
| `src/` | Código del front; `src/simulado/` tiene SharePoint y los flujos simulados para la demostración |
| `ui/` | Lo que es sólo de esta página (`sistema.css`), el logotipo y el símbolo. Los colores, las medidas y las piezas comunes no van aquí: son de `vendor/diseno` |
| `vendor/` | Bibliotecas de terceros fijas; las copias, sin cambios, de la casa común de ERA (`diseno`), de su movimiento (`movimiento`) y de la máquina del tiempo (`tiempo`); y `huellas.json` |
| `flujos/` | Contrato de los flujos y guía de uso desde el front (sin definiciones de flujos) |
| `herramientas/` | Aprovisionamiento de listas (simulado y plan REST), migración simulada desde el libro, configuración de los URL de los flujos y copia de la máquina del tiempo con sus huellas |
| `pruebas/` | Pruebas unitarias, prueba de punta a punta, búsqueda de datos reales y verificación de huellas |
| `docs/` | Plantilla del acta de aceptación del usuario que captura |
| `.github/workflows/` | Pruebas en cada cambio y publicación controlada en GitHub Pages, con la subruta del repositorio como variable (`SUBRUTA`) |

## Probar la demostración en el equipo

| Paso | Comando o acción |
| --- | --- |
| 1 | Desde la raíz del repositorio: `python -X utf8 -m http.server 8000 --bind 127.0.0.1` |
| 2 | Abrir `http://127.0.0.1:8000/` en Microsoft Edge. La franja superior dice «Demostración con datos inventados»; el selector de la cabecera cambia de persona y de rol |
| 3 | Al terminar, cerrar el servidor con Ctrl+C |
| Pruebas unitarias | `npm test` (Node 22; sin dependencias) |
| Huellas de las bibliotecas | `python -X utf8 -I pruebas/verificar_huellas.py` |
| Punta a punta | `python -X utf8 pruebas/e2e/prueba_e2e.py --salida <carpeta>` (Playwright de Python con Microsoft Edge; levanta y cierra su propio servidor local). Con `--libro <.xlsb>` compara además contra los datos reales del pipeline sin copiarlos |
| Contra los flujos reales de prueba | `python -X utf8 pruebas/flujos_reales/prueba_front_flujos_reales.py --salida <carpeta>`: token de Azure CLI con audiencia de Power Automate inyectado sólo en una copia temporal servida en 127.0.0.1 (`src/auth.js` se niega a usarlo en otro lugar); crea datos con el prefijo PRUEBA-SINT y los borra al final con la herramienta del ingeniero de flujos; la bitácora se conserva |

En la demostración nada se guarda: al recargar, los datos vuelven a su estado inicial. Los datos son inventados y los correos usan el dominio `example.com`.

## Abrir en el equipo con inicio de sesión real (ambiente de prueba)

| Paso | Comando o acción |
| --- | --- |
| 1 | Cerrar cualquier otro servidor que use el puerto 8000 (por ejemplo, el de la demostración) |
| 2 | Desde la raíz del repositorio: `python -X utf8 -I herramientas/abrir_local.py` |
| 3 | Abrir `http://127.0.0.1:8000/` en Microsoft Edge e iniciar sesión con la cuenta de ERA. La franja dice «Ambiente de prueba»; lo que se escriba va a las listas «Com…Prueba» por los flujos «RC_…_Prueba» |
| 4 | Al terminar, cerrar sesión y cerrar el servidor con Ctrl+C |

El programa entrega el ambiente de prueba al navegador sin cambiar `config/ambiente.js`, que en el repositorio sigue en «demo». Sólo escucha en 127.0.0.1 y siempre en el puerto 8000, porque las URI de retorno registradas son exactas (`http://127.0.0.1:8000/redirect.html` y `http://localhost:8000/redirect.html`). Registro de la aplicación del 1 de diciembre de 2026: inquilino `08e983ed-9de9-4ef9-a751-f7dc53faf9be`, aplicación `352849c6-46bd-4067-949f-7847fa86d6a6` (una sola para prueba y producción; ninguno de los dos es secreto); alcance `https://service.flow.microsoft.com//Flows.Read.Plans`; el permiso por sí mismo no exige administrador, pero la política de consentimiento de ERA (`microsoft-user-default-recommended`) no deja que cada persona lo acepte: un administrador global lo concedió para toda la organización el 1 de diciembre de 2026 (el disparador de los flujos sólo valida `aud`, `iss`, `tid` y `oid`); roles de la aplicación Registra, Consulta y Administra en el token. La prueba automática `pruebas/e2e/prueba_abrir_local.py` comprueba lo que pide MSAL sin iniciar sesión.

## Roles

| Rol | Qué hace | Flujos que puede llamar |
| --- | --- | --- |
| Registra | Captura y consulta cuentas, contactos, oportunidades, actividades y contratos; descarga | RC_Consultar, RC_ConsultarContactos, RC_Guardar, RC_RegistrarDescarga |
| Consulta | Ve el tablero, las vistas, los registros y las alertas, e imprime o guarda el reporte para Dirección (decisión del coordinador del 1 de diciembre de 2026: es visualizar y el reporte no trae datos personales); no descarga registros ni ve contactos (decisión del 30 de noviembre de 2026); las secciones de otro rol, aunque se escriban en la dirección, muestran «Esta sección no está disponible para tu rol» | RC_Consultar |
| Administra | Todo lo de Registra y además cambia los catálogos de etapas y servicios | Los cuatro, y RC_Guardar también para los catálogos |

Los roles salen de la notificación «roles» del token de identificación y sólo deciden qué se muestra. Quien autoriza es el flujo (personas permitidas en su disparador) y SharePoint (las personas sólo leen las listas).

## Registros por completar

La migración del libro cargó 56 registros incompletos con «Completar datos» en Sí (12 cuentas, 39 oportunidades, 4 contratos y 1 actividad, según la conciliación del ingeniero de flujos). Quien registra ve en el Tablero cuántos quedan, los filtra en Registros con «Sólo por completar» y los reconoce por la insignia «Completar datos». Con filtros puestos, el número del Tablero, el de cada sección y los que van saliendo al completarlos son sólo de los registros que los cumplen. Al editarlos, el formulario exige lo que pide la etapa y las obligatorias (País, Tipo de cuenta y Responsable de la cuenta; Responsable de la oportunidad y de la actividad; Cuenta de la actividad; Tipo de ingreso y Responsable del contrato), que también exige RC_Guardar; al guardar, el registro deja de estar marcado.

## Pantallas y captura (versión 1.10.0)

Cada sección contesta primero, en una frase o en una figura, lo que se viene a preguntar; cada número abre lo que lo forma, y lo que sigue se hace desde el mismo renglón.

| Sección | Qué contesta | Qué se hace ahí | Dónde |
| --- | --- | --- | --- |
| Tablero general | El año por delante: cuánto está asegurado y hasta cuándo, cuánto puede entrar y en qué mes. Debajo, lo que hay que mover hoy y «Cómo va», una parte a la vez | Abrir un mes, registrar una actividad, renovar, poner el monto o la fecha que falta, completar datos | `src/vistas/anio.js`, `hoy.js`, `tablero.js` |
| Oportunidades | Cuántas hay abiertas y cuánto valen | Filtrar por etapa desde su barra; ver las tarjetas por etapa | `src/vistas/consulta.js` |
| Cuentas y Actividades | Cuántos clientes y prospectos; qué se hizo en los últimos 30 días | Buscar, abrir la ficha y registrar | `src/vistas/consulta.js` |
| Renovaciones y alertas | Qué contratos hay que renovar y qué pasos vencieron | Renovar y registrar la actividad desde el renglón | `src/vistas/consulta.js` |
| Nuevo registro | En qué mes cae lo que se está escribiendo | Capturar en tres columnas: qué es, cuánto y qué sigue | `src/vistas/registro.js`, `campos.js`, `buscador.js` |

El formulario enseña sólo los campos de lo que se va a hacer. Las reglas de cada intención están en `INTENCIONES`, en `src/captura.js`, y son funciones puras con sus pruebas. No hay reglas de negocio nuevas: lo obligatorio lo siguen diciendo el esquema y la etapa, y el flujo o la API lo vuelven a revisar.

| Intención | Desde dónde | Qué pide |
| --- | --- | --- |
| Registrar actividad | Un renglón de «Para mover hoy», de los próximos pasos o la ficha | La actividad y, en el mismo formulario, el próximo paso, su fecha y la etapa de la oportunidad. Son dos envíos con su clave: si uno falla, la página dice cuál quedó y sólo repite el otro |
| Cambiar de etapa | La ficha | La etapa y lo que ella exige |
| Poner el monto o la fecha | La ficha, y la lista de lo que la figura no puede dibujar | El honorario, su moneda, el tipo de ingreso y la fecha esperada; o sólo la fecha |
| Renovar, Terminar | El renglón del contrato o su ficha | El vencimiento nuevo, con «Un año más» a un clic; terminar va directo a la confirmación |
| Completar datos | El tablero | Lo que le falta a cada registro, uno detrás de otro |
| Marcar como cliente | El acuse del contrato | Nada: va directo a la confirmación |

Reglas para quien programe:

- La figura es `casaFiguras.anio`, de `vendor/diseno/figuras.js`. `src/vistas/anio.js` sólo arma lo que dice, con `anioPorDelante` de `src/modelo.js`: cada contrato activo y cada oportunidad abierta va en un solo lugar (un mes, antes, después, sin monto, sin fecha o sin sumar en dólares), así que lo dibujado más lo que falta es el total. Si el archivo no carga, `src/vistas/meta.js` contesta lo mismo con una frase.
- Si más de la mitad de las oportunidades abiertas está en la primera etapa, o no tiene monto, abajo va un cuadro por oportunidad en lugar de dinero (`casiTodoEmpieza`). Se decide con todas, no con las filtradas.
- Lo guardado se ve antes de que termine de leerse todo otra vez (`conGuardado`, en `src/captura.js`); la lectura completa sigue por detrás.
- Lo que se escribe no se pierde: al cambiar de tipo, de sección o de tema, con un conflicto de versión y con una respuesta que no llegó.
- Un valor de color o una medida común se cambia en `plataforma/diseno` y se vuelve a copiar con `python -X utf8 herramientas/copiar_diseno.py <carpeta plataforma/diseno> [confirmación]`, que pone al día las huellas.

## Regla de decimales

Una sola regla por tipo de cifra en todas las vistas: las cifras y las sumas (tarjetas, plazos, totales por etapa o por mes, reporte para Dirección y gráficas de sumas) van en miles sin decimales; los montos de un elemento o de una cuenta (renglones de tablas y paneles con su pie, tarjetas de Cuentas y del tablero por etapa, fichas y formulario) van en miles con un decimal, que no se escribe si es cero («22.5», «1,440»), salvo los pies que repiten una cifra del tablero, que van sin decimales como la cifra; los porcentajes llevan decimal sólo cuando no son enteros («5 %», «46.7 %»), salvo lo que pesa cada cliente en la cartera, que lo lleva siempre. Las descargas no cambian: el importe es un número, en miles y con un decimal. Las mensualidades y los pagos de una sola vez nunca se suman entre sí.

## Semáforo, clientes actuales y prospectos, y meta anual (versión 1.4.0)

Cambios C-03, C-04 y C-08 de la validación del Gerente Comercial del 8 de diciembre de 2026, aprobados el mismo día.

| Regla | Cómo queda | Dónde |
| --- | --- | --- |
| Último seguimiento de una oportunidad | La fecha más reciente, hasta el día de corte, entre la última actividad registrada con la oportunidad, la última actividad registrada con su cuenta sin oportunidad y la entrada a la etapa actual (mover de etapa reinicia el semáforo); si no hay ninguna, la fecha de alta | `ultimoSeguimiento` en `src/modelo.js` |
| Color del semáforo | Sólo por los días desde el último seguimiento: verde de 0 a 15, amarillo de 16 a 30 y rojo más de 30 (`tablero.semaforo` en la configuración, iguales en los tres ambientes); «Cerrado» en las etapas cerradas. El próximo paso vencido ya no pone rojo: se avisa en la agenda, en «Renovaciones y alertas» y en el correo | `semaforo` en `src/modelo.js` |
| Probabilidad | Se lee en la cabeza de cada columna del tablero por etapa, en el embudo, debajo de la etapa al registrar y en la ficha; el pipeline ponderado se calcula igual que antes | `src/vistas/consulta.js`, `src/vistas/fichas.js` |
| Cambios de etapa | Tarjeta «Cambios de etapa recientes» (últimos 7 días, por la fecha de entrada a la etapa) en «Renovaciones y alertas»; el correo diario de alertas de prueba trae los del último día hábil desde la bitácora (códigos COM-O11 a COM-O18) | `src/vistas/consulta.js`; procedimiento de alertas de la base de prueba |
| Clientes actuales y prospectos | La relación de la cuenta define el grupo: «Cliente» es cliente actual, «Prospecto» es prospecto; aliados y cuentas sin relación van en un tercer grupo a la vista. La cartera (contratos) es de clientes y se avisa si un contrato activo es de otra cuenta | `pipelinePorGrupo` en `src/modelo.js` |
| Tablero y reporte | Pipeline por tipo de cliente (cada número abre su detalle; el pie es la cifra del tablero), resumen del seguimiento comercial y, en el reporte, embudo dividido por tipo de cliente y lectura separada | `src/vistas/tablero.js`, `src/vistas/consulta.js` |
| Meta anual | `tablero.metaAnualMilesDolares`, en miles de dólares, con su origen en `tablero.metaOrigen`. Desde la 1.6.0 prueba y producción van sin meta, hasta confirmar qué mide: sin ella, ni el tablero ni el reporte la muestran. La demostración usa una inventada. Asegurado: cartera anualizada de los contratos activos; potencial: pipeline ponderado; ambos en dólares, con faltante o excedente | `avanceMeta` en `src/modelo.js` y `src/vistas/meta.js` |

## Movimiento (versión 1.5.0)

El sistema usa los cuatro movimientos comunes de ERA. Qué se mueve, dónde y por qué lo decide el mapa del director de diseño (33 renglones, MV-01 a MV-33, en `Diseno_Comercial_movimiento_v1_2026-12-21.md`, en la carpeta del proyecto); nadie agrega otro.

| Movimiento | Dónde | Duración |
| --- | --- | --- |
| Fundido cruzado | Cambiar de sección, de filtro, de pestaña, de plazo, de lista o de tema; pasar de formulario a confirmación y a acuse; terminar una lectura | 200 milisegundos. Desde la 1.7.0, dentro de la página primero sale lo anterior, en 100, y después llega lo nuevo (`docs/Paleta_y_movimiento.md`) |
| Elemento compartido | De una cifra o un nombre a la ficha que dice lo mismo, y de regreso | 300 milisegundos |
| Ampliación | Barras y piezas de las figuras, con el cursor o con el teclado. Nunca cambia el largo de una barra ni el tamaño de una pieza: son el dato | 250 milisegundos |
| Desenfoque | Detrás de la ficha, del aviso de inactividad y del menú del teléfono | 200 milisegundos, sólo la opacidad |

Reglas para quien programe:

- La biblioteca vive en `vendor/movimiento/` y es una copia sin cambios de `plataforma/movimiento` 1.2.0. Un defecto se corrige allá y se vuelve a copiar con su huella; `movimiento.test.js` falla si la copia cambia.
- Todo pasa por `src/dom.js`: `fundir`, `fundirHacia`, `trasladar`, `velar`, `abrirPanel`, `cambiarPanel` y `cerrarPanel`. El movimiento se pone en el manejador de cada control, nunca dentro de `render()` ni de `mostrarVista()`: al imprimir, el reporte se pinta en el mismo instante.
- Dentro de una sección se funde sólo la zona que cambia (`fundirZona`, en `src/app.js`): los filtros, el menú y las cifras quedan fuera y siguen recibiendo clics. Una zona no puede contener nada con `position: fixed`.
- Mientras corre el cambio de una zona, el documento todavía mide lo de antes. Para dar el foco o desplazar la página después de un cambio se usan `enfocar` y `acomodar`, no `focus()` ni `scrollIntoView()` a secas.
- Los datos se piden antes; dentro de la transición sólo se pinta. Un cambio que nace dentro de otro es parte de la misma transición.
- Con «reducir movimiento» nada viaja ni engruesa y los cambios son un fundido de 100 milisegundos. Sin la biblioteca o sin soporte del navegador, el sistema funciona igual, sin animación.

## Máquina del tiempo (versión 1.8.0)

«Ver otro día» enseña el sistema como quedó al terminar un día: el tablero, las listas, el reporte y las fichas, con los plazos, los vencidos y el semáforo contados desde esa fecha. «Comparar» dice qué cambió entre dos días y qué registros movieron cada cifra. Cada ficha trae su historia, y desde cualquiera de sus pasos se va a ese día. Nada se estima: todo sale de las versiones que guarda la base.

Sólo existe con la API (`comercial/backend`). Los flujos de Power Automate no guardan historia que se pueda leer: con ellos y en la demostración, el botón no aparece.

Sólo la ve el administrador del sistema (rol Administra). A los demás la página no les enseña el botón, la línea ni la historia de las fichas, y no le pide nada de esto a la API. Una liga con fecha los lleva a la misma pantalla de hoy, con el aviso «Ver otro día es sólo para el administrador del sistema.». Quién la ve está en `VEN_OTRO_DIA`, en `src/modelo.js`. La API tiene el suyo, con el mismo nombre, en `app/main.py`, y es la que lo hace cumplir: para abrirla a otro rol se cambian los dos renglones.

| Parte | Qué hace | Dónde |
| --- | --- | --- |
| Cinta, vista de la comparación e historia | Módulo común de los sistemas de ERA. Es una copia sin cambios de `plataforma/tiempo`, versión 2.1.8 | `vendor/tiempo/` |
| Montaje en la página | A quién se le enseña; lee cada día, cambia lo que se ve, elige la zona que se funde y quita lo que escribe | `src/vistas/tiempo.js` |
| Qué se compara | Las listas de cada sección, sus cifras (las mismas funciones del tablero), los filtros y cómo se lee cada dato que cambió | `src/comparacion.js` |
| Lectura | `al` en las consultas, los días con cambios y los pasos entre dos fechas | `src/flujos.js`; sección 5 bis de `flujos/CONTRATO.md` |

Reglas para quien programe:

- Lo que se agregue de otro día se pone sólo si `S.permisos.otroDia`, y se lee con `pedir`, en `src/vistas/tiempo.js`: si a la persona le retiraron el rol con la página abierta, la regresa a hoy.
- Al dejar la página a otra persona no queda nada de otro día, tampoco en la memoria. Lo que guarde datos leídos se olvida en `borrarDatos` (`src/app.js`) o en `olvidarFichas` (`src/vistas/fichas.js`). La parte `cambio` del recorrido lo comprueba con una marca en cada lectura.
- En otro día sólo se consulta. Lo que escribe o descarga se pone con `ctx.soloHoy` o se pregunta con `ctx.puede`: en el pasado se quita y la pantalla dice una vez por qué.
- Las fechas se cuentan desde `S.corte` y los textos dicen `S.D.hoy` («hoy» o «ese día»). Nunca el reloj del equipo.
- La cifra de otro día sale de las mismas funciones de `src/modelo.js`. No se escribe otra cuenta.
- El filtro de responsable guarda el identificador de la persona (`x.f.responsable`), no su nombre. Para leerlo, `ctx.valorDeFiltro`. Quien no está activo en la fecha que se ve cuenta como «(Sin responsable)», también al comparar.
- Lo que mueve una cifra sin que nadie edite el registro (el catálogo de etapas, un dato de su cuenta, la baja de su responsable) se declara en `parteDe`, con su `causa`. Así la comparación no se lo achaca a quien editó otra cosa. La `causa` se lee después de «cambió por» y de «Bastó»: tiene que quedar bien en los dos.
- Una cuenta y un contacto se ven con un filtro por las oportunidades y los contratos de esa cuenta. Qué los hizo entrar o salir se comprueba en `deLoLigado`, una cosa a la vez; no se supone. Cada renglón dice sólo su causa (`sinEditar` recibe el cambio), y si ninguna se puede comprobar dice «otro registro ligado».
- Una lista vacía pasa por `ctx.sinRegistros`, para no culpar a los filtros cuando ese día no había nada.
- La dirección manda: el día va antes del `#`; la sección y los filtros, después. Si «Atrás» los cambia a la vez, el navegador sólo avisa con `popstate`, así que `seguirDireccion` atiende ese aviso y `hashchange`.
- Al volver a pintar una sección con los mismos filtros, la página y lo que se desplaza por su cuenta siguen donde estaban. Una caja nueva que se desplace necesita `id` o `aria-label`: por ese nombre se reconoce.
- La meta anual y los plazos del semáforo son configuración y no guardan historia: se usan los de hoy y la tarjeta lo dice.
- Sus colores son los valores `--era-t-…` de `ui/sistema.css`, tomados de la paleta. En la cinta y en la comparación no hay naranja: ahí no se decide nada. Los valores, sus contrastes y su movimiento están en `docs/Paleta_y_movimiento.md`, «Máquina del tiempo».
- Un defecto de la cinta se corrige en `plataforma/tiempo` y se vuelve a copiar con `python -X utf8 herramientas/copiar_tiempo.py <carpeta plataforma/tiempo>`, que pone al día las huellas. `movimiento.test.js` vigila que los movimientos sean sólo los del mapa.

## Minería de procesos

Cada solicitud del front a los flujos lleva `versionApp` (contratos 1.4 y 1.5), que el flujo guarda en la columna `VersionApp` de Movimientos. Los flujos escriben el evento en Movimientos con el código de actividad del catálogo del sistema comercial; el front no escribe códigos.

## Clasificación de los datos

Requisito R06. Cada lista y columna tiene su clase en `esquema/listas.json` y la clase decide qué se descarga. Ninguna columna queda sin clase (lo comprueba `npm test`).

| Clase | Listas o columnas | Quién la descarga |
| --- | --- | --- |
| Personal | Contactos; correo y nombre de quien registró o realizó cada movimiento | Registra y Administra |
| Comercial confidencial | Cuentas, Oportunidades, Actividades y Contratos | Registra y Administra |
| Bitácora | Movimientos | Nadie desde el front; el administrador la consulta en SharePoint |
| Catálogo | Etapas y servicios | Registra y Administra |

## Aviso de privacidad y finalidad de los contactos

Requisito R15. El formulario de Contactos muestra este aviso:

> Los datos de este contacto (nombre, puesto, papel en la decisión, correo y teléfono) se usan sólo para la relación comercial de ERA con su cuenta: dar seguimiento a oportunidades, actividades y contratos. Se guardan en una lista de SharePoint de ERA, los ven sólo quienes registran y administran el sistema comercial (no quienes sólo consultan) y no se comparten fuera de ERA. Captura sólo datos de trabajo; para corregirlos o dejar de usarlos, edita el contacto o marca «Activo» en No.

Cuando la página sale de su propia API dice «Se guardan en la base de datos del sistema comercial de ERA» en lugar de la lista de SharePoint. Lo demás es igual.

Finalidad del dato: dar seguimiento comercial a una cuenta. La lista Contactos no tiene columnas para datos personales sensibles. La redacción es una propuesta: la valida el responsable de datos personales de ERA, junto con la evaluación de protección de datos (control C38), antes de cargar contactos reales.

## Descargas y marca de origen

Requisito R13. Antes de generar el archivo, el front registra la descarga con RC_RegistrarDescarga; si el flujo no responde 200, no hay archivo. Cada archivo lleva:

| Elemento | Dónde |
| --- | --- |
| Leyenda «Copia no controlada», sistema y versión, persona que descargó con su correo, fecha y hora, filtros y búsqueda, movimiento de la bitácora | Primera línea del CSV y primera fila de la hoja de datos de Excel |
| Detalle de la marca, clasificación, columnas omitidas, fecha de corte y nombre del archivo | Hoja «Origen» del archivo de Excel |
| Fecha, hora y versión | Nombre del archivo: `Sistema_comercial_<lista>_<AAAA-MM-DD>_<hhmmss>_v<versión>.<xlsx o csv>` |

## Cierre de sesión por inactividad

Requisito R01. Tras 15 minutos sin teclado, ratón, toque ni desplazamiento (`sesion.inactividadMin` en la configuración de cada ambiente), aparece un aviso un minuto antes con cuenta regresiva y el botón «Seguir trabajando». El plazo se mide con la hora: si el equipo estuvo suspendido, lo primero que llega al despertar no lo reinicia, y la sesión se cierra o sale el aviso, según lo que haya pasado. Si nadie responde, se cierran el panel y el menú, se borran las vistas, los datos en memoria y los filtros de la dirección, y se borra el token de la caché de MSAL. Para volver se inicia sesión otra vez. En la demostración, `?inactividad=<segundos>` acorta el plazo para la prueba automática; en prueba y producción ese parámetro no se lee.

## Reportar un problema (versión 1.6.0)

Al pie del menú, para todos los roles y una sola vez. Si la configuración del ambiente trae la dirección de la mesa de servicio (`mesaUrl`), abre la mesa en otra pestaña con el sistema, la versión, la sección, la hora y la clave de la última falla. Si está vacía, como hoy en los cuatro ambientes, abre un panel que prepara un correo. Lo decide `iniciar`, en `src/app.js`, y las dos formas leen la falla que anota `anotarError`, en `src/flujos.js`.

El panel hace cinco preguntas, las mismas de la mesa de servicio de ERA, y agrega los datos técnicos: sistema y versión, sección, hora, último error de los últimos 15 minutos y navegador. «Preparar el correo» abre el correo de la persona con el reporte escrito; ella lo revisa y lo envía. La página no manda ni guarda el reporte, y nunca le agrega una cuenta, un contacto ni una cifra.

| Punto | Cómo es |
| --- | --- |
| Quién lo recibe | `soporte.persona` en la configuración de cada ambiente: el identificador de esa persona en el sitio de SharePoint. Su correo llega con los datos después de iniciar sesión; no está en el repositorio, que es público |
| Reporte largo | Windows no abre un enlace de correo de más de 2,048 caracteres. Si no cabe, se copia completo y el correo pide pegarlo |
| Demostración | Enseña cómo saldría el reporte y no abre el correo |
| Límite conocido | No hay folio, estado ni historial del reporte: eso lo lleva la mesa de servicio, que lo sustituye en cuanto la configuración trae su dirección |

## Aviso antes de cambiar una etapa (versión 1.6.0)

Quien administra el catálogo ve, antes de confirmar, cuánto cambia el tablero: cuántas oportunidades abiertas entran o salen y cómo queda el pipeline ponderado. El cálculo es el mismo del tablero (`efectoEtapa` en `src/modelo.js`), con los datos ya leídos y el cambio aplicado. Si nada cambia, también lo dice.

## Paleta homologada y movimiento (versión 1.7.0)

La página usa los colores pedidos el 10 de diciembre de 2026 para todos los sistemas: blanco, índigo, morado, lila y naranja. El naranja es la acción que toca hacer y sale a lo más una vez por pantalla; el semáforo conserva rojo, amarillo y verde. Los valores, sus contrastes y dónde va cada movimiento están en `docs/Paleta_y_movimiento.md`. La demostración y producción llevan lo mismo.

## Manual por casos (versión 1.7.0)

`manual.html` empieza con «¿Qué pasó?» y lleva al caso que corresponde. Cada caso dice cuándo aplica y cuándo no, quién puede, qué tener a la mano, los pasos, un ejemplo con cifras de antes y de ahora, cómo saber que quedó y qué sigue.

| Archivo | Qué es |
| --- | --- |
| `manual/casos.json` | El contenido: ramas, casos, capturas y consulta. Es lo único que se edita |
| `herramientas/manual_construir.py` | Escribe `manual.html` con ese contenido y rechaza ligas rotas, preguntas repetidas, más de seis respuestas y textos que no caben. Con `--revisar` dice si la página está al día |
| `herramientas/manual_capturas.py` | Toma las capturas de la demostración, con datos inventados |
| `herramientas/manual_archivo_unico.py` | Junta todo en un archivo que se abre sin conexión |

Desde un caso se imprime sólo ese caso; desde las preguntas o «Para consultar», el manual completo.

## Pasar al modo SharePoint (ambiente de prueba)

Cada paso lo hace la persona indicada; el repositorio no crea nada en Microsoft 365.

| Paso | Quién | Qué |
| --- | --- | --- |
| 1 | Coordinador | Hecho el 30 de noviembre de 2026: ocho listas «Com…Prueba» en el sitio de Información y Operación con el plan REST de `herramientas/aprovisionar_listas.py --plan-rest` (168 pasos), sin diferencias contra el esquema |
| 2 | Ingeniero de flujos | Hecho: flujos «RC_…_Prueba» probados (32 de 32) y `Flujos_Power_Automate_v1/urls_prueba.json`. Pendiente con el contrato 1.2: aceptar descargas de Contactos para Registra y Administra, y devolver en `usuarios` a todas las personas permitidas con su identificador del sitio (con las listas vacías llega vacío y el primer alta desde la página no tiene responsable que elegir) |
| 3 | Administrador | Hecho: `python -X utf8 -I herramientas/configurar_flujos.py` escribió `config/flujos.prueba.js` con los cuatro URL (sin firma; no son secretos) |
| 4 | Administrador de Entra ID | Hecho el 1 de diciembre de 2026 (`Comercial/Analisis/Implementacion/Entra_ID_v1/registro_entra.json`): aplicación de una sola página con las URI de retorno `http://127.0.0.1:8000/redirect.html` y `http://localhost:8000/redirect.html`, roles Registra, Consulta y Administra, alcance `Flows.Read.Plans` de Power Automate. URI del sitio publicado `https://era-insure.github.io/era-sistema-comercial/redirect.html` agregada el 1 de diciembre de 2026; consentimiento de administrador concedido el mismo día |
| 5 | Administrador | Hecho: inquilino, aplicación y alcance en `config/config.prueba.js` y `config/config.produccion.js` |
| 6 | Administrador | Publicar con el ambiente `prueba` (sección siguiente) |
| 7 | Administrador | Abrir en el equipo con `herramientas/abrir_local.py` (sección «Abrir en el equipo con inicio de sesión real») y después en la página publicada, con una cuenta de cada rol, y comprobar que «Usuarios específicos de mi inquilino» rechaza a quien no está |
| 8 | Persona que captura | Acta de aceptación (`docs/Acta_de_aceptacion_del_usuario.md`) antes de cargar datos reales |

## Lo que falta para publicar en GitHub Pages

| Paso | Quién | Estado |
| --- | --- | --- |
| Crear el repositorio en la organización Era-insure de GitHub (https://github.com/Era-insure), subir esta carpeta y proteger `main` (sección siguiente) | Leonardo Ramírez | Pendiente |
| Activar GitHub Pages con «GitHub Actions» como origen; crear el ambiente `github-pages` con Leonardo Ramírez como revisor obligatorio; variables del repositorio `AMBIENTE_PUBLICADO` = `prueba` y `SUBRUTA` = el nombre del repositorio (si falta, `publicar.yml` usa el nombre del repositorio). El sitio queda en `https://<usuario>.github.io/<subruta>/`; la página usa sólo rutas relativas y `publicar.yml` lo comprueba y escribe en el resumen de la ejecución la URI de retorno que hay que registrar | Leonardo Ramírez | Pendiente |
| Agregar en el registro de Entra ID la URI de retorno del sitio publicado (`https://<usuario>.github.io/<subruta>/redirect.html`, la que muestra el resumen de `publicar.yml`) | Administrador de Entra ID | Pendiente hasta conocer el nombre del repositorio |
| Etiquetar `v1.0.0` y publicar con el ambiente `prueba` | Leonardo Ramírez | Pendiente (inquilino, aplicación y alcance ya están en la configuración) |
| Abrir la página publicada con una cuenta de cada rol: alcance del token de MSAL y rechazo de «Usuarios específicos de mi inquilino» a quien no está | Administrador | Por probar; todo lo demás ya pasó contra los flujos reales |

## Control de cambios y publicación

Requisito R05 (controles C31 a C34; libro, capítulo 41).

| Regla | Cómo se aplica |
| --- | --- |
| Rama `main` protegida | En GitHub: «Require a pull request before merging» con una aprobación, «Require status checks to pass» con los trabajos de `pruebas.yml`, sin empujes directos ni forzados, también para administradores |
| Revisión de cada cambio | Una segunda persona aprueba la solicitud de cambios. Si no hay segunda persona, Leonardo Ramírez deja escrita en la solicitud la decisión explícita de integrar sin revisión, con su motivo |
| Pruebas | Hoy se corren a mano: quien hace el cambio, antes de confirmarlo, y el tester, antes de aprobar. Son las de `pruebas.yml` (unitarias, huellas de las bibliotecas, revisión de datos reales y punta a punta) más las de diseño y movimiento. `pruebas.yml` viene del repositorio anterior de la página y aquí no corre solo: GitHub sólo ejecuta los flujos de la raíz del repositorio |
| Versiones | Cada publicación lleva una etiqueta `vX.Y.Z` que coincide con `src/version.js`; la versión aparece en la marca de cada descarga |
| Publicación | `publicar.yml` sólo publica una etiqueta que ya está en `main`, vuelve a correr las pruebas y espera la aprobación del ambiente `github-pages` (revisor obligatorio: Leonardo Ramírez). El ambiente publicado sale de la variable del repositorio `AMBIENTE_PUBLICADO` (`prueba` mientras no se cambie) |
| Regresar a una versión | En Actions, «Publicar» y «Run workflow» con la etiqueta anterior: vuelve a publicar esa versión ya probada. Si el cambio tocó flujos o listas, se restaura también el paquete exportado del flujo y se revisa el contrato de esa versión. Se anota en `PROGRESO.md` la hora de inicio y de fin |
| Alojamiento | GitHub Pages publica un sitio público aunque el repositorio sea privado (salvo GitHub Enterprise Cloud con visibilidad privada). La página no contiene datos y sin cuenta autorizada no lee nada; si ERA no acepta una página pública, la alternativa es Azure Static Web Apps con autenticación de Entra ID, con el mismo contenido |

## Bibliotecas de terceros

La biblioteca de movimiento (`vendor/movimiento/`, versión 1.2.0), la máquina del tiempo (`vendor/tiempo/`, versión 2.1.8) y la liga a la mesa de servicio (`vendor/reportar/`, versión 1.0.0) son de ERA: su origen y su huella están en `vendor/huellas.json` (ver «Movimiento» y «Máquina del tiempo»). Las de terceros son copias fijas en `vendor/`, descargadas con `npm pack` del registro oficial de npm y comparadas con `npm view <paquete>@<versión> dist.integrity`. La página las carga con integridad de subrecursos.

| Biblioteca | Versión | Licencia | Huella SHA-384 |
| --- | --- | --- | --- |
| Tabler (`@tabler/core`, hoja de estilos) | 1.7.5 | MIT | `sha384-BY4EnLpEeqBnDZno/u4SjmwHqbv1/U9as69Q0Jk/zeaDJ8iV10NK7FP+6fFEGW4i` |
| ApexCharts | 4.7.0 | MIT | `sha384-Hf0cGsweCbozkRP14s5KIue6STJYKaoipB/i1gTdbX+umKD59qA/Szk42FPMuKtB` |
| SheetJS (`xlsx`, versión reducida) | 0.18.5 | Apache 2.0 | `sha384-6fBkVFQw1YKyYpZpKf7bguegzeJqso45fTePEWGNuVaGy70fxEhICA/yswrPjW4+` |
| MSAL Browser | 5.30.0 | MIT | `sha384-jZgMryu+4u6YigBEcQY0MnBDCLVoqAGLm8S8PXoaGI2HJWA5XcxSalRmz/KFODUW` |
| Puente de redirección de MSAL | 5.30.0 | MIT | `sha384-LlK8zdUFClmmIsZa4r9fDJ7pLPwT5LtoG9YLslLOeiYTquUF2E+t9H55eje2GbsF` |

ApexCharts se queda en la 4.7.0 porque desde la 5.1.0 usa licencia dual (gratuita sólo para organizaciones con menos de 2 millones de dólares de ingresos) y la 5.0.0 trae ese texto aunque el paquete diga MIT. Regla: no subir a 5.x sin revisión de licencia; `pruebas/verificar_huellas.py` falla si ApexCharts sale de 4.x. SheetJS 0.18.5 es la última del registro de npm; sus vulnerabilidades conocidas están en la lectura de archivos y el sistema sólo escribe archivos.

## Seguridad

Ver `SECURITY.md`.

## Controles del libro de auditoría operativa

Criterio: *The Operational Auditing Handbook: Auditing Business and IT Processes*, Andrew Chambers y Graham Rand, segunda edición, 2010. Las páginas son las impresas del libro y, después, las del PDF de la carpeta de referencias del proyecto (página del PDF = página impresa + 20). Los 45 controles aplicables salen de la matriz de controles del 30 de noviembre de 2026.

Ningún control se da por cumplido sin prueba. Estados: «Probado contra los flujos reales de prueba» (pasa la prueba automática del front contra los flujos y listas de prueba, claves FR), «Probado en simulación» (pasa una prueba automática de esta versión en modo de demostración; falta repetirla en Microsoft 365), «Hecho fuera del front, en los flujos de prueba» (lo construyó y corrió el ingeniero de flujos; evidencia en su carpeta), «En el diseño, sin prueba todavía», «Por construir fuera del front» y «Decisión pendiente». Nada está probado en producción. Las claves de prueba son las de `pruebas/unitarias/` y de la prueba de punta a punta; los resultados están en el informe de pruebas de la versión.

| Clave | Qué exige (capítulo y página del libro) | Cómo lo cumple este repositorio | Estado | Prueba |
| --- | --- | --- | --- | --- |
| C01 | Especificación del sistema documentada, con cada cambio actualizado y verificado. (capítulo 3, figura 3.10; página 59 del libro, 79 del PDF) | `flujos/CONTRATO.md` (versión 1.6) y `esquema/listas.json` (versión 2.4) son la especificación; un cambio se corrige primero ahí. Una prueba automática compara esquema, contrato, flujos simulados y columnas que lee el front (requisito R19) | Probado en simulación | `controles.test.js`: cuatro pruebas «R19» (en su primera corrida encontró tres códigos de error sin documentar, ya agregados al contrato) |
| C02 | Protección adicional para los datos maestros y los parámetros del sistema. (capítulo 3, figura 3.10; página 59 del libro, 79 del PDF) | Los catálogos de etapas y servicios sólo cambian por RC_Guardar con el rol Administra; SharePoint da a las personas sólo lectura | Probado en simulación | `controles.test.js` «R21»; punta a punta R21-01 y R21-02; F11 |
| C03 | Datos de clientes y de actividad comercial exactos y actualizados. (capítulo 16, Sales Management; página 356 del libro, 376 del PDF) | Validación de la lista de Oportunidades con los criterios de salida por etapa (próximo paso y su fecha en etapas abiertas); título único de Cuentas en el esquema | Probado en simulación | `formulas.test.js` (512 combinaciones); `sharepoint.test.js` (título único); punta a punta F07. En SharePoint real: por probar |
| C04 | Autorización y evidencia para cada cambio a los parámetros con que se calcula el pronóstico. (capítulo 16, Sales Performance and Monitoring; página 360 del libro, 380 del PDF) | Cada cambio a una probabilidad, plazo o servicio pasa por RC_Guardar sólo con Administra y queda en Movimientos con persona, fecha, valor anterior y nuevo (requisito R21) | Probado contra los flujos reales de prueba | `controles.test.js` «R21»; punta a punta R21-03 y R21-04; contra los flujos reales FR10 (alta de servicio con su movimiento) |
| C05 | Captura exacta y completa de los datos de ventas reales. (capítulo 16, Sales Performance and Monitoring; página 360 del libro, 380 del PDF) | Formulario generado desde el esquema con dependencias por etapa; migración desde el libro con conciliación de conteos y sumas (`herramientas/migrar_excel.py`, simulada) | Probado en simulación | Punta a punta D01 a D11; conciliación de la migración simulada 7 de 7 (carpeta de pruebas, `migracion/`) |
| C06 | Cifras de desempeño comercial exactas y vigentes para la dirección. (capítulo 16, Sales Performance and Monitoring; página 360 del libro, 380 del PDF) | Una sola definición de cada cifra en `src/modelo.js`; el tablero lee en vivo por RC_Consultar; cada cifra abre su detalle con el mismo total | Probado contra los flujos reales de prueba | `modelo.test.js`; punta a punta C01 a C14 (cuadre contra una cuenta independiente en Python), T01 a T08 (texto visible de cada barra, sector y total de las siete gráficas, sin nombres cortados) y bloque X (cruce de cifras repetidas entre vistas); contra los flujos reales FR17 (texto de las seis cifras contra la cuenta en Python con RC_Consultar directo) y FR18 (embudo y semáforo); versión 2: Y01 a Y09 (cada panel cuadra con su cifra, sin «Total 399»; Reporte igual al Tablero), Z07 y Z08 (cifras sin decimales y un formato por columna) |
| C07 | Detectar y atender pronto lo que se atrasa o rinde por debajo de lo esperado. (capítulo 16, Sales Performance and Monitoring; página 360 del libro, 380 del PDF) | RC_Alertas_Prueba (lunes a viernes 7:00) con vencidos por responsable, renovaciones a 90, 60 y 30 días y resumen con las reglas de `src/modelo.js`; la vista «Renovaciones y alertas» usa las mismas reglas | Hecho fuera del front, en los flujos de prueba | Corrido una vez por el ingeniero de flujos con correo enviado (`Flujos_Power_Automate_v1/Leeme.md`, sección 5); la vista del front, A04 |
| C08 | Proteger la información comercial sensible, en este caso honorarios y contratos. (capítulo 16, Pricing and Discount Policies; página 355 del libro, 375 del PDF) | Sólo personas permitidas en cada disparador; el repositorio no contiene datos reales; descargas registradas | Probado en simulación | `buscar_datos_reales.py` (P01 y P02 con el libro; revisión genérica en GitHub Actions); F02 y F03 |
| C09 | Impedir acceso y modificación no autorizados de los datos comerciales. (capítulo 16, Sales Performance and Monitoring; página 361 del libro, 381 del PDF) | Las personas sólo leen las listas; toda escritura pasa por RC_Guardar, restringido a Registra y Administra | Probado en simulación | `sharepoint.test.js`; punta a punta F02, F11 y F12. Con permisos reales de SharePoint: por probar |
| C10 | Validar la información en el momento de capturarla. (capítulo 28, Information Management; página 516 del libro, 536 del PDF) | Validación al capturar: obligatorios, formatos, mínimos y máximos, criterios de la etapa y la misma fórmula de validación del esquema | Probado contra los flujos reales de prueba | Punta a punta D02, D03, D07 y D11; F07; contra los flujos reales FR09 (400 validacion con el mensaje del esquema); textos sin abreviaturas propias (U01 y FR20) |
| C11 | Clasificar los registros según su sensibilidad para protegerlos en proporción. (capítulo 29, Records Management; página 536 del libro, 556 del PDF) | Cada lista y columna tiene clase en el esquema (personal, comercial confidencial, bitácora, catálogo); la clase decide quién descarga qué y qué columnas se omiten (requisito R06) | Probado en simulación | `controles.test.js` «R06» (ninguna columna sin clase; front y flujo); punta a punta G07 y G09 |
| C12 | Que los registros sólo cambien con modificaciones correctas y autorizadas. (capítulo 29, Records Management; página 537 del libro, 557 del PDF) | Lista blanca de columnas, columnas reservadas escritas sólo por el flujo, identidad del token y escritura con la etiqueta de versión (409 en conflicto) | Probado contra los flujos reales de prueba | `flujos.test.js`; punta a punta E01 a E04, F09 y F10; contra los flujos reales FR06 a FR08 (409 y versión vigente) |
| C13 | Poder volver a versiones guardadas de los registros. (capítulo 29, Records Management; página 537 del libro, 557 del PDF) | Control de versiones en todas las listas (50 versiones principales en el plan REST); Movimientos guarda antes y después | En el diseño, sin prueba todavía | Restaurar una versión en SharePoint de prueba: por probar |
| C14 | Conocer los plazos de conservación que exige cada tipo de registro. (capítulo 55, Data Retention and Disposal; página 685 del libro, 705 del PDF) | Sin plazo de conservación definido | Decisión pendiente | Ninguna |
| C15 | Impedir activamente la destrucción prematura, accidental o dolosa de registros. (capítulo 55, Data Retention and Disposal; página 685 del libro, 705 del PDF) | RC_Guardar sólo crea y actualiza; no hay acción de eliminar; las personas no borran en SharePoint | Probado en simulación | `flujos.test.js` (400 accionNoValida); `sharepoint.test.js`; punta a punta F12 |
| C16 | Medidas concretas contra transacciones o cambios no autorizados. (capítulo 32, Processing Operations; página 560 del libro, 580 del PDF) | Token con la audiencia exacta y, además de «Usuarios específicos de mi inquilino», la guardia de cada flujo con su lista de personas (403 noAutorizado); el origen no se puede restringir (la plataforma responde «*»); el front se niega a usar un URL con firma (sig=) o sin https | Probado contra los flujos reales de prueba | `flujos.test.js`; punta a punta F02; contra los flujos reales FR13 (401 sin token); el 403 de la guardia lo probó el ingeniero de flujos. El rechazo de la plataforma a una cuenta que no es la del dueño sigue por probar |
| C17 | Identificar a quien hizo cada acción y poder seguir su rastro. (capítulo 32, Processing Operations; página 561 del libro, 581 del PDF) | Identidad de quien llama por los encabezados de la plataforma (x-ms-user-id y x-ms-user-email, opción B del contrato), escrita en RegistradoPor* y en Movimientos | Probado contra los flujos reales de prueba | Simulado en D10; contra los flujos reales FR04, FR05 y FR10 (movimientos de las altas hechas desde la página); suplantación de encabezados probada por el ingeniero de flujos |
| C18 | Enterarse pronto de un procesamiento anormal. (capítulo 32, Processing Operations; página 560 del libro, 580 del PDF) | RC_Vigilancia_Prueba (diario 8:00) revisa que los flujos estén encendidos y que existan los latidos de RC_Exportar y RC_Alertas; no ve ejecuciones fallidas de los flujos HTTP | Hecho fuera del front, en los flujos de prueba | Corrido una vez sin avisos por el ingeniero de flujos; la prueba negativa (apagar un flujo) sigue pendiente |
| C19 | Respaldos suficientes y frecuentes de los datos críticos. (capítulo 33, Back-up and Media Management; página 563 del libro, 583 del PDF) | RC_Exportar_Prueba (diario 6:00): un CSV por lista en la biblioteca ComExportacionesPrueba, con herencia rota | Hecho fuera del front, en los flujos de prueba | Corrido una vez por el ingeniero de flujos: 8 de 8 archivos con conteo cuadrado |
| C20 | Detectar un respaldo que no se hizo a su hora. (capítulo 33, Back-up and Media Management; página 564 del libro, 584 del PDF) | RC_Exportar comprueba que cada archivo exista con las filas de su lista, deja su latido y avisa al administrador si falta algo | Hecho fuera del front, en los flujos de prueba | Corrido una vez por el ingeniero de flujos; la prueba con un respaldo faltante a propósito sigue pendiente |
| C21 | Probar que la recuperación funciona. (capítulo 33, Back-up and Media Management; página 564 del libro, 584 del PDF) | Procedimiento de restauración: no está escrito | Por construir fuera del front | Ninguna en este repositorio |
| C22 | Acceso mínimo necesario por rol (mínimo privilegio). (capítulo 36, System Access Control; página 578 del libro, 598 del PDF) | Tres roles; Consulta no recibe Contactos ni Movimientos; el front sólo muestra u oculta, quien autoriza es el flujo | Probado en simulación | `modelo.test.js`; `flujos.test.js`; punta a punta A03, A04, A05 y F01 a F06; con los datos reales, FR19 a FR21 (objetivos de 32 píxeles y vista de 390 píxeles en las ocho vistas del rol Administra); Consulta sin descargas: G10 (sin botones y 403 del flujo simulado) y la prueba del ingeniero de flujos (403 de RC_RegistrarDescarga_Prueba a las personas del rol Consulta) |
| C23 | Definir quién otorga el acceso y verificar que lo haga bien. (capítulo 36, System Access Control; página 578 del libro, 598 del PDF) | Alta de personas en Entra ID y en los usuarios permitidos de cada flujo: procedimiento por escribir | Por construir fuera del front | Ninguna |
| C24 | Revisar periódicamente los derechos de acceso y retirar a quien cambió de puesto o salió. (capítulo 36, System Access Control; página 578 del libro, 598 del PDF) | Revisión periódica de accesos: no definida | Por construir fuera del front | Ninguna |
| C25 | Evitar el uso casual de una sesión abierta y desatendida. (capítulo 36, System Access Control; página 578 del libro, 598 del PDF) | Cierre por inactividad: 15 minutos configurables (`sesion.inactividadMin`), aviso 1 minuto antes con «Seguir trabajando»; al cerrar se borran vistas, datos en memoria, filtros de la dirección y el token (requisito R01) | Probado contra los flujos reales de prueba | Punta a punta R01-01 a R01-07; `inactividad.test.js`, con el equipo suspendido; contra los flujos reales FR14 (token inyectado borrado). Borrado de la caché de MSAL real: por probar con el registro de la aplicación |
| C26 | Registrar y dar seguimiento a los intentos fallidos de acceso. (capítulo 36, System Access Control; página 577 del libro, 597 del PDF) | Intentos fallidos: los rechaza la plataforma antes de correr el flujo; el rastro estaría en Entra ID | Por construir fuera del front | Ninguna |
| C27 | Controles adicionales, como autenticación en dos pasos, para accesos desde fuera. (capítulo 36, System Access Control; página 577 del libro, 597 del PDF) | Autenticación multifactor o acceso condicional del inquilino: no consta | Decisión pendiente | Ninguna |
| C28 | Contenido mínimo de la bitácora: identidad, inicio y cierre de sesión, accesos no autorizados y cambios de configuración. (capítulo 53, Monitoring and Logging; página 668 del libro, 688 del PDF) | Movimientos registra altas, cambios, cambios de catálogo y descargas con persona, fecha y campos; no registra consultas ni inicios de sesión | Decisión pendiente | `flujos.test.js` y `controles.test.js` (movimientos); lo demás pendiente de decisión |
| C29 | El administrador no debe poder borrar ni desactivar el registro de su propia actividad. (capítulo 53, Monitoring and Logging; página 668 del libro, 688 del PDF) | El administrador puede borrar Movimientos en SharePoint: separación pendiente | Decisión pendiente | Ninguna |
| C30 | Conservar la bitácora al menos seis meses antes de retirarla. (capítulo 53, Monitoring and Logging; página 668 del libro, 688 del PDF) | Plazo de la bitácora: no definido | Decisión pendiente | Ninguna |
| C31 | Separar estrictamente lo que está en uso de lo que se desarrolla. (capítulo 41, Software Maintenance (including Change Management); página 607 del libro, 627 del PDF) | Listas «Com…Prueba» para prueba; el aprovisionamiento se niega a tocar listas sin el prefijo «Com» y tiene candado de producción; el repositorio queda en modo de demostración | Probado en simulación | Plan REST sin conexión (168 pasos, 93 columnas válidas); punta a punta N02 |
| C32 | Probar los cambios de software antes de ponerlos en uso. (capítulo 41, Software Maintenance (including Change Management); página 607 del libro, 627 del PDF) | `npm test` y la prueba de punta a punta se corren a mano en cada cambio (ver «Pruebas», arriba); `.github/workflows/pruebas.yml` se escribió para el repositorio anterior de la página y en éste no corre solo | En el diseño, sin prueba todavía | Corridas locales de esta versión (ver informe); en GitHub Actions por probar al crear el repositorio |
| C33 | Impedir que se publiquen cambios no autorizados o inválidos. (capítulo 41, Software Maintenance (including Change Management); página 608 del libro, 628 del PDF) | Rama main protegida con revisión o decisión explícita; publicación sólo desde una etiqueta en main con pruebas en verde y aprobación del ambiente (`publicar.yml`) (requisito R05) | En el diseño, sin prueba todavía | Por probar al crear el repositorio: empuje directo a main rechazado y publicación sin pruebas bloqueada |
| C34 | Plan de cambio que contemple abortar y revertir con seguridad. (capítulo 41, Software Maintenance (including Change Management); página 606 del libro, 626 del PDF) | Regresar a una versión: volver a ejecutar «Publicar» sobre la etiqueta anterior (sección «Regresar a una versión») | En el diseño, sin prueba todavía | Ensayo de reversión con tiempo medido: por hacer al crear el repositorio |
| C35 | Impedir cambios no autorizados a la estructura de las listas. (capítulo 43, Databases; página 614 del libro, 634 del PDF) | Estructura de listas sólo por el aprovisionamiento con candados; las personas no tienen control total | Probado en simulación | `modelo.test.js` (permisos según la matriz); plan REST sin conexión |
| C36 | Restringir los datos personales a usuarios autorizados. (capítulo 44, Data Protection; página 626 del libro, 646 del PDF) | RC_ConsultarContactos sólo para Registra y Administra; Consulta no ve contactos ni los descarga | Probado en simulación | `flujos.test.js`; `controles.test.js` «R06»; punta a punta F03, F04 y F05; contra los flujos reales FR12 (Administra descarga Contactos con su marca) |
| C37 | Conservar datos personales sólo para la finalidad que los justifica. (capítulo 44, Data Protection; página 626 del libro, 646 del PDF) | Aviso de privacidad con la finalidad en el formulario de Contactos y en este README (requisito R15) | Probado en simulación | Punta a punta D12 (el aviso aparece). La redacción la valida el responsable de datos personales de ERA antes de cargar datos reales |
| C38 | Evaluar las implicaciones de protección de datos antes de poner un sistema en uso. (capítulo 44, Data Protection; página 626 del libro, 646 del PDF) | Evaluación de protección de datos antes de cargar contactos reales; el desarrollo usa datos inventados | Decisión pendiente | Ninguna |
| C39 | Enterarse de cualquier salida inapropiada de datos corporativos. (capítulo 46, Data Transfer and Sharing; página 643 del libro, 663 del PDF) | Toda descarga se registra antes de generar el archivo; sin respuesta 200 del flujo no hay archivo | Probado contra los flujos reales de prueba | `flujos.test.js` «RC_RegistrarDescarga»; punta a punta G02 y G04; contra los flujos reales FR11 (registrada) y FR12 (rechazada: sin archivo) |
| C40 | Impedir compartir datos con externos sin un acuerdo de intercambio de información (ISA, por sus siglas en inglés). (capítulo 46, Data Transfer and Sharing; página 644 del libro, 664 del PDF) | Destinatarios externos de datos: no definidos; el repositorio sólo aloja código | Decisión pendiente | Ninguna |
| C41 | Cifrado a un estándar reconocido para los datos en tránsito. (capítulo 46, Data Transfer and Sharing; página 638 del libro, 658 del PDF) | Sólo HTTPS; el front no guarda datos de negocio en el navegador (sólo tema y menú; MSAL en sessionStorage) | Probado en simulación | Punta a punta L01 y N10; `flujos.test.js` (URL sin https rechazado) |
| C42 | Aplicar la política de seguridad de datos durante el desarrollo. (capítulo 49, System Development; página 653 del libro, 673 del PDF) | Datos inventados en el repositorio; la migración con datos personales sólo en la carpeta temporal; revisión de datos reales en cada corrida | Probado en simulación | Punta a punta P01 y P02; GitHub Actions con la revisión genérica |
| C43 | Prueba de aceptación del usuario antes de usar el sistema en vivo, con evidencia. (capítulo 49, System Development; página 654 del libro, 674 del PDF) | Plantilla del acta de aceptación de la persona que captura: `docs/Acta_de_aceptacion_del_usuario.md` (requisito R14) | En el diseño, sin prueba todavía | La aceptación se hace con la persona del rol Registra en el ambiente de prueba |
| C44 | Definir el nivel mínimo de servicio y cómo restablecerlo. (capítulo 51, Contingency Planning; página 660 del libro, 680 del PDF) | Nivel mínimo de servicio y restablecimiento: sin plan | Decisión pendiente | Ninguna |
| C45 | Evitar la copia y la distribución sin control de las hojas de cálculo operativas. (capítulo 60, Spreadsheet Design and Good Practice; página 704 del libro, 724 del PDF) | Marca de origen en cada descarga: línea arriba de los datos y hoja «Origen» con leyenda «Copia no controlada», persona, fecha y hora, filtros, versión y movimiento; fecha, hora y versión en el nombre del archivo (requisito R13) | Probado contra los flujos reales de prueba | `controles.test.js` «R13»; punta a punta G05, G06 y G08; contra los flujos reales FR11 |

## Aceptación

Requisito R14 (control C43). Antes de usar el sistema con datos reales, la persona que captura recorre los casos de `docs/Acta_de_aceptacion_del_usuario.md` en el ambiente de prueba. El acta llena se guarda en la carpeta de pruebas del proyecto, no en el repositorio.


## Pruebas antes de publicar (1 de diciembre de 2026)

La publicación en GitHub Pages depende de las pruebas unitarias, de las huellas de las bibliotecas, de la búsqueda de datos reales y de la prueba de punta a punta, que corren en GitHub. La prueba de punta a punta falló al principio en el ejecutor windows-latest porque git convertía a CRLF los finales de línea de las bibliotecas y su huella de integridad dejaba de coincidir; `.gitattributes` lo impide. Antes de crear cada etiqueta también se corre en el equipo con `python -X utf8 pruebas/e2e/prueba_e2e.py` y se anota el resultado en PROGRESO.md. La versión 1.0.0, con la pantalla de acceso, pasó 219 de 219 casos en el equipo.
