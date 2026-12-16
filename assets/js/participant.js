/**
 * T.C. Millî Eğitim Bakanlığı - GençTek Sertifika Otomasyonu
 * Katılımcı Akışı Kontrolcüsü (Erişim Kodu + İsteğe Bağlı Konum/Saat Dilimi + Süreli Belirteç)
 */

(function () {
    'use strict';

    const $ = (id) => document.getElementById(id);

    const state = {
        publishedEvents: [],
        activeRecord: null,
        submitting: false,
    };

    function createIdempotencyKey() {
        if (window.crypto && typeof window.crypto.randomUUID === 'function') {
            return window.crypto.randomUUID();
        }
        return 'idem-' + Date.now() + '-' + Math.random().toString(36).slice(2, 12);
    }

    function showBanner(elId, message, type) {
        const el = $(elId);
        if (!el) return;
        el.classList.remove('hidden', 'bg-[#FDF1F1]', 'border-[#C4161C]', 'text-[#8E1014]', 'bg-amber-50', 'border-amber-300', 'text-amber-900');
        if (type === 'warning') {
            el.classList.add('bg-amber-50', 'border-amber-300', 'text-amber-900');
        } else {
            el.classList.add('bg-[#FDF1F1]', 'border-[#C4161C]', 'text-[#8E1014]');
        }
        el.textContent = message;
    }

    function syncAccessCodeVisibility(ev) {
        const wrap = $('accessCodeWrapper');
        const input = $('eventAccessCodeInput');
        if (!wrap || !input) return;
        const needed = Boolean(ev && ev.requires_access_code);
        wrap.classList.toggle('hidden', !needed);
        input.required = needed;
        if (!needed) input.value = '';
    }

    function getOptionalBrowserCoords() {
        return new Promise((resolve) => {
            const toggle = $('shareLocationToggle');
            if (!toggle || !toggle.checked || !navigator.geolocation) {
                resolve(null);
                return;
            }
            navigator.geolocation.getCurrentPosition(
                (pos) => resolve({ geo_lat: pos.coords.latitude, geo_lon: pos.coords.longitude }),
                () => resolve(null),
                { timeout: 3500, maximumAge: 60000 }
            );
        });
    }

    function buildEngineOptions(record) {
        return {
            orientation: record.template.orientation === 'portrait' ? 'portrait' : 'landscape',
            layout: record.template.layout || {},
            template: {
                type: record.template.file_type,
                url: record.template_file_url,
            },
            data: {
                recipientName: record.recipient_name,
                certificateNo: record.certificate_no,
                issueDate: record.event.issue_date,
            },
            showGuides: false,
            maxPreviewWidth: 1000,
        };
    }

    async function renderActiveCertificate() {
        if (!state.activeRecord) return;
        const engine = window.GenctekCertificateEngine;
        const record = state.activeRecord;
        const spec = engine.getPageSpec(record.template.orientation === 'portrait' ? 'portrait' : 'landscape');

        $('resultHeaderTitle').textContent = record.event.title;
        const expDate = new Date(record.expires_at_ts * 1000);
        $('resultHeaderMeta').textContent =
            `Belge No: ${record.certificate_no} • ${spec.orientation === 'portrait' ? 'Dikey' : 'Yatay'} A4 (${spec.widthMm}×${spec.heightMm} mm / PNG ${spec.widthPx}×${spec.heightPx} px) • Geçerlilik: ${expDate.toLocaleTimeString('tr-TR')}`;

        if ($('opaqueDownloadPageLink') && record.download_page_url) {
            $('opaqueDownloadPageLink').href = record.download_page_url;
        }

        const overflowBox = $('participantOverflowAlert');
        const pdfBtn = $('participantDownloadPdfBtn');
        const pngBtn = $('participantDownloadPngBtn');

        const result = await engine.renderPreviewToCanvas($('participantPreviewCanvas'), buildEngineOptions(record));
        if (!result.plan.valid) {
            overflowBox.textContent = `Sertifika üretimi taşma engeli nedeniyle durduruldu: ${result.plan.blockingError}`;
            overflowBox.classList.remove('hidden');
            pdfBtn.disabled = true;
            pngBtn.disabled = true;
        } else {
            overflowBox.classList.add('hidden');
            pdfBtn.disabled = false;
            pngBtn.disabled = false;
        }
    }

    async function handleDownload(format) {
        if (!state.activeRecord) return;
        const engine = window.GenctekCertificateEngine;
        const opts = buildEngineOptions(state.activeRecord);

        const plan = await engine.computeCertificatePlan(opts);
        if (!plan.valid) {
            const overflowBox = $('participantOverflowAlert');
            if (overflowBox) {
                overflowBox.textContent = plan.blockingError;
                overflowBox.classList.remove('hidden');
            }
            window.GenctekUI?.showToast(plan.blockingError, 'error');
            return;
        }

        try {
            const dlRes = await window.GenctekConfig.apiRequest('api/download.php', {
                method: 'POST',
                body: JSON.stringify({
                    token: state.activeRecord.token,
                    format,
                }),
            });

            const freshOpts = buildEngineOptions({
                ...dlRes,
                token: state.activeRecord.token,
            });

            if (format === 'pdf') {
                const pdf = await engine.generatePdfBytes(freshOpts);
                engine.downloadBytes(pdf.bytes, `Genctek_Sertifika_${dlRes.certificate_no}.pdf`, 'application/pdf');
                window.GenctekUI?.showToast(`Tek sayfa A4 (${pdf.widthMm}×${pdf.heightMm} mm) PDF indirildi.`, 'success');
            } else {
                const png = await engine.generatePngBytes(freshOpts);
                engine.downloadBytes(png.bytes, `Genctek_Sertifika_${dlRes.certificate_no}_300DPI.png`, 'image/png');
                window.GenctekUI?.showToast(`${png.widthPx}×${png.heightPx} px (300 DPI) PNG indirildi.`, 'success');
            }
        } catch (err) {
            window.GenctekUI?.showToast(err.message || 'İndirme işlemi tamamlanamadı.', 'error');
        }
    }

    async function initGeneratePage() {
        const form = $('participantGenerateForm');
        if (!form) return;

        const pinnedCode = ($('pinnedEventCode')?.value || '').trim();
        const select = $('eventSelect');

        try {
            if (pinnedCode !== '') {
                const res = await window.GenctekConfig.apiRequest(`api/generate.php?e=${encodeURIComponent(pinnedCode)}`);
                state.publishedEvents = [res.event];
                $('eventSelectorWrapper').classList.add('hidden');
                $('pinnedEventInfo').classList.remove('hidden');
                $('pinnedEventTitle').textContent = res.event.title;
                const endInfo = res.event.publish_end_at ? ` • Yayın Bitişi: ${res.event.publish_end_at.slice(0, 16).replace('T', ' ')}` : '';
                $('pinnedEventMeta').textContent = `${res.event.category} • ${res.event.issue_date}${endInfo}`;
                select.innerHTML = '';
                select.add(new Option(res.event.title, res.event.code));
                select.value = res.event.code;
                syncAccessCodeVisibility(res.event);
            } else {
                const res = await window.GenctekConfig.apiRequest('api/generate.php');
                state.publishedEvents = res.events || [];
                select.innerHTML = '';
                if (state.publishedEvents.length === 0) {
                    select.add(new Option('Şu anda yayımlanmış sertifika programı bulunmuyor', ''));
                    $('generateSubmitBtn').disabled = true;
                } else {
                    state.publishedEvents.forEach((ev) => {
                        const badge = ev.requires_access_code ? ' [Erişim Kodlu]' : '';
                        select.add(new Option(`${ev.title} (${ev.issue_date})${badge}`, ev.code));
                    });
                    syncAccessCodeVisibility(state.publishedEvents[0]);
                }
            }
        } catch (err) {
            $('participantFormCard').classList.add('hidden');
            showBanner('eventStatusBanner', err.message || 'Bu sertifika bağlantısı kullanılamıyor.', err.status === 410 ? 'warning' : 'error');
            return;
        }

        select.addEventListener('change', () => {
            const ev = state.publishedEvents.find((item) => item.code === select.value);
            syncAccessCodeVisibility(ev);
        });

        // Küfür/argo sözlüğünü önceden yükle ve yazarken anlık uyar
        window.GenctekProfanityFilter?.ensureLoaded?.();
        const nameInput = $('recipientNameInput');
        const profanityHint = $('recipientProfanityHint');
        const updateProfanityState = () => {
            const val = (nameInput?.value || '').trim();
            const err = val && window.GenctekProfanityFilter ? window.GenctekProfanityFilter.check(val) : null;
            if (profanityHint) {
                profanityHint.textContent = err || '';
                profanityHint.classList.toggle('hidden', !err);
            }
            if (nameInput) {
                nameInput.classList.toggle('border-[#C4161C]', Boolean(err));
                nameInput.classList.toggle('bg-[#FDF1F1]', Boolean(err));
                nameInput.setCustomValidity(err || '');
            }
            const submitBtn = $('generateSubmitBtn');
            if (submitBtn && state.publishedEvents.length > 0 && !state.submitting) {
                submitBtn.disabled = Boolean(err);
            }
            return err;
        };
        nameInput?.addEventListener('input', updateProfanityState);

        form.addEventListener('submit', async (e) => {
            e.preventDefault();
            if (state.submitting) return;

            const eventCode = select.value;
            const recipientName = $('recipientNameInput').value.trim();
            const accessCode = ($('eventAccessCodeInput')?.value || '').trim();
            const activeEv = state.publishedEvents.find((ev) => ev.code === eventCode);
            if (!activeEv) return;

            if (window.GenctekProfanityFilter) {
                await window.GenctekProfanityFilter.ensureLoaded();
                const profErr = updateProfanityState();
                if (profErr) {
                    const overflowBox = $('participantOverflowAlert');
                    overflowBox.textContent = profErr;
                    overflowBox.classList.remove('hidden');
                    window.GenctekUI?.showToast(profErr, 'error');
                    return;
                }
            }

            const engine = window.GenctekCertificateEngine;
            const prePlan = await engine.computeCertificatePlan({
                orientation: activeEv.orientation,
                layout: activeEv.layout,
                data: { recipientName },
            });
            if (!prePlan.valid) {
                const overflowBox = $('participantOverflowAlert');
                overflowBox.textContent = prePlan.blockingError;
                overflowBox.classList.remove('hidden');
                return;
            }
            $('participantOverflowAlert').classList.add('hidden');

            state.submitting = true;
            $('generateSubmitBtn').disabled = true;

            try {
                const coords = await getOptionalBrowserCoords();
                const clientTimezone = (Intl.DateTimeFormat().resolvedOptions && Intl.DateTimeFormat().resolvedOptions().timeZone) || '';
                const clientLanguage = navigator.language || '';

                const res = await window.GenctekConfig.apiRequest('api/generate.php', {
                    method: 'POST',
                    body: JSON.stringify({
                        event_code: eventCode,
                        recipient_name: recipientName,
                        access_code: accessCode,
                        idempotency_key: createIdempotencyKey(),
                        client_timezone: clientTimezone,
                        client_language: clientLanguage,
                        ...(coords || {}),
                    }),
                });

                state.activeRecord = {
                    ...res,
                    recipient_name: recipientName,
                };
                $('participantResultSection').classList.remove('hidden');
                await renderActiveCertificate();
                window.GenctekUI?.showToast('Sertifikanız baskıya hazırlandı.', 'success');
            } catch (err) {
                window.GenctekUI?.showToast(err.message || 'Sertifika oluşturulamadı.', 'error');
            } finally {
                state.submitting = false;
                $('generateSubmitBtn').disabled = false;
            }
        });
    }

    async function initDownloadPage() {
        const tokenInput = $('downloadPageToken');
        if (!tokenInput) return;

        const token = tokenInput.value.trim();
        if (!token) {
            showBanner('downloadStatusBanner', 'Geçerli bir indirme belirteci sağlanmadı.', 'error');
            return;
        }

        try {
            const res = await window.GenctekConfig.apiRequest(`api/download.php?token=${encodeURIComponent(token)}`);
            state.activeRecord = {
                ...res,
                token,
            };
            $('downloadCard').classList.remove('hidden');
            await renderActiveCertificate();
        } catch (err) {
            showBanner('downloadStatusBanner', err.message || 'İndirme bağlantısı geçersiz veya süresi dolmuş.', err.status === 410 ? 'warning' : 'error');
        }
    }

    document.addEventListener('DOMContentLoaded', () => {
        initGeneratePage();
        initDownloadPage();
        $('participantDownloadPdfBtn')?.addEventListener('click', () => handleDownload('pdf'));
        $('participantDownloadPngBtn')?.addEventListener('click', () => handleDownload('png'));
    });
})();
