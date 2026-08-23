/* ============================================================
   Panel del conjunto de trabajo, en la barra lateral.

   Aparece solo cuando hay algo dentro: mientras no seleccionas nada, el
   sidebar sigue mostrando los resultados de la unidad navegada, que es lo
   que ya funcionaba.
   ============================================================ */
import * as C from '../nucleo/conjunto.js';
import { navegar, seleccionar, marcar, estado, suscribir, nodo } from '../nucleo/estado.js';
import * as B from './bloom.js';
import * as G from '../nucleo/grafo_conjunto.js';
import { fmt, f1, esc } from '../nucleo/util.js';

const NIVEL = ['', 'Provincia', 'Distrito', 'Corregimiento', 'Centro', 'Mesa'];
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
    <button data-acc="exp"><i>⊕</i>Grafo extendido<em>hasta mesa</em></button>`;
  m.addEventListener('click', e => {
    e.stopPropagation();
    const b = e.target.closest('[data-acc]');
    if (!b) return;
    cerrarMenu();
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
    if (accion === 'ver') seleccionar(id);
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
  const fila = caja.querySelector(`[data-ir="${CSS.escape(id)}"]`);
  if (fila && extendido) fila.classList.add('cargando');
  // la fila se marca antes de empezar: con mesas la carga es de varios niveles
  B.mostrarCargador(true, extendido ? 'Desplegando hasta mesa…' : 'Construyendo el grafo…');

  // Una mesa como raíz daría un grafo de un solo nodo. Se entra a su centro
  // y se la deja marcada: lo que importa es compararla con sus vecinas.
  const u = C.lista().find(x => x.geo_id === id);
  if (u && u.nivel >= 5 && u.padre_id) {
    // Debajo de una mesa no hay nada, pero sí hay más contexto ARRIBA:
    //   resumido  → su centro, o sea sus mesas vecinas
    //   extendido → todo el corregimiento, con sus centros y sus mesas
    const centro = u.padre_id;                    // "8-7-19.743"
    const corregimiento = centro.split('.')[0];   // "8-7-19"
    const raiz = extendido ? corregimiento : centro;
    navegar(raiz);
    try {
      if (extendido) await B.expandirRama(raiz);
      marcar(id);                 // resaltarla, no abrir su ficha
    } finally {
      B.mostrarCargador(false);
      B.reencuadrar();
      lienzoArriba();
      if (fila) fila.classList.remove('cargando');
    }
    return;
  }
  // Resumido = la unidad EN SU CONTEXTO: la cadena de padres delante y sus
  // hijos detrás. Extendido sigue plantándola como raíz y bajando hasta mesa.
  if (!extendido) {
    try { await B.verEnContexto(id); }
    finally {
      B.mostrarCargador(false);
      B.reencuadrar();
      lienzoArriba();
      if (fila) fila.classList.remove('cargando');
    }
    return;
  }
  navegar(id);
  try {
    if (extendido) await B.expandirRama(id);
    // El lienzo conserva el desplazamiento del grafo anterior: sin
    // reencuadrar, el nuevo puede quedar fuera de la parte visible y parece
    // que no ha dibujado nada.
    B.reencuadrar();
    lienzoArriba();
  } finally {
    B.mostrarCargador(false);
    if (fila) fila.classList.remove('cargando');
  }
}

/** El botón amarillo: el ámbito es la selección entera. */
async function verConjunto(extendido) {
  const raiz = G.construir();
  if (!raiz) return;
  B.mostrarCargador(true, extendido ? 'Desplegando hasta mesa…' : 'Construyendo el grafo…');
  navegar(raiz);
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
        <div class="cj-fila ${estado.seleccion === u.geo_id ? 'activa' : ''}"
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
