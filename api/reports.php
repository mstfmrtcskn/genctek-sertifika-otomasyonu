<?php
declare(strict_types=1);

/**
 * T.C. Millî Eğitim Bakanlığı - GençTek Sertifika Otomasyonu
 * Yönetici Sertifika Raporlama ve CSV/Excel Dışa Aktarma API'si (TAMAMI YÖNETİCİ OTURUMU GEREKTİRİR)
 *
 * GET /api/reports.php                         -> JSON rapor listesi + özet istatistikler
 * GET /api/reports.php?event_id=1              -> Belirli etkinliğe ait rapor
 * GET /api/reports.php?q=Çağrı&date_from=...   -> Arama ve tarih filtresi
 * GET /api/reports.php?format=csv&event_id=1   -> Excel uyumlu UTF-8 BOM CSV dışa aktarma
 */

require_once __DIR__ . '/bootstrap.php';

api_require_method('GET');
require_admin_auth(true);

$pdo = Database::getConnection();

$eventId  = isset($_GET['event_id']) && $_GET['event_id'] !== '' ? (int) $_GET['event_id'] : 0;
$search   = trim((string) ($_GET['q'] ?? ''));
$dateFrom = trim((string) ($_GET['date_from'] ?? ''));
$dateTo   = trim((string) ($_GET['date_to'] ?? ''));
$format   = strtolower(trim((string) ($_GET['format'] ?? 'json')));

$where  = [];
$params = [];

if ($eventId > 0) {
    $where[] = 'g.event_id = :event_id';
    $params[':event_id'] = $eventId;
}
if ($search !== '') {
    $where[] = '(LOWER(g.recipient_name) LIKE LOWER(:q1) OR LOWER(g.certificate_no) LIKE LOWER(:q2) OR LOWER(COALESCE(g.client_ip, \'\')) LIKE LOWER(:q3) OR LOWER(COALESCE(g.location_summary, \'\')) LIKE LOWER(:q4) OR LOWER(COALESCE(g.browser_name, \'\')) LIKE LOWER(:q5))';
    $like = '%' . $search . '%';
    $params[':q1'] = $like;
    $params[':q2'] = $like;
    $params[':q3'] = $like;
    $params[':q4'] = $like;
    $params[':q5'] = $like;
}
if ($dateFrom !== '' && preg_match('/^\d{4}-\d{2}-\d{2}$/', $dateFrom) === 1) {
    $where[] = 'g.created_at >= :date_from';
    $params[':date_from'] = $dateFrom . ' 00:00:00';
}
if ($dateTo !== '' && preg_match('/^\d{4}-\d{2}-\d{2}$/', $dateTo) === 1) {
    $where[] = 'g.created_at <= :date_to';
    $params[':date_to'] = $dateTo . ' 23:59:59';
}

$whereSql = empty($where) ? '' : ('WHERE ' . implode(' AND ', $where));

$sql = "
    SELECT
        g.id,
        g.event_id,
        g.certificate_no,
        g.verification_code,
        g.recipient_name,
        g.client_ip,
        g.user_agent,
        g.browser_name,
        g.os_name,
        g.device_type,
        g.client_timezone,
        g.client_language,
        g.geo_city,
        g.geo_country,
        g.geo_lat,
        g.geo_lon,
        g.location_source,
        g.location_summary,
        g.created_at,
        e.code AS event_code,
        e.title AS event_title,
        e.status AS event_status,
        (SELECT COUNT(*) FROM download_requests dr WHERE dr.generation_id = g.id AND dr.format = 'pdf') AS pdf_downloads,
        (SELECT COUNT(*) FROM download_requests dr WHERE dr.generation_id = g.id AND dr.format = 'png') AS png_downloads
    FROM certificate_generations g
    INNER JOIN events e ON e.id = g.event_id
    {$whereSql}
    ORDER BY g.id DESC
    LIMIT 1000
";

$stmt = $pdo->prepare($sql);
$stmt->execute($params);
$rows = $stmt->fetchAll();

// CSV / Excel Dışa Aktarma (UTF-8 BOM ile Türkçe Excel uyumlu)
if ($format === 'csv') {
    $filename = 'genctek_sertifika_raporu_' . ($eventId > 0 ? 'etkinlik_' . $eventId . '_' : '') . date('Ymd_His') . '.csv';
    header('Content-Type: text/csv; charset=utf-8');
    header('Content-Disposition: attachment; filename="' . $filename . '"');
    header('Cache-Control: no-store');

    $out = fopen('php://output', 'wb');
    // UTF-8 BOM (Excel Türkçe karakter koruması)
    fwrite($out, "\xEF\xBB\xBF");
    fputcsv($out, [
        'ID', 'Tarih / Saat', 'Etkinlik', 'Belge No', 'Ad Soyad',
        'IP Adresi', 'Tarayıcı', 'İşletim Sistemi', 'Cihaz',
        'Konum', 'Saat Dilimi', 'Dil', 'Enlem', 'Boylam',
        'PDF İndirme', 'PNG İndirme',
    ], ';');

    foreach ($rows as $r) {
        fputcsv($out, [
            $r['id'],
            $r['created_at'],
            $r['event_title'],
            $r['certificate_no'],
            $r['recipient_name'],
            $r['client_ip'] ?? '',
            $r['browser_name'] ?? '',
            $r['os_name'] ?? '',
            $r['device_type'] ?? '',
            $r['location_summary'] ?? '',
            $r['client_timezone'] ?? '',
            $r['client_language'] ?? '',
            $r['geo_lat'] ?? '',
            $r['geo_lon'] ?? '',
            $r['pdf_downloads'],
            $r['png_downloads'],
        ], ';');
    }
    fclose($out);
    exit;
}

$totalPdf = 0;
$totalPng = 0;
$uniqueIps = [];
foreach ($rows as $r) {
    $totalPdf += (int) $r['pdf_downloads'];
    $totalPng += (int) $r['png_downloads'];
    if (!empty($r['client_ip'])) {
        $uniqueIps[(string) $r['client_ip']] = true;
    }
}

json_response([
    'success' => true,
    'summary' => [
        'total_generations' => count($rows),
        'total_pdf'         => $totalPdf,
        'total_png'         => $totalPng,
        'unique_ips'        => count($uniqueIps),
    ],
    'records' => $rows,
]);
