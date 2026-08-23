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

/* Padres originales de los nodos REALES que se cuelgan del conjunto.
   Un distrito del árbol ya existe en estado.nodos con sus corregimientos;
   si se sustituye por un nodo sintético se quedan sin hijos y al navegar a
   él el bloom dice "sin desglose". Se reutiliza el nodo real y solo se le
   cambia el padre, que se restaura al limpiar. */
const padresPrevios = new Map();

/** A partir de cuántas unidades conviene agrupar por provincia. */
const AGRUPAR_DESDE = 12;

const indiceDe = nombre => {
  const i = (estado.grupos || []).findIndex(g => g.nombre === nombre);
  return i < 0 ? 0 : i;
};

function sintetico(u) {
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
    if (id === RAIZ || id.startsWith(PREFIJO_GRUPO)) delete estado.nodos[id];
  });
  padresPrevios.forEach((padre, id) => {
    const n = estado.nodos[id];
    if (n) n.padre = padre;
  });
  padresPrevios.clear();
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
    metricas: { validos: 0, gan: 0, pct: 0, margen: 0 },
    hijos: [], esBusqueda: true,
  };
  const conVec = us.some(u => u.vec);
  if (conVec) raiz.metricas = null;
  // Reparto incompleto: alguna unidad aun no tiene su vector (los centros
  // llegan del API). Sumar solo las que lo tienen daria una distribucion
  // que no cuadra con los KPIs.
  raiz.repartoParcial = us.some(u => !u.vec && !estado.nodos[u.geo_id]);
  estado.nodos[RAIZ] = raiz;

  const agrupar = us.length >= AGRUPAR_DESDE;
  const grupos = {};

  us.forEach(u => {
    // Si la unidad ya está en el árbol se reutiliza TAL CUAL: tiene sus
    // hijos y su vector reales. Solo se le cambia el padre.
    let n = estado.nodos[u.geo_id];
    if (n) {
      if (!padresPrevios.has(n.id)) padresPrevios.set(n.id, n.padre);
    } else {
      n = sintetico(u);
      estado.nodos[n.id] = n;
    }
    raiz.el += n.el; raiz.em += n.em; raiz.bl += n.bl; raiz.nl += n.nl;
    raiz.cen += n.cen || 0;          // faltaba: el panel mostraba "0 centros"
    n.vec.forEach((v, k) => raiz.vec[k] += v);

    if (!agrupar) { n.padre = RAIZ; raiz.hijos.push(n.id); return; }

    const prov = String(u.geo_id).split('-')[0];
    const gid  = PREFIJO_GRUPO + prov;
    if (!estado.nodos[gid]) {
      const real = estado.nodos[prov];
      estado.nodos[gid] = {
        id: gid, padre: RAIZ, nivel: 1,
        nombre: real ? real.nombre : 'Provincia ' + prov,
        el: 0, em: 0, bl: 0, nl: 0, cen: 0,
        vec: new Array((estado.grupos || []).length).fill(0),
        metricas: conVec ? null : { validos: 0, gan: 0, pct: 0, margen: 0 },
        hijos: [], esGrupo: true,
      };
      raiz.hijos.push(gid);
      grupos[gid] = [];
    }
    const g = estado.nodos[gid];
    n.padre = gid; g.hijos.push(n.id);
    g.el += n.el; g.em += n.em; g.bl += n.bl; g.nl += n.nl;
    g.cen += n.cen || 0;
    n.vec.forEach((v, k) => g.vec[k] += v);
    grupos[gid].push(n);
  });

  // Las métricas del grupo salen de sus miembros: el ganador es el que más
  // unidades gana dentro del grupo, y el porcentaje su promedio ponderado.
  Object.entries(grupos).forEach(([gid, miembros]) => {
    const g = estado.nodos[gid];
    estado.expandidos.add(gid);        // los grupos nacen desplegados
    if (!g.metricas) return;           // con vec real no hace falta aproximar

    // Si los miembros son nodos REALES del árbol no tienen `metricas`: sus
    // cifras salen del vector. Antes se contaba sobre un objeto vacío y
    // reventaba al leer el primer elemento de una lista sin elementos.
    if (g.vec.some(v => v > 0)) { g.metricas = null; return; }
    const cuenta = {};
    miembros.forEach(m => { if (m.metricas) cuenta[m.metricas.gan] = (cuenta[m.metricas.gan] || 0) + 1; });
    const entradas = Object.entries(cuenta);
    if (!entradas.length) return;      // nada que aproximar
    const gan = +entradas.sort((a, b) => b[1] - a[1])[0][0];
    const suyos = miembros.filter(m => m.metricas && m.metricas.gan === gan);
    const votos = suyos.reduce((s, m) => s + m.metricas.validos, 0) || 1;
    g.metricas.gan = gan;
    g.metricas.pct = suyos.reduce((s, m) => s + m.metricas.pct * m.metricas.validos, 0) / votos;
    g.metricas.margen = suyos.reduce((s, m) => s + m.metricas.margen * m.metricas.validos, 0) / votos;
  });

  return RAIZ;
}

export const esGrafoConjunto = id => id === RAIZ || String(id).startsWith(PREFIJO_GRUPO);
