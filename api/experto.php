<?php
/**
 * Señal de comportamiento de una mesa: cuánto se aparta de aquello con lo
 * que es comparable, y por qué.
 *
 * Lo que se devuelve no es un score sino una frase verificable: "nulos del
 * 13,16% cuando las 60 mesas de su corregimiento están en 2,1%". Un número
 * de anomalia no lo puede comprobar nadie; esa frase, cualquiera con los
 * datos delante.
 */
declare(strict_types=1);
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: public, max-age=300');

$e = preg_replace('/[^A-Za-z0-9-]/', '', $_GET['eleccion'] ?? 'PA2024');
$f = __DIR__ . '/../data/experto/' . strtolower($e) . '.json';
if (!is_file($f)) { exit('{"ok":false,"error":"sin analisis"}'); }

$d = json_decode(file_get_contents($f), true) ?: [];
$u = $d['unidades'] ?? [];

// una unidad concreta
if (!empty($_GET['geo_id'])) {
    $g = $_GET['geo_id'];
    exit(json_encode(['ok' => true, 'geo_id' => $g,
                      'senal' => $u[$g] ?? null],
                     JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES));
}

// o el listado priorizado, que es la vista del observador: lo estructural
// aparte, porque ya tiene explicacion y no requiere revision
$umbral = (float)($_GET['umbral'] ?? 2.5);
$conExplicacion = ($_GET['estructurales'] ?? '') === '1';

/* El analisis se hace DENTRO del universo que define la pregunta: "mesas de
   Chiriqui que se comportaron distinto a su entorno" no es el listado
   nacional. El buscador aporta el recorte y el experto prioriza dentro. */
$ambito = preg_replace('/[^0-9.\-]/', '', $_GET['ambito'] ?? '');

$filas = [];
foreach ($u as $g => $x) {
    if ($x['anomalia'] < $umbral) continue;
    if (!$conExplicacion && $x['estructural'] !== '') continue;
    if ($ambito !== '' && !str_starts_with($g, $ambito . '-')
        && !str_starts_with($g, $ambito . '.')
        && $g !== $ambito) continue;
    $filas[] = ['geo_id' => $g] + $x;
}
usort($filas, fn($a, $b) => $b['anomalia'] <=> $a['anomalia']);

echo json_encode([
    'ok' => true,
    'eleccion' => $d['eleccion'] ?? $e,
    'total' => count($filas),
    'unidades' => array_slice($filas, 0, (int)($_GET['limite'] ?? 40)),
], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
