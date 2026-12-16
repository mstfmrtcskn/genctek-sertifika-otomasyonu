<?php
declare(strict_types=1);

/**
 * T.C. Millî Eğitim Bakanlığı - GençTek Sertifika Otomasyonu
 * Merkezi Kurumsal Görünüm, Onaylı Logo, Tema ve KVKK Aydınlatma Metni API'si
 */

require_once __DIR__ . '/bootstrap.php';

api_require_method(['GET', 'POST']);
$pdo = Database::getConnection();

if ($_SERVER['REQUEST_METHOD'] === 'GET') {
    $branding = get_branding_config($pdo);
    // Herkese açık yanıtta dahili sunucu dosya yollarını gizle
    $publicBranding = [
        'institution_name'     => $branding['institution_name'],
        'project_short_name'   => $branding['project_short_name'],
        'app_title'            => $branding['app_title'],
        'theme_palette_source' => $branding['theme_palette_source'],
        'theme_primary'        => $branding['theme_primary'],
        'theme_secondary'      => $branding['theme_secondary'],
        'theme_accent_cyan'    => $branding['theme_accent_cyan'],
        'theme_accent_orange'  => $branding['theme_accent_orange'],
        'theme_background'     => $branding['theme_background'],
        'theme_surface'        => $branding['theme_surface'],
        'kvkk_notice_title'    => $branding['kvkk_notice_title'],
        'kvkk_notice_text'     => $branding['kvkk_notice_text'],
        'logo'                 => [
            'exists' => (bool) ($branding['logo']['exists'] ?? false),
            'url'    => $branding['logo']['url'] ?? null,
        ],
    ];
    json_response(['success' => true, 'branding' => $publicBranding]);
}

// POST: Yalnızca oturum açmış yönetici + geçerli CSRF
require_admin_auth(true);
$admin = current_admin();

$contentType = (string) ($_SERVER['CONTENT_TYPE'] ?? '');
$isMultipart = str_contains(strtolower($contentType), 'multipart/form-data');
$payload = $isMultipart ? $_POST : api_json_input();

$csrfToken = $_SERVER['HTTP_X_CSRF_TOKEN'] ?? ($payload['csrf_token'] ?? null);
if (!verify_csrf(is_string($csrfToken) ? $csrfToken : null)) {
    json_response(['success' => false, 'error' => 'CSRF güvenlik doğrulaması başarısız.'], 403);
}

$action = (string) ($payload['action'] ?? 'save_theme');

if ($action === 'upload_logo') {
    if (empty($_FILES['logo']) || !is_array($_FILES['logo'])) {
        json_response(['success' => false, 'error' => 'Lütfen onaylı bir logo dosyası seçin.'], 400);
    }

    $file = $_FILES['logo'];
    if (($file['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK) {
        json_response(['success' => false, 'error' => 'Logo dosyası yüklenirken hata oluştu.'], 400);
    }
    if ((int) ($file['size'] ?? 0) <= 0 || (int) $file['size'] > MAX_LOGO_UPLOAD_BYTES) {
        json_response(['success' => false, 'error' => 'Logo dosyası en fazla 5 MB olabilir.'], 400);
    }

    $tmpPath = (string) $file['tmp_name'];
    if (!is_uploaded_file($tmpPath)) {
        json_response(['success' => false, 'error' => 'Geçersiz dosya yükleme kaynağı.'], 400);
    }

    $finfo = new finfo(FILEINFO_MIME_TYPE);
    $mime = (string) $finfo->file($tmpPath);
    $origExt = strtolower(pathinfo((string) ($file['name'] ?? ''), PATHINFO_EXTENSION));

    if ($origExt === 'svg' && in_array($mime, ['image/svg+xml', 'text/xml', 'application/xml', 'text/plain'], true)) {
        $rawSvg = file_get_contents($tmpPath);
        if ($rawSvg === false || !str_contains(strtolower($rawSvg), '<svg') || preg_match('/<script\b|on\w+\s*=|javascript:/i', $rawSvg)) {
            json_response(['success' => false, 'error' => 'Geçersiz veya güvensiz SVG dosyası.'], 400);
        }
        $mime = 'image/svg+xml';
    }

    if (!isset(ALLOWED_LOGO_MIMES[$mime])) {
        json_response(['success' => false, 'error' => 'Desteklenen logo formatları: PNG, SVG, WebP veya JPG.'], 400);
    }

    if ($mime !== 'image/svg+xml' && @getimagesize($tmpPath) === false) {
        json_response(['success' => false, 'error' => 'Logo görsel dosyası bozuk.'], 400);
    }

    if (!is_dir(BRANDING_UPLOAD_DIR)) {
        mkdir(BRANDING_UPLOAD_DIR, 0755, true);
    }

    $ext = ALLOWED_LOGO_MIMES[$mime];
    $filename = 'logo-' . bin2hex(random_bytes(12)) . '.' . $ext;
    $targetPath = BRANDING_UPLOAD_DIR . '/' . $filename;
    $relativePath = 'uploads/branding/' . $filename;

    if (!move_uploaded_file($tmpPath, $targetPath)) {
        json_response(['success' => false, 'error' => 'Logo dosyası sunucuya kaydedilemedi.'], 500);
    }

    upsert_setting($pdo, 'brand_logo_path', $relativePath, 'branding', 'Yönetici tarafından yüklenen onaylı GençTek logosu');
    log_audit($pdo, 'logo_uploaded', 'settings', null, ['mime' => $mime], (int) ($admin['id'] ?? 0));

    json_response([
        'success'  => true,
        'message'  => 'Onaylı GençTek logosu başarıyla yüklendi.',
        'branding' => get_branding_config($pdo),
    ]);
}

if ($action === 'remove_logo') {
    $currentPath = get_setting($pdo, 'brand_logo_path', '');
    if ($currentPath !== '' && str_starts_with($currentPath, 'uploads/branding/')) {
        $abs = GENCTEK_ROOT . '/' . $currentPath;
        if (is_file($abs)) {
            @unlink($abs);
        }
    }
    upsert_setting($pdo, 'brand_logo_path', '', 'branding');
    log_audit($pdo, 'logo_removed', 'settings', null, [], (int) ($admin['id'] ?? 0));

    json_response([
        'success'  => true,
        'message'  => 'Yüklenen logo kaldırıldı.',
        'branding' => get_branding_config($pdo),
    ]);
}

// Merkezi tema renkleri, kurumsal ibare ve KVKK aydınlatma metni
$colorMap = [
    'theme_primary'       => BRAND_COLORS['navy'],
    'theme_secondary'     => BRAND_COLORS['royal'],
    'theme_accent_cyan'   => BRAND_COLORS['cyan'],
    'theme_accent_orange' => BRAND_COLORS['orange'],
    'theme_background'    => BRAND_COLORS['background'],
    'theme_surface'       => BRAND_COLORS['surface'],
];

foreach ($colorMap as $key => $fallback) {
    if (isset($payload[$key])) {
        upsert_setting($pdo, $key, sanitize_hex_color((string) $payload[$key], $fallback), 'theme');
    }
}

$paletteSource = (string) ($payload['theme_palette_source'] ?? 'custom');
if (in_array($paletteSource, ['provided', 'derived_from_logo', 'custom'], true)) {
    upsert_setting($pdo, 'theme_palette_source', $paletteSource, 'theme');
}

if (isset($payload['institution_name']) && trim((string) $payload['institution_name']) !== '') {
    upsert_setting($pdo, 'institution_name', mb_substr(trim((string) $payload['institution_name']), 0, 180), 'branding');
}

if (isset($payload['kvkk_notice_title'])) {
    $title = trim((string) $payload['kvkk_notice_title']);
    upsert_setting($pdo, 'kvkk_notice_title', mb_substr($title !== '' ? $title : 'Kişisel Verilerin Korunması Hakkında Aydınlatma Metni', 0, 200), 'legal');
}

if (isset($payload['kvkk_notice_text'])) {
    upsert_setting($pdo, 'kvkk_notice_text', mb_substr(trim((string) $payload['kvkk_notice_text']), 0, 15000), 'legal');
}

log_audit($pdo, 'settings_updated', 'settings', null, ['source' => $paletteSource], (int) ($admin['id'] ?? 0));

json_response([
    'success'  => true,
    'message'  => 'Kurumsal tema ve aydınlatma metni ayarları güncellendi.',
    'branding' => get_branding_config($pdo),
]);
