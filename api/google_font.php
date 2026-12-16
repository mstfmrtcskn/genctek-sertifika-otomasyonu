<?php
declare(strict_types=1);

/**
 * T.C. Millî Eğitim Bakanlığı - GençTek Sertifika Otomasyonu
 * Google Fonts Arşivi Statik TrueType (.ttf) Önbellek Proxy'si
 *
 * GET /api/google_font.php?family=Cinzel&weight=700
 *
 * Güvenlik:
 * - Yalnızca [A-Za-z0-9 -] karakterli font aile adlarını kabul eder.
 * - Yalnızca resmi fonts.googleapis.com -> fonts.gstatic.com .ttf adreslerini indirir.
 * - İndirilen .ttf dosyalarını storage/fonts/ altında önbellekler (CORS ve hız avantajı).
 */

require_once __DIR__ . '/../config/config.php';
require_once __DIR__ . '/../includes/helpers.php';

enforce_production_https(true);

if (strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'GET') {
    http_response_code(405);
    exit('Method Not Allowed');
}

$family = trim((string) ($_GET['family'] ?? ''));
$weight = ((string) ($_GET['weight'] ?? '400')) === '700' ? '700' : '400';

if ($family === '' || preg_match('/^[A-Za-z0-9 \-]{2,60}$/', $family) !== 1) {
    json_response(['success' => false, 'error' => 'Geçersiz Google Font aile adı.'], 400);
}

// 1. Önce yerel catalog.json içinde varsa doğrudan yerel dosyayı sun
$catalogPath = GENCTEK_ROOT . '/assets/fonts/catalog.json';
if (is_file($catalogPath)) {
    $catalog = json_decode((string) file_get_contents($catalogPath), true);
    if (is_array($catalog)) {
        foreach ($catalog as $entry) {
            if (strcasecmp((string) ($entry['id'] ?? ''), $family) === 0) {
                $rel = ($weight === '700' && !empty($entry['bold'])) ? (string) $entry['bold'] : (string) ($entry['regular'] ?? '');
                $abs = GENCTEK_ROOT . '/' . ltrim($rel, '/');
                if (is_file($abs) && is_readable($abs)) {
                    header('Content-Type: font/ttf');
                    header('Cache-Control: public, max-age=31536000, immutable');
                    header('X-Content-Type-Options: nosniff');
                    readfile($abs);
                    exit;
                }
            }
        }
    }
}

// 2. Yerel önbellekte (storage/fonts/) var mı kontrol et
$fontCacheDir = PRIVATE_STORAGE_DIR . '/fonts';
if (!is_dir($fontCacheDir)) {
    mkdir($fontCacheDir, 0750, true);
}
$safeSlug = preg_replace('/[^A-Za-z0-9]+/', '', $family) ?? 'Font';
$cacheFile = $fontCacheDir . '/' . $safeSlug . '-' . $weight . '.ttf';

if (is_file($cacheFile) && filesize($cacheFile) > 1000) {
    header('Content-Type: font/ttf');
    header('Cache-Control: public, max-age=604800');
    header('X-Content-Type-Options: nosniff');
    readfile($cacheFile);
    exit;
}

// 3. Google Fonts arşivinden statik .ttf adresini çek
function fetch_google_font_url_bytes(string $url): ?string
{
    $ctx = stream_context_create([
        'http' => [
            'method'  => 'GET',
            'timeout' => 10,
            'header'  => "User-Agent: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/534.30 (KHTML, like Gecko) Version/4.0 Safari/534.30\r\n",
        ],
    ]);
    $res = @file_get_contents($url, false, $ctx);
    return is_string($res) && $res !== '' ? $res : null;
}

$cssUrl = 'https://fonts.googleapis.com/css2?family=' . rawurlencode($family) . ':wght@' . $weight;
$css = fetch_google_font_url_bytes($cssUrl);
if ($css === null && $weight === '700') {
    // 700 kalınlığı yoksa 400 ağırlığına düş
    $cssUrl = 'https://fonts.googleapis.com/css2?family=' . rawurlencode($family) . ':wght@400';
    $css = fetch_google_font_url_bytes($cssUrl);
}

if ($css === null || !preg_match('/url\((https:\/\/fonts\.gstatic\.com\/[^)]+\.ttf)\)/i', $css, $m)) {
    json_response(['success' => false, 'error' => "Google Fonts arşivinde '{$family}' bulunamadı veya TTF sürümü desteklenmiyor."], 404);
}

$ttfUrl = $m[1];
$ttfBytes = fetch_google_font_url_bytes($ttfUrl);
if ($ttfBytes === null || strlen($ttfBytes) < 1000) {
    json_response(['success' => false, 'error' => 'Google Font TTF dosyası indirilemedi.'], 502);
}

@file_put_contents($cacheFile, $ttfBytes, LOCK_EX);
@chmod($cacheFile, 0640);

header('Content-Type: font/ttf');
header('Content-Length: ' . (string) strlen($ttfBytes));
header('Cache-Control: public, max-age=604800');
header('X-Content-Type-Options: nosniff');
echo $ttfBytes;
exit;
