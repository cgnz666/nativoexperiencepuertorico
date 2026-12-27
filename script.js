/* ==========================================
MENÚ MÓVIL
========================================== */

const menuButton = document.querySelector('.menu-toggle');
const navigation = document.querySelector('.primary-nav');

if (menuButton && navigation) {
  menuButton.addEventListener('click', () => {
    const isOpen = navigation.classList.toggle('open');
    menuButton.setAttribute('aria-expanded', String(isOpen));
  });

  navigation.querySelectorAll('a').forEach(link =>
    link.addEventListener('click', () => {
      navigation.classList.remove('open');
      menuButton.setAttribute('aria-expanded', 'false');
    })
  );
}


/* ==========================================
IR A UNA SECCIÓN

El sitio ya no usa scroll-behavior:smooth en el CSS:
con él, el navegador lanzaba animaciones propias al
cargar una página con #seccion, y un roce del ratón
o del trackpad las cortaba a medio camino. Ahora:

1 · Al llegar desde otra página (index.html#contact),
    se salta directo a la sección, sin animación, y se
    vuelve a colocar cuando cargan fuentes y fotos, que
    empujan el contenido. Un roce pequeño no lo cancela:
    solo si la persona se desplaza de verdad (más de
    150 px, dedo o teclado) se la deja donde está.

2 · Los enlaces dentro de la misma página se deslizan
    suave, pero solo cuando alguien los pulsa. El salto
    al contenido principal sigue siendo el del navegador,
    que además mueve el foco.
========================================== */

(function () {
  const menosMovimiento = window.matchMedia("(prefers-reduced-motion: reduce)");

  const id = decodeURIComponent(window.location.hash.slice(1));
  const destino = id && document.getElementById(id);

  /* About y la tortuga tienen página propia. Un marcador o un
     enlace viejo a index.html#about o #story se lleva allí. */
  if (!destino && (id === "about" || id === "story")) {
    window.location.replace("about.html" + (id === "story" ? "#story" : ""));
    return;
  }

  if (destino) {
    let desplazado = 0;

    window.addEventListener(
      "wheel",
      function (evento) {
        desplazado += Math.abs(evento.deltaY);
      },
      { passive: true }
    );

    ["touchmove", "keydown"].forEach(function (tipo) {
      window.addEventListener(
        tipo,
        function () {
          desplazado = Infinity;
        },
        { once: true, passive: true }
      );
    });

    const colocar = function () {
      if (desplazado <= 150) {
        destino.scrollIntoView({ block: "start", behavior: "auto" });
      }
    };

    colocar();

    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(colocar);
    }

    window.addEventListener("load", function () {
      colocar();
      window.setTimeout(colocar, 400);
      window.setTimeout(colocar, 1200);
    });
  }

  document.addEventListener("click", function (evento) {
    const enlace = evento.target.closest("a[href*='#']");

    if (
      !enlace ||
      enlace.classList.contains("salto-al-contenido") ||
      evento.defaultPrevented ||
      evento.button !== 0 ||
      evento.metaKey ||
      evento.ctrlKey ||
      evento.shiftKey ||
      enlace.pathname !== window.location.pathname
    ) {
      return;
    }

    const seccion = enlace.hash
      ? document.getElementById(decodeURIComponent(enlace.hash.slice(1)))
      : null;

    if (!seccion) {
      return;
    }

    evento.preventDefault();

    seccion.scrollIntoView({
      block: "start",
      behavior: menosMovimiento.matches ? "auto" : "smooth"
    });

    if (window.location.hash !== enlace.hash) {
      window.history.pushState(null, "", enlace.hash);
    }
  });
})();


/* ==========================================
CARRUSELES DE LAS TARJETAS

Lo usan las tarjetas destacadas del HTML y también
las tarjetas de tours que se crean desde tours.js,
por eso la función se expone en window.
========================================== */

function iniciarCarruseles(raiz) {
  const galerias = (raiz || document).querySelectorAll(
    "[data-featured-slideshow]"
  );

  /* Si el sistema pide menos movimiento, las tarjetas se quedan
     con su primera foto. Solas no se mueven. */
  const menosMovimiento = window.matchMedia(
    "(prefers-reduced-motion: reduce)"
  ).matches;

  galerias.forEach(function (galeria) {
    /* Una galería ya iniciada no se vuelve a iniciar:
       duplicaría los puntos y los temporizadores. */
    if (galeria.dataset.carruselIniciado === "si") {
      return;
    }

    const laminas = Array.from(
      galeria.querySelectorAll(".tour-card-slide")
    );

    const contenedorDePuntos = galeria.querySelector(
      ".tour-card-dots"
    );

    if (laminas.length < 2 || !contenedorDePuntos) {
      return;
    }

    galeria.dataset.carruselIniciado = "si";

    let actual = 0;
    let temporizador = null;
    let enPantalla = true;
    let enMarcha = false;

    /* Las láminas que no son la primera llegan sin src,
       con la dirección guardada en data-lazy. Así una
       tarjeta pide una sola foto hasta que el carrusel
       avanza, en vez de las ocho de golpe. */
    function cargar(lamina) {
      if (lamina && lamina.dataset.lazy) {
        lamina.addEventListener(
          "error",
          function () {
            lamina.dataset.rota = "si";
          },
          { once: true }
        );

        lamina.src = lamina.dataset.lazy;
        delete lamina.dataset.lazy;
      }
    }

    const retrasoInicial = Number(galeria.dataset.delay) || 0;

    /* Cada cuánto cambia la foto. En la portada las fotos ocupan
       toda la pantalla y van más despacio (data-intervalo). */
    const intervalo = Number(galeria.dataset.intervalo) || 4500;

    const puntos = laminas.map(function (_, indice) {
      const punto = document.createElement("span");

      punto.className = "tour-card-dot";

      if (indice === 0) {
        punto.classList.add("is-active");
      }

      contenedorDePuntos.appendChild(punto);

      return punto;
    });

    function mostrar(siguiente) {
      cargar(laminas[siguiente]);
      cargar(laminas[(siguiente + 1) % laminas.length]);

      laminas[actual].classList.remove("is-active");
      puntos[actual].classList.remove("is-active");

      actual = siguiente;

      laminas[actual].classList.add("is-active");
      puntos[actual].classList.add("is-active");
    }

    function avanzar() {
      /* Se busca la siguiente lámina que esté lista. Una que
         falló se salta para siempre; una que todavía no llegó
         se salta solo esta vuelta, y le tocará más adelante.
         Así una foto lenta o rota nunca congela la tarjeta. */
      for (let salto = 1; salto <= laminas.length; salto++) {
        const siguiente = (actual + salto) % laminas.length;
        const lamina = laminas[siguiente];

        if (lamina.dataset.rota) {
          continue;
        }

        cargar(lamina);

        if (lamina.complete && lamina.naturalWidth > 0) {
          mostrar(siguiente);
          return;
        }
      }
    }

    function arrancar() {
      if (menosMovimiento || window.carruselesPausados) {
        return;
      }

      /* Quiere girar aunque ahora no se vea: al volver a la
         pantalla, el observador la arranca */
      enMarcha = true;

      if (!enPantalla) {
        return;
      }

      window.clearInterval(temporizador);
      temporizador = window.setInterval(avanzar, intervalo);
      galeria.temporizadorDelCarrusel = temporizador;
    }

    galeria.reanudarCarrusel = arrancar;

    function pausar() {
      window.clearInterval(temporizador);
    }

    /* Fuera de pantalla la galería no gira. En tours hay más de
       veinte: todas a la vez agotaban la memoria de la GPU del
       teléfono y Chrome pintaba fotos vacías o fuera del marco. */
    if ("IntersectionObserver" in window) {
      galeria.observadorDelCarrusel = new IntersectionObserver(
        function (entradas) {
          enPantalla = entradas[0].isIntersecting;

          if (!enPantalla) {
            pausar();
          } else if (enMarcha) {
            arrancar();
          }
        },
        { rootMargin: "200px 0px" }
      ).observe(galeria);
    }

    /* En tours la galería vive dentro de una ventana, no de una
       tarjeta: con el ratón encima, las fotos también se paran */
    const tarjeta = galeria.closest(".tour-card, .ventana-tour");

    /* En la portada cada tour ocupa la pantalla entera: casi
       siempre tiene el ratón encima y las fotos no pasarían nunca.
       Ahí no se paran (queda el botón de pausa general). */
    if (tarjeta && !galeria.closest("#home")) {
      tarjeta.addEventListener("mouseenter", pausar);
      tarjeta.addEventListener("mouseleave", arrancar);
    }

    if (menosMovimiento || window.carruselesPausados) {
      return;
    }

    /* La segunda foto se adelanta, para que el primer
       cambio no se vea vacío */
    cargar(laminas[1]);

    galeria.arranqueDelCarrusel = window.setTimeout(function () {
      enMarcha = true;

      /* Fuera de pantalla no avanza ni pide más fotos */
      if (enPantalla) {
        avanzar();
        arrancar();
      }
    }, intervalo + retrasoInicial);
  });
}

/* Al repintar una lista, los carruseles anteriores hay que
   pararlos: si no, sus temporizadores siguen vivos apuntando
   a tarjetas que ya no están en la página. */
function detenerCarruseles(raiz) {
  (raiz || document)
    .querySelectorAll("[data-featured-slideshow]")
    .forEach(function (galeria) {
      window.clearInterval(galeria.temporizadorDelCarrusel);
      window.clearTimeout(galeria.arranqueDelCarrusel);

      if (galeria.observadorDelCarrusel) {
        galeria.observadorDelCarrusel.disconnect();
      }
    });
}

/* Interruptor general de las fotos que rotan solas. Hace falta
   para quien necesita parar el movimiento para poder leer, y no
   tiene activada la preferencia del sistema. */
function alternarCarruseles(pausar) {
  window.carruselesPausados = pausar;

  document
    .querySelectorAll("[data-featured-slideshow]")
    .forEach(function (galeria) {
      if (pausar) {
        window.clearInterval(galeria.temporizadorDelCarrusel);
        window.clearTimeout(galeria.arranqueDelCarrusel);
      } else if (galeria.reanudarCarrusel) {
        galeria.reanudarCarrusel();
      }
    });
}

window.iniciarCarruseles = iniciarCarruseles;
window.detenerCarruseles = detenerCarruseles;
window.alternarCarruseles = alternarCarruseles;

document.addEventListener("DOMContentLoaded", function () {
  const interruptor = document.querySelector("[data-pausar-fotos]");

  if (!interruptor) {
    return;
  }

  interruptor.addEventListener("click", function () {
    const pausar = interruptor.getAttribute("aria-pressed") !== "true";

    alternarCarruseles(pausar);

    interruptor.setAttribute("aria-pressed", String(pausar));
    interruptor.textContent = pausar
      ? "Resume photo slideshows"
      : "Pause photo slideshows";
  });
});

document.addEventListener("DOMContentLoaded", function () {
  iniciarCarruseles(document);
});


/* El año del pie se pone solo. En el HTML va escrito uno de
   verdad, así que si esto no llega a correr tampoco se ve un
   hueco. */

document.addEventListener("DOMContentLoaded", function () {
  const anio = String(new Date().getFullYear());

  document.querySelectorAll("[data-anio]").forEach(function (hueco) {
    hueco.textContent = anio;
  });
});


/* ==========================================
CARRUSEL DE RESEÑAS · CINTA

La tira corre sola, despacio y sin parar, como una
cinta transportadora. Detrás de las reseñas va una
copia de todas (oculta a lectores de pantalla y al
teclado); al terminar la primera vuelta, el scroll
salta hacia atrás exactamente una vuelta y el salto
no se ve, porque la copia es idéntica.

El desplazamiento sigue siendo el del navegador: la
tira se arrastra con el dedo. Al leer (ratón encima,
foco, dedo) se para, y retoma al soltar. Con
"reducir movimiento" no corre sola.
========================================== */

function iniciarCarruselDeResenas() {
  const marco = document.querySelector("[data-review-carousel]");

  if (!marco) {
    return;
  }

  const pista = marco.querySelector(".review-track");
  const anterior = marco.querySelector(".review-arrow-prev");
  const siguiente = marco.querySelector(".review-arrow-next");
  const tarjetas = Array.from(pista.querySelectorAll(".review-card"));

  if (tarjetas.length < 2) {
    return;
  }

  const menosMovimiento = window.matchMedia(
    "(prefers-reduced-motion: reduce)"
  );

  /* Píxeles por segundo: lo bastante lento para leer al paso */
  const VELOCIDAD = 32;

  tarjetas.forEach(function (tarjeta) {
    const copia = tarjeta.cloneNode(true);

    copia.setAttribute("aria-hidden", "true");
    copia.inert = true;
    pista.appendChild(copia);
  });

  let posicion = 0;
  let ultimoCuadro = null;
  let cuadro = null;
  let enPantalla = true;
  let pausas = 0;
  let pausaDeFlecha = null;

  /* Una vuelta es la distancia de la primera reseña a su copia.
     Se mide del DOM, porque el ancho cambia con la pantalla y
     con el tamaño de letra del sistema. */
  function vuelta() {
    return pista.children[tarjetas.length].offsetLeft - tarjetas[0].offsetLeft;
  }

  function paso() {
    return tarjetas[1].offsetLeft - tarjetas[0].offsetLeft;
  }

  function envolver(valor) {
    const largo = vuelta();

    if (largo <= 0) {
      return valor;
    }

    return ((valor % largo) + largo) % largo;
  }

  function mover(ahora) {
    /* Si otra cosa movió la tira (una flecha, la rueda), la
       cinta sigue desde ahí en vez de devolverla a su sitio */
    if (Math.abs(pista.scrollLeft - posicion) > 2) {
      posicion = pista.scrollLeft;
    }

    if (ultimoCuadro !== null) {
      const segundos = Math.min((ahora - ultimoCuadro) / 1000, 0.1);

      posicion = envolver(posicion + VELOCIDAD * segundos);
      pista.scrollLeft = posicion;
    }

    ultimoCuadro = ahora;
    cuadro = window.requestAnimationFrame(mover);
  }

  function corre() {
    return (
      !menosMovimiento.matches &&
      enPantalla &&
      !document.hidden &&
      pausas === 0 &&
      pausaDeFlecha === null
    );
  }

  function actualizar() {
    if (corre()) {
      if (cuadro === null) {
        posicion = pista.scrollLeft;
        ultimoCuadro = null;
        cuadro = window.requestAnimationFrame(mover);
      }
    } else if (cuadro !== null) {
      window.cancelAnimationFrame(cuadro);
      cuadro = null;
    }
  }

  /* Cada motivo para pararse suma uno y resta uno al acabar,
     así el ratón encima y el foco no se pisan entre sí. */
  function pausar() {
    pausas += 1;
    actualizar();
  }

  function soltar() {
    pausas = Math.max(0, pausas - 1);
    actualizar();
  }

  /* Las flechas mueven una reseña con un deslizamiento suave y
     la cinta retoma cuando termina. Hacia atrás desde el
     principio, se salta antes una vuelta hacia delante para
     que haya reseñas a la izquierda. */
  function mover1(sentido) {
    window.clearTimeout(pausaDeFlecha);
    pausaDeFlecha = 0;
    actualizar();

    if (sentido < 0 && pista.scrollLeft < paso()) {
      pista.scrollLeft += vuelta();
    }

    pista.scrollBy({
      left: sentido * paso(),
      behavior: menosMovimiento.matches ? "instant" : "smooth"
    });

    pausaDeFlecha = window.setTimeout(function () {
      pausaDeFlecha = null;
      actualizar();
    }, 1600);
  }

  anterior.addEventListener("click", function () {
    mover1(-1);
  });

  siguiente.addEventListener("click", function () {
    mover1(1);
  });

  marco.addEventListener("mouseenter", pausar);
  marco.addEventListener("mouseleave", soltar);
  marco.addEventListener("focusin", pausar);
  marco.addEventListener("focusout", soltar);

  /* Con el dedo no hay mouseleave: al soltar, la cinta espera
     un momento antes de retomar, para acabar la frase. */
  pista.addEventListener("pointerdown", function (evento) {
    if (evento.pointerType !== "mouse") {
      pausar();
    }
  });

  function retomarTrasTocar(evento) {
    if (evento.pointerType !== "mouse") {
      window.setTimeout(soltar, 2500);
    }
  }

  pista.addEventListener("pointerup", retomarTrasTocar);
  pista.addEventListener("pointercancel", retomarTrasTocar);

  /* Si el visitante arrastra más allá de la primera vuelta, la
     tira salta atrás una vuelta para que nunca se acabe. */
  pista.addEventListener("scroll", function () {
    const largo = vuelta();

    /* Mientras corre una flecha no se toca: la flecha hacia
       atrás parte justo de más allá de la vuelta */
    if (
      cuadro === null &&
      pausaDeFlecha === null &&
      largo > 0 &&
      pista.scrollLeft >= largo
    ) {
      pista.scrollLeft -= largo;
    }
  });

  document.addEventListener("visibilitychange", actualizar);

  if ("IntersectionObserver" in window) {
    new IntersectionObserver(
      function (entradas) {
        entradas.forEach(function (entrada) {
          enPantalla = entrada.isIntersecting;
        });

        actualizar();
      },
      { threshold: 0.2 }
    ).observe(marco);
  }

  /* Al cambiar el ancho cambia la vuelta: se reencaja la posición */
  window.addEventListener("resize", function () {
    posicion = envolver(pista.scrollLeft);
    pista.scrollLeft = posicion;
  });

  menosMovimiento.addEventListener("change", actualizar);

  actualizar();
}

document.addEventListener("DOMContentLoaded", function () {
  iniciarCarruselDeResenas();
});


/* ==========================================
LÁMINAS: SECCIONES CON FONDO QUE SE QUEDAN QUIETAS

El hero y el bloque de la selva se quedan fijos y la
sección siguiente les pasa por encima, como el hero de
servicios. Muchas son más altas que la pantalla: si se
fijaran arriba desde el principio, la siguiente taparía
su parte de abajo antes de verla. Por eso cada una se
fija cuando su borde de abajo toca el de la pantalla
(top negativo), y las que caben, bajo la cabecera.

Ese top depende del alto de la sección y de la pantalla,
así que lo calcula JS. Sin JS no hay clase "laminas" y
todo se desplaza normal.
========================================== */

(function () {
  const laminas = document.querySelectorAll(".lamina");
  const cabecera = document.querySelector(".site-header");

  if (!laminas.length) {
    return;
  }

  function ajustar() {
    const alto = cabecera ? cabecera.offsetHeight : 0;

    laminas.forEach(function (lamina) {
      const top = Math.min(alto, window.innerHeight - lamina.offsetHeight);
      lamina.style.setProperty("--lamina-top", top + "px");
    });
  }

  ajustar();
  document.documentElement.classList.add("laminas");

  window.addEventListener("resize", ajustar);
  window.addEventListener("load", ajustar);

  // Las fotos y las fuentes que llegan tarde cambian el alto
  if ("ResizeObserver" in window) {
    const observador = new ResizeObserver(ajustar);
    laminas.forEach(function (lamina) {
      observador.observe(lamina);
    });
  }
})();


/* ==========================================
APARICIONES Y VIDEO DE ABOUT

Las piezas con data-aparece reciben is-visible la
primera vez que entran en pantalla (la tortuga que se
arma, el marco del video). La clase animar en <html>
activa esas transiciones en CSS; sin IntersectionObserver
o con "reducir movimiento" no se pone y todo se ve quieto.

El video de About no lleva autoplay: se reproduce solo
mientras se ve y se pausa al salir, para no gastar datos
ni batería. Con "reducir movimiento" se queda en su
imagen fija.
========================================== */

(function () {
  const menosMovimiento = window.matchMedia(
    "(prefers-reduced-motion: reduce)"
  ).matches;
  // El cierre (Let's Plan) sube escalonado en el home y en servicios
  const piezas = document.querySelectorAll(
    "[data-aparece], .cierre-texto > *, .cierre-dibujo"
  );
  const video = document.querySelector(".about-video");

  if (!("IntersectionObserver" in window)) {
    if (video && !menosMovimiento) {
      video.play().catch(function () {});
    }
    return;
  }

  if (!menosMovimiento && piezas.length) {
    document.documentElement.classList.add("animar");

    const alEntrar = new IntersectionObserver(
      function (entradas) {
        entradas.forEach(function (entrada) {
          if (entrada.isIntersecting) {
            entrada.target.classList.add("is-visible");
            alEntrar.unobserve(entrada.target);
          }
        });
      },
      { threshold: 0.25 }
    );

    piezas.forEach(function (pieza) {
      // Escalonado entre hermanos, sin pasar de cinco pasos
      const hermanos = Array.prototype.indexOf.call(
        pieza.parentElement.children,
        pieza
      );
      pieza.style.setProperty("--aparece-i", Math.min(hermanos, 4));
      alEntrar.observe(pieza);
    });
  }

  if (video && !menosMovimiento) {
    new IntersectionObserver(
      function (entradas) {
        entradas.forEach(function (entrada) {
          if (entrada.isIntersecting) {
            video.play().catch(function () {});
          } else {
            video.pause();
          }
        });
      },
      { threshold: 0.15 }
    ).observe(video);
  }
})();


/* ==========================================
PLEGABLES SEGÚN EL ANCHO

En el celular, "See what's included" y Good to know en
servicios, y "What to expect" en los tours destacados,
van plegados. En escritorio van abiertos y
fijos: el mismo <details> se abre y su <summary> deja de
responder, para no tener el texto escrito dos veces.

Corre en cuanto se lee el archivo (va al final del body),
no en DOMContentLoaded, para que el escritorio no pinte
primero todo cerrado y luego salte. Servicios lo carga
antes que services.js por lo mismo. La clase svc-folds
avisa al CSS de que ya puede esconder los <summary>: sin
JS se quedan visibles y todo se puede abrir a mano.
========================================== */

(function () {
  const folds = document.querySelectorAll(".svc-fold, .tour-fold");
  const desktop = window.matchMedia("(min-width: 1024px)");
  let wasDesktop = null;

  if (!folds.length) {
    return;
  }

  // Solo actúa al cruzar el corte: en el celular, esconder la barra
  // de direcciones también dispara resize y no debe cerrar nada.
  function sync() {
    if (desktop.matches === wasDesktop) {
      return;
    }

    wasDesktop = desktop.matches;

    folds.forEach(function (fold) {
      const summary = fold.querySelector("summary");

      fold.open = desktop.matches;

      if (desktop.matches) {
        summary.setAttribute("tabindex", "-1");
      } else {
        summary.removeAttribute("tabindex");
      }
    });
  }

  folds.forEach(function (fold) {
    fold.querySelector("summary").addEventListener("click", function (event) {
      if (desktop.matches) {
        event.preventDefault();
      }
    });
  });

  sync();
  document.documentElement.classList.add("svc-folds");

  // resize y no el change de matchMedia: en Safari 13 o anterior,
  // matchMedia no tiene addEventListener
  window.addEventListener("resize", sync);
})();


/* ==========================================
COMPARTIR UN TOUR

El botón Share, junto a Book Now, en la portada y en Tours.
Cada tour tiene su enlace: /tour/<nombre>/ (los escribe
scripts/enlaces-tours.mjs).

En el celular abre la hoja de compartir del teléfono. En la
computadora, o si el navegador no la tiene (el de dentro de
Instagram, por ejemplo), copia el enlace y el botón lo dice.
========================================== */

(function () {
  const SITIO = "https://nativoexperiencepuertorico.com/";
  const tactil = window.matchMedia("(hover: none) and (pointer: coarse)");
  const avisos = new WeakMap();
  let voz = null;

  /* El aviso para lectores de pantalla: la zona tiene que existir
     antes de escribir en ella, por eso se crea al cargar */
  if (document.querySelector("[data-compartir], [data-tours-grid]")) {
    voz = document.createElement("p");
    voz.className = "solo-lectores";
    voz.setAttribute("role", "status");
    document.body.appendChild(voz);
  }

  function avisar(boton) {
    const texto = boton.querySelector(".compartir-texto");

    window.clearTimeout(avisos.get(boton));
    boton.classList.add("copiado");
    texto.textContent = "Link copied";

    if (voz) {
      voz.textContent = "Link copied";
    }

    avisos.set(
      boton,
      window.setTimeout(function () {
        boton.classList.remove("copiado");
        texto.textContent = "Share";

        if (voz) {
          voz.textContent = "";
        }
      }, 2500)
    );
  }

  /* Sin permiso de portapapeles queda el método viejo, y si
     tampoco funciona se enseña el enlace para copiarlo a mano */
  function copiarALaAntigua(enlace) {
    const campo = document.createElement("textarea");
    let copiado = false;

    campo.value = enlace;
    campo.setAttribute("readonly", "");
    campo.style.cssText = "position:absolute;left:-9999px;top:" + window.scrollY + "px";
    document.body.appendChild(campo);
    campo.select();

    try {
      copiado = document.execCommand("copy");
    } catch (error) {
      copiado = false;
    }

    campo.remove();
    return copiado;
  }

  async function copiar(boton, enlace) {
    let copiado = false;

    try {
      await navigator.clipboard.writeText(enlace);
      copiado = true;
    } catch (error) {
      copiado = copiarALaAntigua(enlace);
      boton.focus({ preventScroll: true });
    }

    if (copiado) {
      avisar(boton);
    } else {
      window.prompt("Copy this link:", enlace);
    }
  }

  document.addEventListener("click", async function (evento) {
    const boton = evento.target.closest("[data-compartir]");

    if (!boton) {
      return;
    }

    const enlace = SITIO + "tour/" + boton.dataset.compartir + "/";

    if (tactil.matches && navigator.share) {
      try {
        await navigator.share({ title: boton.dataset.titulo, url: enlace });
        return;
      } catch (error) {
        /* Cerrar la hoja sin compartir no es un fallo, ni tocar
           dos veces con la hoja ya abierta */
        if (
          error &&
          (error.name === "AbortError" || error.name === "InvalidStateError")
        ) {
          return;
        }
      }
    }

    copiar(boton, enlace);
  });
})();
