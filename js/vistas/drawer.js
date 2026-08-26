/* Panel lateral derecho: detalle de la unidad seleccionada. */
import { estado, nodo, validos, participacion, cerrarSeleccion } from '../nucleo/estado.js';
import { fmt, f1, f2, color, esc } from '../nucleo/util.js';
import { NIVEL, HIJOS } from '../nucleo/config.js';
import * as BK from './blockchain.js';

let panel, scrim;

/* Cada cargo tiene su propia elección en el índice de atestaciones. */
const ELECCION = {
  PRESIDENTE: 'PA2024',
  ALCALDE: 'PA2024-ALCALDE',
  REPRESENTANTE: 'PA2024-REPRESENTANTE',
};

export function montar(elPanel, elScrim) {
  panel = elPanel; scrim = elScrim;
  panel.innerHTML = `
    <div class="dw-head">
      <div class="dw-acciones">
        <button class="dw-exp" id="dwJson" title="Descargar en JSON">JSON</button>
        <button class="dw-exp" id="dwCsv" title="Descargar en CSV">CSV</button>
        <button class="dw-close" id="dwClose" aria-label="Cerrar">✕</button>
      </div>
      <div class="dw-eyebrow" id="dwNivel"></div>
      <h2 id="dwNombre">—</h2>
      <div class="dw-geo" id="dwGeo"></div>
    </div>
    <div class="dw-body" id="dwBody"></div>
    <button class="dw-bk" id="dwBk" hidden
            title="Esta acta está registrada en blockchain">
      <i aria-hidden="true">◆</i><span>Blockchain</span>
    </button>`;
  panel.querySelector('#dwClose').onclick = cerrarSeleccion;
  panel.querySelector('#dwBk').onclick = () => {
    const n = nodo(estado.seleccion);
    if (n) BK.abrir(n.id);
  };
  panel.querySelector('#dwJson').onclick = () => descargar('json');
  panel.querySelector('#dwCsv').onclick = () => descargar('csv');
  scrim.onclick = cerrarSeleccion;
  addEventListener('keydown', e => { if (e.key === 'Escape') cerrarSeleccion(); });
}

export function pintar() {
  if (!estado.seleccion) { cerrar(); return; }
  const n = nodo(estado.seleccion);
  if (!n) { cerrar(); return; }

  // La pestaña de blockchain solo en las actas que están atestadas: el
  // índice se pide una vez por elección y se guarda.
  const bk = panel.querySelector('#dwBk');
  bk.hidden = true;
  // al cambiar de acta se cierra el registro abierto: si no, se quedaba
  // mostrando el de la anterior junto a las cifras de la nueva
  BK.cerrar();
  BK.cargarIndice(ELECCION[estado.cargo]).then(() => {
    if (estado.seleccion === n.id) bk.hidden = !BK.trxidDe(n.id);
  });

  const v = validos(n), p = participacion(n);
  panel.querySelector('#dwNivel').textContent = NIVEL[n.nivel];
  panel.querySelector('#dwNombre').textContent = n.nombre;

  // Solo la ruta geográfica. La cadena de padres incluye el nodo de la
  // consulta cuando la unidad viene de una búsqueda, y acababa colando la
  // pregunta entera -- "actas agrupadas por circuito donde perdió Mulino" --
  // delante de la provincia, como si formara parte del territorio.
  const ruta = []; let id = n.padre;
  while (id && estado.nodos[id]) {
    const x = estado.nodos[id];
    if (!x.esBusqueda) ruta.unshift(x.nombre);
    id = x.padre;
  }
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
    <h3 class="dw-sec">Participación</h3>
    ${p === null
      ? `<div class="dw-part vacia">Sin padrón registrado: la participación
           no puede calcularse</div>`
      // Una sola fila: la cifra a la izquierda y la barra ocupando el resto.
      // Con la barra debajo, el porcentaje se leía como un dato más de texto
      // y no como lo que es -- cuánto del padrón llegó a votar.
      : `<div class="dw-part">
           <span class="pct ${p > 100 ? 'alto' : ''}">${f1(p)}%</span>
           <span class="pb"><i style="width:${Math.min(p, 100)}%"></i></span>
           <span class="de">de ${fmt(n.el)}</span>
         </div>`}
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
    ${(() => {
      // La suma solo se menciona cuando NO cuadra. Decir "255 frente a 255"
      // es repetir dos veces el mismo número y hace que se deje de leer la
      // nota, justo donde alguna vez dirá algo que importa.
      const suma = v + n.bl + n.nl, desfase = suma - n.em;
      const centros = n.nivel < 4 && n.cen ? `${fmt(n.cen)} centros de votación.` : '';
      const aviso = desfase === 0 ? '' :
        `<b>${desfase > 0 ? 'Hay ' + fmt(desfase) + ' votos más que votantes'
                          : 'Faltan ' + fmt(-desfase) + ' votos respecto a los votantes'}
         registrados:</b> ${fmt(suma)} frente a ${fmt(n.em)}.`;
      // Votó más gente de la registrada en el padrón. NO es un descuadre del
      // acta -- sus cifras internas cuadran -- sino que el padrón publicado
      // por mesa no recoge a los votantes especiales: traslados, personal
      // electoral. En centros pequeños eso dispara el porcentaje.
      const exceso = n.el > 0 && n.em > n.el
        ? `<b>Votaron ${fmt(n.em - n.el)} personas más de las registradas</b>
           en el padrón de esta mesa (${fmt(n.em)} sobre ${fmt(n.el)}). El
           padrón publicado no incluye a los votantes especiales, y en centros
           pequeños esa diferencia pesa mucho.`
        : '';
      return centros || aviso || exceso
        ? `<div class="nota">${centros} ${aviso} ${exceso}</div>` : '';
    })()}`;

  panel.classList.add('on');
  panel.setAttribute('aria-hidden', 'false');
  scrim.classList.add('on');
}

export function cerrar() {
  panel.classList.remove('on');
  panel.setAttribute('aria-hidden', 'true');
  scrim.classList.remove('on');
}

/* ── exportar la unidad abierta ───────────────────────────────────
   Lo que se ve en el panel, en un archivo. Se incluye el desglose por
   candidatura y, si los tiene cargados, sus hijos directos: es lo que
   alguien querria pegar en una hoja de cálculo para revisarlo aparte.
   ─────────────────────────────────────────────────────────────── */
function filaDe(n) {
  const v = validos(n), p = participacion(n);
  const f = {
    geo_id: n.id,
    nivel: NIVEL[n.nivel] || '',
    nombre: n.nombre,
    padron: n.el || 0,
    votantes: n.em || 0,
    validos: v,
    blancos: n.bl || 0,
    nulos: n.nl || 0,
    // null y no -1: en un archivo, un centinela lo interpreta mal cualquiera
    participacion: p === null ? null : +p.toFixed(2),
  };
  (estado.grupos || []).forEach((g, i) => { f[g.nombre] = (n.vec || [])[i] || 0; });
  return f;
}

const csvCampo = x => {
  if (x === null || x === undefined) return '';
  const t = String(x);
  return /[",;\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
};

function descargar(formato) {
  const n = nodo(estado.seleccion);
  if (!n) return;
  const filas = [filaDe(n)].concat(
    (n.hijos || []).map(h => nodo(h)).filter(Boolean).map(filaDe));

  let cuerpo, tipo;
  if (formato === 'csv') {
    const cols = Object.keys(filas[0]);
    // ";" y BOM: asi lo abre Excel en espanol sin pelearse con los acentos
    cuerpo = '\uFEFF' + [cols.join(';')]
      .concat(filas.map(f => cols.map(c => csvCampo(f[c])).join(';'))).join('\r\n');
    tipo = 'text/csv;charset=utf-8';
  } else {
    cuerpo = JSON.stringify({
      generado: new Date().toISOString(),
      cargo: estado.cargo,
      unidad: filas[0],
      candidaturas: (estado.grupos || []).map(g => g.nombre),
      hijos: filas.slice(1),
    }, null, 2);
    tipo = 'application/json';
  }

  const slug = n.nombre.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase();
  const url = URL.createObjectURL(new Blob([cuerpo], { type: tipo }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `votolibre-${slug}-${new Date().toISOString().slice(0, 10)}.${formato}`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 20000);
}
