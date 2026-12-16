<?php
declare(strict_types=1);

/**
 * T.C. Millî Eğitim Bakanlığı - GençTek Sertifika Otomasyonu
 * Yönetici Üretim ve İndirme İstatistikleri API'si (TAMAMI YÖNETİCİ OTURUMU GEREKTİRİR)
 */

require_once __DIR__ . '/bootstrap.php';

api_require_method('GET');
require_admin_auth(true);

$pdo = Database::getConnection();

$rows = $pdo->query(
    'SELECT
        g.id,
        g.certificate_no,
        g.verification_code,
        g.created_at,
        e.title AS event_title,
        e.status AS event_status,
        (SELECT COUNT(*) FROM download_requests dr WHERE dr.generation_id = g.id AND dr.format = \'pdf\') AS pdf_count,
        (SELECT COUNT(*) FROM download_requests dr WHERE dr.generation_id = g.id AND dr.format = \'png\') AS png_count
     FROM certificate_generations g
     INNER JOIN events e ON e.id = g.event_id
     ORDER BY g.id DESC
     LIMIT 100'
)->fetchAll();

json_response([
    'success'     => true,
    'generations' => $rows,
]);
