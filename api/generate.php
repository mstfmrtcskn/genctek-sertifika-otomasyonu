<?php
declare(strict_types=1);

/**
 * T.C. Millî Eğitim Bakanlığı - GençTek Sertifika Otomasyonu
 * Katılımcı Sertifika Üretim API'si (Yalnızca Yayımlanmış Sertifikalar!)
 *
 * Güvenlik ve Veri Minimizasyonu Kuralları:
 * - Yalnızca "published" durumundaki etkinlikler için üretim yapılır ("draft" -> 403, "archived" -> 410).
 * - Katılımcıdan yalnızca ad soyad istenir; e-posta, telefon ve T.C. kimlik numarası kabul edilmez.
 * - Ad soyad hiçbir URL'ye ve teknik günlüğe (audit_logs) yazılmaz.
 * - Üretim isteklerine veritabanı tabanlı hız sınırı uygulanır (HTTP 429).
 * - Eşzamanlı çift üretim istekleri veritabanı UNIQUE(event_id, dedup_key) kısıtıyla önlenir.
 * - Geçersiz veya başarısız isteklerde hiçbir başarı kaydı oluşturulmaz.
 * - Üretim sonunda kişisel bilgi içermeyen, tahmin edilemez ve süreli indirme belirteci döner.
 */

require_once __DIR__ . '/bootstrap.php';
require_once __DIR__ . '/../includes/client_info.php';

api_require_method(['GET', 'POST']);
$pdo = Database::getConnection();

if ($_SERVER['REQUEST_METHOD'] === 'GET') {
    $eventCode = trim((string) ($_GET['e'] ?? ''));

    if ($eventCode !== '') {
        $stmt = $pdo->prepare(
            'SELECT e.id, e.code, e.title, e.category, e.issue_date, e.access_code, e.publish_start_at, e.publish_end_at, e.status,
                    t.orientation, t.file_type, t.layout_json, t.storage_filename, t.is_active AS tpl_active
             FROM events e
             LEFT JOIN certificate_templates t ON t.id = e.template_id
             WHERE e.code = :code
             LIMIT 1'
        );
        $stmt->execute([':code' => $eventCode]);
        $row = $stmt->fetch();

        if (!$row) {
            json_response(['success' => false, 'error' => 'Sertifika bağlantısı bulunamadı.'], 404);
        }
        $pub = evaluate_event_publication($row);
        if (!$pub['is_live']) {
            json_response(['success' => false, 'error' => $pub['message'], 'effective_status' => $pub['effective_status']], $pub['http_status']);
        }
        if (empty($row['storage_filename']) || (int) ($row['tpl_active'] ?? 0) !== 1) {
            json_response(['success' => false, 'error' => 'Sertifika şablonu hazır değil.'], 503);
        }

        $layout = json_decode((string) ($row['layout_json'] ?? '{}'), true);
        json_response([
            'success' => true,
            'event'   => [
                'code'                 => (string) $row['code'],
                'title'                => (string) $row['title'],
                'category'             => (string) ($row['category'] ?? 'Eğitim'),
                'issue_date'           => (string) $row['issue_date'],
                'publish_start_at'     => $row['publish_start_at'] ?? null,
                'publish_end_at'       => $row['publish_end_at'] ?? null,
                'requires_access_code' => !empty($row['access_code']),
                'orientation'          => (string) $row['orientation'],
                'file_type'            => (string) $row['file_type'],
                'layout'               => is_array($layout) ? $layout : [],
            ],
        ]);
    }

    // Yalnızca yayımlanmış VE tarih-saat penceresi şu an aktif olan etkinlikleri listele
    $stmt = $pdo->query(
        "SELECT e.code, e.title, e.category, e.issue_date, e.access_code, e.publish_start_at, e.publish_end_at, e.status,
                t.orientation, t.file_type, t.layout_json
         FROM events e
         INNER JOIN certificate_templates t ON t.id = e.template_id
         WHERE e.status = 'published' AND t.is_active = 1 AND t.storage_filename IS NOT NULL AND t.storage_filename != ''
         ORDER BY e.issue_date DESC, e.id DESC"
    );
    $liveRows = array_values(array_filter(
        $stmt->fetchAll(),
        static fn(array $r): bool => evaluate_event_publication($r)['is_live']
    ));
    $events = array_map(static function (array $row): array {
        $layout = json_decode((string) ($row['layout_json'] ?? '{}'), true);
        return [
            'code'                 => (string) $row['code'],
            'title'                => (string) $row['title'],
            'category'             => (string) ($row['category'] ?? 'Eğitim'),
            'issue_date'           => (string) $row['issue_date'],
            'publish_start_at'     => $row['publish_start_at'] ?? null,
            'publish_end_at'       => $row['publish_end_at'] ?? null,
            'requires_access_code' => !empty($row['access_code']),
            'orientation'          => (string) $row['orientation'],
            'file_type'            => (string) $row['file_type'],
            'layout'               => is_array($layout) ? $layout : [],
        ];
    }, $liveRows);

    json_response(['success' => true, 'events' => $events]);
}

// POST: Sertifika üretimi
$ip = rate_limit_client_ip();
$limit = rate_limit_check($pdo, 'cert_generate_ip', $ip, GENERATE_MAX_REQUESTS, GENERATE_WINDOW_SECONDS);
if (!$limit['allowed']) {
    header('Retry-After: ' . (string) $limit['retry_after']);
    json_response([
        'success'     => false,
        'error'       => 'Çok fazla sertifika üretim isteği gönderildi. Lütfen kısa süre sonra tekrar deneyin.',
        'retry_after' => $limit['retry_after'],
    ], 429);
}

$payload = api_json_input();

// Veri minimizasyonu: e-posta, telefon veya T.C. kimlik numarası gönderilmesini reddet
foreach (['email', 'recipient_email', 'phone', 'telephone', 'tc', 'tckn', 'recipient_tc'] as $forbiddenField) {
    if (isset($payload[$forbiddenField]) && trim((string) $payload[$forbiddenField]) !== '') {
        json_response([
            'success' => false,
            'error'   => 'Bu işlem yalnızca ad soyad bilgisi kabul eder; e-posta, telefon veya T.C. kimlik numarası gönderilmemelidir.',
        ], 400);
    }
}

$eventCode     = trim((string) ($payload['event_code'] ?? ''));
$recipientName = normalize_recipient_name((string) ($payload['recipient_name'] ?? ''));
$clientIdemKey = trim((string) ($payload['idempotency_key'] ?? ''));

if ($eventCode === '') {
    json_response(['success' => false, 'error' => 'Sertifika programı seçilmelidir.'], 400);
}

$nameError = validate_recipient_name($recipientName);
if ($nameError !== null) {
    json_response(['success' => false, 'error' => $nameError], 400);
}

// Etkinlik ve şablon durumunu doğrula (yalnızca published!)
$stmt = $pdo->prepare(
    'SELECT e.id AS event_id, e.code, e.title, e.issue_date, e.access_code, e.publish_start_at, e.publish_end_at, e.status,
            t.id AS template_id, t.orientation, t.file_type, t.storage_filename, t.layout_json, t.is_active AS tpl_active
     FROM events e
     LEFT JOIN certificate_templates t ON t.id = e.template_id
     WHERE e.code = :code
     LIMIT 1'
);
$stmt->execute([':code' => $eventCode]);
$event = $stmt->fetch();

if (!$event) {
    json_response(['success' => false, 'error' => 'Sertifika programı bulunamadı.'], 404);
}
$pub = evaluate_event_publication($event);
if (!$pub['is_live']) {
    json_response(['success' => false, 'error' => $pub['message'], 'effective_status' => $pub['effective_status']], $pub['http_status']);
}
if (!empty($event['access_code'])) {
    $providedCode = trim((string) ($payload['access_code'] ?? ''));
    if ($providedCode === '' || !hash_equals(mb_strtolower((string) $event['access_code'], 'UTF-8'), mb_strtolower($providedCode, 'UTF-8'))) {
        json_response(['success' => false, 'error' => 'Bu etkinlik için geçerli erişim kodunu giriniz.'], 403);
    }
}
if (empty($event['template_id']) || (int) ($event['tpl_active'] ?? 0) !== 1 || empty($event['storage_filename'])) {
    json_response(['success' => false, 'error' => 'Sertifika şablonu eksik veya pasif durumdadır.'], 503);
}

$safeStorageName = basename((string) $event['storage_filename']);
if (!is_file(TEMPLATE_STORAGE_DIR . '/' . $safeStorageName)) {
    json_response(['success' => false, 'error' => 'Şablon dosyası depoda bulunamadı.'], 503);
}

// Çift üretim engelleme anahtarı (Veritabanı UNIQUE(event_id, dedup_key) kısıtıyla atomik koruma)
$eventId = (int) $event['event_id'];
if ($clientIdemKey !== '' && preg_match('/^[A-Za-z0-9\-_]{16,80}$/', $clientIdemKey) === 1) {
    $dedupKey = hash_hmac('sha256', 'idem|' . $eventId . '|' . $clientIdemKey, APP_SECRET_KEY);
} else {
    $timeBucket = (int) floor(time() / 60);
    $dedupKey = hash_hmac(
        'sha256',
        'auto|' . $eventId . '|' . mb_strtolower($recipientName, 'UTF-8') . '|' . $ip . '|' . $timeBucket,
        APP_SECRET_KEY
    );
}

$certPrefix = get_setting($pdo, 'certificate_prefix', 'MEB-GT') ?? 'MEB-GT';
$verPrefix  = get_setting($pdo, 'verification_prefix', 'GT') ?? 'GT';

$generationId     = 0;
$certificateNo    = '';
$verificationCode = '';
$deduplicated     = false;

$clientMeta = collect_generation_client_metadata($payload);

try {
    $pdo->beginTransaction();

    $nextSeq          = (int) $pdo->query('SELECT COALESCE(MAX(id), 0) + 1 FROM certificate_generations')->fetchColumn();
    $certificateNo    = generate_certificate_no($nextSeq, $certPrefix);
    $verificationCode = generate_verification_code($verPrefix);

    $insertGen = $pdo->prepare(
        'INSERT INTO certificate_generations (
            event_id, template_id, dedup_key, certificate_no, verification_code, recipient_name,
            client_ip, user_agent, browser_name, os_name, device_type, client_timezone, client_language,
            geo_city, geo_region, geo_country, geo_lat, geo_lon, location_source, location_summary, status
         ) VALUES (
            :event_id, :template_id, :dedup_key, :cert_no, :ver_code, :recipient_name,
            :client_ip, :user_agent, :browser_name, :os_name, :device_type, :client_timezone, :client_language,
            :geo_city, :geo_region, :geo_country, :geo_lat, :geo_lon, :location_source, :location_summary, :status
         )'
    );
    $insertGen->execute([
        ':event_id'         => $eventId,
        ':template_id'      => (int) $event['template_id'],
        ':dedup_key'        => $dedupKey,
        ':cert_no'          => $certificateNo,
        ':ver_code'         => $verificationCode,
        ':recipient_name'   => $recipientName,
        ':client_ip'        => $clientMeta['client_ip'],
        ':user_agent'       => $clientMeta['user_agent'],
        ':browser_name'     => $clientMeta['browser_name'],
        ':os_name'          => $clientMeta['os_name'],
        ':device_type'      => $clientMeta['device_type'],
        ':client_timezone'  => $clientMeta['client_timezone'],
        ':client_language'  => $clientMeta['client_language'],
        ':geo_city'         => $clientMeta['geo_city'],
        ':geo_region'       => $clientMeta['geo_region'],
        ':geo_country'      => $clientMeta['geo_country'],
        ':geo_lat'          => $clientMeta['geo_lat'],
        ':geo_lon'          => $clientMeta['geo_lon'],
        ':location_source'  => $clientMeta['location_source'],
        ':location_summary' => $clientMeta['location_summary'],
        ':status'           => 'ready',
    ]);
    $generationId = (int) $pdo->lastInsertId();
    $pdo->commit();

    rate_limit_hit($pdo, 'cert_generate_ip', $ip, GENERATE_WINDOW_SECONDS);
    // ÖNEMLİ: Teknik günlüğe ad soyad YAZILMAZ!
    log_audit($pdo, 'certificate_generated', 'certificate_generation', $generationId, ['event_id' => $eventId], null);
} catch (PDOException $e) {
    if ($pdo->inTransaction()) {
        $pdo->rollBack();
    }

    $sqlState = (string) $e->getCode();
    $isConstraintViolation = ($sqlState === '23000' || $sqlState === '23505');
    if (!$isConstraintViolation) {
        throw $e;
    }

    // Eşzamanlı gelen ikinci üretim isteği UNIQUE(event_id, dedup_key) kısıtına takıldı:
    // Yeni kayıt açmadan mevcut üretim kaydını döndür!
    $existingStmt = $pdo->prepare(
        'SELECT id, certificate_no, verification_code, recipient_name
         FROM certificate_generations
         WHERE event_id = :event_id AND dedup_key = :dedup_key
         LIMIT 1'
    );
    $existingStmt->execute([
        ':event_id'  => $eventId,
        ':dedup_key' => $dedupKey,
    ]);
    $existingGen = $existingStmt->fetch();

    if (!$existingGen) {
        throw $e;
    }

    $generationId     = (int) $existingGen['id'];
    $certificateNo    = (string) $existingGen['certificate_no'];
    $verificationCode = (string) $existingGen['verification_code'];
    $recipientName    = (string) $existingGen['recipient_name'];
    $deduplicated     = true;
}

// Kişisel bilgi içermeyen, tahmin edilemez 256-bit ve süreli indirme belirteci üret
$rawToken   = generate_opaque_token();
$expiresTs  = time() + DOWNLOAD_TOKEN_TTL_SECONDS;
$tokenStmt  = $pdo->prepare(
    'INSERT INTO download_tokens (generation_id, token_hash, expires_at_ts)
     VALUES (:gen_id, :token_hash, :expires_ts)'
);
$tokenStmt->execute([
    ':gen_id'     => $generationId,
    ':token_hash' => hash_opaque_token($rawToken),
    ':expires_ts' => $expiresTs,
]);

$layout = json_decode((string) ($event['layout_json'] ?? '{}'), true);

json_response([
    'success'            => true,
    'deduplicated'       => $deduplicated,
    'generation_id'      => $generationId,
    'certificate_no'     => $certificateNo,
    'verification_code'  => $verificationCode,
    'token'              => $rawToken,
    'expires_at_ts'      => $expiresTs,
    'expires_in_seconds' => DOWNLOAD_TOKEN_TTL_SECONDS,
    // Kişisel bilgi (ad soyad vb.) içermeyen süreli bağlantılar:
    'download_page_url'  => app_url('download.php?token=' . $rawToken),
    'template_file_url'  => app_url('api/template_file.php?token=' . $rawToken),
    'event'              => [
        'code'       => (string) $event['code'],
        'title'      => (string) $event['title'],
        'issue_date' => (string) $event['issue_date'],
    ],
    'template'           => [
        'orientation' => (string) $event['orientation'],
        'file_type'   => (string) $event['file_type'],
        'layout'      => is_array($layout) ? $layout : [],
    ],
], $deduplicated ? 200 : 201);
