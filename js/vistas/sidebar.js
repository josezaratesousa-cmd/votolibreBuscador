/* Panel izquierdo: cifras y distribución de votos del nodo actual. */
import * as C from '../nucleo/conjunto.js';
import * as G from '../nucleo/grafo_conjunto.js';
import { estado, nodo, validos, participacion, cadena, navegar } from '../nucleo/estado.js';
import { fmt, f1, f2, color, esc } from '../nucleo/util.js';
import { FUENTE } from '../nucleo/config.js';

let raiz;

export function montar(el) {
  raiz = el;
  raiz.innerHTML = `
    <div class="sb-head">
      <div class="sb-eyebrow">Resultados</div>
      <div class="sb-title"><span class="iso" id="sbIso">PA</span><h1 id="sbNombre">—</h1></div>
      <div class="migas" id="migas"></div>
    </div>
    <div class="stats" id="stats"></div>
    <div class="dist-head"><b>Distribución de Votos</b><span id="sbCentros"></span></div>
    <div class="lista" id="lista"></div>
    <details class="pie-fuente">
      <summary>Notas</summary>
      <ul>${FUENTE.map(f => `<li>${f}</li>`).join('')}</ul>
    </details>`;
  raiz.addEventListener('click', e => {
    const b = e.target.closest('[data-ir]');
    if (b) navegar(b.dataset.ir);
  });
}

export function pintar() {
  // Con una selección activa estas cifras son SIEMPRE su total, se esté
  // viendo lo que se esté viendo en el grafo. Antes seguían al nodo abierto
  // y bastaba entrar a una unidad para que el panel dejara de hablar del
  // conjunto sin avisar; el detalle de una unidad suelta ya lo da el panel
  // lateral derecho.
  // El nodo raiz del grafo solo existe DESPUES de graficar: hasta entonces
  // el panel caia al total nacional y mostraba las cifras del pais como si
  // fueran las de la busqueda. C.totales() las calcula de la seleccion
  // misma, se haya graficado o no.
  const raizSel = C.cuantos() ? (nodo(G.RAIZ) || C.totales()) : null;
  const n = raizSel || nodo(estado.actual);
  if (!n) return;
  raiz.querySelector('#sbIso').textContent = n.id === 'PA' ? 'PA' : n.id;
  // el nombre puede ser una consulta larga: el CSS la recorta a dos lineas,
  // pero el title deja ver el texto completo al pasar el raton
  const t = raiz.querySelector('#sbNombre');
  t.textContent = n.nombre;
  t.title = n.nombre;

  const c = cadena(n.id);
  raiz.querySelector('#migas').innerHTML = c.length < 2
    ? '<span>Haga clic en una provincia del mapa</span>'
    : c.map((x, i) => i === c.length - 1
        ? `<span>${esc(x.nombre)}</span>`
        : `<button data-ir="${x.id}">${esc(x.nombre)}</button><span>›</span>`).join(' ');

  const v = validos(n);
  raiz.querySelector('#stats').innerHTML = `
    <div class="stat neutro"><div class="n">${fmt(n.el)}</div><div class="l">Electores</div></div>
    <div class="stat neutro"><div class="n">${
      participacion(n) === null ? 'n/d' : f1(participacion(n)) + '%'
    }</div><div class="l">Participación</div></div>
    <div class="stat neutro"><div class="n">${fmt(n.em)}</div><div class="l">Votantes</div></div>
    <div class="stat"><div class="n">${fmt(v)}</div><div class="l">Votos válidos</div></div>`;
  raiz.querySelector('#sbCentros').textContent = n.esBusqueda
    ? `${n.hijos.length} unidad${n.hijos.length === 1 ? '' : 'es'} · ${fmt(n.cen)} centros`
    : `${fmt(n.cen)} centros`;

  // Con una selección en curso, el reparto puede estar a medias mientras
  // llegan los vectores de los centros: mejor decirlo que enseñar una
  // distribución que no cuadra con los KPIs de arriba.
  if (n.repartoParcial) {
    raiz.querySelector('#lista').innerHTML =
      `<div class="sb-nota">Calculando el reparto de votos de la selección…</div>`;
    return;
  }
  const orden = n.vec.map((val, i) => i).filter(i => n.vec[i] > 0).sort((a, b) => n.vec[b] - n.vec[a]);
  const mx = n.vec[orden[0]] || 1;
  raiz.querySelector('#lista').innerHTML = orden.map((i, k) => {
    const g = estado.grupos[i], col = color(g.color);
    return `<div class="cand ${k === 0 ? 'lider' : ''}" style="border-left-color:${col}">
      ${k === 0 ? '<span class="badge1">1º</span>' : ''}
      <div class="ico" style="background:${col}">${esc(g.nombre.slice(0, 2).toUpperCase())}</div>
      <div class="mid">
        <div class="nm">${esc(g.nombre)}</div>
        <div class="pt">${esc(g.detalle)}</div>
        <div class="bar"><i style="width:${100 * n.vec[i] / mx}%;background:${col}"></i></div>
      </div>
      <div class="rt"><div class="vt">${fmt(n.vec[i])}</div><div class="pc">${f2(100 * n.vec[i] / v)}%</div></div>
    </div>`;
  }).join('');
}
