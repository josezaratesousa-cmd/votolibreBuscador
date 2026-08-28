/* ============================================================
   El conjunto de trabajo, convertido en grafo.

   El bloom siempre dibuja padre → hijos de la jerarquía territorial. Aquí
   el nodo central NO es una unidad: es la propia búsqueda. Colgando de él
   van las unidades seleccionadas, vengan de la provincia que vengan, y con
   niveles distintos si hace falta — nueve centros de cinco provincias
   alrededor de "donde ganó Zulay" no se contradicen porque la raíz no
   pertenece a la jerarquía.

   Los nodos se registran en estado.nodos como sintéticos, con `metricas`
   en vez de `vec`, para que el bloom los dibuje sin cambiar nada de su
   maquinaria: fuerzas, colores, arrastre y guardado siguen igual.
   ============================================================ */
import { estado } from './estado.js';
import * as C from './conjunto.js';

export const RAIZ = '__busqueda';
const PREFIJO_GRUPO = '__prov:';
const PREFIJO_CADENA = '__c:';   // eslabón de ascendencia, no una unidad elegida

/**
 * Ids de los ascendientes de una unidad, de la provincia hacia abajo.
 * Se deducen del propio id: "8-7-19.743#4037" cuelga de "8-7-19.743", que
 * cuelga de "8-7-19", de "8-7" y de "8".
 */
function cadenaDe(id) {
  const terr = String(id).split('#')[0];
  const [corr, centro] = terr.split('.');
  const partes = corr.split('-');
  const out = [];
  for (let i = 1; i <= partes.length; i++) out.push(partes.slice(0, i).join('-'));
  if (centro) out.push(terr);
  return out.filter(x => x !== String(id));
}

/** Nodo de paso: agrega lo que cuelga de él DENTRO de la selección. */
function eslabon(gid, nombre, nivel) {
  const id = PREFIJO_CADENA + gid;
  if (!estado.nodos[id]) {
    const real = estado.nodos[gid];
    estado.nodos[id] = {
      id, padre: null, nivel,
      nombre: (real && real.nombre) || nombre || gid,
      el: 0, em: 0, bl: 0, nl: 0, cen: 0,
      vec: new Array((estado.grupos || []).length).fill(0),
      metricas: null, hijos: [], esCadena: true, geo: gid,
    };
  }
  return estado.nodos[id];
}

export const esEslabon = id => String(id).startsWith(PREFIJO_CADENA);

/* Padres originales de los nodos REALES que se cuelgan del conjunto.
   Un distrito del árbol ya existe en estado.nodos con sus corregimientos;
   si se sustituye por un nodo sintético se quedan sin hijos y al navegar a
   él el bloom dice "sin desglose". Se reutiliza el nodo real y solo se le
   cambia el padre, que se restaura al limpiar. */
const padresPrevios = new Map();
/* Unidades que no existen en el árbol y hubo que inventar (centros y mesas
   vienen del API). Se apuntan para poder retirarlas: si no, las de una
   selección anterior se quedaban sueltas en estado.nodos para siempre. */
const sinteticos = new Set();

/** A partir de cuántas unidades conviene agrupar por provincia. */
const AGRUPAR_DESDE = 12;

const indiceDe = nombre => {
  const i = (estado.grupos || []).findIndex(g => g.nombre === nombre);
  return i < 0 ? 0 : i;
};

/**
 * Exportada para "ver detalle" desde el buscador SIN seleccionar: antes,
 * para poder pintar el detalle de una unidad que aun no era nodo, se
 * llamaba a C.agregar(), que ademas de crear el nodo la sumaba a la
 * seleccion -- pulsar "ver" (▤) agregaba a la seleccion igual que el "+",
 * que es una accion distinta con su propio boton.
 */
export function sintetico(u) {
  return {
    id: u.geo_id, padre: null, nombre: u.nombre, nivel: u.nivel,
    el: u.padron || 0, em: u.votantes || 0,
    bl: u.blancos || 0, nl: u.nulos || 0, cen: u.nivel === 4 ? 1 : 0,
    // Con el reparto real (u.vec) se deja que los selectores lo deriven del
    // vector, como cualquier nodo del árbol. `metricas` es solo el respaldo
    // para cuando todavía no ha llegado.
    vec: u.vec ? u.vec.slice() : new Array((estado.grupos || []).length).fill(0),
    metricas: u.vec ? null : {
      validos: u.validos || 0, gan: indiceDe(u.ganador),
      pct: u.pct_ganador || 0, margen: u.margen || 0,
    },
    hijos: [], contexto: u.contexto || '',
  };
}

/** Limpia los nodos sintéticos de una construcción anterior. */
export function limpiar() {
  Object.keys(estado.nodos).forEach(id => {
    if (id === RAIZ || id.startsWith(PREFIJO_GRUPO) || esEslabon(id))
      delete estado.nodos[id];
  });
  padresPrevios.forEach((padre, id) => {
    const n = estado.nodos[id];
    if (n) n.padre = padre;
  });
  padresPrevios.clear();
  sinteticos.forEach(id => delete estado.nodos[id]);
  sinteticos.clear();
}

/**
 * Registra el conjunto como grafo y devuelve el id de la raíz.
 * Con muchas unidades se intercala un anillo de provincias: la jerarquía
 * vuelve, pero derivada del resultado y no impuesta de antemano.
 */
export function construir() {
  limpiar();
  const us = C.lista();
  if (!us.length) return null;

  const raiz = {
    id: RAIZ, padre: null, nivel: 0,
    nombre: C.consulta() || 'Selección',
    el: 0, em: 0, bl: 0, nl: 0, cen: 0,
    vec: new Array((estado.grupos || []).length).fill(0),
    metricas: null, hijos: [], esBusqueda: true,
  };
  raiz.repartoParcial = us.some(u => !u.vec && !estado.nodos[u.geo_id]);
  estado.nodos[RAIZ] = raiz;

  // Cada unidad se cuelga de SU cadena real de ascendientes. Antes se
  // agrupaban por provincia y ahí se cortaba: con 12 distritos elegidos el
  // grafo dibujaba 5 provincias y las unidades seleccionadas no aparecían
  // por ningún lado -- se mostraba algo distinto de lo que se había elegido.
  us.forEach(u => {
    let n = estado.nodos[u.geo_id];
    if (n) {
      if (!padresPrevios.has(n.id)) padresPrevios.set(n.id, n.padre);
    } else {
      n = sintetico(u);
      estado.nodos[n.id] = n;
      sinteticos.add(n.id);
    }

    const ctx = (u.contexto || '').split(',').map(x => x.trim()).filter(Boolean);
    const cadena = cadenaDe(u.geo_id);
    let padre = raiz;

    cadena.forEach((gid, i) => {
      // contexto viene del más cercano al más lejano; la cadena al revés
      const nombre = ctx[cadena.length - 1 - i];
      const e = eslabon(gid, nombre, i + 1);
      if (!padre.hijos.includes(e.id)) { e.padre = padre.id; padre.hijos.push(e.id); }
      padre = e;
    });

    n.padre = padre.id;
    if (!padre.hijos.includes(n.id)) padre.hijos.push(n.id);
  });

  // Los eslabones agregan lo que cuelga de ellos DENTRO de la selección: sus
  // cifras son las de la parte elegida, no las de la unidad completa.
  (function sumar(nd) {
    if (!nd.esCadena && nd.id !== RAIZ) return nd;
    nd.el = nd.em = nd.bl = nd.nl = nd.cen = 0;
    nd.vec = new Array((estado.grupos || []).length).fill(0);
    nd.hijos.forEach(h => {
      const c = sumar(estado.nodos[h]);
      if (!c) return;
      nd.el += c.el; nd.em += c.em; nd.bl += c.bl; nd.nl += c.nl;
      nd.cen += c.cen || 0;
      (c.vec || []).forEach((v, k) => nd.vec[k] += v);
    });
    return nd;
  })(raiz);

  // Los tramos que no bifurcan estuvieron fusionados un rato -- provincia,
  // distrito y corregimiento en un solo nodo "PANAMÁ › PANAMÁ › TOCUMEN" --
  // para acortar el grafo. Se quitó: con una mesa o un centro elegidos, esa
  // fusión se comía la ascendencia entera y solo quedaba el último tramo,
  // que es justo lo que se quería ver desplegado.

  abrirCadena();
  return RAIZ;
}

/**
 * La cadena nace desplegada: es la ruta, no algo que haya que abrir.
 *
 * Va aparte porque `navegar()` limpia los desplegados, y construir() se
 * llama ANTES de navegar -- así que lo que marcaba se perdía y el grafo se
 * quedaba en el primer nivel de eslabones, o sea en provincias.
 */
export function abrirCadena() {
  Object.values(estado.nodos).forEach(nd => {
    if (nd && nd.esCadena) estado.expandidos.add(nd.id);
  });
}

export const esGrafoConjunto = id =>
  id === RAIZ || String(id).startsWith(PREFIJO_GRUPO) || esEslabon(id);
