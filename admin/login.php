<?php
declare(strict_types=1);

/**
 * T.C. Millî Eğitim Bakanlığı - GençTek Sertifika Otomasyonu
 * Yönetici Giriş Sayfası (GençTek Portal Tasarımı)
 */

require_once __DIR__ . '/../config/config.php';
require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../includes/helpers.php';
require_once __DIR__ . '/../includes/auth.php';

enforce_production_https(false);

if (is_admin_logged_in()) {
    header('Location: ' . app_url('admin/index.php'));
    exit;
}

$errorMessage = '';
$infoMessage  = !empty($_GET['logged_out']) ? 'Oturumunuz güvenli biçimde sonlandırıldı.' : '';

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    $csrf = $_POST['csrf_token'] ?? null;
    if (!verify_csrf(is_string($csrf) ? $csrf : null)) {
        http_response_code(403);
        $errorMessage = 'Güvenlik doğrulaması (CSRF) başarısız. Lütfen sayfayı yenileyip tekrar deneyin.';
    } else {
        $identifier = trim((string) ($_POST['identifier'] ?? ''));
        $password   = (string) ($_POST['password'] ?? '');

        if ($identifier === '' || $password === '') {
            http_response_code(400);
            $errorMessage = 'Kullanıcı adı/e-posta ve parola alanları zorunludur.';
        } else {
            try {
                $pdo = Database::getConnection();
                $result = login_admin($pdo, $identifier, $password);
                if ($result['success']) {
                    header('Location: ' . app_url('admin/index.php'), true, 303);
                    exit;
                }
                if (!empty($result['rate_limited'])) {
                    http_response_code(429);
                    header('Retry-After: ' . (string) ($result['retry_after'] ?? LOGIN_WINDOW_SECONDS));
                } else {
                    http_response_code(401);
                }
                $errorMessage = (string) ($result['message'] ?? 'Giriş başarısız.');
            } catch (Throwable $e) {
                http_response_code(500);
                $errorMessage = APP_DEBUG
                    ? 'Veritabanı hatası: ' . $e->getMessage()
                    : 'Giriş sırasında bir sistem hatası oluştu.';
            }
        }
    }
}

$pageTitle = 'Yönetici Girişi';
$activeNav = 'admin';

require_once __DIR__ . '/../includes/header.php';
?>

<section class="max-w-md mx-auto px-4 sm:px-6 py-14">
    <div class="portal-panel overflow-hidden">
        <div class="px-6 py-7 text-white bg-[#C4161C]">
            <div class="mb-4 flex items-center justify-start">
                <?php if (!empty($branding['logo']['exists'])): ?>
                    <span class="inline-flex items-center rounded-lg bg-white px-2.5 py-1.5">
                        <?= render_approved_logo($branding, 'login') ?>
                    </span>
                <?php else: ?>
                    <?= render_approved_logo($branding, 'login') ?>
                <?php endif; ?>
            </div>
            <h1 class="font-display text-xl font-bold text-white">Yönetici Paneli Girişi</h1>
            <p class="text-xs text-white/85 mt-1"><?= e($branding['institution_name']) ?></p>
        </div>

        <form method="POST" action="<?= e(app_url('admin/login.php')) ?>" class="p-6 space-y-4">
            <?= csrf_field() ?>

            <?php if ($infoMessage !== ''): ?>
                <div class="p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm" role="status">
                    <?= e($infoMessage) ?>
                </div>
            <?php endif; ?>

            <?php if ($errorMessage !== ''): ?>
                <div class="p-3.5 rounded-lg bg-[#FDF1F1] border border-[#C4161C] text-[#8E1014] text-sm" role="alert">
                    <?= e($errorMessage) ?>
                </div>
            <?php endif; ?>

            <div>
                <label for="identifier" class="block text-xs font-bold uppercase tracking-wider text-[#414042] mb-1.5">
                    Kullanıcı Adı veya E-Posta
                </label>
                <input type="text"
                       id="identifier"
                       name="identifier"
                       required
                       autocomplete="username"
                       value="<?= e($_POST['identifier'] ?? '') ?>"
                       class="w-full px-4 py-2.5 rounded-lg border border-[#E4E4E5] bg-[#F6F6F7] text-[#414042] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#C4161C]">
            </div>

            <div>
                <label for="password" class="block text-xs font-bold uppercase tracking-wider text-[#414042] mb-1.5">
                    Parola
                </label>
                <input type="password"
                       id="password"
                       name="password"
                       required
                       autocomplete="current-password"
                       class="w-full px-4 py-2.5 rounded-lg border border-[#E4E4E5] bg-[#F6F6F7] text-[#414042] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#C4161C]">
            </div>

            <button type="submit" class="portal-btn-primary w-full py-3 text-sm">
                Giriş Yap
            </button>
        </form>
    </div>
</section>

<?php require_once __DIR__ . '/../includes/footer.php'; ?>
