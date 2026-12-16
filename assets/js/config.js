/**
 * T.C. Millî Eğitim Bakanlığı - GençTek Sertifika Otomasyonu
 * İstemci Tarafı Temel Konfigürasyon, A4 300 DPI Ölçü Sabitleri ve API İstemcisi
 */

(function (global) {
    'use strict';

    const boot = global.GENCTEK_BOOT || {};

    const A4_SPECS = boot.a4Specs || {
        dpi: 300,
        landscape: {
            orientation: 'landscape',
            width_mm: 297.0,
            height_mm: 210.0,
            width_px: 3508,
            height_px: 2480,
            stage_w_px: 1123,
            stage_h_px: 794,
        },
        portrait: {
            orientation: 'portrait',
            width_mm: 210.0,
            height_mm: 297.0,
            width_px: 2480,
            height_px: 3508,
            stage_w_px: 794,
            stage_h_px: 1123,
        },
    };

    const BRAND = boot.brandColors || {
        navy: '#0F172A',
        royal: '#1E3A8A',
        cyan: '#06B6D4',
        orange: '#F97316',
        background: '#F8FAFC',
        surface: '#FFFFFF',
    };

    /**
     * 300 DPI A4 çıktı için gereken html2canvas ölçek katsayısını hesaplar
     * Örn: 3508 / 1123 ≈ 3.12377
     */
    function getExportScale(orientation) {
        const spec = orientation === 'portrait' ? A4_SPECS.portrait : A4_SPECS.landscape;
        return Number((spec.width_px / spec.stage_w_px).toFixed(4));
    }

    /**
     * Standart JSON API istek yardımcısı (CSRF başlığı otomatik eklenir)
     */
    async function apiRequest(endpoint, options = {}) {
        const baseUrl = (boot.appUrl || '').replace(/\/$/, '');
        const cleanEndpoint = endpoint.replace(/^\//, '');
        const url = baseUrl ? `${baseUrl}/${cleanEndpoint}` : `/${cleanEndpoint}`;

        const headers = new Headers(options.headers || {});
        if (!(options.body instanceof FormData) && !headers.has('Content-Type')) {
            headers.set('Content-Type', 'application/json');
        }
        if (boot.csrfToken && !headers.has('X-CSRF-Token')) {
            headers.set('X-CSRF-Token', boot.csrfToken);
        }

        const response = await fetch(url, {
            credentials: 'same-origin',
            ...options,
            headers,
        });

        const data = await response.json().catch(() => ({
            success: false,
            error: 'Sunucudan geçerli JSON yanıtı alınamadı.',
        }));

        if (!response.ok || data.success === false) {
            const err = new Error(data.error || data.message || `İstek başarısız (${response.status})`);
            err.status = response.status;
            err.payload = data;
            throw err;
        }

        return data;
    }

    global.GenctekConfig = {
        appUrl: boot.appUrl || '',
        institutionName: boot.institutionName || 'T.C. Millî Eğitim Bakanlığı - GençTek Projesi',
        csrfToken: boot.csrfToken || '',
        BRAND,
        A4_SPECS,
        getExportScale,
        apiRequest,
    };
})(window);
