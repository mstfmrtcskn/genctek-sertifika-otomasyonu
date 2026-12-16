<?php
declare(strict_types=1);

/**
 * T.C. Millî Eğitim Bakanlığı - GençTek Sertifika Otomasyonu
 * PDO Tabanlı Veritabanı Bağlantı Katmanı (SQLite 3 & MySQL 8+ Uyumlu)
 */

require_once __DIR__ . '/config.php';

final class Database
{
    private static ?PDO $instance = null;

    private function __construct()
    {
    }

    public static function getConnection(): PDO
    {
        if (self::$instance instanceof PDO) {
            return self::$instance;
        }

        $options = [
            PDO::ATTR_ERRMODE            => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
            PDO::ATTR_EMULATE_PREPARES   => false,
        ];

        if (DB_DRIVER === 'mysql') {
            $dsn = sprintf(
                'mysql:host=%s;port=%d;dbname=%s;charset=%s',
                DB_HOST,
                DB_PORT,
                DB_NAME,
                DB_CHARSET
            );
            $pdo = new PDO($dsn, DB_USER, DB_PASS, $options);
            $pdo->exec('SET NAMES ' . DB_CHARSET);
            $pdo->exec("SET time_zone = '+03:00'");
        } elseif (DB_DRIVER === 'sqlite') {
            $dbDir = dirname(DB_SQLITE_PATH);
            if (!is_dir($dbDir)) {
                mkdir($dbDir, 0750, true);
            }

            $isNewFile = !is_file(DB_SQLITE_PATH) || filesize(DB_SQLITE_PATH) === 0;
            $dsn = 'sqlite:' . DB_SQLITE_PATH;
            $pdo = new PDO($dsn, null, null, $options);
            $pdo->exec('PRAGMA foreign_keys = ON;');
            $pdo->exec('PRAGMA journal_mode = WAL;');
            $pdo->exec('PRAGMA synchronous = NORMAL;');
            $pdo->exec('PRAGMA busy_timeout = 5000;');

            if ($isNewFile) {
                self::bootstrapSqliteSchema($pdo);
            } else {
                self::ensureSqliteReportingColumns($pdo);
            }
        } else {
            throw new RuntimeException('Desteklenmeyen veritabanı sürücüsü: ' . DB_DRIVER);
        }

        self::$instance = $pdo;
        return self::$instance;
    }

    /**
     * Mevcut SQLite veritabanlarını veri kaybı olmadan raporlama ve erişim kodu sütunlarına yükseltir.
     */
    private static function ensureSqliteReportingColumns(PDO $pdo): void
    {
        try {
            $eventCols = array_column($pdo->query('PRAGMA table_info(events)')->fetchAll(), 'name');
            if (!empty($eventCols)) {
                if (!in_array('access_code', $eventCols, true)) {
                    $pdo->exec('ALTER TABLE events ADD COLUMN access_code TEXT DEFAULT NULL');
                }
                if (!in_array('publish_start_at', $eventCols, true)) {
                    $pdo->exec('ALTER TABLE events ADD COLUMN publish_start_at TEXT DEFAULT NULL');
                }
                if (!in_array('publish_end_at', $eventCols, true)) {
                    $pdo->exec('ALTER TABLE events ADD COLUMN publish_end_at TEXT DEFAULT NULL');
                }
            }

            $genCols = array_column($pdo->query('PRAGMA table_info(certificate_generations)')->fetchAll(), 'name');
            if (!empty($genCols)) {
                $additions = [
                    'client_ip'        => 'TEXT DEFAULT NULL',
                    'user_agent'       => 'TEXT DEFAULT NULL',
                    'browser_name'     => 'TEXT DEFAULT NULL',
                    'os_name'          => 'TEXT DEFAULT NULL',
                    'device_type'      => 'TEXT DEFAULT NULL',
                    'client_timezone'  => 'TEXT DEFAULT NULL',
                    'client_language'  => 'TEXT DEFAULT NULL',
                    'geo_city'         => 'TEXT DEFAULT NULL',
                    'geo_region'       => 'TEXT DEFAULT NULL',
                    'geo_country'      => 'TEXT DEFAULT NULL',
                    'geo_lat'          => 'REAL DEFAULT NULL',
                    'geo_lon'          => 'REAL DEFAULT NULL',
                    'location_source'  => 'TEXT DEFAULT NULL',
                    'location_summary' => 'TEXT DEFAULT NULL',
                ];
                foreach ($additions as $col => $def) {
                    if (!in_array($col, $genCols, true)) {
                        $pdo->exec("ALTER TABLE certificate_generations ADD COLUMN {$col} {$def}");
                    }
                }
            }
        } catch (Throwable) {
            // Şema henüz kurulmamışsa görmezden gel
        }
    }

    private static function bootstrapSqliteSchema(PDO $pdo): void
    {
        $schemaPath = GENCTEK_ROOT . '/database/schema_sqlite.sql';
        if (is_file($schemaPath) && is_readable($schemaPath)) {
            $sql = file_get_contents($schemaPath);
            if ($sql !== false && trim($sql) !== '') {
                $pdo->exec($sql);
            }
        }
    }

    public static function isInitialized(): bool
    {
        try {
            $pdo = self::getConnection();
            if (DB_DRIVER === 'sqlite') {
                $stmt = $pdo->query("SELECT name FROM sqlite_master WHERE type='table' AND name='certificate_generations'");
                return (bool) $stmt->fetchColumn();
            }

            $stmt = $pdo->query("SHOW TABLES LIKE 'certificate_generations'");
            return (bool) $stmt->fetchColumn();
        } catch (Throwable) {
            return false;
        }
    }
}
