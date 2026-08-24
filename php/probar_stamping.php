<?php
require __DIR__ . '/lib_stamping.php';

$cat = json_decode(file_get_contents(__DIR__ . '/../data/unidades_pa2024.json'), true);
$grupos = $cat['grupos'];
$buscada = $argv[1] ?? 'Mesa 3235';

$u = null;
foreach ($cat['unidades'] as $x) {
    if ($x['nivel'] === 5 && $x['nombre'] === $buscada) { $u = $x; break; }
}
if (!$u) { fwrite(STDERR, "no encontrada: $buscada\n"); exit(1); }

$canon = acta_canonica($u, $cat['cargo'], $grupos);
$json  = acta_json($canon);

echo "ACTA: {$u['nombre']} · {$u['contexto']}\n";
echo "JSON canonico (" . strlen($json) . " bytes):\n  $json\n\n";
echo "evidence (sha256): " . hash('sha256', $json) . "\n\n";

$r = stampear($canon, $u['geo_id'], 'Acta de mesa · ' . $cat['cargo'] . ' · Panama 2024');
echo "RESPUESTA:\n";
foreach (['code','message','trxid','evidence','blockhash','timestamp','version'] as $k) {
    if (isset($r[$k])) echo "  " . str_pad($k, 11) . ": " . (is_array($r[$k]) ? json_encode($r[$k]) : $r[$k]) . "\n";
}
if (isset($r['proof'])) echo "  proof      : " . $r['proof']['algorithm'] . " · firma de " . implode(', ', $r['proof']['signedFields']) . "\n";
