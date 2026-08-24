<?php
/**
 * Atestación de actas en Stamping.io.
 *
 * El JSON que se atesta es CANÓNICO y mínimo a propósito: solo el id, el
 * cargo y las cifras. Nada de nombres ni de contexto -- si mañana se
 * corrige una tilde en el nombre de un centro, el hash cambiaría y la
 * verificación fallaría sobre un dato que no ha cambiado.
 *
 * Las claves van ordenadas y sin espacios: el mismo acta debe producir
 * siempre el mismo hash, en cualquier máquina y en cualquier momento.
 */

function stamping_config(): array {
    $i = @parse_ini_file(__DIR__ . '/../config/stamping.ini', true);
    if (!$i || empty($i['stamping']['token'])) {
        throw new RuntimeException('falta config/stamping.ini');
    }
    return $i['stamping'];
}

/** Cifras del acta, en forma estable y comparable. */
function acta_canonica(array $u, string $cargo, array $grupos): array {
    $d = [
        'blancos'   => (int)($u['blancos'] ?? 0),
        'cargo'     => $cargo,
        'eleccion'  => $u['eleccion'] ?? '',
        'geo_id'    => $u['geo_id'],
        'nulos'     => (int)($u['nulos'] ?? 0),
        'padron'    => (int)($u['padron'] ?? 0),
        'validos'   => (int)($u['validos'] ?? 0),
        'votantes'  => (int)($u['votantes'] ?? 0),
        'votos'     => [],
    ];
    foreach ($grupos as $i => $g) {
        $d['votos'][$g] = (int)($u['vec'][$i] ?? 0);
    }
    ksort($d);
    return $d;
}

function acta_json(array $canon): string {
    return json_encode($canon,
        JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
}

/**
 * Envía una atestación. Devuelve la respuesta del API tal cual.
 *
 * `evidence` es el SHA-256 del JSON canónico -- lo que prueba QUE el dato
 * no ha cambiado -- e `info` el propio JSON en base64, para que cualquiera
 * pueda recomponerlo y comprobar el hash por su cuenta sin depender de
 * nosotros.
 */
function stampear(array $canon, string $externalKey, string $subject): array {
    $cfg  = stamping_config();
    $json = acta_json($canon);

    $cuerpo = json_encode([
        'evidence'     => hash('sha256', $json),
        'async'        => 'true',
        'external_key' => $externalKey,
        'info'         => base64_encode($json),
        'subject'      => $subject,
    ], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);

    $ch = curl_init($cfg['url'] . '/stamp/');
    curl_setopt_array($ch, [
        CURLOPT_POST           => true,
        CURLOPT_POSTFIELDS     => $cuerpo,
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_TIMEOUT        => 45,
        CURLOPT_HTTPHEADER     => [
            'Authorization: Bearer ' . $cfg['token'],
            'Content-Type: application/json',
        ],
    ]);
    $resp = curl_exec($ch);
    $code = curl_getinfo($ch, CURLINFO_HTTP_CODE);
    $err  = curl_error($ch);
    curl_close($ch);

    if ($resp === false) {
        throw new RuntimeException("no se pudo conectar: $err");
    }
    $d = json_decode($resp, true);
    if (!is_array($d)) {
        throw new RuntimeException("respuesta ilegible (HTTP $code): "
            . substr($resp, 0, 200));
    }
    return $d;
}

/** Lee del API el registro de una atestación por su trxid. */
function stamping_leer(string $trxid): array {
    $cfg = stamping_config();
    $ch = curl_init($cfg['url'] . '/stamp/get/?byTrxid=' . urlencode($trxid));
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_TIMEOUT        => 30,
        CURLOPT_HTTPHEADER     => ['Authorization: Bearer ' . $cfg['token']],
    ]);
    $resp = curl_exec($ch);
    curl_close($ch);
    return json_decode($resp, true) ?: ['error' => 'respuesta ilegible'];
}
