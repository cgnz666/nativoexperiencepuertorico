/* ==========================================
   UN ENLACE PROPIO POR TOUR
   Lee tours.json y escribe tour/<nombre>/index.html para
   cada uno. Esa página es corta: lleva el nombre, el resumen
   y la foto del tour para la vista previa de WhatsApp,
   Facebook o iMessage (que no ejecutan JavaScript), y manda
   a la persona a tours.html con ese tour ya abierto.

   Los nombres viven en enlaces-tours.json, por id. Una vez
   compartido, un enlace no debe cambiar: no se renombran
   aunque Bókun cambie el título. Un tour nuevo recibe el
   suyo solo, sacado del título.

   Corre después de actualizar-tours.mjs.
   ========================================== */

import { mkdir, readFile, writeFile } from "node:fs/promises";

const SITIO = "https://nativoexperiencepuertorico.com/";
const NOMBRES = "scripts/enlaces-tours.json";
const GENERAL = {
  title: "Tours in Puerto Rico",
  excerpt:
    "Every tour and experience Nativo Experience runs across Puerto Rico, from waterfalls and coffee farms to Old San Juan and the south coast.",
  foto: SITIO + "assets/og/nativo-la-perla-1200x630.jpg",
  ancho: 1200,
  alto: 630,
};

const datos = JSON.parse(await readFile("tours.json", "utf8"));
const nombres = JSON.parse(await readFile(NOMBRES, "utf8"));

const escapar = (texto) =>
  String(texto ?? "").replace(
    /[&<>"]/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]
  );

const nombreDe = (titulo) =>
  titulo
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, 50)
    .replace(/^-+|-+$/g, "");

/* WhatsApp descarta las fotos pesadas: se pide un recorte
   apaisado moderado, y más chico si es PNG, que pesa más */
function fotoDe(tour) {
  const original = tour.photos?.[0];
  if (!original) return GENERAL;
  const base = original.split("?")[0];
  const [ancho, alto] = /\.png$/i.test(base) ? [600, 315] : [800, 420];
  return { foto: `${base}?w=${ancho}&h=${alto}&mode=crop`, ancho, alto };
}

function pagina({ nombre, titulo, resumen, imagen, destino }) {
  const t = escapar(titulo);
  const r = escapar(resumen);
  const f = escapar(imagen.foto);
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${t} | Nativo Experience Puerto Rico</title>
<meta name="description" content="${r}">
<meta name="robots" content="noindex, follow">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Nativo Experience Puerto Rico">
<meta property="og:title" content="${t}">
<meta property="og:description" content="${r}">
<meta property="og:url" content="${SITIO}tour/${nombre}/">
<meta property="og:image" content="${f}">
<meta property="og:image:width" content="${imagen.ancho}">
<meta property="og:image:height" content="${imagen.alto}">
<meta property="og:image:alt" content="${t}">
<meta property="og:locale" content="en_US">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" type="image/png" sizes="32x32" href="/assets/favicon-32.png">
<script>
location.replace("${destino}" + (location.search ? "${destino.includes("?") ? "&" : "?"}" + location.search.slice(1) : ""));
</script>
<style>
body{margin:0;padding:48px 24px;color:#fff;background:#032833;font:17px/1.6 Manrope,system-ui,sans-serif}
a{color:#9ff3ff}
</style>
</head>
<body>
<h1>${t}</h1>
<p>${r}</p>
<p><a href="${escapar(destino)}">See this tour</a></p>
</body>
</html>
`;
}

async function escribir(ruta, texto) {
  const antes = await readFile(ruta, "utf8").catch(() => null);
  if (antes === texto) return 0;
  await writeFile(ruta, texto, "utf8");
  return 1;
}

/* Nombre para los tours nuevos, sin repetir ninguno */
for (const tour of datos.tours) {
  if (!nombres[tour.id]) {
    const base = nombreDe(tour.title) || "tour";
    const usado = Object.values(nombres).includes(base);
    nombres[tour.id] = usado ? `${base}-${tour.id}` : base;
    console.log(`Enlace nuevo: tour/${nombres[tour.id]}/`);
  }
  tour.slug = nombres[tour.id];
}

let cambios = 0;
cambios += await escribir(NOMBRES, JSON.stringify(nombres, null, 2) + "\n");
cambios += await escribir("tours.json", JSON.stringify(datos, null, 2) + "\n");

const porId = new Map(datos.tours.map((tour) => [String(tour.id), tour]));

/* Un tour que ya no está en Bókun conserva su enlace: quien lo
   tenga guardado cae en el catálogo y no en una página de error */
for (const [id, nombre] of Object.entries(nombres)) {
  const tour = porId.get(id);
  await mkdir(`tour/${nombre}`, { recursive: true });
  cambios += await escribir(
    `tour/${nombre}/index.html`,
    pagina({
      nombre,
      titulo: tour?.title || GENERAL.title,
      resumen: tour?.excerpt || GENERAL.excerpt,
      imagen: tour ? fotoDe(tour) : GENERAL,
      destino: tour ? `/tours.html?tour=${nombre}` : "/tours.html",
    })
  );
}

console.log(`Enlaces de tours: ${porId.size} tours, ${cambios} archivos cambiados.`);
