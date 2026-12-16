<?php
declare(strict_types=1);

/**
 * T.C. Millî Eğitim Bakanlığı - GençTek Sertifika Otomasyonu
 * Yönetici Kullanıcı Yönetimi API'si (Ekleme, Silme, Şifre Değiştirme)
 *
 * GET  /api/admins.php -> Yönetici listesi (parola karması ASLA döndürülmez)
 * POST /api/admins.php -> action: create | change_password | delete | toggle_active
 */

require_once __DIR__ . '/bootstrap.php';

api_require_method(['GET', 'POST']);
require_admin_auth(true);

$pdo   = Database::getConnection();
$me    = current_admin();
$myId  = (int) ($me['id'] ?? 0);
$myRole = (string) ($me['role'] ?? 'editor');

if ($_SERVER['REQUEST_METHOD'] === 'GET') {
    if ($myRole === 'superadmin') {
        $rows = $pdo->query(
            'SELECT id, username, email, full_name, role, is_active, last_login_at, created_at
             FROM admins
             ORDER BY id ASC'
        )->fetchAll();
    } else {
        // Editör rolü süper yöneticileri asla görmez
        $stmt = $pdo->prepare(
            "SELECT id, username, email, full_name, role, is_active, last_login_at, created_at
             FROM admins
             WHERE role != 'superadmin'
             ORDER BY id ASC"
        );
        $stmt->execute();
        $rows = $stmt->fetchAll();
    }

    json_response([
        'success'          => true,
        'can_manage_users' => $myRole === 'superadmin',
        'current_admin'    => [
            'id'       => $myId,
            'username' => (string) ($me['username'] ?? ''),
            'role'     => $myRole,
        ],
        'admins'           => array_map(static fn(array $r): array => [
            'id'            => (int) $r['id'],
            'username'      => (string) $r['username'],
            'email'         => (string) $r['email'],
            'full_name'     => (string) $r['full_name'],
            'role'          => (string) $r['role'],
            'is_active'     => (int) $r['is_active'] === 1,
            'last_login_at' => $r['last_login_at'],
            'created_at'    => $r['created_at'],
        ], $rows),
    ]);
}

// POST: CSRF kontrolü zorunlu
$payload = api_json_input();
$csrfToken = $_SERVER['HTTP_X_CSRF_TOKEN'] ?? ($payload['csrf_token'] ?? null);
if (!verify_csrf(is_string($csrfToken) ? $csrfToken : null)) {
    json_response(['success' => false, 'error' => 'CSRF güvenlik doğrulaması başarısız.'], 403);
}

$action = (string) ($payload['action'] ?? '');

if ($action === 'create') {
    if ($myRole !== 'superadmin') {
        json_response(['success' => false, 'error' => 'Yeni yönetici eklemek için süper yönetici yetkisi gereklidir.'], 403);
    }

    $username = trim((string) ($payload['username'] ?? ''));
    $email    = trim((string) ($payload['email'] ?? ''));
    $fullName = trim((string) ($payload['full_name'] ?? ''));
    $password = (string) ($payload['password'] ?? '');
    $role     = ((string) ($payload['role'] ?? 'editor')) === 'superadmin' ? 'superadmin' : 'editor';

    if ($fullName === '' || mb_strlen($fullName, 'UTF-8') < 2) {
        json_response(['success' => false, 'error' => 'Ad soyad en az 2 karakter olmalıdır.'], 400);
    }
    if (preg_match('/^[A-Za-z0-9._\-]{3,50}$/', $username) !== 1) {
        json_response(['success' => false, 'error' => 'Kullanıcı adı 3-50 karakter olmalı; yalnızca harf, rakam, nokta, tire ve alt çizgi içerebilir.'], 400);
    }
    if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
        json_response(['success' => false, 'error' => 'Geçerli bir e-posta adresi giriniz.'], 400);
    }
    if (strlen($password) < 8) {
        json_response(['success' => false, 'error' => 'Parola en az 8 karakter olmalıdır.'], 400);
    }

    $dup = $pdo->prepare('SELECT id FROM admins WHERE LOWER(username) = LOWER(:u) OR LOWER(email) = LOWER(:e) LIMIT 1');
    $dup->execute([':u' => $username, ':e' => $email]);
    if ($dup->fetch()) {
        json_response(['success' => false, 'error' => 'Bu kullanıcı adı veya e-posta adresi zaten kayıtlı.'], 409);
    }

    $ins = $pdo->prepare(
        'INSERT INTO admins (username, email, full_name, password_hash, role, is_active)
         VALUES (:u, :e, :fn, :ph, :role, 1)'
    );
    $ins->execute([
        ':u'    => $username,
        ':e'    => $email,
        ':fn'   => mb_substr($fullName, 0, 150),
        ':ph'   => hash_admin_password($password),
        ':role' => $role,
    ]);
    $newId = (int) $pdo->lastInsertId();

    log_audit($pdo, 'admin_created', 'admin', $newId, ['role' => $role], $myId);
    json_response(['success' => true, 'message' => 'Yeni yönetici hesabı oluşturuldu.', 'admin_id' => $newId], 201);
}

if ($action === 'update') {
    $targetId = isset($payload['id']) && (int) $payload['id'] > 0 ? (int) $payload['id'] : $myId;
    $fullName = trim((string) ($payload['full_name'] ?? ''));
    $username = trim((string) ($payload['username'] ?? ''));
    $email    = trim((string) ($payload['email'] ?? ''));

    if ($targetId !== $myId && $myRole !== 'superadmin') {
        json_response(['success' => false, 'error' => 'Başka bir yöneticinin bilgilerini güncellemek için süper yönetici yetkisi gereklidir.'], 403);
    }
    if ($fullName === '' || mb_strlen($fullName, 'UTF-8') < 2) {
        json_response(['success' => false, 'error' => 'Ad soyad en az 2 karakter olmalıdır.'], 400);
    }
    if (preg_match('/^[A-Za-z0-9._\-]{3,50}$/', $username) !== 1) {
        json_response(['success' => false, 'error' => 'Kullanıcı adı 3-50 karakter olmalı; yalnızca harf, rakam, nokta, tire ve alt çizgi içerebilir.'], 400);
    }
    if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
        json_response(['success' => false, 'error' => 'Geçerli bir e-posta adresi giriniz.'], 400);
    }

    $stmt = $pdo->prepare('SELECT id, role, is_active FROM admins WHERE id = :id LIMIT 1');
    $stmt->execute([':id' => $targetId]);
    $target = $stmt->fetch();
    if (!$target) {
        json_response(['success' => false, 'error' => 'Yönetici hesabı bulunamadı.'], 404);
    }

    $nextRole = (string) $target['role'];
    if ($myRole === 'superadmin' && isset($payload['role'])) {
        $reqRole = (string) $payload['role'] === 'superadmin' ? 'superadmin' : 'editor';
        if ((string) $target['role'] === 'superadmin' && $reqRole !== 'superadmin') {
            $superCount = (int) $pdo->query("SELECT COUNT(*) FROM admins WHERE role = 'superadmin' AND is_active = 1")->fetchColumn();
            if ($superCount <= 1) {
                json_response(['success' => false, 'error' => 'Sistemdeki son aktif süper yönetici rolü düşürülemez.'], 400);
            }
        }
        $nextRole = $reqRole;
    }

    $dup = $pdo->prepare('SELECT id FROM admins WHERE (LOWER(username) = LOWER(:u) OR LOWER(email) = LOWER(:e)) AND id != :id LIMIT 1');
    $dup->execute([':u' => $username, ':e' => $email, ':id' => $targetId]);
    if ($dup->fetch()) {
        json_response(['success' => false, 'error' => 'Bu kullanıcı adı veya e-posta adresi başka bir hesapta kayıtlı.'], 409);
    }

    $nowExpr = DB_DRIVER === 'mysql' ? 'NOW()' : "datetime('now','localtime')";
    $upd = $pdo->prepare(
        "UPDATE admins
         SET full_name = :fn,
             username = :u,
             email = :e,
             role = :role,
             updated_at = {$nowExpr}
         WHERE id = :id"
    );
    $safeName = mb_substr($fullName, 0, 150);
    $upd->execute([
        ':fn'   => $safeName,
        ':u'    => $username,
        ':e'    => $email,
        ':role' => $nextRole,
        ':id'   => $targetId,
    ]);

    if ($targetId === $myId && isset($_SESSION['admin']) && is_array($_SESSION['admin'])) {
        $_SESSION['admin']['full_name'] = $safeName;
        $_SESSION['admin']['username']  = $username;
        $_SESSION['admin']['role']      = $nextRole;
    }

    log_audit($pdo, 'admin_updated', 'admin', $targetId, ['self' => $targetId === $myId, 'role' => $nextRole], $myId);
    json_response([
        'success' => true,
        'message' => 'Kullanıcı bilgileri güncellendi.',
        'admin'   => [
            'id'        => $targetId,
            'full_name' => $safeName,
            'username'  => $username,
            'email'     => $email,
            'role'      => $nextRole,
        ],
    ]);
}

if ($action === 'change_password') {
    $targetId    = isset($payload['id']) && (int) $payload['id'] > 0 ? (int) $payload['id'] : $myId;
    $currentPass = (string) ($payload['current_password'] ?? '');
    $newPass     = (string) ($payload['new_password'] ?? '');

    if ($targetId !== $myId && $myRole !== 'superadmin') {
        json_response(['success' => false, 'error' => 'Başka bir yöneticinin parolasını değiştirmek için süper yönetici yetkisi gereklidir.'], 403);
    }
    if (strlen($newPass) < 8) {
        json_response(['success' => false, 'error' => 'Yeni parola en az 8 karakter olmalıdır.'], 400);
    }

    $stmt = $pdo->prepare('SELECT id, password_hash FROM admins WHERE id = :id LIMIT 1');
    $stmt->execute([':id' => $targetId]);
    $target = $stmt->fetch();
    if (!$target) {
        json_response(['success' => false, 'error' => 'Yönetici hesabı bulunamadı.'], 404);
    }

    // Kendi parolasını değiştirirken mevcut parola doğrulaması zorunludur
    if ($targetId === $myId) {
        if ($currentPass === '' || !password_verify($currentPass, (string) $target['password_hash'])) {
            json_response(['success' => false, 'error' => 'Mevcut parolanız hatalı.'], 401);
        }
    }

    $nowExpr = DB_DRIVER === 'mysql' ? 'NOW()' : "datetime('now','localtime')";
    $upd = $pdo->prepare("UPDATE admins SET password_hash = :ph, updated_at = {$nowExpr} WHERE id = :id");
    $upd->execute([
        ':ph' => hash_admin_password($newPass),
        ':id' => $targetId,
    ]);

    log_audit($pdo, 'admin_password_changed', 'admin', $targetId, ['self' => $targetId === $myId], $myId);
    json_response(['success' => true, 'message' => 'Parola başarıyla güncellendi.']);
}

if ($action === 'delete') {
    if ($myRole !== 'superadmin') {
        json_response(['success' => false, 'error' => 'Yönetici silmek için süper yönetici yetkisi gereklidir.'], 403);
    }

    $targetId = (int) ($payload['id'] ?? 0);
    if ($targetId <= 0) {
        json_response(['success' => false, 'error' => 'Geçersiz yönetici kimliği.'], 400);
    }
    if ($targetId === $myId) {
        json_response(['success' => false, 'error' => 'Kendi oturum açmış yönetici hesabınızı silemezsiniz.'], 400);
    }

    $stmt = $pdo->prepare('SELECT id, role, is_active FROM admins WHERE id = :id LIMIT 1');
    $stmt->execute([':id' => $targetId]);
    $target = $stmt->fetch();
    if (!$target) {
        json_response(['success' => false, 'error' => 'Yönetici hesabı bulunamadı.'], 404);
    }

    if ((string) $target['role'] === 'superadmin') {
        $superCount = (int) $pdo->query("SELECT COUNT(*) FROM admins WHERE role = 'superadmin' AND is_active = 1")->fetchColumn();
        if ($superCount <= 1) {
            json_response(['success' => false, 'error' => 'Sistemdeki son aktif süper yönetici hesabı silinemez.'], 400);
        }
    }

    $del = $pdo->prepare('DELETE FROM admins WHERE id = :id');
    $del->execute([':id' => $targetId]);

    log_audit($pdo, 'admin_deleted', 'admin', $targetId, [], $myId);
    json_response(['success' => true, 'message' => 'Yönetici hesabı silindi.']);
}

json_response(['success' => false, 'error' => 'Bilinmeyen işlem.'], 400);
