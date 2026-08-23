/* ============================================================
   Mapa SVG de provincias. Colorea por métrica, hace zoom al
   entrar a una provincia y expone las unidades sin polígono.
   ============================================================ */
import {
  estado, nodo, validos, ganador, pct, margen, participacion,
  pintura, provinciaActual, navegar
} from '../nucleo/estado.js';
import { fmt, f1, color, esc, easeInOut, capaFlotante } from '../nucleo/util.js';
import { METRICAS } from '../nucleo/config.js';
import * as C from '../nucleo/conjunto.js';

const NS = 'http://www.w3.org/2000/svg';
let geo, svg, leyenda, elMetricas;
let bbox = {}, centro = {}, conGeo = [];
let vb = [0, 0, 100, 100], anim = null, tip = null;

/* ── geometría auxiliar ────────────────────────────────────── */
function analizar(d) {
  const anillos = d.split('Z').filter(s => s.trim()).map(s =>
    s.replace(/^M/, '').split('L').filter(p => p.trim()).map(p => p.trim().split(/\s+/).map(Number)));
  const todos = anillos.flat();
  const xs = todos.map(p => p[0]), ys = todos.map(p => p[1]);
  // centroide del anillo de mayor área: evita etiquetas fuera del polígono
  let mayor = anillos[0], ma = 0;
  anillos.forEach(r => {
    let a = 0;
    for (let i = 0; i < r.length; i++) { const j = (i + 1) % r.length; a += r[i][0] * r[j][1] - r[j][0] * r[i][1]; }
    a = Math.abs(a) / 2; if (a > ma) { ma = a; mayor = r; }
  });
  let cx = 0, cy = 0, A = 0;
  for (let i = 0; i < mayor.length; i++) {
    const j = (i + 1) % mayor.length;
    const f = mayor[i][0] * mayor[j][1] - mayor[j][0] * mayor[i][1];
    A += f; cx += (mayor[i][0] + mayor[j][0]) * f; cy += (mayor[i][1] + mayor[j][1]) * f;
  }
  A = A * .5 || 1;
  return {
    bbox: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)],
    centro: [cx / (6 * A), cy / (6 * A)]
  };
}

/* ── tooltip ───────────────────────────────────────────────── */
function ocultarTip() { document.querySelectorAll('.tt').forEach(t => t.remove()); tip = null; }
// Qué es cada cosa. En un grafo con cinco niveles y nombres que no lo
// delatan -- "Los Santos" es provincia Y distrito -- el nombre solo no basta.
const TIPO_UNIDAD = ['País', 'Provincia', 'Distrito', 'Corregimiento',
                     'Centro', 'Mesa'];

function mostrarTip(ev, n, pista) {
  ocultarTip();
  const g = estado.grupos[ganador(n)];
  const part = participacion(n);
  // El badge dice QUE ES el nodo, sin más. Que un eslabón de ruta agrega
  // solo la parte seleccionada ya se entiende por el contexto: se llegó a él
  // desde una selección. "Ruta" describía el papel del nodo, no su tipo, y
  // no significaba nada para quien lo leía.
  const tipo = n.esBusqueda ? 'Selección' : (TIPO_UNIDAD[n.nivel] || '');
  tip = document.createElement('div');
  tip.className = 'tt';
  tip.innerHTML = `<div class="tt-t">${esc(n.nombre)}
      ${tipo ? `<em class="tt-tipo">${esc(tipo)}</em>` : ''}</div>
    <div class="tt-r"><span>${esc(g.nombre)}</span><b>${f1(pct(n))}%</b></div>
    <div class="tt-r"><span>Margen</span><b>${f1(margen(n))} pts</b></div>
    <div class="tt-r"><span>Participación</span><b>${
      part === null ? 'n/d' : f1(part) + '%'}</b></div>
    <div class="tt-r"><span>Padrón</span><b>${n.el ? fmt(n.el) : '—'}</b></div>
    ${pista ? `<div class="tt-h">${pista}</div>` : ''}`;
  capaFlotante().appendChild(tip);
  moverTip(ev);
}
function moverTip(ev) {
  if (!tip) return;
  const r = tip.getBoundingClientRect();
  tip.style.left = Math.min(ev.clientX + 15, innerWidth - r.width - 10) + 'px';
  tip.style.top = Math.max(10, Math.min(ev.clientY - r.height - 14, innerHeight - r.height - 10)) + 'px';
}
export { mostrarTip, moverTip, ocultarTip };

/* ── viewBox ───────────────────────────────────────────────── */
function tween(dest, ms = 520) {
  const ini = vb.slice(), t0 = performance.now();
  cancelAnimationFrame(anim);
  const paso = t => {
    const k = Math.min((t - t0) / ms, 1), e = easeInOut(k);
    vb = ini.map((v, i) => v + (dest[i] - v) * e);
    svg.setAttribute('viewBox', vb.map(v => v.toFixed(1)).join(' '));
    if (k < 1) anim = requestAnimationFrame(paso);
  };
  anim = requestAnimationFrame(paso);
}
export function encuadrar() {
  // El mapa se queda siempre a nivel de provincias: entrar a una no
  // cambia el encuadre. El zoom solo se mueve con los botones.
  tween([0, 0, geo.w, geo.h]);
}
const escalar = f => {
  const cx = vb[0] + vb[2] / 2, cy = vb[1] + vb[3] / 2, w = vb[2] * f, h = vb[3] * f;
  tween([cx - w / 2, cy - h / 2, w, h], 300);
};

/* ── montaje ───────────────────────────────────────────────── */
export function montar(cont, geometria) {
  geo = geometria;
  vb = [0, 0, geo.w, geo.h];
  cont.innerHTML = `
    <div class="mapa-wrap">
      <div class="envivo"><i></i> OFICIAL · 5 may 2024</div>
      <div class="zoomer">
        <button class="zbtn" id="zin" aria-label="Acercar">+</button>
        <button class="zbtn" id="zout" aria-label="Alejar">−</button>
        <button class="zbtn" id="zajuste" aria-label="Ajustar al panel" title="Ajustar al panel"><svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><rect x="2.2" y="3.2" width="11.6" height="9.6" rx="1.6"/><circle cx="8" cy="8" r="1.7" fill="currentColor" stroke="none"/></svg></button>
        <button class="zbtn" id="zfit" aria-label="Pantalla completa" title="Pantalla completa">⛶</button>
      </div>
      <svg id="svgmapa" viewBox="0 0 ${geo.w} ${geo.h}" preserveAspectRatio="xMidYMid meet"
           role="img" aria-label="Mapa electoral de Panamá"></svg>
      <div class="leyenda" id="leyenda"></div>
      <div class="metricas" id="metricas"></div>
    </div>`;

  svg = cont.querySelector('#svgmapa');
  leyenda = cont.querySelector('#leyenda');
  elMetricas = cont.querySelector('#metricas');

  Object.entries(geo.paths).forEach(([k, d]) => {
    const a = analizar(d); bbox[k] = a.bbox; centro[k] = a.centro;
  });
  conGeo = Object.keys(geo.paths).map(k => k.slice(1));

  elMetricas.innerHTML = METRICAS.map(m =>
    `<button data-m="${m.id}" aria-pressed="${m.id === estado.metrica}">${m.etiqueta}</button>`).join('');
  elMetricas.addEventListener('click', e => {
    const b = e.target.closest('[data-m]'); if (!b) return;
    import('../nucleo/estado.js').then(m => m.setMetrica(b.dataset.m));
  });
  cont.querySelector('#zin').onclick = () => escalar(.7);
  cont.querySelector('#zout').onclick = () => escalar(1 / .7);
  // ajustar: devuelve el encuadre completo del país
  cont.querySelector('#zajuste').onclick = () => encuadrar();
  // el panel que se maximiza lo decide app.js; la vista solo avisa
  cont.querySelector('#zfit').onclick = () =>
    document.dispatchEvent(new CustomEvent('vl-max', { detail: 'mapa' }));

  construir();
}

function construir() {
  svg.innerHTML = '';
  const gp = document.createElementNS(NS, 'g'), gt = document.createElementNS(NS, 'g');
  svg.append(gp, gt);
  conGeo.forEach(id => {
    const n = nodo(id); if (!n) return;
    const p = document.createElementNS(NS, 'path');
    p.setAttribute('d', geo.paths['P' + id]);
    p.dataset.id = id;
    p.addEventListener('mousemove', e => { tip ? moverTip(e) : mostrarTip(e, n, 'Clic para entrar'); });
    p.addEventListener('mouseleave', ocultarTip);
    p.addEventListener('click', () => { ocultarTip(); navegar(id); });
    gp.appendChild(p);

    const t = document.createElementNS(NS, 'text');
    t.setAttribute('x', centro['P' + id][0]);
    t.setAttribute('y', centro['P' + id][1]);
    if (bbox['P' + id][2] - bbox['P' + id][0] < 70) t.setAttribute('class', 'chico');
    t.textContent = n.nombre.replace('COM. ', '').replace(' TJËR DI', '');
    t.dataset.id = id;
    gt.appendChild(t);
  });
}

/** Cuántas unidades del conjunto caen en cada provincia. */
function repartoConjunto() {
  const r = {};
  C.lista().forEach(u => {
    const p = String(u.geo_id).split('-')[0];
    r[p] = (r[p] || 0) + 1;
  });
  return r;
}

export function pintar() {
  if (!svg) return;
  const prov = provinciaActual();

  // Con una selección activa el mapa deja de ser el mapa del país y pasa a
  // ser el mapa de la selección: marca dónde caen esas unidades. No se
  // ocultan provincias -- se atenúan: los centros no tienen polígono propio,
  // así que esconder las demás dejaría un mapa sin referencia geográfica.
  const reparto = C.cuantos() ? repartoConjunto() : null;
  svg.classList.toggle('con-seleccion', !!reparto);
  svg.querySelectorAll('path').forEach(p => {
    const n = nodo(p.dataset.id); if (!n) return;
    const c = pintura(n);
    p.setAttribute('fill', c.bg);
    p.style.opacity = c.op;
    p.classList.toggle('activa', !!prov && prov.id === p.dataset.id);
    p.classList.toggle('fuera', !!reparto && !reparto[p.dataset.id]);
    p.classList.toggle('dentro', !!reparto && !!reparto[p.dataset.id]);
  });
  // Etiquetas: con selección activa, la provincia que tiene unidades muestra
  // cuántas; el nombre solo, sin el conteo, no diría nada nuevo.
  svg.querySelectorAll('text').forEach(t => {
    const base = t.dataset.nombre || t.textContent;
    t.dataset.nombre = base;
    if (reparto) {
      const n = reparto[t.dataset.id];
      t.textContent = n ? `${base} · ${n}` : base;
      t.style.opacity = n ? 1 : .35;
    } else {
      t.textContent = base;
      t.style.opacity = 1;
    }
  });
  elMetricas.querySelectorAll('[data-m]').forEach(b =>
    b.setAttribute('aria-pressed', b.dataset.m === estado.metrica));

  const r = estado.raiz;
  const orden = r.vec.map((v, i) => i).filter(i => r.vec[i] > 0)
    .sort((a, b) => r.vec[b] - r.vec[a]).slice(0, 6);
  leyenda.innerHTML = '<div class="lt">AGRUPACIONES</div>' + orden.map(i =>
    `<div class="lr"><i style="background:${color(estado.grupos[i].color)}"></i>${esc(estado.grupos[i].nombre)}</div>`).join('');
}
