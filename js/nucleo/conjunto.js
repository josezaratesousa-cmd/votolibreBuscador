/* ============================================================
   Conjunto de trabajo.

   Una búsqueda no devuelve "un" resultado: devuelve un grupo de unidades
   sobre el que se sigue trabajando. Este módulo guarda ese grupo, con su
   propio pub/sub, independiente del árbol de navegación.

   POR QUÉ NO REUTILIZA estado.nodos: los centros de votación (nivel 4) no
   están en el árbol estático, llegan del API. El conjunto guarda el
   registro completo que devolvió la búsqueda, así funciona con cualquier
   nivel sin depender de qué haya cargado en memoria.
   ============================================================ */

const oyentes = new Set();
const emitir = () => oyentes.forEach(f => f());
export function suscribir(f) { oyentes.add(f); return () => oyentes.delete(f); }

/** geo_id -> registro devuelto por la búsqueda */
const unidades = new Map();
let origen = '';          // la consulta que armó este conjunto

export const lista   = () => [...unidades.values()];
export const cuantos = () => unidades.size;
export const tiene   = id => unidades.has(id);
export const consulta = () => origen;

export function agregar(us, desde = '') {
  const arr = Array.isArray(us) ? us : [us];
  let nuevos = 0;
  arr.forEach(u => {
    if (!u || !u.geo_id || unidades.has(u.geo_id)) return;
    unidades.set(u.geo_id, u);
    nuevos++;
  });
  if (desde) origen = origen && origen !== desde ? `${origen} + ${desde}` : desde;
  if (nuevos) emitir();
  return nuevos;
}

export function quitar(id) {
  if (unidades.delete(id)) {
    if (!unidades.size) origen = '';
    emitir();
  }
}

export function vaciar() {
  if (!unidades.size) return;
  unidades.clear(); origen = '';
  emitir();
}

/* Umbrales de la pregunta "todas o elijo".
   Hasta CHICO se muestran y se añaden sin preguntar; por encima de GRANDE
   no se ofrece "añadir todas" — un conjunto de cientos de nodos no es una
   selección de trabajo, es la necesidad de acotar la búsqueda. */
export const CHICO  = 8;
export const GRANDE = 60;
