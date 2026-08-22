<?php
/**
 * Genera data/arbol_<cargo>.json a partir de data/csv/*.csv
 *
 *   php php/build_arboles.php              -> todos los cargos
 *   php php/build_arboles.php PRESIDENTE   -> uno solo
 *
 * También funciona por URL:  php/build_arboles.php?run=1
 */
require __DIR__ . '/lib_datos.php';

$cli = PHP_SAPI === 'cli';
if (!$cli) { header('Content-Type: text/plain; charset=utf-8'); }
if (!$cli && !isset($_GET['run'])) { exit("Añade ?run=1 para ejecutar.\n"); }

set_time_limit(600);
ini_set('memory_limit', '1024M');

$CARGOS = [
    'PRESIDENTE'   => ['presidente',   'Presidencial'],
    'ALCALDE'      => ['alcalde',      'Alcalde'],
    'REPRESENTANTE'=> ['representante','Representante'],
    'DIP_UNI'      => ['dip_uni',      'Diputado uninominal'],
    'DIP_PLURI'    => ['dip_pluri',    'Diputado plurinominal'],
    'CONSEJAL'     => ['consejal',     'Consejal'],
];

$pedido = $cli ? ($argv[1] ?? null) : ($_GET['cargo'] ?? null);
$lista  = $pedido ? [$pedido => $CARGOS[$pedido] ?? null] : $CARGOS;

foreach ($lista as $cargo => $meta) {
    if (!$meta) { echo "Cargo desconocido: $cargo\n"; continue; }
    [$archivo, $etiqueta] = $meta;
    $t0 = microtime(true);

    ['acum'=>$acum, 'geo'=>$geo] = agregar($cargo);
    if (!$acum) { echo "$cargo: sin datos\n"; continue; }

    // índice rápido clave → [nombre, nivel, padre]
    $meta_nodo = [];
    foreach ($geo as $gid => $g) {
        $meta_nodo[$g['cod_prov']] = [$g['provincia'], 1, null];
        $meta_nodo[$g['cod_prov'].'-'.$g['cod_dist']] = [$g['distrito'] ?: $g['provincia'], 2, $g['cod_prov']];
        $meta_nodo[$gid] = [$g['corregimiento'], 3, $g['cod_prov'].'-'.$g['cod_dist']];
    }

    $nodos = [];
    foreach ($acum as $k => $a) {
        if (!isset($meta_nodo[$k])) continue;
        [$nombre, $nivel, $padre] = $meta_nodo[$k];
        // (string) obligatorio: PHP castea a int las claves numéricas del
        // array, y en JS un id number rompe toda comparación estricta.
        $nodos[] = [(string)$k, $padre === null ? null : (string)$padre, $nombre, $nivel,
                    $a['el'], $a['em'], $a['bl'], $a['nl'], $a['cen'], array_values($a['vec'])];
    }
    usort($nodos, function ($x, $y) {
        return [$x[3], $x[0]] <=> [$y[3], $y[0]];
    });

    $out = [
        'cargo'     => $cargo,
        'etiqueta'  => $etiqueta,
        'generado'  => date('c'),
        'columnas'  => PARTIDOS,
        'grupos'    => grupos_de($cargo),
        'nodos'     => $nodos,
    ];
    $ruta = __DIR__ . '/../data/arbol_' . $archivo . '.json';
    file_put_contents($ruta, json_encode($out, JSON_UNESCAPED_UNICODE));
    printf("%-14s %5d nodos  %7.1f KB  %.1fs\n",
        $cargo, count($nodos), filesize($ruta) / 1024, microtime(true) - $t0);
}
