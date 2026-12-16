<?php
declare(strict_types=1);

/**
 * T.C. Millî Eğitim Bakanlığı - GençTek Sertifika Otomasyonu
 * Sunucu Tarafı Sıkı Şablon Dosya Doğrulayıcı
 *
 * Kontroller:
 * 1. Dosya uzantısı izin listesi (pdf, png, jpg, jpeg, webp)
 * 2. Dosya boyutu sınırları (> 0 ve <= MAX_TEMPLATE_UPLOAD_BYTES)
 * 3. finfo MIME türü ile uzantının birebir uyuşması
 * 4. İkili dosya başlığı (magic bytes) doğrulaması
 * 5. PDF: %PDF- başlığı, %%EOF sonu, şifresiz olma ve kesin sayfa sayısı == 1 doğrulaması
 * 6. Görsel: getimagesize() ile gerçek tip ve piksel alt/üst sınırları (decompression bomb koruması)
 */

require_once __DIR__ . '/../config/config.php';

/**
 * Saf PHP ile PDF sayfa sayısını belirler (FlateDecode ObjStm destekli).
 */
function count_pdf_pages_server_side(string $filePath): int
{
    $raw = file_get_contents($filePath);
    if ($raw === false || strlen($raw) < 16) {
        return 0;
    }

    // Şifreli PDF'leri reddet (istemci tarafı pdf-lib gömmesi şifreli PDF'de başarısız olur)
    if (preg_match('/\/Encrypt\s+(\d+\s+\d+\s+R|<<)/', $raw) === 1) {
        return -1; // Şifreli PDF işareti
    }

    // 1. Doğrudan sıkıştırılmamış PDF içeriğinde /Type /Pages -> /Count N ara
    $counts = [];
    if (preg_match_all('/<<(?:(?!>>).)*?\/Type\s*\/Pages\b(?:(?!>>).)*?>>/s', $raw, $pagesDicts)) {
        foreach ($pagesDicts[0] as $dict) {
            if (preg_match('/\/Count\s+(\d+)/', $dict, $m)) {
                $counts[] = (int) $m[1];
            }
        }
    }

    // 2. Doğrudan yaprak /Type /Page nesnelerini say (/Pages hariç)
    $leafCount = preg_match_all('/\/Type\s*\/Page\b(?!s)/', $raw);

    // 3. Eğer PDF 1.5+ sıkıştırılmış ObjStm kullanıyorsa FlateDecode akışlarını açıp kontrol et
    if (empty($counts) && $leafCount === 0 && function_exists('gzuncompress')) {
        if (preg_match_all('/stream\r?\n(.*?)\r?\nendstream/s', $raw, $streams)) {
            foreach ($streams[1] as $streamData) {
                $inflated = @gzuncompress($streamData);
                if ($inflated === false) {
                    $inflated = @gzinflate(substr($streamData, 2));
                }
                if (!is_string($inflated) || $inflated === '') {
                    continue;
                }
                if (preg_match_all('/<<(?:(?!>>).)*?\/Type\s*\/Pages\b(?:(?!>>).)*?>>/s', $inflated, $inPages)) {
                    foreach ($inPages[0] as $dict) {
                        if (preg_match('/\/Count\s+(\d+)/', $dict, $m)) {
                            $counts[] = (int) $m[1];
                        }
                    }
                }
                $leafCount += (int) preg_match_all('/\/Type\s*\/Page\b(?!s)/', $inflated);
            }
        }
    }

    if (!empty($counts)) {
        return max($counts);
    }

    return (int) $leafCount;
}

/**
 * Yüklenen şablon dosyasını sunucu tarafında çok katmanlı olarak doğrular.
 *
 * @return array{
 *   valid: bool,
 *   error?: string,
 *   file_type?: string,
 *   canonical_ext?: string,
 *   mime?: string,
 *   size_bytes?: int,
 *   pdf_page_count?: ?int,
 *   width_px?: ?int,
 *   height_px?: ?int
 * }
 */
function validate_uploaded_template_file(array $file, bool $requireHttpUpload = true): array
{
    if (($file['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK) {
        return ['valid' => false, 'error' => 'Dosya yükleme hatası oluştu (kod: ' . (int) ($file['error'] ?? -1) . ').'];
    }

    $tmpPath  = (string) ($file['tmp_name'] ?? '');
    $origName = (string) ($file['name'] ?? '');
    $size     = (int) ($file['size'] ?? 0);

    if ($tmpPath === '' || !is_file($tmpPath) || !is_readable($tmpPath)) {
        return ['valid' => false, 'error' => 'Yüklenen geçici dosya okunamadı.'];
    }
    if ($requireHttpUpload && !is_uploaded_file($tmpPath)) {
        return ['valid' => false, 'error' => 'Geçersiz dosya yükleme kaynağı.'];
    }

    $actualSize = filesize($tmpPath);
    if ($actualSize === false || $actualSize <= 0 || $size <= 0 || $actualSize > MAX_TEMPLATE_UPLOAD_BYTES) {
        $maxMb = (int) round(MAX_TEMPLATE_UPLOAD_BYTES / (1024 * 1024));
        return ['valid' => false, 'error' => "Şablon dosyası boş olamaz ve en fazla {$maxMb} MB olabilir."];
    }

    // 1. Uzantı kontrolü
    $ext = strtolower(pathinfo($origName, PATHINFO_EXTENSION));
    if ($ext === '' || !isset(ALLOWED_TEMPLATE_TYPES[$ext])) {
        return ['valid' => false, 'error' => 'Geçersiz dosya uzantısı. Yalnızca PDF, PNG, JPG veya WebP şablonları kabul edilir.'];
    }

    // 2. İçerik MIME türü kontrolü (uzantı ile birebir eşleşmeli)
    $finfo = new finfo(FILEINFO_MIME_TYPE);
    $detectedMime = (string) $finfo->file($tmpPath);
    if (!in_array($detectedMime, ALLOWED_TEMPLATE_TYPES[$ext], true)) {
        return ['valid' => false, 'error' => 'Dosya içeriği uzantısıyla uyuşmuyor. Lütfen gerçek bir PDF veya görsel şablon yükleyin.'];
    }

    // 3. Magic bytes (ikili dosya imzası) kontrolü
    $head = file_get_contents($tmpPath, false, null, 0, 16);
    if ($head === false || strlen($head) < 8) {
        return ['valid' => false, 'error' => 'Dosya başlığı doğrulanamadı.'];
    }

    if ($ext === 'pdf') {
        if (!str_starts_with($head, '%PDF-')) {
            return ['valid' => false, 'error' => 'Geçersiz PDF dosya imzası.'];
        }

        // Son 1024 baytta %%EOF kontrolü
        $tailOffset = max(0, $actualSize - 1024);
        $tail = file_get_contents($tmpPath, false, null, $tailOffset);
        if ($tail === false || !str_contains($tail, '%%EOF')) {
            return ['valid' => false, 'error' => 'Bozuk veya eksik PDF dosyası (%%EOF bulunamadı).'];
        }

        // PDF sayfa sayısı doğrulaması (Kesinlikle 1 sayfa olmalı!)
        $pageCount = count_pdf_pages_server_side($tmpPath);
        if ($pageCount === -1) {
            return ['valid' => false, 'error' => 'Parola korumalı/şifreli PDF şablonları desteklenmez.'];
        }
        if ($pageCount !== 1) {
            return [
                'valid' => false,
                'error' => $pageCount < 1
                    ? 'PDF şablonunun sayfa sayısı doğrulanamadı.'
                    : "Yalnızca tek sayfalık (1 sayfa) PDF şablonları kabul edilir (yüklenen dosya: {$pageCount} sayfa).",
            ];
        }

        return [
            'valid'          => true,
            'file_type'      => 'pdf',
            'canonical_ext'  => 'pdf',
            'mime'           => 'application/pdf',
            'size_bytes'     => (int) $actualSize,
            'pdf_page_count' => 1,
            'width_px'       => null,
            'height_px'      => null,
        ];
    }

    // Görsel şablon doğrulaması (PNG, JPG, WebP)
    $magicOk = match ($ext) {
        'png'         => str_starts_with($head, "\x89PNG\r\n\x1a\n"),
        'jpg', 'jpeg' => str_starts_with($head, "\xFF\xD8\xFF"),
        'webp'        => str_starts_with($head, 'RIFF') && substr($head, 8, 4) === 'WEBP',
        default       => false,
    };

    if (!$magicOk) {
        return ['valid' => false, 'error' => 'Görsel dosya imzası (magic bytes) doğrulanamadı.'];
    }

    $imgInfo = @getimagesize($tmpPath);
    if ($imgInfo === false || empty($imgInfo[0]) || empty($imgInfo[1])) {
        return ['valid' => false, 'error' => 'Görsel ölçüleri okunamadı; dosya bozuk olabilir.'];
    }

    $expectedType = match ($ext) {
        'png'         => IMAGETYPE_PNG,
        'jpg', 'jpeg' => IMAGETYPE_JPEG,
        'webp'        => IMAGETYPE_WEBP,
        default       => 0,
    };

    if ((int) $imgInfo[2] !== $expectedType) {
        return ['valid' => false, 'error' => 'Görsel biçimi dosya uzantısıyla uyuşmuyor.'];
    }

    $widthPx  = (int) $imgInfo[0];
    $heightPx = (int) $imgInfo[1];

    if ($widthPx < TEMPLATE_MIN_IMAGE_PX || $heightPx < TEMPLATE_MIN_IMAGE_PX) {
        return ['valid' => false, 'error' => 'Görsel ölçüleri çok küçük (en az ' . TEMPLATE_MIN_IMAGE_PX . '×' . TEMPLATE_MIN_IMAGE_PX . ' px olmalıdır).'];
    }
    if ($widthPx > TEMPLATE_MAX_IMAGE_PX || $heightPx > TEMPLATE_MAX_IMAGE_PX || ($widthPx * $heightPx) > TEMPLATE_MAX_IMAGE_PIXELS) {
        return ['valid' => false, 'error' => 'Görsel ölçüleri izin verilen üst sınırı aşıyor (en fazla ' . TEMPLATE_MAX_IMAGE_PX . ' px ve 64 MP).'];
    }

    return [
        'valid'          => true,
        'file_type'      => 'image',
        'canonical_ext'  => $ext === 'jpeg' ? 'jpg' : $ext,
        'mime'           => $detectedMime,
        'size_bytes'     => (int) $actualSize,
        'pdf_page_count' => null,
        'width_px'       => $widthPx,
        'height_px'      => $heightPx,
    ];
}

/**
 * Doğrulanmış şablon dosyasını tahmin edilemez rastgele adla özel storage/templates/ dizinine taşır.
 */
function store_validated_template_file(string $tmpPath, string $canonicalExt, bool $useMoveUploaded = true): string
{
    if (!is_dir(TEMPLATE_STORAGE_DIR)) {
        mkdir(TEMPLATE_STORAGE_DIR, 0750, true);
    }

    // 192-bit kriptografik rastgele dosya adı (tahmin edilemez, zaman damgası veya orijinal ad içermez)
    $storageFilename = bin2hex(random_bytes(24)) . '.' . $canonicalExt;
    $targetPath = TEMPLATE_STORAGE_DIR . '/' . $storageFilename;

    $ok = $useMoveUploaded
        ? move_uploaded_file($tmpPath, $targetPath)
        : copy($tmpPath, $targetPath);

    if (!$ok) {
        throw new RuntimeException('Şablon dosyası özel depolama alanına kaydedilemedi.');
    }

    @chmod($targetPath, 0640);
    return $storageFilename;
}
