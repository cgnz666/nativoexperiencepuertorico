/* ==========================================
   DATOS DE LOS TOURS PARA BUSCADORES
   Lee tours.json y reescribe en tours.html el bloque
   JSON-LD que está entre las dos marcas tours-schema.
   Corre después de actualizar-tours.mjs, así que los
   buscadores ven los mismos tours y precios que la página.
   Sin duración (no se publica) ni calificación.
   ========================================== */

import { readFile, writeFile } from "node:fs/promises";

const SITIO = "https://nativoexperiencepuertorico.com/";
const INICIO = "<!-- tours-schema:inicio -->";
const FIN = "<!-- tours-schema:fin -->";

const datos = JSON.parse(await readFile("tours.json", "utf8"));
const html = await readFile("tours.html", "utf8");

const a = html.indexOf(INICIO);
const b = html.indexOf(FIN);
if (a < 0 || b < a) {
  console.error("tours.html no tiene las marcas tours-schema.");
  process.exit(1);
}

const lista = {
  "@context": "https://schema.org",
  "@type": "ItemList",
  name: "Tours by Nativo Experience Puerto Rico",
  url: SITIO + "tours.html",
  numberOfItems: datos.tours.length,
  itemListElement: datos.tours.map((tour, i) => {
    const reserva = String(tour.bookingUrl || "").replace(/\?partialView=1$/, "");
    const viaje = {
      "@type": "TouristTrip",
      name: tour.title,
      description: tour.excerpt,
      url: SITIO + "tours.html",
      provider: {
        "@type": "TravelAgency",
        name: "Nativo Experience Puerto Rico",
        url: SITIO,
      },
    };
    if (tour.photos?.length) viaje.image = tour.photos[0];
    if (tour.places?.length) {
      viaje.itinerary = {
        "@type": "ItemList",
        itemListElement: tour.places.map((lugar, j) => ({
          "@type": "ListItem",
          position: j + 1,
          item: { "@type": "Place", name: lugar },
        })),
      };
    }
    if (typeof tour.price === "number" && tour.price > 0) {
      viaje.offers = {
        "@type": "AggregateOffer",
        lowPrice: tour.price.toFixed(2),
        priceCurrency: tour.currency || "USD",
        url: reserva || SITIO + "tours.html",
      };
    }
    return { "@type": "ListItem", position: i + 1, item: viaje };
  }),
};

const bloque =
  INICIO +
  '\n<script type="application/ld+json">\n' +
  JSON.stringify(lista, null, 2).replace(/</g, "\\u003c") +
  "\n</script>\n" +
  FIN;

const nuevo = html.slice(0, a) + bloque + html.slice(b + FIN.length);
if (nuevo === html) {
  console.log("Datos de tours para buscadores: sin cambios.");
} else {
  await writeFile("tours.html", nuevo, "utf8");
  console.log(`Datos de tours para buscadores: ${datos.tours.length} tours.`);
}
