/* ============================================================
   Estado central. Las vistas no se hablan entre sí: se suscriben
   aquí y reaccionan. Cualquier cambio pasa por una acción.
   ============================================================ */
import { UMBRAL_RENIDO, RANGO_PART } from './config.js';

const oyentes = new Set();
const emitir = evento => oyentes.forEach(fn => fn(evento));

/** Suscribe una vista. Devuelve la función para desuscribirse. */
export function suscribir(fn) { oyentes.add(fn); return () => oyentes.delete(fn); }

export const estado = {
  cargo: null,        // id del cargo activo
  arbol: null,        // JSON crudo cargado
  nodos: {},          // índice id → nodo
  raiz: null,         // nodo sintético nacional
  actual: 'PA',       // nodo navegado
  seleccion: null,    // nodo abierto en el drawer
  metrica: 'ganador',
  etiquetaNodo: 'pct',
  tamanoNodo: 'votos',
  ocultos: new Set(),   // índices de grupo filtrados en el bloom
  expandidos: new Set() // nodos desplegados dentro del bloom
};

/* ── construcción del índice ───────────────────────────────── */
/**
 * El archivo trae vectores por columna de partido y una lista de
 * `grupos` que declara qué columnas suma cada candidatura. Así el
 * mapeo alianza→candidato es dato, no código.
 */
export function cargarArbolEnEstado(cargo, arbol) {
  const idxCol = {};
  arbol.columnas.forEach((c, i) => idxCol[c] = i);
  const grupos = arbol.grupos.map(g => ({
    nombre: g.n,
    detalle: g.d || '',
    color: g.c,
    cols: g.p.map(p => idxCol[p]).filter(i => i !== undefined)
  }));

  const agrupar = vec => grupos.map(g => g.cols.reduce((a, i) => a + (vec[i] || 0), 0));

  const nodos = {};
  const raiz = {
    id: 'PA', padre: null, nombre: 'Panamá', nivel: 0,
    el: 0, em: 0, bl: 0, nl: 0, cen: 0,
    vec: new Array(grupos.length).fill(0), hijos: []
  };

  arbol.nodos.forEach(([id, padre, nombre, nivel, el, em, bl, nl, cen, vec]) => {
    nodos[id] = {
      id, padre: padre || (nivel === 1 ? 'PA' : null), nombre, nivel,
      el, em, bl, nl, cen, vec: agrupar(vec), hijos: []
    };
  });
  Object.values(nodos).forEach(n => {
    if (n.padre && nodos[n.padre]) nodos[n.padre].hijos.push(n.id);
    if (n.nivel === 1) {
      raiz.el += n.el; raiz.em += n.em; raiz.bl += n.bl; raiz.nl += n.nl; raiz.cen += n.cen;
      n.vec.forEach((v, i) => raiz.vec[i] += v);
      raiz.hijos.push(n.id);
    }
  });
  nodos.PA = raiz;

  estado.cargo = cargo;
  estado.arbol = arbol;
  estado.grupos = grupos;
  estado.nodos = nodos;
  estado.raiz = raiz;
  estado.actual = 'PA';
  estado.seleccion = null;
  estado.ocultos = new Set();
  estado.expandidos = new Set();
  emitir('cargo');
}

/** Inserta hijos traídos por API sin rehacer el índice completo. */
export function agregarHijos(idPadre, filas) {
  const padre = estado.nodos[idPadre];
  if (!padre || !filas.length) return;
  const idxCol = {};
  estado.arbol.columnas.forEach((c, i) => idxCol[c] = i);
  const agrupar = vec => estado.grupos.map(g => g.cols.reduce((a, i) => a + (vec[i] || 0), 0));
  filas.forEach(([id, p, nombre, nivel, el, em, bl, nl, cen, vec]) => {
    if (estado.nodos[id]) return;
    estado.nodos[id] = { id, padre: idPadre, nombre, nivel, el, em, bl, nl, cen, vec: agrupar(vec), hijos: [] };
    padre.hijos.push(id);
  });
  emitir('hijos');
}

/* ── selectores ────────────────────────────────────────────────
   Los nodos del árbol traen `vec` (votos por agrupación) y de ahí se deriva
   todo. Los nodos que llegan del buscador NO: el índice guarda ya calculados
   el ganador, su porcentaje y el margen, pero no el reparto completo. Por eso
   los selectores aceptan `metricas` como fuente alternativa — inventar un
   `vec` a partir del ganador y el margen sería fabricar datos.
   ─────────────────────────────────────────────────────────────── */
export const nodo    = id => estado.nodos[id];
export const validos = n => n.metricas ? n.metricas.validos : n.vec.reduce((a, b) => a + b, 0);
export const ganador = n => n.metricas ? n.metricas.gan
                                       : n.vec.reduce((mx, v, i, a) => v > a[mx] ? i : mx, 0);
export const pct     = n => {
  if (n.metricas) return n.metricas.pct;
  const v = validos(n); return v ? 100 * n.vec[ganador(n)] / v : 0;
};
export const margen  = n => {
  if (n.metricas) return n.metricas.margen;
  const v = validos(n); if (!v) return 0;
  const o = [...n.vec].sort((a, b) => b - a);
  return 100 * (o[0] - (o[1] || 0)) / v;
};
// null = no aplica. Sin padrón (cárceles, hospitales) la participación no
// es 0%, es indefinida: darla como 0 las ponía al frente de cualquier
// ranking de baja participación sin haber votado poco.
export const participacion = n => n.el ? 100 * n.em / n.el : null;
export const renido = n => margen(n) < UMBRAL_RENIDO;

/** Cadena de ancestros, de la raíz al nodo actual. */
export function cadena(id = estado.actual) {
  const c = []; let x = id;
  while (x && estado.nodos[x]) { c.unshift(estado.nodos[x]); x = estado.nodos[x].padre; }
  return c;
}
/** Provincia dentro de la cadena actual, si hay alguna. */
export const provinciaActual = () => cadena()[1] || null;

/** Hijos visibles del nodo actual, aplicando el filtro de chips. */
export function hijosVisibles(id = estado.actual) {
  const n = estado.nodos[id];
  if (!n) return [];
  return n.hijos.map(h => estado.nodos[h])
    // mismo criterio que el bloom: vacio es no tener padron ni votantes ni votos
    .filter(h => h && (h.el > 0 || h.em > 0 || (h.vec && h.vec.some(v => v > 0))) && !estado.ocultos.has(ganador(h)));
}

/** Color y opacidad de una unidad según la métrica activa. */
export function pintura(n) {
  const col = i => getComputedStyle(document.documentElement).getPropertyValue('--c' + (i % 12)).trim();
  if (estado.metrica === 'ganador') {
    const m = Math.min(margen(n), 40) / 40;
    return { bg: col(estado.grupos[ganador(n)].color), op: .45 + m * .55 };
  }
  if (estado.metrica === 'margen') {
    const m = Math.min(margen(n), 40) / 40;
    return { bg: `hsl(42,${16 + m * 70}%,${74 - m * 30}%)`, op: 1 };
  }
  const [a, b] = RANGO_PART;
  const p = Math.max(0, Math.min((participacion(n) - a) / (b - a), 1));
  return { bg: `hsl(${196 - p * 40},${30 + p * 48}%,${76 - p * 32}%)`, op: 1 };
}

/* ── acciones ──────────────────────────────────────────────── */
/**
 * Marca una unidad SIN abrir su detalle.
 * `seleccionar` despliega el panel lateral derecho, que es lo correcto
 * cuando el usuario pide ver el resultado; pero al llevar una mesa al grafo
 * solo hay que resaltarla, y el panel tapaba justo lo que se quería mirar.
 */
export function marcar(id) {
  estado.seleccion = estado.nodos[id] ? id : null;
  emitir('marca');
}

export function navegar(id) {
  if (!estado.nodos[id]) return;
  estado.actual = id;
  estado.ocultos = new Set();
  estado.expandidos = new Set();
  estado.seleccion = null;
  emitir('navegar');
}
export function seleccionar(id) { estado.seleccion = id; emitir('seleccion'); }
export function cerrarSeleccion() { estado.seleccion = null; emitir('seleccion'); }
export function setMetrica(m) { estado.metrica = m; emitir('metrica'); }
export function setEtiqueta(v) { estado.etiquetaNodo = v; emitir('bloom'); }
export function setTamano(v) { estado.tamanoNodo = v; emitir('bloom'); }
/** Despliega o repliega un nodo dentro del bloom, sin cambiar de nivel. */
export function alternarExpandido(id) {
  estado.expandidos.has(id) ? estado.expandidos.delete(id) : estado.expandidos.add(id);
  emitir('bloom');
}
export function colapsarTodo() { estado.expandidos.clear(); emitir('bloom'); }
export const estaExpandido = id => estado.expandidos.has(id);

export function alternarGrupo(i) {
  estado.ocultos.has(i) ? estado.ocultos.delete(i) : estado.ocultos.add(i);
  emitir('bloom');
}
