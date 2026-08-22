/* Utilidades puras — sin estado, sin DOM propio. */

export const fmt = n => Math.round(n).toLocaleString('es-PA');
export const f1  = n => n.toFixed(1).replace('.', ',');
export const f2  = n => n.toFixed(2).replace('.', ',');

/** Color CSS de una agrupación por su índice `c`. */
export const color = i =>
  getComputedStyle(document.documentElement).getPropertyValue('--c' + (i % 12)).trim();

/** Agrupa llamadas seguidas (resize, input). */
export function debounce(fn, ms = 250) {
  let t;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}

/** Escapa texto antes de meterlo en innerHTML. */
export const esc = s => String(s).replace(/[&<>"]/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/** Interpolación cúbica para animar el viewBox. */
export const easeInOut = k => k < .5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;

/**
 * Contenedor para elementos flotantes (tooltips, menús).
 * La maximización se hace con CSS sobre <body>, así que basta con
 * colgarlos de ahí; se contempla el caso nativo por si se reactivara.
 */
export const capaFlotante = () => document.fullscreenElement || document.body;
