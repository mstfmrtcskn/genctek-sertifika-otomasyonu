<?php
declare(strict_types=1);

/**
 * T.C. Millî Eğitim Bakanlığı - GençTek Sertifika Otomasyonu
 * Yönetici Oturum Sonlandırma (CSRF Korumalı POST)
 */

require_once __DIR__ . '/../config/config.php';
require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../includes/helpers.php';
require_once __DIR__ . '/../includes/auth.php';

enforce_production_https(false);

if (strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'POST') {
    http_response_code(405);
    header('Allow: POST');
    exit('Oturum sonlandırma işlemi güvenlik nedeniyle yalnızca POST ile yapılabilir.');
}

$csrf = $_POST['csrf_token'] ?? null;
if (!verify_csrf(is_string($csrf) ? $csrf : null)) {
    http_response_code(403);
    exit('Güvenlik doğrulaması (CSRF) başarısız.');
}

$pdo = null;
try {
    $pdo = Database::getConnection();
} catch (Throwable) {
    $pdo = null;
}

logout_admin($pdo);

header('Cache-Control: no-store, no-cache, must-revalidate');
header('Location: ' . app_url('admin/login.php?logged_out=1'), true, 303);
exit;
