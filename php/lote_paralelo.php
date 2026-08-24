<?php
/**
 * Atestacion masiva en paralelo.
 *
 *   php lote_paralelo.php PA2024 [concurrencia]
 *
 * El envio ya es asincrono en Stamping, asi que la espera es casi toda
 * latencia de red: de una en una, 22.000 actas son horas de esperar
 * respuestas. Con curl_multi van N a la vez y baja a minutos.
 *
 * Reanudable: lo ya atestado se salta y el indice se guarda cada tanda, asi
 * que un corte no cuesta mas de una tanda.
 */
require __DIR__ . '/lib_stamping.php';

$eleccion = $argv[1] ?? 'PA2024';
$paralelo = max(1, min(40, (int)($argv[2] ?? 20)));
$cfg = stamping_config();

$archivo = __DIR__ . '/../data/unidades_' . strtolower(str_replace('_', '', $eleccion)) . '.json';
$cat = json_decode(file_get_contents($archivo), true);
if (!$cat) { fwrite(STDERR, "no se pudo leer $archivo\n"); exit(1); }

$indice = __DIR__ . '/../data/blockchain/' . strtolower($eleccion) . '.json';
$hechas = is_file($indice) ? json_decode(file_get_contents($indice), true) : [];

$pendientes = [];
foreach ($cat['unidades'] as $u) {
    if ($u['nivel'] === 5 && !isset($hechas[$u['geo_id']])) $pendientes[] = $u;
}
$total = count($pendientes);
printf("%s · %d por atestar · %d ya hechas · %d en paralelo\n",
       $eleccion, $total, count($hechas), $paralelo);
if (!$total) exit(0);

$t0 = microtime(true);
$ok = $err = 0;

foreach (array_chunk($pendientes, $paralelo) as $tanda) {
    $multi = curl_multi_init();
    $mapa = [];
    foreach ($tanda as $u) {
        $canon = acta_canonica($u, $cat['cargo'], $cat['grupos']);
        $json  = acta_json($canon);
        $ch = curl_init($cfg['url'] . '/stamp/');
        curl_setopt_array($ch, [
            CURLOPT_POST           => true,
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_TIMEOUT        => 90,
            CURLOPT_HTTPHEADER     => [
                'Authorization: Bearer ' . $cfg['token'],
                'Content-Type: application/json',
            ],
            CURLOPT_POSTFIELDS => json_encode([
                'evidence'     => hash('sha256', $json),
                'async'        => 'true',
                'external_key' => $u['geo_id'],
                'info'         => base64_encode($json),
                'subject'      => 'Acta ' . $u['nombre'] . ' · ' . $cat['cargo'] . ' · Panama 2024',
            ], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES),
        ]);
        curl_multi_add_handle($multi, $ch);
        $mapa[(int)$ch] = $u;
    }

    do {
        $estado = curl_multi_exec($multi, $activas);
        if ($activas) curl_multi_select($multi, 1.0);
    } while ($activas && $estado === CURLM_OK);

    while ($info = curl_multi_info_read($multi)) {
        $ch = $info['handle'];
        $u  = $mapa[(int)$ch] ?? null;
        $r  = json_decode(curl_multi_getcontent($ch), true);
        if ($u && is_array($r) && ($r['code'] ?? '') === '200' && !empty($r['trxid'])) {
            $hechas[$u['geo_id']] = [
                'trxid'    => $r['trxid'],
                'evidence' => $r['evidence'] ?? '',
                'fecha'    => date('c'),
            ];
            $ok++;
        } else {
            $err++;
        }
        curl_multi_remove_handle($multi, $ch);
        curl_close($ch);
    }
    curl_multi_close($multi);

    file_put_contents($indice, json_encode($hechas, JSON_UNESCAPED_UNICODE));

    $hechos = $ok + $err;
    $seg = max(.1, microtime(true) - $t0);
    printf("  %5d/%d · %.1f actas/s · quedan ~%.0f min · fallos %d\n",
           $hechos, $total, $hechos / $seg,
           ($total - $hechos) / max(.1, $hechos / $seg) / 60, $err);
}
printf("LISTO %s · %d atestadas · %d fallos · %.1f min · indice %d\n",
       $eleccion, $ok, $err, (microtime(true) - $t0) / 60, count($hechas));
