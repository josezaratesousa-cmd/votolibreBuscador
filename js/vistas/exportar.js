/* ============================================================
   Exportar la selección a JSON o CSV.

   Se exportan las unidades TAL CUAL están en la selección, con sus cifras
   y su reparto por candidatura. Es lo que el usuario tiene delante: si
   quisiera todo el país, ya está el catálogo completo.
   ============================================================ */
import * as C from '../nucleo/conjunto.js';
import { estado } from '../nucleo/estado.js';
import { fmt, esc } from '../nucleo/util.js';

const NIVEL = ['', 'Provincia', 'Distrito', 'Corregimiento', 'Centro', 'Mesa'];
let caja, marcadas = new Set();

export function abrir() {
  if (!C.cuantos()) return;
  marcadas = new Set(C.lista().map(u => u.geo_id));   // todas por defecto
  if (!caja) montar();
  pintar();
  caja.classList.add('on');
}

function montar() {
  caja = document.createElement('div');
  caja.className = 'ex-velo';
  document.body.appendChild(caja);
  caja.addEventListener('click', e => {
    if (e.target === caja || e.target.closest('[data-ex-cerrar]')) return cerrar();

    const fila = e.target.closest('[data-ex-id]');
    if (fila) {
      const id = fila.dataset.exId;
      marcadas.has(id) ? marcadas.delete(id) : marcadas.add(id);
      pintar();
      return;
    }
    if (e.target.closest('[data-ex-todas]')) {
      const todas = marcadas.size === C.cuantos();
      marcadas = todas ? new Set() : new Set(C.lista().map(u => u.geo_id));
      pintar();
      return;
    }
    const fmtBtn = e.target.closest('[data-ex-formato]');
    if (fmtBtn) {
      caja.dataset.formato = fmtBtn.dataset.exFormato;
      pintar();
      return;
    }
    if (e.target.closest('[data-ex-generar]')) generar();
  });
}

export function cerrar() { if (caja) caja.classList.remove('on'); }

/* ── pantalla ────────────────────────────────────────────────── */
function pintar() {
  const us = C.lista();
  const n = marcadas.size;
  const formato = caja.dataset.formato || 'json';

  caja.innerHTML = `
    <div class="ex-caja" role="dialog" aria-label="Exportar datos">
      <div class="ex-cab">
        <div>
          <span class="eti">Exportar</span>
          <b>${n} de ${us.length} unidades</b>
        </div>
        <button class="ex-x" data-ex-cerrar aria-label="Cerrar">✕</button>
      </div>

      <div class="ex-lista">
        <label class="ex-fila ex-todas">
          <input type="checkbox" ${n === us.length ? 'checked' : ''}
                 ${n && n < us.length ? 'data-medio' : ''} data-ex-todas>
          <span class="ex-nom">Todas</span>
        </label>
        ${us.map(u => `
          <label class="ex-fila" data-ex-id="${esc(u.geo_id)}">
            <input type="checkbox" ${marcadas.has(u.geo_id) ? 'checked' : ''}>
            <span class="ex-niv">${NIVEL[u.nivel] || ''}</span>
            <span class="ex-nom">${esc(u.nombre)}
              <em>${esc(u.contexto || '')}</em></span>
            <span class="ex-num">${fmt(u.votantes)}</span>
          </label>`).join('')}
      </div>

      <div class="ex-pie">
        <div class="ex-formatos">
          <button data-ex-formato="json" class="${formato === 'json' ? 'on' : ''}">JSON</button>
          <button data-ex-formato="csv"  class="${formato === 'csv'  ? 'on' : ''}">CSV</button>
        </div>
        <button class="ex-generar" data-ex-generar ${n ? '' : 'disabled'}>Generar</button>
      </div>

      <div class="ex-progreso" hidden>
        <div class="ex-barra"><i></i></div>
        <span class="ex-pct">0%</span>
        <span class="ex-paso">Preparando…</span>
      </div>
    </div>`;

  // el "todas" a medias se marca como indeterminado, que no es un atributo
  const t = caja.querySelector('[data-ex-todas]');
  if (t) t.indeterminate = n > 0 && n < us.length;
}

/* ── generación ──────────────────────────────────────────────── */
const CAMPOS = [
  'geo_id', 'nivel', 'nombre', 'contexto', 'tipo', 'padron', 'votantes',
  'validos', 'blancos', 'nulos', 'participacion', 'pct_perdido',
  'ganador', 'pct_ganador', 'votos_ganador', 'margen',
];

/** Fila plana: las cifras primero y luego una columna por candidatura. */
function filaDe(u) {
  const f = {};
  CAMPOS.forEach(k => {
    // participación -1 significa "no aplica": en un archivo, vacío es más
    // honesto que un número que nadie va a interpretar bien
    f[k] = (k === 'participacion' && u[k] < 0) ? null : (u[k] ?? null);
  });
  (estado.grupos || []).forEach((g, i) => { f[g.nombre] = (u.vec || [])[i] ?? 0; });
  return f;
}

const csvCampo = v => {
  if (v === null || v === undefined) return '';
  const t = String(v);
  return /[",;\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
};

function aCSV(filas) {
  if (!filas.length) return '';
  const cols = Object.keys(filas[0]);
  // separador ";" y BOM: Excel en español abre así el archivo sin pelearse
  return '\uFEFF' + [cols.join(';')]
    .concat(filas.map(f => cols.map(c => csvCampo(f[c])).join(';')))
    .join('\r\n');
}

const espera = ms => new Promise(r => setTimeout(r, ms));

async function generar() {
  const prog = caja.querySelector('.ex-progreso');
  const barra = caja.querySelector('.ex-barra i');
  const pct = caja.querySelector('.ex-pct');
  const paso = caja.querySelector('.ex-paso');
  const boton = caja.querySelector('.ex-generar');
  prog.hidden = false;
  boton.disabled = true;

  const avanzar = async (p, txt) => {
    barra.style.width = p + '%';
    pct.textContent = p + '%';
    paso.textContent = txt;
    await espera(90);          // sin pausa el navegador no llega a pintarlo
  };

  const us = C.lista().filter(u => marcadas.has(u.geo_id));
  const formato = caja.dataset.formato || 'json';

  await avanzar(10, 'Reuniendo unidades…');
  const filas = [];
  for (let i = 0; i < us.length; i++) {
    filas.push(filaDe(us[i]));
    if (i % 25 === 0) await avanzar(10 + Math.round(60 * i / us.length), 'Componiendo filas…');
  }

  await avanzar(78, formato === 'csv' ? 'Escribiendo CSV…' : 'Escribiendo JSON…');
  const cuerpo = formato === 'csv'
    ? aCSV(filas)
    : JSON.stringify({
        generado: new Date().toISOString(),
        cargo: estado.cargo,
        consulta: C.consulta() || null,
        candidaturas: (estado.grupos || []).map(g => g.nombre),
        unidades: filas,
      }, null, 2);

  await avanzar(95, 'Preparando la descarga…');
  const nombre = `votolibre-seleccion-${new Date().toISOString().slice(0, 10)}.${formato}`;
  const url = URL.createObjectURL(new Blob([cuerpo], {
    type: formato === 'csv' ? 'text/csv;charset=utf-8' : 'application/json',
  }));
  await avanzar(100, 'Listo');

  paso.innerHTML = `<a class="ex-descargar" href="${url}" download="${nombre}">
      Descargar ${nombre.length > 34 ? formato.toUpperCase() : nombre}
    </a> · ${filas.length} unidades`;
  boton.disabled = false;
  setTimeout(() => URL.revokeObjectURL(url), 120000);
}
