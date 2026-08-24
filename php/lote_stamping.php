<?php
/**
 * Atesta un lote de actas y guarda el trxid de cada una.
 *
 *   php lote_stamping.php PA2024 "participacion>100" 60
 *
 * El índice se guarda por elección en data/blockchain/<eleccion>.json, con
 * el geo_id como clave: es lo que consulta la interfaz para saber si un
 * acta está registrada, sin tener que preguntárselo a Stamping.
 *
 * Reanudable: lo ya atestado se salta. Un lote de miles no se hace de una
 * sentada y hay que poder continuarlo sin duplicar.
 */
require __DIR__ . '/lib_stamping.php';

$eleccion = $argv[1] ?? 'PA2024';
$criterio = $argv[2] ?? '';
$tope     = (int)($argv[3] ?? 25);

$archivo = __DIR__ . '/../data/unidades_' . strtolower(str_replace('_', '', $eleccion)) . '.json';
$cat = json_decode(file_get_contents($archivo), true);
if (!$cat) { fwrite(STDERR, "no se pudo leer $archivo\n"); exit(1); }

$indice = __DIR__ . '/../data/blockchain/' . strtolower($eleccion) . '.json';
$hechas = file_exists($indice) ? json_decode(file_get_contents($indice), true) : [];

/** Qué actas entran en este lote. */
$candidatas = [];
foreach ($cat['unidades'] as $u) {
    if ($u['nivel'] !== 5) continue;
    if (isset($hechas[$u['geo_id']])) continue;
    if ($criterio === 'participacion>100' && ($u['participacion'] ?? 0) <= 100) continue;
    if ($criterio === 'carcel' && ($u['tipo'] ?? '') !== 'carcel') continue;
    $candidatas[] = $u;
}
printf("%s · %d actas por atestar (ya hechas: %d)\n",
       $eleccion, count($candidatas), count($hechas));

$n = 0;
foreach (array_slice($candidatas, 0, $tope) as $u) {
    $canon = acta_canonica($u, $cat['cargo'], $cat['grupos']);
    try {
        $r = stampear($canon, $u['geo_id'],
                      'Acta ' . $u['nombre'] . ' · ' . $cat['cargo'] . ' · Panamá 2024');
    } catch (Throwable $e) {
        fwrite(STDERR, "  fallo en {$u['geo_id']}: {$e->getMessage()}\n");
        continue;
    }
    if (($r['code'] ?? '') !== '200') {
        fwrite(STDERR, "  rechazada {$u['geo_id']}: " . ($r['message'] ?? '?') . "\n");
        continue;
    }
    $hechas[$u['geo_id']] = [
        'trxid'    => $r['trxid'],
        'evidence' => $r['evidence'],
        'fecha'    => date('c'),
    ];
    $n++;
    // se guarda en cada vuelta: si el proceso muere, no se pierde lo hecho
    file_put_contents($indice, json_encode($hechas, JSON_UNESCAPED_UNICODE));
    printf("  %-22s %s\n", $u['nombre'], $r['trxid']);
    usleep(300000);   // sin prisa: es un servicio de terceros
}
echo "atestadas $n · total en el indice: " . count($hechas) . "\n";
