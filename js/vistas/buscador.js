/* ============================================================
   Buscador semántico.

   Paleta sobre el mapa (Ctrl+K o el botón de la barra). Una sola llamada
   a api/buscar.php devuelve la intención y los resultados; la respuesta
   se pinta de tres formas según la confianza:

     ejecutado    → lista o ranking, ya ordenados
     preguntar    → dos opciones para que elija el usuario
     no_entendido → qué contienen los datos, con ejemplos

   El ranking NUNCA lo calcula el modelo: la intención elige la métrica y
   el orden lo hace el servidor sobre el campo real.
   ============================================================ */
import { estado, nodo, navegar, seleccionar } from '../nucleo/estado.js';
import { fmt, f1, esc } from '../nucleo/util.js';
import * as C from '../nucleo/conjunto.js';
import * as G from '../nucleo/grafo_conjunto.js';

const NIVEL = ['', 'Provincia', 'Distrito', 'Corregimiento', 'Centro', 'Mesa'];
let velo, caja, entrada, cuerpo, botonIr, ultima = '', abierta = false;
let ultimos = [];

export function montar() {
  velo = document.createElement('div');
  velo.className = 'bs-velo';
  velo.innerHTML = `
    <div class="bs-caja" role="dialog" aria-label="Buscador">
      <div class="bs-entrada">
        <svg width="19" height="19" viewBox="0 0 16 16" fill="none"
             stroke="currentColor" stroke-width="1.6">
          <circle cx="7" cy="7" r="4.6"/><path d="M10.4 10.4 14 14" stroke-linecap="round"/></svg>
        <input id="bsInput" autocomplete="off" spellcheck="false"
               placeholder="Busca un centro o pregunta algo…">
        <button class="bs-ir" id="bsIr" title="Buscar (Enter)">Buscar</button>
        <button class="bs-cerrar" id="bsCerrar" aria-label="Cerrar" title="Cerrar (Esc)">✕</button>
      </div>
      <div class="bs-cuerpo" id="bsCuerpo"></div>
    </div>`;
  document.body.appendChild(velo);
  caja    = velo.querySelector('.bs-caja');
  entrada = velo.querySelector('#bsInput');
  cuerpo  = velo.querySelector('#bsCuerpo');
  botonIr = velo.querySelector('#bsIr');
  velo.querySelector('#bsCerrar').onclick = cerrar;

  velo.addEventListener('click', e => { if (e.target === velo) cerrar(); });
  // Se busca al pulsar Enter, no al teclear. Con debounce salian resultados
  // de consultas a medio escribir ("provincias donde gana Mu") y el usuario
  // veia respuestas que no habia pedido; ademas cada pausa costaba una
  // llamada a la GPU.
  entrada.addEventListener('keydown', e => {
    if (e.key === 'Escape') { cerrar(); return; }
    if (e.key === 'Enter')  { consultar(entrada.value); }
  });
  // mientras se escribe solo se limpia lo anterior: dejar en pantalla el
  // resultado de la consulta previa mientras se teclea otra confunde
  entrada.addEventListener('input', () => {
    if (!entrada.value.trim()) { reposo(); return; }
    if (caja.classList.contains('escrito')) esperando();
  });
  botonIr.onclick = () => consultar(entrada.value);

  cuerpo.addEventListener('click', e => {
    // ORDEN IMPORTANTE: el botón + vive DENTRO de la fila, y la fila lleva
    // data-ir. Si se comprobara data-ir primero, añadir se interpretaría
    // como "abrir esta unidad" y la paleta se cerraría sin añadir nada.
    const add = e.target.closest('[data-add]');
    if (add) {
      const u = ultimos.find(x => x.geo_id === add.dataset.add);
      if (u) {
        C.agregar(u, ultima);
        add.classList.add('ya'); add.textContent = '✓';
        // Se lleva la vista a la selección aunque `agregar` no sume nada: si
        // la unidad ya estaba, el usuario igual espera verla, y antes el
        // mapa y los KPIs se quedaban en la vista nacional.
        mostrarConjunto();
      }
      return;
    }
    if (e.target.closest('[data-todas]')) {
      C.agregar(ultimos, ultima);
      cerrar();
      mostrarConjunto();
      return;
    }
    if (e.target.closest('[data-elegir]')) {
      const barra = e.target.closest('.bs-acciones');
      if (barra) barra.remove();
      return;
    }
    const olv = e.target.closest('[data-olvidar]');
    if (olv) { olvidar(olv.dataset.olvidar); inicio(); return; }
    const ej = e.target.closest('[data-ejemplo]');
    if (ej) { entrada.value = ej.dataset.ejemplo; consultar(entrada.value); return; }
    const op = e.target.closest('[data-accion]');
    if (op) { consultar(ultima, op.dataset.accion); return; }
    const ir = e.target.closest('[data-ir]');
    if (ir) { cerrar(); navegar(ir.dataset.ir); return; }
  });

  addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); abrir(); }
  });
  const b = document.getElementById('btnBuscar');
  if (b) b.onclick = abrir;
}

export function abrir() {
  abierta = true;
  velo.classList.add('on');
  entrada.focus(); entrada.select();
  if (!entrada.value.trim()) reposo();
}

/** Al editar tras una busqueda: se retira el resultado viejo. */
function esperando() {
  cuerpo.innerHTML = `<div class="bs-cargando">Pulsa Enter para buscar</div>`;
}

/** Estado inicial: el cajón centrado, sin resultados. */
function reposo() {
  caja.classList.remove('escrito');
  cuerpo.innerHTML = '';
  inicio();
}
export function cerrar() { abierta = false; velo.classList.remove('on'); }

function aviso(txt) {
  const a = document.createElement('div');
  a.className = 'bs-aviso';
  a.textContent = txt;
  caja.appendChild(a);
  setTimeout(() => a.remove(), 2200);
}

/* ── pantallas ─────────────────────────────────────────────── */
/* ── historial ──────────────────────────────────────────────────
   En reposo se muestran las ultimas busquedas del propio usuario, no
   una lista de ejemplos: los ejemplos se leen como un menu cerrado de
   lo que el buscador admite, y aqui admite casi cualquier cosa.
   ─────────────────────────────────────────────────────────────── */
const CLAVE_HIST = 'vl-pa-historial';
const MAX_HIST = 8;
const CORTE = 34;          // caracteres antes de truncar la pastilla

function historial() {
  try { return JSON.parse(localStorage.getItem(CLAVE_HIST) || '[]'); }
  catch { return []; }
}
function recordar(q) {
  q = (q || '').trim();
  if (q.length < 3) return;
  const h = historial().filter(x => x.toLowerCase() !== q.toLowerCase());
  h.unshift(q);
  try { localStorage.setItem(CLAVE_HIST, JSON.stringify(h.slice(0, MAX_HIST))); } catch {}
}
function olvidar(q) {
  try {
    localStorage.setItem(CLAVE_HIST,
      JSON.stringify(historial().filter(x => x !== q)));
  } catch {}
}

function inicio() {
  // En reposo no se listan "opciones de búsqueda": son sugerencias sueltas,
  // como las de un buscador, para dar una idea de lo que se puede preguntar.
  const h = historial();
  if (!h.length) { cuerpo.innerHTML = ''; return; }
  cuerpo.innerHTML = `<div class="bs-hist">
    <span class="eti">Recientes</span>
    ${h.map(t => `<span class="bs-pill">
        <button data-ejemplo="${esc(t)}" title="${esc(t)}">${
          esc(t.length > CORTE ? t.slice(0, CORTE - 1) + '…' : t)}</button>
        <button class="x" data-olvidar="${esc(t)}" title="Quitar">✕</button>
      </span>`).join('')}
  </div>`;
}

function medidor(score) {
  // El rango útil medido en este índice va de 0.35 a 1.0, no de 0 a 1.
  const p = Math.max(0, Math.min(1, (score - 0.35) / 0.55));
  const n = Math.round(p * 10);
  const clase = score >= 0.62 ? '' : score >= 0.5 ? 'media' : 'baja';
  return `<span class="bs-medidor ${clase}">${
    Array.from({ length: 10 }, (_, i) => `<i class="${i < n ? 'on' : ''}"></i>`).join('')
  }<span>${Math.round(score * 100)}%</span></span>`;
}

function filaUnidad(r, metrica) {
  const val = metrica && r[metrica] !== undefined
    ? `<div class="a">${typeof r[metrica] === 'number' && metrica.startsWith('pct') || metrica === 'participacion' || metrica === 'margen'
        ? f1(r[metrica]) + '%' : fmt(r[metrica])}</div>
       <div class="b">${esc(metrica.replace('pct_', '% ').replace('_', ' '))}</div>`
    : `<div class="a">${fmt(r.votantes)}</div><div class="b">votantes</div>`;
  return `<div class="bs-fila" data-ir="${esc(r.geo_id)}">
    <span class="bs-niv">${NIVEL[r.nivel] || ''}</span>
    <div class="med">
      <div class="nom">${esc(r.nombre)}</div>
      <div class="rut">${esc(r.contexto || '')}${r.ganador
        ? ` · gana ${esc(r.ganador)} ${f1(r.pct_ganador)}%` : ''}</div>
    </div>
    <div class="der">${val}</div>
    <button class="bs-mas ${C.tiene(r.geo_id) ? 'ya' : ''}"
            data-add="${esc(r.geo_id)}"
            title="${C.tiene(r.geo_id) ? 'Ya está en la selección' : 'Añadir a la selección'}"
      >${C.tiene(r.geo_id) ? '✓' : '+'}</button>
  </div>`;
}

function pintar(d) {
  const i = d.intencion || {};

  if (d.modo === 'no_entendido') {
    cuerpo.innerHTML = `
      <div class="bs-tira baja"><span class="eti">No encontré</span>
        <span class="lee">Esto no está en los datos</span>${medidor(i.score || 0)}</div>
      <div class="bs-vacio">
        <p>La fuente son los resultados oficiales del Tribunal Electoral:
           votos, padrón y participación por unidad.</p>
      </div>`;
    return;
  }

  // Las condiciones extraídas se muestran junto a la intención: con dos o
  // tres restricciones a la vez, si el usuario no las ve no sabe cuáles se
  // aplicaron ni por qué faltan resultados.
  const p = d.pistas || {};
  const cond = (p.condiciones || []).map(c => esc(c.texto));
  if (p.ambito) cond.unshift('en ' + esc(p.ambito.nombre));
  const cab = `<div class="bs-tira"><span class="eti">Voy a</span>
      <span class="lee">${esc(i.titulo || '')}</span>${medidor(i.score || 0)}</div>
      ${cond.length ? `<div class="bs-cond"><span class="eti">Filtrando</span>${
        cond.map(c => `<span class="bs-chip">${c}</span>`).join('')}</div>` : ''}`;

  if (d.modo === 'preguntar') {
    // Sin resultados debajo: enseñarlos antes de que el usuario elija da por
    // buena una interpretación que todavía se le está preguntando, y encima
    // son los de la lectura que el sistema prefiere. Primero decide.
    cuerpo.innerHTML = cab + `<div class="bs-dos">${d.opciones.map(o =>
      `<button class="bs-opc" data-accion="${esc(o.accion)}">
         <div class="k">Interpretar como</div>
         <div class="t">${esc(o.titulo)}</div>
         <div class="p">confianza ${Math.round(o.score * 100)}%</div>
       </button>`).join('')}</div>
      <div class="bs-vacio"><p>Elige cómo interpretar la pregunta para ver los resultados.</p></div>`;
    return;
  }

  const n = (d.resultados || []).length;
  // "Todas o elijo": con pocos resultados no se pregunta nada -- preguntar
  // por tres cosas es más fricción que utilidad. Con muchos, no se ofrece
  // añadirlas todas: eso no es una selección, es una búsqueda mal acotada.
  // Con pocos resultados no hay nada que preguntar, pero añadirlos de golpe
  // sigue siendo útil: antes desaparecía el botón y había que ir uno a uno.
  const acciones = n > C.GRANDE
    ? `<div class="bs-acciones larga">
         <span>${n} resultados: demasiados para una selección. Acota la búsqueda
               o añade los que te interesen con el +.</span></div>`
    : n > C.CHICO
      ? `<div class="bs-acciones">
           <span>Son ${n}. ¿Qué prefieres?</span>
           <button class="bs-todas" data-todas>Añadir todas</button>
           <button class="bs-elegir" data-elegir>Elegir con el +</button>
         </div>`
      : n > 1
        ? `<div class="bs-acciones">
             <button class="bs-todas" data-todas>Añadir ${n} a la selección</button>
           </div>`
        : '';

  cuerpo.innerHTML = cab + acciones +
    `<div class="bs-grupo">${n} resultado${n === 1 ? '' : 's'}${
      i.metrica ? ` · <span class="ord">ordenados por ${esc(i.metrica.replace('pct_', '% ').replace('_', ' '))}</span>` : ''}</div>` +
    (n ? d.resultados.map(r => filaUnidad(r, i.metrica)).join('')
       : `<div class="bs-vacio"><p>Sin coincidencias.</p></div>`);
  ultimos = d.resultados || [];
}

/**
 * Un solo gesto: la selección pasa a ser lo que se está mirando. Se completa
 * el reparto de votos, se arma el grafo y se navega a él -- el mapa marca
 * dónde caen las unidades y el panel izquierdo muestra el agregado.
 */
async function mostrarConjunto() {
  if (!C.cuantos()) return;
  const raiz = G.construir();
  if (raiz) navegar(raiz);
  if (await C.completarVectores()) {   // llega el reparto: se rehace con datos
    G.construir();
    navegar(raiz);
  }
}

async function consultar(q, accion) {
  q = (q || '').trim();
  ultima = q;
  if (q.length < 2) { reposo(); return; }
  caja.classList.add('escrito');
  cuerpo.innerHTML = `<div class="bs-cargando">Buscando…</div>`;
  try {
    const r = await fetch('api/buscar.php', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ q, limite: 12, accion: accion || undefined }),
    });
    const d = await r.json();
    if (!r.ok || d.ok === false) {
      cuerpo.innerHTML = `<div class="bs-vacio"><h4>El buscador no responde</h4>
        <p>${esc(d.error || 'Error ' + r.status)}</p></div>`;
      return;
    }
    if (ultima === q) {
      pintar(d);
      // solo se recuerda lo que llevo a algo: guardar los tanteos a medio
      // escribir llenaria el historial de basura
      if ((d.resultados || []).length) recordar(q);
    }
  } catch (e) {
    cuerpo.innerHTML = `<div class="bs-vacio"><h4>Sin conexión con el buscador</h4>
      <p>${esc(e.message)}</p></div>`;
  }
}
