# VotoLibre · Panamá 2024

Módulo de mapa electoral. Se sirve estático; el PHP solo hace falta
para el nivel de centro de votación y para regenerar los datos.

## Estructura

```
panama/
├── index.html              única página; solo enlaza CSS y monta js/app.js
├── css/
│   ├── vars.css            tokens (paleta VotoLibre + colores de agrupación)
│   ├── layout.css          topbar, columnas, sidebar
│   ├── mapa.css            SVG, zoom, leyenda, métricas
│   ├── bloom.css           controles, lienzo, tooltip
│   └── drawer.css          panel lateral derecho
├── js/
│   ├── app.js              orquestador: carga, monta vistas, reparte eventos
│   ├── nucleo/
│   │   ├── config.js       cargos, niveles, umbrales, rutas
│   │   ├── util.js         formato, color, debounce, escape
│   │   ├── datos.js        toda la red del módulo (fetch + cache)
│   │   └── estado.js       árbol, selectores y pub/sub
│   └── vistas/
│       ├── sidebar.js      cifras y distribución de votos
│       ├── mapa.js         mapa SVG + zoom por viewBox
│       ├── bloom.js        grafo radial d3
│       └── drawer.js       detalle de la unidad seleccionada
├── data/
│   ├── geo_provincias.json geometría SVG {w,h,paths}
│   ├── arbol_<cargo>.json  un archivo por cargo (ver formato abajo)
│   ├── csv/                fuente normalizada (geo, centros, mesas, resultados)
│   └── *.xlsx              originales del Tribunal Electoral
├── php/
│   ├── lib_datos.php       lectura y agregación de los CSV
│   └── build_arboles.php   genera data/arbol_*.json
├── api/
│   └── nodo.php            hijos de un nodo bajo demanda (nivel centro)
└── img/logo.png
```

## Formato de `arbol_<cargo>.json`

```jsonc
{
  "cargo": "PRESIDENTE",
  "columnas": ["ALIANZA","C.D.", ...],        // columnas de partido, en orden del vec
  "grupos": [                                  // qué columnas suma cada candidatura
    {"n":"Mulino","p":["R.M.","ALIANZA"],"d":"R.M. + Alianza","c":0}
  ],
  "nodos": [
    // [id, padre, nombre, nivel, padrón, votantes, blancos, nulos, centros, vec[]]
    ["8-7","8","PANAMÁ",2, 724406, 542105, 2175, 7865, 241, [ ... ]]
  ]
}
```

El mapeo alianza→candidatura vive en el archivo de datos, no en el
código: cambiar de elección es regenerar el JSON, no tocar el JS.

`nivel`: 1 provincia, 2 distrito, 3 corregimiento. El nodo nacional
(`PA`) se calcula sumando las provincias al cargar.

## Regenerar los datos

```bash
php php/build_arboles.php            # todos los cargos
php php/build_arboles.php PRESIDENTE # uno solo
```

Lee `data/csv/*.csv` y escribe `data/arbol_*.json`.

## Pendiente

- Geometría oficial (INEC / geoBoundaries) para Panamá Oeste y las
  tres comarcas sin polígono.
- Coordenadas de los 3 035 centros de votación para el nivel 4 en mapa.
- Verificar el mapeo partido→candidato contra el TE antes de publicar.
