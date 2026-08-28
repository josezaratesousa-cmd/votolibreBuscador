/* ============================================================
   Bloom — grafo radial expandible (d3 v7).

   El grafo arranca en la provincia con sus distritos. Doble clic
   en un nodo AÑADE sus hijos al mismo grafo sin cerrar lo que ya
   está abierto; otro doble clic lo repliega. Así se puede llegar
   de provincia a mesa dentro de una sola vista.

   Los niveles 4 (centro) y 5 (mesa) no están en el JSON estático:
   se piden a api/nodo.php la primera vez que se despliegan.

   Parámetros de fuerza heredados de peru2026/anomalias/js/app.js.
   ============================================================ */
import {
  estado, nodo, validos, ganador, pct, margen, participacion,
  pintura, renido, hijosVisibles, seleccionar, alternarGrupo, navegar, cadena,
  setEtiqueta, setTamano, alternarExpandido, colapsarTodo, agregarHijos, marcar
} from '../nucleo/estado.js';
import { fmt, f1, color, esc, capaFlotante } from '../nucleo/util.js';
import { HIJOS, NIVEL, NIVEL_HOJA } from '../nucleo/config.js';
import { mostrarTip, moverTip, ocultarTip } from './mapa.js';
import { cargarHijos } from '../nucleo/datos.js';
import * as C from '../nucleo/conjunto.js';
import * as G from '../nucleo/grafo_conjunto.js';
import { suscribir } from '../nucleo/estado.js';

let wrap, nada, cargador, cargadorTxt, lienzo, chips, sub, migas, btnColapsar, btnReacomodar,
    btnFiltro, btnFiltroTxt, sim = null;
const cargando = new Set();   // ids con una peticion de hijos en vuelo

/* Cuando se ve una unidad "en contexto" solo interesa SU linea de padres:
   con los hermanos de cada nivel el grafo se llenaba de tios y primos y la
   ruta dejaba de leerse. Aqui van los ids que pueden dibujarse; vacio =
   sin restriccion. */
let caminoUnico = null;
let cadenaVista = null;   // ids de la cadena de padres, para pintarla aparte
/* Nodos que el usuario ha desplegado a mano dentro de una vista en
   contexto. Sus hijos se dibujan aunque no estuvieran en la ruta: la
   restricción se AMPLÍA con lo que se abre, no se levanta entera. */
const abiertoManual = new Set();
/* Unidad que sostiene el contenido en una vista en contexto: cierra la
   columna de ascendencia, para que la línea termine en ella y sus hijos
   salgan a su derecha en vez de rodearla. */
let anclaVista = null;
/* El filtro se acaba de fijar para la vista que se está pintando: el
   reinicio por cambio de raíz no debe llevárselo por delante. */
let filtroFresco = false;
const R_ACTA = 13;        // las actas no escalan: son documentos, no magnitudes
/* El techo del encuadre automatico es bajo a proposito -- un grafo de pocos
   nodos ampliado al maximo se ve disperso. Pero cuando el usuario PIDE
   ajustar, quiere llenar el panel: ahi el techo sube. */
let ajustePedido = false;

/* ── memoria del lienzo ─────────────────────────────────────────
   El grafo se comporta como un tablero: lo ya colocado no se mueve.
   `pos` guarda dónde quedó cada nodo (lo arrastres tú o lo coloque la
   simulación) y `escala` guarda el nivel de zoom. Al desplegar una rama,
   los nodos existentes entran fijados (fx/fy) y solo los nuevos se
   simulan. Se vacía al cambiar de provincia o de cargo.
   ─────────────────────────────────────────────────────────────── */
const pos = new Map();
let escala = 1;              // zoom del grafo, con los botones + y -
let ancla = null;            // desplazamiento del grafo dentro del SVG
let escalaBase = 1;          // ajuste automático al contenedor
let claveLienzo = null;

export function reacomodar() {
  pos.clear(); escala = 1; ancla = null;
  pintar();
}

/** Reencuadra sin mover nada: al cambiar el tamaño del lienzo. */
/**
 * Aviso de trabajo en curso. Expandir una rama grande pide cientos de nodos
 * al API y el lienzo se queda quieto: sin esto parece colgado.
 */
export function mostrarCargador(activo, texto) {
  if (!cargador) return;
  if (texto) cargadorTxt.textContent = texto;
  cargador.hidden = !activo;
}

/**
 * Vuelve al grafo completo: quita el filtro de "solo esta ruta".
 *
 * La restricción se limpiaba al cambiar de raíz, pero al ver el conjunto
 * entero la raíz es la misma que al ver una de sus unidades -- la consulta
 * --, así que se quedaba puesta y el botón amarillo seguía mostrando la
 * única unidad que se había mirado antes.
 */
export function verTodo() {
  filtroFresco = false;
  caminoUnico = null;
  cadenaVista = null;
  anclaVista = null;
  abiertoManual.clear();
}

export function reencuadrar() { ancla = null; pintar(); }   // re-ajusta al nuevo tamaño

export function montar(cont) {
  cont.innerHTML = `
    <div class="bloom-wrap" id="bloomWrap">
      <nav class="bw-migas" id="bwMigas" aria-label="Ruta del bloom">
        <span class="mg-ruta" id="bwRuta"></span>
        <span class="mg-conteo" id="bwSub"></span>
      </nav>
      <div class="bw-head">
        <div class="bc-group">
          <span class="bc-label">Nodo</span>
          <select class="bc-select" id="selEtiq">
            <option value="pct">% del ganador</option>
            <option value="part">Participación</option>
            <option value="padron">Padrón</option>
            <option value="margen">Margen</option>
            <option value="ninguno">Sin etiqueta</option>
          </select>
        </div>
        <div class="bc-group">
          <span class="bc-label">Tamaño</span>
          <select class="bc-select" id="selTam">
            <option value="votos" selected>Votos</option>
            <option value="padron">Padrón</option>
            <option value="votantes">Votantes</option>
            <option value="participacion">% participación</option>
            <option value="perdido">Nulos y blancos</option>
            <option value="pct_perdido">% perdido</option>
            <option value="igual">Uniforme</option>
          </select>
        </div>
        <button class="bc-colapsar" id="btnColapsar" hidden>Replegar todo</button>
        <button class="bc-colapsar" id="btnReacomodar" hidden>Reacomodar</button>
        <div class="bc-filtro">
          <button class="bc-desplegable" id="btnFiltro" aria-expanded="false" aria-haspopup="true">
            <span id="btnFiltroTxt">Candidatos</span><i aria-hidden="true">▾</i>
          </button>
          <div class="bc-panel" id="chips" hidden></div>
        </div>
      </div>
      <div class="bw-canvas">
        <div id="lienzo"></div>
        <div class="bloom-cargando" id="bloomCargando" hidden>
          <svg viewBox="-60 -60 120 120" width="118" height="118">
            <g class="bc-rama">
              <line x1="0" y1="0" x2="0"   y2="-38"/>
              <line x1="0" y1="0" x2="36"  y2="-12"/>
              <line x1="0" y1="0" x2="22"  y2="31"/>
              <line x1="0" y1="0" x2="-22" y2="31"/>
              <line x1="0" y1="0" x2="-36" y2="-12"/>
              <circle cx="0"   cy="-38" r="7"  style="--i:0"/>
              <circle cx="36"  cy="-12" r="5.5" style="--i:1"/>
              <circle cx="22"  cy="31"  r="6.5" style="--i:2"/>
              <circle cx="-22" cy="31"  r="5"  style="--i:3"/>
              <circle cx="-36" cy="-12" r="6"  style="--i:4"/>
            </g>
            <circle class="bc-centro" cx="0" cy="0" r="12"/>
          </svg>
          <span id="bloomCargandoTxt">Construyendo el grafo…</span>
        </div>
        <div class="zoomer zoomer-bloom">
          <button class="zbtn" id="bZoomMas" aria-label="Acercar" title="Acercar">+</button>
          <button class="zbtn" id="bZoomMenos" aria-label="Alejar" title="Alejar">−</button>
          <button class="zbtn" id="bZoomFit" aria-label="Ajustar al panel" title="Ajustar al panel"><svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><rect x="2.2" y="3.2" width="11.6" height="9.6" rx="1.6"/><circle cx="8" cy="8" r="1.7" fill="currentColor" stroke="none"/></svg></button>
          <button class="zbtn" id="btnMaxBloom" aria-label="Pantalla completa" title="Pantalla completa">⛶</button>
        </div>
        <div class="acciones-bloom">
          <button class="zbtn" id="bGuardar" aria-label="Guardar vista"
                  title="Guardar vista en un archivo"><svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M8 2v7M5.2 6.4 8 9.2l2.8-2.8M2.8 11.4v1.3a1 1 0 0 0 1 1h8.4a1 1 0 0 0 1-1v-1.3"/></svg></button>
          <button class="zbtn" id="bAbrir" aria-label="Abrir vista"
                  title="Abrir una vista guardada"><svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M8 13.2V6.2M5.2 8.8 8 6l2.8 2.8M2.8 3.4V2.1a1 1 0 0 1 1-1h8.4a1 1 0 0 1 1 1v1.3"/></svg></button>
          <input type="file" id="bArchivo" accept=".json,application/json" hidden>
        </div>
      </div>
    </div>`;
  wrap = cont.querySelector('#bloomWrap');

  nada = document.createElement('div');
  nada.className = 'bloom-nada';
  cont.appendChild(nada);
  nada.addEventListener('click', e => {
    if (e.target.closest('#nadaBuscar')) document.getElementById('btnBuscar')?.click();
    if (e.target.closest('#nadaVer')) document.querySelector('.cj-graficar')?.click();
  });
  lienzo = cont.querySelector('#lienzo');
  cargador = cont.querySelector('#bloomCargando');
  cargadorTxt = cont.querySelector('#bloomCargandoTxt');
  chips = cont.querySelector('#chips');
  sub = cont.querySelector('#bwSub');
  migas = cont.querySelector('#bwRuta');
  cont.querySelector('#bwMigas').addEventListener('click', e => {
    const b = e.target.closest('[data-ir]');
    if (b) navegar(b.dataset.ir);
  });
  btnColapsar = cont.querySelector('#btnColapsar');
  btnReacomodar = cont.querySelector('#btnReacomodar');
  cont.querySelector('#selEtiq').onchange = e => setEtiqueta(e.target.value);
  cont.querySelector('#selTam').onchange = e => setTamano(e.target.value);
  btnColapsar.onclick = colapsarTodo;

  // guardar / abrir la vista
  cont.querySelector('#bGuardar').onclick = () => descargar(estadoVista());
  const archivo = cont.querySelector('#bArchivo');
  cont.querySelector('#bAbrir').onclick = () => { archivo.value = ''; archivo.click(); };
  archivo.onchange = () => {
    const f = archivo.files && archivo.files[0];
    if (!f) return;
    const lector = new FileReader();
    lector.onload = () => {
      try { aplicarVista(JSON.parse(lector.result)); }
      catch (e) { aviso('No se pudo leer el archivo: ' + e.message); }
    };
    lector.readAsText(f);
  };
  btnReacomodar.onclick = reacomodar;
  const zoomear = f => {
    escala = Math.min(3, Math.max(.35, escala * f));
    ancla = null;            // al cambiar el zoom se vuelve a anclar
    pintar();
  };
  cont.querySelector('#bZoomMas').onclick = () => zoomear(1.25);
  cont.querySelector('#bZoomMenos').onclick = () => zoomear(1 / 1.25);
  // ajustar: vuelve al factor automático que llena el panel
  cont.querySelector('#bZoomFit').onclick = () => {
    // pedir ajustar es pedir que LLENE: se sube el techo solo para este
    // dibujado y se centra la vista, que si no queda donde estuviera
    ajustePedido = true;
    escala = 1; ancla = null;
    pintar();
    ajustePedido = false;
    lienzo.scrollTo({
      left: (lienzo.scrollWidth - lienzo.clientWidth) / 2,
      top: (lienzo.scrollHeight - lienzo.clientHeight) / 2,
      behavior: 'smooth',
    });
  };
  cont.querySelector('#btnMaxBloom').onclick = () =>
    document.dispatchEvent(new CustomEvent('vl-max', { detail: 'bloom' }));
  btnFiltro = cont.querySelector('#btnFiltro');
  btnFiltroTxt = cont.querySelector('#btnFiltroTxt');
  btnFiltro.onclick = e => { e.stopPropagation(); abrirFiltro(chips.hidden); };
  chips.addEventListener('click', e => {
    e.stopPropagation();                       // marcar no cierra el panel
    const t = e.target.closest('[data-todos]');
    if (t) { estado.ocultos.clear(); if (t.dataset.todos === 'no') todosFuera(); pintar(); return; }
    const c = e.target.closest('[data-c]');
    if (c) alternarGrupo(+c.dataset.c);
  });
}

/* ── color de rama ──────────────────────────────────────────────
   Cada nodo desplegado recibe un color propio que comparte con los
   enlaces hacia sus hijos, para seguir de un vistazo de dónde cuelga
   cada rama cuando hay varias abiertas a la vez.

   No es aleatorio de verdad: se deriva del id con un hash. Si fuera
   Math.random el color cambiaría en cada repintado (filtrar, cambiar
   de métrica, redimensionar) y la referencia visual se perdería.
   Son tonos saturados, distintos de los pasteles de las candidaturas.
   ────────────────────────────────────────────────────────────────── */
const PALETA_RAMA = ['#0CA678', '#7048E8', '#E8590C', '#1098AD',
                     '#D6336C', '#5C940D', '#F08C00', '#4263EB'];
function colorRama(id) {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return PALETA_RAMA[h % PALETA_RAMA.length];
}

/* ── medidas por profundidad ────────────────────────────────── */
/**
 * Qué magnitud dibuja el tamaño del nodo.
 *
 * "Votos" y "padrón" son casi proporcionales -- vota entre el 60 y el 90%
 * del censo -- asi que el grafo salia practicamente igual con las dos y el
 * selector no parecia hacer nada. Las que de verdad cambian la forma del
 * grafo son las que NO crecen con el tamaño de la unidad: la participacion
 * y el porcentaje perdido reparten por comportamiento, no por poblacion.
 */
const valorDe = n => {
  switch (estado.tamanoNodo) {
    case 'padron':        return n.el || 0;
    case 'votantes':      return n.em || 0;
    case 'participacion': return participacion(n) || 0;
    case 'perdido':       return (n.bl || 0) + (n.nl || 0);
    case 'pct_perdido': {
      const t = validos(n) + (n.bl || 0) + (n.nl || 0);
      return t ? 100 * ((n.bl || 0) + (n.nl || 0)) / t : 0;
    }
    default:              return validos(n);
  }
};
const BASE  = [0, 8, 6.5, 5.5, 4.5, 4];
const RANGO = [0, 14, 10, 8, 6.5, 5];
const tope = d => Math.min(d, 5);

const etiqueta = n => {
  switch (estado.etiquetaNodo) {
    case 'ninguno': return '';
    case 'pct':     return Math.round(pct(n)) + '%';
    case 'part':    return Math.round(participacion(n)) + '%';
    case 'margen':  return Math.round(margen(n));
    default:        return n.el >= 1000 ? Math.round(n.el / 1000) + 'k' : n.el;
  }
};

/**
 * Ruta del bloom: Panamá › provincia › distrito › …
 * Es la misma cadena de ancestros que usa el sidebar, pero aquí sirve
 * para volver atrás sin tener que ir al mapa.
 */
function pintarMigas(raiz) {
  const c = cadena(raiz.id);
  if (c[0] && c[0].esBusqueda) {
    // el conjunto no pertenece a la jerarquia territorial: se muestra la
    // consulta que lo genero y una salida explicita al mapa
    // el mismo trazo de lupa que el resto de la interfaz, no el emoji --
    // se ve distinto segun el sistema operativo y no encaja con el resto
    const LUPA = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" '
      + 'stroke="currentColor" stroke-width="2" stroke-linecap="round" '
      + 'stroke-linejoin="round" aria-hidden="true" style="vertical-align:-2px">'
      + '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.35-4.35"/></svg>';
    migas.innerHTML =
      `<button data-ir="PA">Panamá</button><span class="sep">›</span>` +
      c.map((n, i) => i === c.length - 1
        ? `<span class="actual">${LUPA} ${esc(n.nombre)}</span>`
        : `<button data-ir="${n.id}">${LUPA} ${esc(n.nombre)}</button><span class="sep">›</span>`
      ).join('');
    return;
  }
  migas.innerHTML = c.map((n, i) => {
    const ultimo = i === c.length - 1;
    const nombre = esc(n.nombre.replace('COM. ', ''));
    return ultimo
      ? `<span class="actual">${nombre}</span>`
      : `<button data-ir="${n.id}">${nombre}</button><span class="sep">›</span>`;
  }).join('');
}

/** Oculta todas las agrupaciones presentes salvo ninguna: deja el bloom vacío. */
function todosFuera() {
  const n = nodo(estado.actual);
  n.hijos.forEach(h => estado.ocultos.add(ganador(nodo(h))));
}

function abrirFiltro(abrir) {
  chips.hidden = !abrir;
  btnFiltro.setAttribute('aria-expanded', String(!!abrir));
}
export function cerrarFiltro() { if (chips && !chips.hidden) abrirFiltro(false); }

/**
 * El filtro por agrupación vive en un desplegable: en la barra ocupaba
 * una fila entera y con seis o siete candidaturas empujaba los controles.
 */
function pintarChips() {
  const n = nodo(estado.actual);
  const presentes = [...new Set(n.hijos.map(h => ganador(nodo(h))))].sort((a, b) => a - b);
  const visibles = presentes.filter(i => !estado.ocultos.has(i)).length;

  btnFiltroTxt.textContent = visibles === presentes.length
    ? 'Candidatos'
    : `Candidatos ${visibles}/${presentes.length}`;
  btnFiltro.classList.toggle('activo', visibles !== presentes.length);

  chips.innerHTML = presentes.map(i => {
    const g = estado.grupos[i], on = !estado.ocultos.has(i);
    return `<label class="bc-chip ${on ? 'active' : ''}" data-c="${i}">
      <span class="pt" style="background:${color(g.color)}"></span>
      <span class="nb">${esc(g.nombre)}</span>
      <span class="tk">${on ? '✓' : ''}</span>
    </label>`;
  }).join('') + `<div class="bc-acciones">
      <button data-todos="si">Todos</button>
      <button data-todos="no">Ninguno</button>
    </div>`;
}

/** Zoom automático al bbox real de los nodos (equivalente a fitBloom). */
/**
 * Dimensiona el LIENZO al contenido, en vez de comprimir el contenido
 * dentro del lienzo. El SVG toma el tamano del grafo (como minimo el del
 * contenedor) y el contenedor hace scroll: con treinta nodos desplegados,
 * encajarlo todo a la fuerza dejaba los circulos ilegibles.
 */
const MARGEN = 40;
function encajar(svg, g, cont) {
  try {
    const b = g.node().getBBox();
    if (!b || b.width < 1) return;

    // Al anclar (primer dibujo, zoom, reacomodar, pantalla completa) se
    // calcula el factor que hace que el grafo llene el contenedor. Para
    // eso se maximiza el panel: si no, quedaría un grafo pequeño en medio
    // de una pantalla vacía.
    if (!ancla) {
      const cabe = Math.min((cont.clientWidth  - MARGEN * 2) / b.width,
                            (cont.clientHeight - MARGEN * 2) / b.height);
      // Suelo de 0.5: por debajo, los nodos son puntos y las etiquetas
      // ilegibles. Un grafo de 167 nodos no cabe entero y no pasa nada --
      // el contenedor tiene scroll. Encogerlo hasta que quepa lo dejaba
      // inservible, que es peor que tener que desplazarse.
      // Techo de 1.35: con pocos nodos el ajuste llegaba a 2.5 y una cadena
      // de 118px se veia con 300 de hueco -- el grafo parecia disperso por
      // estar ampliado, no por estar mal colocado. Quien quiera acercarse
      // tiene el botón +.
      escalaBase = Math.min(Math.max(cabe, .5), ajustePedido ? 2.6 : 1.35);
    }
    const k = escalaBase * escala;

    // Luego el ancla solo se corrige si el grafo crece hacia arriba o
    // hacia la izquierda: recentrar en cada repintado movería todo.
    const minX = MARGEN - b.x * k;
    const minY = MARGEN - b.y * k;
    const previo = ancla;
    ancla = previo
      ? { x: Math.max(previo.x, minX), y: Math.max(previo.y, minY) }
      : {   // primer anclaje: centrado en el panel
          x: Math.max(minX, (cont.clientWidth  - b.width  * k) / 2 - b.x * k),
          y: Math.max(minY, (cont.clientHeight - b.height * k) / 2 - b.y * k)
        };

    // si el ancla se movió, se compensa con el scroll para que a la vista
    // del usuario nada se haya desplazado
    if (previo) {
      cont.scrollLeft += ancla.x - previo.x;
      cont.scrollTop  += ancla.y - previo.y;
    }

    svg.attr('width',  Math.max(cont.clientWidth,  ancla.x + (b.x + b.width)  * k + MARGEN))
       .attr('height', Math.max(cont.clientHeight, ancla.y + (b.y + b.height) * k + MARGEN));
    g.attr('transform', `translate(${ancla.x},${ancla.y}) scale(${k})`);
  } catch (err) { /* getBBox falla si el svg aun no esta en el layout */ }
}

/**
 * Despliega o repliega un nodo. Si sus hijos todavía no están en
 * memoria (centros y mesas viven en el API) los pide antes.
 */
async function alternar(nd) {
  // Desplegar a mano añade ESA rama a lo visible. Antes se levantaba la
  // restricción entera y aparecían de golpe los hermanos y tíos de toda la
  // cadena: pedías abrir un distrito y se abría media provincia.
  if (estado.expandidos.has(nd.id)) {
    abiertoManual.delete(nd.id);       // al replegar deja de estar abierto
    alternarExpandido(nd.id);
    return;
  }
  abiertoManual.add(nd.id);
  if (!nd.hijos.length) {
    if (nd.nivel >= NIVEL_HOJA || cargando.has(nd.id)) return;
    cargando.add(nd.id);
    pintar();                    // para que el nodo muestre que esta cargando
    sub.textContent = `cargando ${HIJOS[nd.nivel].toLowerCase()} de ${nd.nombre}…`;
    // Un minimo visible: la peticion suele tardar 100 ms y el aviso
    // aparecia y desaparecia antes de que el ojo lo registrara, con lo que
    // el clic seguia pareciendo que no habia hecho nada.
    const t0 = Date.now();
    const filas = await cargarHijos(estado.cargo, nd.id);
    const falta = 420 - (Date.now() - t0);
    if (falta > 0) await new Promise(r => setTimeout(r, falta));
    cargando.delete(nd.id);
    sub.textContent = '';
    if (!filas.length) return;
    agregarHijos(nd.id, filas);   // emite y repinta
  }
  alternarExpandido(nd.id);
}

/* ── menú contextual del nodo ───────────────────────────────── */
let alCerrarMenu = null;

export function cerrarMenu() {
  document.querySelectorAll('.nodo-menu').forEach(m => m.remove());
  if (alCerrarMenu) { alCerrarMenu(); alCerrarMenu = null; }
}

/**
 * Un clic sobre el nodo abre este menú en vez de actuar directamente:
 * con el drawer abriéndose al clic no quedaba gesto libre para desplegar.
 */
function abrirMenu(ev, nd, restaurar) {
  cerrarMenu();
  ocultarTip();
  alCerrarMenu = restaurar;

  const puede = nd.nivel < NIVEL_HOJA;
  const abierto = estado.expandidos.has(nd.id);
  const cargandoEste = cargando.has(nd.id);
  // Un eslabón de ruta agrega solo lo que cuelga de él DENTRO de la
  // selección: no es la unidad completa, así que no se puede "entrar" en él
  // ni pedirle más hijos de los que la selección le dio.
  const esRuta = !!nd.esCadena;

  const m = document.createElement('div');
  m.className = 'nodo-menu';
  m.innerHTML = `
    <div class="nm-cab">
      <b>${esc(nd.nombre)}
        <em class="nm-tipo">${esc(nd.esBusqueda ? 'Selección' : NIVEL[nd.nivel])}</em></b>
      <span>${fmt(validos(nd))} votos${esRuta ? ` · ${nd.hijos.length} en la selección` : ''}</span>
    </div>
    <button data-a="ver">
      <i aria-hidden="true">▤</i>Ver resultado
    </button>
    ${esRuta ? `<button data-a="exp">
      <i aria-hidden="true">${abierto ? '⊖' : '⊕'}</i>${abierto ? 'Contraer' : 'Expandir'}
      <em>${nd.hijos.length} en la selección</em>
    </button>` : ''}
    ${puede && !esRuta ? `<button data-a="exp" ${cargandoEste ? 'disabled' : ''}>
      <i aria-hidden="true" ${abierto ? `style="color:${colorRama(nd.id)}"` : ''}>${abierto ? '⊖' : '⊕'}</i>${abierto ? 'Contraer' : 'Expandir'}
      <em>${HIJOS[nd.nivel].toLowerCase()}</em>
    </button>
    <button data-a="sel">
      <i aria-hidden="true">◎</i>Seleccionar
      <em>entrar</em>
    </button>` : ''}
    ${!puede && !esRuta ? '<div class="nm-fin">Último nivel de detalle</div>' : ''}`;

  capaFlotante().appendChild(m);
  const r = m.getBoundingClientRect();
  m.style.left = Math.min(ev.clientX + 10, innerWidth - r.width - 10) + 'px';
  m.style.top = Math.max(10, Math.min(ev.clientY - 12, innerHeight - r.height - 10)) + 'px';

  m.addEventListener('click', e => {
    const b = e.target.closest('[data-a]');
    if (!b || b.disabled) return;
    const accion = b.dataset.a;
    cerrarMenu();
    if (accion === 'ver') seleccionar(nd.id);
    else if (accion === 'sel') navegar(nd.id);   // el nodo pasa a ser el centro
    else alternar(nd);
  });
}

addEventListener('keydown', e => { if (e.key === 'Escape') { cerrarMenu(); cerrarFiltro(); } });
addEventListener('click', e => {
  if (!e.target.closest('.nodo-menu')) cerrarMenu();
  if (!e.target.closest('.bc-filtro')) cerrarFiltro();
});


/* ── guardar y abrir la vista ────────────────────────────────────
   El archivo NO lleva datos electorales: solo punteros. Qué nodo es la
   raíz, cuáles están desplegados, dónde quedó cada uno y cómo está
   configurada la vista. Los votos se releen del árbol del día, así que
   una vista guardada nunca muestra cifras caducadas.
   ─────────────────────────────────────────────────────────────── */
const VERSION_VISTA = 1;
const hondura = id => (id.match(/[-.#]/g) || []).length;

export function estadoVista() {
  const posiciones = {};
  pos.forEach((v, k) => { posiciones[k] = [Math.round(v.x), Math.round(v.y)]; });
  // El conjunto SI va entero en el archivo, al contrario que el resto: sus
  // unidades no se pueden rehidratar desde el arbol estatico (los centros
  // vienen del API) ni volver a buscarse, porque el buscador podria devolver
  // otra cosa manana. Son ~200 bytes por unidad.
  const conjunto = C.cuantos()
    ? { consulta: C.consulta(), unidades: C.lista() }
    : null;

  return {
    v: VERSION_VISTA,
    generado: new Date().toISOString(),
    cargo: estado.cargo,
    raiz: estado.actual,
    conjunto,
    expandidos: [...estado.expandidos],
    seleccion: estado.seleccion || null,
    posiciones,
    escala,
    ocultos: [...estado.ocultos],
    etiqueta: estado.etiquetaNodo,
    tamano: estado.tamanoNodo
  };
}


function descargar(obj) {
  const nombre = `votolibre-panama-${obj.cargo}-${obj.raiz}-` +
                 new Date().toISOString().slice(0, 10) + '.json';
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url; a.download = nombre;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function aviso(txt) {
  sub.textContent = txt;
  setTimeout(() => { if (sub.textContent === txt) pintar(); }, 3500);
}

/** Espera a que app.js cambie de cargo antes de seguir restaurando. */
function pedirCargo(cargo) {
  return new Promise(res => {
    const off = suscribir(ev => { if (ev === 'cargo') { off(); res(); } });
    document.dispatchEvent(new CustomEvent('vl-cargo', { detail: cargo }));
    setTimeout(() => { off(); res(); }, 5000);
  });
}


export async function aplicarVista(obj) {
  if (!obj || !obj.raiz) { aviso('El archivo no es una vista válida'); return; }
  if (obj.v > VERSION_VISTA) { aviso('Vista de una versión más nueva'); return; }

  if (obj.cargo && obj.cargo !== estado.cargo) await pedirCargo(obj.cargo);

  // El conjunto se rehidrata ANTES de navegar: si la vista estaba sobre el
  // grafo de una busqueda, esa raiz no existe hasta haberlo reconstruido.
  C.vaciar();
  G.limpiar();
  if (obj.conjunto && obj.conjunto.unidades && obj.conjunto.unidades.length) {
    C.agregar(obj.conjunto.unidades, obj.conjunto.consulta || '');
    G.construir();
  }

  if (!nodo(obj.raiz)) { aviso(`La unidad ${obj.raiz} ya no existe`); return; }

  navegar(obj.raiz);                 // limpia posiciones y ramas
  if (obj.conjunto) { G.construir(); G.abrirCadena(); }
  estado.etiquetaNodo = obj.etiqueta || estado.etiquetaNodo;
  estado.tamanoNodo   = obj.tamano   || estado.tamanoNodo;
  estado.ocultos      = new Set(obj.ocultos || []);
  escala = obj.escala || 1;
  ancla = null;

  // De menos a más profundo: no se puede desplegar un centro si su
  // corregimiento todavía no está en memoria.
  let perdidos = 0;
  const lista = [...(obj.expandidos || [])].sort((a, b) => hondura(a) - hondura(b));
  for (const id of lista) {
    const nd = nodo(id);
    if (!nd) { perdidos++; continue; }
    if (!nd.hijos.length && nd.nivel < NIVEL_HOJA) {
      const filas = await cargarHijos(estado.cargo, id);
      if (filas.length) agregarHijos(id, filas);
    }
    if (nodo(id).hijos.length) estado.expandidos.add(id);
  }

  pos.clear();
  Object.entries(obj.posiciones || {}).forEach(([k, xy]) => {
    if (k === '__c' || nodo(k)) pos.set(k, { x: xy[0], y: xy[1] });
  });

  if (obj.seleccion && nodo(obj.seleccion)) seleccionar(obj.seleccion);
  else pintar();
  if (perdidos) aviso(`Vista restaurada · ${perdidos} nodo(s) del archivo ya no existen`);
}

/** Qué decir cuando no hay grafo: depende de si ya hay algo seleccionado. */
function pintarNada() {
  if (!nada) return;
  const n = C.cuantos();
  const grafo = `
    <svg viewBox="-60 -60 120 120" width="140" height="140" fill="none"
         stroke="currentColor" stroke-width="2.2" stroke-linecap="round">
      <path d="M0 0 L0 -38M0 0 L36 -12M0 0 L22 31M0 0 L-22 31M0 0 L-36 -12" opacity=".5"/>
      <circle cx="0" cy="-38" r="7"/><circle cx="36" cy="-12" r="5.5"/>
      <circle cx="22" cy="31" r="6.5"/><circle cx="-22" cy="31" r="5"/>
      <circle cx="-36" cy="-12" r="6"/><circle cx="0" cy="0" r="12"/>
    </svg>`;

  nada.innerHTML = n
    ? `${grafo}
       <h3>${n} unidad${n === 1 ? '' : 'es'} en la selección</h3>
       <p>Elige cómo verlas en <button id="nadaVer">Grafo del resultado</button>:
          resumido muestra cada unidad con su ruta; extendido baja hasta mesa.</p>`
    : `${grafo}
       <h3>Elige una provincia en el mapa</h3>
       <p>Se abrirá aquí el desglose: distritos, corregimientos, centros y mesas.
          También puedes <button id="nadaBuscar">buscar o preguntar</button>.</p>`;
}

/* ── despliegue completo de una rama ─────────────────────────────
   "Expandir" desde el panel de la seleccion: baja hasta mesa cargando por
   el camino los niveles que no estan en el arbol estatico. Con tope: un
   distrito puede tener cientos de mesas y el grafo dejaria de leerse.
   ─────────────────────────────────────────────────────────────── */
const TOPE_EXPANSION = 350;

export async function expandirRama(id, silencioso = false) {
  const raizRama = nodo(id);
  if (!raizRama) return;

  // Por NIVELES, no nodo a nodo: los hijos de un mismo nivel se piden a la
  // vez. Un distrito puede tener 20 corregimientos y 200 centros; en serie
  // eran cientos de peticiones encadenadas y parecia que no hacia nada.
  mostrarCargador(true, `Desplegando ${raizRama.nombre}…`);
  let nivel = [raizRama], total = 0, cortado = false;

  while (nivel.length && !cortado) {
    const pendientes = nivel.filter(n => n.nivel < NIVEL_HOJA && !n.hijos.length);
    if (pendientes.length) {
      mostrarCargador(true, `Cargando ${pendientes.length} unidad(es)…`);
      const tandas = await Promise.all(
        pendientes.map(n => cargarHijos(estado.cargo, n.id).catch(() => [])));
      pendientes.forEach((n, i) => { if (tandas[i].length) agregarHijos(n.id, tandas[i]); });
    }

    const siguiente = [];
    for (const n of nivel) {
      if (n.nivel >= NIVEL_HOJA || !n.hijos.length) continue;
      if (total + n.hijos.length > TOPE_EXPANSION) { cortado = true; break; }
      estado.expandidos.add(n.id);
      total += n.hijos.length;
      n.hijos.forEach(h => { const c = nodo(h); if (c) siguiente.push(c); });
    }
    nivel = siguiente;
  }

  // La rama cuelga de su padre: sin abrirlo, lo desplegado no se ve.
  if (!silencioso) {
    let p = raizRama.padre;
    while (p) { estado.expandidos.add(p); p = (nodo(p) || {}).padre; }
  }

  ancla = null;            // el grafo crecio: se reencuadra
  if (silencioso) return;  // la vista en contexto pinta ella al terminar
  mostrarCargador(false);
  pintar();
  aviso(cortado ? `Rama muy grande: se paro en ${total} nodos`
                : `${total} nodos desplegados`);
}

/**
 * Dibuja una unidad EN SU CONTEXTO: la cadena de padres desde la provincia
 * hasta ella, más sus propios hijos.
 *
 * Antes se plantaba la unidad como nodo central y solo colgaban sus hijos:
 * se veía qué contiene pero no de dónde viene. Con los padres delante se
 * lee la ruta completa y se compara con los hermanos de cada nivel.
 */
export async function verEnContexto(id, hastaLaHoja = false) {
  // Con una selección activa la raíz es LA CONSULTA, no la provincia. Así la
  // ruta se lee entera -- consulta › provincia › distrito › unidad -- y la
  // provincia deja de ser el nodo central, que es el único sin menú: no se
  // podía ni ver su resultado ni desplegarla.
  const enSeleccion = C.cuantos() > 0;
  if (enSeleccion) {
    G.construir();
    navegar(G.RAIZ);
    G.abrirCadena();
    // pintar() reinicia el filtro cuando cambia la raíz del lienzo, y esa
    // limpieza llegaba DESPUÉS de haberlo puesto: la primera vez se borraba
    // y solo funcionaba al repetir, cuando la raíz ya coincidía. Se fuerza
    // ese primer pintado ahora, antes de fijar nada.
    pintar();
  }

  // La cadena se calcula DESPUÉS de construir: los centros y las mesas no
  // están en el árbol y solo existen una vez armado el grafo. Calculándola
  // antes salía vacía y la función se iba sin dibujar nada -- por eso
  // fallaba con actas y centros y no con provincias ni distritos.
  const c = cadena(id).filter(n => n.id !== 'PA');
  if (!c.length) return;

  if (!enSeleccion) {
    navegar(c[0].id);             // navegar limpia expandidos: se reponen luego
    pintar();                     // asentar la raíz del lienzo
  }

  // Cada eslabón se despliega para que aparezca el siguiente. Los niveles
  // que no están en el árbol estático (centros, mesas) se piden al API.
  if (!enSeleccion) {
    for (const nd of c) {
      if (nd.id === id) break;
      if (!nd.hijos.length && nd.nivel < NIVEL_HOJA) {
        const filas = await cargarHijos(estado.cargo, nd.id);
        if (filas.length) agregarHijos(nd.id, filas);
      }
      if (nodo(nd.id).hijos.length) estado.expandidos.add(nd.id);
    }
  }

  // y la propia unidad: un nivel en resumido, todo hasta mesa en extendido
  const meta = nodo(id);
  if (meta && meta.nivel < NIVEL_HOJA) {
    if (hastaLaHoja) {
      await expandirRama(id, true);     // sin repintar: se pinta al final
    } else {
      if (!meta.hijos.length) {
        const filas = await cargarHijos(estado.cargo, id);
        if (filas.length) agregarHijos(id, filas);
      }
      if (nodo(id).hijos.length) estado.expandidos.add(id);
    }
  }

  // Solo la línea: los eslabones de la cadena y los hijos de la unidad. Sin
  // esto se dibujaban también los hermanos de cada nivel -- tíos y primos --
  // y la ruta se perdía entre veinte nodos que no venían al caso.
  const permitidos = new Set(c.map(n => n.id));
  if (enSeleccion) {
    // en el grafo del conjunto la cadena son nodos sintéticos: solo la de
    // esta unidad, no la de las demás seleccionadas
    permitidos.add(G.RAIZ);
    c.forEach(n => permitidos.add('__c:' + n.id));
  }
  (function bajar(x) {                  // toda la descendencia de la elegida
    const nd = nodo(x);
    if (!nd) return;
    nd.hijos.forEach(h => { permitidos.add(h); if (hastaLaHoja) bajar(h); });
  })(id);
  caminoUnico = permitidos;
  filtroFresco = true;
  anclaVista = id;
  cadenaVista = new Set(c.map(n => n.id));
  if (enSeleccion) c.forEach(n => cadenaVista.add('__c:' + n.id));
  abiertoManual.clear();       // vista nueva: se parte solo de la ruta

  ancla = null;
  marcar(id);                     // resaltada, sin abrir su ficha
  pintar();
  filtroFresco = false;
}

/** Repliega la rama entera, no solo su primer nivel. */
export function contraerRama(id) {
  const fuera = [];
  (function bajar(x) {
    const nd = nodo(x);
    if (!nd) return;
    fuera.push(x);
    nd.hijos.forEach(bajar);
  })(id);
  fuera.forEach(x => { estado.expandidos.delete(x); abiertoManual.delete(x); });
  pintar();
}

export const ramaAbierta = id => estado.expandidos.has(id);

/* ── render ────────────────────────────────────────────────── */
export function pintar() {
  if (sim) { sim.stop(); sim = null; }
  ocultarTip();
  cerrarMenu();
  lienzo.innerHTML = '';

  const raiz = nodo(estado.actual);
  const abierto = !!raiz && raiz.id !== 'PA';
  wrap.classList.toggle('abierto', abierto);
  document.body.classList.toggle('con-bloom', abierto);
  // En vista nacional el bloom se ocultaba y quedaba una franja en blanco
  // bajo el mapa sin explicar por qué. Mejor decir qué falta hacer.
  if (nada) { nada.hidden = abierto; if (!abierto) pintarNada(); }
  if (!abierto) return;

  const clave = `${estado.cargo}|${raiz.id}`;
  if (clave !== claveLienzo) {
    pos.clear(); escala = 1; ancla = null; claveLienzo = clave;
    // Solo se descarta un filtro heredado de OTRA vista: si lo acaba de
    // poner verEnContexto para esta, se respeta.
    if (!filtroFresco) {
      caminoUnico = null;
      cadenaVista = null;
      anclaVista = null;
      abiertoManual.clear();
    }
  }

  // el nodo raíz de una búsqueda no pertenece a la jerarquía: sus hijos son
  // el conjunto seleccionado, no los hijos territoriales
  // vacio = sin padron NI votantes NI votos. Las carceles vienen con
  // padron 0 pero con votos: filtrarlas por padron las borraba del grafo.
  const directos = raiz.hijos.map(h => nodo(h))
    .filter(h => h && (h.el > 0 || h.em > 0 || (h.vec && h.vec.some(v => v > 0))));
  pintarMigas(raiz);
  btnColapsar.hidden = estado.expandidos.size === 0;
  btnReacomodar.hidden = pos.size === 0;

  if (!directos.length) {
    lienzo.innerHTML = `<div class="vacio">Sin desglose disponible para esta unidad.</div>`;
    chips.innerHTML = ''; return;
  }
  if (typeof d3 === 'undefined') {
    lienzo.innerHTML = '<div class="vacio">No se pudo cargar D3 v7. El bloom lo necesita.</div>';
    return;
  }
  pintarChips();

  // ── árbol visible: hijos directos + los subárboles desplegados ──
  const nodes = [{ id: '__c', tipo: 'C', nd: raiz, depth: 0 }];
  const links = [];
  /* Se permite lo que DESCIENDE de la unidad mirada, en vez de una lista de
     ids fijada de antemano. La lista se calculaba justo despues de expandir
     y dependia de que todo estuviera ya cargado: con "hasta mesa", lo que
     llegaba del API despues quedaba fuera y el grafo salia con la unidad
     sola. El parentesco no depende de cuando llego cada cosa. */
  const desciende = h => {
    let x = h, saltos = 0;
    while (x && saltos++ < 12) {
      if (x.id === anclaVista) return true;
      x = nodo(x.padre);
    }
    return false;
  };
  const permitido = h => !caminoUnico || caminoUnico.has(h.id)
    || abiertoManual.has(h.padre) || (anclaVista && desciende(h));
  // Un tramo es "de ascendencia" cuando une dos eslabones de la cadena que
  // sube hasta la unidad elegida. Se pinta distinto para que no se confunda
  // con las ramas de descendencia, que es lo que hay a partir de ella.
  // Ascendencia: los eslabones de una vista en contexto y los del grafo de
  // una selección, que son lo mismo -- ruta, no contenido.
  const esAscendencia = h =>
    !!(cadenaVista && cadenaVista.has(h.id)) || String(h.id).startsWith('__c:');
  (function recorrer(lista, padreId, depth) {
    lista.filter(permitido).forEach(h => {
      nodes.push({ id: h.id, tipo: 'H', nd: h, depth });
      links.push({ source: padreId, target: h.id, renido: renido(h),
                   asc: esAscendencia(h) });
      if (estado.expandidos.has(h.id)) {
        const sub = h.hijos.map(x => nodo(x)).filter(Boolean);
        if (sub.length) recorrer(sub, h.id, depth + 1);
      }
    });
  })(hijosVisibles().filter(permitido), '__c', 1);

  const hojas = nodes.filter(d => d.tipo === 'H');
  const nivel1 = hojas.filter(d => d.depth === 1).length;
  const etq = HIJOS[raiz.nivel].toLowerCase();
  // si hay chips desmarcados, decir cuántos se están ocultando: antes la
  // cabecera decía "9 distritos" mientras se dibujaban 6 y parecía un fallo
  const visiblesDirectos = caminoUnico ? nivel1 : directos.length;
  sub.textContent = !caminoUnico && nivel1 < directos.length
    ? `${nivel1} de ${directos.length} ${etq} · filtro activo`
    : `${visiblesDirectos} ${etq}` +
      (hojas.length > directos.length ? ` · ${hojas.length} nodos desplegados` : '');

  // el radio se escala CONTRA LOS HERMANOS DEL MISMO NIVEL: si no, al
  // desplegar una mesa dentro de una provincia todo lo profundo colapsa a un punto
  const maxNivel = {}, minNivel = {};
  hojas.forEach(d => {
    const v = valorDe(d.nd);
    maxNivel[d.depth] = Math.max(maxNivel[d.depth] ?? -Infinity, v);
    minNivel[d.depth] = Math.min(minNivel[d.depth] ?? Infinity, v);
  });

  /* Los porcentajes se reparten entre el MINIMO y el maximo, no desde cero.
     La participacion de un pais se mueve entre el 60 y el 90%: midiendo
     desde cero, todos los nodos quedaban entre 0,77 y 1 del radio y el
     grafo salia uniforme. Con las cantidades no aplica -- ahi el cero es un
     valor real y significa que no hubo votos. */
  const RELATIVO = new Set(['participacion', 'pct_perdido']);
  const proporcion = d => {
    const v = valorDe(d.nd);
    const max = maxNivel[d.depth] || 0;
    if (!RELATIVO.has(estado.tamanoNodo)) return max ? v / max : 0;
    const min = minNivel[d.depth] || 0;
    return max > min ? (v - min) / (max - min) : .5;
  };
  nodes.forEach(d => {
    if (d.tipo === 'C') { d.r = 24; return; }
    // Un acta es un documento, no una magnitud: todas del mismo tamaño y lo
    // bastante grande para que su porcentaje quepa dentro. Escaladas por
    // votos, las pequeñas quedaban como sellos ilegibles.
    if (d.nd.nivel >= NIVEL_HOJA) { d.r = R_ACTA; return; }
    const k = tope(d.depth);
    d.r = estado.tamanoNodo === 'igual'
      ? Math.max(4.5, 12 - (d.depth - 1) * 2)
      : BASE[k] + Math.sqrt(proporcion(d)) * RANGO[k];
  });

  const W = lienzo.clientWidth || 700, H = lienzo.clientHeight || 400;
  const css = getComputedStyle(document.documentElement);
  const oro   = css.getPropertyValue('--yellow').trim();
  const tinta = css.getPropertyValue('--text').trim();
  const halo  = css.getPropertyValue('--lienzo').trim();
  const tenue = css.getPropertyValue('--enlace').trim();
  // color propio para la cadena de padres: ni el de rama ni el neutro
  const asc   = css.getPropertyValue('--asc').trim() || '#8894a1';

  const svg = d3.select(lienzo).append('svg').attr('width', W).attr('height', H);
  const defs = svg.append('defs');
  // sombra proyectada: le da al acta el aire de papel sobre la mesa
  const so = defs.append('filter').attr('id', 'sombra-acta')
    .attr('x', '-40%').attr('y', '-40%').attr('width', '190%').attr('height', '190%');
  so.append('feDropShadow')
    .attr('dx', 0).attr('dy', 1.6).attr('stdDeviation', 1.8)
    .attr('flood-color', 'rgba(0,0,0,.34)');

  const gf = svg.append('defs').append('filter').attr('id', 'glow-pa');
  gf.append('feGaussianBlur').attr('stdDeviation', 5).attr('result', 'b');
  const fm = gf.append('feMerge');
  fm.append('feMergeNode').attr('in', 'b');
  fm.append('feMergeNode').attr('in', 'SourceGraphic');

  const g = svg.append('g');
  // Sin d3.zoom: la rueda desplaza el contenedor (comportamiento nativo)
  // y el zoom se controla con los botones + y - de la barra.

  const anillo = Math.min(W, H) * .28;
  const dist = Math.max(34, Math.min(110, (anillo * 1.3) / Math.sqrt(directos.length + 1)));

  // padre de cada nodo, ANTES de que forceLink sustituya los id por objetos
  const padreDe = {};
  links.forEach(l => { padreDe[l.target] = l.source; });
  const porId = {};
  nodes.forEach(d => porId[d.id] = d);

  // Los conocidos vuelven a su sitio y entran fijados: no se mueven.
  // Los nuevos nacen junto a su padre y son los únicos que se simulan.
  let nuevos = 0;
  // ── la ascendencia se coloca a mano ─────────────────────────────
  // Dejada a las fuerzas, la cadena salia despedida lejos del nodo que
  // sostiene: enlaces larguisimos cruzando el lienzo y el contenido
  // arrinconado. Se fija como una linea horizontal a la izquierda, de la
  // raiz al ultimo eslabon, y lo demas se reparte a su derecha.
  const columna = nodes
    .filter(d => d.tipo === 'C' || String(d.id).startsWith('__c:') ||
                 (cadenaVista && cadenaVista.has(d.id)) || d.id === anclaVista)
    .sort((a, b) => a.depth - b.depth);
  // Paso adaptable: con 118 fijos, una cadena larga -- provincia, distrito,
  // corregimiento, centro y mesa -- se salia del lienzo por la derecha y la
  // unidad mirada quedaba fuera de la pantalla. Se reparte el ancho
  // disponible, con un minimo para que las etiquetas no se pisen.
  const SEP = columna.length > 1
    ? Math.max(76, Math.min(118, (W * 0.62) / (columna.length - 1)))
    : 118;
  const fijados = new Set();
  const fin = columna.length > 1 ? columna[columna.length - 1] : null;
  if (columna.length > 1) {
    const yc = H / 2;
    // centrada: el ancho total de la cadena repartido a ambos lados
    const ancho = (columna.length - 1) * SEP;
    const x0 = Math.max(70, (W - ancho) / 2 - ancho * .25);
    columna.forEach((d, i) => {
      d.x = d.fx = x0 + i * SEP;
      d.y = d.fy = yc;
      fijados.add(d.id);
    });
  }

  const nuevosIds = new Set();
  const cuenta = {}, total = {};
  nodes.forEach(d => { if (d.tipo === 'H') total[d.depth] = (total[d.depth] || 0) + 1; });
  nodes.forEach(d => {
    const g = pos.get(d.id);
    if (g) { d.x = d.fx = g.x; d.y = d.fy = g.y; return; }
    nuevos++; nuevosIds.add(d.id);
    if (fijados.has(d.id)) return;          // ya colocado en la columna
    if (d.tipo === 'C') { d.x = d.fx = W / 2; d.y = d.fy = H / 2; return; }
    // Con columna, lo que cuelga del último eslabón arranca en abanico hacia
    // la derecha: naciendo alrededor, la mitad cruzaba la propia cadena.
    if (fin && d.padre === fin.id) {
      const hs = (nodo(fin.id) || {}).hijos || [];
      const k = Math.max(1, hs.length);
      const i = Math.max(0, hs.indexOf(d.id));
      const ang = -Math.PI / 2.1 + (Math.PI / 1.05) * (i + .5) / k;
      d.x = fin.x + Math.cos(ang) * 150;
      d.y = fin.y + Math.sin(ang) * 150;
      return;
    }
    const padre = porId[padreDe[d.id]];
    if (padre) {
      // reparto en abanico alrededor del padre ya colocado
      cuenta[d.id] = 0;
      const hermanos = links.filter(l => l.source === padreDe[d.id]).map(l => l.target);
      const i = Math.max(0, hermanos.indexOf(d.id));
      const ang = (i / Math.max(1, hermanos.length)) * 2 * Math.PI;
      d.x = padre.x + Math.cos(ang) * dist * 2.1;
      d.y = padre.y + Math.sin(ang) * dist * 2.1;
    } else {
      cuenta[d.depth] = (cuenta[d.depth] || 0) + 1;
      const ang = (cuenta[d.depth] / (total[d.depth] || 1)) * 2 * Math.PI;
      d.x = W / 2 + anillo * d.depth * Math.cos(ang);
      d.y = W / 2 + anillo * d.depth * Math.sin(ang);
    }
  });
  const primera = nuevos === nodes.length;

  sim = d3.forceSimulation(nodes)
    .force('link', d3.forceLink(links).id(d => d.id)
      // La distancia nunca puede ser menor que la suma de los dos radios:
      // con pocos nodos el radio crece (cada uno se escala contra sus
      // hermanos, y si solo hay uno se lleva el maximo) y los circulos
      // acababan montados sobre el nodo central.
      .distance(d => d.asc
        ? SEP                                  // tramo de ruta: paso fijo
        : Math.max(
            52,
            dist / Math.max(1, d.target.depth),
            (d.source.r || 0) + (d.target.r || 0) + 52
          ) + (d.renido ? 14 : 0))
      .strength(.55))
    .force('charge', d3.forceManyBody().strength(d => d.tipo === 'C' ? -140 : -70))
    .force('center', primera ? d3.forceCenter(W / 2, H / 2) : null)
    // con una columna fija, el anillo se centra en su ultimo eslabon: si no,
    // los hijos tiran hacia el centro del lienzo y cruzan la cadena
    .force('radial', primera
      ? d3.forceRadial(d => anillo * Math.max(1, d.depth - (columna.length - 1)),
          fin ? fin.x : W / 2, fin ? fin.y : H / 2).strength(.2)
      : null)
    // forceCollide mueve x/y a mano y se salta fx/fy: si actúa sobre los
    // nodos ya colocados los desplaza. Radio 0 para ellos = no los toca.
    .force('collision', d3.forceCollide(d =>
      (pos.has(d.id) && !nuevosIds.has(d.id)) || fijados.has(d.id)
        ? 0 : d.r + (d.depth <= 1 ? 30 : 22)).strength(.95))
    .alphaDecay(.02).velocityDecay(.4);

  const ramaDe = d => estado.expandidos.has(d.source.id) ? colorRama(d.source.id) : null;
  const link = g.append('g').selectAll('line').data(links).join('line')
    .attr('stroke', d => d.asc ? asc : (ramaDe(d) || (d.renido ? oro : tenue)))
    .attr('stroke-opacity', d => d.asc ? .9 : ramaDe(d) ? .75 : d.renido ? .55 : 1)
    .attr('stroke-width', d => d.asc ? 1.4 : ramaDe(d) ? 1.6 : d.renido ? 1.4 : .6)
    // discontinuo: se lee como "por aquí se llega", no como "esto contiene"
    .attr('stroke-dasharray', d => d.asc ? '5 5' : null);

  const node = g.append('g').selectAll('g').data(nodes).join('g')
    .style('cursor', d => d.tipo === 'H' ? 'pointer' : 'default')
    .call(d3.drag()
      .on('start', (e, d) => { d.fx = d.x; d.fy = d.y; })
      .on('drag',  (e, d) => {
        // se mueve solo el nodo arrastrado: la simulación queda parada
        // para no recolocar de paso todo lo demás
        d.fx = d.x = e.x; d.fy = d.y = e.y;
        colocar();
      })
      .on('end',   (e, d) => {
        // no se liberan fx/fy: donde lo sueltas es donde se queda
        pos.set(d.id, { x: d.x, y: d.y });
        btnReacomodar.hidden = false;
      }));

  // ── forma del nodo ──────────────────────────────────────────────
  // Territorio (provincia, distrito, corregimiento, centro) = círculo.
  // Mesa = documento: una mesa ES un acta, y con la misma forma que todo lo
  // demás no había manera de distinguir un lugar de un papel.
  const esActa = d => d.tipo === 'H' && d.nd.nivel >= NIVEL_HOJA;

  // Lo que se está mirando es el ÚLTIMO nivel de cada rama: el resto es
  // territorio de paso. Los nodos que no tienen descendencia dibujada van a
  // plena intensidad y los demás se aclaran, así el ojo cae donde están los
  // datos y no en la jerarquía que los sostiene.
  const conHijos = new Set(links.map(l => (l.source.id || l.source)));
  const esHoja = d => d.tipo === 'H' && !conHijos.has(d.id);
  const opacidad = d => {
    const base = pintura(d.nd).op;
    return d.tipo === 'C' ? 1 : esHoja(d) ? Math.min(1, base * 1.25) : base * .38;
  };
  const borde = d => d.tipo === 'C' ? oro
    : estado.expandidos.has(d.id) ? colorRama(d.id) : 'rgba(255,255,255,.22)';
  // el nombre del territorio de paso también se atenúa: si compite con el de
  // la hoja, el grafo vuelve a leerse como una lista de provincias
  const opTexto = d => esHoja(d) || d.tipo === 'C' ? 1 : .55;
  const grosor = d => d.tipo === 'C' ? 2.4 : estado.expandidos.has(d.id) ? 3 : 1;

  node.filter(d => !esActa(d)).append('circle')
    .attr('r', d => d.r)
    .attr('fill', d => pintura(d.nd).bg)
    .attr('fill-opacity', opacidad)
    // el nodo desplegado lleva borde marcado: se ve de dónde cuelga cada rama
    .attr('stroke', borde)
    .attr('stroke-width', grosor)
    .attr('filter', d => d.tipo === 'C' ? 'url(#glow-pa)' : 'none');

  // Hoja de papel con la esquina doblada. Se dibuja con el MISMO radio que
  // tendría el círculo: el tamaño sigue diciendo cuántos votos hay, y lo que
  // cambia es la forma, no la magnitud.
  // Un nodo que esta pidiendo sus hijos al API tarda unos segundos y hasta
  // ahora no lo decia: parecia que el clic no habia hecho nada. Se le pone
  // un anillo que gira, en el propio nodo y no en una esquina de la
  // pantalla, que es donde se esta mirando.
  node.filter(d => cargando.has(d.id))
    .append('circle')
    .attr('class', 'nodo-cargando')
    .attr('r', d => d.r + 6)
    .attr('fill', 'none')
    .attr('stroke', oro)
    .attr('stroke-width', 2.4)
    .attr('stroke-linecap', 'round');
    // sin dasharray: el anillo entero latiendo se ve, un arco de 28% girando
    // sobre un circulo pequeño practicamente no

  // Lo seleccionado se marca aparte de la forma: la forma dice QUE ES, el
  // anillo dice QUE LO ELEGISTE. Una mesa seleccionada lleva las dos cosas.
  node.filter(d => d.tipo === 'H' && estado.seleccion === d.id)
    .insert('circle', ':first-child')
    .attr('r', d => d.r + 7)
    .attr('fill', 'none')
    .attr('stroke', oro)
    .attr('stroke-width', 2.5)
    .attr('stroke-opacity', .9);

  const acta = node.filter(esActa);
  acta.append('path')
    .attr('d', d => {
      const r = R_ACTA;
      const w = r * 1.55, h = r * 1.95, x = -w / 2, y = -h / 2, dob = r * .62;
      return `M${x} ${y} H${x + w - dob} L${x + w} ${y + dob} V${y + h} `
           + `H${x} Z`;
    })
    .attr('fill', d => pintura(d.nd).bg)
    .attr('fill-opacity', opacidad)
    .attr('stroke', borde)
    .attr('stroke-width', grosor)
    .attr('filter', 'url(#sombra-acta)');
  // el doblez, para que se lea como papel y no como un rectángulo cortado
  acta.append('path')
    .attr('d', d => {
      const r = R_ACTA;
      const w = r * 1.55, x = -w / 2, y = -r * 1.95 / 2, dob = r * .62;
      return `M${x + w - dob} ${y} V${y + dob} H${x + w} Z`;
    })
    .attr('fill', 'rgba(0,0,0,.16)')
    .attr('stroke', 'none');

  node.filter(d => d.tipo === 'C').append('text')
    .text(d => d.nd.nombre.replace('COM. ', '').slice(0, 11))
    .attr('text-anchor', 'middle').attr('dy', '.35em').attr('font-size', 6.5)
    .attr('font-family', 'DM Mono,monospace').attr('fill', '#111').attr('pointer-events', 'none');

  node.filter(d => d.tipo === 'H' && d.r > 8).append('text')
    .text(d => etiqueta(d.nd))
    .attr('text-anchor', 'middle').attr('dy', '.35em')
    .attr('font-size', d => d.r > 13 ? 6.5 : 5)
    .attr('font-family', 'DM Mono,monospace')
    .attr('fill', 'rgba(17,17,17,.88)')
    .attr('fill-opacity', d => esHoja(d) ? 1 : .6)
    .attr('pointer-events', 'none');

  // nombre bajo cada nodo; en los niveles profundos solo si hay sitio
  node.filter(d => d.tipo === 'H' && (d.depth <= 2 || d.r >= 7)).append('text')
    .text(d => {
      const t = d.nd.nombre, max = d.depth <= 1 ? 16 : 13;
      return t.length > max ? t.slice(0, max - 1) + '…' : t;
    })
    .attr('text-anchor', 'middle')
    .attr('y', d => d.r + 10)
    .attr('font-size', d => d.depth <= 1 ? 8.5 : 7.5)
    .attr('font-family', 'Barlow,system-ui,sans-serif')
    .attr('font-weight', d => esHoja(d) ? 600 : 500)
    .attr('fill', tinta)
    .attr('fill-opacity', opTexto)
    .attr('paint-order', 'stroke')
    .attr('stroke', halo).attr('stroke-width', 3).attr('stroke-linejoin', 'round')
    .attr('pointer-events', 'none');

  node.filter(d => d.tipo === 'H')
    .on('mouseenter', (ev, d) => mostrarTip(ev, d.nd, 'Clic para ver opciones'))
    .on('mousemove', ev => moverTip(ev))
    .on('mouseleave', ocultarTip)
    .on('click', (ev, d) => {
      ev.stopPropagation();
      node.selectAll('circle').attr('opacity', x => x.id === d.id || x.tipo === 'C' ? 1 : .22);
      link.attr('opacity', l => l.target.id === d.id ? 1 : .12);
      abrirMenu(ev, d.nd, () => {
        node.selectAll('circle').attr('opacity', 1);
        link.attr('opacity', 1);
      });
    });

  svg.on('click', () => {
    cerrarMenu();
    node.selectAll('circle').attr('opacity', 1);
    link.attr('opacity', 1);
  });

  // Se guarda en CADA tick, no al final. Antes solo se guardaba al
  // terminar la simulación o a los 1,2 s; si expandías mientras los
  // nodos aún se movían, los existentes se fijaban en esa foto vieja y
  // saltaban de sitio al repintar.
  const guardarPos = () => nodes.forEach(d => {
    const g = pos.get(d.id);
    if (g) { g.x = d.x; g.y = d.y; } else pos.set(d.id, { x: d.x, y: d.y });
  });

  let fit = false;
  const hacerFit = () => {
    guardarPos();
    if (fit) return;
    fit = true;
    encajar(svg, g, lienzo);
  };
  // El enlace termina en el BORDE de cada círculo, no en su centro: como
  // el relleno es semitransparente (la opacidad codifica el margen), una
  // línea trazada hasta el centro se transparenta dentro del nodo.
  const colocar = () => {
    guardarPos();
    link.each(function (d) {
      const dx = d.target.x - d.source.x, dy = d.target.y - d.source.y;
      const largo = Math.hypot(dx, dy) || 1;
      const ux = dx / largo, uy = dy / largo;
      const r1 = (d.source.r || 0) + 1, r2 = (d.target.r || 0) + 1;
      if (largo <= r1 + r2) {            // solapados: nada que dibujar
        this.setAttribute('x1', d.source.x); this.setAttribute('y1', d.source.y);
        this.setAttribute('x2', d.source.x); this.setAttribute('y2', d.source.y);
        return;
      }
      this.setAttribute('x1', d.source.x + ux * r1);
      this.setAttribute('y1', d.source.y + uy * r1);
      this.setAttribute('x2', d.target.x - ux * r2);
      this.setAttribute('y2', d.target.y - uy * r2);
    });
    node.attr('transform', d => `translate(${d.x},${d.y})`);
  };
  sim.on('tick', colocar).on('end', hacerFit);
  colocar();

  if (!nuevos) {
    // Repintado sin nodos nuevos (maximizar, filtrar, cambiar de métrica):
    // todas las posiciones ya están decididas, no hay nada que simular.
    sim.stop();
    hacerFit();
  } else {
    // DESPLIEGUE. La simulación se resuelve entera aquí, en una sola
    // pasada síncrona, y se detiene. Antes quedaba corriendo varios
    // segundos: aunque los nodos ya colocados están fijados, cualquier
    // reacomodo posterior se veía como que todo seguía moviéndose.
    // Ahora los hijos nuevos aparecen ya asentados y a partir de ese
    // instante nada se mueve salvo que lo arrastre el usuario.
    // La simulación se resuelve entera aquí, en una sola pasada síncrona,
    // y se detiene. Antes el primer dibujo quedaba animado 1,2 s: el grafo
    // aparecía centrado y a los dos segundos se reubicaba de golpe.
    sim.stop();
    for (let i = 0; i < 320 && sim.alpha() > sim.alphaMin(); i++) sim.tick();
    colocar();
    hacerFit();
  }
}
