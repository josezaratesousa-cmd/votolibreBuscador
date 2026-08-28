/* ============================================================
   Tema claro / oscuro.
   Misma convención que peru2026/anomalias: clases body.light y
   body.dark. Aquí el valor por defecto es "light" y la elección
   del usuario se recuerda en localStorage.
   ============================================================ */

const CLAVE = 'vl-tema-panama';
const POR_DEFECTO = 'light';

/** Lee la preferencia guardada; si no hay, devuelve el valor por defecto. */
export function temaGuardado() {
  try {
    const v = localStorage.getItem(CLAVE);
    return v === 'dark' || v === 'light' ? v : POR_DEFECTO;
  } catch { return POR_DEFECTO; }   // navegación privada, storage bloqueado
}

export const temaActual = () =>
  document.documentElement.classList.contains('dark') ? 'dark' : 'light';

function aplicar(t, btn) {
  // La clase vive en <html> para poder fijarla antes de que exista <body>
  // (script inline del index) y evitar el destello de tema.
  document.documentElement.className = t;
  document.body.classList.remove('light', 'dark');
  document.body.classList.add(t);   // espejo, por compatibilidad
  if (btn) {
    // El icono ya NO se escribe por JS: los dos SVG (sol y luna) viven en
    // el marcado desde siempre, y el CSS alterna cual se ve segun la clase
    // de <html> -- asi no hay que reescribir el boton en cada cambio de
    // tema, y el icono es vectorizado en vez de un emoji.
    btn.setAttribute('aria-label', t === 'dark' ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro');
  }
}

/**
 * Engancha el botón. `alCambiar` se dispara después de aplicar el tema:
 * el mapa y el bloom leen sus colores con getComputedStyle, así que
 * necesitan repintarse cuando cambian las variables CSS.
 */
export function montar(btn, alCambiar) {
  aplicar(temaGuardado(), btn);
  if (!btn) return;
  btn.addEventListener('click', () => {
    const siguiente = temaActual() === 'dark' ? 'light' : 'dark';
    aplicar(siguiente, btn);
    try { localStorage.setItem(CLAVE, siguiente); } catch {}
    if (alCambiar) alCambiar(siguiente);
  });
}
