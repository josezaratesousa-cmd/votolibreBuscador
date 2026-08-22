/* ============================================================
   Divisores arrastrables y visibilidad del panel lateral.

   Mismo patrón que peru2026/anomalias/js/resizer.js: la medida se
   guarda en localStorage y se aplica como variable CSS, de modo que
   el layout sigue viviendo en el CSS y aquí solo se cambia un número.
   ============================================================ */

const CLAVES = {
  ancho:  'vl-pa-ancho-sidebar',
  alto:   'vl-pa-alto-mapa',
  oculta: 'vl-pa-sidebar-oculta'
};
const LIMITES = { anchoMin: 240, anchoMax: 640, altoMin: 140 };

const leer = (k, def) => { try { return localStorage.getItem(k) ?? def; } catch { return def; } };
const guardar = (k, v) => { try { localStorage.setItem(k, v); } catch {} };
const raiz = () => document.documentElement;
const acotar = (v, min, max) => Math.min(max, Math.max(min, v));

/** Alto máximo del mapa: siempre debe quedar sitio para el bloom. */
const altoMax = () => Math.max(200, innerHeight - 260);

export function anchoActual() {
  return parseFloat(leer(CLAVES.ancho, 0)) || null;
}

function aplicarAncho(px) {
  raiz().style.setProperty('--ancho-sidebar', px + 'px');
}
function aplicarAlto(px) {
  raiz().style.setProperty('--alto-mapa', px + 'px');
}

export function sidebarOculta() { return leer(CLAVES.oculta, '0') === '1'; }

export function alternarSidebar(alCambiar) {
  const oculta = !sidebarOculta();
  document.body.classList.toggle('sin-sidebar', oculta);
  guardar(CLAVES.oculta, oculta ? '1' : '0');
  marcarBoton();
  if (alCambiar) alCambiar();
}

function marcarBoton() {
  const b = document.getElementById('btnSidebar');
  if (!b) return;
  const oculta = document.body.classList.contains('sin-sidebar');
  b.setAttribute('aria-expanded', String(!oculta));
  b.title = oculta ? 'Mostrar panel de resultados' : 'Ocultar panel de resultados';
  b.setAttribute('aria-label', b.title);
}

/**
 * @param {Function} alCambiar  se llama al soltar el divisor y al
 *                              mostrar/ocultar el panel: el bloom mide
 *                              su contenedor y necesita repintarse.
 */
export function montar(alCambiar) {
  // estado guardado
  const ancho = parseFloat(leer(CLAVES.ancho, 0));
  if (ancho) aplicarAncho(acotar(ancho, LIMITES.anchoMin, LIMITES.anchoMax));
  const alto = parseFloat(leer(CLAVES.alto, 0));
  if (alto) aplicarAlto(acotar(alto, LIMITES.altoMin, altoMax()));
  if (sidebarOculta()) document.body.classList.add('sin-sidebar');
  marcarBoton();

  const btn = document.getElementById('btnSidebar');
  if (btn) btn.onclick = () => alternarSidebar(alCambiar);

  arrastrar(document.getElementById('divV'), 'v', alCambiar);
  arrastrar(document.getElementById('divH'), 'h', alCambiar);
}

function arrastrar(div, eje, alCambiar) {
  if (!div) return;
  let activo = false;

  const mover = e => {
    if (!activo) return;
    if (eje === 'v') {
      const app = document.querySelector('.app').getBoundingClientRect();
      aplicarAncho(acotar(e.clientX - app.left, LIMITES.anchoMin, LIMITES.anchoMax));
    } else {
      const col = document.querySelector('.contenido').getBoundingClientRect();
      aplicarAlto(acotar(e.clientY - col.top, LIMITES.altoMin, altoMax()));
    }
  };

  const soltar = () => {
    if (!activo) return;
    activo = false;
    document.body.classList.remove('arrastrando');
    const v = raiz().style.getPropertyValue(eje === 'v' ? '--ancho-sidebar' : '--alto-mapa');
    guardar(eje === 'v' ? CLAVES.ancho : CLAVES.alto, parseFloat(v));
    if (alCambiar) alCambiar();
  };

  div.addEventListener('pointerdown', e => {
    activo = true;
    div.setPointerCapture(e.pointerId);
    document.body.classList.add('arrastrando');
    e.preventDefault();
  });
  div.addEventListener('pointermove', mover);
  div.addEventListener('pointerup', soltar);
  div.addEventListener('pointercancel', soltar);

  // doble clic: vuelve al valor por defecto del CSS
  div.addEventListener('dblclick', () => {
    raiz().style.removeProperty(eje === 'v' ? '--ancho-sidebar' : '--alto-mapa');
    guardar(eje === 'v' ? CLAVES.ancho : CLAVES.alto, '');
    if (alCambiar) alCambiar();
  });
}
