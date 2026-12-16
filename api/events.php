<?php
declare(strict_types=1);

/**
 * T.C. Millî Eğitim Bakanlığı - GençTek Sertifika Otomasyonu
 * Yönetici Sertifika Programları / Etkinlikleri API'si (TAMAMI YÖNETİCİ OTURUMU GEREKTİRİR)
 *
 * - Yeni etkinlik varsayılan olarak "draft" (taslak) oluşur.
 * - Yayımlamak ("published") için geçerli dosyası yüklenmiş aktif bir şablon gerekir.
 * - Arşivleme ("archived") katılımcı üretimini ve indirmesini anında kapatır.
 */

require_once __DIR__ . '/bootstrap.php';

api_require_method(['GET', 'POST']);
require_admin_auth(true);

$pdo   = Database::getConnection();
$admin = current_admin();

if ($_SERVER['REQUEST_METHOD'] === 'GET') {
    $stmt = $pdo->query(
        'SELECT
            e.*,
            t.name AS template_name,
            t.file_type AS template_file_type,
            t.storage_filename AS template_storage_filename,
            (SELECT COUNT(*) FROM certificate_generations g WHERE g.event_id = e.id) AS generation_count,
            (SELECT COUNT(*) FROM download_requests dr INNER JOIN certificate_generations g2 ON g2.id = dr.generation_id WHERE g2.event_id = e.id AND dr.format = \'pdf\') AS pdf_downloads,
            (SELECT COUNT(*) FROM download_requests dr INNER JOIN certificate_generations g3 ON g3.id = dr.generation_id WHERE g3.event_id = e.id AND dr.format = \'png\') AS png_downloads
         FROM events e
         LEFT JOIN certificate_templates t ON t.id = e.template_id
         ORDER BY e.id DESC'
    );
    $rows = $stmt->fetchAll();

    $events = array_map(static function (array $row): array {
        $pub = evaluate_event_publication($row);
        return [
            'id'                => (int) $row['id'],
            'code'              => (string) $row['code'],
            'title'             => (string) $row['title'],
            'category'          => (string) ($row['category'] ?? 'Eğitim'),
            'issue_date'        => (string) $row['issue_date'],
            'access_code'       => (string) ($row['access_code'] ?? ''),
            'has_access_code'   => !empty($row['access_code']),
            'publish_start_at'  => $row['publish_start_at'] ?? null,
            'publish_end_at'    => $row['publish_end_at'] ?? null,
            'status'            => (string) $row['status'],
            'effective_status'  => $pub['effective_status'],
            'is_live'           => $pub['is_live'],
            'template_id'       => $row['template_id'] !== null ? (int) $row['template_id'] : null,
            'template_name'     => (string) ($row['template_name'] ?? ''),
            'template_has_file' => !empty($row['template_storage_filename']),
            'participant_url'   => app_url('index.php?e=' . rawurlencode((string) $row['code'])),
            'generation_count'  => (int) ($row['generation_count'] ?? 0),
            'pdf_downloads'     => (int) ($row['pdf_downloads'] ?? 0),
            'png_downloads'     => (int) ($row['png_downloads'] ?? 0),
            'published_at'      => $row['published_at'],
            'archived_at'       => $row['archived_at'],
        ];
    }, $rows);

    json_response(['success' => true, 'events' => $events]);
}

// POST: CSRF zorunlu
$payload = api_json_input();
$csrfToken = $_SERVER['HTTP_X_CSRF_TOKEN'] ?? ($payload['csrf_token'] ?? null);
if (!verify_csrf(is_string($csrfToken) ? $csrfToken : null)) {
    json_response(['success' => false, 'error' => 'CSRF güvenlik doğrulaması başarısız.'], 403);
}

$action = (string) ($payload['action'] ?? 'create');

if ($action === 'create') {
    $title      = trim((string) ($payload['title'] ?? ''));
    $templateId = (int) ($payload['template_id'] ?? 0) ?: null;
    $issueDate  = trim((string) ($payload['issue_date'] ?? date('Y-m-d')));
    $category   = trim((string) ($payload['category'] ?? 'Eğitim'));
    $accessCode = trim((string) ($payload['access_code'] ?? ''));
    $startAt    = normalize_schedule_datetime(isset($payload['publish_start_at']) ? (string) $payload['publish_start_at'] : null);
    $endAt      = normalize_schedule_datetime(isset($payload['publish_end_at']) ? (string) $payload['publish_end_at'] : null);
    $code       = 'GT-' . date('Y') . '-' . strtoupper(bin2hex(random_bytes(4)));

    if ($title === '') {
        json_response(['success' => false, 'error' => 'Sertifika programı başlığı zorunludur.'], 400);
    }
    if ($startAt === false || $endAt === false) {
        json_response(['success' => false, 'error' => 'Geçersiz yayına başlama veya yayından kalkma tarih/saat biçimi.'], 400);
    }
    if ($startAt !== null && $endAt !== null && strtotime($endAt) <= strtotime($startAt)) {
        json_response(['success' => false, 'error' => 'Yayından kalkma tarih ve saati, yayına başlama tarih ve saatinden sonra olmalıdır.'], 400);
    }

    $stmt = $pdo->prepare(
        'INSERT INTO events (template_id, code, title, category, issue_date, access_code, publish_start_at, publish_end_at, status, created_by)
         VALUES (:template_id, :code, :title, :category, :issue_date, :access_code, :start_at, :end_at, :status, :created_by)'
    );
    $stmt->execute([
        ':template_id' => $templateId,
        ':code'        => $code,
        ':title'       => mb_substr($title, 0, 220),
        ':category'    => mb_substr($category !== '' ? $category : 'Eğitim', 0, 80),
        ':issue_date'  => $issueDate,
        ':access_code' => $accessCode !== '' ? mb_substr($accessCode, 0, 64) : null,
        ':start_at'    => $startAt,
        ':end_at'      => $endAt,
        ':status'      => 'draft',
        ':created_by'  => (int) ($admin['id'] ?? 0) ?: null,
    ]);
    $eventId = (int) $pdo->lastInsertId();
    log_audit($pdo, 'event_created', 'event', $eventId, ['status' => 'draft', 'start' => $startAt, 'end' => $endAt], (int) ($admin['id'] ?? 0));

    json_response([
        'success'         => true,
        'message'         => 'Sertifika programı taslak olarak oluşturuldu.',
        'event_id'        => $eventId,
        'code'            => $code,
        'status'          => 'draft',
        'participant_url' => app_url('index.php?e=' . rawurlencode($code)),
    ]);
}

if ($action === 'update') {
    $eventId    = (int) ($payload['id'] ?? 0);
    $title      = trim((string) ($payload['title'] ?? ''));
    $templateId = (int) ($payload['template_id'] ?? 0) ?: null;
    $issueDate  = trim((string) ($payload['issue_date'] ?? date('Y-m-d')));
    $accessCode = trim((string) ($payload['access_code'] ?? ''));
    $startAt    = normalize_schedule_datetime(isset($payload['publish_start_at']) ? (string) $payload['publish_start_at'] : null);
    $endAt      = normalize_schedule_datetime(isset($payload['publish_end_at']) ? (string) $payload['publish_end_at'] : null);

    if ($eventId <= 0) {
        json_response(['success' => false, 'error' => 'Geçersiz etkinlik kimliği.'], 400);
    }
    if ($title === '') {
        json_response(['success' => false, 'error' => 'Sertifika programı başlığı zorunludur.'], 400);
    }
    if ($startAt === false || $endAt === false) {
        json_response(['success' => false, 'error' => 'Geçersiz yayına başlama veya yayından kalkma tarih/saat biçimi.'], 400);
    }
    if ($startAt !== null && $endAt !== null && strtotime($endAt) <= strtotime($startAt)) {
        json_response(['success' => false, 'error' => 'Yayından kalkma tarih ve saati, yayına başlama tarih ve saatinden sonra olmalıdır.'], 400);
    }

    $curStmt = $pdo->prepare('SELECT id, status FROM events WHERE id = :id LIMIT 1');
    $curStmt->execute([':id' => $eventId]);
    $curEvent = $curStmt->fetch();
    if (!$curEvent) {
        json_response(['success' => false, 'error' => 'Etkinlik bulunamadı.'], 404);
    }

    if ((string) $curEvent['status'] === 'published') {
        $tplStmt = $pdo->prepare('SELECT id, storage_filename, is_active FROM certificate_templates WHERE id = :tid LIMIT 1');
        $tplStmt->execute([':tid' => (int) ($templateId ?? 0)]);
        $tplRow = $tplStmt->fetch();
        if (!$tplRow || (int) $tplRow['is_active'] !== 1 || empty($tplRow['storage_filename'])) {
            json_response(['success' => false, 'error' => 'Yayındaki etkinlik için geçerli ve dosyası yüklü bir şablon seçilmelidir.'], 400);
        }
    }

    $nowExpr = DB_DRIVER === 'mysql' ? 'NOW()' : "datetime('now','localtime')";
    $upd = $pdo->prepare(
        "UPDATE events
         SET title = :title,
             template_id = :template_id,
             issue_date = :issue_date,
             access_code = :access_code,
             publish_start_at = :start_at,
             publish_end_at = :end_at,
             updated_at = {$nowExpr}
         WHERE id = :id"
    );
    $upd->execute([
        ':title'       => mb_substr($title, 0, 220),
        ':template_id' => $templateId,
        ':issue_date'  => $issueDate !== '' ? $issueDate : date('Y-m-d'),
        ':access_code' => $accessCode !== '' ? mb_substr($accessCode, 0, 64) : null,
        ':start_at'    => $startAt,
        ':end_at'      => $endAt,
        ':id'          => $eventId,
    ]);
    log_audit($pdo, 'event_updated', 'event', $eventId, ['start' => $startAt, 'end' => $endAt], (int) ($admin['id'] ?? 0));

    json_response([
        'success'  => true,
        'message'  => 'Etkinlik bilgileri güncellendi.',
        'event_id' => $eventId,
    ]);
}

if ($action === 'update_schedule') {
    $eventId = (int) ($payload['id'] ?? 0);
    $startAt = normalize_schedule_datetime(isset($payload['publish_start_at']) ? (string) $payload['publish_start_at'] : null);
    $endAt   = normalize_schedule_datetime(isset($payload['publish_end_at']) ? (string) $payload['publish_end_at'] : null);

    if ($eventId <= 0) {
        json_response(['success' => false, 'error' => 'Geçersiz etkinlik kimliği.'], 400);
    }
    if ($startAt === false || $endAt === false) {
        json_response(['success' => false, 'error' => 'Geçersiz tarih veya saat biçimi.'], 400);
    }
    if ($startAt !== null && $endAt !== null && strtotime($endAt) <= strtotime($startAt)) {
        json_response(['success' => false, 'error' => 'Yayından kalkma tarih ve saati, yayına başlama tarih ve saatinden sonra olmalıdır.'], 400);
    }

    $nowExpr = DB_DRIVER === 'mysql' ? 'NOW()' : "datetime('now','localtime')";
    $stmt = $pdo->prepare("UPDATE events SET publish_start_at = :start_at, publish_end_at = :end_at, updated_at = {$nowExpr} WHERE id = :id");
    $stmt->execute([
        ':start_at' => $startAt,
        ':end_at'   => $endAt,
        ':id'       => $eventId,
    ]);
    log_audit($pdo, 'event_schedule_updated', 'event', $eventId, ['start' => $startAt, 'end' => $endAt], (int) ($admin['id'] ?? 0));

    json_response([
        'success'          => true,
        'message'          => 'Yayın tarih ve saat aralığı güncellendi.',
        'publish_start_at' => $startAt,
        'publish_end_at'   => $endAt,
    ]);
}

if ($action === 'set_status') {
    $eventId   = (int) ($payload['id'] ?? 0);
    $newStatus = (string) ($payload['status'] ?? '');

    if ($eventId <= 0 || !in_array($newStatus, ['draft', 'published', 'archived'], true)) {
        json_response(['success' => false, 'error' => 'Geçersiz etkinlik kimliği veya durum değeri.'], 400);
    }

    $stmt = $pdo->prepare(
        'SELECT e.id, e.template_id, t.storage_filename, t.is_active
         FROM events e
         LEFT JOIN certificate_templates t ON t.id = e.template_id
         WHERE e.id = :id LIMIT 1'
    );
    $stmt->execute([':id' => $eventId]);
    $event = $stmt->fetch();
    if (!$event) {
        json_response(['success' => false, 'error' => 'Etkinlik bulunamadı.'], 404);
    }

    if ($newStatus === 'published') {
        if (empty($event['template_id']) || (int) ($event['is_active'] ?? 0) !== 1 || empty($event['storage_filename'])) {
            json_response([
                'success' => false,
                'error'   => 'Yayımlama için etkinliğe geçerli bir PDF veya görsel şablon dosyası atanmış olmalıdır.',
            ], 400);
        }
    }

    $nowExpr = DB_DRIVER === 'mysql' ? 'NOW()' : "datetime('now','localtime')";
    if ($newStatus === 'published') {
        $sql = "UPDATE events SET status = :st, published_at = {$nowExpr}, updated_at = {$nowExpr} WHERE id = :id";
    } elseif ($newStatus === 'archived') {
        $sql = "UPDATE events SET status = :st, archived_at = {$nowExpr}, updated_at = {$nowExpr} WHERE id = :id";
    } else {
        $sql = "UPDATE events SET status = :st, updated_at = {$nowExpr} WHERE id = :id";
    }

    $upd = $pdo->prepare($sql);
    $upd->execute([':st' => $newStatus, ':id' => $eventId]);
    log_audit($pdo, 'event_status_changed', 'event', $eventId, ['status' => $newStatus], (int) ($admin['id'] ?? 0));

    json_response([
        'success' => true,
        'message' => match ($newStatus) {
            'published' => 'Sertifika programı yayımlandı.',
            'archived'  => 'Sertifika programı arşivlendi.',
            default     => 'Sertifika programı taslak durumuna alındı.',
        },
        'status'  => $newStatus,
    ]);
}

json_response(['success' => false, 'error' => 'Bilinmeyen işlem.'], 400);
