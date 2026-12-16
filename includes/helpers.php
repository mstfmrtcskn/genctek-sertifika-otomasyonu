<?php
declare(strict_types=1);

/**
 * T.C. Millî Eğitim Bakanlığı - GençTek Sertifika Otomasyonu
 * Genel Yardımcı Fonksiyonlar (Güvenlik, Onaylı Logo & Merkezi Tema, Veri Minimizasyonu)
 */

require_once __DIR__ . '/../config/config.php';
require_once __DIR__ . '/profanity_filter.php';

function e(?string $value): string
{
    return htmlspecialchars((string) $value, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
}

function app_url(string $path = ''): string
{
    $cleanPath = ltrim($path, '/');
    return $cleanPath === '' ? APP_URL : APP_URL . '/' . $cleanPath;
}

function asset_url(string $path): string
{
    return app_url('assets/' . ltrim($path, '/'));
}

function json_response(array $payload, int $statusCode = 200): never
{
    http_response_code($statusCode);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store, no-cache, must-revalidate');
    echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function sanitize_hex_color(?string $color, string $fallback): string
{
    if ($color === null) {
        return $fallback;
    }
    $trimmed = strtoupper(trim($color));
    return preg_match('/^#[0-9A-F]{6}$/', $trimmed) === 1 ? $trimmed : $fallback;
}

/**
 * Katılımcı ad soyad girdisini temizler ve doğrular (veri minimizasyonu)
 */
function normalize_recipient_name(string $raw): string
{
    $clean = trim((string) preg_replace('/\s+/u', ' ', $raw));
    // Kontrol karakterlerini temizle
    $clean = (string) preg_replace('/[\x00-\x1F\x7F]/u', '', $clean);
    return $clean;
}

function validate_recipient_name(string $name): ?string
{
    if ($name === '') {
        return 'Ad soyad alanı zorunludur.';
    }
    $len = mb_strlen($name, 'UTF-8');
    if ($len < 3) {
        return 'Ad soyad en az 3 karakter olmalıdır.';
    }
    if ($len > 120) {
        return 'Ad soyad en fazla 120 karakter olabilir.';
    }
    // Yalnızca harfler (Türkçe dahil), boşluk, tire, nokta ve kesme işaretine izin ver
    if (preg_match('/^[\p{L}\s\.\-\']+$/u', $name) !== 1) {
        return 'Ad soyad alanında yalnızca harf, boşluk, tire veya nokta kullanılabilir.';
    }
    $profanityError = check_recipient_profanity($name);
    if ($profanityError !== null) {
        return $profanityError;
    }
    return null;
}

/**
 * Merkezi ayarlar tablosundan kurumsal kimlik, logo, tema ve KVKK aydınlatma metnini okur.
 */
function get_branding_config(?PDO $pdo = null): array
{
    $defaults = [
        'institution_name'     => INSTITUTION_NAME,
        'project_short_name'   => PROJECT_SHORT_NAME,
        'app_title'            => APP_TITLE,
        'brand_logo_path'      => '',
        'theme_palette_source' => 'provided',
        'theme_primary'        => BRAND_COLORS['navy'],
        'theme_secondary'      => BRAND_COLORS['royal'],
        'theme_accent_cyan'    => BRAND_COLORS['cyan'],
        'theme_accent_orange'  => BRAND_COLORS['orange'],
        'theme_background'     => BRAND_COLORS['background'],
        'theme_surface'        => BRAND_COLORS['surface'],
        'kvkk_notice_title'    => 'Kişisel Verilerin Korunması Hakkında Aydınlatma Metni',
        'kvkk_notice_text'     => '',
    ];

    if ($pdo instanceof PDO) {
        try {
            $stmt = $pdo->query("SELECT setting_key, setting_value FROM settings WHERE setting_group IN ('branding', 'theme', 'legal')");
            $rows = $stmt->fetchAll();
            foreach ($rows as $row) {
                $key = (string) ($row['setting_key'] ?? '');
                if (array_key_exists($key, $defaults) && $row['setting_value'] !== null) {
                    $defaults[$key] = (string) $row['setting_value'];
                }
            }
        } catch (Throwable) {
            // İlk açılışta tablo henüz yoksa varsayılanlar kullanılır
        }
    }

    $defaults['theme_primary']       = sanitize_hex_color($defaults['theme_primary'], BRAND_COLORS['navy']);
    $defaults['theme_secondary']     = sanitize_hex_color($defaults['theme_secondary'], BRAND_COLORS['royal']);
    $defaults['theme_accent_cyan']   = sanitize_hex_color($defaults['theme_accent_cyan'], BRAND_COLORS['cyan']);
    $defaults['theme_accent_orange'] = sanitize_hex_color($defaults['theme_accent_orange'], BRAND_COLORS['orange']);
    $defaults['theme_background']    = sanitize_hex_color($defaults['theme_background'], BRAND_COLORS['background']);
    $defaults['theme_surface']       = sanitize_hex_color($defaults['theme_surface'], BRAND_COLORS['surface']);

    $defaults['logo'] = get_approved_logo_info($defaults['brand_logo_path']);
    return $defaults;
}

function get_approved_logo_info(string $configuredRelativePath = ''): array
{
    $candidates = [];
    if ($configuredRelativePath !== '') {
        $normalized = ltrim(str_replace(['..', '\\'], ['', '/'], $configuredRelativePath), '/');
        if ($normalized !== '') {
            $candidates[] = ['path' => $normalized, 'source' => 'uploaded'];
        }
    }

    foreach (APPROVED_LOGO_CANDIDATES as $relPath) {
        $candidates[] = ['path' => $relPath, 'source' => 'project'];
    }

    foreach ($candidates as $candidate) {
        $absPath = GENCTEK_ROOT . '/' . $candidate['path'];
        if (is_file($absPath) && is_readable($absPath) && filesize($absPath) > 0) {
            $mtime = filemtime($absPath) ?: time();
            return [
                'exists'        => true,
                'relative_path' => $candidate['path'],
                'url'           => app_url($candidate['path']) . '?v=' . $mtime,
                'source'        => $candidate['source'],
                'expected_path' => 'assets/img/logo.png',
            ];
        }
    }

    return [
        'exists'        => false,
        'relative_path' => null,
        'url'           => null,
        'source'        => 'missing',
        'expected_path' => 'assets/img/logo.png',
    ];
}

/**
 * Onaylı GençTek logosunu en-boy oranını koruyarak render eder (eksikse sahte logo çizmez).
 */
function render_approved_logo(array $branding, string $context = 'header'): string
{
    $logo = $branding['logo'] ?? get_approved_logo_info();
    $institutionName = (string) ($branding['institution_name'] ?? INSTITUTION_NAME);
    $shortName = (string) ($branding['project_short_name'] ?? PROJECT_SHORT_NAME);

    if (!empty($logo['exists']) && !empty($logo['url'])) {
        $sizeClasses = match ($context) {
            'login'  => 'max-h-16 max-w-[240px] w-auto h-auto object-contain',
            'hero'   => 'max-h-14 max-w-[220px] w-auto h-auto object-contain',
            'footer' => 'max-h-10 max-w-[180px] w-auto h-auto object-contain',
            default  => 'max-h-11 max-w-[190px] w-auto h-auto object-contain',
        };

        return '<img src="' . e((string) $logo['url']) . '" alt="' . e($shortName . ' Onaylı Logosu') . '" class="' . $sizeClasses . ' select-none block" loading="eager">';
    }

    if ($context === 'login') {
        return '<div class="rounded-xl border border-dashed border-white/30 bg-white/5 px-4 py-3 text-left">'
            . '<div class="text-sm font-bold tracking-tight text-white">' . e($shortName) . '</div>'
            . '<div class="text-[11px] text-slate-300 mt-0.5">Onaylı logo dosyası henüz eklenmedi.</div>'
            . '<div class="text-[11px] text-cyan-300 font-mono mt-1">assets/img/logo.png veya Yönetim Paneli &rarr; Logo &amp; Tema</div>'
            . '</div>';
    }

    if ($context === 'hero') {
        return '<div class="inline-flex items-center gap-2 text-sm font-bold tracking-wide text-white/95">'
            . '<span>' . e($institutionName) . '</span>'
            . '</div>';
    }

    return '<div class="flex flex-col leading-tight">'
        . '<span class="font-display font-extrabold text-lg tracking-tight text-white">' . e($shortName) . '</span>'
        . '<span class="text-[11px] text-slate-300 font-medium">' . e($institutionName) . '</span>'
        . '</div>';
}

function generate_verification_code(string $prefix = 'GT', ?int $year = null): string
{
    $year = $year ?? (int) date('Y');
    $alphabet = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
    $maxIdx = strlen($alphabet) - 1;
    $suffix = '';

    for ($i = 0; $i < 8; $i++) {
        $suffix .= $alphabet[random_int(0, $maxIdx)];
    }

    return strtoupper($prefix) . '-' . $year . '-' . $suffix;
}

function generate_certificate_no(int $sequence, string $prefix = 'MEB-GT', ?int $year = null): string
{
    $year = $year ?? (int) date('Y');
    return sprintf('%s-%d-%06d', strtoupper($prefix), $year, $sequence);
}

/**
 * Kişisel bilgi içermeyen, tahmin edilemez 256-bit (64 hex karakter) indirme belirteci üretir.
 */
function generate_opaque_token(): string
{
    return bin2hex(random_bytes(32));
}

function hash_opaque_token(string $rawToken): string
{
    return hash_hmac('sha256', $rawToken, APP_SECRET_KEY);
}

/**
 * HTML datetime-local (YYYY-MM-DDTHH:MM) veya YYYY-MM-DD HH:MM:SS değerini normalize eder.
 * Geçersizse false, boşsa null döndürür.
 */
function normalize_schedule_datetime(?string $raw): string|null|false
{
    $trimmed = trim((string) $raw);
    if ($trimmed === '') {
        return null;
    }
    $normalized = str_replace('T', ' ', $trimmed);
    if (preg_match('/^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2})(?::(\d{2}))?$/', $normalized, $m) !== 1) {
        return false;
    }
    $candidate = $m[1] . ' ' . $m[2] . ':' . ($m[3] ?? '00');
    $dt = DateTimeImmutable::createFromFormat('Y-m-d H:i:s', $candidate);
    if (!$dt || $dt->format('Y-m-d H:i:s') !== $candidate) {
        return false;
    }
    return $candidate;
}

function format_tr_datetime(?string $sqlDatetime): string
{
    if ($sqlDatetime === null || trim($sqlDatetime) === '') {
        return '';
    }
    $ts = strtotime($sqlDatetime);
    return $ts !== false ? date('d.m.Y H:i', $ts) : $sqlDatetime;
}

/**
 * Etkinliğin anlık tarih-saate göre fiili yayın durumunu tek merkezden değerlendirir.
 *
 * @return array{is_live: bool, effective_status: string, http_status: int, message: string}
 */
function evaluate_event_publication(array $eventRow, ?int $nowTs = null): array
{
    $nowTs  = $nowTs ?? time();
    $status = (string) ($eventRow['status'] ?? ($eventRow['event_status'] ?? 'draft'));

    if ($status === 'draft') {
        return [
            'is_live'          => false,
            'effective_status' => 'draft',
            'http_status'      => 403,
            'message'          => 'Bu sertifika henüz taslak aşamasındadır ve üretime açık değildir.',
        ];
    }

    if ($status === 'archived') {
        return [
            'is_live'          => false,
            'effective_status' => 'archived',
            'http_status'      => 410,
            'message'          => 'Bu sertifika arşivlenmiştir; yeni üretim veya indirme yapılamaz.',
        ];
    }

    $startRaw = !empty($eventRow['publish_start_at']) ? (string) $eventRow['publish_start_at'] : null;
    $endRaw   = !empty($eventRow['publish_end_at']) ? (string) $eventRow['publish_end_at'] : null;

    if ($startRaw !== null) {
        $startTs = strtotime($startRaw);
        if ($startTs !== false && $nowTs < $startTs) {
            return [
                'is_live'          => false,
                'effective_status' => 'scheduled',
                'http_status'      => 403,
                'message'          => 'Bu sertifika henüz yayına girmedi. Yayına başlama: ' . format_tr_datetime($startRaw),
            ];
        }
    }

    if ($endRaw !== null) {
        $endTs = strtotime($endRaw);
        if ($endTs !== false && $nowTs > $endTs) {
            return [
                'is_live'          => false,
                'effective_status' => 'expired',
                'http_status'      => 410,
                'message'          => 'Bu sertifikanın yayın süresi doldu ve yayından kalktı (Bitiş: ' . format_tr_datetime($endRaw) . ').',
            ];
        }
    }

    return [
        'is_live'          => true,
        'effective_status' => 'live',
        'http_status'      => 200,
        'message'          => 'Yayında',
    ];
}

function get_setting(PDO $pdo, string $key, ?string $default = null): ?string
{
    $stmt = $pdo->prepare('SELECT setting_value FROM settings WHERE setting_key = :key LIMIT 1');
    $stmt->execute([':key' => $key]);
    $value = $stmt->fetchColumn();

    return ($value === false || $value === null) ? $default : (string) $value;
}

function upsert_setting(PDO $pdo, string $key, string $value, string $group = 'general', ?string $description = null): void
{
    if (DB_DRIVER === 'mysql') {
        $stmt = $pdo->prepare(
            'INSERT INTO settings (setting_key, setting_value, setting_group, description)
             VALUES (:key, :value, :group, :description)
             ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value), setting_group = VALUES(setting_group)'
        );
    } else {
        $stmt = $pdo->prepare(
            "INSERT INTO settings (setting_key, setting_value, setting_group, description, updated_at)
             VALUES (:key, :value, :group, :description, datetime('now', 'localtime'))
             ON CONFLICT(setting_key) DO UPDATE SET
                setting_value = excluded.setting_value,
                setting_group = excluded.setting_group,
                updated_at = datetime('now', 'localtime')"
        );
    }
    $stmt->execute([
        ':key'         => $key,
        ':value'       => $value,
        ':group'       => $group,
        ':description' => $description,
    ]);
}

/**
 * Teknik denetim kaydı yazar.
 * KVKK GÜVENCESİ: Katılımcı ad soyadı veya kişisel iletişim bilgisi teknik günlüklere ASLA yazılmaz.
 */
function log_audit(
    PDO $pdo,
    string $action,
    ?string $entityType = null,
    ?int $entityId = null,
    array $details = [],
    ?int $adminId = null
): void {
    try {
        // Savunma amaçlı: kişisel veri içerebilecek anahtarları otomatik ayıkla
        $blockedKeys = ['recipient_name', 'name', 'full_name', 'email', 'phone', 'tc', 'tckn', 'password'];
        $safeDetails = [];
        foreach ($details as $k => $v) {
            if (!in_array(strtolower((string) $k), $blockedKeys, true)) {
                $safeDetails[$k] = $v;
            }
        }

        $rawIp = (string) ($_SERVER['REMOTE_ADDR'] ?? 'cli');
        $ipHash = hash_hmac('sha256', $rawIp, APP_SECRET_KEY);

        $stmt = $pdo->prepare(
            'INSERT INTO audit_logs (admin_id, action, entity_type, entity_id, details_json, ip_hash)
             VALUES (:admin_id, :action, :entity_type, :entity_id, :details_json, :ip_hash)'
        );
        $stmt->execute([
            ':admin_id'     => $adminId,
            ':action'       => $action,
            ':entity_type'  => $entityType,
            ':entity_id'    => $entityId,
            ':details_json' => empty($safeDetails) ? null : json_encode($safeDetails, JSON_UNESCAPED_UNICODE),
            ':ip_hash'      => $ipHash,
        ]);
    } catch (Throwable) {
        // Denetim kaydı hatası ana iş akışını kesmemelidir
    }
}
