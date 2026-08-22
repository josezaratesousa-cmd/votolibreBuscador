/* Configuración del módulo. Todo lo que cambia entre elecciones vive aquí. */

export const CARGOS = [
  { id: 'PRESIDENTE', etiqueta: 'Presidencial',   archivo: 'presidente' },
  { id: 'ALCALDE',    etiqueta: 'Alcalde',        archivo: 'alcalde' },
  { id: 'REPRESENTANTE', etiqueta: 'Representante', archivo: 'representante' },
  { id: 'DIP_UNI',    etiqueta: 'Diputado uninominal',   archivo: 'dip_uni' },
  { id: 'DIP_PLURI',  etiqueta: 'Diputado plurinominal', archivo: 'dip_pluri' },
  { id: 'CONSEJAL',   etiqueta: 'Consejal',       archivo: 'consejal' }
];

export const NIVEL = ['Nacional', 'Provincia', 'Distrito', 'Corregimiento',
                      'Centro de votación', 'Mesa'];
export const HIJOS = ['Provincias', 'Distritos', 'Corregimientos',
                      'Centros de votación', 'Mesas', ''];

/** Último nivel: una mesa ya no se despliega. */
export const NIVEL_HOJA = 5;

/** Métricas de coloreado del mapa y del bloom. */
export const METRICAS = [
  { id: 'ganador', etiqueta: 'Ganador' },
  { id: 'margen',  etiqueta: 'Margen' },
  { id: 'part',    etiqueta: 'Participación' }
];

/** Umbral (en puntos) bajo el cual una unidad se marca como reñida. */
export const UMBRAL_RENIDO = 5;

/** Rango de la rampa de participación, en %. */
export const RANGO_PART = [62, 94];

export const RUTAS = {
  geo:   'data/geo_provincias.json',
  arbol: c => `data/arbol_${c}.json`,
  api:   'api/nodo.php'
};

export const FUENTE = [
  'Fuente: 6 XLSX del Tribunal Electoral de Panamá, resultados a nivel de mesa.',
  'Geometría Natural Earth 10 m (pre-2014): Panamá Oeste se separa por el meridiano del Canal ' +
  'y las comarcas de Madungandí, Wargandí y Naso Tjër Di no tienen polígono propio.',
  'Las agrupaciones por alianza están declaradas en el propio archivo de datos (campo "grupos").'
];
