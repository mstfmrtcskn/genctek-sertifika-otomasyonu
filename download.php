<?php
declare(strict_types=1);

/**
 * T.C. Millî Eğitim Bakanlığı - GençTek Sertifika Otomasyonu
 * Kişisel Bilgisiz, Süreli Belirteç ile Sertifika İndirme Sayfası (GençTek Portal Tasarımı)
 */

$pageTitle         = 'Sertifika İndir';
$activeNav         = 'home';
$includeExportLibs = true;

$tokenParam = trim((string) ($_GET['token'] ?? ''));

require_once __DIR__ . '/includes/header.php';
?>

<section class="max-w-[1200px] mx-auto px-4 sm:px-6 py-10 space-y-6">
    <input type="hidden" id="downloadPageToken" value="<?= e($tokenParam) ?>">

    <div id="downloadStatusBanner" class="hidden rounded-xl p-5 border text-sm font-semibold"></div>

    <div id="downloadCard" class="hidden portal-card p-6 sm:p-8 space-y-5">
        <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#E4E4E5] pb-4">
            <div>
                <span class="portal-eyebrow">Süreli İndirme Bağlantısı</span>
                <h1 id="resultHeaderTitle" class="font-display text-2xl font-bold text-[#414042] mt-1"></h1>
                <p id="resultHeaderMeta" class="text-xs text-[#6E6F71] mt-1"></p>
            </div>
            <div class="flex flex-wrap gap-2">
                <button type="button" id="participantDownloadPdfBtn"
                        class="portal-btn-primary px-4 py-2.5 text-sm disabled:opacity-40 disabled:cursor-not-allowed">
                    PDF İndir (Tek Sayfa A4)
                </button>
                <button type="button" id="participantDownloadPngBtn"
                        class="portal-btn-charcoal px-4 py-2.5 text-sm disabled:opacity-40 disabled:cursor-not-allowed">
                    PNG İndir (300 DPI)
                </button>
            </div>
        </div>

        <div id="participantOverflowAlert" class="hidden rounded-xl p-3.5 text-xs font-semibold bg-[#FDF1F1] border border-[#C4161C] text-[#8E1014]"></div>

        <div class="certificate-preview-frame">
            <canvas id="participantPreviewCanvas" class="certificate-preview-canvas"></canvas>
        </div>
    </div>
</section>

<script src="<?= e(asset_url('js/participant.js')) ?>" defer></script>

<?php require_once __DIR__ . '/includes/footer.php'; ?>
