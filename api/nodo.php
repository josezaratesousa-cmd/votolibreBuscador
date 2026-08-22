<?php
/**
 * Hijos de un nodo bajo demanda, para los niveles que no caben en el
 * bundle estático.
 *
 *   api/nodo.php?cargo=PRESIDENTE&id=8-7-19        -> centros del corregimiento
 *   api/nodo.php?cargo=PRESIDENTE&id=8-7-19.4821   -> mesas del centro
 *
 * Convención de id:
 *   corregimiento  "8-7-19"          (3 partes separadas por guion)
 *   centro         "8-7-19.4821"     (corregimiento + punto + centro_id)
 *   mesa           "8-7-19.4821#137" (centro + almohadilla + mesa_id)
 *
 * Respuesta: {"ok":true,"nodos":[[id,padre,nombre,nivel,el,em,bl,nl,cen,vec[]]]}
 */
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: public, max-age=3600');
require __DIR__ . '/../php/lib_datos.php';

$cargo = preg_replace('/[^A-Z_]/', '', strtoupper($_GET['cargo'] ?? 'PRESIDENTE'));
$id    = preg_replace('/[^0-9\-.]/', '', $_GET['id'] ?? '');
if ($id === '') { echo json_encode(['ok' => false, 'error' => 'Falta id']); exit; }

$vacio = function () { echo json_encode(['ok' => true, 'nodos' => []]); exit; };

$punto   = strpos($id, '.');
$esCentro = $punto !== false;                 // pide mesas
$geoId    = $esCentro ? substr($id, 0, $punto) : $id;
$centroPedido = $esCentro ? substr($id, $punto + 1) : null;
if (substr_count($geoId, '-') !== 2) $vacio();

try {
    $idxPart = array_flip(PARTIDOS);
    $blank   = array_fill(0, count(PARTIDOS), 0);

    // Un solo barrido de mesas.csv: nos quedamos con las mesas del
    // corregimiento (o del centro) pedido.
    $grupos = [];   // clave de agrupacion => acumulado
    $mesaDe = [];   // "centro|mesa" => clave de agrupacion
    $nombreMesa = [];
    foreach (leer_csv(DIR_CSV . '/mesas.csv') as $m) {
        if ($m['cargo'] !== $cargo || $m['geo_id'] !== $geoId) continue;
        if ($esCentro && $m['centro_id'] !== $centroPedido) continue;
        $clave = $esCentro ? $m['mesa_id'] : $m['centro_id'];
        if (!isset($grupos[$clave])) {
            $grupos[$clave] = ['el'=>0,'em'=>0,'bl'=>0,'nl'=>0,'cen'=>1,'vec'=>$blank];
        }
        $grupos[$clave]['el'] += (int)$m['electores'];
        $grupos[$clave]['em'] += (int)$m['emitidos'];
        $grupos[$clave]['bl'] += (int)$m['blancos'];
        $grupos[$clave]['nl'] += (int)$m['nulos'];
        $mesaDe[$m['centro_id'] . '|' . $m['mesa_id']] = $clave;
    }
    if (!$grupos) $vacio();

    foreach (leer_csv(DIR_CSV . '/resultados.csv') as $r) {
        if ($r['cargo'] !== $cargo) continue;
        $k = $r['centro_id'] . '|' . $r['mesa_id'];
        if (!isset($mesaDe[$k], $idxPart[$r['partido']])) continue;
        $grupos[$mesaDe[$k]]['vec'][$idxPart[$r['partido']]] += (int)$r['votos'];
    }

    // nombres de los centros (las mesas se nombran por su numero)
    $nombres = [];
    if (!$esCentro) {
        foreach (leer_csv(DIR_CSV . '/centros.csv') as $c) {
            if (isset($grupos[$c['centro_id']])) $nombres[$c['centro_id']] = $c['centro'];
        }
    }

    $nivel = $esCentro ? 5 : 4;
    $nodos = [];
    foreach ($grupos as $clave => $a) {
        $hijoId = $esCentro ? ($id . '#' . $clave) : ($geoId . '.' . $clave);
        $nombre = $esCentro ? ('Mesa ' . $clave) : ($nombres[$clave] ?? ('Centro ' . $clave));
        $nodos[] = [$hijoId, $id, $nombre, $nivel,
                    $a['el'], $a['em'], $a['bl'], $a['nl'],
                    $esCentro ? 0 : 1, array_values($a['vec'])];
    }
    usort($nodos, function ($x, $y) { return $y[4] <=> $x[4]; });

    echo json_encode(['ok'=>true,'cargo'=>$cargo,'id'=>$id,'nivel'=>$nivel,'nodos'=>$nodos],
                     JSON_UNESCAPED_UNICODE);
} catch (Throwable $e) {
    http_response_code(500);
    echo json_encode(['ok'=>false,'error'=>$e->getMessage()]);
}
