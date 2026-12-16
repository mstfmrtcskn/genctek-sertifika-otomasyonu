<?php
declare(strict_types=1);

/**
 * Eski /verify.php yolunu güvenli katılımcı akışına yönlendirir.
 * Kişisel bilgi içeren sorgulama parametreleri taşınmaz.
 */

require_once __DIR__ . '/config/config.php';
require_once __DIR__ . '/includes/helpers.php';

enforce_production_https(false);

$token = trim((string) ($_GET['token'] ?? ''));
if ($token !== '' && preg_match('/^[a-f0-9]{64}$/', $token) === 1) {
    header('Location: ' . app_url('download.php?token=' . $token), true, 302);
    exit;
}

header('Location: ' . app_url('index.php'), true, 302);
exit;
