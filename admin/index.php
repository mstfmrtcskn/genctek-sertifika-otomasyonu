<?php
declare(strict_types=1);

/**
 * T.C. Millî Eğitim Bakanlığı - GençTek Sertifika Otomasyonu
 * Yönetici Paneli (GençTek Portal Tasarımı + Şablon/Fare Yerleşimi + Google Fonts + Programlar/QR/Erişim Kodu + Sertifika Raporlama)
 */

require_once __DIR__ . '/../config/config.php';
require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../includes/helpers.php';
require_once __DIR__ . '/../includes/auth.php';

require_admin_auth(false);

$admin             = current_admin();
$isSuperAdmin      = (($admin['role'] ?? 'editor') === 'superadmin');
$pageTitle         = 'Yönetim Paneli';
$activeNav         = 'admin';
$includeExportLibs = true;

require_once __DIR__ . '/../includes/header.php';
$logoInfo = $branding['logo'] ?? get_approved_logo_info();
?>

<section class="max-w-[1200px] mx-auto px-4 sm:px-6 py-8 space-y-6">
    <!-- Üst Özet & Sekmeler -->
    <div class="portal-card p-6">
        <div class="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div>
                <span class="portal-eyebrow">MEB GençTek Yönetici Paneli</span>
                <h1 id="adminWelcomeHeading" class="font-display text-2xl font-bold text-[#414042] mt-1">
                    Hoş geldiniz, <?= e($admin['full_name'] ?? 'Yönetici') ?>
                </h1>
                <p class="text-xs text-[#6E6F71] mt-1">
                    Şablon yükleme, fareyle yerleşim, Türkçe Google Fonts, etkinlik QR/erişim kodu, yayımlama ve sertifika raporlama merkezi.
                </p>
            </div>
            <div class="flex flex-wrap gap-2" role="tablist" aria-label="Panel Sekmeleri">
                <button type="button" data-tab="templates" class="admin-tab-btn px-4 py-2 rounded-lg text-sm font-bold text-white transition bg-[#C4161C]">
                    Şablon &amp; Yerleşim
                </button>
                <button type="button" data-tab="events" class="admin-tab-btn px-4 py-2 rounded-lg text-sm font-bold bg-[#F6F6F7] text-[#414042] hover:bg-[#E4E4E5] transition">
                    Etkinlikler &amp; QR
                </button>
                <button type="button" data-tab="reports" class="admin-tab-btn px-4 py-2 rounded-lg text-sm font-bold bg-[#F6F6F7] text-[#414042] hover:bg-[#E4E4E5] transition">
                    Sertifika Raporlama
                </button>
                <button type="button" data-tab="branding" class="admin-tab-btn px-4 py-2 rounded-lg text-sm font-bold bg-[#F6F6F7] text-[#414042] hover:bg-[#E4E4E5] transition">
                    Logo, Tema &amp; KVKK
                </button>
                <button type="button" data-tab="admins" class="admin-tab-btn px-4 py-2 rounded-lg text-sm font-bold bg-[#F6F6F7] text-[#414042] hover:bg-[#E4E4E5] transition">
                    Yöneticiler
                </button>
            </div>
        </div>

        <?php if (empty($logoInfo['exists'])): ?>
            <div class="mt-5 rounded-xl border border-[#F3C6C8] bg-[#FDF1F1] px-4 py-3 text-sm text-[#8E1014] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                    <strong class="font-bold">Onaylı GençTek logosu projede bulunamadı.</strong>
                    Sahte logo çizilmedi; onaylı logoyu
                    <code class="px-1.5 py-0.5 rounded bg-white border border-[#F3C6C8] font-mono text-xs">assets/img/logo.png</code>
                    konumuna koyabilir veya <strong>Logo, Tema &amp; KVKK</strong> sekmesinden yükleyebilirsiniz.
                </div>
                <button type="button" data-tab-jump="branding" class="portal-btn-primary shrink-0 px-3.5 py-1.5 text-xs">
                    Logo Ekleme Alanına Git
                </button>
            </div>
        <?php endif; ?>
    </div>

    <!-- =================================================================== -->
    <!-- SEKME 1: ŞABLON & BASKI ÖNİZLEME (FARE YERLEŞİMİ + GOOGLE FONTS)    -->
    <!-- =================================================================== -->
    <div id="tab-templates" class="admin-tab-panel grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div class="lg:col-span-5 space-y-5">
            <form id="templateForm" class="portal-card p-6 space-y-4">
                <div class="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#E4E4E5]">
                    <h2 class="font-display font-bold text-lg text-[#414042]">Şablon &amp; Yerleşim Ayarları</h2>
                    <div class="flex items-center gap-1.5">
                        <button type="button" id="newTemplateBtn" class="portal-btn-secondary text-xs px-3 py-1.5">+ Yeni Şablon</button>
                        <button type="button" id="deleteTemplateBtn" class="text-xs font-bold px-3 py-1.5 rounded-lg border border-[#F3C6C8] bg-[#FDF1F1] text-[#8E1014] hover:bg-[#f9dedf] disabled:opacity-40 disabled:cursor-not-allowed">Şablonu Kaldır</button>
                    </div>
                </div>

                <div>
                    <label for="templateSelect" class="block text-xs font-bold uppercase text-[#6E6F71] mb-1">Kayıtlı Şablonlar</label>
                    <select id="templateSelect" class="w-full px-3 py-2 rounded-lg border border-[#E4E4E5] bg-[#F6F6F7] text-sm text-[#414042]"></select>
                </div>

                <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                        <label for="tplName" class="block text-xs font-bold uppercase text-[#6E6F71] mb-1">Şablon Adı</label>
                        <input type="text" id="tplName" required class="w-full px-3 py-2 rounded-lg border border-[#E4E4E5] bg-[#F6F6F7] text-sm">
                    </div>
                    <div>
                        <label for="tplOrientation" class="block text-xs font-bold uppercase text-[#6E6F71] mb-1">A4 Sayfa Yönü</label>
                        <select id="tplOrientation" class="w-full px-3 py-2 rounded-lg border border-[#E4E4E5] bg-[#F6F6F7] text-sm">
                            <option value="landscape">Yatay A4 (297 &times; 210 mm)</option>
                            <option value="portrait">Dikey A4 (210 &times; 297 mm)</option>
                        </select>
                    </div>
                </div>

                <div>
                    <label for="tplFile" class="block text-xs font-bold uppercase text-[#6E6F71] mb-1">
                        Sertifika Şablon Dosyası (Tek Sayfa PDF veya PNG/JPG/WebP)
                    </label>
                    <input type="file" id="tplFile" accept=".pdf,application/pdf,image/png,image/jpeg,image/webp"
                           class="w-full text-xs text-[#555558] file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-bold file:bg-[#FDF1F1] file:text-[#8E1014] hover:file:bg-[#f9dedf]">
                </div>

                <div class="pt-3 border-t border-[#E4E4E5] space-y-3">
                    <h3 class="text-xs font-bold uppercase tracking-wider text-[#414042]">Ad Soyad Alanı (mm &amp; pt)</h3>

                    <div class="space-y-2 p-3 rounded-xl bg-[#F6F6F7] border border-[#E4E4E5]">
                        <div>
                            <label for="nameFontFamily" class="block text-[11px] font-bold uppercase text-[#414042] mb-1">
                                Yazı Tipi (Google Fonts — Türkçe)
                            </label>
                            <select id="nameFontFamily" class="layout-input w-full px-2.5 py-2 rounded-lg border border-[#E4E4E5] bg-white text-sm font-semibold text-[#414042]">
                                <option value="Noto Sans">Noto Sans</option>
                            </select>
                        </div>
                        <div class="flex gap-1.5">
                            <input type="text" id="customGoogleFontInput" placeholder="Arşivden başka font (örn: Cinzel, Roboto)"
                                   class="flex-1 px-2.5 py-1.5 rounded-lg border border-[#E4E4E5] bg-white text-xs">
                            <button type="button" id="addGoogleFontBtn" class="portal-btn-charcoal shrink-0 px-3 py-1.5 text-xs">Ekle</button>
                        </div>
                    </div>

                    <div class="grid grid-cols-3 gap-2.5">
                        <div><label for="nameXMm" class="block text-[11px] font-semibold text-[#6E6F71] mb-1">X Konum (mm)</label><input type="number" step="0.5" id="nameXMm" class="layout-input w-full px-2.5 py-1.5 rounded-lg border border-[#E4E4E5] text-sm"></div>
                        <div><label for="nameYMm" class="block text-[11px] font-semibold text-[#6E6F71] mb-1">Y Taban (mm)</label><input type="number" step="0.5" id="nameYMm" class="layout-input w-full px-2.5 py-1.5 rounded-lg border border-[#E4E4E5] text-sm"></div>
                        <div><label for="nameMaxWidthMm" class="block text-[11px] font-semibold text-[#6E6F71] mb-1">Genişlik (mm)</label><input type="number" step="1" id="nameMaxWidthMm" class="layout-input w-full px-2.5 py-1.5 rounded-lg border border-[#E4E4E5] text-sm"></div>
                    </div>

                    <div class="grid grid-cols-3 gap-2.5">
                        <div><label for="nameFontSizePt" class="block text-[11px] font-semibold text-[#6E6F71] mb-1">Punto (pt)</label><input type="number" step="0.5" min="8" max="96" id="nameFontSizePt" class="layout-input w-full px-2.5 py-1.5 rounded-lg border border-[#E4E4E5] text-sm"></div>
                        <div><label for="nameMinFontSizePt" class="block text-[11px] font-semibold text-[#6E6F71] mb-1">Min. Punto</label><input type="number" step="0.5" min="6" max="72" id="nameMinFontSizePt" class="layout-input w-full px-2.5 py-1.5 rounded-lg border border-[#E4E4E5] text-sm"></div>
                        <div>
                            <label for="nameAlign" class="block text-[11px] font-semibold text-[#6E6F71] mb-1">Hizalama</label>
                            <select id="nameAlign" class="layout-input w-full px-2.5 py-1.5 rounded-lg border border-[#E4E4E5] text-sm">
                                <option value="center">Ortala</option>
                                <option value="left">Sola</option>
                                <option value="right">Sağa</option>
                            </select>
                        </div>
                    </div>

                    <div class="grid grid-cols-3 gap-2.5">
                        <div>
                            <label for="nameFontWeight" class="block text-[11px] font-semibold text-[#6E6F71] mb-1">Kalınlık</label>
                            <select id="nameFontWeight" class="layout-input w-full px-2.5 py-1.5 rounded-lg border border-[#E4E4E5] text-sm">
                                <option value="bold">Kalın</option>
                                <option value="normal">Normal</option>
                            </select>
                        </div>
                        <div><label for="nameColor" class="block text-[11px] font-semibold text-[#6E6F71] mb-1">Metin Rengi</label><input type="color" id="nameColor" value="#414042" class="layout-input w-full h-9 rounded-lg border border-[#E4E4E5] p-1 bg-white"></div>
                        <div>
                            <label for="nameTransform" class="block text-[11px] font-semibold text-[#6E6F71] mb-1">Harf Biçimi</label>
                            <select id="nameTransform" class="layout-input w-full px-2.5 py-1.5 rounded-lg border border-[#E4E4E5] text-sm">
                                <option value="none">Olduğu Gibi</option>
                                <option value="uppercase">TÜMÜ BÜYÜK</option>
                            </select>
                        </div>
                    </div>

                    <label class="inline-flex items-center gap-2 text-xs text-[#555558] pt-1">
                        <input type="checkbox" id="tplIsDefault" class="rounded border-[#939598] text-[#C4161C]">
                        <span>Varsayılan şablon olarak işaretle</span>
                    </label>
                </div>

                <button type="submit" id="saveTemplateBtn" class="portal-btn-primary w-full py-2.5 text-sm">
                    Şablonu ve Yerleşimi Kaydet
                </button>
            </form>
        </div>

        <div class="lg:col-span-7 space-y-4">
            <div class="portal-card p-6 space-y-4">
                <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                        <h2 class="font-display font-bold text-lg text-[#414042]">Baskı Önizleme ve Çıktı Testi</h2>
                        <p id="previewSpecLine" class="text-xs text-[#6E6F71]"></p>
                    </div>
                    <label class="inline-flex items-center gap-2 text-xs font-semibold text-[#414042]">
                        <input type="checkbox" id="showGuidesToggle" checked class="rounded border-[#939598] text-[#C4161C]">
                        <span>Alan Sınır Rehberi</span>
                    </label>
                </div>

                <div class="space-y-2">
                    <input type="text" id="previewTestName" value="Çağrı Işık"
                           class="w-full px-3.5 py-2.5 rounded-lg border border-[#E4E4E5] bg-[#F6F6F7] text-sm font-semibold text-[#414042]">
                    <div class="flex flex-wrap gap-1.5">
                        <button type="button" class="preset-name-btn px-2.5 py-1 rounded-md text-xs font-semibold bg-[#F6F6F7] hover:bg-[#FDF1F1] hover:text-[#8E1014] text-[#414042]" data-name="Çağrı Işık">Çağrı Işık</button>
                        <button type="button" class="preset-name-btn px-2.5 py-1 rounded-md text-xs font-semibold bg-[#F6F6F7] hover:bg-[#FDF1F1] hover:text-[#8E1014] text-[#414042]" data-name="İpek Şenöz">İpek Şenöz</button>
                        <button type="button" class="preset-name-btn px-2.5 py-1 rounded-md text-xs font-semibold bg-[#F6F6F7] hover:bg-[#FDF1F1] hover:text-[#8E1014] text-[#414042]" data-name="Abdurrahman Kılıçarslan-Karahisaroğlu">Uzun Çift Soyad</button>
                    </div>
                </div>

                <div id="previewQualityAlert" class="hidden rounded-xl p-3.5 text-xs leading-relaxed border"></div>
                <div id="previewOverflowAlert" class="hidden rounded-xl p-3.5 text-xs font-semibold bg-[#FDF1F1] border border-[#C4161C] text-[#8E1014]"></div>
                <div id="previewLayoutStats" class="text-xs text-[#555558] bg-[#F6F6F7] rounded-xl px-3.5 py-2.5 border border-[#E4E4E5] flex flex-wrap gap-x-5 gap-y-1"></div>

                <div class="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#555558] bg-[#FDF1F1] border border-[#F3C6C8] rounded-xl px-3.5 py-2">
                    <span><strong class="text-[#8E1014]">Fare ile Yerleşim:</strong> Ad alanını sürükleyip taşıyın, sol/sağ tutamaçlardan genişliği ayarlayın veya boş alana tıklayıp konumlandırın (ok tuşlarıyla 0,5 mm ince ayar).</span>
                    <button type="button" id="centerHorizontalBtn" class="portal-btn-secondary shrink-0 px-2.5 py-1 text-[11px]">
                        Yatay Ortala
                    </button>
                </div>

                <div class="certificate-preview-frame">
                    <canvas id="adminPreviewCanvas" tabindex="0" aria-label="Fare ile konumlandırılabilir sertifika önizlemesi" class="certificate-preview-canvas focus:outline-none focus:ring-2 focus:ring-[#C4161C]"></canvas>
                </div>

                <div class="flex flex-wrap gap-3 pt-1">
                    <button type="button" id="adminDownloadPdfBtn" class="portal-btn-primary flex-1 min-w-[200px] py-2.5 px-4 text-sm disabled:opacity-40">
                        Tek Sayfa Vektör PDF İndir
                    </button>
                    <button type="button" id="adminDownloadPngBtn" class="portal-btn-charcoal flex-1 min-w-[200px] py-2.5 px-4 text-sm disabled:opacity-40">
                        300 DPI PNG İndir
                    </button>
                </div>
            </div>
        </div>
    </div>

    <!-- =================================================================== -->
    <!-- SEKME 2: ETKİNLİKLER, ERİŞİM KODU, ÖZEL BAĞLANTI & QR KOD           -->
    <!-- =================================================================== -->
    <div id="tab-events" class="admin-tab-panel hidden grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div class="lg:col-span-4">
            <form id="createEventForm" class="portal-card p-6 space-y-3">
                <input type="hidden" id="evEditId" value="">
                <div class="flex items-center justify-between gap-2">
                    <h2 id="evFormTitle" class="font-display font-bold text-base text-[#414042]">Yeni Etkinlik / Program</h2>
                    <button type="button" id="evCancelEditBtn" class="hidden portal-btn-secondary px-2.5 py-1 text-[11px]">İptal</button>
                </div>
                <p class="text-xs text-[#6E6F71]">Her etkinliğin kendi şablonu, özel bağlantısı, QR kodu, isteğe bağlı erişim kodu ve ayrı raporu olur.</p>
                <div>
                    <label for="evTitle" class="block text-[11px] font-bold uppercase text-[#6E6F71] mb-1">Etkinlik Başlığı</label>
                    <input type="text" id="evTitle" required placeholder="Örn: GençTek Robotik Zirvesi" class="w-full px-3 py-2 rounded-lg border border-[#E4E4E5] bg-[#F6F6F7] text-sm">
                </div>
                <div>
                    <label for="evTemplateId" class="block text-[11px] font-bold uppercase text-[#6E6F71] mb-1">Sertifika Şablonu</label>
                    <select id="evTemplateId" required class="w-full px-3 py-2 rounded-lg border border-[#E4E4E5] bg-[#F6F6F7] text-sm"></select>
                </div>
                <div class="grid grid-cols-2 gap-2">
                    <div>
                        <label for="evIssueDate" class="block text-[11px] font-bold uppercase text-[#6E6F71] mb-1">Belge Tarihi</label>
                        <input type="date" id="evIssueDate" value="<?= e(date('Y-m-d')) ?>" class="w-full px-3 py-2 rounded-lg border border-[#E4E4E5] bg-[#F6F6F7] text-sm">
                    </div>
                    <div>
                        <label for="evAccessCode" class="block text-[11px] font-bold uppercase text-[#6E6F71] mb-1">Erişim Kodu (Ops.)</label>
                        <input type="text" id="evAccessCode" maxlength="32" placeholder="Örn: GT2026" class="w-full px-3 py-2 rounded-lg border border-[#E4E4E5] bg-[#F6F6F7] text-sm">
                    </div>
                </div>
                <div class="space-y-2.5 pt-2 border-t border-[#E4E4E5]">
                    <div class="text-[11px] font-bold uppercase text-[#414042]">Otomatik Yayın Tarih &amp; Saati (Opsiyonel)</div>
                    <div>
                        <div class="text-[11px] font-semibold text-[#6E6F71] mb-1">Yayına Başlama</div>
                        <div class="grid grid-cols-2 gap-2">
                            <div>
                                <label for="evPublishStartDate" class="block text-[10px] text-[#6E6F71] mb-0.5">Tarih</label>
                                <input type="date" id="evPublishStartDate" class="w-full px-2.5 py-2 rounded-lg border border-[#E4E4E5] bg-[#F6F6F7] text-xs">
                            </div>
                            <div>
                                <label for="evPublishStartTime" class="block text-[10px] text-[#6E6F71] mb-0.5">Saat</label>
                                <input type="time" id="evPublishStartTime" step="60" class="w-full px-2.5 py-2 rounded-lg border border-[#E4E4E5] bg-[#F6F6F7] text-xs">
                            </div>
                        </div>
                    </div>
                    <div>
                        <div class="text-[11px] font-semibold text-[#6E6F71] mb-1">Yayından Kalkma</div>
                        <div class="grid grid-cols-2 gap-2">
                            <div>
                                <label for="evPublishEndDate" class="block text-[10px] text-[#6E6F71] mb-0.5">Tarih</label>
                                <input type="date" id="evPublishEndDate" class="w-full px-2.5 py-2 rounded-lg border border-[#E4E4E5] bg-[#F6F6F7] text-xs">
                            </div>
                            <div>
                                <label for="evPublishEndTime" class="block text-[10px] text-[#6E6F71] mb-0.5">Saat</label>
                                <input type="time" id="evPublishEndTime" step="60" class="w-full px-2.5 py-2 rounded-lg border border-[#E4E4E5] bg-[#F6F6F7] text-xs">
                            </div>
                        </div>
                    </div>
                </div>
                <button type="submit" id="evSubmitBtn" class="portal-btn-primary w-full py-2.5 text-sm">Taslak Olarak Oluştur</button>
            </form>
        </div>

        <div class="lg:col-span-8 portal-card p-6 space-y-4">
            <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <h2 class="font-display font-bold text-lg text-[#414042]">Etkinlikler, Özel Bağlantılar ve Yayımlama</h2>
                <div class="flex flex-wrap items-center gap-2">
                    <input type="text" id="evSearchInput" placeholder="Etkinlik veya kod ara..." class="px-3 py-1.5 rounded-lg border border-[#E4E4E5] bg-[#F6F6F7] text-xs w-44 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#C4161C]">
                    <select id="evStatusFilter" class="px-2.5 py-1.5 rounded-lg border border-[#E4E4E5] bg-[#F6F6F7] text-xs font-semibold text-[#414042]">
                        <option value="">Tüm Durumlar</option>
                        <option value="published">Yayında</option>
                        <option value="draft">Taslak</option>
                        <option value="archived">Arşiv</option>
                    </select>
                </div>
            </div>
            <div class="overflow-x-auto">
                <table class="w-full text-left text-xs">
                    <thead>
                        <tr class="border-b border-[#E4E4E5] text-[#6E6F71] bg-[#F6F6F7]">
                            <th class="py-2.5 px-3">
                                <div class="inline-flex items-center gap-3">
                                    <button type="button" data-ev-sort="title" class="ev-sort-btn inline-flex items-center gap-1 font-bold hover:text-[#C4161C] transition"><span>Etkinlik &amp; Bağlantı</span><span class="ev-sort-icon text-[10px] opacity-40">↕</span></button>
                                    <button type="button" data-ev-sort="issue_date" class="ev-sort-btn inline-flex items-center gap-1 font-bold hover:text-[#C4161C] transition"><span>Belge Tarihi</span><span class="ev-sort-icon text-[10px] opacity-40">↕</span></button>
                                </div>
                            </th>
                            <th class="py-2.5 px-3"><button type="button" data-ev-sort="status" class="ev-sort-btn inline-flex items-center gap-1 font-bold hover:text-[#C4161C] transition"><span>Durum</span><span class="ev-sort-icon text-[10px] opacity-40">↕</span></button></th>
                            <th class="py-2.5 px-3"><button type="button" data-ev-sort="generation_count" class="ev-sort-btn inline-flex items-center gap-1 font-bold hover:text-[#C4161C] transition"><span>Üretim / İndirme</span><span class="ev-sort-icon text-[10px] opacity-40">↕</span></button></th>
                            <th class="py-2.5 px-3">İşlemler</th>
                        </tr>
                    </thead>
                    <tbody id="adminEventsTableBody" class="divide-y divide-[#E4E4E5]"></tbody>
                </table>
            </div>
            <div id="eventsPaginationBar" class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-[#E4E4E5] text-xs">
                <div class="flex flex-wrap items-center gap-3 text-[#555558]">
                    <span id="evRangeInfo">Toplam 0 etkinlik</span>
                    <label class="inline-flex items-center gap-1.5">
                        <span class="text-[#6E6F71]">Sayfa başına:</span>
                        <select id="evPerPageSelect" class="px-2 py-1 rounded-md border border-[#E4E4E5] bg-[#F6F6F7] text-xs font-semibold text-[#414042]">
                            <option value="5">5</option>
                            <option value="10" selected>10</option>
                            <option value="25">25</option>
                            <option value="50">50</option>
                        </select>
                    </label>
                </div>
                <div id="evPageButtons" class="flex flex-wrap items-center gap-1"></div>
            </div>
        </div>
    </div>

    <!-- =================================================================== -->
    <!-- SEKME 3: SERTİFİKA RAPORLAMA (IP, TARAYICI, KONUM, TARİH-SAAT, CSV) -->
    <!-- =================================================================== -->
    <div id="tab-reports" class="admin-tab-panel hidden space-y-6">
        <!-- Özet KPI Kartları -->
        <div class="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div class="portal-card p-5">
                <div class="text-xs font-bold uppercase text-[#6E6F71]">Toplam Üretim</div>
                <div id="repTotalGenerations" class="font-display text-3xl font-extrabold text-[#C4161C] mt-1">0</div>
            </div>
            <div class="portal-card p-5">
                <div class="text-xs font-bold uppercase text-[#6E6F71]">PDF İndirme</div>
                <div id="repTotalPdf" class="font-display text-3xl font-extrabold text-[#414042] mt-1">0</div>
            </div>
            <div class="portal-card p-5">
                <div class="text-xs font-bold uppercase text-[#6E6F71]">PNG İndirme</div>
                <div id="repTotalPng" class="font-display text-3xl font-extrabold text-[#414042] mt-1">0</div>
            </div>
            <div class="portal-card p-5">
                <div class="text-xs font-bold uppercase text-[#6E6F71]">Tekil IP Adresi</div>
                <div id="repUniqueIps" class="font-display text-3xl font-extrabold text-[#C4161C] mt-1">0</div>
            </div>
        </div>

        <!-- Filtre & Excel/CSV Dışa Aktarma -->
        <div class="portal-card p-6 space-y-5">
            <div class="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
                <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 flex-1">
                    <div>
                        <label for="repEventFilter" class="block text-[11px] font-bold uppercase text-[#6E6F71] mb-1">Etkinlik Filtresi</label>
                        <select id="repEventFilter" class="w-full px-3 py-2 rounded-lg border border-[#E4E4E5] bg-[#F6F6F7] text-xs font-semibold text-[#414042]">
                            <option value="">Tüm Etkinlikler</option>
                        </select>
                    </div>
                    <div>
                        <label for="repSearchInput" class="block text-[11px] font-bold uppercase text-[#6E6F71] mb-1">Ara (Ad, Belge No, IP, Konum)</label>
                        <input type="text" id="repSearchInput" placeholder="Örn: Çağrı, 127.0.0.1, Ankara" class="w-full px-3 py-2 rounded-lg border border-[#E4E4E5] bg-[#F6F6F7] text-xs">
                    </div>
                    <div>
                        <label for="repDateFrom" class="block text-[11px] font-bold uppercase text-[#6E6F71] mb-1">Başlangıç Tarihi</label>
                        <input type="date" id="repDateFrom" class="w-full px-3 py-2 rounded-lg border border-[#E4E4E5] bg-[#F6F6F7] text-xs">
                    </div>
                    <div>
                        <label for="repDateTo" class="block text-[11px] font-bold uppercase text-[#6E6F71] mb-1">Bitiş Tarihi</label>
                        <input type="date" id="repDateTo" class="w-full px-3 py-2 rounded-lg border border-[#E4E4E5] bg-[#F6F6F7] text-xs">
                    </div>
                </div>
                <div class="flex flex-wrap gap-2">
                    <button type="button" id="repApplyFilterBtn" class="portal-btn-charcoal px-4 py-2 text-xs">Filtrele</button>
                    <button type="button" id="repExportCsvBtn" class="portal-btn-primary px-4 py-2 text-xs">CSV / Excel İndir</button>
                </div>
            </div>

            <div class="overflow-x-auto">
                <table class="w-full text-left text-xs">
                    <thead>
                        <tr class="border-b border-[#E4E4E5] text-[#6E6F71] bg-[#F6F6F7]">
                            <th class="py-2.5 px-3"><button type="button" data-rep-sort="created_at" class="rep-sort-btn inline-flex items-center gap-1 font-bold hover:text-[#C4161C] transition"><span>Tarih / Saat</span><span class="rep-sort-icon text-[10px]">↓</span></button></th>
                            <th class="py-2.5 px-3"><button type="button" data-rep-sort="recipient_name" class="rep-sort-btn inline-flex items-center gap-1 font-bold hover:text-[#C4161C] transition"><span>Ad Soyad</span><span class="rep-sort-icon text-[10px] opacity-40">↕</span></button></th>
                            <th class="py-2.5 px-3"><button type="button" data-rep-sort="event_title" class="rep-sort-btn inline-flex items-center gap-1 font-bold hover:text-[#C4161C] transition"><span>Etkinlik &amp; Belge No</span><span class="rep-sort-icon text-[10px] opacity-40">↕</span></button></th>
                            <th class="py-2.5 px-3"><button type="button" data-rep-sort="client_ip" class="rep-sort-btn inline-flex items-center gap-1 font-bold hover:text-[#C4161C] transition"><span>IP Adresi</span><span class="rep-sort-icon text-[10px] opacity-40">↕</span></button></th>
                            <th class="py-2.5 px-3"><button type="button" data-rep-sort="browser_name" class="rep-sort-btn inline-flex items-center gap-1 font-bold hover:text-[#C4161C] transition"><span>Tarayıcı / Cihaz</span><span class="rep-sort-icon text-[10px] opacity-40">↕</span></button></th>
                            <th class="py-2.5 px-3"><button type="button" data-rep-sort="location_summary" class="rep-sort-btn inline-flex items-center gap-1 font-bold hover:text-[#C4161C] transition"><span>Konum</span><span class="rep-sort-icon text-[10px] opacity-40">↕</span></button></th>
                            <th class="py-2.5 px-3"><button type="button" data-rep-sort="downloads" class="rep-sort-btn inline-flex items-center gap-1 font-bold hover:text-[#C4161C] transition"><span>İndirme</span><span class="rep-sort-icon text-[10px] opacity-40">↕</span></button></th>
                        </tr>
                    </thead>
                    <tbody id="reportsTableBody" class="divide-y divide-[#E4E4E5]"></tbody>
                </table>
            </div>

            <div id="reportsPaginationBar" class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-[#E4E4E5] text-xs">
                <div class="flex flex-wrap items-center gap-3 text-[#555558]">
                    <span id="repRangeInfo">Toplam 0 kayıt</span>
                    <label class="inline-flex items-center gap-1.5">
                        <span class="text-[#6E6F71]">Sayfa başına:</span>
                        <select id="repPerPageSelect" class="px-2 py-1 rounded-md border border-[#E4E4E5] bg-[#F6F6F7] text-xs font-semibold text-[#414042]">
                            <option value="10">10</option>
                            <option value="25" selected>25</option>
                            <option value="50">50</option>
                            <option value="100">100</option>
                        </select>
                    </label>
                </div>
                <div id="repPageButtons" class="flex flex-wrap items-center gap-1"></div>
            </div>
        </div>
    </div>

    <!-- =================================================================== -->
    <!-- SEKME 4: ONAYLI LOGO, MERKEZİ TEMA VE KVKK AYDINLATMA METNİ         -->
    <!-- =================================================================== -->
    <div id="tab-branding" class="admin-tab-panel hidden grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div class="lg:col-span-5 portal-card p-6 space-y-5">
            <div>
                <h2 class="font-display font-bold text-lg text-[#414042]">Onaylı GençTek Logosu</h2>
                <p class="text-xs text-[#6E6F71] mt-1">En-boy oranı korunarak yönetici girişinde ve katılımcı sayfalarında gösterilir.</p>
            </div>

            <div class="rounded-xl border border-[#E4E4E5] p-5 flex flex-col items-center justify-center min-h-[120px] text-center bg-[#C4161C]">
                <?php if (!empty($logoInfo['exists'])): ?>
                    <span class="inline-flex rounded-lg bg-white p-2">
                        <img id="currentApprovedLogoImg" src="<?= e((string) $logoInfo['url']) ?>" alt="Onaylı GençTek Logosu"
                             class="max-h-16 max-w-[240px] w-auto h-auto object-contain">
                    </span>
                    <span class="mt-2 text-[11px] text-white/90 font-mono"><?= e((string) $logoInfo['relative_path']) ?></span>
                <?php else: ?>
                    <p class="text-sm font-bold text-white">Onaylı logo dosyası henüz eklenmedi</p>
                    <p class="text-xs text-white/85 mt-1">
                        Aşağıdan yükleyebilir veya sunucuda <code class="font-mono underline">assets/img/logo.png</code> yoluna koyabilirsiniz.
                    </p>
                <?php endif; ?>
            </div>

            <form id="logoUploadForm" class="space-y-3">
                <input type="file" id="approvedLogoInput" accept="image/png,image/svg+xml,image/webp,image/jpeg" required
                       class="w-full text-xs text-[#555558] file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-bold file:bg-[#FDF1F1] file:text-[#8E1014]">
                <div class="flex flex-wrap gap-2">
                    <button type="submit" class="portal-btn-primary flex-1 py-2.5 text-sm">Onaylı Logoyu Yükle</button>
                    <?php if (!empty($logoInfo['exists']) && ($logoInfo['source'] ?? '') === 'uploaded'): ?>
                        <button type="button" id="removeLogoBtn" class="portal-btn-secondary px-3 py-2 text-xs">Kaldır</button>
                    <?php endif; ?>
                </div>
            </form>

            <button type="button" id="deriveColorsBtn" class="portal-btn-secondary w-full py-2 text-xs">
                Yüklü Logodan Geçici Tema Renkleri Öner
            </button>
        </div>

        <div class="lg:col-span-7 portal-card p-6">
            <div class="flex items-center justify-between gap-2 pb-4 border-b border-[#E4E4E5]">
                <h2 class="font-display font-bold text-lg text-[#414042]">Merkezi Tema &amp; KVKK Aydınlatma Metni</h2>
                <button type="button" id="resetDefaultPaletteBtn" class="portal-btn-secondary text-xs px-3 py-1.5">
                    GençTek Portal Paletine Sıfırla
                </button>
            </div>

            <form id="themeSettingsForm" class="mt-5 space-y-4">
                <div>
                    <label for="institutionNameInput" class="block text-xs font-bold uppercase text-[#6E6F71] mb-1">Kurumsal İbare</label>
                    <input type="text" id="institutionNameInput" value="<?= e($branding['institution_name']) ?>"
                           class="w-full px-3.5 py-2.5 rounded-lg border border-[#E4E4E5] bg-[#F6F6F7] text-sm">
                </div>

                <input type="hidden" id="themePaletteSource" value="<?= e($branding['theme_palette_source']) ?>">

                <div class="grid grid-cols-2 sm:grid-cols-5 gap-3">
                    <label class="block p-2.5 rounded-lg border border-[#E4E4E5] bg-[#F6F6F7]"><span class="block text-[11px] font-bold text-[#414042] mb-1">Marka Kırmızı</span><input type="color" id="themePrimary" value="<?= e($branding['theme_primary']) ?>" class="w-full h-9 rounded cursor-pointer"></label>
                    <label class="block p-2.5 rounded-lg border border-[#E4E4E5] bg-[#F6F6F7]"><span class="block text-[11px] font-bold text-[#414042] mb-1">Antrasit</span><input type="color" id="themeSecondary" value="<?= e($branding['theme_secondary']) ?>" class="w-full h-9 rounded cursor-pointer"></label>
                    <label class="block p-2.5 rounded-lg border border-[#E4E4E5] bg-[#F6F6F7]"><span class="block text-[11px] font-bold text-[#414042] mb-1">Koyu Kırmızı</span><input type="color" id="themeAccentCyan" value="<?= e($branding['theme_accent_cyan']) ?>" class="w-full h-9 rounded cursor-pointer"></label>
                    <label class="block p-2.5 rounded-lg border border-[#E4E4E5] bg-[#F6F6F7]"><span class="block text-[11px] font-bold text-[#414042] mb-1">Yumuşak Vurgu</span><input type="color" id="themeAccentOrange" value="<?= e($branding['theme_accent_orange']) ?>" class="w-full h-9 rounded cursor-pointer"></label>
                    <label class="block p-2.5 rounded-lg border border-[#E4E4E5] bg-[#F6F6F7]"><span class="block text-[11px] font-bold text-[#414042] mb-1">Sayfa Zemini</span><input type="color" id="themeBackground" value="<?= e($branding['theme_background']) ?>" class="w-full h-9 rounded cursor-pointer"></label>
                </div>

                <div class="pt-3 border-t border-[#E4E4E5] space-y-3">
                    <h3 class="text-xs font-bold uppercase tracking-wider text-[#414042]">Katılımcı Sayfası KVKK Aydınlatma Metni</h3>
                    <input type="text" id="kvkkNoticeTitle" value="<?= e($branding['kvkk_notice_title']) ?>" class="w-full px-3.5 py-2 rounded-lg border border-[#E4E4E5] bg-[#F6F6F7] text-sm">
                    <textarea id="kvkkNoticeText" rows="5" placeholder="Kurumunuzun onaylı KVKK aydınlatma metnini buraya yapıştırın..." class="w-full px-3.5 py-2.5 rounded-lg border border-[#E4E4E5] bg-[#F6F6F7] text-xs leading-relaxed"><?= e($branding['kvkk_notice_text']) ?></textarea>
                </div>

                <button type="submit" class="portal-btn-primary py-2.5 px-6 text-sm">Tema ve Aydınlatma Metnini Kaydet</button>
            </form>
        </div>
    </div>

    <!-- =================================================================== -->
    <!-- SEKME 5: YÖNETİCİ KULLANICILARI (EKLEME, SİLME, ŞİFRE DEĞİŞTİRME)   -->
    <!-- =================================================================== -->
    <div id="tab-admins" class="admin-tab-panel hidden grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div class="lg:col-span-5 space-y-6">
            <?php if ($isSuperAdmin): ?>
            <form id="createAdminForm" class="portal-card p-6 space-y-3">
                <h2 class="font-display font-bold text-base text-[#414042]">Yeni Yönetici Ekle</h2>
                <p class="text-xs text-[#6E6F71]">Yeni yönetici hesapları en az 8 karakterli güvenli parola ile eklenir.</p>
                <div>
                    <label for="newAdminFullName" class="block text-[11px] font-bold uppercase text-[#6E6F71] mb-1">Ad Soyad</label>
                    <input type="text" id="newAdminFullName" required placeholder="Örn: Ayşe Demir" class="w-full px-3 py-2 rounded-lg border border-[#E4E4E5] bg-[#F6F6F7] text-sm">
                </div>
                <div class="grid grid-cols-2 gap-2">
                    <div>
                        <label for="newAdminUsername" class="block text-[11px] font-bold uppercase text-[#6E6F71] mb-1">Kullanıcı Adı</label>
                        <input type="text" id="newAdminUsername" required minlength="3" maxlength="50" placeholder="ayse.demir" class="w-full px-3 py-2 rounded-lg border border-[#E4E4E5] bg-[#F6F6F7] text-sm">
                    </div>
                    <div>
                        <label for="newAdminRole" class="block text-[11px] font-bold uppercase text-[#6E6F71] mb-1">Rol</label>
                        <select id="newAdminRole" class="w-full px-3 py-2 rounded-lg border border-[#E4E4E5] bg-[#F6F6F7] text-sm">
                            <option value="editor">Editör</option>
                            <option value="superadmin">Süper Yönetici</option>
                        </select>
                    </div>
                </div>
                <div>
                    <label for="newAdminEmail" class="block text-[11px] font-bold uppercase text-[#6E6F71] mb-1">E-Posta</label>
                    <input type="email" id="newAdminEmail" required placeholder="ayse.demir@meb.gov.tr" class="w-full px-3 py-2 rounded-lg border border-[#E4E4E5] bg-[#F6F6F7] text-sm">
                </div>
                <div>
                    <label for="newAdminPassword" class="block text-[11px] font-bold uppercase text-[#6E6F71] mb-1">Parola (En az 8 karakter)</label>
                    <input type="password" id="newAdminPassword" required minlength="8" autocomplete="new-password" class="w-full px-3 py-2 rounded-lg border border-[#E4E4E5] bg-[#F6F6F7] text-sm">
                </div>
                <button type="submit" class="portal-btn-primary w-full py-2.5 text-sm">Yönetici Ekle</button>
            </form>
            <?php endif; ?>

            <form id="changeMyPasswordForm" class="portal-card p-6 space-y-3">
                <h2 class="font-display font-bold text-base text-[#414042]">Kendi Parolamı Değiştir</h2>
                <div>
                    <label for="myCurrentPassword" class="block text-[11px] font-bold uppercase text-[#6E6F71] mb-1">Mevcut Parola</label>
                    <input type="password" id="myCurrentPassword" required autocomplete="current-password" class="w-full px-3 py-2 rounded-lg border border-[#E4E4E5] bg-[#F6F6F7] text-sm">
                </div>
                <div class="grid grid-cols-2 gap-2">
                    <div>
                        <label for="myNewPassword" class="block text-[11px] font-bold uppercase text-[#6E6F71] mb-1">Yeni Parola</label>
                        <input type="password" id="myNewPassword" required minlength="8" autocomplete="new-password" class="w-full px-3 py-2 rounded-lg border border-[#E4E4E5] bg-[#F6F6F7] text-sm">
                    </div>
                    <div>
                        <label for="myNewPasswordConfirm" class="block text-[11px] font-bold uppercase text-[#6E6F71] mb-1">Tekrar</label>
                        <input type="password" id="myNewPasswordConfirm" required minlength="8" autocomplete="new-password" class="w-full px-3 py-2 rounded-lg border border-[#E4E4E5] bg-[#F6F6F7] text-sm">
                    </div>
                </div>
                <button type="submit" class="portal-btn-charcoal w-full py-2.5 text-sm">Parolamı Güncelle</button>
            </form>
        </div>

        <div class="lg:col-span-7 portal-card p-6">
            <h2 class="font-display font-bold text-lg text-[#414042] mb-4">Kayıtlı Yönetici Hesapları</h2>
            <div class="overflow-x-auto">
                <table class="w-full text-left text-xs">
                    <thead>
                        <tr class="border-b border-[#E4E4E5] text-[#6E6F71] bg-[#F6F6F7]">
                            <th class="py-2.5 px-3">Ad Soyad</th>
                            <th class="py-2.5 px-3">Kullanıcı / E-Posta</th>
                            <th class="py-2.5 px-3">Rol</th>
                            <th class="py-2.5 px-3">İşlemler</th>
                        </tr>
                    </thead>
                    <tbody id="adminsTableBody" class="divide-y divide-[#E4E4E5]"></tbody>
                </table>
            </div>
        </div>
    </div>
</section>

<!-- Yönetici Bilgilerini Güncelleme Modalı -->
<dialog id="adminEditModal" class="rounded-2xl p-0 border border-[#E4E4E5] shadow-2xl max-w-md w-full backdrop:bg-black/50">
    <form id="adminEditModalForm" class="p-6 space-y-4">
        <input type="hidden" id="editAdminId">
        <div class="flex items-center justify-between border-b border-[#E4E4E5] pb-3">
            <h3 id="editAdminModalTitle" class="font-display font-bold text-base text-[#414042] truncate">Kullanıcı Bilgilerini Güncelle</h3>
            <button type="button" id="closeEditAdminModalBtn" class="text-[#6E6F71] hover:text-[#414042] text-xl leading-none px-1">&times;</button>
        </div>
        <div>
            <label for="editAdminFullName" class="block text-xs font-bold uppercase text-[#414042] mb-1">Ad Soyad</label>
            <input type="text" id="editAdminFullName" required minlength="2" maxlength="150" class="w-full px-3 py-2 rounded-lg border border-[#E4E4E5] bg-[#F6F6F7] text-sm">
        </div>
        <div class="grid grid-cols-2 gap-2">
            <div>
                <label for="editAdminUsername" class="block text-xs font-bold uppercase text-[#414042] mb-1">Kullanıcı Adı</label>
                <input type="text" id="editAdminUsername" required minlength="3" maxlength="50" class="w-full px-3 py-2 rounded-lg border border-[#E4E4E5] bg-[#F6F6F7] text-sm">
            </div>
            <div id="editAdminRoleWrapper">
                <label for="editAdminRole" class="block text-xs font-bold uppercase text-[#414042] mb-1">Rol</label>
                <select id="editAdminRole" class="w-full px-3 py-2 rounded-lg border border-[#E4E4E5] bg-[#F6F6F7] text-sm">
                    <option value="editor">Editör</option>
                    <option value="superadmin">Süper Yönetici</option>
                </select>
            </div>
        </div>
        <div>
            <label for="editAdminEmail" class="block text-xs font-bold uppercase text-[#414042] mb-1">E-Posta</label>
            <input type="email" id="editAdminEmail" required class="w-full px-3 py-2 rounded-lg border border-[#E4E4E5] bg-[#F6F6F7] text-sm">
        </div>
        <button type="submit" class="portal-btn-primary w-full py-2.5 text-xs">Bilgileri Güncelle</button>
    </form>
</dialog>

<!-- Yönetici Parola Sıfırlama Modalı -->
<dialog id="adminPasswordModal" class="rounded-2xl p-0 border border-[#E4E4E5] shadow-2xl max-w-sm w-full backdrop:bg-black/50">
    <form id="adminPasswordModalForm" class="p-6 space-y-4">
        <input type="hidden" id="pwModalAdminId">
        <div class="flex items-center justify-between border-b border-[#E4E4E5] pb-3">
            <h3 id="pwModalTitle" class="font-display font-bold text-base text-[#414042] truncate">Parola Değiştir</h3>
            <button type="button" id="closePwModalBtn" class="text-[#6E6F71] hover:text-[#414042] text-xl leading-none px-1">&times;</button>
        </div>
        <div>
            <label for="pwModalNewPassword" class="block text-xs font-bold uppercase text-[#414042] mb-1">Yeni Parola (En az 8 karakter)</label>
            <input type="password" id="pwModalNewPassword" required minlength="8" autocomplete="new-password" class="w-full px-3 py-2 rounded-lg border border-[#E4E4E5] bg-[#F6F6F7] text-sm">
        </div>
        <button type="submit" class="portal-btn-primary w-full py-2.5 text-xs">Parolayı Kaydet</button>
    </form>
</dialog>

<!-- Etkinlik Yayın Tarih & Saat Düzenleme Modalı -->
<dialog id="eventScheduleModal" class="rounded-2xl p-0 border border-[#E4E4E5] shadow-2xl max-w-md w-full backdrop:bg-black/50">
    <form id="eventScheduleForm" class="p-6 space-y-4">
        <input type="hidden" id="schedEventId">
        <div class="flex items-center justify-between border-b border-[#E4E4E5] pb-3">
            <h3 id="schedModalTitle" class="font-display font-bold text-base text-[#414042] truncate">Yayın Tarih &amp; Saati</h3>
            <button type="button" id="closeSchedModalBtn" class="text-[#6E6F71] hover:text-[#414042] text-xl leading-none px-1">&times;</button>
        </div>
        <p class="text-xs text-[#6E6F71]">
            Boş bırakılan sınır sınırsız kabul edilir. Etkinlik "Yayında" durumundaysa başlama saatinde otomatik açılır, bitiş saatinde otomatik kapanır.
        </p>
        <div>
            <div class="text-xs font-bold uppercase text-[#414042] mb-1">Yayına Başlama</div>
            <div class="grid grid-cols-2 gap-2">
                <div>
                    <label for="schedStartDate" class="block text-[11px] text-[#6E6F71] mb-0.5">Tarih</label>
                    <input type="date" id="schedStartDate" class="w-full px-3 py-2 rounded-lg border border-[#E4E4E5] bg-[#F6F6F7] text-sm">
                </div>
                <div>
                    <label for="schedStartTime" class="block text-[11px] text-[#6E6F71] mb-0.5">Saat</label>
                    <input type="time" id="schedStartTime" step="60" class="w-full px-3 py-2 rounded-lg border border-[#E4E4E5] bg-[#F6F6F7] text-sm">
                </div>
            </div>
        </div>
        <div>
            <div class="text-xs font-bold uppercase text-[#414042] mb-1">Yayından Kalkma</div>
            <div class="grid grid-cols-2 gap-2">
                <div>
                    <label for="schedEndDate" class="block text-[11px] text-[#6E6F71] mb-0.5">Tarih</label>
                    <input type="date" id="schedEndDate" class="w-full px-3 py-2 rounded-lg border border-[#E4E4E5] bg-[#F6F6F7] text-sm">
                </div>
                <div>
                    <label for="schedEndTime" class="block text-[11px] text-[#6E6F71] mb-0.5">Saat</label>
                    <input type="time" id="schedEndTime" step="60" class="w-full px-3 py-2 rounded-lg border border-[#E4E4E5] bg-[#F6F6F7] text-sm">
                </div>
            </div>
        </div>
        <div class="flex gap-2 pt-2">
            <button type="button" id="clearSchedBtn" class="portal-btn-secondary px-3 py-2 text-xs">Süresiz Yap</button>
            <button type="submit" class="portal-btn-primary flex-1 py-2 text-xs">Zamanlamayı Kaydet</button>
        </div>
    </form>
</dialog>

<!-- Etkinlik QR Kod Paylaşım Modalı -->
<dialog id="eventQrModal" class="rounded-2xl p-0 border border-[#E4E4E5] shadow-2xl max-w-sm w-full backdrop:bg-black/50">
    <div class="p-6 space-y-4 text-center">
        <div class="flex items-center justify-between border-b border-[#E4E4E5] pb-3">
            <h3 id="qrModalTitle" class="font-display font-bold text-base text-[#414042] truncate">Etkinlik QR Kodu</h3>
            <button type="button" id="closeQrModalBtn" class="text-[#6E6F71] hover:text-[#414042] text-xl leading-none px-1">&times;</button>
        </div>
        <div id="qrCodeCanvasHost" class="flex items-center justify-center p-4 rounded-xl bg-white border border-[#E4E4E5]"></div>
        <p id="qrModalUrlText" class="text-[11px] font-mono text-[#6E6F71] break-all"></p>
        <div class="flex gap-2">
            <button type="button" id="copyQrUrlBtn" class="portal-btn-secondary flex-1 py-2 text-xs">Bağlantıyı Kopyala</button>
            <button type="button" id="downloadQrPngBtn" class="portal-btn-primary flex-1 py-2 text-xs">QR PNG İndir</button>
        </div>
    </div>
</dialog>

<script src="<?= e(asset_url('js/admin.js')) ?>" defer></script>

<?php require_once __DIR__ . '/../includes/footer.php'; ?>
