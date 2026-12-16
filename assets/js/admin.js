/**
 * T.C. Millî Eğitim Bakanlığı - GençTek Sertifika Otomasyonu
 * Yönetici Paneli Kontrolcüsü (Şablon, Özel Depo Önizleme, Logo/Tema/KVKK, Yayımlama)
 */

(function () {
    'use strict';

    const state = {
        templates: [],
        events: [],
        admins: [],
        currentAdmin: null,
        currentTemplateId: 0,
        reports: {
            page: 1,
            perPage: 25,
            sortBy: 'created_at',
            sortDir: 'desc',
            total: 0,
            totalPages: 1,
        },
        eventsMeta: {
            page: 1,
            perPage: 10,
            sortBy: 'id',
            sortDir: 'desc',
            total: 0,
            totalPages: 1,
        },
        localFile: null,
        localFileBytes: null,
        localFileType: null,
        localFileMime: null,
        lastPreview: null,
        interaction: {
            mode: null, // 'move' | 'resize-left' | 'resize-right' | null
            pointerId: null,
            hoverZone: null,
            offsetXMm: 0,
            offsetYMm: 0,
            startXMm: 0,
            startMaxWidthMm: 0,
            snapCenterX: false,
            rafScheduled: false,
        },
    };

    const $ = (id) => document.getElementById(id);

    function initTabs() {
        const buttons = document.querySelectorAll('.admin-tab-btn');
        const panels = document.querySelectorAll('.admin-tab-panel');

        function switchTab(name) {
            panels.forEach((p) => p.classList.toggle('hidden', p.id !== `tab-${name}`));
            buttons.forEach((btn) => {
                const active = btn.dataset.tab === name;
                btn.classList.toggle('bg-[#C4161C]', active);
                btn.classList.toggle('text-white', active);
                btn.classList.toggle('bg-[#F6F6F7]', !active);
                btn.classList.toggle('text-[#414042]', !active);
            });
            if (name === 'reports') {
                loadReports();
            } else if (name === 'admins') {
                loadAdmins();
            }
        }

        window.__genctekSwitchAdminTab = switchTab;
        buttons.forEach((btn) => btn.addEventListener('click', () => switchTab(btn.dataset.tab)));
        document.querySelectorAll('[data-tab-jump]').forEach((el) => {
            el.addEventListener('click', () => switchTab(el.dataset.tabJump));
        });
    }

    function readLayoutFromForm() {
        const orientation = $('tplOrientation').value === 'portrait' ? 'portrait' : 'landscape';
        return window.GenctekCertificateEngine.normalizeLayout({
            nameField: {
                xMm: Number($('nameXMm').value),
                yMm: Number($('nameYMm').value),
                maxWidthMm: Number($('nameMaxWidthMm').value),
                fontFamily: $('nameFontFamily')?.value || 'Noto Sans',
                fontSizePt: Number($('nameFontSizePt').value),
                minFontSizePt: Number($('nameMinFontSizePt').value),
                align: $('nameAlign').value,
                fontWeight: $('nameFontWeight').value,
                color: $('nameColor').value,
                textTransform: $('nameTransform').value,
            },
        }, orientation);
    }

    function ensureFontOptionExists(fontFamily, categoryLabel) {
        const select = $('nameFontFamily');
        if (!select || !fontFamily) return;
        const exists = Array.from(select.options).some((o) => o.value.toLowerCase() === fontFamily.toLowerCase());
        if (!exists) {
            let customGroup = select.querySelector('optgroup[data-custom="1"]');
            if (!customGroup) {
                customGroup = document.createElement('optgroup');
                customGroup.label = categoryLabel || 'Google Fonts Arşivi';
                customGroup.dataset.custom = '1';
                select.appendChild(customGroup);
            }
            const opt = new Option(fontFamily, fontFamily);
            customGroup.appendChild(opt);
        }
    }

    async function initFontCatalogSelect() {
        const select = $('nameFontFamily');
        if (!select || !window.GenctekCertificateEngine) return;
        const catalog = await window.GenctekCertificateEngine.getFontCatalog();
        const groups = new Map();
        for (const item of catalog) {
            const cat = item.category || 'Diğer';
            if (!groups.has(cat)) groups.set(cat, []);
            groups.get(cat).push(item);
        }
        select.innerHTML = '';
        for (const [catName, items] of groups.entries()) {
            const og = document.createElement('optgroup');
            og.label = catName;
            for (const item of items) {
                const label = item.hasBold === false ? `${item.label} (Tek Ağırlık)` : item.label;
                og.appendChild(new Option(label, item.id));
            }
            select.appendChild(og);
        }
    }

    function populateFormFromTemplate(tpl) {
        state.currentTemplateId = tpl ? tpl.id : 0;
        state.localFile = null;
        state.localFileBytes = null;
        state.localFileType = null;
        state.localFileMime = null;
        $('tplFile').value = '';

        const orientation = tpl?.orientation === 'portrait' ? 'portrait' : 'landscape';
        const layout = window.GenctekCertificateEngine.normalizeLayout(tpl?.layout || {}, orientation);

        $('tplName').value = tpl?.name || 'Yeni Sertifika Şablonu';
        $('tplOrientation').value = orientation;
        $('tplIsDefault').checked = Boolean(tpl?.is_default);

        const delBtn = $('deleteTemplateBtn');
        if (delBtn) delBtn.disabled = !tpl || !tpl.id;
        const saveBtn = $('saveTemplateBtn');
        if (saveBtn) saveBtn.textContent = tpl && tpl.id ? 'Şablonu ve Yerleşimi Kaydet' : 'Yeni Şablon Olarak Kaydet';

        $('nameXMm').value = layout.nameField.xMm;
        $('nameYMm').value = layout.nameField.yMm;
        $('nameMaxWidthMm').value = layout.nameField.maxWidthMm;
        if ($('nameFontFamily')) {
            ensureFontOptionExists(layout.nameField.fontFamily);
            $('nameFontFamily').value = layout.nameField.fontFamily;
        }
        $('nameFontSizePt').value = layout.nameField.fontSizePt;
        $('nameMinFontSizePt').value = layout.nameField.minFontSizePt;
        $('nameAlign').value = layout.nameField.align;
        $('nameFontWeight').value = layout.nameField.fontWeight;
        $('nameColor').value = layout.nameField.color;
        $('nameTransform').value = layout.nameField.textTransform;

        renderAdminPreview();
    }

    function getActiveTemplateAssetDescriptor() {
        if (state.localFileBytes && state.localFileType) {
            return {
                type: state.localFileType,
                bytes: state.localFileBytes,
                mimeType: state.localFileMime,
            };
        }
        const tpl = state.templates.find((t) => t.id === state.currentTemplateId);
        if (tpl && tpl.preview_file_url && (tpl.file_type === 'pdf' || tpl.file_type === 'image')) {
            return {
                type: tpl.file_type,
                url: tpl.preview_file_url,
            };
        }
        return { type: 'none' };
    }

    async function renderAdminPreview() {
        const engine = window.GenctekCertificateEngine;
        if (!engine) return;

        const orientation = $('tplOrientation').value === 'portrait' ? 'portrait' : 'landscape';
        const spec = engine.getPageSpec(orientation);
        $('previewSpecLine').textContent =
            `${orientation === 'portrait' ? 'Dikey' : 'Yatay'} A4 • ${spec.widthMm} × ${spec.heightMm} mm • PNG ${spec.widthPx} × ${spec.heightPx} px (300 DPI)`;

        const layout = readLayoutFromForm();
        const templateAsset = getActiveTemplateAssetDescriptor();
        const testName = $('previewTestName').value || '';

        try {
            const inter = state.interaction;
            const isDragging = inter.mode !== null;
            const activeHandle = inter.mode === 'resize-left' || inter.hoverZone === 'resize-left'
                ? 'left'
                : (inter.mode === 'resize-right' || inter.hoverZone === 'resize-right' ? 'right' : null);

            const result = await engine.renderPreviewToCanvas($('adminPreviewCanvas'), {
                orientation,
                layout,
                template: templateAsset,
                data: { recipientName: testName },
                showGuides: $('showGuidesToggle').checked,
                interactive: true,
                snapCenterX: isDragging && inter.snapCenterX,
                showLiveCoords: isDragging,
                activeHandle,
                maxPreviewWidth: 960,
            });
            state.lastPreview = result;

            const np = result.plan.namePlacement;
            const qBox = $('previewQualityAlert');
            if (result.imageQuality) {
                const q = result.imageQuality;
                qBox.classList.remove('hidden', 'bg-emerald-50', 'border-emerald-200', 'text-emerald-800', 'bg-amber-50', 'border-amber-300', 'text-amber-900', 'bg-rose-50', 'border-rose-300', 'text-rose-800');
                if (q.severity === 'critical') qBox.classList.add('bg-rose-50', 'border-rose-300', 'text-rose-800');
                else if (q.severity === 'warning') qBox.classList.add('bg-amber-50', 'border-amber-300', 'text-amber-900');
                else qBox.classList.add('bg-emerald-50', 'border-emerald-200', 'text-emerald-800');
                qBox.textContent = q.message + (q.aspectWarning ? ` ${q.aspectWarning}` : '');
            } else {
                qBox.classList.add('hidden');
            }

            const oBox = $('previewOverflowAlert');
            const pdfBtn = $('adminDownloadPdfBtn');
            const pngBtn = $('adminDownloadPngBtn');
            if (!result.plan.valid) {
                oBox.textContent = `Çıktı Engellendi: ${result.plan.blockingError}`;
                oBox.classList.remove('hidden');
                pdfBtn.disabled = true;
                pngBtn.disabled = true;
            } else {
                oBox.classList.add('hidden');
                pdfBtn.disabled = false;
                pngBtn.disabled = false;
            }

            $('previewLayoutStats').innerHTML = [
                `<span><strong>Yazı Tipi:</strong> ${escapeHtml(layout.nameField.fontFamily)}</span>`,
                `<span><strong>Çözülen Punto:</strong> ${np.resolvedFontSizePt} pt${np.shrunk ? ' (otomatik küçültüldü)' : ''}</span>`,
                `<span><strong>Metin Genişliği:</strong> ${np.measuredWidthMm.toFixed(1)} / ${np.effectiveMaxWidthMm.toFixed(1)} mm</span>`,
                np.fits ? `<span><strong>Başlangıç X:</strong> ${np.drawXMm.toFixed(1)} mm • <strong>Taban Y:</strong> ${np.yBaselineMm.toFixed(1)} mm</span>` : '',
            ].join('');
        } catch (err) {
            window.GenctekUI?.showToast(err.message || 'Önizleme oluşturulamadı.', 'error');
        }
    }

    async function loadTemplates() {
        const res = await window.GenctekConfig.apiRequest('api/templates.php');
        state.templates = res.templates || [];

        const select = $('templateSelect');
        const evSelect = $('evTemplateId');
        select.innerHTML = '';
        evSelect.innerHTML = '';

        state.templates.forEach((tpl) => {
            const label = `${tpl.name} (${tpl.orientation === 'portrait' ? 'Dikey' : 'Yatay'} / ${tpl.has_file ? tpl.file_type.toUpperCase() : 'Dosya Yok'})`;
            select.add(new Option(label, String(tpl.id)));
            evSelect.add(new Option(label, String(tpl.id)));
        });

        if (state.templates.length > 0) {
            const target = state.templates.find((t) => t.id === state.currentTemplateId) || state.templates[0];
            select.value = String(target.id);
            populateFormFromTemplate(target);
        } else {
            select.add(new Option('Henüz kayıtlı şablon yok — yeni şablon ekleyin', '0'));
            populateFormFromTemplate(null);
        }
    }

    async function loadAdmins() {
        const tbody = $('adminsTableBody');
        if (!tbody) return;
        try {
            const res = await window.GenctekConfig.apiRequest('api/admins.php');
            const admins = res.admins || [];
            const me = res.current_admin || {};
            state.admins = admins;
            state.currentAdmin = me;
            tbody.innerHTML = '';

            const createForm = $('createAdminForm');
            const canManage = me.role === 'superadmin';
            if (createForm) {
                createForm.classList.toggle('hidden', !canManage);
                createForm.querySelectorAll('input, select, button').forEach((el) => { el.disabled = !canManage; });
            }

            const visibleAdmins = canManage ? admins : admins.filter((adm) => adm.role !== 'superadmin');

            visibleAdmins.forEach((adm) => {
                const isSelf = adm.id === me.id;
                const canEditThis = canManage || isSelf;
                const roleBadge = adm.role === 'superadmin'
                    ? '<span class="px-2 py-0.5 rounded bg-[#FDF1F1] text-[#8E1014] font-bold">Süper Yönetici</span>'
                    : '<span class="px-2 py-0.5 rounded bg-[#F6F6F7] text-[#414042] font-bold">Editör</span>';
                const tr = document.createElement('tr');
                tr.innerHTML = `
                    <td class="py-2.5 px-3 font-bold text-[#414042]">
                        ${escapeHtml(adm.full_name)}
                        ${isSelf ? '<span class="ml-1 text-[10px] font-normal text-[#6E6F71]">(Siz)</span>' : ''}
                    </td>
                    <td class="py-2.5 px-3">
                        <div class="font-mono text-[11px] text-[#414042]">${escapeHtml(adm.username)}</div>
                        <div class="text-[10px] text-[#6E6F71]">${escapeHtml(adm.email)}</div>
                    </td>
                    <td class="py-2.5 px-3">${roleBadge}</td>
                    <td class="py-2.5 px-3 whitespace-nowrap space-x-1.5">
                        ${canEditThis ? `<button type="button" data-edit-admin="${adm.id}" class="px-2.5 py-1 rounded-md border border-[#E4E4E5] bg-[#F6F6F7] text-[#414042] font-bold hover:bg-[#FDF1F1] hover:text-[#8E1014]">Düzenle</button>` : ''}
                        ${canManage && !isSelf ? `<button type="button" data-pw-admin="${adm.id}" data-pw-name="${escapeHtml(adm.full_name)}" class="px-2.5 py-1 rounded-md bg-[#414042] text-white font-bold hover:opacity-90">Şifre Değiştir</button>` : ''}
                        ${canManage && !isSelf ? `<button type="button" data-del-admin="${adm.id}" data-del-name="${escapeHtml(adm.full_name)}" class="px-2.5 py-1 rounded-md bg-[#FDF1F1] border border-[#F3C6C8] text-[#8E1014] font-bold hover:bg-[#f9dedf]">Sil</button>` : ''}
                        ${!canEditThis ? '<span class="text-[11px] text-[#6E6F71]">Yalnızca görüntüleme</span>' : ''}
                    </td>
                `;
                tbody.appendChild(tr);
            });

            tbody.querySelectorAll('[data-edit-admin]').forEach((btn) => {
                btn.addEventListener('click', () => {
                    const modal = $('adminEditModal');
                    const adm = state.admins.find((a) => a.id === Number(btn.dataset.editAdmin));
                    if (!modal || !adm) return;
                    $('editAdminId').value = String(adm.id);
                    $('editAdminModalTitle').textContent = adm.id === me.id
                        ? 'Kendi Bilgilerimi Güncelle'
                        : `Kullanıcıyı Düzenle — ${adm.full_name}`;
                    $('editAdminFullName').value = adm.full_name || '';
                    $('editAdminUsername').value = adm.username || '';
                    $('editAdminEmail').value = adm.email || '';
                    const roleWrap = $('editAdminRoleWrapper');
                    const roleSel = $('editAdminRole');
                    if (roleWrap && roleSel) {
                        roleWrap.classList.toggle('hidden', !canManage);
                        roleSel.disabled = !canManage;
                        roleSel.value = adm.role === 'superadmin' ? 'superadmin' : 'editor';
                    }
                    if (typeof modal.showModal === 'function') modal.showModal();
                });
            });

            tbody.querySelectorAll('[data-pw-admin]').forEach((btn) => {
                btn.addEventListener('click', () => {
                    const modal = $('adminPasswordModal');
                    if (!modal) return;
                    $('pwModalAdminId').value = btn.dataset.pwAdmin;
                    $('pwModalTitle').textContent = `Şifre Değiştir — ${btn.dataset.pwName}`;
                    $('pwModalNewPassword').value = '';
                    if (typeof modal.showModal === 'function') modal.showModal();
                });
            });

            tbody.querySelectorAll('[data-del-admin]').forEach((btn) => {
                btn.addEventListener('click', async () => {
                    if (!window.confirm(`"${btn.dataset.delName}" yönetici hesabını silmek istediğinize emin misiniz?`)) return;
                    try {
                        const res = await window.GenctekConfig.apiRequest('api/admins.php', {
                            method: 'POST',
                            body: JSON.stringify({ action: 'delete', id: Number(btn.dataset.delAdmin) }),
                        });
                        window.GenctekUI.showToast(res.message, 'success');
                        await loadAdmins();
                    } catch (err) {
                        window.GenctekUI.showToast(err.message, 'error');
                    }
                });
            });
        } catch (err) {
            window.GenctekUI?.showToast(err.message || 'Yöneticiler yüklenemedi.', 'error');
        }
    }

    function splitSqlDatetime(sqlDt) {
        if (!sqlDt) return { date: '', time: '' };
        const m = String(sqlDt).trim().match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})/);
        return m ? { date: m[1], time: m[2] } : { date: '', time: '' };
    }

    function combineDateAndTime(dateId, timeId, defaultTime, label) {
        const d = ($(dateId)?.value || '').trim();
        const t = ($(timeId)?.value || '').trim();
        if (!d && !t) return '';
        if (!d && t) {
            throw new Error(`${label} için saat seçtiniz; lütfen tarihi de seçiniz.`);
        }
        return `${d}T${(t || defaultTime).slice(0, 5)}`;
    }

    function resetEventForm() {
        if ($('evEditId')) $('evEditId').value = '';
        if ($('evFormTitle')) $('evFormTitle').textContent = 'Yeni Etkinlik / Program';
        if ($('evSubmitBtn')) $('evSubmitBtn').textContent = 'Taslak Olarak Oluştur';
        if ($('evCancelEditBtn')) $('evCancelEditBtn').classList.add('hidden');
        if ($('evTitle')) $('evTitle').value = '';
        if ($('evAccessCode')) $('evAccessCode').value = '';
        if ($('evIssueDate')) $('evIssueDate').value = new Date().toISOString().slice(0, 10);
        if ($('evPublishStartDate')) $('evPublishStartDate').value = '';
        if ($('evPublishStartTime')) $('evPublishStartTime').value = '';
        if ($('evPublishEndDate')) $('evPublishEndDate').value = '';
        if ($('evPublishEndTime')) $('evPublishEndTime').value = '';
    }

    function populateEventForm(ev) {
        if (!ev) return;
        if ($('evEditId')) $('evEditId').value = String(ev.id);
        if ($('evFormTitle')) $('evFormTitle').textContent = 'Etkinliği Düzenle';
        if ($('evSubmitBtn')) $('evSubmitBtn').textContent = 'Değişiklikleri Kaydet';
        if ($('evCancelEditBtn')) $('evCancelEditBtn').classList.remove('hidden');
        if ($('evTitle')) $('evTitle').value = ev.title || '';
        if ($('evTemplateId') && ev.template_id) $('evTemplateId').value = String(ev.template_id);
        if ($('evIssueDate')) $('evIssueDate').value = ev.issue_date || new Date().toISOString().slice(0, 10);
        if ($('evAccessCode')) $('evAccessCode').value = ev.access_code || '';
        const st = splitSqlDatetime(ev.publish_start_at);
        const en = splitSqlDatetime(ev.publish_end_at);
        if ($('evPublishStartDate')) $('evPublishStartDate').value = st.date;
        if ($('evPublishStartTime')) $('evPublishStartTime').value = st.time;
        if ($('evPublishEndDate')) $('evPublishEndDate').value = en.date;
        if ($('evPublishEndTime')) $('evPublishEndTime').value = en.time;
        $('createEventForm')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        $('evTitle')?.focus();
    }

    function formatScheduleRangeTr(startAt, endAt) {
        const fmt = (val) => {
            if (!val) return null;
            const m = String(val).match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/);
            return m ? `${m[3]}.${m[2]}.${m[1]} ${m[4]}:${m[5]}` : val;
        };
        const s = fmt(startAt);
        const e = fmt(endAt);
        if (!s && !e) return 'Süresiz';
        if (s && e) return `${s} → ${e}`;
        if (s) return `Başlangıç: ${s}`;
        return `Bitiş: ${e}`;
    }

    function buildEventsQueryString() {
        const params = new URLSearchParams();
        const q = ($('evSearchInput')?.value || '').trim();
        const st = ($('evStatusFilter')?.value || '').trim();
        if (q) params.set('q', q);
        if (st) params.set('status_filter', st);
        params.set('sort_by', state.eventsMeta.sortBy);
        params.set('sort_dir', state.eventsMeta.sortDir);
        params.set('page', String(state.eventsMeta.page));
        params.set('per_page', String(state.eventsMeta.perPage));
        return params.toString();
    }

    function updateEventSortHeaders() {
        document.querySelectorAll('.ev-sort-btn').forEach((btn) => {
            const col = btn.dataset.evSort;
            const active = col === state.eventsMeta.sortBy;
            btn.classList.toggle('text-[#C4161C]', active);
            const icon = btn.querySelector('.ev-sort-icon');
            if (icon) {
                icon.textContent = active ? (state.eventsMeta.sortDir === 'asc' ? '↑' : '↓') : '↕';
                icon.classList.toggle('opacity-40', !active);
            }
        });
    }

    function renderEventsPagination(pg) {
        const rangeEl = $('evRangeInfo');
        const btnHost = $('evPageButtons');
        if (!pg) return;

        state.eventsMeta.page = pg.page || 1;
        state.eventsMeta.total = pg.total || 0;
        state.eventsMeta.totalPages = pg.total_pages || 1;

        if (rangeEl) {
            rangeEl.textContent = pg.total > 0
                ? `Toplam ${pg.total} etkinlikten ${pg.from}–${pg.to} arası gösteriliyor (Sayfa ${pg.page} / ${pg.total_pages})`
                : 'Toplam 0 etkinlik';
        }
        if (!btnHost) return;
        btnHost.innerHTML = '';

        const makeBtn = (label, targetPage, disabled, active = false) => {
            const b = document.createElement('button');
            b.type = 'button';
            b.textContent = label;
            b.disabled = disabled;
            b.dataset.evPage = String(targetPage);
            b.className = active
                ? 'px-2.5 py-1 rounded-md font-bold bg-[#C4161C] text-white'
                : 'px-2.5 py-1 rounded-md font-semibold border border-[#E4E4E5] bg-white text-[#414042] hover:bg-[#FDF1F1] hover:text-[#8E1014] disabled:opacity-40 disabled:pointer-events-none';
            if (!disabled && !active) {
                b.addEventListener('click', () => {
                    state.eventsMeta.page = targetPage;
                    loadEvents();
                });
            }
            return b;
        };

        const cur = pg.page;
        const totalPages = pg.total_pages;
        btnHost.appendChild(makeBtn('«', 1, cur <= 1));
        btnHost.appendChild(makeBtn('‹ Önceki', Math.max(1, cur - 1), cur <= 1));

        const pages = [];
        const addP = (n) => { if (n >= 1 && n <= totalPages && !pages.includes(n)) pages.push(n); };
        addP(1);
        for (let p = cur - 2; p <= cur + 2; p++) addP(p);
        addP(totalPages);
        pages.sort((a, b) => a - b);

        let last = 0;
        pages.forEach((p) => {
            if (last && p - last > 1) {
                const dots = document.createElement('span');
                dots.className = 'px-1 text-[#6E6F71]';
                dots.textContent = '…';
                btnHost.appendChild(dots);
            }
            btnHost.appendChild(makeBtn(String(p), p, false, p === cur));
            last = p;
        });

        btnHost.appendChild(makeBtn('Sonraki ›', Math.min(totalPages, cur + 1), cur >= totalPages));
        btnHost.appendChild(makeBtn('»', totalPages, cur >= totalPages));
    }

    async function loadEvents() {
        updateEventSortHeaders();
        const qs = buildEventsQueryString();
        const res = await window.GenctekConfig.apiRequest(`api/events.php${qs ? '?' + qs : ''}`);
        const events = res.events || [];
        state.events = events;
        if (res.sort) {
            state.eventsMeta.sortBy = res.sort.sort_by || state.eventsMeta.sortBy;
            state.eventsMeta.sortDir = res.sort.sort_dir || state.eventsMeta.sortDir;
            updateEventSortHeaders();
        }
        renderEventsPagination(res.pagination || {
            page: 1,
            per_page: state.eventsMeta.perPage,
            total: events.length,
            total_pages: 1,
            from: events.length ? 1 : 0,
            to: events.length,
        });

        const tbody = $('adminEventsTableBody');
        tbody.innerHTML = '';

        // Raporlama sekmesindeki etkinlik filtresini tüm etkinliklerle senkronize et
        const repSelect = $('repEventFilter');
        if (repSelect) {
            const prevVal = repSelect.value;
            const opts = res.event_options || events;
            repSelect.innerHTML = '<option value="">Tüm Etkinlikler</option>';
            opts.forEach((ev) => {
                repSelect.add(new Option(`${ev.title} (${ev.code})`, String(ev.id)));
            });
            repSelect.value = prevVal;
        }

        if (events.length === 0) {
            tbody.innerHTML = '<tr><td colspan="4" class="py-8 text-center text-[#6E6F71]">Seçili filtrelere uyan etkinlik bulunamadı.</td></tr>';
            return;
        }

        const statusBadges = {
            draft: '<span class="px-2 py-0.5 rounded-md bg-amber-100 text-amber-900 font-bold">Taslak</span>',
            scheduled: '<span class="px-2 py-0.5 rounded-md bg-sky-100 text-sky-900 font-bold">Planlandı</span>',
            live: '<span class="px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800 font-bold">Yayında</span>',
            published: '<span class="px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800 font-bold">Yayında</span>',
            expired: '<span class="px-2 py-0.5 rounded-md bg-[#FDF1F1] text-[#8E1014] border border-[#F3C6C8] font-bold">Yayından Kalktı</span>',
            archived: '<span class="px-2 py-0.5 rounded-md bg-[#E4E4E5] text-[#414042] font-bold">Arşiv</span>',
        };

        events.forEach((ev) => {
            const tr = document.createElement('tr');
            const accessBadge = ev.has_access_code
                ? `<span class="ml-1.5 px-1.5 py-0.5 rounded bg-[#FDF1F1] text-[#8E1014] font-mono text-[10px]">Kod: ${escapeHtml(ev.access_code)}</span>`
                : '';
            const effStatus = ev.effective_status || ev.status;
            const schedText = formatScheduleRangeTr(ev.publish_start_at, ev.publish_end_at);
            tr.innerHTML = `
                <td class="py-3 pr-3">
                    <div class="font-bold text-[#414042]">${escapeHtml(ev.title)}${accessBadge}</div>
                    <div class="text-[11px] text-[#6E6F71]">${escapeHtml(ev.template_name || 'Şablon atanmamış')} &bull; Belge: ${escapeHtml(ev.issue_date)}</div>
                    <div class="text-[11px] text-[#555558] mt-0.5"><strong>Yayın Penceresi:</strong> ${escapeHtml(schedText)}</div>
                    <div class="mt-1 flex flex-wrap gap-2 text-[11px]">
                        ${ev.status === 'published' ? `<a href="${escapeHtml(ev.participant_url)}" target="_blank" class="underline font-bold text-[#C4161C]">Katılımcı Linki</a>` : ''}
                        <button type="button" data-edit-sched="${ev.id}" data-sched-title="${escapeHtml(ev.title)}" data-sched-start="${escapeHtml(ev.publish_start_at || '')}" data-sched-end="${escapeHtml(ev.publish_end_at || '')}" class="underline font-semibold text-[#C4161C] hover:text-[#8E1014]">Yayın Zamanı</button>
                        <button type="button" data-qr-url="${escapeHtml(ev.participant_url)}" data-qr-title="${escapeHtml(ev.title)}" class="underline font-semibold text-[#414042] hover:text-[#C4161C]">QR Kod</button>
                        <button type="button" data-open-report="${ev.id}" class="underline font-semibold text-[#414042] hover:text-[#C4161C]">Raporu Aç</button>
                        <a href="${window.GenctekConfig.appUrl}/api/reports.php?format=csv&event_id=${ev.id}" class="underline font-semibold text-[#6E6F71] hover:text-[#414042]">CSV</a>
                    </div>
                </td>
                <td class="py-3 pr-3">${statusBadges[effStatus] || escapeHtml(effStatus)}</td>
                <td class="py-3 pr-3 text-[#555558]">
                    <div>Üretim: <strong>${ev.generation_count}</strong></div>
                    <div class="text-[11px]">PDF: ${ev.pdf_downloads} &bull; PNG: ${ev.png_downloads}</div>
                </td>
                <td class="py-3 space-x-1 whitespace-nowrap">
                    <button type="button" data-edit-event="${ev.id}" class="px-2.5 py-1 rounded-md border border-[#E4E4E5] bg-[#F6F6F7] text-[#414042] font-bold hover:bg-[#FDF1F1] hover:text-[#8E1014]">Düzenle</button>
                    ${ev.status !== 'published' ? `<button type="button" data-ev-status="published" data-ev-id="${ev.id}" class="px-2.5 py-1 rounded-md bg-emerald-700 text-white font-bold hover:bg-emerald-800">Yayımla</button>` : ''}
                    ${ev.status !== 'draft' ? `<button type="button" data-ev-status="draft" data-ev-id="${ev.id}" class="px-2.5 py-1 rounded-md bg-amber-600 text-white font-bold hover:bg-amber-700">Taslak</button>` : ''}
                    ${ev.status !== 'archived' ? `<button type="button" data-ev-status="archived" data-ev-id="${ev.id}" class="px-2.5 py-1 rounded-md bg-[#414042] text-white font-bold hover:opacity-90">Arşivle</button>` : ''}
                </td>
            `;
            tbody.appendChild(tr);
        });

        tbody.querySelectorAll('[data-ev-status]').forEach((btn) => {
            btn.addEventListener('click', async () => {
                try {
                    const res = await window.GenctekConfig.apiRequest('api/events.php', {
                        method: 'POST',
                        body: JSON.stringify({
                            action: 'set_status',
                            id: Number(btn.dataset.evId),
                            status: btn.dataset.evStatus,
                        }),
                    });
                    window.GenctekUI.showToast(res.message, 'success');
                    await loadEvents();
                } catch (err) {
                    window.GenctekUI.showToast(err.message, 'error');
                }
            });
        });

        tbody.querySelectorAll('[data-edit-event]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const ev = state.events.find((item) => item.id === Number(btn.dataset.editEvent));
                if (ev) populateEventForm(ev);
            });
        });

        tbody.querySelectorAll('[data-edit-sched]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const modal = $('eventScheduleModal');
                if (!modal) return;
                $('schedEventId').value = btn.dataset.editSched;
                $('schedModalTitle').textContent = `Yayın Zamanı — ${btn.dataset.schedTitle}`;
                const st = splitSqlDatetime(btn.dataset.schedStart);
                const en = splitSqlDatetime(btn.dataset.schedEnd);
                if ($('schedStartDate')) $('schedStartDate').value = st.date;
                if ($('schedStartTime')) $('schedStartTime').value = st.time;
                if ($('schedEndDate')) $('schedEndDate').value = en.date;
                if ($('schedEndTime')) $('schedEndTime').value = en.time;
                if (typeof modal.showModal === 'function') modal.showModal();
            });
        });

        tbody.querySelectorAll('[data-qr-url]').forEach((btn) => {
            btn.addEventListener('click', () => openEventQrModal(btn.dataset.qrTitle, btn.dataset.qrUrl));
        });

        tbody.querySelectorAll('[data-open-report]').forEach((btn) => {
            btn.addEventListener('click', () => {
                if ($('repEventFilter')) $('repEventFilter').value = btn.dataset.openReport;
                window.__genctekSwitchAdminTab?.('reports');
            });
        });
    }

    let currentQrUrl = '';
    function openEventQrModal(title, url) {
        const modal = $('eventQrModal');
        const host = $('qrCodeCanvasHost');
        if (!modal || !host) return;
        currentQrUrl = url;
        $('qrModalTitle').textContent = title || 'Etkinlik QR Kodu';
        $('qrModalUrlText').textContent = url;
        host.innerHTML = '';
        if (window.QRCode) {
            new window.QRCode(host, {
                text: url,
                width: 210,
                height: 210,
                colorDark: '#414042',
                colorLight: '#FFFFFF',
                correctLevel: window.QRCode.CorrectLevel.M,
            });
        }
        if (typeof modal.showModal === 'function') modal.showModal();
    }

    function buildReportsQueryString(includePagination = true) {
        const params = new URLSearchParams();
        const evId = $('repEventFilter')?.value || '';
        const q = ($('repSearchInput')?.value || '').trim();
        const from = $('repDateFrom')?.value || '';
        const to = $('repDateTo')?.value || '';
        if (evId) params.set('event_id', evId);
        if (q) params.set('q', q);
        if (from) params.set('date_from', from);
        if (to) params.set('date_to', to);
        params.set('sort_by', state.reports.sortBy);
        params.set('sort_dir', state.reports.sortDir);
        if (includePagination) {
            params.set('page', String(state.reports.page));
            params.set('per_page', String(state.reports.perPage));
        }
        return params.toString();
    }

    function updateReportSortHeaders() {
        document.querySelectorAll('.rep-sort-btn').forEach((btn) => {
            const col = btn.dataset.repSort;
            const active = col === state.reports.sortBy;
            btn.classList.toggle('text-[#C4161C]', active);
            const icon = btn.querySelector('.rep-sort-icon');
            if (icon) {
                icon.textContent = active ? (state.reports.sortDir === 'asc' ? '↑' : '↓') : '↕';
                icon.classList.toggle('opacity-40', !active);
            }
        });
    }

    function renderReportsPagination(pg) {
        const rangeEl = $('repRangeInfo');
        const btnHost = $('repPageButtons');
        if (!pg) return;

        state.reports.page = pg.page || 1;
        state.reports.total = pg.total || 0;
        state.reports.totalPages = pg.total_pages || 1;

        if (rangeEl) {
            rangeEl.textContent = pg.total > 0
                ? `Toplam ${pg.total} kayıttan ${pg.from}–${pg.to} arası gösteriliyor (Sayfa ${pg.page} / ${pg.total_pages})`
                : 'Toplam 0 kayıt';
        }
        if (!btnHost) return;
        btnHost.innerHTML = '';

        const makeBtn = (label, targetPage, disabled, active = false) => {
            const b = document.createElement('button');
            b.type = 'button';
            b.textContent = label;
            b.disabled = disabled;
            b.dataset.repPage = String(targetPage);
            b.className = active
                ? 'px-2.5 py-1 rounded-md font-bold bg-[#C4161C] text-white'
                : 'px-2.5 py-1 rounded-md font-semibold border border-[#E4E4E5] bg-white text-[#414042] hover:bg-[#FDF1F1] hover:text-[#8E1014] disabled:opacity-40 disabled:pointer-events-none';
            if (!disabled && !active) {
                b.addEventListener('click', () => {
                    state.reports.page = targetPage;
                    loadReports();
                });
            }
            return b;
        };

        const cur = pg.page;
        const totalPages = pg.total_pages;
        btnHost.appendChild(makeBtn('«', 1, cur <= 1));
        btnHost.appendChild(makeBtn('‹ Önceki', Math.max(1, cur - 1), cur <= 1));

        const pages = [];
        const addP = (n) => { if (n >= 1 && n <= totalPages && !pages.includes(n)) pages.push(n); };
        addP(1);
        for (let p = cur - 2; p <= cur + 2; p++) addP(p);
        addP(totalPages);
        pages.sort((a, b) => a - b);

        let last = 0;
        pages.forEach((p) => {
            if (last && p - last > 1) {
                const dots = document.createElement('span');
                dots.className = 'px-1 text-[#6E6F71]';
                dots.textContent = '…';
                btnHost.appendChild(dots);
            }
            btnHost.appendChild(makeBtn(String(p), p, false, p === cur));
            last = p;
        });

        btnHost.appendChild(makeBtn('Sonraki ›', Math.min(totalPages, cur + 1), cur >= totalPages));
        btnHost.appendChild(makeBtn('»', totalPages, cur >= totalPages));
    }

    async function loadReports() {
        const tbody = $('reportsTableBody');
        if (!tbody) return;
        try {
            updateReportSortHeaders();
            const qs = buildReportsQueryString(true);
            const res = await window.GenctekConfig.apiRequest(`api/reports.php${qs ? '?' + qs : ''}`);
            const s = res.summary || { total_generations: 0, total_pdf: 0, total_png: 0, unique_ips: 0 };
            if ($('repTotalGenerations')) $('repTotalGenerations').textContent = String(s.total_generations);
            if ($('repTotalPdf')) $('repTotalPdf').textContent = String(s.total_pdf);
            if ($('repTotalPng')) $('repTotalPng').textContent = String(s.total_png);
            if ($('repUniqueIps')) $('repUniqueIps').textContent = String(s.unique_ips);

            if (res.sort) {
                state.reports.sortBy = res.sort.sort_by || state.reports.sortBy;
                state.reports.sortDir = res.sort.sort_dir || state.reports.sortDir;
                updateReportSortHeaders();
            }
            renderReportsPagination(res.pagination || {
                page: 1,
                per_page: state.reports.perPage,
                total: (res.records || []).length,
                total_pages: 1,
                from: (res.records || []).length ? 1 : 0,
                to: (res.records || []).length,
            });

            const rows = res.records || [];
            tbody.innerHTML = '';
            if (rows.length === 0) {
                tbody.innerHTML = '<tr><td colspan="7" class="py-8 text-center text-[#6E6F71]">Seçili filtrelere ait sertifika kaydı bulunamadı.</td></tr>';
                return;
            }

            rows.forEach((r) => {
                const tr = document.createElement('tr');
                tr.className = 'hover:bg-[#FDF1F1]/40';
                tr.innerHTML = `
                    <td class="py-2.5 px-3 font-mono text-[11px] whitespace-nowrap text-[#414042]">${escapeHtml(r.created_at)}</td>
                    <td class="py-2.5 px-3 font-bold text-[#414042]">${escapeHtml(r.recipient_name)}</td>
                    <td class="py-2.5 px-3">
                        <div class="font-semibold text-[#414042]">${escapeHtml(r.event_title)}</div>
                        <div class="font-mono text-[10px] text-[#6E6F71]">${escapeHtml(r.certificate_no)}</div>
                    </td>
                    <td class="py-2.5 px-3 font-mono text-[11px] text-[#555558]">${escapeHtml(r.client_ip || '-')}</td>
                    <td class="py-2.5 px-3 text-[#555558]">
                        <div class="font-semibold">${escapeHtml(r.browser_name || 'Bilinmiyor')}</div>
                        <div class="text-[10px] text-[#6E6F71]">${escapeHtml(r.os_name || '')} &bull; ${escapeHtml(r.device_type || '')}</div>
                    </td>
                    <td class="py-2.5 px-3 text-[#555558]">
                        <div>${escapeHtml(r.location_summary || r.client_timezone || '-')}</div>
                        ${r.client_language ? `<div class="text-[10px] text-[#6E6F71]">Dil: ${escapeHtml(r.client_language)}</div>` : ''}
                    </td>
                    <td class="py-2.5 px-3 whitespace-nowrap">
                        <span class="px-1.5 py-0.5 rounded bg-[#FDF1F1] text-[#8E1014] font-bold">PDF: ${r.pdf_downloads}</span>
                        <span class="ml-1 px-1.5 py-0.5 rounded bg-[#F6F6F7] text-[#414042] font-bold">PNG: ${r.png_downloads}</span>
                    </td>
                `;
                tbody.appendChild(tr);
            });
        } catch (err) {
            window.GenctekUI?.showToast(err.message || 'Raporlar yüklenemedi.', 'error');
        }
    }

    function escapeHtml(str) {
        return String(str ?? '').replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
    }

    function bindEvents() {
        $('templateSelect').addEventListener('change', (e) => {
            const tpl = state.templates.find((t) => t.id === Number(e.target.value));
            if (tpl) populateFormFromTemplate(tpl);
        });

        $('newTemplateBtn').addEventListener('click', () => {
            window.GenctekCertificateEngine?.clearPreviewCache?.();
            populateFormFromTemplate(null);
            $('tplName')?.focus();
            window.GenctekUI?.showToast('Yeni şablon modu açıldı; dosya seçip kaydedebilirsiniz.', 'info');
        });

        $('deleteTemplateBtn')?.addEventListener('click', async () => {
            if (!state.currentTemplateId) return;
            const tpl = state.templates.find((t) => t.id === state.currentTemplateId);
            const name = tpl ? tpl.name : `#${state.currentTemplateId}`;
            if (!window.confirm(`"${name}" tasarım şablonunu kaldırmak istediğinize emin misiniz?`)) return;
            try {
                const res = await window.GenctekConfig.apiRequest('api/templates.php', {
                    method: 'POST',
                    body: JSON.stringify({ action: 'delete', id: state.currentTemplateId }),
                });
                state.currentTemplateId = 0;
                window.GenctekCertificateEngine?.clearPreviewCache?.();
                window.GenctekUI.showToast(res.message || 'Şablon kaldırıldı.', 'success');
                await Promise.all([loadTemplates(), loadEvents()]);
            } catch (err) {
                window.GenctekUI.showToast(err.message, 'error');
            }
        });

        $('tplOrientation').addEventListener('change', () => {
            const orient = $('tplOrientation').value;
            const defaults = orient === 'portrait'
                ? { xMm: 105, yMm: 148.5, maxWidthMm: 156 }
                : { xMm: 148.5, yMm: 105, maxWidthMm: 210 };
            $('nameXMm').value = defaults.xMm;
            $('nameYMm').value = defaults.yMm;
            $('nameMaxWidthMm').value = defaults.maxWidthMm;
            renderAdminPreview();
        });

        $('tplFile').addEventListener('change', async (e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            state.localFile = file;
            state.localFileBytes = new Uint8Array(await file.arrayBuffer());
            state.localFileType = (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')) ? 'pdf' : 'image';
            state.localFileMime = file.type || (state.localFileType === 'pdf' ? 'application/pdf' : 'image/png');
            renderAdminPreview();
        });

        document.querySelectorAll('.layout-input').forEach((el) => {
            el.addEventListener('input', renderAdminPreview);
            el.addEventListener('change', renderAdminPreview);
        });

        $('addGoogleFontBtn')?.addEventListener('click', async () => {
            const input = $('customGoogleFontInput');
            const family = (input?.value || '').trim();
            if (!family) return;
            const btn = $('addGoogleFontBtn');
            btn.disabled = true;
            btn.textContent = 'Yükleniyor...';
            try {
                const weight = $('nameFontWeight')?.value || 'bold';
                await window.GenctekCertificateEngine.ensureFontLoaded(family, weight);
                ensureFontOptionExists(family, 'Google Fonts Arşivi (Özel)');
                $('nameFontFamily').value = family;
                input.value = '';
                await renderAdminPreview();
                window.GenctekUI.showToast(`"${family}" Türkçe karakterlerle doğrulandı ve eklendi.`, 'success');
            } catch (err) {
                window.GenctekUI.showToast(err.message || 'Google Font yüklenemedi.', 'error');
            } finally {
                btn.disabled = false;
                btn.textContent = 'Ekle';
            }
        });

        $('previewTestName').addEventListener('input', renderAdminPreview);
        $('showGuidesToggle').addEventListener('change', renderAdminPreview);

        document.querySelectorAll('.preset-name-btn').forEach((btn) => {
            btn.addEventListener('click', () => {
                $('previewTestName').value = btn.dataset.name;
                renderAdminPreview();
            });
        });

        $('templateForm').addEventListener('submit', async (e) => {
            e.preventDefault();
            try {
                const fd = new FormData();
                fd.append('action', 'save');
                fd.append('id', String(state.currentTemplateId));
                fd.append('name', $('tplName').value.trim());
                fd.append('orientation', $('tplOrientation').value);
                fd.append('is_default', $('tplIsDefault').checked ? '1' : '0');
                fd.append('layout_json', JSON.stringify(readLayoutFromForm()));
                if (state.localFile) {
                    fd.append('template_file', state.localFile);
                }

                const res = await window.GenctekConfig.apiRequest('api/templates.php', {
                    method: 'POST',
                    body: fd,
                });
                state.currentTemplateId = res.template.id;
                window.GenctekUI.showToast(res.message || 'Şablon kaydedildi.', 'success');
                await Promise.all([loadTemplates(), loadEvents()]);
            } catch (err) {
                window.GenctekUI.showToast(err.message, 'error');
            }
        });

        $('adminDownloadPdfBtn').addEventListener('click', async () => {
            const engine = window.GenctekCertificateEngine;
            const testName = $('previewTestName').value.trim();
            try {
                const res = await engine.generatePdfBytes({
                    orientation: $('tplOrientation').value,
                    layout: readLayoutFromForm(),
                    template: getActiveTemplateAssetDescriptor(),
                    data: { recipientName: testName },
                });
                engine.downloadBytes(res.bytes, `${engine.sanitizeFilename(testName)}_A4.pdf`, 'application/pdf');
                window.GenctekUI.showToast(`Tek sayfa ${res.widthMm}×${res.heightMm} mm PDF indirildi.`, 'success');
            } catch (err) {
                window.GenctekUI.showToast(err.message, 'error');
            }
        });

        $('adminDownloadPngBtn').addEventListener('click', async () => {
            const engine = window.GenctekCertificateEngine;
            const testName = $('previewTestName').value.trim();
            try {
                const res = await engine.generatePngBytes({
                    orientation: $('tplOrientation').value,
                    layout: readLayoutFromForm(),
                    template: getActiveTemplateAssetDescriptor(),
                    data: { recipientName: testName },
                });
                engine.downloadBytes(res.bytes, `${engine.sanitizeFilename(testName)}_300DPI.png`, 'image/png');
                window.GenctekUI.showToast(`${res.widthPx}×${res.heightPx} px (300 DPI) PNG indirildi.`, 'success');
            } catch (err) {
                window.GenctekUI.showToast(err.message, 'error');
            }
        });

        $('logoUploadForm').addEventListener('submit', async (e) => {
            e.preventDefault();
            const file = $('approvedLogoInput').files?.[0];
            if (!file) return;
            try {
                const fd = new FormData();
                fd.append('action', 'upload_logo');
                fd.append('logo', file);
                const res = await window.GenctekConfig.apiRequest('api/settings.php', {
                    method: 'POST',
                    body: fd,
                });
                window.GenctekUI.showToast(res.message || 'Logo yüklendi.', 'success');
                setTimeout(() => window.location.reload(), 600);
            } catch (err) {
                window.GenctekUI.showToast(err.message, 'error');
            }
        });

        $('removeLogoBtn')?.addEventListener('click', async () => {
            try {
                await window.GenctekConfig.apiRequest('api/settings.php', {
                    method: 'POST',
                    body: JSON.stringify({ action: 'remove_logo' }),
                });
                window.GenctekUI.showToast('Logo kaldırıldı.', 'info');
                setTimeout(() => window.location.reload(), 500);
            } catch (err) {
                window.GenctekUI.showToast(err.message, 'error');
            }
        });

        $('deriveColorsBtn').addEventListener('click', async () => {
            const img = $('currentApprovedLogoImg');
            if (!img) {
                window.GenctekUI.showToast('Önce onaylı GençTek logosunu yükleyin.', 'warning');
                return;
            }
            try {
                const palette = await window.GenctekCertificateEngine.extractPaletteFromLogoImage(img);
                $('themePrimary').value = palette.theme_primary;
                $('themeSecondary').value = palette.theme_secondary;
                $('themeAccentCyan').value = palette.theme_accent_cyan;
                $('themeAccentOrange').value = palette.theme_accent_orange;
                $('themeBackground').value = palette.theme_background;
                $('themePaletteSource').value = 'derived_from_logo';
                window.GenctekUI.showToast('Logodan geçici renk paleti önerildi. Kaydederek uygulayabilirsiniz.', 'info');
            } catch (_) {
                window.GenctekUI.showToast('Logo renkleri okunamadı.', 'error');
            }
        });

        $('resetDefaultPaletteBtn').addEventListener('click', () => {
            $('themePrimary').value = '#C4161C';
            $('themeSecondary').value = '#414042';
            $('themeAccentCyan').value = '#A81318';
            $('themeAccentOrange').value = '#E35056';
            $('themeBackground').value = '#FFFFFF';
            $('themePaletteSource').value = 'provided';
        });

        $('themeSettingsForm').addEventListener('submit', async (e) => {
            e.preventDefault();
            try {
                const res = await window.GenctekConfig.apiRequest('api/settings.php', {
                    method: 'POST',
                    body: JSON.stringify({
                        action: 'save_theme',
                        institution_name: $('institutionNameInput').value.trim(),
                        theme_palette_source: $('themePaletteSource').value,
                        theme_primary: $('themePrimary').value,
                        theme_secondary: $('themeSecondary').value,
                        theme_accent_cyan: $('themeAccentCyan').value,
                        theme_accent_orange: $('themeAccentOrange').value,
                        theme_background: $('themeBackground').value,
                        kvkk_notice_title: $('kvkkNoticeTitle').value.trim(),
                        kvkk_notice_text: $('kvkkNoticeText').value.trim(),
                    }),
                });
                window.GenctekUI.showToast(res.message || 'Ayarlar güncellendi.', 'success');
                setTimeout(() => window.location.reload(), 500);
            } catch (err) {
                window.GenctekUI.showToast(err.message, 'error');
            }
        });

        // Tarih seçildiğinde saat boşsa varsayılan saat ata (kullanıcı rahatça düzenleyebilir)
        [
            ['evPublishStartDate', 'evPublishStartTime', '00:00'],
            ['evPublishEndDate', 'evPublishEndTime', '23:59'],
            ['schedStartDate', 'schedStartTime', '00:00'],
            ['schedEndDate', 'schedEndTime', '23:59'],
        ].forEach(([dId, tId, defTime]) => {
            $(dId)?.addEventListener('change', () => {
                const dEl = $(dId);
                const tEl = $(tId);
                if (!dEl || !tEl) return;
                if (dEl.value && !tEl.value) tEl.value = defTime;
                if (!dEl.value) tEl.value = '';
            });
        });

        $('evCancelEditBtn')?.addEventListener('click', () => {
            resetEventForm();
        });

        $('createEventForm').addEventListener('submit', async (e) => {
            e.preventDefault();
            try {
                const editId = Number($('evEditId')?.value || 0);
                const publishStartAt = combineDateAndTime('evPublishStartDate', 'evPublishStartTime', '00:00', 'Yayına Başlama');
                const publishEndAt = combineDateAndTime('evPublishEndDate', 'evPublishEndTime', '23:59', 'Yayından Kalkma');
                const payload = {
                    action: editId > 0 ? 'update' : 'create',
                    title: $('evTitle').value.trim(),
                    template_id: Number($('evTemplateId').value),
                    issue_date: $('evIssueDate').value,
                    access_code: ($('evAccessCode')?.value || '').trim(),
                    publish_start_at: publishStartAt,
                    publish_end_at: publishEndAt,
                };
                if (editId > 0) payload.id = editId;

                const res = await window.GenctekConfig.apiRequest('api/events.php', {
                    method: 'POST',
                    body: JSON.stringify(payload),
                });
                resetEventForm();
                window.GenctekUI.showToast(res.message, 'success');
                await loadEvents();
            } catch (err) {
                window.GenctekUI.showToast(err.message, 'error');
            }
        });

        // Yayın zamanı düzenleme modalı
        $('closeSchedModalBtn')?.addEventListener('click', () => $('eventScheduleModal')?.close());
        $('clearSchedBtn')?.addEventListener('click', () => {
            if ($('schedStartDate')) $('schedStartDate').value = '';
            if ($('schedStartTime')) $('schedStartTime').value = '';
            if ($('schedEndDate')) $('schedEndDate').value = '';
            if ($('schedEndTime')) $('schedEndTime').value = '';
        });
        $('eventScheduleForm')?.addEventListener('submit', async (e) => {
            e.preventDefault();
            try {
                const publishStartAt = combineDateAndTime('schedStartDate', 'schedStartTime', '00:00', 'Yayına Başlama');
                const publishEndAt = combineDateAndTime('schedEndDate', 'schedEndTime', '23:59', 'Yayından Kalkma');
                const res = await window.GenctekConfig.apiRequest('api/events.php', {
                    method: 'POST',
                    body: JSON.stringify({
                        action: 'update_schedule',
                        id: Number($('schedEventId').value),
                        publish_start_at: publishStartAt,
                        publish_end_at: publishEndAt,
                    }),
                });
                $('eventScheduleModal')?.close();
                window.GenctekUI.showToast(res.message, 'success');
                await loadEvents();
            } catch (err) {
                window.GenctekUI.showToast(err.message, 'error');
            }
        });

        // Etkinlikler listesi arama, durum filtresi, sıralama ve sayfalama
        let evSearchTimer = null;
        $('evSearchInput')?.addEventListener('input', () => {
            clearTimeout(evSearchTimer);
            evSearchTimer = setTimeout(() => {
                state.eventsMeta.page = 1;
                loadEvents();
            }, 250);
        });
        $('evSearchInput')?.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                clearTimeout(evSearchTimer);
                state.eventsMeta.page = 1;
                loadEvents();
            }
        });
        $('evStatusFilter')?.addEventListener('change', () => {
            state.eventsMeta.page = 1;
            loadEvents();
        });
        $('evPerPageSelect')?.addEventListener('change', (e) => {
            state.eventsMeta.perPage = Number(e.target.value) || 10;
            state.eventsMeta.page = 1;
            loadEvents();
        });
        document.querySelectorAll('.ev-sort-btn').forEach((btn) => {
            btn.addEventListener('click', () => {
                const col = btn.dataset.evSort;
                if (!col) return;
                if (state.eventsMeta.sortBy === col) {
                    state.eventsMeta.sortDir = state.eventsMeta.sortDir === 'asc' ? 'desc' : 'asc';
                } else {
                    state.eventsMeta.sortBy = col;
                    state.eventsMeta.sortDir = (col === 'issue_date' || col === 'generation_count') ? 'desc' : 'asc';
                }
                state.eventsMeta.page = 1;
                loadEvents();
            });
        });

        // Raporlama filtre, sıralama, sayfalama & CSV dışa aktarma
        const applyReportFilters = () => {
            state.reports.page = 1;
            loadReports();
        };
        $('repApplyFilterBtn')?.addEventListener('click', applyReportFilters);
        $('repEventFilter')?.addEventListener('change', applyReportFilters);
        $('repDateFrom')?.addEventListener('change', applyReportFilters);
        $('repDateTo')?.addEventListener('change', applyReportFilters);
        $('repSearchInput')?.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                applyReportFilters();
            }
        });
        $('repPerPageSelect')?.addEventListener('change', (e) => {
            state.reports.perPage = Number(e.target.value) || 25;
            state.reports.page = 1;
            loadReports();
        });
        document.querySelectorAll('.rep-sort-btn').forEach((btn) => {
            btn.addEventListener('click', () => {
                const col = btn.dataset.repSort;
                if (!col) return;
                if (state.reports.sortBy === col) {
                    state.reports.sortDir = state.reports.sortDir === 'asc' ? 'desc' : 'asc';
                } else {
                    state.reports.sortBy = col;
                    state.reports.sortDir = (col === 'created_at' || col === 'downloads') ? 'desc' : 'asc';
                }
                state.reports.page = 1;
                loadReports();
            });
        });
        $('repExportCsvBtn')?.addEventListener('click', () => {
            const qs = buildReportsQueryString(false);
            const url = `${window.GenctekConfig.appUrl}/api/reports.php?format=csv${qs ? '&' + qs : ''}`;
            window.location.href = url;
        });

        // QR Modal kontrolleri
        $('closeQrModalBtn')?.addEventListener('click', () => $('eventQrModal')?.close());
        $('copyQrUrlBtn')?.addEventListener('click', async () => {
            try {
                await navigator.clipboard.writeText(currentQrUrl);
                window.GenctekUI.showToast('Etkinlik bağlantısı kopyalandı.', 'success');
            } catch (_) {
                window.GenctekUI.showToast(currentQrUrl, 'info');
            }
        });
        $('downloadQrPngBtn')?.addEventListener('click', () => {
            const host = $('qrCodeCanvasHost');
            const canvas = host?.querySelector('canvas');
            const img = host?.querySelector('img');
            const dataUrl = canvas ? canvas.toDataURL('image/png') : (img ? img.src : null);
            if (!dataUrl) return;
            const a = document.createElement('a');
            a.href = dataUrl;
            a.download = 'genctek_etkinlik_qr.png';
            a.click();
        });

        // Yönetici kullanıcı ekleme & şifre değiştirme
        $('createAdminForm')?.addEventListener('submit', async (e) => {
            e.preventDefault();
            try {
                const res = await window.GenctekConfig.apiRequest('api/admins.php', {
                    method: 'POST',
                    body: JSON.stringify({
                        action: 'create',
                        full_name: $('newAdminFullName').value.trim(),
                        username: $('newAdminUsername').value.trim(),
                        email: $('newAdminEmail').value.trim(),
                        role: $('newAdminRole').value,
                        password: $('newAdminPassword').value,
                    }),
                });
                $('createAdminForm').reset();
                window.GenctekUI.showToast(res.message, 'success');
                await loadAdmins();
            } catch (err) {
                window.GenctekUI.showToast(err.message, 'error');
            }
        });

        $('changeMyPasswordForm')?.addEventListener('submit', async (e) => {
            e.preventDefault();
            const np = $('myNewPassword').value;
            const cf = $('myNewPasswordConfirm').value;
            if (np !== cf) {
                window.GenctekUI.showToast('Yeni parola ile tekrarı eşleşmiyor.', 'error');
                return;
            }
            try {
                const res = await window.GenctekConfig.apiRequest('api/admins.php', {
                    method: 'POST',
                    body: JSON.stringify({
                        action: 'change_password',
                        current_password: $('myCurrentPassword').value,
                        new_password: np,
                    }),
                });
                $('changeMyPasswordForm').reset();
                window.GenctekUI.showToast(res.message, 'success');
            } catch (err) {
                window.GenctekUI.showToast(err.message, 'error');
            }
        });

        $('closeEditAdminModalBtn')?.addEventListener('click', () => $('adminEditModal')?.close());
        $('adminEditModalForm')?.addEventListener('submit', async (e) => {
            e.preventDefault();
            try {
                const targetId = Number($('editAdminId').value);
                const payload = {
                    action: 'update',
                    id: targetId,
                    full_name: $('editAdminFullName').value.trim(),
                    username: $('editAdminUsername').value.trim(),
                    email: $('editAdminEmail').value.trim(),
                };
                if (state.currentAdmin?.role === 'superadmin' && $('editAdminRole') && !$('editAdminRole').disabled) {
                    payload.role = $('editAdminRole').value;
                }
                const res = await window.GenctekConfig.apiRequest('api/admins.php', {
                    method: 'POST',
                    body: JSON.stringify(payload),
                });
                $('adminEditModal')?.close();
                if (res.admin && state.currentAdmin && res.admin.id === state.currentAdmin.id) {
                    const heading = $('adminWelcomeHeading');
                    if (heading) heading.textContent = `Hoş geldiniz, ${res.admin.full_name}`;
                }
                window.GenctekUI.showToast(res.message || 'Kullanıcı bilgileri güncellendi.', 'success');
                await loadAdmins();
            } catch (err) {
                window.GenctekUI.showToast(err.message, 'error');
            }
        });

        $('closePwModalBtn')?.addEventListener('click', () => $('adminPasswordModal')?.close());
        $('adminPasswordModalForm')?.addEventListener('submit', async (e) => {
            e.preventDefault();
            try {
                const res = await window.GenctekConfig.apiRequest('api/admins.php', {
                    method: 'POST',
                    body: JSON.stringify({
                        action: 'change_password',
                        id: Number($('pwModalAdminId').value),
                        new_password: $('pwModalNewPassword').value,
                    }),
                });
                $('adminPasswordModal')?.close();
                window.GenctekUI.showToast(res.message, 'success');
            } catch (err) {
                window.GenctekUI.showToast(err.message, 'error');
            }
        });
    }

    function roundHalf(val) {
        return Math.round(val * 2) / 2;
    }

    function clampVal(val, min, max) {
        return Math.min(max, Math.max(min, val));
    }

    function scheduleInteractiveRender() {
        if (state.interaction.rafScheduled) return;
        state.interaction.rafScheduled = true;
        requestAnimationFrame(() => {
            state.interaction.rafScheduled = false;
            renderAdminPreview();
        });
    }

    function getPointerCanvasCoords(canvas, ev) {
        const rect = canvas.getBoundingClientRect();
        const canvasX = (ev.clientX - rect.left) * (canvas.width / Math.max(1, rect.width));
        const canvasY = (ev.clientY - rect.top) * (canvas.height / Math.max(1, rect.height));
        const orient = $('tplOrientation').value === 'portrait' ? 'portrait' : 'landscape';
        const spec = window.GenctekCertificateEngine.getPageSpec(orient);
        return {
            canvasX,
            canvasY,
            xMm: (canvasX / Math.max(1, canvas.width)) * spec.widthMm,
            yMm: (canvasY / Math.max(1, canvas.height)) * spec.heightMm,
            spec,
        };
    }

    function hitTestPreview(canvasX, canvasY) {
        const box = state.lastPreview && state.lastPreview.nameBoxPx;
        if (!box) return 'place';

        const hitR = Math.max(15, box.handleRadiusPx + 8);
        const distLeft = Math.hypot(canvasX - box.leftHandle.x, canvasY - box.leftHandle.y);
        if (distLeft <= hitR) return 'resize-left';

        const distRight = Math.hypot(canvasX - box.rightHandle.x, canvasY - box.rightHandle.y);
        if (distRight <= hitR) return 'resize-right';

        const pad = 8;
        if (
            canvasX >= box.boxLeftPx - pad &&
            canvasX <= box.boxRightPx + pad &&
            canvasY >= box.boxTopPx - pad &&
            canvasY <= box.boxBottomPx + pad
        ) {
            return 'move';
        }
        return 'place';
    }

    function updateCanvasCursor(canvas, zone, dragging) {
        if (zone === 'resize-left' || zone === 'resize-right') {
            canvas.style.cursor = 'ew-resize';
        } else if (zone === 'move') {
            canvas.style.cursor = dragging ? 'grabbing' : 'grab';
        } else {
            canvas.style.cursor = 'crosshair';
        }
    }

    function initCanvasPointerEditing() {
        const canvas = $('adminPreviewCanvas');
        if (!canvas) return;
        canvas.style.touchAction = 'none';

        canvas.addEventListener('pointerdown', (ev) => {
            if (ev.button !== 0) return;
            const pos = getPointerCanvasCoords(canvas, ev);
            const zone = hitTestPreview(pos.canvasX, pos.canvasY);
            const inter = state.interaction;
            const curX = Number($('nameXMm').value) || (pos.spec.widthMm / 2);
            const curY = Number($('nameYMm').value) || (pos.spec.heightMm / 2);
            const curW = Number($('nameMaxWidthMm').value) || 180;

            canvas.focus({ preventScroll: true });
            canvas.setPointerCapture(ev.pointerId);
            inter.pointerId = ev.pointerId;
            inter.startXMm = curX;
            inter.startMaxWidthMm = curW;
            inter.snapCenterX = false;

            if (zone === 'resize-left' || zone === 'resize-right') {
                inter.mode = zone;
            } else if (zone === 'move') {
                inter.mode = 'move';
                inter.offsetXMm = pos.xMm - curX;
                inter.offsetYMm = pos.yMm - curY;
            } else {
                // Boş alana tıklama -> ad alanını doğrudan o noktaya taşı ve sürüklemeye devam et
                inter.mode = 'move';
                inter.offsetXMm = 0;
                inter.offsetYMm = 0;
                const centerMm = pos.spec.widthMm / 2;
                let nextX = clampVal(roundHalf(pos.xMm), 5, pos.spec.widthMm - 5);
                if (!ev.shiftKey && Math.abs(nextX - centerMm) <= 2.0) {
                    nextX = centerMm;
                    inter.snapCenterX = true;
                }
                const nextY = clampVal(roundHalf(pos.yMm), 10, pos.spec.heightMm - 5);
                $('nameXMm').value = String(nextX);
                $('nameYMm').value = String(nextY);
            }

            if (!$('showGuidesToggle').checked) {
                $('showGuidesToggle').checked = true;
            }
            updateCanvasCursor(canvas, inter.mode, true);
            scheduleInteractiveRender();
        });

        canvas.addEventListener('pointermove', (ev) => {
            const pos = getPointerCanvasCoords(canvas, ev);
            const inter = state.interaction;

            if (!inter.mode) {
                const prevHover = inter.hoverZone;
                const zone = hitTestPreview(pos.canvasX, pos.canvasY);
                inter.hoverZone = zone;
                updateCanvasCursor(canvas, zone, false);
                if (prevHover !== zone && (prevHover?.startsWith('resize') || zone.startsWith('resize'))) {
                    scheduleInteractiveRender();
                }
                return;
            }

            const align = $('nameAlign').value;
            const curX = Number($('nameXMm').value) || (pos.spec.widthMm / 2);

            if (inter.mode === 'move') {
                const centerMm = pos.spec.widthMm / 2;
                let nextX = clampVal(roundHalf(pos.xMm - inter.offsetXMm), 5, pos.spec.widthMm - 5);
                inter.snapCenterX = false;
                if (!ev.shiftKey && Math.abs(nextX - centerMm) <= 2.0) {
                    nextX = centerMm;
                    inter.snapCenterX = true;
                }
                const nextY = clampVal(roundHalf(pos.yMm - inter.offsetYMm), 10, pos.spec.heightMm - 5);
                $('nameXMm').value = String(nextX);
                $('nameYMm').value = String(nextY);
            } else if (inter.mode === 'resize-left' || inter.mode === 'resize-right') {
                inter.snapCenterX = false;
                if (align === 'center') {
                    const maxSymW = Math.min(pos.spec.widthMm - 10, 2 * Math.min(curX - 4, pos.spec.widthMm - 4 - curX));
                    const nextW = clampVal(Math.round(Math.abs(pos.xMm - curX) * 2), 20, Math.max(20, Math.floor(maxSymW)));
                    $('nameMaxWidthMm').value = String(nextW);
                } else if (align === 'left') {
                    if (inter.mode === 'resize-right') {
                        const nextW = clampVal(Math.round(pos.xMm - curX), 20, Math.floor(pos.spec.widthMm - curX - 4));
                        $('nameMaxWidthMm').value = String(nextW);
                    } else {
                        const rightEdge = inter.startXMm + inter.startMaxWidthMm;
                        const nextX = clampVal(roundHalf(pos.xMm), 5, rightEdge - 20);
                        $('nameXMm').value = String(nextX);
                        $('nameMaxWidthMm').value = String(Math.round(rightEdge - nextX));
                    }
                } else {
                    if (inter.mode === 'resize-left') {
                        const nextW = clampVal(Math.round(curX - pos.xMm), 20, Math.floor(curX - 4));
                        $('nameMaxWidthMm').value = String(nextW);
                    } else {
                        const leftEdge = inter.startXMm - inter.startMaxWidthMm;
                        const nextX = clampVal(roundHalf(pos.xMm), leftEdge + 20, pos.spec.widthMm - 5);
                        $('nameXMm').value = String(nextX);
                        $('nameMaxWidthMm').value = String(Math.round(nextX - leftEdge));
                    }
                }
            }

            updateCanvasCursor(canvas, inter.mode, true);
            scheduleInteractiveRender();
        });

        function endInteraction(ev) {
            const inter = state.interaction;
            if (!inter.mode) return;
            if (inter.pointerId !== null && canvas.hasPointerCapture(inter.pointerId)) {
                canvas.releasePointerCapture(inter.pointerId);
            }
            inter.mode = null;
            inter.pointerId = null;
            inter.snapCenterX = false;
            const pos = getPointerCanvasCoords(canvas, ev);
            inter.hoverZone = hitTestPreview(pos.canvasX, pos.canvasY);
            updateCanvasCursor(canvas, inter.hoverZone, false);
            scheduleInteractiveRender();
        }

        canvas.addEventListener('pointerup', endInteraction);
        canvas.addEventListener('pointercancel', endInteraction);
        canvas.addEventListener('pointerleave', () => {
            if (!state.interaction.mode && state.interaction.hoverZone) {
                state.interaction.hoverZone = null;
                scheduleInteractiveRender();
            }
        });

        // Klavye ok tuşlarıyla 0.5 mm (Shift ile 2 mm) hassas kaydırma
        canvas.addEventListener('keydown', (ev) => {
            if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(ev.key)) return;
            ev.preventDefault();
            const step = ev.shiftKey ? 2.0 : 0.5;
            const orient = $('tplOrientation').value === 'portrait' ? 'portrait' : 'landscape';
            const spec = window.GenctekCertificateEngine.getPageSpec(orient);
            let x = Number($('nameXMm').value) || (spec.widthMm / 2);
            let y = Number($('nameYMm').value) || (spec.heightMm / 2);
            if (ev.key === 'ArrowLeft') x -= step;
            if (ev.key === 'ArrowRight') x += step;
            if (ev.key === 'ArrowUp') y -= step;
            if (ev.key === 'ArrowDown') y += step;
            $('nameXMm').value = String(clampVal(roundHalf(x), 5, spec.widthMm - 5));
            $('nameYMm').value = String(clampVal(roundHalf(y), 10, spec.heightMm - 5));
            scheduleInteractiveRender();
        });

        $('centerHorizontalBtn')?.addEventListener('click', () => {
            const orient = $('tplOrientation').value === 'portrait' ? 'portrait' : 'landscape';
            const spec = window.GenctekCertificateEngine.getPageSpec(orient);
            $('nameXMm').value = String(spec.widthMm / 2);
            scheduleInteractiveRender();
        });
    }

    document.addEventListener('DOMContentLoaded', async () => {
        initTabs();
        bindEvents();
        initCanvasPointerEditing();
        try {
            await initFontCatalogSelect();
            await Promise.all([loadTemplates(), loadEvents()]);
        } catch (err) {
            window.GenctekUI?.showToast(err.message || 'Panel verileri yüklenemedi.', 'error');
        }
    });
})();
