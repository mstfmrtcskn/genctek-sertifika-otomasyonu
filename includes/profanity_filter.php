<?php
declare(strict_types=1);

/**
 * T.C. Millî Eğitim Bakanlığı - GençTek Sertifika Otomasyonu
 * Türkçe Duyarlı Küfür ve Argo Filtresi
 *
 * - assets/data/profanity_rules.json tek doğruluk kaynağını kullanır.
 * - "Çağrı Işık", "Ahmet Şık", "Aşık Veysel", "Kamil", "Kemal", "Alparslan" gibi
 *   gerçek Türkçe ad-soyadlarda yanlış pozitif (false positive) üretmez.
 * - Harf uzatma ("siiiiktir") ve nokta/boşluk ayırma ("a.m.k", "o.ç") hilelerini yakalar.
 */

function profanity_tr_lower(string $text): string
{
    $mapped = strtr($text, [
        'İ' => 'i',
        'I' => 'ı',
        'Ş' => 'ş',
        'Ğ' => 'ğ',
        'Ü' => 'ü',
        'Ö' => 'ö',
        'Ç' => 'ç',
    ]);
    return mb_strtolower($mapped, 'UTF-8');
}

function profanity_rules(): array
{
    static $cache = null;
    if (is_array($cache)) {
        return $cache;
    }

    $path = dirname(__DIR__) . '/assets/data/profanity_rules.json';
    $raw = is_file($path) ? file_get_contents($path) : false;
    $parsed = is_string($raw) ? json_decode($raw, true) : null;
    if (!is_array($parsed)) {
        $parsed = [
            'error_message'       => 'Sertifika ad soyad alanında uygunsuz, küfür veya argo ifadeler kullanılamaz.',
            'exact_words'         => [],
            'word_prefixes'       => [],
            'contains_substrings' => [],
            'phrases'             => [],
        ];
    }

    $exactMap = [];
    foreach (($parsed['exact_words'] ?? []) as $w) {
        $nw = profanity_tr_lower(trim((string) $w));
        if ($nw !== '') {
            $exactMap[$nw] = true;
        }
    }

    $prefixes = [];
    foreach (($parsed['word_prefixes'] ?? []) as $p) {
        $np = profanity_tr_lower(trim((string) $p));
        if ($np !== '') {
            $prefixes[] = $np;
        }
    }

    $contains = [];
    foreach (($parsed['contains_substrings'] ?? []) as $s) {
        $ns = profanity_tr_lower(trim((string) $s));
        if ($ns !== '') {
            $contains[] = $ns;
        }
    }

    $phrases = [];
    foreach (($parsed['phrases'] ?? []) as $ph) {
        $nph = trim((string) preg_replace('/\s+/u', ' ', profanity_tr_lower((string) $ph)));
        if ($nph !== '') {
            $phrases[] = $nph;
        }
    }

    $cache = [
        'error_message'       => (string) ($parsed['error_message'] ?? 'Sertifika ad soyad alanında uygunsuz, küfür veya argo ifadeler kullanılamaz.'),
        'exact_map'           => $exactMap,
        'word_prefixes'       => $prefixes,
        'contains_substrings' => $contains,
        'phrases'             => $phrases,
    ];
    return $cache;
}

function profanity_collapse_repeats(string $token, int $minRun = 2): string
{
    $pattern = $minRun <= 2 ? '/(\p{L})\1+/u' : '/(\p{L})\1{2,}/u';
    return (string) preg_replace($pattern, '$1', $token);
}

/**
 * Verilen ad-soyad metninde küfür/argo tespit edilirse kullanıcıya gösterilecek
 * hata mesajını döndürür; temizse null döndürür.
 */
function check_recipient_profanity(string $name): ?string
{
    $rules = profanity_rules();
    $lower = profanity_tr_lower($name);

    // Harf dışı karakterleri (nokta, tire, kesme vb.) boşluğa çevirip kelime listesi çıkar
    $spaced = trim((string) preg_replace('/[^\p{L}]+/u', ' ', $lower));
    if ($spaced === '') {
        return null;
    }
    $collapsedPhrase = trim((string) preg_replace('/(\p{L})\1{2,}/u', '$1', $spaced));

    // 1. Çok kelimeli ifadeler
    foreach ($rules['phrases'] as $phrase) {
        if (
            preg_match('/(?:^|\s)' . preg_quote($phrase, '/') . '(?:$|\s)/u', $spaced) === 1 ||
            preg_match('/(?:^|\s)' . preg_quote($phrase, '/') . '(?:$|\s)/u', $collapsedPhrase) === 1
        ) {
            return $rules['error_message'];
        }
    }

    $tokens = preg_split('/\s+/u', $spaced, -1, PREG_SPLIT_NO_EMPTY) ?: [];

    // 2. Peş peşe gelen tek-harfli token'ları birleştir ("a.m.k" / "o ç" / "s i k t i r" hilesi)
    $candidates = $tokens;
    $run = '';
    foreach ($tokens as $tok) {
        if (mb_strlen($tok, 'UTF-8') === 1) {
            $run .= $tok;
        } else {
            if (mb_strlen($run, 'UTF-8') >= 2) {
                $candidates[] = $run;
            }
            $run = '';
        }
    }
    if (mb_strlen($run, 'UTF-8') >= 2) {
        $candidates[] = $run;
    }

    // 3. Kelime bazlı tam eşleşme, ön-ek ve tartışmasız içerme kontrolü
    foreach ($candidates as $tok) {
        $forms = array_unique([
            $tok,
            profanity_collapse_repeats($tok, 3),
            profanity_collapse_repeats($tok, 2),
        ]);

        foreach ($forms as $form) {
            if (isset($rules['exact_map'][$form])) {
                return $rules['error_message'];
            }
            foreach ($rules['word_prefixes'] as $prefix) {
                if (str_starts_with($form, $prefix)) {
                    return $rules['error_message'];
                }
            }
            foreach ($rules['contains_substrings'] as $sub) {
                if (str_contains($form, $sub)) {
                    return $rules['error_message'];
                }
            }
        }
    }

    return null;
}
