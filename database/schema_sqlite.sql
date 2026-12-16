-- =============================================================================
-- T.C. Millî Eğitim Bakanlığı - GençTek Projesi
-- Sertifika Otomasyonu Veritabanı Şeması (SQLite 3 - Yayın Sürümü)
-- =============================================================================

PRAGMA foreign_keys = ON;
PRAGMA encoding = "UTF-8";

-- 1. Yöneticiler Tablosu (Argon2id / Bcrypt parola karması)
CREATE TABLE IF NOT EXISTS admins (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE,
    email TEXT NOT NULL UNIQUE,
    full_name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'editor' CHECK (role IN ('superadmin', 'editor')),
    is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
    last_login_at TEXT DEFAULT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

-- 2. Merkezi Kurumsal Görünüm, Logo, Tema ve KVKK Aydınlatma Ayarları
CREATE TABLE IF NOT EXISTS settings (
    setting_key TEXT PRIMARY KEY,
    setting_value TEXT DEFAULT NULL,
    setting_group TEXT NOT NULL DEFAULT 'general',
    description TEXT DEFAULT NULL,
    updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

-- 3. Sertifika Şablonları (Özel storage/templates/ deposu + PDF sayfa & görsel ölçü meta verileri)
CREATE TABLE IF NOT EXISTS certificate_templates (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    description TEXT DEFAULT NULL,
    orientation TEXT NOT NULL DEFAULT 'landscape' CHECK (orientation IN ('landscape', 'portrait')),
    file_type TEXT NOT NULL DEFAULT 'none' CHECK (file_type IN ('pdf', 'image', 'none')),
    width_mm REAL NOT NULL DEFAULT 297.0,
    height_mm REAL NOT NULL DEFAULT 210.0,
    dpi INTEGER NOT NULL DEFAULT 300,
    storage_filename TEXT DEFAULT NULL,
    file_mime TEXT DEFAULT NULL,
    file_size_bytes INTEGER DEFAULT NULL,
    pdf_page_count INTEGER DEFAULT NULL,
    original_width_px INTEGER DEFAULT NULL,
    original_height_px INTEGER DEFAULT NULL,
    layout_json TEXT NOT NULL,
    is_default INTEGER NOT NULL DEFAULT 0 CHECK (is_default IN (0, 1)),
    is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
    created_by INTEGER DEFAULT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
    FOREIGN KEY (created_by) REFERENCES admins(id) ON DELETE SET NULL
);

-- 4. Sertifika Programları / Etkinlikler (draft | published | archived + tarih/saat yayın penceresi)
CREATE TABLE IF NOT EXISTS events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    template_id INTEGER DEFAULT NULL,
    code TEXT NOT NULL UNIQUE,
    title TEXT NOT NULL,
    subtitle TEXT DEFAULT NULL,
    category TEXT NOT NULL DEFAULT 'Eğitim',
    issue_date TEXT NOT NULL,
    access_code TEXT DEFAULT NULL,
    publish_start_at TEXT DEFAULT NULL,
    publish_end_at TEXT DEFAULT NULL,
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'archived')),
    published_at TEXT DEFAULT NULL,
    archived_at TEXT DEFAULT NULL,
    created_by INTEGER DEFAULT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
    FOREIGN KEY (template_id) REFERENCES certificate_templates(id) ON DELETE SET NULL,
    FOREIGN KEY (created_by) REFERENCES admins(id) ON DELETE SET NULL
);

-- 5. Sertifika Üretim ve Raporlama Kayıtları (DB düzeyinde çift üretim engeli + IP/Tarayıcı/Konum/Tarih-Saat)
CREATE TABLE IF NOT EXISTS certificate_generations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    event_id INTEGER NOT NULL,
    template_id INTEGER NOT NULL,
    dedup_key TEXT NOT NULL,
    certificate_no TEXT NOT NULL UNIQUE,
    verification_code TEXT NOT NULL UNIQUE,
    recipient_name TEXT NOT NULL,
    client_ip TEXT DEFAULT NULL,
    user_agent TEXT DEFAULT NULL,
    browser_name TEXT DEFAULT NULL,
    os_name TEXT DEFAULT NULL,
    device_type TEXT DEFAULT NULL,
    client_timezone TEXT DEFAULT NULL,
    client_language TEXT DEFAULT NULL,
    geo_city TEXT DEFAULT NULL,
    geo_region TEXT DEFAULT NULL,
    geo_country TEXT DEFAULT NULL,
    geo_lat REAL DEFAULT NULL,
    geo_lon REAL DEFAULT NULL,
    location_source TEXT DEFAULT NULL,
    location_summary TEXT DEFAULT NULL,
    status TEXT NOT NULL DEFAULT 'ready' CHECK (status IN ('ready')),
    created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
    UNIQUE (event_id, dedup_key),
    FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE,
    FOREIGN KEY (template_id) REFERENCES certificate_templates(id) ON DELETE RESTRICT
);

-- 6. Kişisel Bilgi İçermeyen, Tahmin Edilemez ve Süreli İndirme Belirteçleri
CREATE TABLE IF NOT EXISTS download_tokens (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    generation_id INTEGER NOT NULL,
    token_hash TEXT NOT NULL UNIQUE,
    expires_at_ts INTEGER NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
    FOREIGN KEY (generation_id) REFERENCES certificate_generations(id) ON DELETE CASCADE
);

-- 7. Başarılı İndirme İsteği Kayıtları (PDF ve PNG indirmeleri ayrı ayrı kaydedilir)
CREATE TABLE IF NOT EXISTS download_requests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    generation_id INTEGER NOT NULL,
    token_id INTEGER NOT NULL,
    format TEXT NOT NULL CHECK (format IN ('pdf', 'png')),
    created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
    FOREIGN KEY (generation_id) REFERENCES certificate_generations(id) ON DELETE CASCADE,
    FOREIGN KEY (token_id) REFERENCES download_tokens(id) ON DELETE CASCADE
);

-- 8. Hız Sınırı Kayıtları (Başarısız Giriş & Üretim İsteği Koruması)
CREATE TABLE IF NOT EXISTS rate_limits (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    bucket TEXT NOT NULL,
    key_hash TEXT NOT NULL,
    created_at_ts INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
);

-- 9. Teknik Denetim Kayıtları (ÖNEMLİ: Katılımcı ad soyadı hiçbir zaman buraya yazılmaz)
CREATE TABLE IF NOT EXISTS audit_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    admin_id INTEGER DEFAULT NULL,
    action TEXT NOT NULL,
    entity_type TEXT DEFAULT NULL,
    entity_id INTEGER DEFAULT NULL,
    details_json TEXT DEFAULT NULL,
    ip_hash TEXT DEFAULT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
    FOREIGN KEY (admin_id) REFERENCES admins(id) ON DELETE SET NULL
);

-- =============================================================================
-- İndeksler
-- =============================================================================
CREATE INDEX IF NOT EXISTS idx_events_status ON events(status);
CREATE INDEX IF NOT EXISTS idx_events_code ON events(code);
CREATE INDEX IF NOT EXISTS idx_generations_event ON certificate_generations(event_id);
CREATE INDEX IF NOT EXISTS idx_tokens_generation ON download_tokens(generation_id);
CREATE INDEX IF NOT EXISTS idx_tokens_expires ON download_tokens(expires_at_ts);
CREATE INDEX IF NOT EXISTS idx_download_requests_gen ON download_requests(generation_id);
CREATE INDEX IF NOT EXISTS idx_rate_limits_lookup ON rate_limits(bucket, key_hash, created_at_ts);
CREATE INDEX IF NOT EXISTS idx_rate_limits_expires ON rate_limits(expires_at);
CREATE INDEX IF NOT EXISTS idx_audit_logs_action ON audit_logs(action);

-- =============================================================================
-- Merkezi Ayarlar (Kurumsal Kimlik, Logo, Tema ve KVKK Aydınlatma Metni)
-- =============================================================================
INSERT OR IGNORE INTO settings (setting_key, setting_value, setting_group, description) VALUES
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
('kvkk_notice_text', '', 'legal', 'Kurumun onaylı KVKK aydınlatma metni (Yönetim Paneli -> Logo & Tema Ayarları bölümünden eklenir)'),
('certificate_prefix', 'MEB-GT', 'certificate', 'Sertifika numarası ön eki'),
('verification_prefix', 'GT', 'certificate', 'Doğrulama kodu ön eki');

-- =============================================================================
-- Varsayılan A4 Şablon Kayıtları (Dosya yönetici tarafından yüklenene kadar pasif/boş)
-- =============================================================================
INSERT OR IGNORE INTO certificate_templates (
    id, name, description, orientation, file_type, width_mm, height_mm, dpi, storage_filename, layout_json, is_default, is_active
) VALUES (
    1,
    'A4 Yatay Sertifika Şablonu (297x210 mm)',
    'Yüklenen yatay PDF veya yüksek çözünürlüklü görsel şablon üzerine ad soyadı baskı hizalamasıyla ekler.',
    'landscape',
    'none',
    297.0,
    210.0,
    300,
    NULL,
    '{"nameField":{"xMm":148.5,"yMm":105.0,"maxWidthMm":210.0,"fontSizePt":32,"minFontSizePt":14,"fontWeight":"bold","color":"#0F172A","align":"center","textTransform":"none"},"extraFields":{"certificateNo":{"enabled":false,"xMm":24.0,"yMm":194.0,"maxWidthMm":95.0,"fontSizePt":9,"minFontSizePt":7,"fontWeight":"normal","color":"#475569","align":"left","prefix":"Belge No: "},"issueDate":{"enabled":false,"xMm":273.0,"yMm":194.0,"maxWidthMm":65.0,"fontSizePt":10,"minFontSizePt":8,"fontWeight":"normal","color":"#334155","align":"right","prefix":""}},"preserveTemplateAspectRatio":true}',
    1,
    1
);

INSERT OR IGNORE INTO certificate_templates (
    id, name, description, orientation, file_type, width_mm, height_mm, dpi, storage_filename, layout_json, is_default, is_active
) VALUES (
    2,
    'A4 Dikey Sertifika Şablonu (210x297 mm)',
    'Yüklenen dikey PDF veya yüksek çözünürlüklü görsel şablon üzerine ad soyadı baskı hizalamasıyla ekler.',
    'portrait',
    'none',
    210.0,
    297.0,
    300,
    NULL,
    '{"nameField":{"xMm":105.0,"yMm":148.5,"maxWidthMm":156.0,"fontSizePt":30,"minFontSizePt":14,"fontWeight":"bold","color":"#0F172A","align":"center","textTransform":"none"},"extraFields":{"certificateNo":{"enabled":false,"xMm":20.0,"yMm":278.0,"maxWidthMm":85.0,"fontSizePt":9,"minFontSizePt":7,"fontWeight":"normal","color":"#475569","align":"left","prefix":"Belge No: "},"issueDate":{"enabled":false,"xMm":190.0,"yMm":278.0,"maxWidthMm":60.0,"fontSizePt":10,"minFontSizePt":8,"fontWeight":"normal","color":"#334155","align":"right","prefix":""}},"preserveTemplateAspectRatio":true}',
    0,
    1
);
