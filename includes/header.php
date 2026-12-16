<?php
declare(strict_types=1);

/**
 * T.C. Millî Eğitim Bakanlığı - GençTek Sertifika Otomasyonu
 * Ortak Header Bileşeni (GençTek Portal Tasarım Sistemi: #C4161C / #414042 / #FFFFFF)
 */

require_once __DIR__ . '/../config/config.php';
require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/helpers.php';
require_once __DIR__ . '/auth.php';

enforce_production_https(false);

$pdo = null;
try {
    $pdo = Database::getConnection();
} catch (Throwable) {
    $pdo = null;
}

$branding          = get_branding_config($pdo);
$institutionName   = (string) $branding['institution_name'];
$appTitle          = (string) $branding['app_title'];
$pageTitle         = isset($pageTitle) && $pageTitle !== '' ? $pageTitle . ' | ' . $appTitle : $appTitle;
$activeNav         = $activeNav ?? 'home';
$includeExportLibs = $includeExportLibs ?? false;
$loggedAdmin       = current_admin();
?>
<!DOCTYPE html>
<html lang="tr" class="h-full scroll-smooth">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <meta name="referrer" content="no-referrer">
    <meta name="description" content="<?= e($institutionName) ?> Resmi Dijital Sertifika Otomasyon Sistemi">
    <title><?= e($pageTitle) ?></title>

    <!-- GençTek Portal Tipografisi: Archivo (Display) & Source Sans 3 (Body) -->
    <link rel="preconnect" href="https://fonts.googleapis.com">
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
    <link href="https://fonts.googleapis.com/css2?family=Archivo:wght@500;600;700;800&family=Source+Sans+3:wght@400;600;700&display=swap" rel="stylesheet">

    <script src="https://cdn.tailwindcss.com"></script>
    <script>
        tailwind.config = {
            theme: {
                extend: {
                    fontFamily: {
                        sans: ['"Source Sans 3"', '"Segoe UI"', 'system-ui', 'sans-serif'],
                        display: ['Archivo', '"Segoe UI"', 'system-ui', 'sans-serif'],
                    }
                }
            }
        };
        // Kayıtlı açık/kırmızı tema tercihini sayfa açılışında uygula
        if (localStorage.getItem('genctek_portal_theme') === 'kirmizi') {
            document.documentElement.setAttribute('data-theme', 'kirmizi');
        }
    </script>

    <style>
        :root {
            --brand-red: <?= e($branding['theme_primary']) ?>;
            --neutral-charcoal: <?= e($branding['theme_secondary']) ?>;
            --brand-red-hover: <?= e($branding['theme_accent_cyan']) ?>;
            --brand-red-soft: <?= e($branding['theme_accent_orange']) ?>;
            --surface-bg: <?= e($branding['theme_background']) ?>;
            --gt-surface: <?= e($branding['theme_surface']) ?>;
        }
    </style>

    <link rel="stylesheet" href="<?= e(asset_url('css/style.css')) ?>">
</head>
<body class="min-h-full flex flex-col antialiased">

    <!-- Sabit 72px GençTek Portal Header (#C4161C) -->
    <header class="portal-header sticky top-0 z-40">
        <div class="max-w-[1200px] mx-auto px-4 sm:px-6">
            <div class="flex items-center justify-between h-[72px] gap-4">
                <a href="<?= e(app_url('index.php')) ?>" class="flex items-center gap-3 min-w-0 focus:outline-none">
                    <div class="shrink-0 flex items-center">
                        <?php if (!empty($branding['logo']['exists'])): ?>
                            <span class="inline-flex items-center justify-center rounded-[8px] bg-white px-2 py-1">
                                <?= render_approved_logo($branding, 'header') ?>
                            </span>
                        <?php else: ?>
                            <?= render_approved_logo($branding, 'header') ?>
                        <?php endif; ?>
                    </div>
                    <?php if (!empty($branding['logo']['exists'])): ?>
                        <div class="hidden sm:flex flex-col leading-tight min-w-0">
                            <span class="font-display font-extrabold text-[1.12rem] tracking-[-0.03em] text-white uppercase">GENÇTEK</span>
                            <span class="text-[11px] text-white/85 truncate"><?= e($institutionName) ?></span>
                        </div>
                    <?php endif; ?>
                </a>

                <nav class="hidden md:flex items-center gap-2" aria-label="Ana Navigasyon">
                    <a href="<?= e(app_url('index.php')) ?>"
                       class="px-3.5 py-2 rounded-lg text-[0.92rem] font-semibold transition <?= $activeNav === 'home' ? 'bg-white/20 text-white' : 'text-white/90 hover:bg-white/10 hover:text-white' ?>">
                        Sertifika Oluştur
                    </a>

                    <button type="button" id="portalThemeToggle"
                            class="px-3.5 py-1.5 rounded-full text-xs font-bold border border-white/55 text-white hover:bg-white hover:text-[#C4161C] transition">
                        Tema
                    </button>

                    <?php if ($loggedAdmin): ?>
                        <a href="<?= e(app_url('admin/index.php')) ?>"
                           class="ml-1 px-4 py-2 rounded-[8px] text-sm font-bold bg-white text-[#C4161C] hover:bg-[#FDF1F1] transition shadow-sm">
                            Yönetim Paneli
                        </a>
                        <form method="POST" action="<?= e(app_url('admin/logout.php')) ?>" class="inline">
                            <?= csrf_field() ?>
                            <button type="submit"
                                    class="px-3 py-2 rounded-lg text-sm font-semibold text-white/90 hover:bg-white/15 hover:text-white transition">
                                Çıkış
                            </button>
                        </form>
                    <?php else: ?>
                        <a href="<?= e(app_url('admin/login.php')) ?>"
                           class="ml-1 px-4 py-2 rounded-[8px] text-sm font-bold bg-white text-[#C4161C] hover:bg-[#FDF1F1] transition shadow-sm">
                            Yönetici Girişi
                        </a>
                    <?php endif; ?>
                </nav>

                <button type="button" id="mobileMenuToggle" aria-expanded="false" aria-controls="mobileMenu" aria-label="Menü"
                        class="md:hidden inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-white/40 text-sm font-bold text-white hover:bg-white/10">
                    Menü
                </button>
            </div>
        </div>

        <div id="mobileMenu" class="hidden md:hidden border-t border-white/20 bg-[#A81318]">
            <div class="px-4 py-3 space-y-2">
                <a href="<?= e(app_url('index.php')) ?>" class="block px-3 py-2 rounded-lg text-sm font-semibold text-white hover:bg-white/10">Sertifika Oluştur</a>
                <?php if ($loggedAdmin): ?>
                    <a href="<?= e(app_url('admin/index.php')) ?>" class="block px-3 py-2 rounded-lg text-sm font-bold bg-white text-[#C4161C] text-center">Yönetim Paneli</a>
                    <form method="POST" action="<?= e(app_url('admin/logout.php')) ?>">
                        <?= csrf_field() ?>
                        <button type="submit" class="w-full px-3 py-2 rounded-lg text-sm font-semibold text-white/90 hover:bg-white/10 text-center">Çıkış Yap</button>
                    </form>
                <?php else: ?>
                    <a href="<?= e(app_url('admin/login.php')) ?>" class="block px-3 py-2 rounded-lg text-sm font-bold bg-white text-[#C4161C] text-center">Yönetici Girişi</a>
                <?php endif; ?>
            </div>
        </div>
    </header>

    <div id="toastContainer" class="fixed bottom-5 right-5 z-50 flex flex-col gap-2.5 max-w-sm w-full pointer-events-none" aria-live="polite"></div>

    <main class="flex-1">
