<?php
/**
 * Acciones que no provocan una búsqueda: abrir la ayuda, agregar, graficar.
 *
 * Pulsar "info" dice que alguien no supo qué preguntar, y si después
 * reformula, que la ayuda le hizo falta. Sin registrarlo, ese recorrido es
 * invisible y solo se ve una búsqueda floja seguida de otra.
 */
declare(strict_types=1);
header('Content-Type: application/json; charset=utf-8');

$ini = @parse_ini_file(__DIR__ . '/../config/argos.ini');
if (!$ini || empty($ini['url'])) { exit('{"ok":false}'); }

$e = json_decode(file_get_contents('php://input'), true) ?: [];
$ch = curl_init(rtrim($ini['url'], '/') . '/api/unidades/evento');
curl_setopt_array($ch, [
    CURLOPT_POST           => true,
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_TIMEOUT        => 6,        // nunca debe hacer esperar al usuario
    CURLOPT_HTTPHEADER     => ['Content-Type: application/json',
                               'X-VL-KEY: ' . $ini['key']],
    CURLOPT_POSTFIELDS     => json_encode([
        'tipo'    => $e['tipo'] ?? '',
        'sesion'  => $e['sesion'] ?? null,
        'detalle' => $e['detalle'] ?? null,
    ]),
]);
curl_exec($ch);
curl_close($ch);
echo '{"ok":true}';
