# Paleta homologada y movimiento del sistema comercial

Elaboró: Leonardo Ramírez · 23 de diciembre de 2026 · Versión del sistema: 1.7.0. Vale igual para la demostración y para producción: es el mismo código.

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
| Tablero general | la marca «Meta: 6,000» sobre el índigo: es lo que falta alcanzar. Nada más |
| Oportunidades | ninguna: ahí se consulta y se filtra |
| Cuentas | «Nueva cuenta» |
| Actividades | «Registrar actividad» |
| Renovaciones y alertas | ninguna: lo vencido ya va en rojo |
| Nuevo registro | «Revisar y guardar» y, en el paso siguiente, «Confirmar y guardar» |
| Acuse | ninguna: ya no hay nada que decidir. «Registrar otra» va en morado con texto blanco (7.44) y el verde queda solo |
| Registros y descargas | «Descargar Excel» |
| Reporte para Dirección | «Imprimir o guardar el reporte», fuera de la hoja. Dentro no hay naranja: ahí está el semáforo |
| Ficha | «Editar»; en la ficha de una cifra, ninguna |
| Avisos | «Seguir trabajando», «Quitar filtros», «Preparar el correo», «Volver a entrar» |
| Acceso, menú y cabecera | ninguna. Si al entrar algo falla, la salida: «Reintentar», «Volver a cargar» o «Copiar la solicitud» |

Un botón apagado no lleva naranja: queda en gris y se enciende cuando ya se puede decidir. «Confirmar y guardar» espera apagado 600 milisegundos.

## Valores

Contraste medido con la fórmula de las Pautas de Accesibilidad para el Contenido Web 2.2: 4.5 a 1 o más para texto y 3 a 1 o más para marcas de una gráfica.

| Valor en `ui/sistema.css` | Claro | Oscuro | Contraste, claro y oscuro |
| --- | --- | --- | --- |
| `--era-morado`, `--brand`, `--tblr-primary` | #4B22F3 | #6556FD | texto blanco encima: 7.44 y 4.88 |
| `--tblr-primary-rgb` | 75,34,243 | 101,86,253 | el mismo color |
| `--era-morado-hover`, `--tblr-primary-darken` | #3A17C9 | #4B22F3 | blanco: 9.79 y 7.44 |
| `--era-indigo` | #140D56 | #140D56 | blanco: 17.19 |
| `--era-naranja` | #FC6F37 | #FC6F37 | índigo encima: 6.11. Contra blanco, 2.81: nunca texto ni línea fina sobre blanco |
| `--era-naranja-hover` | #EE5A1E | #EE5A1E | índigo encima: 5.01 |
| `--text`, `--tblr-body-color`, `--tblr-heading-color` | #140D56 | #F3F2FB | tarjeta: 17.19 y 15.63 |
| `--text-2`, `--tblr-secondary-color` | #4A4580 | #BDB8DA | tarjeta: 8.56 y 9.12 |
| `--text-3`, `--tblr-secondary` | #5E5990 | #A6A0C8 | fondo: 5.86 y 7.80 |
| `--bg`, `--tblr-body-bg` | #F6F5FC | #0E0C1C | fondo |
| `--surface`, `--tblr-bg-surface` | #FFFFFF | #1A1730 | tarjeta |
| `--surface-2`, `--track`, `--tblr-bg-surface-secondary` | #F3F1FF | #231F3F | `--text-3` encima: 5.70 y 6.33 |
| `--tblr-bg-forms` | #FFFFFF | #0E0C1C | texto: 17.19 y 17.38 |
| `--border` y `--border-soft` | #DEDAF3, #EBE8F8 | #35304F, #2B2645 | separadores; no informan |
| `--hover` | #4B22F3 al 6 % | #6556FD al 14 % | sobre la tarjeta |
| `--brand-text` | #4B22F3 | #A99FFF | tarjeta: 7.44 y 7.52 |
| `--brand-soft` | #6556FD al 11 % | #6556FD al 11 % | `--brand-text` encima: 6.41 y 6.76 |
| `--brand-border` | #6556FD al 45 % | #6556FD al 45 % | borde de apoyo |
| `--bar` | #4B22F3 | #6556FD | tarjeta: 7.44 y 3.56 |
| `--bar-dim` | #4B22F3 al 28 % | #6556FD al 40 % | barra no elegida |
| `--focus` | #4B22F3 | #A99FFF | tarjeta: 7.44 y 7.52; sobre índigo siempre #A99FFF: 7.44 |
| `--danger` y sus fondos | #C50F1F | #FF8A93 | su fondo: 5.28 y 7.47 |
| `--ok` y sus fondos | #0E700E | #7BD17B | su fondo: 5.54 y 8.51 |
| `--warn` | #7A5900 | #F0C54A | su fondo: 5.87 y 8.15 |
| `--warn-bg` y `--warn-border` | #E8B200 al 14 y 55 % | #E8B200 al 14 y 55 % | texto índigo encima: 15.64 |
| `--closed` y sus fondos | #5E5990, base #6B6790 | #BDB8DA | su fondo: 5.59 y 8.33 |
| `--shadow` | índigo al 18 % | negro al 50 % | sombra |
| `--g-actuales` | #4B22F3 | #6556FD | número blanco: 7.44 y 4.88 |
| `--g-prospectos` | #140D56 | #D3CCFF | su número, blanco e índigo: 17.19 y 11.34 |
| `--g-aliados` | #6B6790 | #6B6790 | número blanco: 5.29 |
| `--meta-asegurado` y `--meta-marca` | #140D56 | #F3F2FB | pista: 15.42 y 11.21 |
| `--meta-potencial` | #6556FD | #8F84FF | pista: 4.38 y 4.10 |
| `--meta-pista` | #F3F1FF | #35304F | pista |
| `--era-amarillo` | #E8B200 | #E8B200 | número índigo: 8.84 |

El amarillo del semáforo pasó de #E09B12 a #E8B200 porque el anterior casi no se distinguía del naranja de la marca: la separación entre los dos era de 11.3 (el mínimo es 15) y ahora es de 16.2.

Los valores del tema oscuro sólo valen en pantalla: la hoja impresa sale clara aunque el sistema esté en tema oscuro.

## Letra de los títulos

Los títulos de sección, de avisos y de la pantalla de acceso usan Poppins, la misma del manual, con el archivo dentro del sitio (`ui/letra/`, con su licencia). Las tablas, cifras, botones, formularios y el reporte conservan Segoe UI, que es más angosta.

## Movimiento

Cada dirección tiene un solo significado. Vertical: se cambió de sección, porque el menú es vertical. Horizontal: se avanzó o se regresó un paso. Desde la orilla derecha: se abrió una ficha, que vive ahí. Sin desplazamiento: es el mismo lugar con otros datos. Primero sale lo anterior y después llega lo nuevo, para que nunca se lean dos pantallas encimadas.

| Cambio | Qué se ve | Tiempo, en milisegundos | Zona que cambia |
| --- | --- | --- | --- |
| Elegir una sección, o ir a ella desde una liga | La nueva llega 32 píxeles desde abajo si está más abajo en el menú, o desde arriba | 100 de salida y 200 de llegada | `#principal` |
| Marca del menú | Viaja del renglón anterior al nuevo | 300 | `.sc-indicador` |
| Abrir una ficha | El panel entra desde la derecha y el nombre o la cifra viaja a su título o a su total | 300; el velo, 200 | página |
| Cerrar una ficha | El panel sale por la derecha y el dato regresa a su renglón | 200; el dato, 300 | página |
| De una ficha a otra | El panel se queda y sólo cambia lo que dice | 100 y 200 | página, con la ficha aparte |
| Filtrar, cambiar de lista o de vista | El mismo lugar con otros datos, sin recorrido | 100 y 200 | `.zona` o `#opTabla` |
| Del formulario a la confirmación | Sale a la izquierda y llega desde la derecha | 100 y 200 | `#zonaRegistro` |
| «Volver a editar» y «Registrar otra» | Al revés: llega desde la izquierda | 100 y 200 | `#zonaRegistro` |
| De la confirmación al acuse | Crece de 0.96 a 1 en su lugar: ahí termina | 100 y 250 | `#zonaRegistro` |
| Cambio de tema, acceso, gráficas y velos | Sin cambio frente a la versión 1.6.0 | 200 a 250 | la de antes |

- Quien pidió «reducir movimiento» en su equipo ve un fundido de 100 milisegundos, sin recorridos.
- Un navegador sin transiciones de vista cambia al instante: el contenido no depende del movimiento.
- Sólo cambia la zona necesaria: el menú, los filtros y las cifras siguen recibiendo clics.
- La dirección se escribe en `html` como `data-rumbo` (`fundirHacia` en `src/dom.js`) y la hoja decide el recorrido, al final de `ui/sistema.css`. La biblioteca de `vendor/movimiento` no se modificó.

## Cómo se comprueba

| Prueba | Qué revisa |
| --- | --- |
| `pruebas/unitarias/paleta.test.js` | Ningún archivo conserva los colores anteriores; las gráficas usan los mismos valores que la hoja de estilos y nunca el naranja |
| PAL-01 en `pruebas/e2e/prueba_e2e.py` | Cada pantalla trae a lo más una señal naranja, y es su acción, en claro y en oscuro |
| PAL-02 | El reporte impreso desde el tema oscuro sale con texto índigo sobre blanco |
| MV-01 a MV-33 en `pruebas/e2e/prueba_diseno_movimiento.py` | Cada transición: su zona, su dirección, su duración y su curva, leídas del navegador, con y sin «reducir movimiento» |
| CM-09, CM-10, CM-14, CM-17, Z03 y J14 | Colores de las gráficas, de las cifras y del reporte |
