<?php
declare(strict_types=1);

/**
 * T.C. Millî Eğitim Bakanlığı - GençTek Sertifika Otomasyonu
 * Özel Şablon Dosyası Yetkili Proxy Uç Noktası
 *
 * Şablonlar herkese açık URL'de durmaz (storage/templates/ doğrudan erişime kapalıdır).
 * Bu uç nokta yalnızca şu iki durumda şablon ikili dosyasını sunar:
 *   1) Oturum açmış yönetici: GET /api/template_file.php?template_id=1
 *   2) Geçerli, süresi dolmamış ve yayımlanmış (published) bir sertifikaya ait
 *      kişisel bilgisiz belirteç: GET /api/template_file.php?token=<64-hex>
 */

require_once __DIR__ . '/../config/config.php';
require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../includes/helpers.php';
require_once __DIR__ . '/../includes/auth.php';

enforce_production_https(true);

if (strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'GET') {
    http_response_code(405);
    exit('Method Not Allowed');
}

$pdo = Database::getConnection();
$storageFilename = null;
$mimeType = 'application/octet-stream';

$token = trim((string) ($_GET['token'] ?? ''));
$templateId = isset($_GET['template_id']) ? (int) $_GET['template_id'] : 0;

if ($token !== '') {
    if (preg_match('/^[a-f0-9]{64}$/', $token) !== 1) {
        http_response_code(400);
        exit('Geçersiz belirteç biçimi.');
    }

    $stmt = $pdo->prepare(
        'SELECT dt.expires_at_ts, e.status AS event_status, e.publish_start_at, e.publish_end_at, t.storage_filename, t.file_mime, t.is_active
         FROM download_tokens dt
         INNER JOIN certificate_generations g ON g.id = dt.generation_id
         INNER JOIN events e ON e.id = g.event_id
         INNER JOIN certificate_templates t ON t.id = g.template_id
         WHERE dt.token_hash = :token_hash
         LIMIT 1'
    );
    $stmt->execute([':token_hash' => hash_opaque_token($token)]);
    $row = $stmt->fetch();

    if (!$row) {
        http_response_code(404);
        exit('Belirteç bulunamadı.');
    }
    if ((int) $row['expires_at_ts'] <= time()) {
        http_response_code(410);
        exit('İndirme bağlantısının süresi dolmuştur.');
    }
    $pub = evaluate_event_publication($row);
    if (!$pub['is_live'] || (int) $row['is_active'] !== 1) {
        http_response_code($pub['http_status'] !== 200 ? $pub['http_status'] : 403);
        exit($pub['message']);
    }

    $storageFilename = (string) ($row['storage_filename'] ?? '');
    $mimeType = (string) ($row['file_mime'] ?? 'application/octet-stream');
} elseif ($templateId > 0) {
    require_admin_auth(true);
    $stmt = $pdo->prepare('SELECT storage_filename, file_mime FROM certificate_templates WHERE id = :id LIMIT 1');
    $stmt->execute([':id' => $templateId]);
    $row = $stmt->fetch();
    if (!$row || empty($row['storage_filename'])) {
        http_response_code(404);
        exit('Şablon dosyası bulunamadı.');
    }
    $storageFilename = (string) $row['storage_filename'];
    $mimeType = (string) ($row['file_mime'] ?? 'application/octet-stream');
} else {
    http_response_code(401);
    exit('Yetkisiz erişim.');
}

// Yol geçişi (path traversal) koruması
$safeName = basename($storageFilename);
if ($safeName === '' || $safeName !== $storageFilename) {
    http_response_code(400);
    exit('Geçersiz dosya referansı.');
}

$absPath = TEMPLATE_STORAGE_DIR . '/' . $safeName;
if (!is_file($absPath) || !is_readable($absPath)) {
    http_response_code(404);
    exit('Şablon dosyası depoda bulunamadı.');
}

$ext = strtolower(pathinfo($safeName, PATHINFO_EXTENSION));
header('Content-Type: ' . $mimeType);
header('Content-Length: ' . (string) filesize($absPath));
header('Content-Disposition: inline; filename="template.' . $ext . '"');
header('Cache-Control: private, no-store, no-cache, must-revalidate');
header('X-Content-Type-Options: nosniff');
readfile($absPath);
exit;
