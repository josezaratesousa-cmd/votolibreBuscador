/* Carga de datos. Toda petición de red del módulo pasa por aquí. */
import { RUTAS } from './config.js';

const cache = new Map();

async function traer(url) {
  if (cache.has(url)) return cache.get(url);
  const p = fetch(url).then(r => {
    if (!r.ok) throw new Error(`${url} → HTTP ${r.status}`);
    return r.json();
  });
  cache.set(url, p);
  return p;
}

/** Geometría SVG de las provincias: {w, h, paths:{P1:"M…Z"}}. */
export const cargarGeo = () => traer(RUTAS.geo);

/** Árbol de resultados de un cargo. */
export const cargarArbol = archivo => traer(RUTAS.arbol(archivo));

/**
 * Hijos de un nodo bajo demanda (nivel de centro de votación).
 * Devuelve [] si el endpoint no está disponible: el módulo debe seguir
 * funcionando aunque el PHP no esté desplegado.
 */
export async function cargarHijos(cargo, id) {
  try {
    const r = await fetch(`${RUTAS.api}?cargo=${encodeURIComponent(cargo)}&id=${encodeURIComponent(id)}`);
    if (!r.ok) return [];
    const j = await r.json();
    return j.ok ? j.nodos : [];
  } catch { return []; }
}
