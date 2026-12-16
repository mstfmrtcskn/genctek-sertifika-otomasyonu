/**
 * T.C. Millî Eğitim Bakanlığı - GençTek Sertifika Otomasyonu
 * Tek Kaynaklı Sertifika Yerleşim, Baskı Önizleme, Vektör PDF ve 300 DPI PNG Motoru
 *
 * Kurallar:
 * - Panel önizlemesi, katılımcı önizlemesi, PDF çıktısı ve PNG çıktısı AYNI yerleşim
 *   ve font metrik hesaplayıcısını kullanır.
 * - PDF çıktısı her zaman tek sayfa A4 (Dikey: 210×297 mm, Yatay: 297×210 mm).
 * - PDF şablonunda özgün sayfa içeriği vektörel olarak korunur; ad soyad gömülü
 *   Türkçe TrueType font (Noto Sans) ile vektör metin olarak eklenir.
 * - PNG çıktısı dikeyde tam 2480×3508 px, yatayda tam 3508×2480 px üretilir ve
 *   dosyaya 300 DPI pHYs baskı metaverisi (11811 px/m) yazılır.
 * - Ad soyad belirlenen genişliği aşarsa minimum puntoya kadar küçültülür; hâlâ
 *   sığmıyorsa taşan sertifika üretilmez (CertificateOverflowError fırlatılır).
 */

(function (global) {
    'use strict';

    const MM_PER_INCH = 25.4;
    const PT_PER_MM = 72 / MM_PER_INCH; // 2.834645669291339
    const PNG_PPM_300DPI = 11811;       // Math.round(300 / 0.0254) = 11811 px/m

    const A4_SPECS = Object.freeze({
        portrait: Object.freeze({
            orientation: 'portrait',
            widthMm: 210,
            heightMm: 297,
            widthPt: 210 * PT_PER_MM,   // 595.27559...
            heightPt: 297 * PT_PER_MM,  // 841.88976...
            widthPx: 2480,              // Tam 300 DPI dikey A4
            heightPx: 3508,
        }),
        landscape: Object.freeze({
            orientation: 'landscape',
            widthMm: 297,
            heightMm: 210,
            widthPt: 297 * PT_PER_MM,   // 841.88976...
            heightPt: 210 * PT_PER_MM,  // 595.27559...
            widthPx: 3508,              // Tam 300 DPI yatay A4
            heightPx: 2480,
        }),
    });

    class CertificateOverflowError extends Error {
        constructor(message, details) {
            super(message);
            this.name = 'CertificateOverflowError';
            this.details = details || null;
        }
    }

    // -------------------------------------------------------------------------
    // Çoklu Türkçe Google Fonts Yönetimi (Önizleme + 300 DPI PNG + Vektör PDF Ortak)
    // -------------------------------------------------------------------------
    const TURKISH_REQUIRED_CHARS = 'ÇĞİÖŞÜçğıöşü';
    const DEFAULT_FONT_FAMILY = 'Noto Sans';

    const BUILTIN_FONT_CATALOG = [
        { id: 'Noto Sans', label: 'Noto Sans', category: 'Modern Sans', regular: 'assets/fonts/NotoSans-Regular.ttf', bold: 'assets/fonts/NotoSans-Bold.ttf', hasBold: true },
        { id: 'Montserrat', label: 'Montserrat', category: 'Modern Sans', regular: 'assets/fonts/Montserrat-Regular.ttf', bold: 'assets/fonts/Montserrat-Bold.ttf', hasBold: true },
        { id: 'Poppins', label: 'Poppins', category: 'Modern Sans', regular: 'assets/fonts/Poppins-Regular.ttf', bold: 'assets/fonts/Poppins-Bold.ttf', hasBold: true },
        { id: 'Raleway', label: 'Raleway', category: 'Modern Sans', regular: 'assets/fonts/Raleway-Regular.ttf', bold: 'assets/fonts/Raleway-Bold.ttf', hasBold: true },
        { id: 'Playfair Display', label: 'Playfair Display', category: 'Klasik Serif', regular: 'assets/fonts/PlayfairDisplay-Regular.ttf', bold: 'assets/fonts/PlayfairDisplay-Bold.ttf', hasBold: true },
        { id: 'Lora', label: 'Lora', category: 'Klasik Serif', regular: 'assets/fonts/Lora-Regular.ttf', bold: 'assets/fonts/Lora-Bold.ttf', hasBold: true },
        { id: 'Merriweather', label: 'Merriweather', category: 'Akademik Serif', regular: 'assets/fonts/Merriweather-Regular.ttf', bold: 'assets/fonts/Merriweather-Bold.ttf', hasBold: true },
        { id: 'EB Garamond', label: 'EB Garamond', category: 'Tören Serif', regular: 'assets/fonts/EBGaramond-Regular.ttf', bold: 'assets/fonts/EBGaramond-Bold.ttf', hasBold: true },
        { id: 'PT Serif', label: 'PT Serif', category: 'Resmi Serif', regular: 'assets/fonts/PTSerif-Regular.ttf', bold: 'assets/fonts/PTSerif-Bold.ttf', hasBold: true },
        { id: 'Dancing Script', label: 'Dancing Script', category: 'El Yazısı', regular: 'assets/fonts/DancingScript-Regular.ttf', bold: 'assets/fonts/DancingScript-Bold.ttf', hasBold: true },
        { id: 'Great Vibes', label: 'Great Vibes', category: 'Kaligrafi', regular: 'assets/fonts/GreatVibes-Regular.ttf', bold: 'assets/fonts/GreatVibes-Regular.ttf', hasBold: false },
        { id: 'Marck Script', label: 'Marck Script', category: 'El Yazısı', regular: 'assets/fonts/MarckScript-Regular.ttf', bold: 'assets/fonts/MarckScript-Regular.ttf', hasBold: false },
    ];

    let catalogPromise = null;
    let cachedCatalog = null;
    const loadedFontMap = new Map(); // key: `${family}|${weight}` -> { bytes, fontkit, cssFamily, weightNum }

    function resolveBaseUrl(relativePath) {
        if (/^(https?:|blob:|data:|\/)/i.test(relativePath)) {
            return relativePath;
        }
        const bootUrl = (global.GENCTEK_BOOT && global.GENCTEK_BOOT.appUrl)
            ? global.GENCTEK_BOOT.appUrl.replace(/\/$/, '')
            : '';
        return bootUrl ? `${bootUrl}/${relativePath.replace(/^\//, '')}` : relativePath;
    }

    async function getFontCatalog() {
        if (cachedCatalog) return cachedCatalog;
        if (!catalogPromise) {
            catalogPromise = fetch(resolveBaseUrl('assets/fonts/catalog.json'))
                .then((res) => (res.ok ? res.json() : BUILTIN_FONT_CATALOG))
                .catch(() => BUILTIN_FONT_CATALOG)
                .then((list) => {
                    cachedCatalog = Array.isArray(list) && list.length > 0 ? list : BUILTIN_FONT_CATALOG;
                    return cachedCatalog;
                });
        }
        return catalogPromise;
    }

    function normalizeFontFamilyName(raw) {
        const clean = String(raw || DEFAULT_FONT_FAMILY).trim().replace(/\s+/g, ' ');
        return /^[A-Za-z0-9 \-]{2,60}$/.test(clean) ? clean : DEFAULT_FONT_FAMILY;
    }

    function buildCssFamilyAlias(family, weightNum) {
        const slug = family.replace(/[^A-Za-z0-9]+/g, '_');
        return `GenctekFont_${slug}_${weightNum}`;
    }

    function verifyTurkishGlyphs(fk, family) {
        if (!fk || typeof fk.hasGlyphForCodePoint !== 'function') return;
        const missing = [];
        for (const ch of TURKISH_REQUIRED_CHARS) {
            if (!fk.hasGlyphForCodePoint(ch.codePointAt(0))) {
                missing.push(ch);
            }
        }
        if (missing.length > 0) {
            throw new Error(`"${family}" yazı tipi şu Türkçe karakterleri desteklemiyor: ${missing.join(', ')}. Lütfen Türkçe destekli bir Google Font seçin.`);
        }
    }

    async function ensureFontLoaded(fontFamily, fontWeight, customFontUrls) {
        const family = normalizeFontFamilyName(fontFamily);
        const weightKey = fontWeight === 'normal' ? 'normal' : 'bold';
        const weightNum = weightKey === 'bold' ? '700' : '400';
        const cacheKey = `${family.toLowerCase()}|${weightKey}`;

        if (loadedFontMap.has(cacheKey)) {
            return loadedFontMap.get(cacheKey);
        }

        const catalog = await getFontCatalog();
        const entry = catalog.find((f) => f.id.toLowerCase() === family.toLowerCase());

        let url;
        if (customFontUrls && family === DEFAULT_FONT_FAMILY) {
            url = weightKey === 'bold' ? customFontUrls.bold : customFontUrls.regular;
        } else if (entry) {
            url = resolveBaseUrl(weightKey === 'bold' ? (entry.bold || entry.regular) : entry.regular);
        } else {
            // Google Fonts arşivinden sunucu önbellekli .ttf proxy'siyle çek
            url = resolveBaseUrl(`api/google_font.php?family=${encodeURIComponent(family)}&weight=${weightNum}`);
        }

        const res = await fetch(url);
        if (!res.ok) {
            let errMsg = `"${family}" Google Font yüklenemedi (HTTP ${res.status}).`;
            try {
                const j = await res.json();
                if (j && j.error) errMsg = j.error;
            } catch (_) {}
            throw new Error(errMsg);
        }

        const bytes = new Uint8Array(await res.arrayBuffer());
        let fk = null;
        if (global.fontkit && typeof global.fontkit.create === 'function') {
            fk = global.fontkit.create(bytes);
            verifyTurkishGlyphs(fk, family);
        }

        const cssFamily = buildCssFamilyAlias(family, weightNum);
        if (typeof FontFace === 'function' && global.document && global.document.fonts) {
            try {
                const face = new FontFace(cssFamily, bytes.slice().buffer, { weight: '400', style: 'normal' });
                await face.load();
                global.document.fonts.add(face);
                await global.document.fonts.ready;
            } catch (_) {
                // Fallback CSS font
            }
        }

        const record = { family, weightKey, weightNum, bytes, fontkit: fk, cssFamily };
        loadedFontMap.set(cacheKey, record);
        return record;
    }

    async function loadFonts(customFontUrls) {
        await Promise.all([
            ensureFontLoaded(DEFAULT_FONT_FAMILY, 'normal', customFontUrls),
            ensureFontLoaded(DEFAULT_FONT_FAMILY, 'bold', customFontUrls),
        ]);
        return loadedFontMap;
    }

    function getLoadedFontRecord(fontFamily, fontWeight) {
        const family = normalizeFontFamilyName(fontFamily);
        const weightKey = fontWeight === 'normal' ? 'normal' : 'bold';
        return loadedFontMap.get(`${family.toLowerCase()}|${weightKey}`)
            || loadedFontMap.get(`${DEFAULT_FONT_FAMILY.toLowerCase()}|${weightKey}`)
            || loadedFontMap.get(`${DEFAULT_FONT_FAMILY.toLowerCase()}|bold`)
            || null;
    }

    /**
     * Türkçe karakterleri doğru koruyan metin dönüşümü
     */
    function applyTurkishTransform(text, transform) {
        const clean = String(text ?? '').trim().replace(/\s+/g, ' ');
        if (transform === 'uppercase') {
            return clean.toLocaleUpperCase('tr-TR');
        }
        if (transform === 'lowercase') {
            return clean.toLocaleLowerCase('tr-TR');
        }
        return clean;
    }

    /**
     * TrueType font metrikleriyle (fontkit) kesin metin genişliği (pt)
     * PDF ve Canvas arasında 100% aynı genişlik ve sığma kararını verir.
     */
    function measureTextWidthPt(text, fontSizePt, fontWeight, fontFamily) {
        const rec = getLoadedFontRecord(fontFamily, fontWeight);
        if (rec && rec.fontkit) {
            const layout = rec.fontkit.layout(text);
            const unitsPerEm = rec.fontkit.unitsPerEm || 1000;
            const totalUnits = layout.advanceWidth || 0;
            return (totalUnits / unitsPerEm) * fontSizePt;
        }
        if (typeof document !== 'undefined') {
            const c = document.createElement('canvas');
            const ctx = c.getContext('2d');
            const cssFam = rec ? `'${rec.cssFamily}', GenctekNotoSans, sans-serif` : 'GenctekNotoSans, sans-serif';
            ctx.font = `400 ${fontSizePt}px ${cssFam}`;
            return ctx.measureText(text).width;
        }
        return text.length * fontSizePt * 0.55;
    }

    /**
     * Sayfa yönü bilgisini normalize eder
     */
    function getPageSpec(orientation) {
        return orientation === 'portrait' ? A4_SPECS.portrait : A4_SPECS.landscape;
    }

    /**
     * Şablon yerleşim konfigürasyonunu normalize eder (eski/yeni şablonlarla uyumlu)
     */
    function normalizeLayout(rawLayout, orientation) {
        const spec = getPageSpec(orientation);
        const layout = (typeof rawLayout === 'string')
            ? JSON.parse(rawLayout || '{}')
            : (rawLayout && typeof rawLayout === 'object' ? rawLayout : {});

        const rawName = layout.nameField || {};
        const defaultName = orientation === 'portrait'
            ? { xMm: 105, yMm: 148.5, maxWidthMm: 156, fontSizePt: 30, minFontSizePt: 14 }
            : { xMm: 148.5, yMm: 105, maxWidthMm: 210, fontSizePt: 32, minFontSizePt: 14 };

        const fontSizePt = clampNumber(rawName.fontSizePt, 8, 96, defaultName.fontSizePt);
        const minFontSizePt = clampNumber(rawName.minFontSizePt, 6, fontSizePt, Math.min(defaultName.minFontSizePt, fontSizePt));

        const nameField = {
            xMm: clampNumber(rawName.xMm, 5, spec.widthMm - 5, defaultName.xMm),
            yMm: clampNumber(rawName.yMm, 10, spec.heightMm - 5, defaultName.yMm),
            maxWidthMm: clampNumber(rawName.maxWidthMm, 20, spec.widthMm - 10, defaultName.maxWidthMm),
            fontFamily: normalizeFontFamilyName(rawName.fontFamily),
            fontSizePt,
            minFontSizePt,
            fontWeight: rawName.fontWeight === 'normal' ? 'normal' : 'bold',
            color: sanitizeHex(rawName.color, '#0F172A'),
            align: ['left', 'center', 'right'].includes(rawName.align) ? rawName.align : 'center',
            textTransform: ['none', 'uppercase', 'lowercase'].includes(rawName.textTransform) ? rawName.textTransform : 'none',
        };

        const rawExtra = layout.extraFields || {};
        const extraFields = {};
        for (const key of ['certificateNo', 'issueDate']) {
            const ef = rawExtra[key];
            if (ef && typeof ef === 'object') {
                const efSize = clampNumber(ef.fontSizePt, 6, 48, 10);
                extraFields[key] = {
                    enabled: Boolean(ef.enabled),
                    xMm: clampNumber(ef.xMm, 4, spec.widthMm - 4, key === 'certificateNo' ? 20 : spec.widthMm - 20),
                    yMm: clampNumber(ef.yMm, 8, spec.heightMm - 4, spec.heightMm - 14),
                    maxWidthMm: clampNumber(ef.maxWidthMm, 15, spec.widthMm - 10, 80),
                    fontSizePt: efSize,
                    minFontSizePt: clampNumber(ef.minFontSizePt, 6, efSize, Math.min(7, efSize)),
                    fontWeight: ef.fontWeight === 'bold' ? 'bold' : 'normal',
                    color: sanitizeHex(ef.color, '#475569'),
                    align: ['left', 'center', 'right'].includes(ef.align) ? ef.align : 'left',
                    prefix: typeof ef.prefix === 'string' ? ef.prefix : '',
                };
            }
        }

        return {
            orientation: spec.orientation,
            nameField,
            extraFields,
            preserveTemplateAspectRatio: true,
        };
    }

    /**
     * Bir metin alanının (özellikle ad soyad) tanımlı genişlik ve sayfa sınırlarına
     * göre kesin sığma, küçültme ve hizalama hesabını yapar.
     *
     * ÖNEMLİ:
     * - Ad soyad belirlenen genişliği aşarsa minFontSizePt değerine kadar küçültülür.
     * - minFontSizePt boyutunda hâlâ sığmıyorsa fits=false döner; taşan çıktı üretilmez.
     */
    function computeFieldPlacement(rawText, field, spec) {
        const text = applyTurkishTransform(rawText, field.textTransform || 'none');
        const marginMm = 4; // Baskı güvenli kenar boşluğu

        // Hizalamaya göre sayfa sınırları içindeki kullanılabilir maksimum genişlik
        let pageBoundMaxWidthMm;
        if (field.align === 'center') {
            pageBoundMaxWidthMm = Math.max(0, 2 * Math.min(field.xMm - marginMm, spec.widthMm - marginMm - field.xMm));
        } else if (field.align === 'left') {
            pageBoundMaxWidthMm = Math.max(0, spec.widthMm - marginMm - field.xMm);
        } else {
            pageBoundMaxWidthMm = Math.max(0, field.xMm - marginMm);
        }

        const effectiveMaxWidthMm = Math.min(field.maxWidthMm, pageBoundMaxWidthMm);
        const maxWidthPt = effectiveMaxWidthMm * PT_PER_MM;

        if (!text) {
            return {
                fits: false,
                empty: true,
                overflow: false,
                text: '',
                field,
                effectiveMaxWidthMm,
                resolvedFontSizePt: field.fontSizePt,
                measuredWidthMm: 0,
                measuredWidthPt: 0,
                reason: 'Ad soyad alanı boş bırakılamaz.',
            };
        }

        const desiredPt = field.fontSizePt;
        const minPt = Math.min(field.minFontSizePt, desiredPt);
        const fontFamily = field.fontFamily || DEFAULT_FONT_FAMILY;
        const widthAtDesiredPt = measureTextWidthPt(text, desiredPt, field.fontWeight, fontFamily);

        let resolvedFontSizePt = desiredPt;
        let measuredWidthPt = widthAtDesiredPt;
        let shrunk = false;

        if (widthAtDesiredPt > maxWidthPt) {
            const widthAtMinPt = measureTextWidthPt(text, minPt, field.fontWeight, fontFamily);
            if (widthAtMinPt > maxWidthPt + 0.01) {
                return {
                    fits: false,
                    empty: false,
                    overflow: true,
                    shrunk: true,
                    text,
                    field,
                    effectiveMaxWidthMm,
                    requestedFontSizePt: desiredPt,
                    minFontSizePt: minPt,
                    resolvedFontSizePt: minPt,
                    measuredWidthPt: widthAtMinPt,
                    measuredWidthMm: widthAtMinPt / PT_PER_MM,
                    boxLeftMm: computeBoxLeftMm(field.xMm, effectiveMaxWidthMm, field.align),
                    reason: `"${text}" adı minimum ${minPt} pt boyutunda ${(widthAtMinPt / PT_PER_MM).toFixed(1)} mm genişliğe ulaşıyor ve tanımlı ${effectiveMaxWidthMm.toFixed(1)} mm alana sığmıyor. Taşan sertifika üretilmez.`,
                };
            }

            // Oransal ilk tahmin + 0.25 pt hassasiyetle taşmadan en büyük sığan puntoyu bul
            let lo = minPt;
            let hi = desiredPt;
            for (let i = 0; i < 20; i++) {
                const mid = (lo + hi) / 2;
                const w = measureTextWidthPt(text, mid, field.fontWeight, fontFamily);
                if (w <= maxWidthPt) {
                    lo = mid;
                } else {
                    hi = mid;
                }
            }
            resolvedFontSizePt = Math.max(minPt, Math.floor(lo * 4) / 4);
            measuredWidthPt = measureTextWidthPt(text, resolvedFontSizePt, field.fontWeight, fontFamily);
            // Kayan nokta güvenliği
            while (measuredWidthPt > maxWidthPt && resolvedFontSizePt > minPt) {
                resolvedFontSizePt = Math.max(minPt, Number((resolvedFontSizePt - 0.25).toFixed(2)));
                measuredWidthPt = measureTextWidthPt(text, resolvedFontSizePt, field.fontWeight, fontFamily);
            }
            shrunk = true;
        }

        // Kesin çizim koordinatları (PDF pt ve A4 mm)
        const anchorXPt = field.xMm * PT_PER_MM;
        let drawXPt;
        if (field.align === 'center') {
            drawXPt = anchorXPt - (measuredWidthPt / 2);
        } else if (field.align === 'right') {
            drawXPt = anchorXPt - measuredWidthPt;
        } else {
            drawXPt = anchorXPt;
        }

        const drawXMm = drawXPt / PT_PER_MM;
        const measuredWidthMm = measuredWidthPt / PT_PER_MM;
        const yBaselinePt = spec.heightPt - (field.yMm * PT_PER_MM);

        // Ek güvenlik: çizilen metnin sol/sağ ucu sayfa veya kutu dışına kesinlikle taşmamalı
        const boxLeftMm = computeBoxLeftMm(field.xMm, effectiveMaxWidthMm, field.align);
        const boxRightMm = boxLeftMm + effectiveMaxWidthMm;
        const fitsBounds = (drawXMm >= boxLeftMm - 0.15)
            && (drawXMm + measuredWidthMm <= boxRightMm + 0.15)
            && (drawXMm >= 0)
            && (drawXMm + measuredWidthMm <= spec.widthMm);

        if (!fitsBounds) {
            return {
                fits: false,
                empty: false,
                overflow: true,
                shrunk,
                text,
                field,
                effectiveMaxWidthMm,
                requestedFontSizePt: desiredPt,
                minFontSizePt: minPt,
                resolvedFontSizePt,
                measuredWidthPt,
                measuredWidthMm,
                boxLeftMm,
                reason: `"${text}" adı tanımlı metin alanı sınırlarının dışına taşıyor.`,
            };
        }

        return {
            fits: true,
            empty: false,
            overflow: false,
            shrunk,
            text,
            field,
            effectiveMaxWidthMm,
            requestedFontSizePt: desiredPt,
            minFontSizePt: minPt,
            resolvedFontSizePt,
            measuredWidthPt,
            measuredWidthMm,
            anchorXMm: field.xMm,
            anchorXPt,
            drawXMm,
            drawXPt,
            yBaselineMm: field.yMm,
            yBaselinePt,
            boxLeftMm,
            boxRightMm,
            centerXMm: drawXMm + (measuredWidthMm / 2),
        };
    }

    function computeBoxLeftMm(xMm, widthMm, align) {
        if (align === 'center') return xMm - (widthMm / 2);
        if (align === 'right') return xMm - widthMm;
        return xMm;
    }

    /**
     * Şablonun (PDF veya Görsel) A4 sayfası içine en-boy oranını koruyarak yerleşimini hesaplar
     */
    function computeContainRect(srcW, srcH, dstW, dstH) {
        if (!srcW || !srcH) {
            return { x: 0, y: 0, width: dstW, height: dstH, scale: 1 };
        }
        const scale = Math.min(dstW / srcW, dstH / srcH);
        const width = srcW * scale;
        const height = srcH * scale;
        const x = (dstW - width) / 2;
        const y = (dstH - height) / 2;
        return { x, y, width, height, scale };
    }

    /**
     * Yüklenen görsel şablonun baskı çözünürlüğü (DPI) ve en-boy oranı denetimi
     */
    function inspectImageQuality(imgWidth, imgHeight, orientation) {
        const spec = getPageSpec(orientation);
        const placedMm = computeContainRect(imgWidth, imgHeight, spec.widthMm, spec.heightMm);
        const effectiveDpiX = imgWidth / (placedMm.width / MM_PER_INCH);
        const effectiveDpiY = imgHeight / (placedMm.height / MM_PER_INCH);
        const effectiveDpi = Math.round(Math.min(effectiveDpiX, effectiveDpiY));

        const srcRatio = imgWidth / imgHeight;
        const a4Ratio = spec.widthMm / spec.heightMm;
        const aspectDiff = Math.abs(srcRatio - a4Ratio) / a4Ratio;

        const isLowResolution = effectiveDpi < 295;
        const severity = effectiveDpi < 150 ? 'critical' : (isLowResolution ? 'warning' : 'ok');

        let message = `Baskıya uygun çözünürlük (${imgWidth}×${imgHeight} px, yaklaşık ${effectiveDpi} DPI).`;
        if (isLowResolution) {
            message = `Düşük çözünürlüklü görsel uyarısı: Yüklenen şablon ${imgWidth}×${imgHeight} px (baskıda yaklaşık ${effectiveDpi} DPI). 300 DPI net baskı için ${orientation === 'portrait' ? '2480×3508' : '3508×2480'} px görsel veya vektörel PDF şablon önerilir.`;
        }

        const aspectWarning = aspectDiff > 0.03
            ? `Şablonun en-boy oranı (${srcRatio.toFixed(2)}) A4 oranından (${a4Ratio.toFixed(2)}) farklı; görsel esnetilmeden en-boy oranı korunarak ortalanır.`
            : null;

        return {
            imgWidth,
            imgHeight,
            targetWidthPx: spec.widthPx,
            targetHeightPx: spec.heightPx,
            effectiveDpi,
            isLowResolution,
            severity,
            message,
            aspectWarning,
        };
    }

    /**
     * Tüm alanların (ad soyad + aktif ek alanlar) ortak yerleşim planını üretir
     */
    async function computeCertificatePlan(options) {
        const orientation = options.orientation === 'portrait' ? 'portrait' : 'landscape';
        const spec = getPageSpec(orientation);
        const layout = normalizeLayout(options.layout, orientation);
        const data = options.data || {};

        // Seçili Google Font'u (ve varsa ek alan fontunu) yükle ve Türkçe gliflerini doğrula
        const fontLoads = [
            ensureFontLoaded(layout.nameField.fontFamily, layout.nameField.fontWeight, options.fontUrls),
        ];
        for (const key of Object.keys(layout.extraFields || {})) {
            const ef = layout.extraFields[key];
            if (ef && ef.enabled) {
                fontLoads.push(ensureFontLoaded(ef.fontFamily || DEFAULT_FONT_FAMILY, ef.fontWeight, options.fontUrls));
            }
        }
        await Promise.all(fontLoads);

        const namePlacement = computeFieldPlacement(data.recipientName || '', layout.nameField, spec);
        const extraPlacements = [];

        if (layout.extraFields.certificateNo && layout.extraFields.certificateNo.enabled && data.certificateNo) {
            const ef = layout.extraFields.certificateNo;
            extraPlacements.push({
                key: 'certificateNo',
                placement: computeFieldPlacement((ef.prefix || '') + data.certificateNo, ef, spec),
            });
        }

        if (layout.extraFields.issueDate && layout.extraFields.issueDate.enabled && data.issueDate) {
            const ef = layout.extraFields.issueDate;
            extraPlacements.push({
                key: 'issueDate',
                placement: computeFieldPlacement((ef.prefix || '') + data.issueDate, ef, spec),
            });
        }

        const blockingError = !namePlacement.fits
            ? namePlacement.reason
            : (extraPlacements.find((e) => !e.placement.fits)?.placement.reason || null);

        return {
            spec,
            layout,
            namePlacement,
            extraPlacements,
            valid: blockingError === null,
            blockingError,
        };
    }

    // -------------------------------------------------------------------------
    // Şablon Yükleyiciler (PDF ArrayBuffer veya Image Element/Bytes)
    // -------------------------------------------------------------------------
    async function loadTemplateAsset(template) {
        if (!template || !template.type || template.type === 'none') {
            return { type: 'none' };
        }

        if (template.type === 'pdf') {
            let bytes;
            if (template.bytes instanceof Uint8Array) {
                bytes = template.bytes;
            } else if (template.bytes instanceof ArrayBuffer) {
                bytes = new Uint8Array(template.bytes);
            } else if (template.url) {
                const res = await fetch(resolveBaseUrl(template.url));
                if (!res.ok) throw new Error(`PDF şablonu yüklenemedi (${res.status})`);
                bytes = new Uint8Array(await res.arrayBuffer());
            } else {
                throw new Error('PDF şablon verisi eksik.');
            }
            return { type: 'pdf', bytes };
        }

        if (template.type === 'image') {
            let bytes = null;
            let mimeType = template.mimeType || '';
            let objectUrl = null;
            let srcUrl = template.url ? resolveBaseUrl(template.url) : null;

            if (template.bytes instanceof Uint8Array || template.bytes instanceof ArrayBuffer) {
                bytes = template.bytes instanceof Uint8Array ? template.bytes : new Uint8Array(template.bytes);
                mimeType = mimeType || detectImageMime(bytes);
                if (typeof Blob !== 'undefined' && typeof URL !== 'undefined') {
                    objectUrl = URL.createObjectURL(new Blob([bytes], { type: mimeType }));
                    srcUrl = objectUrl;
                }
            } else if (srcUrl) {
                const res = await fetch(srcUrl);
                if (!res.ok) throw new Error(`Görsel şablon yüklenemedi (${res.status})`);
                mimeType = mimeType || (res.headers.get('content-type') || '').split(';')[0].trim();
                bytes = new Uint8Array(await res.arrayBuffer());
                if (!mimeType) mimeType = detectImageMime(bytes);
            } else {
                throw new Error('Görsel şablon verisi eksik.');
            }

            let imageElement = template.imageElement || null;
            if (!imageElement && typeof Image !== 'undefined' && srcUrl) {
                imageElement = await loadHtmlImage(srcUrl);
                if (objectUrl) {
                    URL.revokeObjectURL(objectUrl);
                }
            }

            const width = imageElement ? (imageElement.naturalWidth || imageElement.width) : (template.width || 0);
            const height = imageElement ? (imageElement.naturalHeight || imageElement.height) : (template.height || 0);

            return {
                type: 'image',
                bytes,
                mimeType: mimeType || detectImageMime(bytes),
                imageElement,
                width,
                height,
            };
        }

        throw new Error(`Desteklenmeyen şablon türü: ${template.type}`);
    }

    function detectImageMime(bytes) {
        if (!bytes || bytes.length < 12) return 'image/png';
        if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4E && bytes[3] === 0x47) return 'image/png';
        if (bytes[0] === 0xFF && bytes[1] === 0xD8 && bytes[2] === 0xFF) return 'image/jpeg';
        if (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
            bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) return 'image/webp';
        return 'image/png';
    }

    function loadHtmlImage(src) {
        return new Promise((resolve, reject) => {
            const img = new Image();
            img.crossOrigin = 'anonymous';
            img.onload = () => resolve(img);
            img.onerror = () => reject(new Error('Görsel şablon çözümlenemedi.'));
            img.src = src;
        });
    }

    function configurePdfJsWorker() {
        if (global.pdfjsLib && global.pdfjsLib.GlobalWorkerOptions && !global.pdfjsLib.GlobalWorkerOptions.workerSrc) {
            global.pdfjsLib.GlobalWorkerOptions.workerSrc = resolveBaseUrl('assets/vendor/pdf.worker.min.js');
        }
    }

    /**
     * PDF şablonun 1. sayfasını hedef Canvas üzerine en-boy oranını koruyarak çizer
     */
    async function drawPdfTemplateToCanvas(pdfBytes, ctx, targetW, targetH) {
        if (!global.pdfjsLib) {
            throw new Error('pdf.js kütüphanesi yüklü değil.');
        }
        configurePdfJsWorker();
        const loadingTask = global.pdfjsLib.getDocument({ data: pdfBytes.slice() });
        const pdfDoc = await loadingTask.promise;
        const page = await pdfDoc.getPage(1);
        const baseViewport = page.getViewport({ scale: 1 });
        const rect = computeContainRect(baseViewport.width, baseViewport.height, targetW, targetH);

        const offscreen = document.createElement('canvas');
        offscreen.width = Math.max(1, Math.round(rect.width));
        offscreen.height = Math.max(1, Math.round(rect.height));
        const offCtx = offscreen.getContext('2d');
        offCtx.fillStyle = '#FFFFFF';
        offCtx.fillRect(0, 0, offscreen.width, offscreen.height);

        const renderViewport = page.getViewport({ scale: rect.scale });
        await page.render({ canvasContext: offCtx, viewport: renderViewport }).promise;

        ctx.drawImage(offscreen, rect.x, rect.y, rect.width, rect.height);
        await pdfDoc.destroy();
    }

    /**
     * Ad soyad alanının Canvas piksel sınırlarını ve sol/sağ tutamaç merkezlerini hesaplar
     */
    function getNameBoxMetricsPx(plan, canvasW, canvasH) {
        const scaleX = canvasW / plan.spec.widthPt;
        const scaleY = canvasH / plan.spec.heightPt;
        const np = plan.namePlacement;
        const field = plan.layout.nameField;
        const widthMm = np.effectiveMaxWidthMm || field.maxWidthMm;
        const boxLeftPx = computeBoxLeftMm(field.xMm, widthMm, field.align) * PT_PER_MM * scaleX;
        const boxWidthPx = widthMm * PT_PER_MM * scaleX;
        const baselinePx = field.yMm * PT_PER_MM * scaleY;
        const fontPx = Math.max(14, (np.resolvedFontSizePt || field.fontSizePt) * scaleY);
        const boxTopPx = baselinePx - fontPx * 0.95;
        const boxHeightPx = fontPx * 1.25;
        const boxRightPx = boxLeftPx + boxWidthPx;
        const boxBottomPx = boxTopPx + boxHeightPx;
        const handleY = boxTopPx + (boxHeightPx / 2);
        const handleRadiusPx = Math.max(6, Math.min(9, canvasW * 0.008));

        return {
            boxLeftPx,
            boxRightPx,
            boxTopPx,
            boxBottomPx,
            boxWidthPx,
            boxHeightPx,
            baselinePx,
            handleRadiusPx,
            leftHandle: { x: boxLeftPx, y: handleY },
            rightHandle: { x: boxRightPx, y: handleY },
        };
    }

    /**
     * Metin yerleşimlerini Canvas üzerine PDF ile birebir aynı koordinatlarda çizer
     */
    function drawPlacementsToCanvas(ctx, plan, canvasW, canvasH, options) {
        const scaleX = canvasW / plan.spec.widthPt;
        const scaleY = canvasH / plan.spec.heightPt;
        const showGuides = Boolean(options && options.showGuides);
        const interactive = Boolean(options && options.interactive);
        const snapCenterX = Boolean(options && options.snapCenterX);
        const showLiveCoords = Boolean(options && options.showLiveCoords);
        const activeHandle = (options && options.activeHandle) || null;

        // Yönetici önizlemesinde alan sınır rehberi, merkez mıknatıs çizgisi ve tutamaçlar
        if (showGuides) {
            const np = plan.namePlacement;
            const field = plan.layout.nameField;
            const m = getNameBoxMetricsPx(plan, canvasW, canvasH);

            ctx.save();

            // Yatay sayfa merkezine mıknatıs hizalama çizgisi
            if (snapCenterX) {
                const centerPx = canvasW / 2;
                ctx.setLineDash([6, 4]);
                ctx.lineWidth = 1.5;
                ctx.strokeStyle = 'rgba(249, 115, 22, 0.85)';
                ctx.beginPath();
                ctx.moveTo(centerPx, 0);
                ctx.lineTo(centerPx, canvasH);
                ctx.stroke();
            }

            ctx.setLineDash([Math.max(4, canvasW * 0.006), Math.max(3, canvasW * 0.004)]);
            ctx.lineWidth = Math.max(1.5, canvasW * 0.0018);
            ctx.strokeStyle = np.fits ? '#06B6D4' : '#EF4444';
            ctx.fillStyle = np.fits
                ? (showLiveCoords ? 'rgba(6, 182, 212, 0.14)' : 'rgba(6, 182, 212, 0.08)')
                : 'rgba(239, 68, 68, 0.14)';
            ctx.fillRect(m.boxLeftPx, m.boxTopPx, m.boxWidthPx, m.boxHeightPx);
            ctx.strokeRect(m.boxLeftPx, m.boxTopPx, m.boxWidthPx, m.boxHeightPx);

            // Taban çizgisi (baseline) ve hizalama çapası
            ctx.setLineDash([]);
            ctx.strokeStyle = np.fits ? 'rgba(30, 58, 138, 0.45)' : 'rgba(220, 38, 38, 0.7)';
            ctx.beginPath();
            ctx.moveTo(m.boxLeftPx, m.baselinePx);
            ctx.lineTo(m.boxRightPx, m.baselinePx);
            ctx.stroke();

            // Fareyle genişlik ayarlama tutamaçları (sol ve sağ)
            if (interactive) {
                const handles = [
                    { key: 'left', pt: m.leftHandle },
                    { key: 'right', pt: m.rightHandle },
                ];
                for (const h of handles) {
                    const isHot = activeHandle === h.key;
                    ctx.beginPath();
                    ctx.arc(h.pt.x, h.pt.y, isHot ? m.handleRadiusPx + 1.5 : m.handleRadiusPx, 0, Math.PI * 2);
                    ctx.fillStyle = isHot ? '#F97316' : '#FFFFFF';
                    ctx.fill();
                    ctx.lineWidth = 2;
                    ctx.strokeStyle = np.fits ? (isHot ? '#0F172A' : '#06B6D4') : '#EF4444';
                    ctx.stroke();
                }

                // Sürükleme/boyutlandırma sırasında canlı mm koordinat etiketi
                if (showLiveCoords) {
                    const label = `X: ${field.xMm.toFixed(1)} mm • Y: ${field.yMm.toFixed(1)} mm • Genişlik: ${field.maxWidthMm.toFixed(0)} mm`;
                    ctx.font = '600 12px GenctekNotoSans, sans-serif';
                    const tw = ctx.measureText(label).width;
                    const padX = 10;
                    const pillW = tw + padX * 2;
                    const pillH = 24;
                    let pillX = m.boxLeftPx + (m.boxWidthPx - pillW) / 2;
                    pillX = Math.max(8, Math.min(canvasW - pillW - 8, pillX));
                    let pillY = m.boxTopPx - pillH - 8;
                    if (pillY < 8) pillY = m.boxBottomPx + 8;

                    ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
                    ctx.beginPath();
                    if (typeof ctx.roundRect === 'function') {
                        ctx.roundRect(pillX, pillY, pillW, pillH, 6);
                    } else {
                        ctx.rect(pillX, pillY, pillW, pillH);
                    }
                    ctx.fill();
                    ctx.fillStyle = '#F8FAFC';
                    ctx.textAlign = 'center';
                    ctx.textBaseline = 'middle';
                    ctx.fillText(label, pillX + pillW / 2, pillY + pillH / 2);
                }
            }

            ctx.restore();
        }

        // Eğer sığmıyorsa taşan metin çizme (önizlemede yalnızca uyarı bandı göster)
        if (!plan.namePlacement.fits) {
            if (showGuides) {
                ctx.save();
                const barH = Math.max(28, canvasH * 0.045);
                ctx.fillStyle = 'rgba(220, 38, 38, 0.92)';
                ctx.fillRect(0, 0, canvasW, barH);
                ctx.fillStyle = '#FFFFFF';
                ctx.font = `700 ${Math.round(barH * 0.42)}px GenctekNotoSans, sans-serif`;
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                ctx.fillText('TAŞMA ENGELİ: Ad soyad belirlenen alana minimum puntoda sığmıyor!', canvasW / 2, barH / 2);
                ctx.restore();
            }
            return;
        }

        const allPlacements = [plan.namePlacement, ...plan.extraPlacements.map((e) => e.placement)];
        for (const p of allPlacements) {
            if (!p.fits || !p.text) continue;
            const fontSizePx = p.resolvedFontSizePt * scaleY;
            const drawXPx = p.drawXPt * scaleX;
            const baselineYPx = (p.yBaselineMm * PT_PER_MM) * scaleY;
            const fontRec = getLoadedFontRecord(p.field.fontFamily, p.field.fontWeight);
            const canvasFontDecl = fontRec
                ? `400 ${fontSizePx}px '${fontRec.cssFamily}', GenctekNotoSans, sans-serif`
                : `${p.field.fontWeight === 'bold' ? '700' : '400'} ${fontSizePx}px GenctekNotoSans, sans-serif`;

            ctx.save();
            ctx.fillStyle = p.field.color;
            ctx.font = canvasFontDecl;
            ctx.textAlign = 'left';
            ctx.textBaseline = 'alphabetic';
            ctx.fillText(p.text, drawXPx, baselineYPx);
            ctx.restore();
        }
    }

    // Önizleme arkaplan önbelleği (fare ile sürüklerken 60 FPS akıcı yeniden çizim için)
    const previewBgCache = {
        key: null,
        canvas: null,
        imageQuality: null,
    };

    function buildTemplateCacheKey(template, orientation, targetW, targetH) {
        if (!template || !template.type || template.type === 'none') {
            return `none|${orientation}|${targetW}x${targetH}`;
        }
        if (template.url) {
            return `${template.type}|url:${template.url}|${orientation}|${targetW}x${targetH}`;
        }
        if (template.bytes && template.bytes.length) {
            const b = template.bytes;
            const sig = `${b.length}:${b[0]}:${b[Math.floor(b.length / 2)]}:${b[b.length - 1]}`;
            return `${template.type}|bytes:${sig}|${orientation}|${targetW}x${targetH}`;
        }
        return null;
    }

    function clearPreviewCache() {
        previewBgCache.key = null;
        previewBgCache.canvas = null;
        previewBgCache.imageQuality = null;
    }

    /**
     * Panel ve Katılımcı Önizlemesi için Canvas Render (Tek kaynak yerleşim + Arkaplan Önbellekli!)
     */
    async function renderPreviewToCanvas(canvas, options) {
        const plan = await computeCertificatePlan(options);
        const maxPreviewWidth = options.maxPreviewWidth || 1000;
        const aspect = plan.spec.widthMm / plan.spec.heightMm;

        let targetW, targetH;
        if (plan.spec.orientation === 'landscape') {
            targetW = maxPreviewWidth;
            targetH = Math.round(maxPreviewWidth / aspect);
        } else {
            targetH = maxPreviewWidth;
            targetW = Math.round(maxPreviewWidth * aspect);
        }

        if (canvas.width !== targetW) canvas.width = targetW;
        if (canvas.height !== targetH) canvas.height = targetH;

        const cacheKey = buildTemplateCacheKey(options.template, plan.spec.orientation, targetW, targetH);
        let bgCanvas = null;
        let imageQuality = null;

        if (cacheKey && previewBgCache.key === cacheKey && previewBgCache.canvas) {
            bgCanvas = previewBgCache.canvas;
            imageQuality = previewBgCache.imageQuality;
        } else {
            const asset = await loadTemplateAsset(options.template);
            bgCanvas = document.createElement('canvas');
            bgCanvas.width = targetW;
            bgCanvas.height = targetH;
            const bgCtx = bgCanvas.getContext('2d');
            bgCtx.fillStyle = '#FFFFFF';
            bgCtx.fillRect(0, 0, targetW, targetH);

            if (asset.type === 'pdf') {
                await drawPdfTemplateToCanvas(asset.bytes, bgCtx, targetW, targetH);
            } else if (asset.type === 'image' && asset.imageElement) {
                const rect = computeContainRect(asset.width, asset.height, targetW, targetH);
                bgCtx.imageSmoothingEnabled = true;
                bgCtx.imageSmoothingQuality = 'high';
                bgCtx.drawImage(asset.imageElement, rect.x, rect.y, rect.width, rect.height);
                imageQuality = inspectImageQuality(asset.width, asset.height, plan.spec.orientation);
            } else {
                // Şablon yüklenmemişse sade A4 çalışma kağıdı sınırı göster (sahte kurumsal şablon çizmez!)
                bgCtx.save();
                bgCtx.strokeStyle = '#CBD5E1';
                bgCtx.lineWidth = 2;
                bgCtx.strokeRect(12, 12, targetW - 24, targetH - 24);
                bgCtx.fillStyle = '#94A3B8';
                bgCtx.font = `400 ${Math.round(targetW * 0.02)}px GenctekNotoSans, sans-serif`;
                bgCtx.textAlign = 'center';
                bgCtx.textBaseline = 'middle';
                bgCtx.fillText('Şablon dosyası (PDF veya PNG/JPG) henüz yüklenmedi', targetW / 2, targetH * 0.2);
                bgCtx.restore();
            }

            if (cacheKey) {
                previewBgCache.key = cacheKey;
                previewBgCache.canvas = bgCanvas;
                previewBgCache.imageQuality = imageQuality;
            }
        }

        const ctx = canvas.getContext('2d');
        ctx.clearRect(0, 0, targetW, targetH);
        ctx.drawImage(bgCanvas, 0, 0);

        drawPlacementsToCanvas(ctx, plan, targetW, targetH, {
            showGuides: Boolean(options.showGuides),
            interactive: Boolean(options.interactive),
            snapCenterX: Boolean(options.snapCenterX),
            showLiveCoords: Boolean(options.showLiveCoords),
            activeHandle: options.activeHandle || null,
        });

        return {
            plan,
            imageQuality,
            canvasWidth: targetW,
            canvasHeight: targetH,
            nameBoxPx: getNameBoxMetricsPx(plan, targetW, targetH),
        };
    }

    // -------------------------------------------------------------------------
    // PNG 300 DPI pHYs Chunk Enjeksiyonu (11811 px/m -> 300 DPI)
    // -------------------------------------------------------------------------
    const CRC_TABLE = (() => {
        const table = new Uint32Array(256);
        for (let n = 0; n < 256; n++) {
            let c = n;
            for (let k = 0; k < 8; k++) {
                c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
            }
            table[n] = c >>> 0;
        }
        return table;
    })();

    function crc32(bytes) {
        let c = 0xFFFFFFFF;
        for (let i = 0; i < bytes.length; i++) {
            c = CRC_TABLE[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
        }
        return (c ^ 0xFFFFFFFF) >>> 0;
    }

    function createPhysChunk(ppmX, ppmY) {
        const chunk = new Uint8Array(4 + 4 + 9 + 4);
        const view = new DataView(chunk.buffer);
        view.setUint32(0, 9, false); // payload length = 9
        chunk[4] = 0x70; // 'p'
        chunk[5] = 0x48; // 'H'
        chunk[6] = 0x59; // 'Y'
        chunk[7] = 0x73; // 's'
        view.setUint32(8, ppmX, false);
        view.setUint32(12, ppmY, false);
        chunk[16] = 1; // unit = meter
        const crc = crc32(chunk.subarray(4, 17));
        view.setUint32(17, crc, false);
        return chunk;
    }

    /**
     * PNG bayt dizisine 300 DPI (11811 px/m) pHYs metaverisini yazar.
     */
    function injectPng300Dpi(pngBytes) {
        const src = pngBytes instanceof Uint8Array ? pngBytes : new Uint8Array(pngBytes);
        // PNG imza kontrolü
        if (src.length < 33 || src[0] !== 0x89 || src[1] !== 0x50 || src[2] !== 0x4E || src[3] !== 0x47) {
            throw new Error('Geçersiz PNG verisi.');
        }

        const view = new DataView(src.buffer, src.byteOffset, src.byteLength);
        const chunks = [];
        chunks.push(src.subarray(0, 8)); // 8-byte PNG signature

        let offset = 8;
        let physInserted = false;
        const physChunk = createPhysChunk(PNG_PPM_300DPI, PNG_PPM_300DPI);

        while (offset + 12 <= src.length) {
            const length = view.getUint32(offset, false);
            const chunkEnd = offset + 12 + length;
            if (chunkEnd > src.length) break;

            const type = String.fromCharCode(src[offset + 4], src[offset + 5], src[offset + 6], src[offset + 7]);

            if (type === 'pHYs') {
                // Mevcut pHYs chunk'ını atla (300 DPI ile değiştirilecek)
                offset = chunkEnd;
                continue;
            }

            chunks.push(src.subarray(offset, chunkEnd));
            if (type === 'IHDR' && !physInserted) {
                chunks.push(physChunk);
                physInserted = true;
            }

            offset = chunkEnd;
            if (type === 'IEND') break;
        }

        const totalLength = chunks.reduce((sum, part) => sum + part.length, 0);
        const out = new Uint8Array(totalLength);
        let pos = 0;
        for (const part of chunks) {
            out.set(part, pos);
            pos += part.length;
        }
        return out;
    }

    // -------------------------------------------------------------------------
    // 300 DPI PNG Üretimi (Dikey: 2480×3508 px, Yatay: 3508×2480 px + pHYs 300 DPI)
    // -------------------------------------------------------------------------
    async function generatePngBytes(options) {
        const plan = await computeCertificatePlan(options);
        if (!plan.valid) {
            throw new CertificateOverflowError(plan.blockingError, plan);
        }

        const asset = await loadTemplateAsset(options.template);
        const targetW = plan.spec.widthPx;
        const targetH = plan.spec.heightPx;

        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, targetW, targetH);

        let imageQuality = null;

        if (asset.type === 'pdf') {
            await drawPdfTemplateToCanvas(asset.bytes, ctx, targetW, targetH);
        } else if (asset.type === 'image' && asset.imageElement) {
            const rect = computeContainRect(asset.width, asset.height, targetW, targetH);
            ctx.imageSmoothingEnabled = true;
            ctx.imageSmoothingQuality = 'high';
            ctx.drawImage(asset.imageElement, rect.x, rect.y, rect.width, rect.height);
            imageQuality = inspectImageQuality(asset.width, asset.height, plan.spec.orientation);
        }

        drawPlacementsToCanvas(ctx, plan, targetW, targetH, { showGuides: false });

        const rawPngBytes = await new Promise((resolve, reject) => {
            canvas.toBlob(async (blob) => {
                if (!blob) {
                    reject(new Error('PNG çıktısı oluşturulamadı.'));
                    return;
                }
                resolve(new Uint8Array(await blob.arrayBuffer()));
            }, 'image/png');
        });

        const pngWith300Dpi = injectPng300Dpi(rawPngBytes);

        return {
            bytes: pngWith300Dpi,
            widthPx: targetW,
            heightPx: targetH,
            dpi: 300,
            plan,
            imageQuality,
        };
    }

    // -------------------------------------------------------------------------
    // Tek Sayfa A4 Vektör PDF Üretimi (Özgün PDF İçeriğini Korur + Türkçe TTF Gömer)
    // -------------------------------------------------------------------------
    async function generatePdfBytes(options) {
        if (!global.PDFLib || !global.fontkit) {
            throw new Error('pdf-lib veya fontkit kütüphanesi yüklü değil.');
        }

        const plan = await computeCertificatePlan(options);
        if (!plan.valid) {
            throw new CertificateOverflowError(plan.blockingError, plan);
        }

        const asset = await loadTemplateAsset(options.template);
        const { PDFDocument, rgb } = global.PDFLib;
        const outDoc = await PDFDocument.create();
        outDoc.registerFontkit(global.fontkit);

        outDoc.setTitle(`${options.data?.recipientName || 'Sertifika'} - GençTek Sertifika`);
        outDoc.setAuthor('T.C. Millî Eğitim Bakanlığı - GençTek Projesi');
        outDoc.setCreator('GençTek Sertifika Otomasyonu');

        // Kesin tek sayfa A4 (Dikey: 210×297 mm, Yatay: 297×210 mm)
        const page = outDoc.addPage([plan.spec.widthPt, plan.spec.heightPt]);

        let imageQuality = null;

        if (asset.type === 'pdf') {
            // Özgün PDF sayfasının vektör içeriğini bozmadan göm (Form XObject)
            const srcDoc = await PDFDocument.load(asset.bytes);
            if (srcDoc.getPageCount() < 1) {
                throw new Error('Yüklenen PDF şablonu boş.');
            }
            const [embeddedPage] = await outDoc.embedPdf(srcDoc, [0]);
            const rect = computeContainRect(embeddedPage.width, embeddedPage.height, plan.spec.widthPt, plan.spec.heightPt);
            page.drawPage(embeddedPage, {
                x: rect.x,
                y: rect.y,
                width: rect.width,
                height: rect.height,
            });
        } else if (asset.type === 'image') {
            let embeddedImg;
            if (asset.mimeType === 'image/jpeg') {
                embeddedImg = await outDoc.embedJpg(asset.bytes);
            } else if (asset.mimeType === 'image/png') {
                embeddedImg = await outDoc.embedPng(asset.bytes);
            } else {
                // WebP vb. için kayıpsız PNG'ye dönüştürerek göm
                const converted = await imageElementToPngBytes(asset.imageElement);
                embeddedImg = await outDoc.embedPng(converted);
            }

            const imgW = embeddedImg.width;
            const imgH = embeddedImg.height;
            const rect = computeContainRect(imgW, imgH, plan.spec.widthPt, plan.spec.heightPt);
            page.drawImage(embeddedImg, {
                x: rect.x,
                y: rect.y,
                width: rect.width,
                height: rect.height,
            });
            imageQuality = inspectImageQuality(imgW, imgH, plan.spec.orientation);
        }

        // Seçili Türkçe Google Font TrueType dosyalarını yalnızca kullanılan aile/ağırlık için PDF'ye göm
        const allPlacements = [plan.namePlacement, ...plan.extraPlacements.map((e) => e.placement)]
            .filter((p) => p.fits && p.text);
        const embeddedFonts = {};

        for (const p of allPlacements) {
            const fam = normalizeFontFamilyName(p.field.fontFamily);
            const weight = p.field.fontWeight === 'normal' ? 'normal' : 'bold';
            const fKey = `${fam.toLowerCase()}|${weight}`;
            if (!embeddedFonts[fKey]) {
                const fontRec = await ensureFontLoaded(fam, weight, options.fontUrls);
                embeddedFonts[fKey] = await outDoc.embedFont(fontRec.bytes, { subset: true });
            }
            const font = embeddedFonts[fKey];
            const { r, g, b } = hexToRgb01(p.field.color);

            // Vektör metin çizimi (Canvas ile birebir aynı drawXPt ve yBaselinePt!)
            page.drawText(p.text, {
                x: p.drawXPt,
                y: p.yBaselinePt,
                size: p.resolvedFontSizePt,
                font,
                color: rgb(r, g, b),
            });
        }

        const pdfBytes = await outDoc.save();
        return {
            bytes: pdfBytes,
            pageCount: outDoc.getPageCount(),
            widthMm: plan.spec.widthMm,
            heightMm: plan.spec.heightMm,
            widthPt: plan.spec.widthPt,
            heightPt: plan.spec.heightPt,
            plan,
            imageQuality,
        };
    }

    async function imageElementToPngBytes(img) {
        const c = document.createElement('canvas');
        c.width = img.naturalWidth || img.width;
        c.height = img.naturalHeight || img.height;
        const ctx = c.getContext('2d');
        ctx.drawImage(img, 0, 0);
        return new Promise((resolve, reject) => {
            c.toBlob(async (blob) => {
                if (!blob) return reject(new Error('Görsel PNG dönüştürme hatası.'));
                resolve(new Uint8Array(await blob.arrayBuffer()));
            }, 'image/png');
        });
    }

    /**
     * Yüklenen onaylı logodan geçici tema paleti önerisi türetir (Canvas piksel analizi)
     */
    async function extractPaletteFromLogoImage(imageElement) {
        const c = document.createElement('canvas');
        const size = 96;
        c.width = size;
        c.height = size;
        const ctx = c.getContext('2d');
        ctx.drawImage(imageElement, 0, 0, size, size);
        const { data } = ctx.getImageData(0, 0, size, size);

        const buckets = new Map();
        for (let i = 0; i < data.length; i += 4) {
            const a = data[i + 3];
            if (a < 180) continue;
            const r = data[i], g = data[i + 1], b = data[i + 2];
            const max = Math.max(r, g, b), min = Math.min(r, g, b);
            const lum = (0.299 * r + 0.587 * g + 0.114 * b);
            if (lum > 240) continue; // Saf beyazı atla
            const qr = Math.round(r / 24) * 24;
            const qg = Math.round(g / 24) * 24;
            const qb = Math.round(b / 24) * 24;
            const key = `${qr},${qg},${qb}`;
            const cur = buckets.get(key) || { count: 0, r: 0, g: 0, b: 0, sat: 0, lum: 0 };
            cur.count++;
            cur.r += r; cur.g += g; cur.b += b;
            cur.sat += (max === 0 ? 0 : (max - min) / max);
            cur.lum += lum;
            buckets.set(key, cur);
        }

        const ranked = Array.from(buckets.values())
            .filter((b) => b.count >= 8)
            .map((b) => ({
                r: Math.round(b.r / b.count),
                g: Math.round(b.g / b.count),
                b: Math.round(b.b / b.count),
                sat: b.sat / b.count,
                lum: b.lum / b.count,
                count: b.count,
            }))
            .sort((a, b) => b.count - a.count);

        const darks = ranked.filter((c) => c.lum < 115).sort((a, b) => a.lum - b.lum);
        const accents = ranked.filter((c) => c.sat > 0.35 && c.lum >= 60 && c.lum <= 210).sort((a, b) => b.sat * Math.sqrt(b.count) - a.sat * Math.sqrt(a.count));

        return {
            theme_primary: darks[0] ? rgbToHex(darks[0].r, darks[0].g, darks[0].b) : '#0F172A',
            theme_secondary: darks[1] ? rgbToHex(darks[1].r, darks[1].g, darks[1].b) : (accents[0] ? rgbToHex(accents[0].r, accents[0].g, accents[0].b) : '#1E3A8A'),
            theme_accent_cyan: accents[0] ? rgbToHex(accents[0].r, accents[0].g, accents[0].b) : '#06B6D4',
            theme_accent_orange: accents[1] ? rgbToHex(accents[1].r, accents[1].g, accents[1].b) : '#F97316',
            theme_background: '#F8FAFC',
        };
    }

    function downloadBytes(bytes, filename, mimeType) {
        const blob = new Blob([bytes], { type: mimeType });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1500);
    }

    function sanitizeFilename(name) {
        return String(name || 'sertifika')
            .normalize('NFC')
            .replace(/[\\/:*?"<>|]+/g, '')
            .trim()
            .replace(/\s+/g, '_') || 'sertifika';
    }

    function clampNumber(val, min, max, fallback) {
        const num = Number(val);
        if (!Number.isFinite(num)) return fallback;
        return Math.min(max, Math.max(min, num));
    }

    function sanitizeHex(hex, fallback) {
        return (typeof hex === 'string' && /^#[0-9A-Fa-f]{6}$/.test(hex.trim()))
            ? hex.trim().toUpperCase()
            : fallback;
    }

    function hexToRgb01(hex) {
        const clean = sanitizeHex(hex, '#0F172A').slice(1);
        return {
            r: parseInt(clean.slice(0, 2), 16) / 255,
            g: parseInt(clean.slice(2, 4), 16) / 255,
            b: parseInt(clean.slice(4, 6), 16) / 255,
        };
    }

    function rgbToHex(r, g, b) {
        return '#' + [r, g, b].map((v) => Math.max(0, Math.min(255, v)).toString(16).padStart(2, '0')).join('').toUpperCase();
    }

    global.GenctekCertificateEngine = {
        A4_SPECS,
        PT_PER_MM,
        PNG_PPM_300DPI,
        CertificateOverflowError,
        getFontCatalog,
        ensureFontLoaded,
        loadFonts,
        getPageSpec,
        normalizeLayout,
        computeFieldPlacement,
        computeCertificatePlan,
        computeContainRect,
        inspectImageQuality,
        renderPreviewToCanvas,
        getNameBoxMetricsPx,
        clearPreviewCache,
        generatePdfBytes,
        generatePngBytes,
        injectPng300Dpi,
        extractPaletteFromLogoImage,
        downloadBytes,
        sanitizeFilename,
    };
})(typeof window !== 'undefined' ? window : globalThis);
