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


/**
 * ¿Quiénes empatan en primer lugar? Devuelve sus nombres, o null.
 *
 * Con margen 0 no gana nadie: el "ganador" que sale es simplemente el
 * primero del orden de candidaturas, un artefacto del formato. Decir "gana
 * Mulino 30,3%" cuando Lombana tiene los mismos 50 votos es afirmar algo
 * que los datos no dicen.
 *
 * Hay 75 mesas asi, y dos con empate a TRES bandas -- por eso se devuelven
 * todos los que igualan, no se asume que sean dos.
 */
export function empatados(vec, grupos) {
  if (!vec || !vec.length) return null;
  const max = Math.max(...vec);
  if (max <= 0) return null;
  const quienes = [];
  vec.forEach((v, i) => { if (v === max) quienes.push((grupos || [])[i] || `#${i}`); });
  return quienes.length > 1 ? quienes : null;
}

/**
 * Identificador de esta visita. Aleatorio, en memoria, sin nada del usuario.
 *
 * Sirve para saber si una misma persona abandonó tras una pregunta o siguió
 * hasta un resultado -- que es lo único que hace falta para juzgar si el
 * buscador pregunta de más. No identifica a nadie y muere al cerrar la
 * pestaña: no se guarda en el navegador ni viaja con la IP.
 *
 * Se descartó hashear la IP: con unos pocos millones de IPv4 posibles, un
 * hash se revierte en minutos, así que no es un dato anónimo sino uno
 * personal con una capa fina encima.
 */
export const SESION = (() => {
  const a = new Uint8Array(8);
  (self.crypto || {}).getRandomValues?.(a);
  return [...a].map(x => x.toString(16).padStart(2, '0')).join('');
})();

/**
 * Apunta una acción que no provoca búsqueda.
 *
 * Nunca bloquea ni espera: si falla, se pierde ese dato y no pasa nada. Un
 * registro que puede estropear la experiencia no vale lo que mide.
 */
export function evento(tipo, detalle) {
  try {
    fetch('api/evento.php', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tipo, sesion: SESION, detalle }),
      keepalive: true,      // sobrevive si se cierra la pestaña
    }).catch(() => {});
  } catch { /* da igual */ }
}
