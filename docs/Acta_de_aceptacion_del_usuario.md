# Acta de aceptación del usuario que captura · Sistema comercial de ERA

Plantilla · Versión 1 · 30 de noviembre de 2026 · Elaboró: Leonardo Ramírez

Requisito R14 de la matriz de controles (control C43; *The Operational Auditing Handbook*, capítulo 49, página 654 del libro, 674 del PDF): antes de usar el sistema con datos reales, la persona que captura (rol Registra) recorre los casos en el ambiente de prueba y deja constancia de lo que funcionó y de los defectos. No es una validación de registros: es la confirmación de que el sistema le sirve para su trabajo.

Se llena una copia por cada versión que se acepta. La copia llena se guarda en la carpeta de pruebas del proyecto, no en el repositorio, porque lleva nombres de personas.

## Datos de la sesión

| Dato | Valor |
| --- | --- |
| Versión del sistema (pie de la descarga o `src/version.js`) | |
| Ambiente | Prueba (listas «Com…Prueba») |
| Fecha y hora de inicio y de fin | |
| Persona que captura (rol Registra) | |
| Persona que acompaña y registra los resultados | |
| Navegador y equipo | |

## Casos que se recorren

Resultado: «Funciona», «Funciona con observación» o «No funciona». Todo «No funciona» lleva su defecto en la tabla siguiente.

| Número | Caso | Qué se espera | Resultado | Observación |
| --- | --- | --- | --- | --- |
| 1 | Entrar con la cuenta de ERA | Se abre el tablero con el nombre y el rol en la cabecera | | |
| 2 | Alta de una cuenta nueva | Acuse con identificador, versión y movimiento | | |
| 3 | Alta de un contacto de esa cuenta | Se ve el aviso de privacidad; acuse con identificador | | |
| 4 | Alta de una oportunidad en «Identificado» | El formulario pide sólo lo de esa etapa; acuse | | |
| 5 | Mover la oportunidad a «Propuesta enviada» sin honorario | El formulario explica lo que exige la etapa y no guarda | | |
| 6 | Completar honorario, tipo de ingreso, fecha esperada y próximo paso | Probabilidad, anualizado y ponderado calculados; acuse con versión 2.0 | | |
| 7 | Registrar una actividad de la oportunidad | Aparece en Actividades y cambia «días sin contacto» | | |
| 8 | Alta de un contrato mensual | El anualizado es el mensual por 12 | | |
| 9 | Revisar el tablero con un filtro de responsable | Todas las gráficas y cifras cambian; cada cifra abre su detalle con el mismo total | | |
| 10 | Revisar «Renovaciones y alertas» | El contrato del caso 8 aparece en su plazo | | |
| 11 | Descargar Excel desde «Registros y descargas» | El archivo lleva la marca de origen y la hoja «Origen»; el nombre lleva fecha y hora | | |
| 12 | Dos personas editan la misma oportunidad | La segunda recibe el aviso de conflicto y puede cargar la versión vigente | | |
| 13 | Dejar la página sin tocar 15 minutos | Aviso un minuto antes; al cerrar, la pantalla queda sin datos | | |
| 14 | Reporte para Dirección | Se imprime en una hoja A4 | | |
| 15 | Caso propio de la persona que captura | | | |

## Defectos encontrados

| Número | Caso | Qué pasó | Gravedad (bloquea, molesta, cosmético) | Quién lo corrige | Estado |
| --- | --- | --- | --- | --- | --- |
| | | | | | |

## Decisión

| Opción | Marca |
| --- | --- |
| Se acepta la versión para usarse con datos reales | |
| Se acepta con los defectos anotados como pendientes | |
| No se acepta: se repite el acta con la versión corregida | |

| Firma | Nombre | Fecha |
| --- | --- | --- |
| Persona que captura (rol Registra) | | |
| Administrador del sistema | Leonardo Ramírez | |
