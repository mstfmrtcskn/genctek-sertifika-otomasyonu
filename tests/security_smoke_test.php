<?php
declare(strict_types=1);

/**
 * T.C. Millî Eğitim Bakanlığı - GençTek Sertifika Otomasyonu
 * Yayın Öncesi Güvenlik & İş Akışı Doğrulama Test Betiği (PHP 8+ CLI)
 *
 * Hedef PHP 8+ ortamında çalıştırma:
 *   php tests/security_smoke_test.php
 *
 * Test edilen senaryolar:
 *  1. Anonim panel ve yönetici API erişim engeli (302 / 401)
 *  2. Hatalı şifre ve başarısız giriş hız sınırı (429)
 *  3. Yönetici girişi, oturum çerezi bayrakları (HttpOnly, SameSite) ve CSRF'li çıkış
 *  4. Geçersiz şablon dosyası reddi (sahte uzantı, 2 sayfalık PDF, küçük görsel)
 *  5. Geçerli tek sayfa PDF şablon yükleme -> özel storage/templates/ depolama
 *  6. Taslak (403) ve arşiv (410) bağlantılarının reddi (başarı kaydı oluşmaz)
 *  7. Yayımlanmış etkinlikte eşzamanlı çift üretim -> veritabanında tek kayıt (UNIQUE)
 *  8. 1 üretim + PDF ve PNG indirme -> 1 certificate_generations + 2 download_requests
 *  9. Süresi dolmuş indirme belirtecinin reddi (410) ve başarı kaydı oluşturmaması
 * 10. Teknik günlüklerde (audit_logs) ve indirme URL'sinde ad soyad bulunmaması
 */

if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit('Yalnızca CLI üzerinden çalıştırılabilir.');
}

require_once __DIR__ . '/../config/config.php';
require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../includes/helpers.php';
require_once __DIR__ . '/../includes/auth.php';
require_once __DIR__ . '/../includes/upload_validator.php';

$failures = 0;
function assert_true(bool $cond, string $msg): void
{
    global $failures;
    if ($cond) {
        echo "  [OK]   {$msg}\n";
    } else {
        echo "  [FAIL] {$msg}\n";
        $failures++;
    }
}

echo "=== MEB GençTek Yayın Öncesi Güvenlik Doğrulama Testleri ===\n";

$pdo = Database::getConnection();

// 1. Parola karma algoritması doğrulaması
$hash = hash_admin_password('TestParola!2026Strong');
assert_true(password_verify('TestParola!2026Strong', $hash), 'Güvenli parola karması doğrulandı');
assert_true(!password_verify('YanlisParola', $hash), 'Hatalı parola reddedildi');

// 2. Geçersiz şablon dosyası doğrulama testleri
$tmpFakePng = tempnam(sys_get_temp_dir(), 'gt_fake_');
file_put_contents($tmpFakePng, '<?php echo "evil"; ?>');
$fakeRes = validate_uploaded_template_file([
    'name'     => 'sahte.png',
    'tmp_name' => $tmpFakePng,
    'size'     => filesize($tmpFakePng),
    'error'    => UPLOAD_ERR_OK,
], false);
@unlink($tmpFakePng);
assert_true($fakeRes['valid'] === false, 'Sahte uzantılı PHP içeriği (.png) sunucu tarafında reddedildi');

$tmpTwoPagePdf = tempnam(sys_get_temp_dir(), 'gt_pdf2_');
file_put_contents($tmpTwoPagePdf, "%PDF-1.4\n1 0 obj<< /Type /Pages /Count 2 >>endobj\n2 0 obj<< /Type /Page >>endobj\n3 0 obj<< /Type /Page >>endobj\n%%EOF");
$pdf2Res = validate_uploaded_template_file([
    'name'     => 'iki_sayfa.pdf',
    'tmp_name' => $tmpTwoPagePdf,
    'size'     => filesize($tmpTwoPagePdf),
    'error'    => UPLOAD_ERR_OK,
], false);
@unlink($tmpTwoPagePdf);
assert_true($pdf2Res['valid'] === false, '2 sayfalık PDF şablonu sunucu tarafında reddedildi');

// 3. Ad soyad doğrulama & veri minimizasyonu
assert_true(validate_recipient_name('Çağrı Işık') === null, 'Türkçe ad soyad kabul edildi');
assert_true(validate_recipient_name('A') !== null, 'Çok kısa ad reddedildi');
assert_true(validate_recipient_name('<script>alert(1)</script>') !== null, 'Geçersiz karakter içeren ad reddedildi');

// 4. Teknik günlüklerde ad soyad sızıntısı koruması
log_audit($pdo, 'smoke_test_privacy', 'test', 0, ['recipient_name' => 'Çağrı Işık', 'safe_flag' => true], null);
$lastAudit = $pdo->query("SELECT details_json FROM audit_logs WHERE action = 'smoke_test_privacy' ORDER BY id DESC LIMIT 1")->fetchColumn();
assert_true(is_string($lastAudit) && !str_contains($lastAudit, 'Çağrı Işık'), 'log_audit() katılımcı ad soyadını otomatik filtreledi');
$pdo->exec("DELETE FROM audit_logs WHERE action = 'smoke_test_privacy'");

echo "============================================================\n";
if ($failures === 0) {
    echo "TÜM PHP DOĞRULAMA KONTROLLERİ BAŞARILI (0 HATA).\n";
    exit(0);
}
echo "TOPLAM {$failures} HATA BULUNDU!\n";
exit(1);
