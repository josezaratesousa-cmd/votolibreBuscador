/* ============================================================
   Registro en blockchain de un acta.

   Se muestra ENSANCHANDO el panel de detalle hacia la izquierda, no en una
   ventana aparte: con un modal encima habia que cerrarlo para volver a ver
   las cifras del acta, que es justo lo que se esta verificando. Las dos
   cosas tienen que poder mirarse a la vez.
   ============================================================ */
import { estado } from '../nucleo/estado.js';
import { esc } from '../nucleo/util.js';

let indice = null, cargando = null;
let ultimo = null;   // el registro que se esta mostrando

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

export function cerrar() {
  const panel = document.getElementById('drawer');
  if (!panel) return;
  panel.classList.remove('con-bk');
  // la pestana se oculta por CSS mientras el registro esta abierto; al
  // cerrarlo vuelve sola, sin repintar el detalle
  const z = panel.querySelector('.bk-zona');
  if (z) z.innerHTML = '';
}

const CORTO = (h, n = 7) => h && h.length > n * 2 ? `${h.slice(0, n)}…${h.slice(-n)}` : h;

const REDES = [
  ['lacchain', 'LACChain', 'red publica permisionada'],
  ['rollux',   'Rollux',   'capa 2 anclada a Bitcoin'],
  ['ipfs',     'IPFS',     'copia por su propio hash'],
  ['stamping', 'Stamping', 'certificado con la firma'],
];

function zonaDe(panel) {
  let z = panel.querySelector('.bk-zona');
  if (!z) {
    z = document.createElement('div');
    z.className = 'bk-zona';
    panel.insertBefore(z, panel.firstChild);
    z.addEventListener('click', e => {
      if (e.target.closest('[data-bk-cerrar]')) { cerrar(); return; }

      // Se copia y se descarga el JSON ORIGINAL, no el que se ve con
      // sangrado: el hash se calculo sobre el original y cualquier espacio
      // de mas lo cambiaria. Lo bonito es para leer, no para verificar.
      const cop = e.target.closest('[data-bk-copiar]');
      if (cop && ultimo) {
        navigator.clipboard.writeText(ultimo.json).then(() => {
          const t = cop.textContent;
          cop.textContent = 'Copiado';
          setTimeout(() => { cop.textContent = t; }, 1400);
        });
        return;
      }
      const baj = e.target.closest('[data-bk-bajar]');
      if (baj && ultimo) {
        const url = URL.createObjectURL(
          new Blob([ultimo.json], { type: 'application/json' }));
        const a = document.createElement('a');
        a.href = url;
        a.download = `acta-${ultimo.trxid.slice(0, 12)}.json`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 20000);
      }
    });
  }
  return z;
}

export async function abrir(geoId) {
  const trxid = trxidDe(geoId);
  if (!trxid) return;
  const panel = document.getElementById('drawer');
  const zona = zonaDe(panel);
  panel.classList.add('con-bk');
  zona.className = 'bk-zona';
  zona.innerHTML = `<div class="bk-esperando">Consultando el registro…</div>`;

  let d;
  try {
    const r = await fetch(`api/blockchain.php?trxid=${encodeURIComponent(trxid)}`);
    d = await r.json();
  } catch { d = { ok: false }; }

  if (!d.ok) {
    zona.innerHTML = `<div class="bk-esperando">No se pudo consultar ahora mismo.</div>`;
    return;
  }
  // el fondo da el veredicto antes de leer nada
  ultimo = d;
  zona.className = 'bk-zona ' + (d.coincide ? 'bien' : 'mal');
  zona.innerHTML = pintar(d);
}

/**
 * JSON con sus partes en color y sangrado.
 *
 * El acta se atesta en una sola linea -- el formato canonico no admite
 * espacios, porque cambiarian el hash -- pero leerla asi es imposible. Se
 * reformatea SOLO para mostrarla; lo que se copia y se descarga es el
 * original exacto, que es lo unico que verifica.
 */
function coloreado(txt) {
  let bonito = txt;
  try { bonito = JSON.stringify(JSON.parse(txt), null, 2); } catch {}
  return esc(bonito)
    .replace(/&quot;([^&]*?)&quot;(\s*:)/g, '<span class="jk">&quot;$1&quot;</span>$2')
    .replace(/:\s*&quot;([^&]*?)&quot;/g, ': <span class="js">&quot;$1&quot;</span>')
    .replace(/:\s*(-?\d+(?:\.\d+)?)/g, ': <span class="jn">$1</span>');
}

function pintar(d) {
  const enl = d.enlaces || {}, hs = d.hashes || {};
  const redes = REDES.filter(([k]) => enl[k]).map(([k, nom, que]) => `
    <a class="bk-red" href="${esc(enl[k])}" target="_blank" rel="noopener">
      <span class="bk-red-n">${nom}</span>
      <span class="bk-red-q">${que}</span>
      ${hs[k] ? `<span class="bk-red-h">${esc(CORTO(hs[k]))}</span>` : ''}
      <i class="bk-red-i">&#8599;</i>
    </a>`).join('');

  return `
    <div class="bk-cab">
      <span class="eti">Registro en blockchain</span>
      <button class="bk-x" data-bk-cerrar aria-label="Cerrar">&#10005;</button>
    </div>

    <div class="bk-veredicto">
      <i>${d.coincide ? '&#10003;' : '&#33;'}</i>
      <b>${d.coincide ? 'El acta no ha cambiado' : 'El acta NO coincide'}</b>
      <span>${d.coincide
          ? `Se recalculo el hash del acta ${d.origen === 'ipfs'
              ? 'publicada en IPFS' : 'registrada'} y da el mismo valor.`
        : 'El hash del acta guardada difiere del registrado: los datos cambiaron despues.'}</span>
    </div>

    <dl class="bk-datos">
      <dt>trxid</dt>
      <dd><a class="mono" href="${esc(enl.stamping)}" target="_blank" rel="noopener"
        >${esc(d.trxid)}</a></dd>
      <dt>evidence</dt>
      <dd class="mono">${esc(d.evidence)}</dd>
      ${d.anclado ? `<dt>anclado</dt><dd>${esc(d.anclado)}${
        d.bloque ? ` · bloque ${esc(d.bloque)}` : ''}</dd>` : ''}
      <dt>estado</dt>
      <dd>${d.estado === 'anchored' ? 'anclado en las redes'
            : 'transmitido · el anclaje tarda unos minutos'}</dd>
    </dl>

    <div class="bk-eti">Comprobable en</div>
    <div class="bk-redes">${redes}</div>

    <details class="bk-json">
      <summary>${d.origen === 'ipfs'
        ? 'Ver el acta publicada en IPFS' : 'Ver el acta registrada'}</summary>
      ${d.origen === 'ipfs' && d.bloque_ipfs ? `
        <p class="bk-proc">Descargada del bloque
          <b>${esc(String(d.bloque_ipfs.id))}</b>, que agrupa
          ${d.bloque_ipfs.actas} actas. Su raiz de Merkle
          <span class="mono">${esc(CORTO(d.bloque_ipfs.merkle_root, 9))}</span>
          es la que queda anclada en las redes.</p>` : `
        <p class="bk-proc">Todavia no esta en ningun bloque de IPFS: se
          publican al agrupar 1.024 actas. Este dato viene del registro de
          Stamping mientras tanto.</p>`}
      <div class="bk-code">
        <div class="bk-code-cab">
          <span>JSON atestado</span>
          <button data-bk-copiar title="Copiar al portapapeles">Copiar</button>
          <button data-bk-bajar title="Descargar el archivo">Descargar</button>
        </div>
        <pre>${coloreado(d.json)}</pre>
      </div>
    </details>`;
}
