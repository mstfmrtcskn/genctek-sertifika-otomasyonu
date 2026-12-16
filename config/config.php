<?php
declare(strict_types=1);

/**
 * T.C. Millî Eğitim Bakanlığı - GençTek Sertifika Otomasyonu
 * Temel Uygulama, Kurumsal Kimlik, Güvenlik, Hız Sınırı ve Baskı Yapılandırması
 */

if (!defined('GENCTEK_ROOT')) {
    define('GENCTEK_ROOT', dirname(__DIR__));
}

if (!function_exists('genctek_load_env')) {
    function genctek_load_env(string $envFile): void
    {
        if (!is_file($envFile) || !is_readable($envFile)) {
            return;
        }

        $lines = file($envFile, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES);
        if ($lines === false) {
            return;
        }

        foreach ($lines as $line) {
            $trimmed = trim($line);
            if ($trimmed === '' || str_starts_with($trimmed, '#') || !str_contains($trimmed, '=')) {
                continue;
            }

            [$key, $value] = explode('=', $trimmed, 2);
            $key = trim($key);
            $value = trim($value);

            if (
                (str_starts_with($value, '"') && str_ends_with($value, '"')) ||
                (str_starts_with($value, "'") && str_ends_with($value, "'"))
            ) {
                $value = substr($value, 1, -1);
            }

            if ($key !== '' && getenv($key) === false) {
                putenv("{$key}={$value}");
                $_ENV[$key] = $value;
            }
        }
    }
}

if (!function_exists('env')) {
    function env(string $key, mixed $default = null): mixed
    {
        $val = $_ENV[$key] ?? getenv($key);
        if ($val === false || $val === null || $val === '') {
            return $default;
        }
        return $val;
    }
}

genctek_load_env(GENCTEK_ROOT . '/.env');

// -----------------------------------------------------------------------------
// Genel Uygulama ve Zaman Dilimi Ayarları
// -----------------------------------------------------------------------------
define('APP_ENV', strtolower((string) env('APP_ENV', 'development')));
define('APP_IS_PRODUCTION', APP_ENV === 'production');
define('APP_DEBUG', APP_IS_PRODUCTION ? false : filter_var(env('APP_DEBUG', 'true'), FILTER_VALIDATE_BOOLEAN));
define('APP_TIMEZONE', (string) env('APP_TIMEZONE', 'Europe/Istanbul'));
define('APP_VERSION', '1.2.0');
define('TRUST_PROXY_HEADERS', filter_var(env('TRUST_PROXY_HEADERS', 'false'), FILTER_VALIDATE_BOOLEAN));

date_default_timezone_set(APP_TIMEZONE);

if (APP_DEBUG) {
    error_reporting(E_ALL);
    ini_set('display_errors', PHP_SAPI === 'cli' ? '1' : '0');
} else {
    error_reporting(E_ALL & ~E_DEPRECATED & ~E_STRICT);
    ini_set('display_errors', '0');
}

function is_https_request(): bool
{
    if (!empty($_SERVER['HTTPS']) && strtolower((string) $_SERVER['HTTPS']) !== 'off') {
        return true;
    }
    if ((int) ($_SERVER['SERVER_PORT'] ?? 80) === 443) {
        return true;
    }
    if (TRUST_PROXY_HEADERS && strtolower((string) ($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '')) === 'https') {
        return true;
    }
    return false;
}

/**
 * Üretim ortamında HTTPS ve HSTS güvenliğini uygular.
 */
function enforce_production_https(bool $isApi = false): void
{
    if (PHP_SAPI === 'cli' || !APP_IS_PRODUCTION) {
        return;
    }

    // Konteyner içi yerel sağlık kontrolü (Docker/Dokploy HEALTHCHECK) 127.0.0.1 üzerinden HTTP ile gelir
    $remoteAddr = (string) ($_SERVER['REMOTE_ADDR'] ?? '');
    $requestPath = parse_url((string) ($_SERVER['REQUEST_URI'] ?? ''), PHP_URL_PATH) ?: '';
    if (($remoteAddr === '127.0.0.1' || $remoteAddr === '::1') && $requestPath === '/api/health.php') {
        return;
    }

    if (is_https_request()) {
        header('Strict-Transport-Security: max-age=31536000; includeSubDomains');
        return;
    }

    if ($isApi) {
        http_response_code(426);
        header('Content-Type: application/json; charset=utf-8');
        echo json_encode([
            'success' => false,
            'error'   => 'Üretim ortamında yalnızca HTTPS bağlantıları kabul edilir.',
        ], JSON_UNESCAPED_UNICODE);
        exit;
    }

    $host = (string) ($_SERVER['HTTP_HOST'] ?? '');
    $uri  = (string) ($_SERVER['REQUEST_URI'] ?? '/');
    if ($host !== '' && preg_match('/^[A-Za-z0-9.\-:]+$/', $host) === 1) {
        header('Location: https://' . $host . $uri, true, 301);
        exit;
    }

    http_response_code(426);
    exit('Üretim ortamında HTTPS zorunludur.');
}

$detectedUrl = 'http://localhost:8000';
if (!empty($_SERVER['HTTP_HOST'])) {
    $scheme = (is_https_request() || APP_IS_PRODUCTION) ? 'https' : 'http';
    $detectedUrl = $scheme . '://' . $_SERVER['HTTP_HOST'];
}
define('APP_URL', rtrim((string) env('APP_URL', $detectedUrl), '/'));
define('APP_SECRET_KEY', (string) env('APP_SECRET_KEY', 'degistir_guclu_rastgele_bir_anahtar_uretin_genctek_2026'));

// -----------------------------------------------------------------------------
// Kurumsal Kimlik Sabitleri (Merkezi settings tablosundan değiştirilebilir)
// -----------------------------------------------------------------------------
define('INSTITUTION_NAME', 'T.C. Millî Eğitim Bakanlığı - GençTek Projesi');
define('APP_TITLE', 'GençTek Sertifika Otomasyonu');
define('PROJECT_SHORT_NAME', 'GençTek');

define('BRAND_COLORS', [
    'navy'          => '#C4161C', // GençTek Portal ana marka kırmızısı
    'royal'         => '#414042', // GençTek antrasit başlık ve kontrast
    'cyan'          => '#A81318', // Koyu kırmızı hover / vurgu
    'orange'        => '#E35056', // Yumuşak kırmızı ikincil vurgu
    'background'    => '#FFFFFF', // Ferah beyaz sayfa zemini
    'surface'       => '#FFFFFF', // Kart yüzeyi
    'subtle'        => '#F6F6F7', // İkincil hafif gri yüzey
    'tint'          => '#FDF1F1', // Açık kırmızı vurgu yüzeyi
    'border'        => '#E4E4E5', // Standart kenarlık
    'text_primary'  => '#414042',
    'text_body'     => '#555558',
    'text_muted'    => '#6E6F71',
]);

define('APPROVED_LOGO_CANDIDATES', [
    'assets/img/logo.png',
    'assets/img/logo.svg',
    'assets/img/logo.webp',
]);

// -----------------------------------------------------------------------------
// Veritabanı Yapılandırması (SQLite Varsayılan / MySQL Opsiyonel)
// -----------------------------------------------------------------------------
define('DB_DRIVER', strtolower((string) env('DB_DRIVER', 'sqlite')));
define('DB_SQLITE_PATH', GENCTEK_ROOT . '/' . ltrim((string) env('DB_SQLITE_PATH', 'database/genctek_sertifika.sqlite'), '/'));
define('DB_HOST', (string) env('DB_HOST', '127.0.0.1'));
define('DB_PORT', (int) env('DB_PORT', 3306));
define('DB_NAME', (string) env('DB_NAME', 'genctek_sertifika'));
define('DB_USER', (string) env('DB_USER', 'root'));
define('DB_PASS', (string) env('DB_PASS', ''));
define('DB_CHARSET', (string) env('DB_CHARSET', 'utf8mb4'));

// -----------------------------------------------------------------------------
// Depolama Yolları ve Dosya Yükleme Güvenlik Sınırları
// -----------------------------------------------------------------------------
define('UPLOAD_DIR', GENCTEK_ROOT . '/uploads');
define('BRANDING_UPLOAD_DIR', UPLOAD_DIR . '/branding');

// ÖNEMLİ: Şablonlar herkese açık URL yerine özel, doğrudan erişime kapalı depoda saklanır
define('PRIVATE_STORAGE_DIR', GENCTEK_ROOT . '/storage');
define('TEMPLATE_STORAGE_DIR', PRIVATE_STORAGE_DIR . '/templates');

define('MAX_TEMPLATE_UPLOAD_BYTES', 20 * 1024 * 1024); // 20 MB
define('MAX_LOGO_UPLOAD_BYTES', 5 * 1024 * 1024);      // 5 MB

define('TEMPLATE_MIN_IMAGE_PX', 200);
define('TEMPLATE_MAX_IMAGE_PX', 10000);
define('TEMPLATE_MAX_IMAGE_PIXELS', 64000000); // 64 MP (decompression bomb koruması)

define('ALLOWED_TEMPLATE_TYPES', [
    'pdf'  => ['application/pdf'],
    'png'  => ['image/png'],
    'jpg'  => ['image/jpeg'],
    'jpeg' => ['image/jpeg'],
    'webp' => ['image/webp'],
]);

define('ALLOWED_LOGO_MIMES', [
    'image/png'     => 'png',
    'image/svg+xml' => 'svg',
    'image/webp'    => 'webp',
    'image/jpeg'    => 'jpg',
]);

// -----------------------------------------------------------------------------
// Hız Sınırı ve Süreli İndirme Belirteci Ayarları
// -----------------------------------------------------------------------------
define('LOGIN_MAX_ATTEMPTS', (int) env('LOGIN_MAX_ATTEMPTS', 5));
define('LOGIN_WINDOW_SECONDS', (int) env('LOGIN_WINDOW_SECONDS', 900));         // 15 dakika
define('GENERATE_MAX_REQUESTS', (int) env('GENERATE_MAX_REQUESTS', 15));
define('GENERATE_WINDOW_SECONDS', (int) env('GENERATE_WINDOW_SECONDS', 600));   // 10 dakika
define('DOWNLOAD_TOKEN_TTL_SECONDS', (int) env('DOWNLOAD_TOKEN_TTL_SECONDS', 900)); // 15 dakika

// -----------------------------------------------------------------------------
// A4 300 DPI Baskı Ölçü Sabitleri
// -----------------------------------------------------------------------------
define('A4_CERTIFICATE_SPECS', [
    'dpi'              => 300,
    'pt_per_mm'        => 72.0 / 25.4,
    'px_per_mm_300dpi' => 300.0 / 25.4,
    'png_ppm_300dpi'   => 11811,
    'landscape' => [
        'orientation' => 'landscape',
        'width_mm'    => 297.0,
        'height_mm'   => 210.0,
        'width_pt'    => 841.89,
        'height_pt'   => 595.28,
        'width_px'    => 3508,
        'height_px'   => 2480,
    ],
    'portrait' => [
        'orientation' => 'portrait',
        'width_mm'    => 210.0,
        'height_mm'   => 297.0,
        'width_pt'    => 595.28,
        'height_pt'   => 841.89,
        'width_px'    => 2480,
        'height_px'   => 3508,
    ],
    'fonts' => [
        'regular' => 'assets/fonts/NotoSans-Regular.ttf',
        'bold'    => 'assets/fonts/NotoSans-Bold.ttf',
        'family'  => 'GenctekNotoSans',
    ],
]);
