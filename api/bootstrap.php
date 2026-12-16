<?php
declare(strict_types=1);

/**
 * T.C. Millî Eğitim Bakanlığı - GençTek Sertifika Otomasyonu
 * API Ortak Başlatıcı (Üretim HTTPS, JSON Yanıt, Hata Yönetimi)
 */

require_once __DIR__ . '/../config/config.php';
require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../includes/helpers.php';
require_once __DIR__ . '/../includes/auth.php';
require_once __DIR__ . '/../includes/rate_limit.php';

enforce_production_https(true);

header('Content-Type: application/json; charset=utf-8');
header('X-Content-Type-Options: nosniff');
header('Cache-Control: no-store, no-cache, must-revalidate');

set_exception_handler(static function (Throwable $e): void {
    $payload = [
        'success' => false,
        'error'   => APP_DEBUG ? $e->getMessage() : 'Sunucu tarafında beklenmeyen bir hata oluştu.',
    ];
    if (APP_DEBUG) {
        $payload['trace_file'] = basename($e->getFile()) . ':' . $e->getLine();
    }
    json_response($payload, 500);
});

function api_require_method(string|array $allowed): void
{
    $methods = is_array($allowed) ? $allowed : [$allowed];
    $current = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');
    if (!in_array($current, $methods, true)) {
        header('Allow: ' . implode(', ', $methods));
        json_response([
            'success' => false,
            'error'   => 'İzin verilmeyen HTTP metodu: ' . $current,
        ], 405);
    }
}

function api_json_input(): array
{
    $raw = file_get_contents('php://input');
    if ($raw === false || trim($raw) === '') {
        return [];
    }

    $decoded = json_decode($raw, true);
    if (!is_array($decoded)) {
        json_response([
            'success' => false,
            'error'   => 'Geçersiz JSON istek gövdesi.',
        ], 400);
    }

    return $decoded;
}
