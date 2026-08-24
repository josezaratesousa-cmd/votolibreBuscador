/* ============================================================
   Registro en blockchain de un acta.

   La pestaña vertical vive pegada al panel de detalle y solo aparece en las
   actas que están atestadas. Al pulsarla se consulta el registro en el
   momento -- el anclaje en las redes tarda minutos, así que un acta recién
   atestada pasa de "transmitida" a "anclada" y una copia nuestra se
   quedaría vieja justo en lo que interesa.
   ============================================================ */
import { estado } from '../nucleo/estado.js';
import { esc } from '../nucleo/util.js';

let indice = null, cargando = null, caja;

/** Trxid de cada acta atestada, por elección. */
export async function cargarIndice(eleccion) {
  const clave = eleccion || 'PA2024';
  if (indice && indice.clave === clave) return indice.datos;
  if (cargando) return cargando;
  cargando = fetch(`api/atestadas.php?eleccion=${encodeURIComponent(clave)}`)
    .then(r => r.ok ? r.json() : {})
    .catch(() => ({}))
    .then(d => { indice = { clave, datos: d }; cargando = null; return d; });
  return cargando;
}

export function trxidDe(geoId) {
  return (indice && indice.datos[geoId]) || null;
}

const CORTO = (h, n = 8) => h && h.length > n * 2 ? `${h.slice(0, n)}…${h.slice(-n)}` : h;

const REDES = [
  ['lacchain', 'LACChain', 'red pública permisionada de bancos centrales'],
  ['rollux',   'Rollux',   'capa 2 sobre Syscoin, anclada a Bitcoin'],
  ['ipfs',     'IPFS',     'copia del acta accesible por su propio hash'],
  ['stamping', 'Stamping', 'certificado con la firma'],
];

export async function abrir(geoId, nombre) {
  const trxid = trxidDe(geoId);
  if (!trxid) return;
  if (!caja) montar();
  caja.classList.add('on');
  caja.querySelector('.bk-cuerpo').innerHTML =
    `<div class="bk-esperando">Consultando el registro…</div>`;
  caja.querySelector('.bk-titulo').textContent = nombre;

  let d;
  try {
    const r = await fetch(`api/blockchain.php?trxid=${encodeURIComponent(trxid)}`);
    d = await r.json();
  } catch { d = { ok: false }; }

  if (!d.ok) {
    caja.querySelector('.bk-cuerpo').innerHTML =
      `<div class="bk-esperando">No se pudo consultar el registro ahora mismo.</div>`;
    return;
  }
  pintar(d);
}

function montar() {
  caja = document.createElement('div');
  caja.className = 'bk-velo';
  caja.innerHTML = `
    <div class="bk-caja" role="dialog" aria-label="Registro en blockchain">
      <div class="bk-cab">
        <div>
          <span class="eti">Registro en blockchain</span>
          <b class="bk-titulo">—</b>
        </div>
        <button class="bk-x" data-bk-cerrar aria-label="Cerrar">✕</button>
      </div>
      <div class="bk-cuerpo"></div>
    </div>`;
  document.body.appendChild(caja);
  caja.addEventListener('click', e => {
    if (e.target === caja || e.target.closest('[data-bk-cerrar]')) caja.classList.remove('on');
  });
  addEventListener('keydown', e => {
    if (e.key === 'Escape' && caja.classList.contains('on')) caja.classList.remove('on');
  });
}

function pintar(d) {
  const enl = d.enlaces || {}, hs = d.hashes || {};
  const redes = REDES.filter(([k]) => enl[k]).map(([k, nom, que]) => `
    <a class="bk-red" href="${esc(enl[k])}" target="_blank" rel="noopener">
      <span class="bk-red-n">${nom}</span>
      <span class="bk-red-q">${que}</span>
      ${hs[k] ? `<span class="bk-red-h">${esc(CORTO(hs[k], 10))}</span>` : ''}
      <i class="bk-red-i">↗</i>
    </a>`).join('');

  caja.querySelector('.bk-cuerpo').innerHTML = `
    <div class="bk-estado ${d.coincide ? 'bien' : 'mal'}">
      <b>${d.coincide ? 'El acta no ha cambiado' : 'El acta NO coincide con lo registrado'}</b>
      <span>${d.coincide
        ? 'Se recalculó el hash del acta guardada y da el mismo valor que el registrado.'
        : 'El hash del acta guardada difiere del que se registró: los datos cambiaron después.'}</span>
    </div>

    <dl class="bk-datos">
      <dt>trxid</dt>
      <dd><a href="${esc(enl.stamping)}" target="_blank" rel="noopener"
             class="mono">${esc(d.trxid)}</a></dd>
      <dt>evidence</dt>
      <dd class="mono">${esc(d.evidence)}</dd>
      ${d.anclado ? `<dt>anclado</dt><dd>${esc(d.anclado)}${
        d.bloque ? ` · bloque ${esc(d.bloque)}` : ''}</dd>` : ''}
    </dl>

    <div class="bk-eti">Comprobable en</div>
    <div class="bk-redes">${redes}</div>

    <details class="bk-json">
      <summary>Ver el acta registrada</summary>
      <pre>${esc(d.json)}</pre>
    </details>`;
}
