# Traspaso: tema de Halloween (octubre 2026)

Estado: código funcionando en la rama local `halloween`, **sin commit y sin publicar**. Lo que falta es una pasada de diseño más exigente. Este documento no lleva tarifas ni datos privados.

## Qué se pidió

Decorar el sitio con un tema de Halloween, temporal y ligero (hasta el 31 de octubre de 2026), para promover el recorrido de temporada **Ponce Halloween Night at the Haunted Castillo Serrallés** (producto Bókun 1326391, desde $316.00). Contenido del sitio en inglés.

## Archivos que C ya entregó (no hace falta recopilarlos de nuevo)

Solo se pueden abrir desde una sesión local en la Mac de C (una sesión en la nube no llega a esa carpeta; si es el caso, decirlo y parar):

| Archivo | Ruta completa | Qué es |
|---|---|---|
| Video de referencia | `/Users/celeste/Documents/Nativo Experience/Mercadeo/_plantillas/referencia halloween decor 1.mp4` | 5 s, vertical: pared de televisores retro en blanco y negro con fotos de Halloween y el texto "Happy Halloween" en amarillo |
| PDF de referencia | `/Users/celeste/Documents/Nativo Experience/Mercadeo/_plantillas/referencia halloween decor 2.pdf` | 6 láminas: Spooky Night (cara en alto contraste), Trick or Treat (televisor naranja y pincel), lápida rosa con telarañas, polaroid con fantasmas, Haunt Fest (salpicaduras y esqueleto), Horror Night (letra gótica sobre rojo) |

Notas prácticas: en esta Mac no hay `ffmpeg` ni `pdftoppm`. Para ver el PDF se renderiza con Swift y PDFKit, y para los fotogramas del video con Swift y AVFoundation (ver la memoria `capturas-sin-playwright`). Los fotogramas del video y las láminas ya renderizadas se perdieron al cerrar la sesión (estaban en una carpeta temporal), así que hay que volver a generarlos.

Los datos del recorrido **no** vienen de archivos: se leen de Bókun. Producto 1326391, ficha pública del canal `7fab5ffc-1687-4220-aff5-7a5a1f460898`:
`https://widgets.bokun.io/online-sales/7fab5ffc-1687-4220-aff5-7a5a1f460898/experience/1326391?partialView=1`
(búsqueda por texto: POST a `https://widgets.bokun.io/widgets/7fab5ffc-1687-4220-aff5-7a5a1f460898/search?currency=USD&lang=en_GB` con `textFilter.text = "halloween"`). Las fotos están copiadas en `assets/halloween/`.

C también dijo que el tour está publicado en las OTA, pero no encontré sus enlaces públicos: pedírselos si se quiere enlazar alguna.

## Estilo tomado de las referencias

De ellas se tomó: carbón casi negro, hueso o crema y un acento naranja quemado; semitono, grano de papel, televisor retro y polaroid; telarañas, murciélagos, calavera, lápida; titulares condensados pesados y tipografía de máquina de escribir para datos. Si el diseñador tiene acceso a esa carpeta, que las mire de nuevo: hay margen para acercarse más (calavera y lápida no se dibujaron, no hay polaroid, el titular no tiene textura de pincel).

## Qué hay hecho

| Pieza | Dónde |
|---|---|
| Interruptor por fecha: el `<head>` de las 5 páginas añade `html.halloween` solo antes del 1 nov 2026 y carga las fuentes Anton y Special Elite | script inline en `index/tours/services/about/contact.html` |
| Todo el estilo, bajo `html.halloween` o `.halloween-only` | `halloween.css` |
| Sección `#halloween` del home (texto, lista, precio, botón de Bókun, televisor retro con 4 fotos en blanco y negro) | `index.html`, antes de `.tour-sections-background` |
| Pastilla "Halloween season" bajo los botones del hero | `index.html` |
| Tira de aviso sobre la lista de tours | `tours.html` |
| Tour en primer lugar con etiqueta "Halloween special", solo en temporada | `tours.js` (`TEMPORADA`, `datosDe`, `ordenar`) |
| Telaraña y murciélago (SVG lineales) | `assets/halloween/web.svg`, `bat.svg` |
| 4 fotos de la ficha de Bókun | `assets/halloween/*.jpg` |

Fuera de temporada el sitio queda idéntico al anterior (comprobado con captura). Para apagarlo antes: quitar el bloque `<script>` de Halloween de los `<head>`.

## Qué falta o se puede mejorar (diseño)

1. **Más personalidad ilustrada.** Hoy es composición correcta pero poco memorable. Faltan una ilustración propia del castillo o de la lápida, la calavera, y un titular con textura (pincel o tinta) como en la referencia 2.
2. **Hero.** Solo lleva una pastilla. Se puede añadir telarañas en las esquinas sobre el video, con velo suficiente para no perder contraste del texto blanco (ver reglas aprendidas en CLAUDE.md).
3. **Transición** entre el hero turquesa y la sección carbón: es un corte seco. Una franja de semitono o una silueta de colinas con murciélagos podría suavizarlo.
4. **Fotos.** Las 4 son del banco de Bókun: dos son de noche y dos son diurnas o de archivo, y en blanco y negro pierden mucho. Idealmente, fotos propias de la noche del tour.
5. **Tira de tours** (`.hw-tira`): correcta pero plana.
6. **Revisar a 768 px** la sección y la tira, y el contraste de `.hw-kicker` (naranja sobre carbón) a 15 px.

## Pendientes de C (no de diseño)

- **El producto no está en la lista de productos 110434 de Bókun** (C dijo que lo agregaría). Hasta entonces `scripts/actualizar-tours.mjs` no lo trae. Por ahora hay una entrada escrita a mano en `tours.json` con la misma forma que genera el script; el flujo nocturno la sobrescribe, y si el producto no está en la lista, la tarjeta desaparece. La sección del home no depende de eso (el botón usa su propio enlace).
- **Duración en Bókun dice "1 hour"**, pero el recorrido sale por la tarde y regresa de noche. El sitio no publica duraciones, pero conviene corregirlo en Bókun y en las OTA.
- **Fechas y horarios** del recorrido: no constan en los datos públicos. El sitio solo dice "Halloween season" y "Oct 31 season".
- **Enlaces de las OTA**: no se encontraron listados públicos; no hay botón a ninguna OTA.
- **Procedencia de las 4 fotos** (el repo es público): confirmar que son propias o de licencia libre.

## Antes de publicar (CLAUDE.md)

Capturas de 390, 768 y 1440 px en dos rondas, consola limpia, revisión independiente, subir `?v=` (ya están `halloween.css?v=20261012` y `tours.js?v=20261012`), y autorización de C antes del commit.
