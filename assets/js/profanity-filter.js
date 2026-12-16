/**
 * T.C. Millî Eğitim Bakanlığı - GençTek Sertifika Otomasyonu
 * İstemci Tarafı Türkçe Duyarlı Küfür ve Argo Filtresi
 * (assets/data/profanity_rules.json ortak sözlüğünü kullanır)
 */

(function () {
    'use strict';

    let compiledRules = null;
    let loadPromise = null;

    function trLower(text) {
        return String(text || '')
            .replace(/İ/g, 'i')
            .replace(/I/g, 'ı')
            .replace(/Ş/g, 'ş')
            .replace(/Ğ/g, 'ğ')
            .replace(/Ü/g, 'ü')
            .replace(/Ö/g, 'ö')
            .replace(/Ç/g, 'ç')
            .toLowerCase();
    }

    function compile(raw) {
        const exactSet = new Set();
        (raw.exact_words || []).forEach((w) => {
            const nw = trLower(String(w).trim());
            if (nw) exactSet.add(nw);
        });
        const prefixes = (raw.word_prefixes || [])
            .map((p) => trLower(String(p).trim()))
            .filter(Boolean);
        const contains = (raw.contains_substrings || [])
            .map((s) => trLower(String(s).trim()))
            .filter(Boolean);
        const phrases = (raw.phrases || [])
            .map((ph) => trLower(String(ph)).replace(/\s+/g, ' ').trim())
            .filter(Boolean);

        return {
            errorMessage: raw.error_message || 'Sertifika ad soyad alanında uygunsuz, küfür veya argo ifadeler kullanılamaz.',
            exactSet,
            prefixes,
            contains,
            phrases,
        };
    }

    async function ensureLoaded() {
        if (compiledRules) return compiledRules;
        if (!loadPromise) {
            const base = (window.GenctekConfig && window.GenctekConfig.appUrl) ? window.GenctekConfig.appUrl : '';
            loadPromise = fetch(`${base}/assets/data/profanity_rules.json`, { cache: 'force-cache' })
                .then((res) => (res.ok ? res.json() : null))
                .then((json) => {
                    compiledRules = compile(json || {});
                    return compiledRules;
                })
                .catch(() => {
                    compiledRules = compile({});
                    return compiledRules;
                });
        }
        return loadPromise;
    }

    function escapeRegex(str) {
        return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    }

    function check(name) {
        if (!compiledRules) return null;
        const lower = trLower(name);
        const spaced = lower.replace(/[^\p{L}]+/gu, ' ').trim();
        if (!spaced) return null;

        const collapsedPhrase = spaced.replace(/(\p{L})\1{2,}/gu, '$1');
        for (const phrase of compiledRules.phrases) {
            const re = new RegExp(`(?:^|\\s)${escapeRegex(phrase)}(?:$|\\s)`, 'u');
            if (re.test(spaced) || re.test(collapsedPhrase)) {
                return compiledRules.errorMessage;
            }
        }

        const tokens = spaced.split(/\s+/).filter(Boolean);
        const candidates = [...tokens];

        let run = '';
        for (const tok of tokens) {
            if ([...tok].length === 1) {
                run += tok;
            } else {
                if ([...run].length >= 2) candidates.push(run);
                run = '';
            }
        }
        if ([...run].length >= 2) candidates.push(run);

        for (const tok of candidates) {
            const forms = new Set([
                tok,
                tok.replace(/(\p{L})\1{2,}/gu, '$1'),
                tok.replace(/(\p{L})\1+/gu, '$1'),
            ]);
            for (const form of forms) {
                if (compiledRules.exactSet.has(form)) {
                    return compiledRules.errorMessage;
                }
                for (const prefix of compiledRules.prefixes) {
                    if (form.startsWith(prefix)) {
                        return compiledRules.errorMessage;
                    }
                }
                for (const sub of compiledRules.contains) {
                    if (form.includes(sub)) {
                        return compiledRules.errorMessage;
                    }
                }
            }
        }
        return null;
    }

    window.GenctekProfanityFilter = {
        ensureLoaded,
        check,
    };
})();
