/**
 * T.C. Millî Eğitim Bakanlığı - GençTek Sertifika Otomasyonu
 * Genel Arayüz Yardımcıları (Mobil Menü, Toast Bildirim Sistemi)
 */

(function (global) {
    'use strict';

    /**
     * Sağ alt köşede modern bildirim (toast) gösterir
     * @param {string} message
     * @param {'info'|'success'|'warning'|'error'} type
     * @param {number} durationMs
     */
    function showToast(message, type = 'info', durationMs = 4000) {
        const container = document.getElementById('toastContainer');
        if (!container) return;

        const styles = {
            info: 'bg-[#0F172A] text-white border-l-4 border-[#06B6D4]',
            success: 'bg-emerald-950 text-emerald-50 border-l-4 border-emerald-400',
            warning: 'bg-amber-950 text-amber-50 border-l-4 border-[#F97316]',
            error: 'bg-rose-950 text-rose-50 border-l-4 border-rose-500',
        };

        const toast = document.createElement('div');
        toast.className = `pointer-events-auto rounded-xl px-4 py-3 shadow-xl text-sm font-medium flex items-center justify-between gap-3 transition-all duration-300 opacity-0 translate-y-2 ${styles[type] || styles.info}`;
        toast.setAttribute('role', 'status');

        const textSpan = document.createElement('span');
        textSpan.textContent = message;

        const closeBtn = document.createElement('button');
        closeBtn.type = 'button';
        closeBtn.className = 'text-white/60 hover:text-white text-lg leading-none px-1';
        closeBtn.setAttribute('aria-label', 'Bildirimi kapat');
        closeBtn.textContent = '×';
        closeBtn.addEventListener('click', () => removeToast());

        toast.append(textSpan, closeBtn);
        container.appendChild(toast);

        requestAnimationFrame(() => {
            toast.classList.remove('opacity-0', 'translate-y-2');
        });

        const timer = setTimeout(removeToast, durationMs);

        function removeToast() {
            clearTimeout(timer);
            toast.classList.add('opacity-0', 'translate-y-2');
            setTimeout(() => toast.remove(), 250);
        }
    }

    function initMobileMenu() {
        const toggleBtn = document.getElementById('mobileMenuToggle');
        const mobileMenu = document.getElementById('mobileMenu');
        if (!toggleBtn || !mobileMenu) return;

        toggleBtn.addEventListener('click', () => {
            const isHidden = mobileMenu.classList.toggle('hidden');
            toggleBtn.setAttribute('aria-expanded', String(!isHidden));
        });
    }

    function initThemeToggle() {
        const btn = document.getElementById('portalThemeToggle');
        if (!btn) return;
        const syncLabel = () => {
            const isRed = document.documentElement.getAttribute('data-theme') === 'kirmizi';
            btn.textContent = isRed ? 'Açık Tema' : 'Kırmızı Tema';
        };
        syncLabel();
        btn.addEventListener('click', () => {
            const isRed = document.documentElement.getAttribute('data-theme') === 'kirmizi';
            if (isRed) {
                document.documentElement.removeAttribute('data-theme');
                localStorage.setItem('genctek_portal_theme', 'acik');
            } else {
                document.documentElement.setAttribute('data-theme', 'kirmizi');
                localStorage.setItem('genctek_portal_theme', 'kirmizi');
            }
            syncLabel();
        });
    }

    document.addEventListener('DOMContentLoaded', () => {
        initMobileMenu();
        initThemeToggle();
    });

    global.GenctekUI = {
        showToast,
    };
})(window);
