<?php
/**
 * VotoLibre · Panamá 2024 — lectura y agregación de los CSV normalizados.
 *
 * Los CSV de data/csv/ salen de los 6 XLSX del Tribunal Electoral, ya
 * pasados a formato largo uniforme (el archivo de PRESIDENTE viene en
 * formato largo y los otros cinco en ancho; aquí ya da igual).
 *
 * PHP 7.4+
 */

const DIR_CSV = __DIR__ . '/../data/csv';

/** Columnas de partido, en el orden que usará el campo `vec`. */
const PARTIDOS = ['ALIANZA','C.D.','LP1','LP2','LP3','MOCA','MOLIRENA','PAIS','PAN','POPULAR','PRD','R.M.'];

/**
 * Agrupaciones por cargo. Solo la presidencial tiene alianzas reales:
 * un mismo candidato aparece en varias columnas de partido.
 *
 * OJO: los XLSX no traen nombre de candidato (salvo CONSEJAL). Este
 * mapeo se dedujo del reparto de votos y debe verificarse contra el TE
 * antes de publicar.
 */
function grupos_de(string $cargo): array {
    if ($cargo === 'PRESIDENTE') {
        return [
            ['n'=>'Mulino',        'p'=>['R.M.','ALIANZA'],   'd'=>'R.M. + Alianza',      'c'=>0],
            ['n'=>'Lombana',       'p'=>['MOCA'],             'd'=>'MOCA',                'c'=>1],
            ['n'=>'Torrijos',      'p'=>['POPULAR'],          'd'=>'Partido Popular',     'c'=>2],
            ['n'=>'Roux',          'p'=>['C.D.','PAN'],       'd'=>'C.D. + Panameñista',  'c'=>3],
            ['n'=>'Carrizo',       'p'=>['PRD','MOLIRENA'],   'd'=>'PRD + MOLIRENA',      'c'=>4],
            ['n'=>'Zulay',         'p'=>['LP1'],              'd'=>'Libre postulación',   'c'=>5],
            ['n'=>'Libre post. 2', 'p'=>['LP2'],              'd'=>'Libre postulación',   'c'=>6],
            ['n'=>'Libre post. 3', 'p'=>['LP3'],              'd'=>'Libre postulación',   'c'=>7],
            ['n'=>'PAIS',          'p'=>['PAIS'],             'd'=>'PAIS',                'c'=>8],
        ];
    }
    // El resto de cargos se disputa por circunscripción: cada columna es
    // un partido distinto en cada distrito, así que no se agrupa nada.
    $g = [];
    foreach (PARTIDOS as $i => $p) {
        $g[] = ['n'=>$p, 'p'=>[$p], 'd'=>'Partido', 'c'=>$i];
    }
    return $g;
}

/** Lee un CSV con cabecera y devuelve un iterador de filas asociativas. */
function leer_csv(string $ruta): Generator {
    $fh = fopen($ruta, 'r');
    if (!$fh) throw new RuntimeException("No se pudo abrir $ruta");
    $cab = fgetcsv($fh, 0, ',', '"', '');
    while (($f = fgetcsv($fh, 0, ',', '"', '')) !== false) {
        if (count($f) !== count($cab)) continue;
        yield array_combine($cab, $f);
    }
    fclose($fh);
}

/** geo_id → fila de geo.csv. */
function cargar_geo(): array {
    $geo = [];
    foreach (leer_csv(DIR_CSV . '/geo.csv') as $r) $geo[$r['geo_id']] = $r;
    return $geo;
}

/** Claves de agregación de un geo_id: provincia, distrito y corregimiento. */
function claves(string $geoId): array {
    $a = explode('-', $geoId);
    return [$a[0], $a[0] . '-' . $a[1], $geoId];
}

/**
 * Agrega un cargo a los tres niveles.
 * Devuelve ['nodos'=>[id=>['el','em','bl','nl','cen','vec']], 'geo'=>...].
 */
function agregar(string $cargo): array {
    $geo   = cargar_geo();
    $acum  = [];
    $centros = [];

    $blank = array_fill(0, count(PARTIDOS), 0);
    $tocar = function (string $k) use (&$acum, $blank) {
        if (!isset($acum[$k])) {
            $acum[$k] = ['el'=>0,'em'=>0,'bl'=>0,'nl'=>0,'cen'=>0,'vec'=>$blank];
        }
    };

    // padrón, votantes, blancos y nulos vienen de mesas.csv
    foreach (leer_csv(DIR_CSV . '/mesas.csv') as $m) {
        if ($m['cargo'] !== $cargo) continue;
        $g = $m['geo_id'];
        if (!isset($geo[$g])) continue;
        if (in_array(explode('-', $g)[0], ['30','31'], true)) continue; // RERE / REVA
        foreach (claves($g) as $k) {
            $tocar($k);
            $acum[$k]['el'] += (int)$m['electores'];
            $acum[$k]['em'] += (int)$m['emitidos'];
            $acum[$k]['bl'] += (int)$m['blancos'];
            $acum[$k]['nl'] += (int)$m['nulos'];
            $centros[$k][$m['centro_id']] = true;
        }
    }

    // votos por partido desde resultados.csv (necesita el geo_id de la mesa)
    $mesaGeo = [];
    foreach (leer_csv(DIR_CSV . '/mesas.csv') as $m) {
        if ($m['cargo'] !== $cargo) continue;
        $mesaGeo[$m['centro_id'] . '|' . $m['mesa_id']] = $m['geo_id'];
    }
    $idx = array_flip(PARTIDOS);
    foreach (leer_csv(DIR_CSV . '/resultados.csv') as $r) {
        if ($r['cargo'] !== $cargo) continue;
        $g = $mesaGeo[$r['centro_id'] . '|' . $r['mesa_id']] ?? null;
        if ($g === null || !isset($idx[$r['partido']])) continue;
        if (in_array(explode('-', $g)[0], ['30','31'], true)) continue;
        $i = $idx[$r['partido']];
        $v = (int)$r['votos'];
        foreach (claves($g) as $k) {
            $tocar($k);
            $acum[$k]['vec'][$i] += $v;
        }
    }

    foreach ($centros as $k => $set) $acum[$k]['cen'] = count($set);
    return ['acum'=>$acum, 'geo'=>$geo];
}

/** Nombre y nivel de una clave de agregación. */
function describir(string $k, array $geo): ?array {
    $n = substr_count($k, '-');
    foreach ($geo as $gid => $g) {
        if ($n === 0 && $g['cod_prov'] === $k)                       return [$g['provincia'], 1, null];
        if ($n === 1 && $g['cod_prov'].'-'.$g['cod_dist'] === $k)    return [$g['distrito'] ?: $g['provincia'], 2, $g['cod_prov']];
        if ($n === 2 && $gid === $k)                                 return [$g['corregimiento'], 3, $g['cod_prov'].'-'.$g['cod_dist']];
    }
    return null;
}
