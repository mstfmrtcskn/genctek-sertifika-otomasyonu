<?php
declare(strict_types=1);

/**
 * T.C. Millî Eğitim Bakanlığı - GençTek Sertifika Otomasyonu
 * Ortak Footer Bileşeni (GençTek Portal Tasarım Sistemi: #C4161C)
 */

$includeExportLibs = $includeExportLibs ?? false;
$currentYear       = (int) date('Y');
$institutionName   = (string) ($branding['institution_name'] ?? INSTITUTION_NAME);
?>
    </main>

    <footer class="portal-footer mt-16">
        <div class="max-w-[1200px] mx-auto px-4 sm:px-6 pt-12 pb-6 space-y-8">
            <div class="grid grid-cols-1 md:grid-cols-3 gap-6 items-center">
                <div class="space-y-1.5">
                    <div class="font-display font-extrabold text-sm tracking-wide uppercase text-white">
                        T.C. Millî Eğitim Bakanlığı
                    </div>
                    <p class="text-xs text-white/80">
                        Yenilik ve Eğitim Teknolojileri Genel Müdürlüğü &bull; GençTek Projesi
                    </p>
                </div>

                <div class="flex md:justify-center">
                    <?php if (!empty(($branding['logo']['exists'] ?? false))): ?>
                        <span class="inline-flex items-center gap-3">
                            <span class="inline-flex items-center justify-center rounded-[8px] bg-white px-2.5 py-1.5">
                                <?= render_approved_logo($branding ?? get_branding_config(), 'footer') ?>
                            </span>
                            <span class="font-display font-extrabold text-lg tracking-tight text-white">GENÇTEK</span>
                        </span>
                    <?php else: ?>
                        <div class="text-left md:text-center">
                            <div class="font-display font-extrabold text-xl tracking-tight text-white">GENÇTEK</div>
                            <div class="text-[11px] text-white/80">Sektörün Yeni Liderleri</div>
                        </div>
                    <?php endif; ?>
                </div>

                <div class="md:text-right text-xs text-white/85 space-y-1">
                    <div class="font-semibold text-white">Sertifika Otomasyonu</div>
                    <div>Tek Sayfa A4 Vektör PDF &amp; 300 DPI PNG</div>
                </div>
            </div>

            <div class="pt-5 border-t border-white/25 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-white/85">
                <p>&copy; <?= $currentYear ?> <?= e($institutionName) ?>. Tüm hakları saklıdır.</p>
                <div class="flex flex-wrap items-center gap-5">
                    <a href="<?= e(app_url('index.php#kvkkHeading')) ?>" class="hover:text-white underline-offset-4 hover:underline">KVKK ve Gizlilik</a>
                    <a href="mailto:genctek@eba.gov.tr" class="hover:text-white underline-offset-4 hover:underline">genctek@eba.gov.tr</a>
                    <a href="<?= e(app_url('admin/login.php')) ?>" class="hover:text-white underline-offset-4 hover:underline">Yönetici Paneli</a>
                </div>
            </div>
        </div>
    </footer>

    <script>
        window.GENCTEK_BOOT = <?= json_encode([
            'appUrl'          => APP_URL,
            'institutionName' => $institutionName,
            'brandColors'     => [
                'navy'       => $branding['theme_primary'] ?? BRAND_COLORS['navy'],
                'royal'      => $branding['theme_secondary'] ?? BRAND_COLORS['royal'],
                'cyan'       => $branding['theme_accent_cyan'] ?? BRAND_COLORS['cyan'],
                'orange'     => $branding['theme_accent_orange'] ?? BRAND_COLORS['orange'],
                'background' => $branding['theme_background'] ?? BRAND_COLORS['background'],
                'surface'    => $branding['theme_surface'] ?? BRAND_COLORS['surface'],
            ],
            'logo'            => [
                'exists' => (bool) ($branding['logo']['exists'] ?? false),
                'url'    => $branding['logo']['url'] ?? null,
            ],
            'a4Specs'         => A4_CERTIFICATE_SPECS,
            'csrfToken'       => csrf_token(),
        ], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) ?>;
    </script>

    <?php if ($includeExportLibs): ?>
        <script src="<?= e(asset_url('vendor/pdf-lib.min.js')) ?>" defer></script>
        <script src="<?= e(asset_url('vendor/fontkit.umd.min.js')) ?>" defer></script>
        <script src="<?= e(asset_url('vendor/pdf.min.js')) ?>" defer></script>
        <script src="<?= e(asset_url('vendor/qrcode.min.js')) ?>" defer></script>
        <script src="<?= e(asset_url('js/certificate-engine.js')) ?>" defer></script>
    <?php endif; ?>

    <script src="<?= e(asset_url('js/config.js')) ?>" defer></script>
    <script src="<?= e(asset_url('js/app.js')) ?>" defer></script>
</body>
</html>
