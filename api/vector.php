<?php
/**
 * Texto indexado y vector de una unidad. Reenvia a Argos sin exponer la
 * clave, igual que api/buscar.php.
 */
declare(strict_types=1);
header('Content-Type: application/json; charset=utf-8');

$ini = @parse_ini_file(__DIR__ . '/../config/argos.ini');
if (!$ini || empty($ini['url']) || empty($ini['key'])) {
    http_response_code(500);
    exit('{"ok":false,"error":"sin configuracion"}');
}

$q = http_build_query([
    'geo_id'   => $_GET['geo_id'] ?? '',
    'eleccion' => $_GET['eleccion'] ?? 'PA2024',
]);
$ch = curl_init(rtrim($ini['url'], '/') . '/api/unidades/vector?' . $q);
curl_setopt_array($ch, [
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_TIMEOUT        => 30,
    CURLOPT_HTTPHEADER     => ['X-VL-KEY: ' . $ini['key']],
]);
$r = curl_exec($ch);
$c = curl_getinfo($ch, CURLINFO_HTTP_CODE) ?: 502;
curl_close($ch);

http_response_code($r === false ? 502 : $c);
echo $r === false ? '{"ok":false,"error":"sin respuesta"}' : $r;
