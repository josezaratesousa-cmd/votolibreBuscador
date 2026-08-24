<?php
/**
 * Qué actas están atestadas, para que la interfaz sepa dónde mostrar la
 * pestaña sin preguntar a Stamping una por una.
 */
declare(strict_types=1);
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: public, max-age=120');

$e = preg_replace('/[^A-Za-z0-9-]/', '', $_GET['eleccion'] ?? 'PA2024');
$f = __DIR__ . '/../data/blockchain/' . strtolower($e) . '.json';
if (!is_file($f)) { exit('{}'); }

// solo el trxid: la evidencia y la fecha se piden al abrir la ventana
$d = json_decode(file_get_contents($f), true) ?: [];
echo json_encode(array_map(fn($x) => $x['trxid'], $d), JSON_UNESCAPED_SLASHES);
