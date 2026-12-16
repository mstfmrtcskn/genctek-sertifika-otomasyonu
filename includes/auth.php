<?php
declare(strict_types=1);

/**
 * T.C. Millî Eğitim Bakanlığı - GençTek Sertifika Otomasyonu
 * Yönetici Oturum Yönetimi, Güvenli Parola Karma, CSRF ve Hız Sınırlı Giriş
 */

require_once __DIR__ . '/../config/config.php';
require_once __DIR__ . '/helpers.php';
require_once __DIR__ . '/rate_limit.php';

/**
 * Güvenli parola karma algoritması (Argon2id destekliyse öncelikli, yoksa Bcrypt cost=12)
 */
function hash_admin_password(string $plainPassword): string
{
    if (defined('PASSWORD_ARGON2ID')) {
        return password_hash($plainPassword, PASSWORD_ARGON2ID, [
            'memory_cost' => 65536,
            'time_cost'   => 4,
            'threads'     => 1,
        ]);
    }
    return password_hash($plainPassword, PASSWORD_BCRYPT, ['cost' => 12]);
}

function admin_password_needs_rehash(string $hash): bool
{
    if (defined('PASSWORD_ARGON2ID')) {
        return password_needs_rehash($hash, PASSWORD_ARGON2ID, [
            'memory_cost' => 65536,
            'time_cost'   => 4,
            'threads'     => 1,
        ]);
    }
    return password_needs_rehash($hash, PASSWORD_BCRYPT, ['cost' => 12]);
}

/**
 * Güvenli PHP oturumunu başlatır (HttpOnly, SameSite=Lax, üretimde Secure zorunlu)
 */
function start_secure_session(): void
{
    if (session_status() === PHP_SESSION_ACTIVE) {
        return;
    }

    $secureCookie = is_https_request() || APP_IS_PRODUCTION;

    ini_set('session.use_strict_mode', '1');
    ini_set('session.use_only_cookies', '1');
    ini_set('session.cookie_httponly', '1');
    ini_set('session.cookie_secure', $secureCookie ? '1' : '0');
    ini_set('session.cookie_samesite', 'Lax');

    session_name(APP_IS_PRODUCTION ? '__Host-GENCTEK_SESSID' : 'GENCTEK_SESSID');
    session_set_cookie_params([
        'lifetime' => 0,
        'path'     => '/',
        'domain'   => '',
        'secure'   => $secureCookie,
        'httponly' => true,
        'samesite' => 'Lax',
    ]);

    session_start();
}

function csrf_token(): string
{
    start_secure_session();
    if (empty($_SESSION['csrf_token'])) {
        $_SESSION['csrf_token'] = bin2hex(random_bytes(32));
    }
    return (string) $_SESSION['csrf_token'];
}

function csrf_field(): string
{
    return '<input type="hidden" name="csrf_token" value="' . e(csrf_token()) . '">';
}

function verify_csrf(?string $token): bool
{
    start_secure_session();
    $sessionToken = $_SESSION['csrf_token'] ?? '';
    if (!is_string($token) || $token === '' || !is_string($sessionToken) || $sessionToken === '') {
        return false;
    }
    return hash_equals($sessionToken, $token);
}

function is_admin_logged_in(): bool
{
    start_secure_session();
    return !empty($_SESSION['admin']['id']);
}

function current_admin(): ?array
{
    start_secure_session();
    return isset($_SESSION['admin']) && is_array($_SESSION['admin']) ? $_SESSION['admin'] : null;
}

/**
 * Korumalı yönetici sayfaları ve API uç noktaları için yetkilendirme kapısı
 */
function require_admin_auth(bool $isApi = false): void
{
    enforce_production_https($isApi);

    if (!is_admin_logged_in()) {
        if ($isApi) {
            json_response([
                'success' => false,
                'error'   => 'Bu işlem için yönetici oturumu gereklidir.',
            ], 401);
        }

        header('Cache-Control: no-store, no-cache, must-revalidate');
        header('Location: ' . app_url('admin/login.php'), true, 302);
        exit;
    }
}

/**
 * Hız sınırlı (brute-force korumalı) yönetici kimlik doğrulama
 */
function login_admin(PDO $pdo, string $identifier, string $password): array
{
    $cleanId = mb_strtolower(trim($identifier));
    $ip = rate_limit_client_ip();

    // IP + Hesap ve genel IP hız sınırı kontrolü
    $pairLimit = rate_limit_check($pdo, 'admin_login_pair', $ip . '|' . $cleanId, LOGIN_MAX_ATTEMPTS, LOGIN_WINDOW_SECONDS);
    $ipLimit   = rate_limit_check($pdo, 'admin_login_ip', $ip, LOGIN_MAX_ATTEMPTS * 3, LOGIN_WINDOW_SECONDS);

    if (!$pairLimit['allowed'] || !$ipLimit['allowed']) {
        $waitSec = max($pairLimit['retry_after'], $ipLimit['retry_after']);
        $waitMin = max(1, (int) ceil($waitSec / 60));
        log_audit($pdo, 'admin_login_rate_limited', 'admin', null, ['retry_after_sec' => $waitSec], null);
        return [
            'success'      => false,
            'rate_limited' => true,
            'retry_after'  => $waitSec,
            'message'      => "Çok fazla başarısız giriş denemesi yapıldı. Lütfen {$waitMin} dakika sonra tekrar deneyin.",
        ];
    }

    $stmt = $pdo->prepare(
        'SELECT id, username, email, full_name, password_hash, role, is_active
         FROM admins
         WHERE (LOWER(username) = :id1 OR LOWER(email) = :id2)
         LIMIT 1'
    );
    $stmt->execute([':id1' => $cleanId, ':id2' => $cleanId]);
    $admin = $stmt->fetch();

    // Zamanlama saldırısına karşı kullanıcı bulunmasa bile sabit maliyetli doğrulama
    $dummyHash = '$2y$12$abcdefghijklmnopqrstuuABCDEFGHIJKLMNOPQRSTUVWXYZ01234';
    $hashToCheck = $admin ? (string) $admin['password_hash'] : $dummyHash;
    $passwordOk = password_verify($password, $hashToCheck);

    if (!$admin || !$passwordOk) {
        rate_limit_hit($pdo, 'admin_login_pair', $ip . '|' . $cleanId, LOGIN_WINDOW_SECONDS);
        rate_limit_hit($pdo, 'admin_login_ip', $ip, LOGIN_WINDOW_SECONDS);
        log_audit($pdo, 'admin_login_failed', 'admin', $admin ? (int) $admin['id'] : null, [], null);
        return ['success' => false, 'message' => 'Kullanıcı adı veya parola hatalı.'];
    }

    if ((int) $admin['is_active'] !== 1) {
        rate_limit_hit($pdo, 'admin_login_pair', $ip . '|' . $cleanId, LOGIN_WINDOW_SECONDS);
        return ['success' => false, 'message' => 'Bu yönetici hesabı pasif durumdadır.'];
    }

    // Başarılı giriş: hız sınırı sayacını sıfırla, gerekirse parola karmasını yükselt
    rate_limit_clear($pdo, 'admin_login_pair', $ip . '|' . $cleanId);

    if (admin_password_needs_rehash((string) $admin['password_hash'])) {
        $rehash = $pdo->prepare('UPDATE admins SET password_hash = :hash WHERE id = :id');
        $rehash->execute([
            ':hash' => hash_admin_password($password),
            ':id'   => (int) $admin['id'],
        ]);
    }

    start_secure_session();
    session_regenerate_id(true);
    $_SESSION['csrf_token'] = bin2hex(random_bytes(32));

    $_SESSION['admin'] = [
        'id'        => (int) $admin['id'],
        'username'  => (string) $admin['username'],
        'email'     => (string) $admin['email'],
        'full_name' => (string) $admin['full_name'],
        'role'      => (string) $admin['role'],
    ];

    $update = $pdo->prepare(
        DB_DRIVER === 'mysql'
            ? 'UPDATE admins SET last_login_at = NOW() WHERE id = :id'
            : "UPDATE admins SET last_login_at = datetime('now', 'localtime') WHERE id = :id"
    );
    $update->execute([':id' => (int) $admin['id']]);

    log_audit($pdo, 'admin_login_success', 'admin', (int) $admin['id'], [], (int) $admin['id']);

    return ['success' => true, 'admin' => $_SESSION['admin']];
}

function logout_admin(?PDO $pdo = null): void
{
    start_secure_session();
    $adminId = isset($_SESSION['admin']['id']) ? (int) $_SESSION['admin']['id'] : null;

    if ($pdo instanceof PDO && $adminId !== null) {
        log_audit($pdo, 'admin_logout', 'admin', $adminId, [], $adminId);
    }

    $_SESSION = [];

    if (ini_get('session.use_cookies')) {
        $params = session_get_cookie_params();
        setcookie(
            session_name(),
            '',
            [
                'expires'  => time() - 42000,
                'path'     => $params['path'] ?: '/',
                'domain'   => $params['domain'] ?: '',
                'secure'   => (bool) $params['secure'],
                'httponly' => true,
                'samesite' => $params['samesite'] ?: 'Lax',
            ]
        );
    }

    session_destroy();
}
