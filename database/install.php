<?php
declare(strict_types=1);

/**
 * T.C. Millî Eğitim Bakanlığı - GençTek Sertifika Otomasyonu
 * Veritabanı Kurulum ve İlk Yönetici Oluşturma Betiği (Yalnızca CLI)
 *
 * Kullanım:
 *   php database/install.php --admin-user=admin --admin-email=admin@meb.gov.tr --admin-pass="GucluParola!2026"
 */

if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit('Bu kurulum betiği güvenlik nedeniyle yalnızca komut satırından (CLI) çalıştırılabilir.');
}

require_once __DIR__ . '/../config/config.php';
require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../includes/helpers.php';
require_once __DIR__ . '/../includes/auth.php';

$options = getopt('', [
    'admin-user::',
    'admin-email::',
    'admin-name::',
    'admin-pass::',
]);

$adminUser  = trim((string) ($options['admin-user']  ?? 'admin'));
$adminEmail = trim((string) ($options['admin-email'] ?? 'admin@genctek.meb.gov.tr'));
$adminName  = trim((string) ($options['admin-name']  ?? 'GençTek Sistem Yöneticisi'));
$adminPass  = (string) ($options['admin-pass'] ?? '');

echo "==============================================================\n";
echo "  T.C. Millî Eğitim Bakanlığı - GençTek Sertifika Otomasyonu\n";
echo "  Veritabanı Kurulum Betiği (" . strtoupper(DB_DRIVER) . ")\n";
echo "==============================================================\n\n";

try {
    $pdo = Database::getConnection();
    $schemaFile = DB_DRIVER === 'mysql'
        ? __DIR__ . '/schema_mysql.sql'
        : __DIR__ . '/schema_sqlite.sql';

    if (!is_file($schemaFile)) {
        throw new RuntimeException("Şema dosyası bulunamadı: {$schemaFile}");
    }

    $sql = file_get_contents($schemaFile);
    if ($sql === false) {
        throw new RuntimeException("Şema dosyası okunamadı: {$schemaFile}");
    }

    echo "[1/2] Şema uygulanıyor: " . basename($schemaFile) . "...\n";
    if (DB_DRIVER === 'sqlite') {
        $pdo->exec($sql);
    } else {
        $statements = array_filter(
            array_map('trim', preg_split('/;\s*[\r\n]+/', preg_replace('/^\s*--.*$/m', '', $sql)))
        );
        foreach ($statements as $stmt) {
            if ($stmt !== '') {
                $pdo->exec($stmt);
            }
        }
    }
    echo "      -> Tablolar ve merkezi ayarlar başarıyla oluşturuldu.\n";

    echo "[2/2] İlk yönetici hesabı kontrol ediliyor...\n";
    $checkStmt = $pdo->prepare('SELECT id FROM admins WHERE LOWER(username) = LOWER(:u) OR LOWER(email) = LOWER(:e) LIMIT 1');
    $checkStmt->execute([':u' => $adminUser, ':e' => $adminEmail]);

    if ($checkStmt->fetch()) {
        echo "      -> Yönetici hesabı ('{$adminUser}') zaten mevcut, atlandı.\n";
    } else {
        $generatedPass = false;
        if ($adminPass === '') {
            $adminPass = bin2hex(random_bytes(10)) . '!A9';
            $generatedPass = true;
        } elseif (strlen($adminPass) < 12) {
            throw new RuntimeException('Yönetici parolası en az 12 karakter olmalıdır.');
        }

        $insertAdmin = $pdo->prepare(
            'INSERT INTO admins (username, email, full_name, password_hash, role, is_active)
             VALUES (:username, :email, :full_name, :password_hash, :role, 1)'
        );
        $insertAdmin->execute([
            ':username'      => $adminUser,
            ':email'         => $adminEmail,
            ':full_name'     => $adminName,
            ':password_hash' => hash_admin_password($adminPass),
            ':role'          => 'superadmin',
        ]);
        echo "      -> Süper yönetici oluşturuldu.\n";
        echo "         Kullanıcı Adı : {$adminUser}\n";
        echo "         E-Posta       : {$adminEmail}\n";
        if ($generatedPass) {
            echo "         Tek Seferlik Parola : {$adminPass} (Güvenli bir yere kaydedip değiştirin!)\n";
        }
    }

    echo "\nKurulum başarıyla tamamlandı!\n";
} catch (Throwable $e) {
    fwrite(STDERR, "\n[HATA] Kurulum başarısız: " . $e->getMessage() . "\n");
    exit(1);
}
