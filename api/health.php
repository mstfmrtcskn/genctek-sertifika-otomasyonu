<?php
declare(strict_types=1);

/**
 * Sistem Sağlık Kontrolü Endpoint'i
 * GET /api/health.php (Herkese açık minimal yanıt; ayrıntılar yalnızca yetkili yöneticiye döner)
 */

require_once __DIR__ . '/bootstrap.php';

api_require_method('GET');

try {
    $pdo = Database::getConnection();
    $initialized = Database::isInitialized();
} catch (Throwable) {
    json_response(['success' => false, 'status' => 'degraded'], 503);
}

$response = [
    'success'     => true,
    'status'      => $initialized ? 'ok' : 'uninitialized',
    'timestamp'   => date('c'),
];

if (is_admin_logged_in() && $initialized) {
    $response['admin_details'] = [
        'version'       => APP_VERSION,
        'env'           => APP_ENV,
        'db_driver'     => DB_DRIVER,
        'templates'     => (int) $pdo->query('SELECT COUNT(*) FROM certificate_templates WHERE is_active = 1')->fetchColumn(),
        'events'        => (int) $pdo->query('SELECT COUNT(*) FROM events')->fetchColumn(),
        'generations'   => (int) $pdo->query('SELECT COUNT(*) FROM certificate_generations')->fetchColumn(),
        'downloads'     => (int) $pdo->query('SELECT COUNT(*) FROM download_requests')->fetchColumn(),
    ];
}

json_response($response);
