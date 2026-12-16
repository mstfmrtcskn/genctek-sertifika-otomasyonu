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

$sortMap = [
    'created_at'       => 'g.created_at',
    'recipient_name'   => 'LOWER(g.recipient_name)',
    'event_title'      => 'LOWER(e.title)',
    'client_ip'        => "COALESCE(g.client_ip, '')",
    'browser_name'     => "LOWER(COALESCE(g.browser_name, ''))",
    'location_summary' => "LOWER(COALESCE(g.location_summary, g.client_timezone, ''))",
    'downloads'        => '(pdf_downloads + png_downloads)',
];
$sortBy  = (string) ($_GET['sort_by'] ?? 'created_at');
if (!array_key_exists($sortBy, $sortMap)) {
    $sortBy = 'created_at';
}
$sortDir = strtolower((string) ($_GET['sort_dir'] ?? 'desc')) === 'asc' ? 'asc' : 'desc';
$orderSql = $sortMap[$sortBy] . ' ' . strtoupper($sortDir) . ', g.id ' . strtoupper($sortDir);

$perPage = isset($_GET['per_page']) ? (int) $_GET['per_page'] : 25;
if ($perPage < 1) {
    $perPage = 25;
} elseif ($perPage > 100) {
    $perPage = 100;
}
$page = isset($_GET['page']) ? max(1, (int) $_GET['page']) : 1;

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

$baseSelectSql = "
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
    ORDER BY {$orderSql}
";

// CSV / Excel Dışa Aktarma (UTF-8 BOM ile Türkçe Excel uyumlu — tüm filtrelenmiş kayıtlar)
if ($format === 'csv') {
    $csvStmt = $pdo->prepare($baseSelectSql . ' LIMIT 50000');
    $csvStmt->execute($params);
    $rows = $csvStmt->fetchAll();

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

// Özet istatistikler tüm filtrelenmiş kayıtlar üzerinden hesaplanır
$summarySql = "
    SELECT
        COUNT(*) AS total_generations,
        COUNT(DISTINCT CASE WHEN g.client_ip IS NOT NULL AND g.client_ip != '' THEN g.client_ip END) AS unique_ips,
        COALESCE(SUM((SELECT COUNT(*) FROM download_requests dr WHERE dr.generation_id = g.id AND dr.format = 'pdf')), 0) AS total_pdf,
        COALESCE(SUM((SELECT COUNT(*) FROM download_requests dr WHERE dr.generation_id = g.id AND dr.format = 'png')), 0) AS total_png
    FROM certificate_generations g
    INNER JOIN events e ON e.id = g.event_id
    {$whereSql}
";
$sumStmt = $pdo->prepare($summarySql);
$sumStmt->execute($params);
$sumRow = $sumStmt->fetch() ?: [];

$total      = (int) ($sumRow['total_generations'] ?? 0);
$totalPages = max(1, (int) ceil($total / $perPage));
if ($page > $totalPages) {
    $page = $totalPages;
}
$offset = ($page - 1) * $perPage;

$pageStmt = $pdo->prepare($baseSelectSql . " LIMIT {$perPage} OFFSET {$offset}");
$pageStmt->execute($params);
$rows = $pageStmt->fetchAll();

json_response([
    'success' => true,
    'summary' => [
        'total_generations' => $total,
        'total_pdf'         => (int) ($sumRow['total_pdf'] ?? 0),
        'total_png'         => (int) ($sumRow['total_png'] ?? 0),
        'unique_ips'        => (int) ($sumRow['unique_ips'] ?? 0),
    ],
    'pagination' => [
        'page'        => $page,
        'per_page'    => $perPage,
        'total'       => $total,
        'total_pages' => $totalPages,
        'from'        => $total > 0 ? ($offset + 1) : 0,
        'to'          => $total > 0 ? min($total, $offset + count($rows)) : 0,
    ],
    'sort' => [
        'sort_by'  => $sortBy,
        'sort_dir' => $sortDir,
    ],
    'records' => $rows,
]);
