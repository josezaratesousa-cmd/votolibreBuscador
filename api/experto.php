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
$campo  = preg_replace('/[^a-z_]/', '', $_GET['campo'] ?? '');
$sentido = ($_GET['sentido'] ?? 'asc') === 'desc' ? 'desc' : 'asc';

$filas = [];
foreach ($u as $g => $x) {
    if ($x['anomalia'] < $umbral) continue;
    if (!$conExplicacion && $x['estructural'] !== '') continue;
    if ($ambito !== '' && !str_starts_with($g, $ambito . '-')
        && !str_starts_with($g, $ambito . '.')
        && $g !== $ambito) continue;
    $filas[] = ['geo_id' => $g] + $x;
}

/* Un concepto de la pregunta -- "reñido", "mucho ausentismo" -- recorta el
   universo antes de priorizar. No trae umbral, asi que el corte se deriva
   de los propios datos: el primer cuartil de lo que hay. Decirlo importa
   tanto como aplicarlo, porque el usuario no eligio ese numero. */
/* El corte sale del universo COMPLETO, no de los hallazgos. Con la mediana
   de los pocos que ya destacaban, "reñido" daba un corte de 20 puntos --
   que no es reñido en ningun sentido. El primer cuartil de todas las mesas
   comparables da un umbral defendible: "de las mesas mas apretadas". */
$corte = null;
if ($campo) {
    $todos = [];
    foreach ($u as $g => $x) {
        if ($ambito !== '' && !str_starts_with($g, $ambito . '-')
            && !str_starts_with($g, $ambito . '.') && $g !== $ambito) continue;
        if (isset($x['valores'][$campo])) $todos[] = $x['valores'][$campo];
    }
    if ($todos) {
        sort($todos);
        $i = (int)floor(count($todos) * 0.25);
        $corte = $sentido === 'asc'
            ? $todos[min($i, count($todos) - 1)]                 // el cuarto mas bajo
            : $todos[max(0, count($todos) - 1 - $i)];            // el cuarto mas alto
        $filas = array_values(array_filter($filas, fn($f) =>
            $sentido === 'asc' ? $f['valores'][$campo] <= $corte
                               : $f['valores'][$campo] >= $corte));
    }
}
usort($filas, fn($a, $b) => $b['anomalia'] <=> $a['anomalia']);

/* Agrupacion: el reparto se calcula sobre TODOS los que cumplen, no sobre
   los que se muestran, porque la pregunta es donde se concentran. */
$grupos = null;
$por = $_GET['agrupar'] ?? '';
if ($por !== '' && ctype_digit($por)) {
    $nivel = (int)$por;
    $cubos = [];
    foreach ($filas as $f) {
        $terr = explode('#', $f['geo_id'])[0];
        if ($nivel >= 4) {
            $clave = str_contains($terr, '.') ? $terr : null;
        } else {
            $partes = explode('-', explode('.', $terr)[0]);
            $clave = count($partes) >= $nivel
                ? implode('-', array_slice($partes, 0, $nivel)) : null;
        }
        if (!$clave) continue;
        if (!isset($cubos[$clave])) {
            $cubos[$clave] = ['geo_id' => $clave, 'n' => 0,
                              // el contexto de una de sus mesas da el nombre
                              'donde' => $f['contexto'], 'peor' => 0];
        }
        $cubos[$clave]['n']++;
        $cubos[$clave]['peor'] = max($cubos[$clave]['peor'], $f['anomalia']);
    }
    usort($cubos, fn($a, $b) => $b['n'] <=> $a['n']);
    $grupos = array_slice(array_values($cubos), 0, 12);
}

echo json_encode([
    'ok' => true,
    'eleccion' => $d['eleccion'] ?? $e,
    'grupos' => $grupos,
    'agrupado_por' => $grupos !== null ? (int)$por : null,
    'corte' => $corte === null ? null : ['campo' => $campo, 'valor' => $corte,
                                          'sentido' => $sentido],
    'total' => count($filas),
    'unidades' => array_slice($filas, 0, (int)($_GET['limite'] ?? 40)),
], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
