# Paleta homologada y movimiento del sistema comercial

Elaboró: Leonardo Ramírez · 28 de diciembre de 2026 · Versión del sistema: 1.10.0. Vale igual para la demostración y para producción: es el mismo código.

## Regla de la paleta

Los colores son los que se pidieron el 10 de diciembre de 2026 para homologar los sistemas: blanco #FFFFFF, índigo #140D56, morado #4B22F3, lila #6556FD y naranja #FC6F37. La regla del naranja, tal como llegó: «acción, alerta o decisión. Una sola señal por pieza».

| Color | Papel en la página |
| --- | --- |
| Índigo | Estructura y texto: menú, meta, títulos |
| Morado | Lo elegido y lo medido: filtro activo, enlaces, barras |
| Lila | Apoyo; sustituye al morado sobre fondo oscuro |
| Naranja | Lo que toca hacer ahora: el botón principal, uno por pantalla. Nunca es texto, insignia, borde de campo ni serie de una gráfica |
| Rojo, amarillo y verde | Sólo dicen el estado: semáforo, vencidos, avisos y errores |

## Dónde va el naranja

| Lugar | Señal naranja |
| --- | --- |
| Tablero general | La raya de la meta, si está registrada. Sin meta, ninguna | 
| Oportunidades | «Nueva oportunidad» |
| Cuentas | «Nueva cuenta» |
| Actividades | «Registrar actividad» |
| Renovaciones y alertas | Ninguna: lo vencido ya va en rojo |
| Nuevo registro | «Revisar y guardar» y, en el paso siguiente, «Confirmar y guardar» |
| Acuse | Ninguna: ya no hay nada que decidir. Lo que sigue va en morado con texto blanco |
| Registros y descargas | «Descargar Excel» |
| Reporte para Dirección | «Imprimir o guardar el reporte», fuera de la hoja |
| Ficha | Lo que casi siempre toca con ella: «Registrar actividad», «Renovar» o «Registrar el contrato»; en la ficha de una cifra, ninguna |
| Avisos | «Seguir trabajando», «Quitar todos», «Preparar el correo», «Volver a entrar» |
| Entrada | El contorno que se dibuja alrededor de «Iniciar sesión con Microsoft»: es lo que toca hacer. El botón conserva los colores de su guía de marca. Si algo falla, la salida: ese mismo botón, «Volver a cargar» o «Copiar mensaje para el administrador» |
| Menú y encabezado | Ninguna |

Un botón apagado no lleva naranja: queda en gris y se enciende cuando ya se puede decidir. «Confirmar y guardar» espera apagado 600 milisegundos.

## Valores

Desde la 1.9.0 los colores son los de la casa común (`vendor/diseno/era.css`, copia de `plataforma/diseno`). `ui/sistema.css` no define ninguno. Contraste medido con la fórmula de las Pautas de Accesibilidad para el Contenido Web 2.2: 4.5 a 1 o más para texto y 3 a 1 o más para marcas y bordes.

| Qué es | Valor | Claro | Oscuro | Contraste, claro y oscuro | Contra qué |
| --- | --- | --- | --- | --- | --- |
| Texto | `--casa-tinta` | #140D56 | #F3F2FB | 17.19 y 17.38 | la hoja |
| Texto de apoyo | `--casa-tinta-2` | #4A4580 | #BDB8DA | 8.56 y 10.14 | la hoja |
| Notas y títulos de columna | `--casa-tinta-3` | #5E5990 | #A6A0C8 | 6.35 y 7.80 | la hoja |
| Ligas | `--casa-liga` | #4B22F3 | #A99FFF | 7.44 y 8.35 | la hoja |
| Texto del marco | `--casa-marco-texto` | #FFFFFF | #FFFFFF | 17.19 y 17.19 | el marco índigo |
| Texto de apoyo del marco | `--casa-marco-texto-2` | #C9C4F5 | #C9C4F5 | 10.39 y 10.39 | el marco índigo |
| Texto del botón principal | `--casa-accion-texto` | #140D56 | #140D56 | 6.11 y 6.11 | el naranja |
| Texto de «lo que sigue» | `--casa-seguir-texto` | #FFFFFF | #FFFFFF | 7.44 y 4.88 | el morado |
| Barras | `--casa-marca` | #4B22F3 | #8F84FF | 7.44 y 6.35 | la hoja; basta 3 a 1 |
| Lo que puede entrar | `--casa-entra` | #7F73F5 | #8F84FF | 3.70 y 6.35 | la hoja; basta 3 a 1 |
| Borde de campos y botones | `--casa-control` | #8681AA | #736E9C | 3.66 y 4.08 | la hoja; basta 3 a 1 |
| Foco | `--casa-foco` | #4B22F3 | #A99FFF | 7.44 y 8.35 | la hoja; basta 3 a 1 |
| Vencido o error | `--casa-mal` | #C50F1F | #FF8A93 | 5.28 y 7.55 | su fondo |
| Por atender | `--casa-ojo` | #7A5900 | #F0C54A | 5.87 y 9.37 | su fondo |
| Bien | `--casa-bien` | #0E700E | #7BD17B | 5.54 y 8.29 | su fondo |

## Letra

Los títulos, las frases de cada sección y las cifras de la figura usan Poppins, con el archivo dentro del sitio (`vendor/diseno/letra/`, con su licencia). Las tablas, los botones, los formularios y el reporte usan Segoe UI Variable, que es más angosta.

## Movimiento

Cada dirección tiene un solo significado. Vertical: se cambió de sección, porque el menú es vertical. Horizontal: se avanzó o se regresó un paso. Desde la orilla derecha: se abrió una ficha, que vive ahí. Sin desplazamiento: es el mismo lugar con otros datos. Primero sale lo anterior y después llega lo nuevo, para que nunca se lean dos pantallas encimadas.

| Cambio | Qué se ve | Tiempo, en milisegundos | Zona que cambia |
| --- | --- | --- | --- |
| Elegir una sección, o ir a ella desde una liga | La nueva llega 32 píxeles desde abajo si está más abajo en el menú, o desde arriba | 100 de salida y 200 de llegada | `#principal` |
| Marca del menú | Viaja del renglón anterior al nuevo | 300 | `.casa-menu-marca-actual` |
| Abrir una ficha | El panel entra desde la derecha y el nombre o la cifra viaja a su título o a su total | 300; el velo, 200 | página |
| Cerrar una ficha | El panel sale por la derecha y el dato regresa a su renglón | 200; el dato, 300 | página |
| De una ficha a otra | El panel se queda y sólo cambia lo que dice | 100 y 200 | página, con la ficha aparte |
| Filtrar, cambiar de lista o de vista | El mismo lugar con otros datos, sin recorrido | 100 y 200 | la `.casa-zona` que cambia |
| Del formulario a la confirmación | Sale a la izquierda y llega desde la derecha | 100 y 200 | `#zonaRegistro` |
| «Volver a editar» y «Registrar otra» | Al revés: llega desde la izquierda | 100 y 200 | `#zonaRegistro` |
| De la confirmación al acuse | El mismo lugar: ahí termina | 100 y 200 | `#zonaRegistro` |
| Elegir un mes, una etapa o lo que falta en la figura | La figura se queda; abajo cambia la lista | 100 y 200 | `#tableroHoja` |
| Elegir una etapa en Oportunidades, o un plazo en Renovaciones, si su lista no se vería | El embudo o los plazos suben completos hasta que la lista queda a la vista | 300 | página |
| Escribir en el formulario una fecha, una etapa o un monto | La pieza crece, se achica o cambia de mes en la figura | 300 | la pieza |
| Guardar lo que se ve en la figura | La pieza cae en su mes | 300 | la pieza |
| La entrada, antes de iniciar sesión | Las dos piezas del rayo de ERA se juntan, y una luz baja por él, corre hasta el botón de Microsoft y dibuja su contorno. Detrás pasan despacio unos planos de luz | 820 para juntarse y 1,400 para llegar al botón | `#acceso` |
| De la entrada al sistema | El nombre y el logotipo viajan a su lugar en el menú y el índigo se recoge hasta el encabezado. Es una copia que no recibe clics | 440 | página |
| Cambio de tema, gráficas y velos | Un fundido o la ampliación de siempre | 200 a 250 | la que cambia |

- Quien pidió «reducir movimiento» en su equipo ve un fundido de 100 milisegundos, sin recorridos.
- La entrada es lo único que se mueve solo por más de cinco segundos. Por eso trae «Detener el movimiento», y se detiene al minuto de que nadie la usa. Adentro del sistema nada se mueve solo.
- Un navegador sin transiciones de vista cambia al instante: el contenido no depende del movimiento.
- Sólo cambia la zona necesaria: el menú, los filtros y las cifras siguen recibiendo clics.
- La dirección se escribe en `html` como `data-rumbo` (`fundirHacia` en `src/dom.js`) y la hoja decide el recorrido, en `vendor/diseno/era.css`. La biblioteca de `vendor/movimiento` no se modificó.

## Máquina del tiempo (versión 1.8.0)

«Ver otro día», «Comparar» y la historia de la ficha son el módulo común de `vendor/tiempo`, copiado sin cambios. Sus colores y su movimiento son los de este documento: `vendor/diseno/era.css` los pone en los valores `--era-t-…`. Sólo existe con la API y sólo la ve el rol Administra.

| Parte | Color | Contraste, claro y oscuro |
| --- | --- | --- |
| Cinta | Índigo en los dos temas, como el menú | texto blanco: 17.19; texto de apoyo #C9C4F5: 10.39 |
| Días con cambios y foco, sobre la cinta | #A99FFF | 7.44 |
| «Volver a hoy», sobre la cinta | Lila; con el cursor encima, morado | texto blanco: 4.88 y, con el cursor, 7.44. El botón contra la cinta: 3.52 |
| Lo que no se pudo leer, sobre la cinta | #FF8A93 | 7.62 |
| «Comparar» al cambiar las fechas | `--brand` | texto blanco: 7.44 y 4.88 |
| Cifra elegida, barras de la comparación y paso que se está viendo en la historia | `--brand` y `--bar` | tarjeta: 7.44 y 3.56 |
| Borde de botones y campos de la comparación | #6B6790 | tarjeta: 5.29 y 3.28 |

En otro día sólo se consulta. Por eso la cinta, la comparación y las fichas no llevan naranja, y cada pantalla conserva a lo más una señal:

| Pantalla | Señal naranja |
| --- | --- |
| Tablero en otro día | la raya de la meta, igual que en hoy |
| Reporte para Dirección en otro día | «Imprimir o guardar el reporte», igual que en hoy |
| Las demás secciones en otro día y las siete al comparar | ninguna |
| Ficha en otro día | ninguna. Si ese día el registro todavía no existía, el botón que lleva al día en que se creó |

El movimiento es el del mapa; no hay ninguno nuevo:

| Cambio | Qué se ve | Tiempo, en milisegundos | Zona que cambia |
| --- | --- | --- | --- |
| Elegir otro día o volver a hoy | El mismo lugar con otros datos, sin recorrido | 100 y 200 | la `.casa-zona` que cambia |
| Abrir una comparación, cambiar sus fechas o dejarla | El mismo lugar con otros datos, sin recorrido | 100 y 200 | `#principal` |
| Filtrar al comparar | El mismo lugar con otros datos, sin recorrido | 100 y 200 | `#v-comparacion` |
| Cambiar de sección en otro día o al comparar | Vertical, como desde el menú | 100 y 200 | `#principal` |
| «Ver ese día» y «Volver a hoy» con la ficha abierta | De una ficha a otra: el panel se queda y cambia lo que dice | 100 y 200 | página, con la ficha aparte |
| Elegir otra cifra al comparar | Su explicación cambia en su lugar, sin recorrido, y la marca viaja a la cifra elegida | 100 y 200; la marca, 300 | `.era-c-explica` |
| Abrir o cerrar la cinta | Aparece o se va en su lugar | 200 | la cinta |
| Arrastrar la línea o reproducir los cambios | Los datos cambian al instante, para poder recorrerlos | 0 | ninguna |

## Cómo se comprueba

| Prueba | Qué revisa |
| --- | --- |
| `pruebas/unitarias/paleta.test.js` | Ningún archivo de la página escribe un color fuera de la casa común, y el naranja nunca es una barra |
| PAL-01 en `pruebas/e2e/prueba_e2e.py` | Cada pantalla trae a lo más una señal naranja, y es su acción, en claro y en oscuro |
| PAL-02 | El reporte impreso desde el tema oscuro sale con texto índigo sobre blanco |
| P-01, P-04 y P-04-b en `pruebas/e2e/prueba_diseno_movimiento.py` | La entrada: el contraste de su texto en cada estado, que la luz llegue al botón, que se pueda detener, que no se mueva con «reducir movimiento» y que al abrir no tape el sistema |
| MV-01 a MV-33 en `pruebas/e2e/prueba_diseno_movimiento.py` | Cada transición: su zona, su dirección, su duración y su curva, leídas del navegador, con y sin «reducir movimiento» |
| CM-09, CM-10, CM-14, CM-17, Z03 y J14 | Colores de las gráficas, de las cifras y del reporte |
| T111, T116 y T117 en `comercial/pruebas_locales/recorrido_tiempo.py` | La máquina del tiempo, en claro y en oscuro: contraste de todo su texto y a lo más una señal naranja por pantalla |
| T150 a T152, en el mismo recorrido | Cada transición de la máquina del tiempo: su zona, su dirección, su duración y su curva, con y sin «reducir movimiento» |
