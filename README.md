# T.C. Millî Eğitim Bakanlığı - GençTek Sertifika Otomasyonu

MEB **GençTek** projesi kapsamındaki eğitim, atölye ve etkinlikler için geliştirilen, baskıya uygun, veri minimizasyonlu ve güvenlik sertleştirmeli dijital **Sertifika Otomasyonu** uygulaması.

---

## 1. Sunucu Gereksinimleri ve Ortam Yapılandırması

- **PHP:** 8.1+ (`pdo_sqlite` veya `pdo_mysql`, `fileinfo`, `mbstring`, `zlib`, `openssl`)
- **Web Sunucusu:** Apache (`mod_rewrite`, `mod_headers` etkin) veya eşdeğer Nginx kuralı (`config/`, `database/`, `includes/`, `storage/`, `tests/` dizinlerine doğrudan erişim kapalı)
- **Tarayıcı Baskı Motoru:** Yerel `assets/vendor/` (`pdf-lib`, `@pdf-lib/fontkit`, `pdf.js`) ve `assets/fonts/NotoSans-*.ttf`

Ortam dosyasını oluşturun:
```bash
cp .env.example .env
```

Üretim sunucusunda `.env` içinde mutlaka şu değerleri güncelleyin:
```dotenv
APP_ENV=production
APP_DEBUG=false
APP_URL=https://sertifika.kurum.gov.tr
APP_SECRET_KEY=<openssl rand -hex 32 ile üretilen 64 karakterlik anahtar>
```
> `APP_ENV=production` aktifken HTTPS zorunlu olur, HSTS başlığı eklenir ve oturum çerezleri `__Host-` önekiyle `Secure`, `HttpOnly`, `SameSite=Lax` bayraklarıyla gönderilir.

---

## 2. İlk Yönetici Hesabını Oluşturma

Kurulum betiği güvenlik nedeniyle yalnızca komut satırından (CLI) çalışır. Parola en az 12 karakter olmalı ve Argon2id (desteklenmiyorsa Bcrypt cost=12) ile karmalanır:

```bash
php database/install.php \
  --admin-user=admin \
  --admin-email=admin@meb.gov.tr \
  --admin-name="GençTek Sistem Yöneticisi" \
  --admin-pass="GucluEnAz12KarakterParola!2026"
```

*(Parola parametresi verilmezse betik tek seferlik güçlü bir rastgele parola üretip ekrana yazar.)*

---

## 3. Onaylı Logo, Tema Renkleri ve Aydınlatma Metnini Değiştirme

### Onaylı GençTek Logosunu Ekleme / Değiştirme
Sistemde onaylı logo dosyası eksikse sahte bir logo çizilmez. Onaylı logoyu iki yoldan biriyle ekleyebilirsiniz:
1. **Yönetim Paneli (Önerilen):** `admin/login.php` üzerinden giriş yapıp **Logo, Tema & Aydınlatma Metni** sekmesinden `PNG`, `SVG` veya `WebP` formatındaki onaylı logoyu yükleyin (`uploads/branding/` altına rastgele adla kaydedilir ve `settings.brand_logo_path` güncellenir).
2. **Dosya Sistemi:** Onaylı logo dosyasını doğrudan `assets/img/logo.png` (veya `logo.svg` / `logo.webp`) konumuna yerleştirin.

### Merkezi Tema Renklerini ve Aydınlatma Metnini Değiştirme
- **Yönetim Paneli → Logo, Tema & Aydınlatma Metni** sekmesinden ana lacivert, kurumsal ikincil, turkuaz, turuncu ve zemin renklerini değiştirebilir, yüklü logodan geçici palet önerebilir veya varsayılan GençTek paletine sıfırlayabilirsiniz.
- Aynı sekmedeki **Katılımcı Sayfası KVKK Aydınlatma Metni** alanına kurumun onaylı aydınlatma metnini yapıştırıp kaydettiğinizde katılımcı sayfasında (`index.php`) otomatik olarak gösterilir.

---

## 4. Şablon Yükleme ve Baskı Önizlemesi

1. **Yönetim Paneli → Şablon & Baskı Önizleme** sekmesine geçin.
2. **A4 Sayfa Yönü** seçin:
   - Yatay A4 (`297 × 210 mm`, PNG `3508 × 2480 px @ 300 DPI`)
   - Dikey A4 (`210 × 297 mm`, PNG `2480 × 3508 px @ 300 DPI`)
3. **Şablon Dosyası** seçin:
   - **PDF Şablon:** Sunucu kesinlikle **1 sayfa**, şifresiz ve geçerli `%PDF-`/`%%EOF` içeriği arar; çıktı PDF'de özgün vektör sayfa içeriği korunur.
   - **Görsel Şablon (`PNG`, `JPG`, `WebP`):** Sunucu MIME, ikili imza ve piksel alt/üst sınırlarını (`200–10000 px`, `≤64 MP`) doğrular. 300 DPI altındaki görseller baskı önizlemesinde uyarı verir.
4. Dosyalar herkese açık `uploads/` yerine erişime kapalı `storage/templates/` deposuna 192-bit rastgele dosya adıyla kaydedilir.
5. `X (mm)`, `Y Taban (mm)`, `Maks. Genişlik (mm)`, `Punto` ve `Min. Punto` ayarlarını yapıp `"Çağrı Işık"`, `"İpek Şenöz"` ve uzun çift soyadlarla önizleme/PDF/PNG testlerini kontrol ederek **Şablonu ve Yerleşimi Kaydet** butonuna basın.

---

## 5. Sertifika Programı Oluşturma, Yayımlama ve Arşivleme

1. **Yönetim Paneli → Programlar & Yayımlama** sekmesinde yeni bir program oluşturun (güvenli varsayılan olarak **Taslak** oluşur; taslak bağlantıları katılımcılara kapalıdır).
2. Geçerli şablon dosyasının atandığından emin olduktan sonra **Yayımla** butonuna basın.
3. Oluşan **Katılımcı Bağlantısını** (`index.php?e=<program_kodu>`) katılımcılarla paylaşın. Katılımcılar yalnızca **Ad Soyad** girerek sertifika üretir; indirme bağlantıları kişisel bilgi içermeyen 15 dakikalık süreli belirteçlerle (`download.php?token=<64-hex>`) çalışır.
4. Program tamamlandığında **Arşivle** butonuna basarak hem yeni üretimleri hem de mevcut indirme belirteçlerini anında kapatabilirsiniz.

---

## 6. Veritabanı ve Şablonları Yedekleme / Geri Yükleme

Yedeklemede **veritabanı** ile **özel şablon deposu (`storage/templates/`)** ve **logo deposu (`uploads/branding/`)** birlikte alınmalıdır.

### Yedekleme (SQLite Varsayılan Kurulum)
```bash
BACKUP_DIR="backups/$(date +%Y%m%d_%H%M%S)"
mkdir -p "$BACKUP_DIR"

# 1) SQLite veritabanının tutarlı çevrim içi yedeği (WAL güvenli)
sqlite3 database/genctek_sertifika.sqlite ".backup '$BACKUP_DIR/genctek_sertifika.sqlite'"

# 2) Özel şablon dosyaları ve onaylı logo/tema varlıkları
tar -czf "$BACKUP_DIR/storage_and_branding.tar.gz" storage/templates uploads/branding .env
```

### Yedekleme (MySQL Kurulum)
```bash
BACKUP_DIR="backups/$(date +%Y%m%d_%H%M%S)"
mkdir -p "$BACKUP_DIR"

mysqldump --single-transaction --routines --triggers \
  -u "$DB_USER" -p "$DB_NAME" > "$BACKUP_DIR/genctek_sertifika.sql"

tar -czf "$BACKUP_DIR/storage_and_branding.tar.gz" storage/templates uploads/branding .env
```

### Geri Yükleme (SQLite)
```bash
# Bakım sırasında eski veritabanını yedekleyip geri yükleyin
cp "$BACKUP_DIR/genctek_sertifika.sqlite" database/genctek_sertifika.sqlite
rm -f database/genctek_sertifika.sqlite-wal database/genctek_sertifika.sqlite-shm
tar -xzf "$BACKUP_DIR/storage_and_branding.tar.gz" -C .
chmod 640 database/genctek_sertifika.sqlite storage/templates/*
```

### Geri Yükleme (MySQL)
```bash
mysql -u "$DB_USER" -p "$DB_NAME" < "$BACKUP_DIR/genctek_sertifika.sql"
tar -xzf "$BACKUP_DIR/storage_and_branding.tar.gz" -C .
```

---

## 7. Yayın Öncesi Güvenlik ve Uçtan Uca Test Komutu (PHP 8+ Sunucuda)

Hedef PHP 8+ sunucuda tüm güvenlik ve iş akışı senaryolarını doğrulamak için:
```bash
php tests/security_smoke_test.php
```
