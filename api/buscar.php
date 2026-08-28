<?php
/**
 * Proxy hacia el buscador semántico de Argos.
 *
 * POR QUÉ UN PROXY Y NO LLAMAR DIRECTO DESDE EL NAVEGADOR:
 *  - la API key de Argos no puede viajar al cliente
 *  - Argos solo acepta conexiones desde la IP de este servidor
 *  - así el navegador habla siempre con su propio origen (sin CORS)
 *
 * POST {q, limite?, ambito?, accion?}  →  respuesta de Argos tal cual
 */
header('Content-Type: application/json; charset=utf-8');

$ARGOS = getenv('VL_ARGOS_URL') ?: 'http://204.168.245.149:8000';
$CLAVE = getenv('VL_ARGOS_KEY') ?: '';
if ($CLAVE === '') {
    $ini = @parse_ini_file(__DIR__ . '/../config/argos.ini');
    $ARGOS = $ini['url'] ?? $ARGOS;
    $CLAVE = $ini['key'] ?? '';
}
if ($CLAVE === '') {
    http_response_code(500);
    echo json_encode(['ok' => false, 'error' => 'Buscador sin configurar']);
    exit;
}

$cuerpo = json_decode(file_get_contents('php://input'), true) ?: [];
$q = trim((string)($cuerpo['q'] ?? ''));
if ($q === '') {
    http_response_code(400);
    echo json_encode(['ok' => false, 'error' => 'Consulta vacía']);
    exit;
}

$carga = ['q' => $q, 'eleccion' => 'PA2024',
          'limite' => min(200, max(1, (int)($cuerpo['limite'] ?? 12)))];
foreach (['ambito', 'accion', 'filtro', 'eleccion', 'agrupar', 'decimales', 'nivel', 'sesion', 'desde', 'pais_o_provincia'] as $opt) {
    if (!empty($cuerpo[$opt])) $carga[$opt] = (string)$cuerpo[$opt];
}
// acepta_riesgo es booleano: !empty() descarta `false` como si no se
// hubiera mandado, y aqui false es un valor valido y distinto de "aun no
// respondido". Se reenvia aparte, comprobando que la clave EXISTA.
if (array_key_exists('acepta_riesgo', $cuerpo)) {
    $carga['acepta_riesgo'] = (bool)$cuerpo['acepta_riesgo'];
}

$ch = curl_init($ARGOS . '/api/unidades/preguntar');
curl_setopt_array($ch, [
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_POST           => true,
    CURLOPT_POSTFIELDS     => json_encode($carga, JSON_UNESCAPED_UNICODE),
    CURLOPT_HTTPHEADER     => ['Content-Type: application/json', 'X-VL-KEY: ' . $CLAVE],
    CURLOPT_TIMEOUT        => 30,
    CURLOPT_CONNECTTIMEOUT => 6,
]);
$r    = curl_exec($ch);
$code = curl_getinfo($ch, CURLINFO_HTTP_CODE);
$err  = curl_error($ch);
curl_close($ch);

if ($r === false || $code === 0) {
    http_response_code(503);
    echo json_encode(['ok' => false, 'error' => 'El buscador no responde',
                      'detalle' => $err]);
    exit;
}
http_response_code($code === 200 ? 200 : $code);
echo $r;
