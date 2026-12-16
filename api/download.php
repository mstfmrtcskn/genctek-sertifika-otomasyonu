<?php
declare(strict_types=1);

/**
 * T.C. Millî Eğitim Bakanlığı - GençTek Sertifika Otomasyonu
 * Kişisel Bilgisiz, Süreli İndirme Belirteci Doğrulama ve İndirme Kaydı API'si
 *
 * GET  /api/download.php?token=<64-hex>  -> Belirteci doğrular (süre, yayımlanma durumu) ve önizleme verisini döndürür
 * POST /api/download.php                 -> { token, format: "pdf" | "png" } -> Belirteci doğrular ve 1 indirme isteği kaydı açar
 *
 * ÖNEMLİ:
 * - Süresi dolmuş, geçersiz, taslak veya arşivlenmiş belirteçlerde HTTP 4xx/410 döner ve
 *   download_requests tablosuna HİÇBİR başarı kaydı eklenmez.
 * - PDF ve PNG indirmeleri ayrı ayrı kaydedilir (1 üretim + 2 indirme isteği = 1 generation + 2 download_requests).
 */

require_once __DIR__ . '/bootstrap.php';

api_require_method(['GET', 'POST']);
$pdo = Database::getConnection();

function resolve_download_token(PDO $pdo, string $rawToken): array
{
    if ($rawToken === '' || preg_match('/^[a-f0-9]{64}$/', $rawToken) !== 1) {
        json_response(['success' => false, 'error' => 'Geçersiz indirme belirteci.'], 400);
    }

    $stmt = $pdo->prepare(
        'SELECT
            dt.id AS token_id,
            dt.expires_at_ts,
            g.id AS generation_id,
            g.certificate_no,
            g.verification_code,
            g.recipient_name,
            g.created_at AS generated_at,
            e.id AS event_id,
            e.code AS event_code,
            e.title AS event_title,
            e.issue_date AS event_issue_date,
            e.publish_start_at,
            e.publish_end_at,
            e.status AS event_status,
            t.orientation,
            t.file_type,
            t.storage_filename,
            t.layout_json,
            t.is_active AS tpl_active
         FROM download_tokens dt
         INNER JOIN certificate_generations g ON g.id = dt.generation_id
         INNER JOIN events e ON e.id = g.event_id
         INNER JOIN certificate_templates t ON t.id = g.template_id
         WHERE dt.token_hash = :token_hash
         LIMIT 1'
    );
    $stmt->execute([':token_hash' => hash_opaque_token($rawToken)]);
    $row = $stmt->fetch();

    if (!$row) {
        json_response(['success' => false, 'error' => 'İndirme bağlantısı bulunamadı veya geçersiz.'], 404);
    }
    if ((int) $row['expires_at_ts'] <= time()) {
        json_response(['success' => false, 'error' => 'İndirme bağlantısının süresi dolmuştur. Lütfen yeni bir bağlantı oluşturun.'], 410);
    }
    $pub = evaluate_event_publication($row);
    if (!$pub['is_live']) {
        json_response(['success' => false, 'error' => $pub['message'], 'effective_status' => $pub['effective_status']], $pub['http_status']);
    }
    if ((int) ($row['tpl_active'] ?? 0) !== 1 || empty($row['storage_filename'])) {
        json_response(['success' => false, 'error' => 'Sertifika şablonu erişilebilir değil.'], 503);
    }

    return $row;
}

if ($_SERVER['REQUEST_METHOD'] === 'GET') {
    $token = trim((string) ($_GET['token'] ?? ''));
    $row = resolve_download_token($pdo, $token);
    $layout = json_decode((string) ($row['layout_json'] ?? '{}'), true);

    json_response([
        'success'           => true,
        'generation_id'     => (int) $row['generation_id'],
        'certificate_no'    => (string) $row['certificate_no'],
        'verification_code' => (string) $row['verification_code'],
        'recipient_name'    => (string) $row['recipient_name'],
        'expires_at_ts'     => (int) $row['expires_at_ts'],
        'template_file_url' => app_url('api/template_file.php?token=' . $token),
        'event'             => [
            'code'       => (string) $row['event_code'],
            'title'      => (string) $row['event_title'],
            'issue_date' => (string) $row['event_issue_date'],
        ],
        'template'          => [
            'orientation' => (string) $row['orientation'],
            'file_type'   => (string) $row['file_type'],
            'layout'      => is_array($layout) ? $layout : [],
        ],
    ]);
}

// POST: İndirme isteğini doğrula ve download_requests tablosuna kaydet
$payload = api_json_input();
$token   = trim((string) ($payload['token'] ?? ''));
$format  = strtolower(trim((string) ($payload['format'] ?? '')));

if (!in_array($format, ['pdf', 'png'], true)) {
    json_response(['success' => false, 'error' => 'Geçersiz çıktı formatı (yalnızca pdf veya png).'], 400);
}

$row = resolve_download_token($pdo, $token);

$insertDl = $pdo->prepare(
    'INSERT INTO download_requests (generation_id, token_id, format)
     VALUES (:gen_id, :token_id, :format)'
);
$insertDl->execute([
    ':gen_id'   => (int) $row['generation_id'],
    ':token_id' => (int) $row['token_id'],
    ':format'   => $format,
]);
$downloadRequestId = (int) $pdo->lastInsertId();

// Teknik günlüğe ad soyad YAZILMAZ!
log_audit($pdo, 'certificate_downloaded', 'download_request', $downloadRequestId, [
    'generation_id' => (int) $row['generation_id'],
    'format'        => $format,
], null);

$layout = json_decode((string) ($row['layout_json'] ?? '{}'), true);

json_response([
    'success'             => true,
    'download_request_id' => $downloadRequestId,
    'format'              => $format,
    'generation_id'       => (int) $row['generation_id'],
    'certificate_no'      => (string) $row['certificate_no'],
    'verification_code'   => (string) $row['verification_code'],
    'recipient_name'      => (string) $row['recipient_name'],
    'expires_at_ts'       => (int) $row['expires_at_ts'],
    'template_file_url'   => app_url('api/template_file.php?token=' . $token),
    'event'               => [
        'code'       => (string) $row['event_code'],
        'title'      => (string) $row['event_title'],
        'issue_date' => (string) $row['event_issue_date'],
    ],
    'template'            => [
        'orientation' => (string) $row['orientation'],
        'file_type'   => (string) $row['file_type'],
        'layout'      => is_array($layout) ? $layout : [],
    ],
]);
