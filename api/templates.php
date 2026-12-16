<?php
declare(strict_types=1);

/**
 * T.C. Millî Eğitim Bakanlığı - GençTek Sertifika Otomasyonu
 * Yönetici Sertifika Şablonları API'si (TAMAMI YÖNETİCİ OTURUMU GEREKTİRİR)
 *
 * - Dosya uzantısı, MIME, magic bytes, boyut, PDF sayfa sayısı (=1) ve görsel
 *   ölçü sınırları sunucu tarafında doğrulanır.
 * - Şablonlar herkese kapalı storage/templates/ deposunda tahmin edilemez adlarla tutulur.
 */

require_once __DIR__ . '/bootstrap.php';
require_once __DIR__ . '/../includes/upload_validator.php';

api_require_method(['GET', 'POST']);
require_admin_auth(true);

$pdo   = Database::getConnection();
$admin = current_admin();

function format_admin_template_row(array $row): array
{
    $id = (int) $row['id'];
    $hasFile = !empty($row['storage_filename']);
    $layout = json_decode((string) ($row['layout_json'] ?? '{}'), true);
    if (!is_array($layout)) {
        $layout = [];
    }

    return [
        'id'                 => $id,
        'name'               => (string) $row['name'],
        'description'        => (string) ($row['description'] ?? ''),
        'orientation'        => (string) $row['orientation'],
        'file_type'          => (string) ($row['file_type'] ?? 'none'),
        'width_mm'           => (float) $row['width_mm'],
        'height_mm'          => (float) $row['height_mm'],
        'dpi'                => (int) $row['dpi'],
        'has_file'           => $hasFile,
        'preview_file_url'   => $hasFile ? app_url('api/template_file.php?template_id=' . $id) : null,
        'file_size_bytes'    => $row['file_size_bytes'] !== null ? (int) $row['file_size_bytes'] : null,
        'pdf_page_count'     => $row['pdf_page_count'] !== null ? (int) $row['pdf_page_count'] : null,
        'original_width_px'  => $row['original_width_px'] !== null ? (int) $row['original_width_px'] : null,
        'original_height_px' => $row['original_height_px'] !== null ? (int) $row['original_height_px'] : null,
        'layout'             => $layout,
        'is_default'         => (int) $row['is_default'] === 1,
        'is_active'          => (int) $row['is_active'] === 1,
        'updated_at'         => (string) ($row['updated_at'] ?? ''),
    ];
}

if ($_SERVER['REQUEST_METHOD'] === 'GET') {
    $id = isset($_GET['id']) ? (int) $_GET['id'] : 0;
    if ($id > 0) {
        $stmt = $pdo->prepare('SELECT * FROM certificate_templates WHERE id = :id LIMIT 1');
        $stmt->execute([':id' => $id]);
        $row = $stmt->fetch();
        if (!$row) {
            json_response(['success' => false, 'error' => 'Şablon bulunamadı.'], 404);
        }
        json_response(['success' => true, 'template' => format_admin_template_row($row)]);
    }

    $stmt = $pdo->query('SELECT * FROM certificate_templates WHERE is_active = 1 ORDER BY is_default DESC, id ASC');
    $templates = array_map('format_admin_template_row', $stmt->fetchAll());
    json_response(['success' => true, 'templates' => $templates]);
}

// POST: CSRF kontrolü zorunlu
$contentType = (string) ($_SERVER['CONTENT_TYPE'] ?? '');
$isMultipart = str_contains(strtolower($contentType), 'multipart/form-data');
$payload = $isMultipart ? $_POST : api_json_input();

$csrfToken = $_SERVER['HTTP_X_CSRF_TOKEN'] ?? ($payload['csrf_token'] ?? null);
if (!verify_csrf(is_string($csrfToken) ? $csrfToken : null)) {
    json_response(['success' => false, 'error' => 'CSRF güvenlik doğrulaması başarısız.'], 403);
}

$action = (string) ($payload['action'] ?? 'save');

if ($action === 'delete') {
    $id = (int) ($payload['id'] ?? 0);
    if ($id <= 0) {
        json_response(['success' => false, 'error' => 'Geçersiz şablon kimliği.'], 400);
    }

    $stmt = $pdo->prepare('SELECT id, storage_filename FROM certificate_templates WHERE id = :id LIMIT 1');
    $stmt->execute([':id' => $id]);
    $tpl = $stmt->fetch();
    if (!$tpl) {
        json_response(['success' => false, 'error' => 'Şablon bulunamadı.'], 404);
    }

    $usedCountStmt = $pdo->prepare('SELECT COUNT(*) FROM certificate_generations WHERE template_id = :id');
    $usedCountStmt->execute([':id' => $id]);
    $usedInHistory = (int) $usedCountStmt->fetchColumn() > 0;

    if ($usedInHistory) {
        // Geçmiş üretim kayıtları bozulmasın diye yumuşak kaldırma (pasifleştirme)
        $upd = $pdo->prepare('UPDATE certificate_templates SET is_active = 0, is_default = 0 WHERE id = :id');
        $upd->execute([':id' => $id]);
        log_audit($pdo, 'template_deactivated', 'certificate_template', $id, ['soft_delete' => true], (int) ($admin['id'] ?? 0));
        json_response(['success' => true, 'message' => 'Şablon kaldırıldı (geçmiş sertifika kayıtları korundu).']);
    }

    // Hiç üretim kaydında kullanılmadıysa tamamen sil ve özel depodaki dosyayı temizle
    $del = $pdo->prepare('DELETE FROM certificate_templates WHERE id = :id');
    $del->execute([':id' => $id]);

    $storageName = (string) ($tpl['storage_filename'] ?? '');
    if ($storageName !== '' && basename($storageName) === $storageName) {
        $abs = TEMPLATE_STORAGE_DIR . '/' . $storageName;
        if (is_file($abs)) {
            @unlink($abs);
        }
    }

    log_audit($pdo, 'template_deleted', 'certificate_template', $id, ['hard_delete' => true], (int) ($admin['id'] ?? 0));
    json_response(['success' => true, 'message' => 'Tasarım şablonu kalıcı olarak kaldırıldı.']);
}

$id          = (int) ($payload['id'] ?? 0);
$name        = trim((string) ($payload['name'] ?? ''));
$description = trim((string) ($payload['description'] ?? ''));
$orientation = ((string) ($payload['orientation'] ?? 'landscape')) === 'portrait' ? 'portrait' : 'landscape';
$widthMm     = $orientation === 'portrait' ? 210.0 : 297.0;
$heightMm    = $orientation === 'portrait' ? 297.0 : 210.0;
$isDefault   = !empty($payload['is_default']) ? 1 : 0;

if ($name === '') {
    json_response(['success' => false, 'error' => 'Şablon adı zorunludur.'], 400);
}

$rawLayout = $payload['layout_json'] ?? ($payload['layout'] ?? null);
if (is_array($rawLayout)) {
    $layoutJson = json_encode($rawLayout, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
} elseif (is_string($rawLayout) && json_decode($rawLayout, true) !== null) {
    $layoutJson = $rawLayout;
} else {
    json_response(['success' => false, 'error' => 'Geçersiz yerleşim JSON verisi.'], 400);
}

$existing = null;
if ($id > 0) {
    $stmt = $pdo->prepare('SELECT * FROM certificate_templates WHERE id = :id LIMIT 1');
    $stmt->execute([':id' => $id]);
    $existing = $stmt->fetch() ?: null;
}

$fileType        = $existing ? (string) ($existing['file_type'] ?? 'none') : 'none';
$storageFilename = $existing ? $existing['storage_filename'] : null;
$fileMime        = $existing ? $existing['file_mime'] : null;
$fileSizeBytes   = $existing ? $existing['file_size_bytes'] : null;
$pdfPageCount    = $existing ? $existing['pdf_page_count'] : null;
$origWidthPx     = $existing ? $existing['original_width_px'] : null;
$origHeightPx    = $existing ? $existing['original_height_px'] : null;

// Yeni şablon dosyası yüklendiyse sunucu tarafı sıkı doğrulamadan geçir
if (!empty($_FILES['template_file']) && ($_FILES['template_file']['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_NO_FILE) {
    $check = validate_uploaded_template_file($_FILES['template_file'], true);
    if (!$check['valid']) {
        log_audit($pdo, 'template_upload_rejected', 'certificate_template', $id > 0 ? $id : null, ['reason' => $check['error'] ?? 'invalid'], (int) ($admin['id'] ?? 0));
        json_response(['success' => false, 'error' => $check['error'] ?? 'Geçersiz şablon dosyası.'], 400);
    }

    $newStorageName = store_validated_template_file((string) $_FILES['template_file']['tmp_name'], (string) $check['canonical_ext'], true);

    // Eski dosya varsa güvenli biçimde temizle (aynı şablon güncelleniyorsa)
    if (!empty($storageFilename) && basename((string) $storageFilename) === $storageFilename) {
        $oldAbs = TEMPLATE_STORAGE_DIR . '/' . $storageFilename;
        if (is_file($oldAbs)) {
            @unlink($oldAbs);
        }
    }

    $fileType        = (string) $check['file_type'];
    $storageFilename = $newStorageName;
    $fileMime        = (string) $check['mime'];
    $fileSizeBytes   = (int) $check['size_bytes'];
    $pdfPageCount    = $check['pdf_page_count'];
    $origWidthPx     = $check['width_px'];
    $origHeightPx    = $check['height_px'];
}

if ($isDefault === 1) {
    $pdo->exec('UPDATE certificate_templates SET is_default = 0');
}

if ($existing) {
    $stmt = $pdo->prepare(
        DB_DRIVER === 'mysql'
            ? 'UPDATE certificate_templates SET name=:name, description=:description, orientation=:orientation, file_type=:file_type, width_mm=:width_mm, height_mm=:height_mm, storage_filename=:sf, file_mime=:mime, file_size_bytes=:fsize, pdf_page_count=:ppages, original_width_px=:orig_w, original_height_px=:orig_h, layout_json=:layout_json, is_default=:is_default, updated_at=NOW() WHERE id=:id'
            : "UPDATE certificate_templates SET name=:name, description=:description, orientation=:orientation, file_type=:file_type, width_mm=:width_mm, height_mm=:height_mm, storage_filename=:sf, file_mime=:mime, file_size_bytes=:fsize, pdf_page_count=:ppages, original_width_px=:orig_w, original_height_px=:orig_h, layout_json=:layout_json, is_default=:is_default, updated_at=datetime('now','localtime') WHERE id=:id"
    );
    $stmt->execute([
        ':name'        => $name,
        ':description' => $description,
        ':orientation' => $orientation,
        ':file_type'   => $fileType,
        ':width_mm'    => $widthMm,
        ':height_mm'   => $heightMm,
        ':sf'          => $storageFilename,
        ':mime'        => $fileMime,
        ':fsize'       => $fileSizeBytes,
        ':ppages'      => $pdfPageCount,
        ':orig_w'      => $origWidthPx,
        ':orig_h'      => $origHeightPx,
        ':layout_json' => $layoutJson,
        ':is_default'  => $isDefault,
        ':id'          => $id,
    ]);
    $savedId = $id;
} else {
    $stmt = $pdo->prepare(
        'INSERT INTO certificate_templates (name, description, orientation, file_type, width_mm, height_mm, dpi, storage_filename, file_mime, file_size_bytes, pdf_page_count, original_width_px, original_height_px, layout_json, is_default, is_active, created_by)
         VALUES (:name, :description, :orientation, :file_type, :width_mm, :height_mm, 300, :sf, :mime, :fsize, :ppages, :orig_w, :orig_h, :layout_json, :is_default, 1, :created_by)'
    );
    $stmt->execute([
        ':name'        => $name,
        ':description' => $description,
        ':orientation' => $orientation,
        ':file_type'   => $fileType,
        ':width_mm'    => $widthMm,
        ':height_mm'   => $heightMm,
        ':sf'          => $storageFilename,
        ':mime'        => $fileMime,
        ':fsize'       => $fileSizeBytes,
        ':ppages'      => $pdfPageCount,
        ':orig_w'      => $origWidthPx,
        ':orig_h'      => $origHeightPx,
        ':layout_json' => $layoutJson,
        ':is_default'  => $isDefault,
        ':created_by'  => (int) ($admin['id'] ?? 0) ?: null,
    ]);
    $savedId = (int) $pdo->lastInsertId();
}

$fetch = $pdo->prepare('SELECT * FROM certificate_templates WHERE id = :id LIMIT 1');
$fetch->execute([':id' => $savedId]);
$savedRow = $fetch->fetch();

log_audit($pdo, $existing ? 'template_updated' : 'template_created', 'certificate_template', $savedId, ['file_type' => $fileType, 'orientation' => $orientation], (int) ($admin['id'] ?? 0));

json_response([
    'success'  => true,
    'message'  => $existing ? 'Şablon başarıyla güncellendi.' : 'Yeni şablon özel depoya kaydedildi.',
    'template' => format_admin_template_row($savedRow),
]);
