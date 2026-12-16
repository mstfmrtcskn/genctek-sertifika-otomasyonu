-- =============================================================================
-- T.C. Millî Eğitim Bakanlığı - GençTek Projesi
-- Sertifika Otomasyonu Veritabanı Şeması (MySQL 8.0+ / MariaDB 10.4+ - Yayın Sürümü)
-- =============================================================================

SET NAMES utf8mb4;
SET time_zone = '+03:00';
SET FOREIGN_KEY_CHECKS = 0;

-- 1. Yöneticiler Tablosu
CREATE TABLE IF NOT EXISTS `admins` (
    `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
    `username` VARCHAR(64) NOT NULL,
    `email` VARCHAR(190) NOT NULL,
    `full_name` VARCHAR(150) NOT NULL,
    `password_hash` VARCHAR(255) NOT NULL,
    `role` ENUM('superadmin', 'editor') NOT NULL DEFAULT 'editor',
    `is_active` TINYINT(1) NOT NULL DEFAULT 1,
    `last_login_at` DATETIME DEFAULT NULL,
    `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (`id`),
    UNIQUE KEY `uq_admins_username` (`username`),
    UNIQUE KEY `uq_admins_email` (`email`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_turkish_ci;

-- 2. Merkezi Sistem, Logo, Tema ve KVKK Aydınlatma Ayarları
CREATE TABLE IF NOT EXISTS `settings` (
    `setting_key` VARCHAR(100) NOT NULL,
    `setting_value` MEDIUMTEXT DEFAULT NULL,
    `setting_group` VARCHAR(50) NOT NULL DEFAULT 'general',
    `description` VARCHAR(255) DEFAULT NULL,
    `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (`setting_key`),
    KEY `idx_settings_group` (`setting_group`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_turkish_ci;

-- 3. Sertifika Şablonları (Özel storage/templates/ deposu)
CREATE TABLE IF NOT EXISTS `certificate_templates` (
    `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
    `name` VARCHAR(150) NOT NULL,
    `description` TEXT DEFAULT NULL,
    `orientation` ENUM('landscape', 'portrait') NOT NULL DEFAULT 'landscape',
    `file_type` ENUM('pdf', 'image', 'none') NOT NULL DEFAULT 'none',
    `width_mm` DECIMAL(6,2) NOT NULL DEFAULT 297.00,
    `height_mm` DECIMAL(6,2) NOT NULL DEFAULT 210.00,
    `dpi` SMALLINT UNSIGNED NOT NULL DEFAULT 300,
    `storage_filename` VARCHAR(160) DEFAULT NULL,
    `file_mime` VARCHAR(80) DEFAULT NULL,
    `file_size_bytes` INT UNSIGNED DEFAULT NULL,
    `pdf_page_count` SMALLINT UNSIGNED DEFAULT NULL,
    `original_width_px` INT UNSIGNED DEFAULT NULL,
    `original_height_px` INT UNSIGNED DEFAULT NULL,
    `layout_json` LONGTEXT NOT NULL,
    `is_default` TINYINT(1) NOT NULL DEFAULT 0,
    `is_active` TINYINT(1) NOT NULL DEFAULT 1,
    `created_by` INT UNSIGNED DEFAULT NULL,
    `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (`id`),
    KEY `idx_templates_default` (`is_default`, `is_active`),
    CONSTRAINT `fk_templates_admin` FOREIGN KEY (`created_by`) REFERENCES `admins` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_turkish_ci;

-- 4. Sertifika Programları / Etkinlikler (draft | published | archived + tarih/saat yayın penceresi)
CREATE TABLE IF NOT EXISTS `events` (
    `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
    `template_id` INT UNSIGNED DEFAULT NULL,
    `code` VARCHAR(64) NOT NULL,
    `title` VARCHAR(220) NOT NULL,
    `subtitle` VARCHAR(255) DEFAULT NULL,
    `category` VARCHAR(80) NOT NULL DEFAULT 'Eğitim',
    `issue_date` DATE NOT NULL,
    `access_code` VARCHAR(64) DEFAULT NULL,
    `publish_start_at` DATETIME DEFAULT NULL,
    `publish_end_at` DATETIME DEFAULT NULL,
    `status` ENUM('draft', 'published', 'archived') NOT NULL DEFAULT 'draft',
    `published_at` DATETIME DEFAULT NULL,
    `archived_at` DATETIME DEFAULT NULL,
    `created_by` INT UNSIGNED DEFAULT NULL,
    `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (`id`),
    UNIQUE KEY `uq_events_code` (`code`),
    KEY `idx_events_status` (`status`),
    KEY `idx_events_window` (`status`, `publish_start_at`, `publish_end_at`),
    CONSTRAINT `fk_events_template` FOREIGN KEY (`template_id`) REFERENCES `certificate_templates` (`id`) ON DELETE SET NULL,
    CONSTRAINT `fk_events_admin` FOREIGN KEY (`created_by`) REFERENCES `admins` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_turkish_ci;

-- 5. Sertifika Üretim ve Raporlama Kayıtları (DB Düzeyinde Çift Kayıt Engeli + IP/Tarayıcı/Konum/Tarih-Saat)
CREATE TABLE IF NOT EXISTS `certificate_generations` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `event_id` INT UNSIGNED NOT NULL,
    `template_id` INT UNSIGNED NOT NULL,
    `dedup_key` CHAR(64) NOT NULL,
    `certificate_no` VARCHAR(60) NOT NULL,
    `verification_code` VARCHAR(40) NOT NULL,
    `recipient_name` VARCHAR(160) NOT NULL,
    `client_ip` VARCHAR(45) DEFAULT NULL,
    `user_agent` VARCHAR(512) DEFAULT NULL,
    `browser_name` VARCHAR(80) DEFAULT NULL,
    `os_name` VARCHAR(80) DEFAULT NULL,
    `device_type` VARCHAR(40) DEFAULT NULL,
    `client_timezone` VARCHAR(80) DEFAULT NULL,
    `client_language` VARCHAR(40) DEFAULT NULL,
    `geo_city` VARCHAR(100) DEFAULT NULL,
    `geo_region` VARCHAR(100) DEFAULT NULL,
    `geo_country` VARCHAR(100) DEFAULT NULL,
    `geo_lat` DECIMAL(10,6) DEFAULT NULL,
    `geo_lon` DECIMAL(10,6) DEFAULT NULL,
    `location_source` VARCHAR(30) DEFAULT NULL,
    `location_summary` VARCHAR(220) DEFAULT NULL,
    `status` ENUM('ready') NOT NULL DEFAULT 'ready',
    `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (`id`),
    UNIQUE KEY `uq_gen_event_dedup` (`event_id`, `dedup_key`),
    UNIQUE KEY `uq_gen_cert_no` (`certificate_no`),
    UNIQUE KEY `uq_gen_ver_code` (`verification_code`),
    KEY `idx_gen_event` (`event_id`),
    KEY `idx_gen_created` (`created_at`),
    CONSTRAINT `fk_gen_event` FOREIGN KEY (`event_id`) REFERENCES `events` (`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_gen_template` FOREIGN KEY (`template_id`) REFERENCES `certificate_templates` (`id`) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_turkish_ci;

-- 6. Kişisel Bilgi İçermeyen, Tahmin Edilemez ve Süreli İndirme Belirteçleri
CREATE TABLE IF NOT EXISTS `download_tokens` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `generation_id` BIGINT UNSIGNED NOT NULL,
    `token_hash` CHAR(64) NOT NULL,
    `expires_at_ts` BIGINT UNSIGNED NOT NULL,
    `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (`id`),
    UNIQUE KEY `uq_token_hash` (`token_hash`),
    KEY `idx_tokens_generation` (`generation_id`),
    KEY `idx_tokens_expires` (`expires_at_ts`),
    CONSTRAINT `fk_tokens_generation` FOREIGN KEY (`generation_id`) REFERENCES `certificate_generations` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_turkish_ci;

-- 7. Başarılı İndirme İsteği Kayıtları (PDF ve PNG ayrı ayrı kaydedilir)
CREATE TABLE IF NOT EXISTS `download_requests` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `generation_id` BIGINT UNSIGNED NOT NULL,
    `token_id` BIGINT UNSIGNED NOT NULL,
    `format` ENUM('pdf', 'png') NOT NULL,
    `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (`id`),
    KEY `idx_dl_req_gen` (`generation_id`),
    CONSTRAINT `fk_dl_req_gen` FOREIGN KEY (`generation_id`) REFERENCES `certificate_generations` (`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_dl_req_token` FOREIGN KEY (`token_id`) REFERENCES `download_tokens` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_turkish_ci;

-- 8. Hız Sınırı Kayıtları
CREATE TABLE IF NOT EXISTS `rate_limits` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `bucket` VARCHAR(60) NOT NULL,
    `key_hash` CHAR(64) NOT NULL,
    `created_at_ts` BIGINT UNSIGNED NOT NULL,
    `expires_at` BIGINT UNSIGNED NOT NULL,
    PRIMARY KEY (`id`),
    KEY `idx_rate_limits_lookup` (`bucket`, `key_hash`, `created_at_ts`),
    KEY `idx_rate_limits_expires` (`expires_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_turkish_ci;

-- 9. Teknik Denetim Kayıtları (Katılımcı ad soyadı yazılmaz)
CREATE TABLE IF NOT EXISTS `audit_logs` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `admin_id` INT UNSIGNED DEFAULT NULL,
    `action` VARCHAR(80) NOT NULL,
    `entity_type` VARCHAR(60) DEFAULT NULL,
    `entity_id` BIGINT UNSIGNED DEFAULT NULL,
    `details_json` LONGTEXT DEFAULT NULL,
    `ip_hash` CHAR(64) DEFAULT NULL,
    `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (`id`),
    KEY `idx_audit_logs_action` (`action`),
    CONSTRAINT `fk_audit_logs_admin` FOREIGN KEY (`admin_id`) REFERENCES `admins` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_turkish_ci;

SET FOREIGN_KEY_CHECKS = 1;

-- =============================================================================
-- Merkezi Ayarlar
-- =============================================================================
INSERT IGNORE INTO `settings` (`setting_key`, `setting_value`, `setting_group`, `description`) VALUES
('institution_name', 'T.C. Millî Eğitim Bakanlığı - GençTek Projesi', 'branding', 'Üst ve alt bilgi alanlarında görünen resmi kurum adı'),
('project_short_name', 'GençTek', 'branding', 'Proje kısa adı'),
('app_title', 'GençTek Sertifika Otomasyonu', 'branding', 'Tarayıcı sekmesi ve sistem başlığı'),
('brand_logo_path', '', 'branding', 'Yönetici tarafından yüklenen onaylı GençTek logosu'),
('theme_palette_source', 'provided', 'theme', 'Renk paleti kaynağı: provided | derived_from_logo | custom'),
('theme_primary', '#C4161C', 'theme', 'GençTek ana marka kırmızısı'),
('theme_secondary', '#414042', 'theme', 'GençTek antrasit başlık ve kontrast rengi'),
('theme_accent_cyan', '#A81318', 'theme', 'Marka koyu kırmızı vurgu / hover rengi'),
('theme_accent_orange', '#E35056', 'theme', 'Yumuşak kırmızı vurgu rengi'),
('theme_background', '#FFFFFF', 'theme', 'Sayfa zemin rengi'),
('theme_surface', '#FFFFFF', 'theme', 'Kart yüzey rengi'),
('kvkk_notice_title', 'Kişisel Verilerin Korunması Hakkında Aydınlatma Metni', 'legal', 'Katılımcı sayfasındaki aydınlatma metni başlığı'),
('kvkk_notice_text', '', 'legal', 'Kurumun onaylı KVKK aydınlatma metni'),
('certificate_prefix', 'MEB-GT', 'certificate', 'Sertifika numarası ön eki'),
('verification_prefix', 'GT', 'certificate', 'Doğrulama kodu ön eki');

-- =============================================================================
-- Varsayılan A4 Şablon Kayıtları
-- =============================================================================
INSERT IGNORE INTO `certificate_templates` (
    `id`, `name`, `description`, `orientation`, `file_type`, `width_mm`, `height_mm`, `dpi`, `storage_filename`, `layout_json`, `is_default`, `is_active`
) VALUES (
    1,
    'A4 Yatay Sertifika Şablonu (297x210 mm)',
    'Yüklenen yatay PDF veya yüksek çözünürlüklü görsel şablon üzerine ad soyadı baskı hizalamasıyla ekler.',
    'landscape',
    'none',
    297.00,
    210.00,
    300,
    NULL,
    '{"nameField":{"xMm":148.5,"yMm":105.0,"maxWidthMm":210.0,"fontSizePt":32,"minFontSizePt":14,"fontWeight":"bold","color":"#0F172A","align":"center","textTransform":"none"},"extraFields":{"certificateNo":{"enabled":false,"xMm":24.0,"yMm":194.0,"maxWidthMm":95.0,"fontSizePt":9,"minFontSizePt":7,"fontWeight":"normal","color":"#475569","align":"left","prefix":"Belge No: "},"issueDate":{"enabled":false,"xMm":273.0,"yMm":194.0,"maxWidthMm":65.0,"fontSizePt":10,"minFontSizePt":8,"fontWeight":"normal","color":"#334155","align":"right","prefix":""}},"preserveTemplateAspectRatio":true}',
    1,
    1
);

INSERT IGNORE INTO `certificate_templates` (
    `id`, `name`, `description`, `orientation`, `file_type`, `width_mm`, `height_mm`, `dpi`, `storage_filename`, `layout_json`, `is_default`, `is_active`
) VALUES (
    2,
    'A4 Dikey Sertifika Şablonu (210x297 mm)',
    'Yüklenen dikey PDF veya yüksek çözünürlüklü görsel şablon üzerine ad soyadı baskı hizalamasıyla ekler.',
    'portrait',
    'none',
    210.00,
    297.00,
    300,
    NULL,
    '{"nameField":{"xMm":105.0,"yMm":148.5,"maxWidthMm":156.0,"fontSizePt":30,"minFontSizePt":14,"fontWeight":"bold","color":"#0F172A","align":"center","textTransform":"none"},"extraFields":{"certificateNo":{"enabled":false,"xMm":20.0,"yMm":278.0,"maxWidthMm":85.0,"fontSizePt":9,"minFontSizePt":7,"fontWeight":"normal","color":"#475569","align":"left","prefix":"Belge No: "},"issueDate":{"enabled":false,"xMm":190.0,"yMm":278.0,"maxWidthMm":60.0,"fontSizePt":10,"minFontSizePt":8,"fontWeight":"normal","color":"#334155","align":"right","prefix":""}},"preserveTemplateAspectRatio":true}',
    0,
    1
);
