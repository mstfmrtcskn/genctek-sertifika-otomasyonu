<?php
declare(strict_types=1);

/**
 * T.C. Millî Eğitim Bakanlığı - GençTek Sertifika Otomasyonu
 * Katılımcı Sertifika Oluşturma Sayfası (GençTek Portal Tasarımı)
 */

$pageTitle         = 'Sertifika Oluştur';
$activeNav         = 'home';
$includeExportLibs = true;

$eventCodeParam = trim((string) ($_GET['e'] ?? ''));

require_once __DIR__ . '/includes/header.php';
$kvkkTitle = trim((string) ($branding['kvkk_notice_title'] ?? 'Kişisel Verilerin Korunması Hakkında Aydınlatma Metni'));
$kvkkText  = trim((string) ($branding['kvkk_notice_text'] ?? ''));
?>

<section class="max-w-[1200px] mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-6">
    <!-- Durum Uyarı Alanı (Taslak / Arşiv / Bulunamadı) -->
    <div id="eventStatusBanner" class="hidden rounded-xl p-5 border text-sm font-semibold"></div>

    <!-- Katılımcı Sertifika Form Kartı -->
    <div id="participantFormCard" class="portal-card p-6 sm:p-8 space-y-6">
        <form id="participantGenerateForm" class="space-y-5" autocomplete="off">
            <input type="hidden" id="pinnedEventCode" value="<?= e($eventCodeParam) ?>">

            <div id="eventSelectorWrapper">
                <label for="eventSelect" class="block text-xs font-bold uppercase tracking-wider text-[#414042] mb-2">
                    Yayımlanmış Sertifika Programı
                </label>
                <select id="eventSelect" required
                        class="w-full px-4 py-3 rounded-lg border border-[#E4E4E5] bg-[#F6F6F7] text-sm font-semibold text-[#414042] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#C4161C]">
                    <option value="">Yükleniyor...</option>
                </select>
            </div>

            <div id="pinnedEventInfo" class="hidden rounded-xl bg-[#FDF1F1] border border-[#F3C6C8] p-4">
                <span class="portal-eyebrow text-[11px]">Yayımlanmış Sertifika Programı</span>
                <h2 id="pinnedEventTitle" class="font-display text-lg font-bold text-[#414042] mt-0.5"></h2>
                <p id="pinnedEventMeta" class="text-xs text-[#6E6F71] mt-0.5"></p>
            </div>

            <div class="grid grid-cols-1 md:grid-cols-12 gap-4">
                <div class="md:col-span-8">
                    <label for="recipientNameInput" class="block text-xs font-bold uppercase tracking-wider text-[#414042] mb-2">
                        Sertifikada Görünecek Ad Soyad
                    </label>
                    <input type="text"
                           id="recipientNameInput"
                           name="recipient_name"
                           required
                           minlength="3"
                           maxlength="120"
                           placeholder="Örn: Çağrı Işık"
                           class="w-full px-4 py-3 rounded-lg border border-[#E4E4E5] bg-[#F6F6F7] text-[#414042] placeholder:text-[#6E6F71] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#C4161C] transition">
                    <p id="recipientProfanityHint" class="hidden mt-1.5 text-xs font-semibold text-[#C4161C]"></p>
                </div>

                <!-- Etkinliğe Özel Erişim Kodu (Yalnızca etkinlikte tanımlıysa görünür) -->
                <div id="accessCodeWrapper" class="hidden md:col-span-4">
                    <label for="eventAccessCodeInput" class="block text-xs font-bold uppercase tracking-wider text-[#414042] mb-2">
                        Etkinlik Erişim Kodu
                    </label>
                    <input type="text"
                           id="eventAccessCodeInput"
                           placeholder="Etkinlik kodunu girin"
                           class="w-full px-4 py-3 rounded-lg border border-[#E4E4E5] bg-[#F6F6F7] text-[#414042] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#C4161C]">
                </div>
            </div>

            <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <label class="inline-flex items-center gap-2 text-xs text-[#6E6F71] cursor-pointer">
                    <input type="checkbox" id="shareLocationToggle" class="rounded border-[#939598] text-[#C4161C] focus:ring-[#C4161C]">
                    <span>İsteğe bağlı: Raporlama için tarayıcı konum bilgisini (GPS) paylaş</span>
                </label>

                <button type="submit" id="generateSubmitBtn"
                        class="portal-btn-primary px-7 py-3 text-sm disabled:opacity-40 disabled:cursor-not-allowed">
                    Sertifikamı Oluştur
                </button>
            </div>

            <div id="participantOverflowAlert" class="hidden rounded-xl p-3.5 text-xs font-semibold bg-[#FDF1F1] border border-[#C4161C] text-[#8E1014]"></div>
        </form>

        <!-- Üretilen Sertifika Önizleme ve Süreli İndirme Alanı -->
        <div id="participantResultSection" class="hidden pt-6 border-t border-[#E4E4E5] space-y-4">
            <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                    <h3 id="resultHeaderTitle" class="font-display font-bold text-lg text-[#414042]"></h3>
                    <p id="resultHeaderMeta" class="text-xs text-[#6E6F71] mt-0.5"></p>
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

            <div id="tokenExpiryNotice" class="rounded-xl bg-[#F6F6F7] border border-[#E4E4E5] px-4 py-3 text-xs text-[#555558] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <span>Süreli, kişisel bilgisiz indirme bağlantısı oluşturuldu.</span>
                <a id="opaqueDownloadPageLink" href="#" class="font-bold text-[#C4161C] hover:underline">Süreli İndirme Sayfasını Aç</a>
            </div>

            <div class="certificate-preview-frame">
                <canvas id="participantPreviewCanvas" class="certificate-preview-canvas"></canvas>
            </div>
        </div>
    </div>

    <!-- Kurumun Onaylı KVKK Aydınlatma Metni -->
    <section aria-labelledby="kvkkHeading" class="portal-card p-6 space-y-2">
        <div class="flex items-center gap-2">
            <span class="w-2 h-2 rounded-full bg-[#C4161C]" aria-hidden="true"></span>
            <h2 id="kvkkHeading" class="font-display font-bold text-sm text-[#414042]">
                <?= e($kvkkTitle) ?>
            </h2>
        </div>
        <?php if ($kvkkText !== ''): ?>
            <div class="text-xs text-[#555558] leading-relaxed whitespace-pre-line">
                <?= e($kvkkText) ?>
            </div>
        <?php else: ?>
            <p class="text-xs text-[#6E6F71] leading-relaxed">
                Bu alan kurumun onaylı KVKK aydınlatma metni için ayrılmıştır. Sertifika üretiminde ad soyad ve teknik işlem kayıtları (tarih-saat, IP, tarayıcı ve konum özeti) yalnızca kurumsal raporlama ve güvenlik amacıyla işlenir; e-posta, telefon veya T.C. kimlik numarası istenmez.
                Yöneticiler onaylı aydınlatma metnini <strong>Yönetim Paneli &rarr; Logo, Tema &amp; Aydınlatma Metni</strong> sekmesinden ekleyebilir.
            </p>
        <?php endif; ?>
    </section>
</section>

<script src="<?= e(asset_url('js/profanity-filter.js')) ?>" defer></script>
<script src="<?= e(asset_url('js/participant.js')) ?>" defer></script>

<?php require_once __DIR__ . '/includes/footer.php'; ?>
