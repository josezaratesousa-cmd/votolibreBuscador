/* Panel lateral derecho: detalle de la unidad seleccionada. */
import { estado, nodo, validos, participacion, cerrarSeleccion } from '../nucleo/estado.js';
import { fmt, f1, f2, color, esc } from '../nucleo/util.js';
import { NIVEL, HIJOS } from '../nucleo/config.js';

let panel, scrim;

export function montar(elPanel, elScrim) {
  panel = elPanel; scrim = elScrim;
  panel.innerHTML = `
    <div class="dw-head">
      <button class="dw-close" id="dwClose" aria-label="Cerrar">✕</button>
      <div class="dw-eyebrow" id="dwNivel"></div>
      <h2 id="dwNombre">—</h2>
      <div class="dw-geo" id="dwGeo"></div>
    </div>
    <div class="dw-body" id="dwBody"></div>`;
  panel.querySelector('#dwClose').onclick = cerrarSeleccion;
  scrim.onclick = cerrarSeleccion;
  addEventListener('keydown', e => { if (e.key === 'Escape') cerrarSeleccion(); });
}

export function pintar() {
  if (!estado.seleccion) { cerrar(); return; }
  const n = nodo(estado.seleccion);
  if (!n) { cerrar(); return; }

  const v = validos(n), p = participacion(n);
  panel.querySelector('#dwNivel').textContent = NIVEL[n.nivel];
  panel.querySelector('#dwNombre').textContent = n.nombre;

  const ruta = []; let id = n.padre;
  while (id && estado.nodos[id]) { ruta.unshift(estado.nodos[id].nombre); id = estado.nodos[id].padre; }
  panel.querySelector('#dwGeo').textContent = ruta.join(' › ');

  const orden = n.vec.map((x, i) => i).filter(i => n.vec[i] > 0).sort((a, b) => n.vec[b] - n.vec[a]);
  const mx = n.vec[orden[0]] || 1;

  panel.querySelector('#dwBody').innerHTML = `
    <div class="dw-cifras">
      <div class="dwc"><span class="k">Cantidad de votantes</span><span class="v">${fmt(n.em)}</span></div>
      <div class="dwc oro"><span class="k">Votos válidos</span><span class="v">${fmt(v)}</span></div>
      <div class="dwc rojo"><span class="k">Votos nulos</span><span class="v">${fmt(n.nl)}</span></div>
      <div class="dwc"><span class="k">Votos en blanco</span><span class="v">${fmt(n.bl)}</span></div>
    </div>
    <div class="dw-part">${p === null
      ? 'Sin padrón registrado: la participación no puede calcularse'
      : `Participación ${f1(p)}% sobre un padrón de ${fmt(n.el)}`}
      ${p === null ? '' : `<div class="pb"><i style="width:${Math.min(p, 100)}%"></i></div>`}</div>
    <h3 class="dw-sec">Resultados</h3>
    ${orden.map(i => {
      const g = estado.grupos[i], col = color(g.color);
      return `<div class="dwbar">
        <div class="r1"><span class="nm">${esc(g.nombre)}</span><span class="vt">${fmt(n.vec[i])}</span></div>
        <div class="tr"><i style="width:${100 * n.vec[i] / mx}%;background:${col}"></i></div>
        <div class="pc">${f2(100 * n.vec[i] / v)}% · ${esc(g.detalle)}</div>
      </div>`;
    }).join('')}
    ${n.hijos.length ? `<div class="nota">Este ${NIVEL[n.nivel].toLowerCase()} tiene ${n.hijos.length}
      ${HIJOS[n.nivel].toLowerCase()} cargados. Doble clic en su nodo del bloom los despliega dentro del mismo grafo, sin cerrar lo ya abierto.</div>` : ''}
    <div class="nota">${n.nivel >= 4 ? '' : fmt(n.cen) + ' centros de votación. '
      }Válidos + blancos + nulos = ${fmt(v + n.bl + n.nl)} frente a ${fmt(n.em)} votantes registrados.${
      (v + n.bl + n.nl) > n.em
        ? ' <b>Hay más votos que votantes registrados.</b>' : ''}</div>`;

  panel.classList.add('on');
  panel.setAttribute('aria-hidden', 'false');
  scrim.classList.add('on');
}

export function cerrar() {
  panel.classList.remove('on');
  panel.setAttribute('aria-hidden', 'true');
  scrim.classList.remove('on');
}
