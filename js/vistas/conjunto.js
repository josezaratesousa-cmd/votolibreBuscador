/* ============================================================
   Panel del conjunto de trabajo, en la barra lateral.

   Aparece solo cuando hay algo dentro: mientras no seleccionas nada, el
   sidebar sigue mostrando los resultados de la unidad navegada, que es lo
   que ya funcionaba.
   ============================================================ */
import * as C from '../nucleo/conjunto.js';
import { navegar, seleccionar, estado, suscribir } from '../nucleo/estado.js';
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
      G.limpiar();
      if (estado.actual === G.RAIZ) navegar('PA');
      C.vaciar();
      return;
    }
    if (e.target.closest('[data-salir]')) { navegar('PA'); return; }
    if (e.target.closest('[data-graficar]')) {
      const raiz = G.construir();
      if (raiz) navegar(raiz);
      return;
    }
    const ir = e.target.closest('[data-ir]');
    if (ir) {
      // Antes navegaba a esa unidad, y eso deshacía el conjunto: cambiaba la
      // raíz del bloom y el mapa volvía al país. Ahora solo la marca y abre
      // su detalle -- la selección sigue siendo lo que se está mirando.
      seleccionar(ir.dataset.ir);
      pintar();
    }
  });

  C.suscribir(pintar);
  suscribir(ev => { if (ev === 'seleccion') pintar(); });
  pintar();
}

let antes = 0;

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
    <button class="cj-graficar" data-graficar>Ver las ${n} en el bloom</button>
    <button class="cj-salir" data-salir>Volver al mapa completo</button>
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
