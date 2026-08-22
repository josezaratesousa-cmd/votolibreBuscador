<?php
/**
 * Reparto de votos por agrupación, para una lista de unidades.
 *
 * El índice semántico guarda ganador, porcentaje y margen ya calculados,
 * pero no el reparto completo: con eso basta para buscar y ordenar, no para
 * dibujar la distribución de una selección. Este endpoint lo completa
 * leyendo el catálogo que genera php/build_unidades.php.
 *
 * POST {ids:["8-7-19.743", "6-0", ...]}  →  {grupos:[...], vec:{id:[...]}}
 */
header('Content-Type: application/json; charset=utf-8');

$cuerpo = json_decode(file_get_contents('php://input'), true) ?: [];
$ids = array_slice((array)($cuerpo['ids'] ?? []), 0, 500);
if (!$ids) { echo json_encode(['vec' => (object)[]]); exit; }

$cat = __DIR__ . '/../data/unidades_pa2024.json';
if (!is_readable($cat)) {
    http_response_code(500);
    echo json_encode(['error' => 'Catálogo de unidades no disponible']);
    exit;
}

$d = json_decode(file_get_contents($cat), true);
$quiero = array_flip(array_map('strval', $ids));
$out = [];
foreach ($d['unidades'] as $u) {
    if (isset($quiero[$u['geo_id']]) && isset($u['vec'])) $out[$u['geo_id']] = $u['vec'];
}

// los nombres de agrupación salen del árbol, que es la fuente del orden
$arbol  = json_decode(file_get_contents(__DIR__ . '/../data/arbol_presidente.json'), true);
$grupos = array_map(fn($g) => ['n' => $g['n'], 'd' => $g['d'] ?? '', 'c' => $g['c']],
                    $arbol['grupos']);

echo json_encode(['grupos' => $grupos, 'vec' => $out], JSON_UNESCAPED_UNICODE);
