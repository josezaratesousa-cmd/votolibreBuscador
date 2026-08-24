<?php
/**
 * Registro en blockchain de un acta: lo que hay atestado y dónde
 * comprobarlo por fuera.
 *
 * Se consulta a Stamping en cada llamada en vez de guardar una copia: el
 * anclaje en las redes tarda unos minutos, así que un registro recién hecho
 * cambia de "transmitido" a "anclado" y una copia nuestra se quedaría vieja
 * justo en la parte que interesa.
 */
declare(strict_types=1);
header('Content-Type: application/json; charset=utf-8');
require __DIR__ . '/../php/lib_stamping.php';
require __DIR__ . '/../php/lib_ipfs.php';

$trxid = $_GET['trxid'] ?? '';
if (!preg_match('/^[a-f0-9]{16,80}$/i', $trxid)) {
    http_response_code(400);
    exit(json_encode(['ok' => false, 'error' => 'trxid no válido']));
}

try {
    $r = stamping_leer($trxid);
} catch (Throwable $e) {
    http_response_code(502);
    exit(json_encode(['ok' => false, 'error' => 'no se pudo consultar']));
}
if (($r['code'] ?? '') !== '200' || empty($r['result'])) {
    http_response_code(404);
    exit(json_encode(['ok' => false, 'error' => 'sin registro para ese trxid']));
}

$x   = $r['result'];
$net = $x['networks']['mainnet'] ?? [];
$cid = $x['block']['ipfs'] ?? '';

/* El acta se lee del BLOQUE EN IPFS, no del API que la emitio: confirmar
   una atestacion con el mismo servicio que la creo es la misma voz diciendo
   dos veces lo mismo. En IPFS el CID es el hash del contenido y la raiz de
   Merkle del bloque esta anclada en LNET (antes LACChain) y Rollux, asi que
   puede seguir sin pasar por nosotros.

   Mientras el bloque no se cierra -- se cierra a las 1.024 atestaciones --
   el acta todavia no esta en ninguno, y ahi el API hace de respaldo. La
   respuesta dice siempre de donde salio el dato. */
$info = '';
$origen = 'api';
$bloque = null;
if ($cid) {
    $bloque = ipfs_bloque($cid);
    if ($bloque) {
        $a = ipfs_atestacion($bloque, $trxid);
        if ($a && !empty($a['info'])) {
            $info = base64_decode($a['info'], true) ?: '';
            $origen = 'ipfs';
        }
    }
}
if ($info === '') {
    $info = base64_decode($x['integrity']['info'] ?? '', true) ?: '';
}

// La comprobación que da sentido a todo esto: se recalcula el hash del JSON
// recuperado y se compara con la evidencia registrada. Si no cuadra, el dato
// cambió después de atestarlo.
$evidencia = $x['integrity']['evidence'] ?? '';
$coincide  = $info !== '' && hash('sha256', $info) === $evidencia;

$ipfs = $cid;

echo json_encode([
    'ok'        => true,
    'trxid'     => $trxid,
    'evidence'  => $evidencia,
    'subject'   => $x['integrity']['subject'] ?? '',
    'json'      => $info,
    'coincide'  => $coincide,
    'origen'    => $origen,
    'bloque_ipfs' => $bloque ? [
        'cid'         => $cid,
        'id'          => $bloque['block']['id'] ?? null,
        'actas'       => count($bloque['attestations']),
        'merkle_root' => $bloque['block']['merkle_root'] ?? '',
    ] : null,
    'anclado'   => $x['existence']['anchored'] ?? '',
    'timestamp' => $x['existence']['timestamp'] ?? '',
    'estado'    => $x['blockchains']['recipient'] ?? '',
    'bloque'    => $x['blockchains']['number'] ?? '',
    'enlaces'   => array_filter([
        'stamping' => 'https://stamping.io/es/view?' . rawurlencode($trxid),
        'lacchain' => !empty($net['lacchain']) && $net['lacchain'] !== '0x'
            ? 'https://explorer.lacnet.com/tx/' . $net['lacchain'] : null,
        'rollux'   => !empty($net['rollux'])
            ? 'https://explorer.rollux.com/tx/' . $net['rollux'] : null,
        'ipfs'     => $ipfs
            ? 'https://fileserver.mypinata.cloud/ipfs/' . $ipfs : null,
    ]),
    'hashes' => array_filter([
        'lacchain' => $net['lacchain'] ?? null,
        'rollux'   => $net['rollux'] ?? null,
        'ipfs'     => $ipfs ?: null,
    ]),
], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
