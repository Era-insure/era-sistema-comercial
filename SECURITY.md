# Seguridad del sistema comercial de ERA

Elaboró: Leonardo Ramírez · 30 de noviembre de 2026

## Cómo avisar de un problema de seguridad

No abras un asunto público en el repositorio. Escribe directamente al administrador del sistema (Leonardo Ramírez) por el correo de ERA, con la versión (`src/version.js`), la página y los pasos para reproducirlo. No incluyas datos de clientes ni de contactos en el aviso.

## Qué nunca va en el repositorio

| Elemento | Motivo |
| --- | --- |
| Datos del pipeline, de clientes o de contactos (libros de Excel, CSV, exportaciones) | Son datos comerciales confidenciales o personales; `.gitignore` excluye esos formatos y `pruebas/buscar_datos_reales.py` revisa cada cambio |
| Secretos de cliente, contraseñas, tokens o URL de flujos con firma (`sig=`) | La aplicación de una sola página no lleva secreto; los flujos usan autenticación de Microsoft Entra ID sin firma; `herramientas/configurar_flujos.py` y el front rechazan un URL con firma |
| Correos de personas | «Reportar un problema» toma el de quien atiende de la lista de personas que llega al iniciar sesión; la configuración sólo guarda su identificador en el sitio |
| Nombres reales de personas del pipeline | Los datos de demostración son inventados, con correos `@example.com` |

## Decisiones de seguridad del front

| Tema | Decisión |
| --- | --- |
| Autorización | La decide el flujo (personas permitidas en cada disparador y su propia lista de personas, con 403 `noAutorizado`) y SharePoint (las personas sólo leen); el front sólo muestra u oculta |
| Origen de las llamadas | Power Automate responde siempre `Access-Control-Allow-Origin: *` y no se puede restringir; la protección es el token de Entra ID con la audiencia de Power Automate y la lista de personas de cada flujo. El front no usa cookies ni `credentials: "include"` |
| Autenticación inyectada | `crearAutenticacionInyectada` en `src/auth.js` existe sólo para la prueba contra los flujos reales sin registro de la aplicación: exige una configuración `pruebaLocal` que ningún ambiente publicado tiene y se niega fuera de 127.0.0.1 o localhost. El token lo pone la prueba en la copia local y nunca se guarda en archivos |
| Política de seguridad de contenido | Scripts sólo del propio sitio (`script-src 'self'`), sin `unsafe-eval` ni scripts en línea; estilos en línea permitidos porque ApexCharts los inyecta |
| Texto capturado | Siempre como texto (`textContent`), nunca como HTML; una prueba revisa que el código no use `innerHTML` ni `eval` |
| Bibliotecas | Copias fijas en `vendor/` con integridad de subrecursos SHA-384 (`vendor/huellas.json`); `pruebas/verificar_huellas.py` las recalcula |
| Almacenamiento del navegador | Sólo el tema y si el menú queda fijo; MSAL guarda su sesión en `sessionStorage` |
| Sesión desatendida | Cierre por inactividad a los 15 minutos (configurable), con aviso un minuto antes; borra los datos de la pantalla y el token |
| Otra cuenta al renovar la sesión | Su token no se usa: nada se guarda a nombre de quien no lo escribió. La página lo avisa y se vuelve a cargar con la cuenta nueva; si hay algo escrito sin guardar, el navegador pregunta antes |
| Descargas | Se registran en Movimientos antes de generar el archivo; la clase de los datos decide qué se descarga; cada archivo lleva marca de origen y la leyenda «Copia no controlada» |

## Versiones con soporte

Sólo la última versión publicada desde `main` con su etiqueta. Una corrección de seguridad sigue el mismo control de cambios del README (rama, revisión, pruebas en verde, etiqueta y publicación aprobada).
