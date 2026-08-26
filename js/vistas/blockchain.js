/* ============================================================
   Registro en blockchain de un acta.

   Se muestra ENSANCHANDO el panel de detalle hacia la izquierda, no en una
   ventana aparte: con un modal encima habia que cerrarlo para volver a ver
   las cifras del acta, que es justo lo que se esta verificando. Las dos
   cosas tienen que poder mirarse a la vez.
   ============================================================ */
import { estado } from '../nucleo/estado.js';

/* Cada cargo tiene su indice: el vector se pide para la eleccion activa. */
const ELECCION = {
  PRESIDENTE: 'PA2024',
  ALCALDE: 'PA2024-ALCALDE',
  REPRESENTANTE: 'PA2024-REPRESENTANTE',
};
import { esc, evento } from '../nucleo/util.js';

let indice = null, cargando = null;
let ultimo = null;      // el registro que se esta mostrando
let geoActual = null;   // la unidad abierta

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
  ['lacchain', 'LNET', 'red publica permisionada'],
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
      // Al abrir un desplegable, la columna se mueve para dejarlo arriba: el
      // contenido crece hacia abajo, fuera de la vista, y el resultado de
      // pulsar quedaba donde no se estaba mirando.
      const sm = e.target.closest('.bk-json summary');
      if (sm) {
        const det = sm.parentElement;
        // el estado cambia DESPUES del clic: se mira en el siguiente cuadro
        requestAnimationFrame(() => {
          if (!det.open) return;               // se cerro: no hay que ir a ningun sitio
          const zona = det.closest('.bk-zona');
          if (!zona) return;
          // por diferencia de rectangulos y no por offsetTop: ese se mide
          // contra el ancestro posicionado, que no siempre es la columna
          const y = det.getBoundingClientRect().top
                  - zona.getBoundingClientRect().top + zona.scrollTop;
          zona.scrollTo({ top: Math.max(0, y - 12), behavior: 'smooth' });
        });
      }
      const vec = e.target.closest('[data-bk-vector] summary');
      if (vec && ultimo) {
        // se pide al desplegarlo, no antes: son 20 KB que casi nadie mira
        pintarVector(vec.parentElement, ultimo.geo_id || geoActual);
        return;
      }
      const cv = e.target.closest('[data-bk-copiar-vec]');
      if (cv) {
        const pre = cv.closest('.bk-code').querySelector('pre');
        navigator.clipboard.writeText(pre.textContent.trim()).then(() => {
          cv.textContent = 'Copiado';
          setTimeout(() => { cv.textContent = 'Copiar'; }, 1400);
        });
        return;
      }
      const bv = e.target.closest('[data-bk-bajar-vec]');
      if (bv) {
        // el vector como lista de numeros, uno por linea: asi se puede leer
        // desde cualquier hoja de calculo o script sin tener que partirlo
        const pre = bv.closest('.bk-code').querySelector('pre');
        const nums = pre.textContent.trim().split(/\s+/).join('\n');
        const url = URL.createObjectURL(new Blob([nums], { type: 'text/plain' }));
        const a = document.createElement('a');
        a.href = url;
        a.download = `vector-${(geoActual || 'unidad').replace(/[^\w-]/g, '_')}.txt`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 20000);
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
  geoActual = geoId;
  const trxid = trxidDe(geoId);
  if (!trxid) return;
  // cuanta gente comprueba de verdad el registro: es el dato que dice si la
  // atestacion sirve a alguien o solo queda bien en la demo
  evento('blockchain', geoId);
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
      <span class="bk-red-h">${hs[k] ? esc(CORTO(hs[k])) : ''}
        <i class="bk-red-i">&#8599;</i></span>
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

    <details class="bk-json principal">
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
    </details>

    <details class="bk-json" data-bk-vector>
      <summary>Ver el texto y el vector de búsqueda</summary>
      <div class="bk-vec">Cargando…</div>
    </details>`;
}

/**
 * Texto indexado y vector, bajo peticion.
 *
 * Va aparte del acta atestada a proposito: el vector NO se calcula del JSON
 * ni esta atestado. Se calcula del texto descriptivo -- nombre, tipo de
 * local y ruta -- y sirve para encontrar la unidad al escribir, no para
 * probar que sus cifras no cambiaron. Mezclarlos daria a entender que forma
 * parte de la prueba, y cambiaria con solo cambiar de modelo.
 */
async function pintarVector(det, geoId) {
  const caja = det.querySelector('.bk-vec');
  if (det.dataset.hecho) return;
  det.dataset.hecho = '1';
  let d;
  try {
    const eleccion = ELECCION[estado.cargo] || 'PA2024';
    const r = await fetch(`api/vector.php?geo_id=${encodeURIComponent(geoId)}`
      + `&eleccion=${encodeURIComponent(eleccion)}`);
    d = await r.json();
  } catch { d = null; }

  if (!d || !d.ok) {
    caja.innerHTML = `<p class="bk-proc">No se pudo leer el índice.</p>`;
    return;
  }
  caja.innerHTML = `
    <p class="bk-proc">Esto es lo que se compara al buscar: no el nombre,
      sino el texto completo con su tipo de local y su ruta. Por eso esta
      mesa aparece al preguntar por su corregimiento o por el tipo de
      centro, aunque su nombre no lo diga.</p>
    <div class="bk-code">
      <div class="bk-code-cab"><span>Texto indexado</span></div>
      <pre class="txt">${esc(d.texto)}</pre>
    </div>
    <dl class="bk-datos vec">
      <dt>modelo</dt>
      <dd><span class="bk-badge">${esc(d.modelo)}</span>
        ${d.dimensiones} dimensiones</dd>
      <dt>tipo</dt><dd>${esc(d.tipo || '—')}</dd>
      <dt>circuito</dt><dd>${esc(d.circuito || '—')}</dd>
    </dl>
    <div class="bk-code">
      <div class="bk-code-cab">
        <span>Vector · ${d.dimensiones} dimensiones</span>
        <button data-bk-copiar-vec title="Copiar el vector">Copiar</button>
        <button data-bk-bajar-vec title="Descargar el vector">Descargar</button>
      </div>
      <pre class="vec">${d.vector.map(x => x.toFixed(6)).join('  ')}</pre>
    </div>`;
}
