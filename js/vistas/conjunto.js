/* ============================================================
   Panel del conjunto de trabajo, en la barra lateral.

   Aparece solo cuando hay algo dentro: mientras no seleccionas nada, el
   sidebar sigue mostrando los resultados de la unidad navegada, que es lo
   que ya funcionaba.
   ============================================================ */
import * as C from '../nucleo/conjunto.js';
import { navegar, seleccionar, marcar, estado, suscribir, nodo } from '../nucleo/estado.js';
import * as B from './bloom.js';
import * as EX from './exportar.js';
import * as G from '../nucleo/grafo_conjunto.js';
import { evento, fmt, f1, esc } from '../nucleo/util.js';

const NIVEL = ['', 'Provincia', 'Distrito', 'Corregimiento', 'Centro', 'Mesa'];

/* Qué unidad se está viendo en el grafo. Antes se leía de estado.seleccion,
   pero navegar() lo limpia: la fila quedaba marcada un instante y al primer
   movimiento del ratón ya no se sabía cuál estaba abierta. */
let abierta = null;
let caja;

export function montar(sidebar) {
  caja = document.createElement('section');
  caja.className = 'cj';
  caja.hidden = true;
  // Va arriba del todo, justo bajo la cabecera. Estaba antes del pie de
  // fuentes y quedaba por debajo de la lista de candidaturas: se creaba
  // bien pero no se veía sin hacer scroll en la barra lateral, y parecía
  // que añadir a la selección no hacía nada.
  const stats = sidebar.querySelector('.stats');
  sidebar.insertBefore(caja, stats || null);

  caja.addEventListener('click', e => {
    const q = e.target.closest('[data-quitar]');
    if (q) { e.stopPropagation(); C.quitar(q.dataset.quitar); return; }
    if (e.target.closest('[data-vaciar]')) {
      // Había otro botón que hacía casi lo mismo ("Limpiar y volver al
      // mapa"): dos formas de vaciar es una de más. Vaciar deshace el grafo
      // y devuelve la vista nacional, porque quedarse dentro de un conjunto
      // que ya no existe no lleva a ningún sitio.
      abierta = null;
      G.limpiar();
      C.vaciar();
      navegar('PA');
      return;
    }
    const graf = e.target.closest('[data-graficar]');
    if (graf) { abrirMenuConjunto(e); return; }
    const ir = e.target.closest('[data-ir]');
    if (ir) {
      // Antes navegaba a esa unidad, y eso deshacía el conjunto: cambiaba la
      // raíz del bloom y el mapa volvía al país. Ahora solo la marca y abre
      // su detalle -- la selección sigue siendo lo que se está mirando.
      abrirMenu(e, ir.dataset.ir);
    }
  });

  C.suscribir(pintar);
  suscribir(ev => { if (ev === 'seleccion' || ev === 'navegar') pintar(); });
  pintar();
}

let antes = 0;

/* ── menú de la fila ─────────────────────────────────────────────
   Un clic ya no abre el detalle directamente: la unidad puede llevarse a
   tres sitios distintos y elegir es mejor que adivinar.
   ─────────────────────────────────────────────────────────────── */
function cerrarMenu() {
  document.querySelectorAll('.cj-menu').forEach(m => m.remove());
}

/** Menú del botón amarillo: cómo dibujar la selección entera. */
function abrirMenuConjunto(ev) {
  ev.stopPropagation();
  cerrarMenu();
  const m = document.createElement('div');
  m.className = 'cj-menu';
  m.innerHTML = `
    <button data-acc="con"><i>⊖</i>Grafo resumido<em>${C.cuantos()} nodos</em></button>
    <button data-acc="exp"><i>⊕</i>Grafo extendido<em>hasta mesa</em></button>
    <div class="cj-sep"></div>
    ${esTelefono() ? `
      <button data-acc="cifras"><i>▤</i>Ver resultados<em>cifras y distribución</em></button>
      <div class="cj-sep"></div>` : ''}
    <button data-acc="exportar"><i>↧</i>Exportar datos<em>JSON o CSV</em></button>`;
  m.addEventListener('click', e => {
    e.stopPropagation();
    const b = e.target.closest('[data-acc]');
    if (!b) return;
    cerrarMenu();
    if (b.dataset.acc === 'exportar') { EX.abrir(); return; }
    // En telefono las cifras del agregado se ocultan para dejar sitio a la
    // lista; esto las trae de vuelta bajo peticion, con su vuelta atras.
    if (b.dataset.acc === 'cifras') { modoCifras(true); return; }
    verConjunto(b.dataset.acc === 'exp');
  });
  colocar(m, ev);
}

/** Coloca el menú junto al cursor sin salirse de la ventana. */
function colocar(m, ev) {
  m.style.visibility = 'hidden';
  document.body.appendChild(m);
  const r = m.getBoundingClientRect();
  m.style.left = Math.min(ev.clientX + 8, innerWidth - r.width - 10) + 'px';
  m.style.top = Math.max(8, Math.min(ev.clientY - 8, innerHeight - r.height - 10)) + 'px';
  m.style.visibility = '';
}

function abrirMenu(ev, id) {
  // El listener global que cierra el menu vive en window, asi que el MISMO
  // clic que lo abre burbujeaba hasta alli y lo cerraba en el acto: el menu
  // aparecia y desaparecia en el mismo fotograma.
  ev.stopPropagation();
  cerrarMenu();
  const u = C.lista().find(x => x.geo_id === id);
  const hoja = u && u.nivel >= 5;

  const m = document.createElement('div');
  m.className = 'cj-menu';
  // Contraer primero: es el modo por defecto, al que se vuelve. Y nunca
  // deshabilitado -- estaba atado a que la unidad figurase en `expandidos`,
  // pero una rama puede tener nietos abiertos sin estarlo ella misma.
  m.innerHTML = `
    ${hoja
      ? `<button data-acc="con"><i>⊖</i>Grafo resumido<em>con sus vecinas</em></button>
         <button data-acc="exp"><i>⊕</i>Grafo extendido<em>todo el corregimiento</em></button>
         <div class="cj-sep"></div>`
      : `
      <button data-acc="con"><i>⊖</i>Grafo resumido</button>
      <button data-acc="exp"><i>⊕</i>Grafo extendido<em>hasta mesa</em></button>
      <div class="cj-sep"></div>`}
    <button data-acc="ver"><i>▤</i>Ver resultados</button>`;
  colocar(m, ev);
  // El menu vive en <body>, no dentro del panel: la delegacion de eventos
  // del panel no lo alcanzaba nunca y ninguna opcion hacia nada. Escucha
  // sus propios clics.
  m.addEventListener('click', e => {
    e.stopPropagation();
    const b = e.target.closest('[data-acc]');
    if (!b) return;
    const accion = b.dataset.acc;
    cerrarMenu();
    if (accion === 'ver') {
      // Los centros y las mesas de una búsqueda no existen como nodo hasta
      // que se arma el grafo: el detalle no encontraba nada y se cerraba al
      // instante. Se arma primero -- sin navegar, así que la vista actual no
      // cambia -- y entonces sí hay unidad que enseñar.
      if (!nodo(id)) G.construir();
      seleccionar(id);
    }
    else verUnidad(id, accion === 'exp');
  });
}

addEventListener('click', e => { if (!e.target.closest('.cj-menu')) cerrarMenu(); });
addEventListener('keydown', e => { if (e.key === 'Escape') cerrarMenu(); });

/**
 * El menú de una fila cambia el ÁMBITO del bloom: se pasa a ver esa unidad
 * sola. Antes actuaba sobre su rama dentro del conjunto, así que extender
 * una dejaba las otras dos al lado y el grafo nunca era de una unidad.
 */
async function verUnidad(id, extendido) {
  modoGrafo(true);      // tambien al graficar una sola unidad
  const fila = caja.querySelector(`[data-ir="${CSS.escape(id)}"]`);
  if (fila && extendido) fila.classList.add('cargando');
  B.mostrarCargador(true, extendido ? 'Desplegando hasta mesa…' : 'Construyendo el grafo…');

  // Los dos modos dibujan la misma cadena de padres; se diferencian en
  // cuánto BAJAN desde la unidad elegida: resumido un nivel, extendido
  // hasta mesa. Con las mesas el "bajar" no existe y el contexto lo da la
  // altura a la que se empieza: su centro, o todo su corregimiento.
  abierta = id;
  pintar();
  // Con una selección activa la cadena YA trae toda la ascendencia de la
  // unidad, el centro incluido, así que se mira la unidad misma. El apaño de
  // subir al centro era para la vista suelta; aplicado aquí, apuntaba a un
  // id que en este grafo no existe -- el centro es un eslabón de ruta -- y
  // el grafo se quedaba cortado en el corregimiento, sin centro ni mesa.
  const u = C.lista().find(x => x.geo_id === id);
  const objetivo = (!C.cuantos() && u && u.nivel >= 5 && u.padre_id)
    ? (extendido ? u.padre_id.split('.')[0] : u.padre_id)
    : id;

  try {
    await B.verEnContexto(objetivo, extendido && objetivo === id);
    if (objetivo !== id) marcar(id);      // la mesa, resaltada dentro
  } finally {
    B.mostrarCargador(false);
    B.reencuadrar();
    lienzoArriba();
    if (fila) fila.classList.remove('cargando');
  }
}


/** El botón amarillo: el ámbito es la selección entera. */
/* ── modo grafo en telefono ──────────────────────────────────────
   Graficar lleva a pantalla completa, porque un grafo en el hueco que queda
   bajo la lista no se lee. Y con un boton para volver: sin el, la unica
   salida seria el gesto de atras del navegador, que cierra la aplicacion.
   ─────────────────────────────────────────────────────────────── */
const esTelefono = () => matchMedia('(max-width:640px)').matches;

function botonVolver() {
  let b = document.getElementById('volverLista');
  if (b) return b;
  b = document.createElement('button');
  b.id = 'volverLista';
  b.className = 'volver-lista';
  b.innerHTML = '<span>&#8592;</span> Volver al resultado';
  b.onclick = () => {
    document.body.classList.remove('viendo-grafo');
    pintar();
  };
  document.body.appendChild(b);
  return b;
}

function modoGrafo(activo) {
  if (!esTelefono()) return;
  document.body.classList.toggle('viendo-grafo', activo);
  botonVolver();
  if (activo) scrollTo({ top: 0, behavior: 'smooth' });
}

async function verConjunto(extendido) {
  evento('grafo', extendido ? 'extendido' : 'resumido');
  modoGrafo(true);
  const raiz = G.construir();
  if (!raiz) return;
  abierta = null;            // se ve el conjunto entero: ninguna fila destaca
  pintar();
  B.verTodo();               // fuera el filtro de una vista anterior
  B.mostrarCargador(true, extendido ? 'Desplegando hasta mesa…' : 'Construyendo el grafo…');
  navegar(raiz);
  G.abrirCadena();          // navegar limpia los desplegados
  if (extendido) await B.expandirRama(raiz);
  B.mostrarCargador(false);
  B.reencuadrar();
  lienzoArriba();
}

/** El contenedor del grafo guarda su scroll entre vistas. */
function lienzoArriba() {
  const l = document.getElementById('lienzo');
  if (l) { l.scrollTop = 0; l.scrollLeft = 0; }
  const c = document.getElementById('contenido');
  if (c) c.scrollTo({ top: c.scrollHeight, behavior: 'smooth' });
}

export function pintar() {
  const n = C.cuantos();
  caja.hidden = n === 0;
  if (!n) { antes = 0; return; }
  const crecio = n > antes;
  antes = n;

  const us = C.lista();
  const tot = us.reduce((s, u) => s + (u.votantes || 0), 0);

  // En telefono, con seleccion hecha, la barra lateral se queda SOLO con la
  // lista y su boton de graficar: las cifras y las barras del agregado
  // empujaban lo accionable fuera de la pantalla.
  document.body.classList.toggle('hay-seleccion', n > 0);
  if (n === 0) document.body.classList.remove('viendo-grafo');

  caja.innerHTML = `
    <div class="cj-cab">
      <div>
        <b>Selección</b>
        <span class="cj-n">${n} unidad${n === 1 ? '' : 'es'} · ${fmt(tot)} votantes</span>
      </div>
      <button class="cj-vaciar" data-vaciar title="Vaciar la selección">Vaciar</button>
    </div>
    ${estado.actual !== G.RAIZ && nodo(estado.actual)
      ? `<div class="cj-aviso">En el grafo:
          <b>${esc(nodo(estado.actual).nombre)}</b>. Las cifras de arriba son
          el total de la selección.</div>`
      : ''}
    <button class="cj-graficar" data-graficar>
      Grafo del resultado <span class="fl">▾</span>
      <small>Se agregaron ${n} elemento${n === 1 ? '' : 's'}</small>
    </button>
    ${C.consulta() ? `<div class="cj-origen">de “${esc(C.consulta())}”</div>` : ''}
    <div class="cj-lista">
      ${us.map(u => `
        <div class="cj-fila ${abierta === u.geo_id ? 'activa' : ''}"
             data-ir="${esc(u.geo_id)}">
          <span class="cj-niv">${NIVEL[u.nivel] || ''}</span>
          <div class="cj-med">
            <div class="nom">${esc(u.nombre)}</div>
            <div class="rut">${esc(u.contexto || '')}</div>
          </div>
          <div class="cj-der">
            <div class="a">${fmt(u.votantes)}</div>
            <div class="b">${u.ganador ? esc(u.ganador) + ' ' + f1(u.pct_ganador) + '%' : ''}</div>
          </div>
          <button class="cj-x" data-quitar="${esc(u.geo_id)}" title="Quitar">✕</button>
        </div>`).join('')}
    </div>`;

  if (crecio) {
    caja.classList.remove('cj-nuevo');
    void caja.offsetWidth;              // reinicia la animación
    caja.classList.add('cj-nuevo');
    caja.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
}

/* Cifras del agregado bajo petición (teléfono).
   Se ocultan por defecto porque empujan la lista fuera de la pantalla, pero
   siguen siendo el resumen de lo que se ha seleccionado: no pueden quedar
   inaccesibles, solo fuera del camino. */
function modoCifras(activo) {
  document.body.classList.toggle('viendo-cifras', activo);
  let b = document.getElementById('volverCifras');
  if (!b) {
    b = document.createElement('button');
    b.id = 'volverCifras';
    b.className = 'volver-lista';
    b.innerHTML = '<span>&#8592;</span> Volver a la lista';
    b.onclick = () => modoCifras(false);
    document.body.appendChild(b);
  }
  if (activo) scrollTo({ top: 0, behavior: 'smooth' });
}
