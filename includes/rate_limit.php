<?php
declare(strict_types=1);

/**
 * T.C. Millî Eğitim Bakanlığı - GençTek Sertifika Otomasyonu
 * Veritabanı Tabanlı Hız Sınırlayıcı (Giriş Denemesi & Sertifika Üretim Koruması)
 *
 * Not: Kişisel veri (ad soyad vb.) kaydetmez; yalnızca karma (HMAC-SHA256) anahtarları tutar.
 */

require_once __DIR__ . '/../config/config.php';

function rate_limit_client_ip(): string
{
    if (TRUST_PROXY_HEADERS && !empty($_SERVER['HTTP_X_FORWARDED_FOR'])) {
        $parts = explode(',', (string) $_SERVER['HTTP_X_FORWARDED_FOR']);
        $candidate = trim($parts[0]);
        if (filter_var($candidate, FILTER_VALIDATE_IP)) {
            return $candidate;
        }
    }
    return (string) ($_SERVER['REMOTE_ADDR'] ?? '127.0.0.1');
}

function rate_limit_hash_key(string $bucket, string $rawKey): string
{
    return hash_hmac('sha256', $bucket . '|' . $rawKey, APP_SECRET_KEY);
}

/**
 * Verilen kova ve anahtar için mevcut penceredeki deneme sayısını kontrol eder.
 *
 * @return array{allowed: bool, remaining: int, retry_after: int, attempts: int}
 */
function rate_limit_check(PDO $pdo, string $bucket, string $rawKey, int $maxAttempts, int $windowSeconds): array
{
    $keyHash = rate_limit_hash_key($bucket, $rawKey);
    $now = time();
    $cutoff = $now - $windowSeconds;

    // Süresi dolmuş eski kayıtları temizle
    $cleanup = $pdo->prepare('DELETE FROM rate_limits WHERE expires_at <= :now');
    $cleanup->execute([':now' => $now]);

    $stmt = $pdo->prepare(
        'SELECT COUNT(*) AS cnt, MIN(created_at_ts) AS oldest_ts
         FROM rate_limits
         WHERE bucket = :bucket AND key_hash = :key_hash AND created_at_ts > :cutoff'
    );
    $stmt->execute([
        ':bucket'   => $bucket,
        ':key_hash' => $keyHash,
        ':cutoff'   => $cutoff,
    ]);
    $row = $stmt->fetch() ?: ['cnt' => 0, 'oldest_ts' => null];
    $attempts = (int) ($row['cnt'] ?? 0);
    $oldestTs = $row['oldest_ts'] !== null ? (int) $row['oldest_ts'] : $now;

    $allowed = $attempts < $maxAttempts;
    $retryAfter = $allowed ? 0 : max(1, ($oldestTs + $windowSeconds) - $now);

    return [
        'allowed'     => $allowed,
        'remaining'   => max(0, $maxAttempts - $attempts),
        'retry_after' => $retryAfter,
        'attempts'    => $attempts,
    ];
}

/**
 * Bir deneme/istek kaydı ekler.
 */
function rate_limit_hit(PDO $pdo, string $bucket, string $rawKey, int $windowSeconds): void
{
    $now = time();
    $stmt = $pdo->prepare(
        'INSERT INTO rate_limits (bucket, key_hash, created_at_ts, expires_at)
         VALUES (:bucket, :key_hash, :now, :expires_at)'
    );
    $stmt->execute([
        ':bucket'     => $bucket,
        ':key_hash'   => rate_limit_hash_key($bucket, $rawKey),
        ':now'        => $now,
        ':expires_at' => $now + $windowSeconds,
    ]);
}

/**
 * Başarılı giriş sonrasında ilgili başarısız giriş kayıtlarını temizler.
 */
function rate_limit_clear(PDO $pdo, string $bucket, string $rawKey): void
{
    $stmt = $pdo->prepare('DELETE FROM rate_limits WHERE bucket = :bucket AND key_hash = :key_hash');
    $stmt->execute([
        ':bucket'   => $bucket,
        ':key_hash' => rate_limit_hash_key($bucket, $rawKey),
    ]);
}
