<?php
/**
 * Actas con el mismo resultado, al voto o en proporción.
 *
 * La respuesta depende de la tolerancia y hay que decirlo: al voto no hay
 * ninguna, a una décima porcentual tampoco, y al punto entero salen cinco
 * parejas. No es que "haya" o "no haya" coincidencias, es que la semejanza
 * necesita un margen declarado -- y quien pregunta no lo eligió.
 */
declare(strict_types=1);
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: public, max-age=600');

$e = preg_replace('/[^A-Za-z0-9-]/', '', $_GET['eleccion'] ?? 'PA2024');
$f = __DIR__ . '/../data/semejanza/' . strtolower($e) . '.json';
if (!is_file($f)) { exit('{"ok":false,"error":"sin analisis"}'); }

$d = json_decode(file_get_contents($f), true) ?: [];
$dec = ($_GET['decimales'] ?? '0') === '1' ? '1' : '0';
$n = $d['niveles'][$dec] ?? ['comparadas' => 0, 'grupos' => []];

echo json_encode([
    'ok' => true,
    'eleccion' => $d['eleccion'] ?? $e,
    'exactos' => $d['exactos'] ?? 0,
    'decimales' => (int)$dec,
    'comparadas' => $n['comparadas'],
    'grupos' => array_slice($n['grupos'], 0, 12),
    'total_grupos' => count($n['grupos']),
    // cuantas hay con el otro margen, para poder ofrecerlo
    'otro_margen' => count(($d['niveles'][$dec === '0' ? '1' : '0']['grupos']) ?? []),
], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
