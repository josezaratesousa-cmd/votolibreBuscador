<?php
/**
 * Lectura del bloque de atestaciones desde IPFS.
 *
 * La diferencia con preguntarle al API de Stamping no es tecnica sino de
 * a quien hay que creer: el API es la misma fuente que emitio la
 * atestacion, asi que confirmarla con el es la misma voz diciendo dos veces
 * lo mismo. IPFS esta direccionado por CONTENIDO -- el CID es el hash del
 * archivo -- y la raiz de Merkle del bloque esta anclada en LACChain y
 * Rollux. Eso se puede comprobar sin nosotros.
 *
 * El bloque pesa ~900 KB y agrupa 1.024 actas, asi que se guarda en disco:
 * es inmutable por definicion (otro contenido seria otro CID) y bajarlo por
 * cada consulta seria absurdo.
 */
declare(strict_types=1);

const IPFS_GATEWAY = 'https://fileserver.mypinata.cloud/ipfs/';

function ipfs_bloque(string $cid): ?array {
    if (!preg_match('/^[A-Za-z0-9]{40,70}$/', $cid)) return null;

    $cache = __DIR__ . '/../data/ipfs/' . $cid . '.json';
    if (is_file($cache)) {
        return json_decode(file_get_contents($cache), true) ?: null;
    }

    $ch = curl_init(IPFS_GATEWAY . $cid);
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_TIMEOUT        => 60,
        CURLOPT_FOLLOWLOCATION => true,
    ]);
    $cuerpo = curl_exec($ch);
    $codigo = curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);
    if ($cuerpo === false || $codigo !== 200) return null;

    $d = json_decode($cuerpo, true);
    if (!is_array($d) || empty($d['attestations'])) return null;

    @file_put_contents($cache, $cuerpo);
    return $d;
}

/** La atestacion de ese trxid dentro del bloque, o null. */
function ipfs_atestacion(array $bloque, string $trxid): ?array {
    foreach ($bloque['attestations'] as $a) {
        if (($a['trx_id'] ?? '') === $trxid) return $a;
    }
    return null;
}
