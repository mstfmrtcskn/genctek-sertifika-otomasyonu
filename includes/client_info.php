<?php
declare(strict_types=1);

/**
 * T.C. Millî Eğitim Bakanlığı - GençTek Sertifika Otomasyonu
 * İstemci IP, Tarayıcı/İşletim Sistemi/Cihaz ve Çok Katmanlı Konum Çözümleyicisi
 *
 * Konum kaynak önceliği:
 *  1. İstemci GPS/Geolocation koordinatları (kullanıcı izin verirse)
 *  2. Ters vekil / CDN Geo başlıkları (CF-IPCountry, CF-IPCity, X-Geo-City vb.)
 *  3. Sunucu tarafı hızlı IP GeoIP (yalnızca genel/public IP'ler için, kısa zaman aşımıyla)
 *  4. Tarayıcı saat dilimi + dil (her zaman mevcut yedek katman)
 */

require_once __DIR__ . '/rate_limit.php';

function parse_user_agent_summary(string $ua): array
{
    $browser = 'Bilinmiyor';
    if (preg_match('/Edg\/([\d.]+)/i', $ua, $m)) {
        $browser = 'Edge ' . explode('.', $m[1])[0];
    } elseif (preg_match('/OPR\/([\d.]+)/i', $ua, $m)) {
        $browser = 'Opera ' . explode('.', $m[1])[0];
    } elseif (preg_match('/Chrome\/([\d.]+)/i', $ua, $m) && !preg_match('/Chromium/i', $ua)) {
        $browser = 'Chrome ' . explode('.', $m[1])[0];
    } elseif (preg_match('/Firefox\/([\d.]+)/i', $ua, $m)) {
        $browser = 'Firefox ' . explode('.', $m[1])[0];
    } elseif (preg_match('/Version\/([\d.]+).*Safari/i', $ua, $m)) {
        $browser = 'Safari ' . explode('.', $m[1])[0];
    }

    $os = 'Bilinmiyor';
    if (preg_match('/Windows NT/i', $ua)) {
        $os = 'Windows';
    } elseif (preg_match('/iPhone|iPad|iPod/i', $ua)) {
        $os = 'iOS';
    } elseif (preg_match('/Android/i', $ua)) {
        $os = 'Android';
    } elseif (preg_match('/Mac OS X|Macintosh/i', $ua)) {
        $os = 'macOS';
    } elseif (preg_match('/Linux/i', $ua)) {
        $os = 'Linux';
    }

    $device = 'Masaüstü';
    if (preg_match('/iPad|Tablet/i', $ua)) {
        $device = 'Tablet';
    } elseif (preg_match('/Mobile|iPhone|Android/i', $ua)) {
        $device = 'Mobil';
    }

    return [
        'browser_name' => $browser,
        'os_name'      => $os,
        'device_type'  => $device,
    ];
}

function is_public_ip(string $ip): bool
{
    return filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE) !== false;
}

/**
 * Sertifika üretim isteğinden raporlama için IP, tarayıcı, cihaz ve konum bilgilerini toplar.
 */
function collect_generation_client_metadata(array $clientPayload = []): array
{
    $ip = rate_limit_client_ip();
    $ua = mb_substr(trim((string) ($_SERVER['HTTP_USER_AGENT'] ?? '')), 0, 500);
    $uaInfo = parse_user_agent_summary($ua);

    $tz = mb_substr(trim((string) ($clientPayload['client_timezone'] ?? '')), 0, 80);
    $lang = mb_substr(trim((string) ($clientPayload['client_language'] ?? ($_SERVER['HTTP_ACCEPT_LANGUAGE'] ?? ''))), 0, 40);
    if (str_contains($lang, ',')) {
        $lang = trim(explode(',', $lang)[0]);
    }

    $lat = null;
    $lon = null;
    if (isset($clientPayload['geo_lat'], $clientPayload['geo_lon'])
        && is_numeric($clientPayload['geo_lat'])
        && is_numeric($clientPayload['geo_lon'])) {
        $candLat = (float) $clientPayload['geo_lat'];
        $candLon = (float) $clientPayload['geo_lon'];
        if ($candLat >= -90.0 && $candLat <= 90.0 && $candLon >= -180.0 && $candLon <= 180.0) {
            $lat = round($candLat, 5);
            $lon = round($candLon, 5);
        }
    }

    $city    = trim((string) ($_SERVER['HTTP_CF_IPCITY'] ?? ($_SERVER['HTTP_X_GEO_CITY'] ?? '')));
    $region  = trim((string) ($_SERVER['HTTP_CF_REGION'] ?? ($_SERVER['HTTP_X_GEO_REGION'] ?? '')));
    $country = trim((string) ($_SERVER['HTTP_CF_IPCOUNTRY'] ?? ($_SERVER['HTTP_X_GEO_COUNTRY'] ?? '')));
    $source  = null;

    if ($city !== '' || $country !== '') {
        $source = 'header';
    } elseif (is_public_ip($ip)) {
        // Genel IP için kısa zaman aşımıyla (1.5s) yaklaşık şehir/ülke tespiti
        $ctx = stream_context_create(['http' => ['timeout' => 1.5]]);
        $geoRaw = @file_get_contents('http://ip-api.com/json/' . rawurlencode($ip) . '?fields=status,country,regionName,city,lat,lon&lang=tr', false, $ctx);
        if (is_string($geoRaw)) {
            $geo = json_decode($geoRaw, true);
            if (is_array($geo) && ($geo['status'] ?? '') === 'success') {
                $city    = (string) ($geo['city'] ?? '');
                $region  = (string) ($geo['regionName'] ?? '');
                $country = (string) ($geo['country'] ?? '');
                if ($lat === null && isset($geo['lat'], $geo['lon'])) {
                    $lat = round((float) $geo['lat'], 5);
                    $lon = round((float) $geo['lon'], 5);
                }
                $source = 'geoip';
            }
        }
    }

    if ($lat !== null && $lon !== null && isset($clientPayload['geo_lat'])) {
        $source = $source ? ($source . '+gps') : 'gps';
    } elseif ($source === null) {
        $source = $tz !== '' ? 'timezone' : 'local';
    }

    $parts = array_values(array_filter([$city, $region !== $city ? $region : '', $country]));
    $geoText = implode(', ', $parts);
    if ($geoText !== '' && $lat !== null && isset($clientPayload['geo_lat'])) {
        $summary = "{$geoText} (GPS: {$lat}, {$lon})";
    } elseif ($geoText !== '') {
        $summary = $geoText;
    } elseif ($lat !== null && $lon !== null) {
        $summary = "GPS: {$lat}, {$lon}" . ($tz !== '' ? " ({$tz})" : '');
    } elseif ($tz !== '') {
        $summary = is_public_ip($ip) ? "{$tz} (Saat Dilimi)" : "Yerel Ağ • {$tz}";
    } else {
        $summary = 'Yerel Ağ';
    }

    return [
        'client_ip'        => $ip,
        'user_agent'       => $ua,
        'browser_name'     => $uaInfo['browser_name'],
        'os_name'          => $uaInfo['os_name'],
        'device_type'      => $uaInfo['device_type'],
        'client_timezone'  => $tz !== '' ? $tz : null,
        'client_language'  => $lang !== '' ? $lang : null,
        'geo_city'         => $city !== '' ? mb_substr($city, 0, 100) : null,
        'geo_region'       => $region !== '' ? mb_substr($region, 0, 100) : null,
        'geo_country'      => $country !== '' ? mb_substr($country, 0, 100) : null,
        'geo_lat'          => $lat,
        'geo_lon'          => $lon,
        'location_source'  => $source,
        'location_summary' => mb_substr($summary, 0, 220),
    ];
}
