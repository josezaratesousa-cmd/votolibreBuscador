<?php
/**
 * Genera data/unidades_<eleccion>.json: el catálogo de unidades electorales
 * que consume el indexador semántico de Argos.
 *
 *   php php/build_unidades.php
 *
 * QUÉ LLEVA: identidad (nombre + ruta jerárquica) y métricas. No lleva el
 * vector por partido: al buscador le basta quién ganó y con cuánto.
 *
 * NIVELES: 1 provincia · 2 distrito · 3 corregimiento · 4 centro · 5 mesa.
 *
 * Las mesas estuvieron fuera al principio "porque no tienen nombre propio
 * que buscar". Cierto pero irrelevante: nadie escribe "mesa 4037", pero sí
 * pregunta por mesas con margen mínimo o participación imposible, y ahí lo
 * que filtra son los números. Además es el nivel donde se ven las
 * anomalías: un distrito promedia sus doscientas mesas y las disimula.
 */
require __DIR__ . '/lib_datos.php';

if (PHP_SAPI !== 'cli') header('Content-Type: text/plain; charset=utf-8');
set_time_limit(900);
ini_set('memory_limit', '1024M');

// El cargo llega por argumento: cada uno tiene su arbol, sus candidaturas y
// hasta su geografia -- las comarcas no eligen alcalde, asi que el arbol de
// ALCALDE tiene 12 provincias y el de PRESIDENTE 16.
$ARBOLES = [
    'PRESIDENTE'    => 'presidente',
    'ALCALDE'       => 'alcalde',
    'REPRESENTANTE' => 'representante',
    'DIPUTADO_UNI'  => 'dip_uni',
    'DIPUTADO_PLURI'=> 'dip_pluri',
    'CONSEJAL'      => 'consejal',
];
$CARGO = strtoupper($argv[1] ?? $_GET['cargo'] ?? 'PRESIDENTE');
if (!isset($ARBOLES[$CARGO])) {
    fwrite(STDERR, "cargo desconocido: $CARGO\n");
    exit(1);
}
// La eleccion identifica cargo + año: es lo que separa unos datos de otros
// dentro de la misma coleccion del indice.
$ELECCION = 'PA2024' . ($CARGO === 'PRESIDENTE' ? '' : '-' . $CARGO);
$SALIDA   = __DIR__ . '/../data/unidades_' . strtolower(str_replace('_', '', $ELECCION)) . '.json';
$t0 = microtime(true);

$arbol  = json_decode(file_get_contents(
    __DIR__ . '/../data/arbol_' . $ARBOLES[$CARGO] . '.json'), true);
$cols   = array_flip($arbol['columnas']);
$grupos = $arbol['grupos'];

/**
 * Tipo de local del centro de votación, deducido del nombre.
 *
 * El TE no lo publica, pero el nombre lo delata: 2.628 son escuelas, y
 * luego hay 27 hospitales, 15 cárceles, 7 universidades... Sin esto,
 * "centros de votación en penales" no tiene forma de responderse.
 *
 * OJO al leer los resultados: una cárcel o un hospital tienen padrones
 * pequeños y participación atípica POR SU NATURALEZA. El tipo sirve para
 * explicar una anomalía, no para confundirla con una irregularidad.
 */
function tipoLocal(string $nombre): string {
    // Se normaliza la puntuación antes de comparar: el TE escribe
    // "C. B. G. DE CHEPO", "C.E.. SANTA ROSA" y "CEBG" indistintamente.
    $t = mb_strtoupper($nombre, 'UTF-8');
    $t = strtr($t, ['Á'=>'A','É'=>'E','Í'=>'I','Ó'=>'O','Ú'=>'U','Ñ'=>'N','Ü'=>'U']);
    $t = ' ' . preg_replace('/\s+/', ' ', preg_replace('/[^A-Z0-9]+/', ' ', $t)) . ' ';

    $reglas = [
        'carcel'      => '/ C P I | CPI |CARCEL|PENITENC|CENTRO PENAL|REHABILITAC|CUSTODIA|MENORES/',
        'salud'       => '/HOSPITAL|CENTRO DE SALUD|POLICLIN| C S |MINSA|CLINICA/',
        'militar'     => '/CUARTEL|POLICIA|SENAFRONT|SENAN|BASE AEREA|BOMBEROS/',
        'religioso'   => '/IGLESIA|PARROQUI|CAPILLA|TEMPLO|MISION|BUEN PASTOR/',
        'universidad' => '/UNIVERSID| UTP | UDELAS | UNACHI |ISAE/',
        'comunal'     => '/CASA COMUNAL|CASETA|RANCHO|SALON|JUNTA COMUNAL|CLUB|GIMNASIO|CANCHA|PARQUE|QUIOSCO/',
        'educativo'   => '/ ESC | ESCUELA | CEBG | C E B G | C E | CE | COL | COLEGIO | INST |'
                       . 'INSTITUTO| I P T | IPT |ACADEMIA|LICEO|KINDER|PREESC| C B | B G |'
                       . 'C A I P I |PARBULARIO|AULAS|ANEXO/',
    ];
    foreach ($reglas as $tipo => $re) if (preg_match($re, $t)) return $tipo;
    return 'otro';
}

/** Vector por AGRUPACIÓN (no por partido): [Mulino, Lombana, ...]. */
function agrupar(array $vec, array $grupos, array $cols): array {
    $out = [];
    foreach ($grupos as $g) {
        $s = 0;
        foreach ($g['p'] as $p) if (isset($cols[$p])) $s += (int)$vec[$cols[$p]];
        $out[] = $s;
    }
    return $out;
}

/** Puesto (1 = primero) de cada agrupación dentro de la unidad.
 *  "donde Mulino queda segundo" es una pregunta natural que no se puede
 *  responder solo con el ganador: hace falta el orden completo. */
function puestos(array $vecAgr): array {
    $idx = array_keys($vecAgr);
    usort($idx, fn($a, $b) => $vecAgr[$b] <=> $vecAgr[$a]);
    $out = array_fill(0, count($vecAgr), 0);
    foreach ($idx as $puesto => $i) {
        // sin votos no hay puesto: 0 significa "no compitió aquí"
        $out[$i] = $vecAgr[$i] > 0 ? $puesto + 1 : 0;
    }
    return $out;
}

/** 1 para quien queda ULTIMO entre los que sí obtuvieron votos.
 *  No basta con el puesto: "último" no es un número fijo, depende de
 *  cuántas candidaturas compitieron en esa unidad concreta. */
function ultimos(array $puestos): array {
    $max = max($puestos);
    return array_map(fn($p) => ($p > 0 && $p === $max) ? 1 : 0, $puestos);
}

/** [ganador, pct, margen] a partir del vector de partidos. */
function ganadorDe(array $vec, array $grupos, array $cols): array {
    $tot = 0; $por = [];
    foreach ($grupos as $g) {
        $s = 0;
        foreach ($g['p'] as $p) if (isset($cols[$p])) $s += (int)$vec[$cols[$p]];
        $por[$g['n']] = $s; $tot += $s;
    }
    if ($tot === 0) return ['', 0.0, 0.0];
    arsort($por);
    $v = array_values($por); $n = array_keys($por);
    return [$n[0], round(100 * $v[0] / $tot, 2), round(100 * ($v[0] - ($v[1] ?? 0)) / $tot, 2)];
}

// ── circuito electoral ────────────────────────────────────────────────
// No es un nivel de la jerarquía: agrupa distritos para repartir escaños y
// no encaja en provincia→distrito→corregimiento. Va como atributo de cada
// unidad, no como padre.
$circDe = [];   // geo_id de corregimiento => "cod · nombre"
foreach (leer_csv(DIR_CSV . '/geo.csv') as $g) {
    if ($g['cod_circ'] === '') continue;
    $circDe[$g['geo_id']] = ['cod' => $g['cod_circ'], 'nom' => trim($g['circuito'])];
}
/** Sube por el id hasta encontrar el circuito del corregimiento. */
function circuitoDe(string $id, array $circDe): array {
    $terr = explode('#', $id)[0];
    $corr = explode('.', $terr)[0];
    return $circDe[$corr] ?? ['cod' => '', 'nom' => ''];
}

// ── niveles 1 a 3: salen del árbol ya generado ─────────────────────────
$unidades = [];
foreach ($arbol['nodos'] as $n) {
    [$id, $padre, $nombre, $nivel, $el, $em, $bl, $nl, $cen, $vec] = $n;
    [$gan, $pct, $mar] = ganadorDe($vec, $grupos, $cols);
    $unidades[$id] = [
        'geo_id'  => $id, 'padre_id' => (string)($padre ?? ''), 'nivel' => $nivel,
        'nombre'  => $nombre,
        'padron'  => $el, 'votantes' => $em, 'validos' => array_sum($vec),
        'blancos' => $bl, 'nulos' => $nl,
        'participacion' => $el ? round(100 * $em / $el, 2) : -1.0,   // -1 = no aplica
        // Ordenar por nulos ABSOLUTOS confunde tamaño con problema: un centro
        // de 20.000 votantes con 500 nulos pierde menos, proporcionalmente,
        // que uno de 400 con 30. La métrica útil es relativa.
        'pct_perdido' => $em ? round(100 * ($bl + $nl) / $em, 2) : 0.0,
        'ganador' => $gan, 'pct_ganador' => $pct, 'margen' => $mar,
        // votos absolutos del ganador: "obtuvo más de 5000 votos" es una
        // pregunta natural y el porcentaje no la responde
        'votos_ganador' => (int)round(array_sum($vec) * $pct / 100),
        // reparto completo por agrupación: lo necesita el panel lateral
        // para mostrar la distribución de votos de una selección
        'vec' => agrupar($vec, $grupos, $cols),
        'puestos' => puestos(agrupar($vec, $grupos, $cols)),
        'ultimos' => ultimos(puestos(agrupar($vec, $grupos, $cols))),
    ];
}

// ── nivel 4: centros, agregando sus mesas ──────────────────────────────
$agrupDe = [];
foreach ($grupos as $g) foreach ($g['p'] as $p) $agrupDe[$p] = $g['n'];
$vacio = array_fill_keys(array_column($grupos, 'n'), 0);

$geoDeMesa = [];
$centros   = [];
foreach (leer_csv(DIR_CSV . '/mesas.csv') as $m) {
    if ($m['cargo'] !== $CARGO) continue;
    $g = $m['geo_id'];
    if (in_array(explode('-', $g)[0], ['30', '31'], true)) continue;   // RERE / REVA
    $c = $m['centro_id'];
    if (!isset($centros[$c]))
        $centros[$c] = ['geo'=>$g, 'el'=>0, 'em'=>0, 'bl'=>0, 'nl'=>0, 'val'=>0, 'por'=>$vacio];
    $centros[$c]['el'] += (int)$m['electores'];
    $centros[$c]['em'] += (int)$m['emitidos'];
    $centros[$c]['bl'] += (int)$m['blancos'];
    $centros[$c]['nl'] += (int)$m['nulos'];
    $geoDeMesa[$c . '|' . $m['mesa_id']] = $c;
}

foreach (leer_csv(DIR_CSV . '/resultados.csv') as $r) {
    if ($r['cargo'] !== $CARGO) continue;
    $k = $r['centro_id'] . '|' . $r['mesa_id'];
    if (!isset($geoDeMesa[$k], $agrupDe[$r['partido']])) continue;
    $c = $geoDeMesa[$k];
    $centros[$c]['por'][$agrupDe[$r['partido']]] += (int)$r['votos'];
    $centros[$c]['val'] += (int)$r['votos'];
}

$nombreCentro = [];
foreach (leer_csv(DIR_CSV . '/centros.csv') as $c) $nombreCentro[$c['centro_id']] = $c['centro'];

// ── nivel 5: mesas ─────────────────────────────────────────────────────
$votosMesa = [];   // "centro|mesa" => vector por agrupación
foreach (leer_csv(DIR_CSV . '/resultados.csv') as $r) {
    if ($r['cargo'] !== $CARGO) continue;
    $k = $r['centro_id'] . '|' . $r['mesa_id'];
    if (!isset($geoDeMesa[$k], $agrupDe[$r['partido']])) continue;
    if (!isset($votosMesa[$k])) $votosMesa[$k] = $vacio;
    $votosMesa[$k][$agrupDe[$r['partido']]] += (int)$r['votos'];
}

foreach (leer_csv(DIR_CSV . '/mesas.csv') as $m) {
    if ($m['cargo'] !== $CARGO) continue;
    $g = $m['geo_id'];
    if (in_array(explode('-', $g)[0], ['30', '31'], true)) continue;
    $k = $m['centro_id'] . '|' . $m['mesa_id'];
    // OJO: arsort() reordena, y `vec` debe seguir el orden de las
    // candidaturas, no el de votos. Se ordena una COPIA para el ranking.
    $por = $votosMesa[$k] ?? $vacio;
    $rank = $por; arsort($rank);
    $v = array_values($rank); $n = array_keys($rank);
    $tot = array_sum($v) ?: 1;
    $el = (int)$m['electores']; $em = (int)$m['emitidos'];
    $bl = (int)$m['blancos'];   $nl = (int)$m['nulos'];
    $id = $g . '.' . $m['centro_id'] . '#' . $m['mesa_id'];
    $unidades[$id] = [
        'geo_id' => $id, 'padre_id' => $g . '.' . $m['centro_id'], 'nivel' => 5,
        'nombre' => 'Mesa ' . $m['mesa_id'],
        'tipo'   => tipoLocal($nombreCentro[$m['centro_id']] ?? ''),
        'padron' => $el, 'votantes' => $em, 'validos' => array_sum($v),
        'blancos' => $bl, 'nulos' => $nl,
        'participacion' => $el ? round(100 * $em / $el, 2) : -1.0,   // -1 = no aplica
        'pct_perdido'   => $em ? round(100 * ($bl + $nl) / $em, 2) : 0.0,
        'ganador' => $n[0], 'pct_ganador' => round(100 * $v[0] / $tot, 2),
        'margen' => round(100 * ($v[0] - ($v[1] ?? 0)) / $tot, 2),
        'votos_ganador' => (int)$v[0],
        'vec' => array_values($por),
        'puestos' => puestos(array_values($por)),
        'ultimos' => ultimos(puestos(array_values($por))),
    ];
}
unset($votosMesa);

foreach ($centros as $cid => $a) {
    $por = $a['por']; arsort($por);
    $v = array_values($por); $n = array_keys($por); $tot = $a['val'] ?: 1;
    $unidades[$a['geo'] . '.' . $cid] = [
        'geo_id' => $a['geo'] . '.' . $cid, 'padre_id' => $a['geo'], 'nivel' => 4,
        'nombre' => trim(preg_replace('/\s+/', ' ', $nombreCentro[$cid] ?? "Centro $cid")),
        'tipo'   => tipoLocal($nombreCentro[$cid] ?? ''),
        'padron' => $a['el'], 'votantes' => $a['em'], 'validos' => $a['val'],
        'blancos' => $a['bl'], 'nulos' => $a['nl'],
        'participacion' => $a['el'] ? round(100 * $a['em'] / $a['el'], 2) : -1.0,
        'pct_perdido'   => $a['em'] ? round(100 * ($a['bl'] + $a['nl']) / $a['em'], 2) : 0.0,
        'ganador' => $n[0], 'pct_ganador' => round(100 * $v[0] / $tot, 2),
        'margen' => round(100 * ($v[0] - ($v[1] ?? 0)) / $tot, 2),
        'votos_ganador' => (int)$v[0],
        'vec' => array_values($a['por']),   // ya viene por agrupación
        'puestos' => puestos(array_values($a['por'])),
        'ultimos' => ultimos(puestos(array_values($a['por']))),
    ];
}

// ── texto a vectorizar ─────────────────────────────────────────────────
// Primera prueba del indice: "colegio" devolvia las provincias COLÓN y COCLÉ
// por encima de los colegios reales, y los puntajes se apinaban entre 0.47 y
// 0.59. Dos causas, dos arreglos:
//
//  1. Los nombres cortos y sin contexto ("COLÓN") generan vectores que se
//     parecen a todo. Se antepone el TIPO de unidad: "Provincia de Colón".
//  2. El TE abrevia: C.E.B.G., ESC., INST. Nadie busca asi. Las siglas se
//     expanden SOLO en el texto que se vectoriza; el nombre que se muestra
//     sigue siendo el oficial.
$TIPO = [1 => 'Provincia de', 2 => 'Distrito de',
         3 => 'Corregimiento de', 4 => 'Centro de votación', 5 => 'Mesa'];
$ETIQUETA_TIPO = [
    'carcel'      => 'cárcel, centro penitenciario, penal, privados de libertad',
    'salud'       => 'hospital, centro de salud',
    'militar'     => 'cuartel, unidad policial',
    'religioso'   => 'iglesia, templo',
    'universidad' => 'universidad',
    'comunal'     => 'casa comunal, local comunitario',
];
$SIGLAS = [
    'C.E.B.G.' => 'Centro de Educación Básica General colegio escuela',
    'C.E.B.G'  => 'Centro de Educación Básica General colegio escuela',
    'ESC.'     => 'Escuela colegio',
    'INST.'    => 'Instituto colegio',
    'COL.'     => 'Colegio',
    'C.E.'     => 'Centro Educativo colegio',
    'U.E.'     => 'Unidad Educativa colegio',
    'J.D.C.'   => 'Junta de Desarrollo Comunal',
    'NVO.'     => 'Nuevo', 'STA.' => 'Santa', 'STO.' => 'Santo',
    'SN.'      => 'San',   'TEC.' => 'Técnica',
    // "COM." son las comarcas indígenas. Sin expandir, una búsqueda por
    // "zonas indígenas" no tenía a qué agarrarse: la palabra no aparecía
    // en ningún texto del índice.
    'COM.'     => 'Comarca indígena',
];

function expandir(string $n, array $siglas): string {
    $t = ' ' . $n . ' ';
    foreach ($siglas as $sigla => $largo) {
        $t = str_ireplace(' ' . $sigla . ' ', ' ' . $largo . ' ', $t);
        $t = str_ireplace(' ' . $sigla,       ' ' . $largo . ' ', $t);
    }
    return trim(preg_replace('/\s+/', ' ', $t));
}

foreach ($unidades as $id => &$u) {
    $c = circuitoDe($id, $circDe);
    $u['circuito'] = $c['nom'];
    $u['cod_circuito'] = $c['cod'];

    $ruta = []; $p = $u['padre_id'];
    while ($p !== '' && isset($unidades[$p])) {
        $ruta[] = $unidades[$p]['nombre'];
        $p = $unidades[$p]['padre_id'];
    }
    $u['contexto'] = implode(', ', $ruta);

    $nom = expandir($u['nombre'], $SIGLAS);
    $enc = $ruta ? ', en ' . implode(', ', $ruta) : '';
    // El tipo de local también se vectoriza: así "votaciones en penales"
    // encuentra las cárceles aunque ninguna se llame así.
    $tip = ($u['tipo'] ?? 'otro') !== 'otro' && $u['tipo'] !== 'educativo'
         ? ' (' . $ETIQUETA_TIPO[$u['tipo']] . ')' : '';
    $u['texto']    = trim(($TIPO[$u['nivel']] ?? '') . ' ' . $nom . $tip . $enc);
    $u['eleccion'] = $ELECCION;
}
unset($u);

$ruta = $SALIDA;
file_put_contents($ruta, json_encode([
    'eleccion' => $ELECCION, 'cargo' => $CARGO, 'generado' => date('c'),
    // orden de 'vec': el indexador necesita saber que posicion ocupa
    // cada candidatura para poder filtrar por sus votos
    'grupos' => array_map(fn($g) => $g['n'], $grupos),
    'unidades' => array_values($unidades),
], JSON_UNESCAPED_UNICODE));

$porNivel = [];
foreach ($unidades as $u) $porNivel[$u['nivel']] = ($porNivel[$u['nivel']] ?? 0) + 1;
ksort($porNivel);
$det = [];
foreach ($porNivel as $k => $v) $det[] = "n$k:$v";
printf("%s · %d unidades (%s) · %.0f KB · %.1fs\n", $ELECCION, count($unidades),
       implode(' ', $det), filesize($ruta) / 1024, microtime(true) - $t0);
