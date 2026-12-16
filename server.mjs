/**
 * T.C. Millî Eğitim Bakanlığı - GençTek Sertifika Otomasyonu
 * Yerel Çalıştırma Sunucusu (Node.js 24+ yerleşik node:sqlite — sıfır harici bağımlılık)
 * GençTek Portal Tasarım Sistemi (#C4161C / #414042 / #FFFFFF, Archivo + Source Sans 3)
 * + Etkinlik Bazlı QR/Erişim Kodu + Sertifika Raporlama (IP, Tarayıcı, Konum, Tarih-Saat, CSV)
 */

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import vm from 'node:vm';
import zlib from 'node:zlib';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = __dirname;
const PORT = Number(process.env.PORT || 8080);
const HOST = process.env.HOST || '127.0.0.1';
const APP_URL = `http://${HOST}:${PORT}`;
const APP_SECRET = process.env.APP_SECRET_KEY || 'genctek_local_dev_secret_key_change_in_prod_2026';

const DB_PATH = path.join(ROOT, 'database', 'genctek_sertifika.sqlite');
const SCHEMA_PATH = path.join(ROOT, 'database', 'schema_sqlite.sql');
const TEMPLATE_STORAGE_DIR = path.join(ROOT, 'storage', 'templates');
const BRANDING_UPLOAD_DIR = path.join(ROOT, 'uploads', 'branding');
const PROFANITY_RULES_PATH = path.join(ROOT, 'assets', 'data', 'profanity_rules.json');

function trLowerProfanity(text) {
    return String(text || '')
        .replace(/İ/g, 'i').replace(/I/g, 'ı').replace(/Ş/g, 'ş').replace(/Ğ/g, 'ğ')
        .replace(/Ü/g, 'ü').replace(/Ö/g, 'ö').replace(/Ç/g, 'ç').toLowerCase();
}

const PROFANITY_RULES = (() => {
    try {
        const raw = JSON.parse(fs.readFileSync(PROFANITY_RULES_PATH, 'utf8'));
        return {
            errorMessage: raw.error_message || 'Sertifika ad soyad alanında uygunsuz, küfür veya argo ifadeler kullanılamaz.',
            exactSet: new Set((raw.exact_words || []).map((w) => trLowerProfanity(String(w).trim())).filter(Boolean)),
            prefixes: (raw.word_prefixes || []).map((p) => trLowerProfanity(String(p).trim())).filter(Boolean),
            contains: (raw.contains_substrings || []).map((s) => trLowerProfanity(String(s).trim())).filter(Boolean),
            phrases: (raw.phrases || []).map((ph) => trLowerProfanity(String(ph)).replace(/\s+/g, ' ').trim()).filter(Boolean),
        };
    } catch (_) {
        return { errorMessage: 'Uygunsuz ifade kullanılamaz.', exactSet: new Set(), prefixes: [], contains: [], phrases: [] };
    }
})();

function checkRecipientProfanity(name) {
    const lower = trLowerProfanity(name);
    const spaced = lower.replace(/[^\p{L}]+/gu, ' ').trim();
    if (!spaced) return null;
    const collapsedPhrase = spaced.replace(/(\p{L})\1{2,}/gu, '$1');
    for (const phrase of PROFANITY_RULES.phrases) {
        const esc = phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const re = new RegExp(`(?:^|\\s)${esc}(?:$|\\s)`, 'u');
        if (re.test(spaced) || re.test(collapsedPhrase)) return PROFANITY_RULES.errorMessage;
    }
    const tokens = spaced.split(/\s+/).filter(Boolean);
    const candidates = [...tokens];
    let run = '';
    for (const tok of tokens) {
        if ([...tok].length === 1) run += tok;
        else { if ([...run].length >= 2) candidates.push(run); run = ''; }
    }
    if ([...run].length >= 2) candidates.push(run);
    for (const tok of candidates) {
        const forms = new Set([tok, tok.replace(/(\p{L})\1{2,}/gu, '$1'), tok.replace(/(\p{L})\1+/gu, '$1')]);
        for (const form of forms) {
            if (PROFANITY_RULES.exactSet.has(form)) return PROFANITY_RULES.errorMessage;
            for (const p of PROFANITY_RULES.prefixes) if (form.startsWith(p)) return PROFANITY_RULES.errorMessage;
            for (const s of PROFANITY_RULES.contains) if (form.includes(s)) return PROFANITY_RULES.errorMessage;
        }
    }
    return null;
}

const LOGIN_MAX_ATTEMPTS = 5;
const LOGIN_WINDOW_SEC = 900;
const GENERATE_MAX_REQ = 15;
const GENERATE_WINDOW_SEC = 600;
const TOKEN_TTL_SEC = 900;

fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
fs.mkdirSync(TEMPLATE_STORAGE_DIR, { recursive: true });
fs.mkdirSync(BRANDING_UPLOAD_DIR, { recursive: true });

// -----------------------------------------------------------------------------
// 1. SQLite Başlatma, Otomatik Sütun Yükseltme & Tema Güncelleme
// -----------------------------------------------------------------------------
const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA foreign_keys = ON;');
db.exec('PRAGMA journal_mode = WAL;');
db.exec(fs.readFileSync(SCHEMA_PATH, 'utf8'));

function upgradeExistingSqlite() {
    const evCols = new Set(db.prepare('PRAGMA table_info(events)').all().map((c) => c.name));
    if (!evCols.has('access_code')) db.exec('ALTER TABLE events ADD COLUMN access_code TEXT DEFAULT NULL');
    if (!evCols.has('publish_start_at')) db.exec('ALTER TABLE events ADD COLUMN publish_start_at TEXT DEFAULT NULL');
    if (!evCols.has('publish_end_at')) db.exec('ALTER TABLE events ADD COLUMN publish_end_at TEXT DEFAULT NULL');

    const genCols = new Set(db.prepare('PRAGMA table_info(certificate_generations)').all().map((c) => c.name));
    const additions = [
        ['client_ip', 'TEXT DEFAULT NULL'],
        ['user_agent', 'TEXT DEFAULT NULL'],
        ['browser_name', 'TEXT DEFAULT NULL'],
        ['os_name', 'TEXT DEFAULT NULL'],
        ['device_type', 'TEXT DEFAULT NULL'],
        ['client_timezone', 'TEXT DEFAULT NULL'],
        ['client_language', 'TEXT DEFAULT NULL'],
        ['geo_city', 'TEXT DEFAULT NULL'],
        ['geo_region', 'TEXT DEFAULT NULL'],
        ['geo_country', 'TEXT DEFAULT NULL'],
        ['geo_lat', 'REAL DEFAULT NULL'],
        ['geo_lon', 'REAL DEFAULT NULL'],
        ['location_source', 'TEXT DEFAULT NULL'],
        ['location_summary', 'TEXT DEFAULT NULL'],
    ];
    for (const [col, def] of additions) {
        if (!genCols.has(col)) {
            db.exec(`ALTER TABLE certificate_generations ADD COLUMN ${col} ${def}`);
        }
    }

    // Varsayılan tema hâlâ eski lacivertteyse resmi GençTek Portal (#C4161C) paletine yükselt
    const primary = db.prepare("SELECT setting_value FROM settings WHERE setting_key='theme_primary'").get();
    const source = db.prepare("SELECT setting_value FROM settings WHERE setting_key='theme_palette_source'").get();
    if (primary && primary.setting_value === '#0F172A' && (!source || source.setting_value === 'provided')) {
        const upd = db.prepare('UPDATE settings SET setting_value=? WHERE setting_key=?');
        upd.run('#C4161C', 'theme_primary');
        upd.run('#414042', 'theme_secondary');
        upd.run('#A81318', 'theme_accent_cyan');
        upd.run('#E35056', 'theme_accent_orange');
        upd.run('#FFFFFF', 'theme_background');
    }
}
upgradeExistingSqlite();

function hashPassword(plain) {
    const salt = crypto.randomBytes(16).toString('hex');
    const derived = crypto.scryptSync(plain, salt, 64).toString('hex');
    return `scrypt$${salt}$${derived}`;
}

function verifyPassword(plain, stored) {
    if (!stored || !stored.startsWith('scrypt$')) return false;
    const [, salt, hex] = stored.split('$');
    const derived = crypto.scryptSync(plain, salt, 64);
    const expected = Buffer.from(hex, 'hex');
    return derived.length === expected.length && crypto.timingSafeEqual(derived, expected);
}

async function seedLocalDemoData() {
    const adminCount = db.prepare('SELECT COUNT(*) AS c FROM admins').get().c;
    if (adminCount === 0) {
        db.prepare(
            'INSERT INTO admins (username, email, full_name, password_hash, role, is_active) VALUES (?, ?, ?, ?, ?, 1)'
        ).run('admin', 'admin@genctek.meb.gov.tr', 'GençTek Sistem Yöneticisi', hashPassword('Genctek2026!Strong'), 'superadmin');
    }

    const tpl1 = db.prepare('SELECT * FROM certificate_templates WHERE id = 1').get();
    const tpl2 = db.prepare('SELECT * FROM certificate_templates WHERE id = 2').get();

    if ((tpl1 && !tpl1.storage_filename) || (tpl2 && !tpl2.storage_filename)) {
        globalThis.window = globalThis;
        globalThis.self = globalThis;
        vm.runInThisContext(fs.readFileSync(path.join(ROOT, 'assets/vendor/pdf-lib.min.js'), 'utf8'));
        vm.runInThisContext(fs.readFileSync(path.join(ROOT, 'assets/vendor/fontkit.umd.min.js'), 'utf8'));
        const { PDFDocument, rgb } = globalThis.PDFLib;
        const PT = 72 / 25.4;
        const notoReg = fs.readFileSync(path.join(ROOT, 'assets/fonts/NotoSans-Regular.ttf'));
        const notoBold = fs.readFileSync(path.join(ROOT, 'assets/fonts/NotoSans-Bold.ttf'));

        async function buildSamplePdf(wMm, hMm, heading, subtitle) {
            const doc = await PDFDocument.create();
            doc.registerFontkit(globalThis.fontkit);
            const fReg = await doc.embedFont(notoReg, { subset: true });
            const fBold = await doc.embedFont(notoBold, { subset: true });
            const w = wMm * PT;
            const h = hMm * PT;
            const page = doc.addPage([w, h]);

            const brandRed = rgb(196 / 255, 22 / 255, 28 / 255);
            const charcoal = rgb(65 / 255, 64 / 255, 66 / 255);
            const muted = rgb(110 / 255, 111 / 255, 113 / 255);

            page.drawRectangle({ x: 10 * PT, y: 10 * PT, width: w - 20 * PT, height: h - 20 * PT, borderColor: brandRed, borderWidth: 2.5 });
            page.drawRectangle({ x: 14 * PT, y: 14 * PT, width: w - 28 * PT, height: h - 28 * PT, borderColor: charcoal, borderWidth: 0.7 });
            page.drawRectangle({ x: 14 * PT, y: h - 18 * PT, width: (w - 28 * PT), height: 4 * PT, color: brandRed });

            const drawCentered = (text, yFromTopMm, size, font, color) => {
                const tw = font.widthOfTextAtSize(text, size);
                page.drawText(text, { x: (w - tw) / 2, y: h - yFromTopMm * PT, size, font, color });
            };

            const isPortrait = hMm > wMm;
            drawCentered('T.C. MİLLÎ EĞİTİM BAKANLIĞI', isPortrait ? 38 : 32, 13, fBold, charcoal);
            drawCentered('GENÇTEK PROJESİ', isPortrait ? 47 : 40, 11, fBold, brandRed);
            drawCentered(heading, isPortrait ? 74 : 62, isPortrait ? 26 : 28, fBold, charcoal);
            drawCentered('Sayın', isPortrait ? 115 : 83, 12, fReg, muted);

            const lineY = isPortrait ? 152 : 109;
            const lineW = isPortrait ? 140 * PT : 190 * PT;
            page.drawLine({
                start: { x: (w - lineW) / 2, y: h - lineY * PT },
                end: { x: (w + lineW) / 2, y: h - lineY * PT },
                thickness: 0.8,
                color: brandRed,
            });

            drawCentered(subtitle, isPortrait ? 174 : 130, 12.5, fReg, muted);
            drawCentered('programını başarıyla tamamlayarak bu katılım belgesini almaya hak kazanmıştır.', isPortrait ? 184 : 139, 11.5, fReg, muted);

            const filename = `${crypto.randomBytes(24).toString('hex')}.pdf`;
            const bytes = await doc.save();
            fs.writeFileSync(path.join(TEMPLATE_STORAGE_DIR, filename), Buffer.from(bytes));
            return { filename, size: bytes.length };
        }

        if (tpl1 && !tpl1.storage_filename) {
            const f1 = await buildSamplePdf(297, 210, 'KATILIM SERTİFİKASI', 'GençTek 2026 Yapay Zekâ ve Teknoloji Atölyesi');
            db.prepare("UPDATE certificate_templates SET file_type='pdf', storage_filename=?, file_mime='application/pdf', file_size_bytes=?, pdf_page_count=1 WHERE id=1")
                .run(f1.filename, f1.size);
        }
        if (tpl2 && !tpl2.storage_filename) {
            const f2 = await buildSamplePdf(210, 297, 'BAŞARI SERTİFİKASI', 'GençTek 2026 Bilişim Liderleri Programı');
            db.prepare("UPDATE certificate_templates SET file_type='pdf', storage_filename=?, file_mime='application/pdf', file_size_bytes=?, pdf_page_count=1 WHERE id=2")
                .run(f2.filename, f2.size);
        }
    }

    const evCount = db.prepare('SELECT COUNT(*) AS c FROM events').get().c;
    if (evCount === 0) {
        db.prepare("INSERT INTO events (template_id, code, title, category, issue_date, status, published_at) VALUES (1, 'GT-2026-YATAY', 'GençTek 2026 Yapay Zekâ ve Teknoloji Atölyesi (Yatay A4)', 'Teknoloji Atölyesi', '2026-12-16', 'published', datetime('now','localtime'))").run();
        db.prepare("INSERT INTO events (template_id, code, title, category, issue_date, access_code, status, published_at) VALUES (2, 'GT-2026-DIKEY', 'GençTek 2026 Bilişim Liderleri Programı (Dikey A4)', 'Eğitim Programı', '2026-12-16', 'GT2026', 'published', datetime('now','localtime'))").run();
        db.prepare("INSERT INTO events (template_id, code, title, category, issue_date, status) VALUES (1, 'GT-2026-TASLAK', 'GençTek Taslak Etkinlik (Kapalı)', 'Eğitim', '2026-12-16', 'draft')").run();
        db.prepare("INSERT INTO events (template_id, code, title, category, issue_date, status, archived_at) VALUES (1, 'GT-2026-ARSIV', 'GençTek 2025 Arşivlenmiş Program', 'Eğitim', '2025-06-15', 'archived', datetime('now','localtime'))").run();
    }
}

// -----------------------------------------------------------------------------
// 2. İstemci Bilgisi (IP, Tarayıcı, İşletim Sistemi, Konum) & Güvenlik Yardımcıları
// -----------------------------------------------------------------------------
function normalizeScheduleDatetime(raw) {
    const s = String(raw || '').trim();
    if (!s) return null;
    const norm = s.replace('T', ' ');
    const m = norm.match(/^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})(?::(\d{2}))?$/);
    if (!m) return false;
    const out = `${m[1]}-${m[2]}-${m[3]} ${m[4]}:${m[5]}:${m[6] || '00'}`;
    const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6] || 0));
    if (Number.isNaN(d.getTime())) return false;
    return out;
}

function parseLocalDatetimeMs(sqlDt) {
    if (!sqlDt) return null;
    const m = String(sqlDt).trim().match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/);
    if (!m) return null;
    return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6] || 0)).getTime();
}

function formatTrDt(sqlDt) {
    const m = String(sqlDt || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/);
    return m ? `${m[3]}.${m[2]}.${m[1]} ${m[4]}:${m[5]}` : String(sqlDt || '');
}

function evaluateEventPublication(row, nowMs = Date.now()) {
    const status = String(row.status || row.event_status || 'draft');
    if (status === 'draft') {
        return { is_live: false, effective_status: 'draft', http_status: 403, message: 'Bu sertifika henüz taslak aşamasındadır ve üretime açık değildir.' };
    }
    if (status === 'archived') {
        return { is_live: false, effective_status: 'archived', http_status: 410, message: 'Bu sertifika arşivlenmiştir; yeni üretim veya indirme yapılamaz.' };
    }
    const startMs = parseLocalDatetimeMs(row.publish_start_at);
    const endMs = parseLocalDatetimeMs(row.publish_end_at);
    if (startMs !== null && nowMs < startMs) {
        return { is_live: false, effective_status: 'scheduled', http_status: 403, message: `Bu sertifika henüz yayına girmedi. Yayına başlama: ${formatTrDt(row.publish_start_at)}` };
    }
    if (endMs !== null && nowMs > endMs) {
        return { is_live: false, effective_status: 'expired', http_status: 410, message: `Bu sertifikanın yayın süresi doldu ve yayından kalktı (Bitiş: ${formatTrDt(row.publish_end_at)}).` };
    }
    return { is_live: true, effective_status: 'live', http_status: 200, message: 'Yayında' };
}

function parseUserAgent(ua) {
    let browser = 'Bilinmiyor';
    let m;
    if ((m = ua.match(/Edg\/([\d.]+)/i))) browser = `Edge ${m[1].split('.')[0]}`;
    else if ((m = ua.match(/OPR\/([\d.]+)/i))) browser = `Opera ${m[1].split('.')[0]}`;
    else if ((m = ua.match(/Chrome\/([\d.]+)/i)) && !/Chromium/i.test(ua)) browser = `Chrome ${m[1].split('.')[0]}`;
    else if ((m = ua.match(/Firefox\/([\d.]+)/i))) browser = `Firefox ${m[1].split('.')[0]}`;
    else if ((m = ua.match(/Version\/([\d.]+).*Safari/i))) browser = `Safari ${m[1].split('.')[0]}`;

    let os = 'Bilinmiyor';
    if (/Windows NT/i.test(ua)) os = 'Windows';
    else if (/iPhone|iPad|iPod/i.test(ua)) os = 'iOS';
    else if (/Android/i.test(ua)) os = 'Android';
    else if (/Mac OS X|Macintosh/i.test(ua)) os = 'macOS';
    else if (/Linux/i.test(ua)) os = 'Linux';

    let device = 'Masaüstü';
    if (/iPad|Tablet/i.test(ua)) device = 'Tablet';
    else if (/Mobile|iPhone|Android/i.test(ua)) device = 'Mobil';

    return { browser, os, device };
}

function collectClientMeta(req, body) {
    const ip = String(req.socket.remoteAddress || '127.0.0.1').replace(/^::ffff:/, '');
    const ua = String(req.headers['user-agent'] || '').slice(0, 500);
    const { browser, os, device } = parseUserAgent(ua);
    const tz = String(body.client_timezone || '').trim().slice(0, 80) || null;
    let lang = String(body.client_language || req.headers['accept-language'] || '').trim().slice(0, 40);
    if (lang.includes(',')) lang = lang.split(',')[0].trim();

    let lat = null, lon = null;
    if (body.geo_lat !== undefined && body.geo_lon !== undefined && Number.isFinite(Number(body.geo_lat)) && Number.isFinite(Number(body.geo_lon))) {
        const clat = Number(body.geo_lat), clon = Number(body.geo_lon);
        if (clat >= -90 && clat <= 90 && clon >= -180 && clon <= 180) {
            lat = Number(clat.toFixed(5));
            lon = Number(clon.toFixed(5));
        }
    }

    const city = String(req.headers['cf-ipcity'] || req.headers['x-geo-city'] || '').trim() || null;
    const region = String(req.headers['cf-region'] || req.headers['x-geo-region'] || '').trim() || null;
    const country = String(req.headers['cf-ipcountry'] || req.headers['x-geo-country'] || '').trim() || null;

    let source = 'local';
    if (lat !== null && lon !== null) source = city ? 'header+gps' : 'gps';
    else if (city || country) source = 'header';
    else if (tz) source = 'timezone';

    const geoText = [city, region !== city ? region : null, country].filter(Boolean).join(', ');
    let summary = 'Yerel Ağ';
    if (geoText && lat !== null) summary = `${geoText} (GPS: ${lat}, ${lon})`;
    else if (geoText) summary = geoText;
    else if (lat !== null) summary = `GPS: ${lat}, ${lon}${tz ? ` (${tz})` : ''}`;
    else if (tz) summary = `Yerel Ağ • ${tz}`;

    return {
        client_ip: ip,
        user_agent: ua,
        browser_name: browser,
        os_name: os,
        device_type: device,
        client_timezone: tz,
        client_language: lang || null,
        geo_city: city,
        geo_region: region,
        geo_country: country,
        geo_lat: lat,
        geo_lon: lon,
        location_source: source,
        location_summary: summary,
    };
}

const sessions = new Map();
function parseCookies(req) {
    const out = {};
    for (const part of (req.headers.cookie || '').split(';')) {
        const idx = part.indexOf('=');
        if (idx > 0) out[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
    }
    return out;
}

function getSession(req, res) {
    const cookies = parseCookies(req);
    let sid = cookies.GENCTEK_SESSID;
    if (!sid || !sessions.has(sid)) {
        sid = crypto.randomBytes(24).toString('hex');
        sessions.set(sid, { csrf: crypto.randomBytes(32).toString('hex'), admin: null });
        res.setHeader('Set-Cookie', `GENCTEK_SESSID=${sid}; Path=/; HttpOnly; SameSite=Lax`);
    }
    return { sid, data: sessions.get(sid) };
}

function hmac(val) {
    return crypto.createHmac('sha256', APP_SECRET).update(val).digest('hex');
}

function e(str) {
    return String(str ?? '').replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
}

function csvCell(val) {
    const s = String(val ?? '').replace(/\r?\n/g, ' ');
    return `"${s.replace(/"/g, '""')}"`;
}

function sendJson(res, status, obj) {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    res.end(JSON.stringify(obj));
}

function sendHtml(res, status, html) {
    res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'SAMEORIGIN', 'Referrer-Policy': 'no-referrer' });
    res.end(html);
}

function readBody(req, maxBytes = 25 * 1024 * 1024) {
    return new Promise((resolve, reject) => {
        const chunks = [];
        let total = 0;
        req.on('data', (c) => {
            total += c.length;
            if (total > maxBytes) { reject(new Error('İstek boyutu sınırı aşıldı.')); req.destroy(); return; }
            chunks.push(c);
        });
        req.on('end', () => resolve(Buffer.concat(chunks)));
        req.on('error', reject);
    });
}

function parseMultipart(buffer, contentType) {
    const m = contentType.match(/boundary=(?:"([^"]+)"|([^;\s]+))/i);
    if (!m) return { fields: {}, files: {} };
    const boundary = Buffer.from('--' + (m[1] || m[2]));
    const fields = {}, files = {};
    let pos = buffer.indexOf(boundary);
    while (pos !== -1) {
        pos += boundary.length;
        if (buffer.slice(pos, pos + 2).toString() === '--') break;
        if (buffer.slice(pos, pos + 2).toString() === '\r\n') pos += 2;
        const nextPos = buffer.indexOf(boundary, pos);
        if (nextPos === -1) break;
        const part = buffer.slice(pos, nextPos - 2);
        const sep = part.indexOf(Buffer.from('\r\n\r\n'));
        if (sep !== -1) {
            const headerStr = part.slice(0, sep).toString('utf8');
            const bodyBuf = part.slice(sep + 4);
            const nameM = headerStr.match(/name="([^"]+)"/i);
            const fileM = headerStr.match(/filename="([^"]*)"/i);
            const typeM = headerStr.match(/Content-Type:\s*([^\r\n]+)/i);
            if (nameM) {
                if (fileM) files[nameM[1]] = { filename: fileM[1], contentType: typeM ? typeM[1].trim() : 'application/octet-stream', buffer: bodyBuf };
                else fields[nameM[1]] = bodyBuf.toString('utf8');
            }
        }
        pos = nextPos;
    }
    return { fields, files };
}

function rateLimitCheck(bucket, rawKey, maxAttempts, windowSec) {
    const now = Math.floor(Date.now() / 1000);
    db.prepare('DELETE FROM rate_limits WHERE expires_at <= ?').run(now);
    const row = db.prepare('SELECT COUNT(*) AS cnt, MIN(created_at_ts) AS oldest FROM rate_limits WHERE bucket=? AND key_hash=? AND created_at_ts > ?')
        .get(bucket, hmac(`${bucket}|${rawKey}`), now - windowSec);
    const cnt = Number(row?.cnt || 0);
    const oldest = row?.oldest ? Number(row.oldest) : now;
    return { allowed: cnt < maxAttempts, retryAfter: cnt < maxAttempts ? 0 : Math.max(1, (oldest + windowSec) - now) };
}

function rateLimitHit(bucket, rawKey, windowSec) {
    const now = Math.floor(Date.now() / 1000);
    db.prepare('INSERT INTO rate_limits (bucket, key_hash, created_at_ts, expires_at) VALUES (?, ?, ?, ?)')
        .run(bucket, hmac(`${bucket}|${rawKey}`), now, now + windowSec);
}

function rateLimitClear(bucket, rawKey) {
    db.prepare('DELETE FROM rate_limits WHERE bucket=? AND key_hash=?').run(bucket, hmac(`${bucket}|${rawKey}`));
}

function logAudit(action, entityType, entityId, details = {}, adminId = null, ip = '127.0.0.1') {
    const blocked = new Set(['recipient_name', 'name', 'full_name', 'email', 'phone', 'tc', 'tckn', 'password']);
    const safe = {};
    for (const [k, v] of Object.entries(details || {})) {
        if (!blocked.has(k.toLowerCase())) safe[k] = v;
    }
    db.prepare('INSERT INTO audit_logs (admin_id, action, entity_type, entity_id, details_json, ip_hash) VALUES (?, ?, ?, ?, ?, ?)')
        .run(adminId, action, entityType, entityId, Object.keys(safe).length ? JSON.stringify(safe) : null, hmac(ip));
}

function getBranding() {
    const rows = db.prepare("SELECT setting_key, setting_value FROM settings WHERE setting_group IN ('branding','theme','legal')").all();
    const map = {
        institution_name: 'T.C. Millî Eğitim Bakanlığı - GençTek Projesi',
        project_short_name: 'GençTek',
        app_title: 'GençTek Sertifika Otomasyonu',
        brand_logo_path: '',
        theme_palette_source: 'provided',
        theme_primary: '#C4161C',
        theme_secondary: '#414042',
        theme_accent_cyan: '#A81318',
        theme_accent_orange: '#E35056',
        theme_background: '#FFFFFF',
        theme_surface: '#FFFFFF',
        kvkk_notice_title: 'Kişisel Verilerin Korunması Hakkında Aydınlatma Metni',
        kvkk_notice_text: '',
    };
    for (const r of rows) {
        if (r.setting_key in map && r.setting_value !== null) map[r.setting_key] = String(r.setting_value);
    }

    const candidates = [];
    if (map.brand_logo_path) candidates.push({ p: map.brand_logo_path, source: 'uploaded' });
    for (const p of ['assets/img/logo.png', 'assets/img/logo.svg', 'assets/img/logo.webp']) candidates.push({ p, source: 'project' });
    let logo = { exists: false, url: null, relative_path: null, source: 'missing' };
    for (const c of candidates) {
        const abs = path.join(ROOT, c.p);
        if (fs.existsSync(abs) && fs.statSync(abs).size > 0) {
            logo = { exists: true, url: `${APP_URL}/${c.p}?v=${Math.floor(fs.statSync(abs).mtimeMs)}`, relative_path: c.p, source: c.source };
            break;
        }
    }
    return { ...map, logo };
}

function renderApprovedLogo(branding, ctx = 'header') {
    if (branding.logo.exists) {
        const cls = ctx === 'login' ? 'max-h-14 max-w-[220px]' : ctx === 'footer' ? 'max-h-9 max-w-[160px]' : 'max-h-8 max-w-[160px]';
        return `<img src="${e(branding.logo.url)}" alt="${e(branding.project_short_name)} Onaylı Logosu" class="${cls} w-auto h-auto object-contain select-none block">`;
    }
    if (ctx === 'login') {
        return `<div class="rounded-xl border border-dashed border-white/40 bg-white/10 px-4 py-3 text-left">
            <div class="font-display text-sm font-extrabold uppercase tracking-tight text-white">GENÇTEK</div>
            <div class="text-[11px] text-white/90 mt-0.5">Onaylı logo dosyası henüz eklenmedi.</div>
            <div class="text-[11px] text-white/80 font-mono mt-1">assets/img/logo.png veya Panel &rarr; Logo, Tema &amp; KVKK</div>
        </div>`;
    }
    return `<div class="flex flex-col leading-tight">
        <span class="font-display font-extrabold text-[1.15rem] tracking-[-0.03em] uppercase text-white">GENÇTEK</span>
        <span class="text-[11px] text-white/85 font-medium">${e(branding.institution_name)}</span>
    </div>`;
}

// -----------------------------------------------------------------------------
// 3. Şablon Dosya Doğrulayıcı
// -----------------------------------------------------------------------------
function countPdfPages(buf) {
    const raw = buf.toString('latin1');
    if (/\/Encrypt\s+(\d+\s+\d+\s+R|<<)/.test(raw)) return -1;
    const counts = [];
    for (const m of raw.matchAll(/<<(?:(?!>>).)*?\/Type\s*\/Pages\b(?:(?!>>).)*?>>/gs)) {
        const cm = m[0].match(/\/Count\s+(\d+)/);
        if (cm) counts.push(Number(cm[1]));
    }
    let leaf = (raw.match(/\/Type\s*\/Page\b(?!s)/g) || []).length;
    if (counts.length === 0 && leaf === 0) {
        for (const sm of raw.matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)) {
            try {
                const inf = zlib.inflateSync(Buffer.from(sm[1], 'latin1')).toString('latin1');
                for (const m of inf.matchAll(/<<(?:(?!>>).)*?\/Type\s*\/Pages\b(?:(?!>>).)*?>>/gs)) {
                    const cm = m[0].match(/\/Count\s+(\d+)/);
                    if (cm) counts.push(Number(cm[1]));
                }
                leaf += (inf.match(/\/Type\s*\/Page\b(?!s)/g) || []).length;
            } catch (_) {}
        }
    }
    return counts.length ? Math.max(...counts) : leaf;
}

function getPngDimensions(buf) {
    if (buf.length < 24 || buf.slice(0, 8).toString('hex') !== '89504e470d0a1a0a') return null;
    return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
}

function getJpegDimensions(buf) {
    if (buf.length < 4 || buf[0] !== 0xFF || buf[1] !== 0xD8) return null;
    let i = 2;
    while (i + 9 < buf.length) {
        if (buf[i] !== 0xFF) break;
        const marker = buf[i + 1];
        const len = buf.readUInt16BE(i + 2);
        if (marker === 0xC0 || marker === 0xC2) return { h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7) };
        i += 2 + len;
    }
    return null;
}

function validateTemplateUpload(file) {
    if (!file || !file.buffer || file.buffer.length === 0 || file.buffer.length > 20 * 1024 * 1024) {
        return { valid: false, error: 'Şablon dosyası boş olamaz ve en fazla 20 MB olabilir.' };
    }
    const ext = path.extname(file.filename || '').slice(1).toLowerCase();
    if (!['pdf', 'png', 'jpg', 'jpeg'].includes(ext)) return { valid: false, error: 'Yalnızca PDF, PNG veya JPG şablon dosyaları desteklenir.' };
    if (ext === 'pdf') {
        if (!file.buffer.slice(0, 5).equals(Buffer.from('%PDF-'))) return { valid: false, error: 'Geçersiz PDF dosya imzası.' };
        const pages = countPdfPages(file.buffer);
        if (pages === -1) return { valid: false, error: 'Şifreli PDF dosyaları desteklenmez.' };
        if (pages !== 1) return { valid: false, error: `Yalnızca tek sayfalık (1 sayfa) PDF şablonları kabul edilir (yüklenen: ${pages} sayfa).` };
        return { valid: true, file_type: 'pdf', ext: 'pdf', mime: 'application/pdf', size: file.buffer.length, pdf_pages: 1, w: null, h: null };
    }
    const dims = ext === 'png' ? getPngDimensions(file.buffer) : getJpegDimensions(file.buffer);
    if (!dims) return { valid: false, error: 'Görsel dosya imzası veya ölçüleri doğrulanamadı.' };
    if (dims.w < 200 || dims.h < 200 || dims.w > 10000 || dims.h > 10000 || dims.w * dims.h > 64000000) {
        return { valid: false, error: 'Görsel ölçüleri izin verilen sınırlar dışında (200–10000 px, ≤64 MP).' };
    }
    return { valid: true, file_type: 'image', ext: ext === 'jpeg' ? 'jpg' : ext, mime: ext === 'png' ? 'image/png' : 'image/jpeg', size: file.buffer.length, pdf_pages: null, w: dims.w, h: dims.h };
}

// -----------------------------------------------------------------------------
// 4. GençTek Portal Layout Şablonu (#C4161C / #414042 / #FFFFFF, Archivo + Source Sans 3)
// -----------------------------------------------------------------------------
function renderLayout({ title, activeNav, branding, sessionData, includeExportLibs, bodyHtml }) {
    const boot = {
        appUrl: APP_URL,
        institutionName: branding.institution_name,
        brandColors: {
            navy: branding.theme_primary,
            royal: branding.theme_secondary,
            cyan: branding.theme_accent_cyan,
            orange: branding.theme_accent_orange,
            background: branding.theme_background,
            surface: branding.theme_surface,
        },
        logo: { exists: branding.logo.exists, url: branding.logo.url },
        csrfToken: sessionData.csrf,
    };
    const loggedAdmin = sessionData.admin;

    return `<!DOCTYPE html>
<html lang="tr" class="h-full scroll-smooth">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <meta name="referrer" content="no-referrer">
    <title>${e(title)} | ${e(branding.app_title)}</title>
    <link rel="preconnect" href="https://fonts.googleapis.com">
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
    <link href="https://fonts.googleapis.com/css2?family=Archivo:wght@500;600;700;800&family=Source+Sans+3:wght@400;600;700&display=swap" rel="stylesheet">
    <script src="https://cdn.tailwindcss.com"></script>
    <script>
        tailwind.config = { theme: { extend: { fontFamily: { sans: ['"Source Sans 3"','"Segoe UI"','system-ui','sans-serif'], display: ['Archivo','"Segoe UI"','system-ui','sans-serif'] } } } };
        if (localStorage.getItem('genctek_portal_theme') === 'kirmizi') document.documentElement.setAttribute('data-theme', 'kirmizi');
    </script>
    <style>
        :root {
            --brand-red: ${e(branding.theme_primary)};
            --neutral-charcoal: ${e(branding.theme_secondary)};
            --brand-red-hover: ${e(branding.theme_accent_cyan)};
            --brand-red-soft: ${e(branding.theme_accent_orange)};
            --surface-bg: ${e(branding.theme_background)};
            --gt-surface: ${e(branding.theme_surface)};
        }
    </style>
    <link rel="stylesheet" href="/assets/css/style.css">
</head>
<body class="min-h-full flex flex-col antialiased">
    <header class="portal-header sticky top-0 z-40">
        <div class="max-w-[1200px] mx-auto px-4 sm:px-6">
            <div class="flex items-center justify-between h-[72px] gap-4">
                <a href="/index.php" class="flex items-center gap-3 min-w-0">
                    ${branding.logo.exists ? `<span class="inline-flex items-center rounded-[8px] bg-white px-2 py-1">${renderApprovedLogo(branding, 'header')}</span><div class="hidden sm:flex flex-col leading-tight"><span class="font-display font-extrabold text-[1.12rem] tracking-[-0.03em] text-white uppercase">GENÇTEK</span><span class="text-[11px] text-white/85">${e(branding.institution_name)}</span></div>` : renderApprovedLogo(branding, 'header')}
                </a>
                <nav class="hidden md:flex items-center gap-2">
                    <a href="/index.php" class="px-3.5 py-2 rounded-lg text-[0.92rem] font-semibold transition ${activeNav === 'home' ? 'bg-white/20 text-white' : 'text-white/90 hover:bg-white/10'}">Sertifika Oluştur</a>
                    <button type="button" id="portalThemeToggle" class="px-3.5 py-1.5 rounded-full text-xs font-bold border border-white/55 text-white hover:bg-white hover:text-[#C4161C] transition">Tema</button>
                    ${loggedAdmin
                        ? `<a href="/admin/index.php" class="ml-1 px-4 py-2 rounded-[8px] text-sm font-bold bg-white text-[#C4161C] hover:bg-[#FDF1F1] shadow-sm">Yönetim Paneli</a>
                           <form method="POST" action="/admin/logout.php" class="inline"><input type="hidden" name="csrf_token" value="${e(sessionData.csrf)}"><button type="submit" class="px-3 py-2 rounded-lg text-sm font-semibold text-white/90 hover:bg-white/15">Çıkış</button></form>`
                        : `<a href="/admin/login.php" class="ml-1 px-4 py-2 rounded-[8px] text-sm font-bold bg-white text-[#C4161C] hover:bg-[#FDF1F1] shadow-sm">Yönetici Girişi</a>`
                    }
                </nav>
            </div>
        </div>
    </header>

    <div id="toastContainer" class="fixed bottom-5 right-5 z-50 flex flex-col gap-2.5 max-w-sm w-full pointer-events-none"></div>
    <main class="flex-1">${bodyHtml}</main>

    <footer class="portal-footer mt-16">
        <div class="max-w-[1200px] mx-auto px-4 sm:px-6 pt-12 pb-6 space-y-8">
            <div class="grid grid-cols-1 md:grid-cols-3 gap-6 items-center">
                <div class="space-y-1">
                    <div class="font-display font-extrabold text-sm uppercase text-white">T.C. Millî Eğitim Bakanlığı</div>
                    <p class="text-xs text-white/80">Yenilik ve Eğitim Teknolojileri Genel Müdürlüğü &bull; GençTek Projesi</p>
                </div>
                <div class="flex md:justify-center">
                    ${branding.logo.exists ? `<span class="inline-flex items-center gap-3"><span class="inline-flex rounded-[8px] bg-white px-2.5 py-1.5">${renderApprovedLogo(branding, 'footer')}</span><span class="font-display font-extrabold text-lg text-white">GENÇTEK</span></span>` : `<div class="md:text-center"><div class="font-display font-extrabold text-xl text-white">GENÇTEK</div><div class="text-[11px] text-white/80">Sektörün Yeni Liderleri</div></div>`}
                </div>
                <div class="md:text-right text-xs text-white/85 space-y-1">
                    <div class="font-semibold text-white">Sertifika Otomasyonu</div>
                    <div>Tek Sayfa A4 Vektör PDF &amp; 300 DPI PNG</div>
                </div>
            </div>
            <div class="pt-5 border-t border-white/25 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-white/85">
                <p>&copy; ${new Date().getFullYear()} ${e(branding.institution_name)}. Tüm hakları saklıdır.</p>
                <div class="flex items-center gap-5">
                    <a href="/index.php#kvkkHeading" class="hover:text-white hover:underline">KVKK ve Gizlilik</a>
                    <a href="mailto:genctek@eba.gov.tr" class="hover:text-white hover:underline">genctek@eba.gov.tr</a>
                    <a href="/admin/login.php" class="hover:text-white hover:underline">Yönetici Paneli</a>
                </div>
            </div>
        </div>
    </footer>

    <script>window.GENCTEK_BOOT = ${JSON.stringify(boot)};</script>
    ${includeExportLibs ? `
        <script src="/assets/vendor/pdf-lib.min.js" defer></script>
        <script src="/assets/vendor/fontkit.umd.min.js" defer></script>
        <script src="/assets/vendor/pdf.min.js" defer></script>
        <script src="/assets/vendor/qrcode.min.js" defer></script>
        <script src="/assets/js/certificate-engine.js" defer></script>
    ` : ''}
    <script src="/assets/js/config.js" defer></script>
    <script src="/assets/js/app.js" defer></script>
</body>
</html>`;
}

// -----------------------------------------------------------------------------
// 5. HTTP Yönlendirici
// -----------------------------------------------------------------------------
const server = http.createServer(async (req, res) => {
    try {
        const u = new URL(req.url, APP_URL);
        const pathname = u.pathname;
        const ip = String(req.socket.remoteAddress || '127.0.0.1').replace(/^::ffff:/, '');

        if (/^\/(config|database|includes|storage|tests)\b/i.test(pathname) || pathname.includes('..')) {
            res.writeHead(403); res.end('Forbidden'); return;
        }

        if (pathname.startsWith('/assets/') || pathname.startsWith('/uploads/branding/')) {
            const abs = path.join(ROOT, pathname);
            if (fs.existsSync(abs) && fs.statSync(abs).isFile()) {
                const ext = path.extname(abs).toLowerCase();
                const mime = { '.css': 'text/css; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.ttf': 'font/ttf', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml' }[ext] || 'application/octet-stream';
                res.writeHead(200, { 'Content-Type': mime, 'X-Content-Type-Options': 'nosniff' });
                fs.createReadStream(abs).pipe(res);
                return;
            }
            res.writeHead(404); res.end('Not found'); return;
        }

        const { data: sess } = getSession(req, res);
        const branding = getBranding();

        // --- SAYFALAR ---
        if (pathname === '/' || pathname === '/index.php') {
            const pinned = (u.searchParams.get('e') || '').trim();
            const kvkkBody = branding.kvkk_notice_text
                ? `<div class="text-xs text-[#555558] leading-relaxed whitespace-pre-line">${e(branding.kvkk_notice_text)}</div>`
                : `<p class="text-xs text-[#6E6F71] leading-relaxed">Bu alan kurumun onaylı KVKK aydınlatma metni için ayrılmıştır. Sertifika üretiminde ad soyad ve teknik işlem kayıtları (tarih-saat, IP, tarayıcı ve konum özeti) yalnızca kurumsal raporlama ve güvenlik amacıyla işlenir; e-posta, telefon veya T.C. kimlik numarası istenmez.</p>`;

            const bodyHtml = `
            <section class="portal-hero py-12 lg:py-16">
                <div class="max-w-[1200px] mx-auto px-4 sm:px-6 relative z-10 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
                    <div class="lg:col-span-7 space-y-4">
                        <p class="portal-eyebrow">${e(branding.institution_name)}</p>
                        <h1 class="font-display text-3xl sm:text-4xl lg:text-5xl font-extrabold text-[#414042] leading-[1.15]">
                            Dijital Sertifika <span class="portal-highlight text-[#C4161C]">Oluşturma ve Baskı</span> Merkezi
                        </h1>
                        <p class="text-[#555558] text-base sm:text-lg max-w-2xl">Yayımlanmış GençTek etkinlik ve eğitim programları için ad soyad bilginizi girerek <strong>tek sayfa A4 vektör PDF</strong> veya <strong>300 DPI PNG</strong> belgenizi anında oluşturabilirsiniz.</p>
                    </div>
                    <div class="lg:col-span-5">
                        <div class="portal-panel p-6 space-y-4">
                            <div class="flex items-center justify-between"><span class="portal-chip"><span class="w-2 h-2 rounded-full bg-[#C4161C]"></span>AKTİF SERTİFİKA PORTALI</span><span class="text-xs font-bold text-[#6E6F71]">300 DPI • A4</span></div>
                            <div class="font-display text-lg font-bold text-[#414042]">Genç Bilişim Ekosistemi</div>
                            <div class="grid grid-cols-3 gap-2 rounded-xl bg-[#F6F6F7] p-3 text-center">
                                <div><div class="font-display text-sm font-extrabold text-[#C4161C]">Vektör PDF</div><div class="text-[11px] text-[#6E6F71]">Tek Sayfa A4</div></div>
                                <div class="border-x border-[#E4E4E5]"><div class="font-display text-sm font-extrabold text-[#414042]">300 DPI PNG</div><div class="text-[11px] text-[#6E6F71]">Baskı Kalitesi</div></div>
                                <div><div class="font-display text-sm font-extrabold text-[#C4161C]">Türkçe Font</div><div class="text-[11px] text-[#6E6F71]">Gömülü TTF</div></div>
                            </div>
                        </div>
                    </div>
                </div>
            </section>
            <section class="max-w-[1200px] mx-auto px-4 sm:px-6 py-10 space-y-6">
                <div id="eventStatusBanner" class="hidden rounded-xl p-5 border text-sm font-semibold"></div>
                <div id="participantFormCard" class="portal-card p-6 sm:p-8 space-y-6">
                    <form id="participantGenerateForm" class="space-y-5" autocomplete="off">
                        <input type="hidden" id="pinnedEventCode" value="${e(pinned)}">
                        <div id="eventSelectorWrapper">
                            <label for="eventSelect" class="block text-xs font-bold uppercase tracking-wider text-[#414042] mb-2">Yayımlanmış Sertifika Programı</label>
                            <select id="eventSelect" required class="w-full px-4 py-3 rounded-lg border border-[#E4E4E5] bg-[#F6F6F7] text-sm font-semibold text-[#414042]"><option value="">Yükleniyor...</option></select>
                        </div>
                        <div id="pinnedEventInfo" class="hidden rounded-xl bg-[#FDF1F1] border border-[#F3C6C8] p-4">
                            <span class="portal-eyebrow text-[11px]">Yayımlanmış Sertifika Programı</span>
                            <h2 id="pinnedEventTitle" class="font-display text-lg font-bold text-[#414042] mt-0.5"></h2>
                            <p id="pinnedEventMeta" class="text-xs text-[#6E6F71] mt-0.5"></p>
                        </div>
                        <div class="grid grid-cols-1 md:grid-cols-12 gap-4">
                            <div class="md:col-span-8">
                                <label for="recipientNameInput" class="block text-xs font-bold uppercase tracking-wider text-[#414042] mb-2">Sertifikada Görünecek Ad Soyad</label>
                                <input type="text" id="recipientNameInput" name="recipient_name" required minlength="3" maxlength="120" placeholder="Örn: Çağrı Işık veya İpek Şenöz"
                                       class="w-full px-4 py-3 rounded-lg border border-[#E4E4E5] bg-[#F6F6F7] text-[#414042] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#C4161C]">
                                <p id="recipientProfanityHint" class="hidden mt-1.5 text-xs font-semibold text-[#C4161C]"></p>
                            </div>
                            <div id="accessCodeWrapper" class="hidden md:col-span-4">
                                <label for="eventAccessCodeInput" class="block text-xs font-bold uppercase tracking-wider text-[#414042] mb-2">Etkinlik Erişim Kodu</label>
                                <input type="text" id="eventAccessCodeInput" placeholder="Etkinlik kodunu girin (örn: GT2026)" class="w-full px-4 py-3 rounded-lg border border-[#E4E4E5] bg-[#F6F6F7] text-[#414042] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#C4161C]">
                            </div>
                        </div>
                        <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                            <label class="inline-flex items-center gap-2 text-xs text-[#6E6F71] cursor-pointer"><input type="checkbox" id="shareLocationToggle" class="rounded border-[#939598] text-[#C4161C]"><span>İsteğe bağlı: Raporlama için tarayıcı konum bilgisini (GPS) paylaş</span></label>
                            <button type="submit" id="generateSubmitBtn" class="portal-btn-primary px-7 py-3 text-sm disabled:opacity-40">Sertifikamı Oluştur</button>
                        </div>
                        <div id="participantOverflowAlert" class="hidden rounded-xl p-3.5 text-xs font-semibold bg-[#FDF1F1] border border-[#C4161C] text-[#8E1014]"></div>
                    </form>
                    <div id="participantResultSection" class="hidden pt-6 border-t border-[#E4E4E5] space-y-4">
                        <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                            <div><h3 id="resultHeaderTitle" class="font-display font-bold text-lg text-[#414042]"></h3><p id="resultHeaderMeta" class="text-xs text-[#6E6F71] mt-0.5"></p></div>
                            <div class="flex flex-wrap gap-2">
                                <button type="button" id="participantDownloadPdfBtn" class="portal-btn-primary px-4 py-2.5 text-sm">PDF İndir (Tek Sayfa A4)</button>
                                <button type="button" id="participantDownloadPngBtn" class="portal-btn-charcoal px-4 py-2.5 text-sm">PNG İndir (300 DPI)</button>
                            </div>
                        </div>
                        <div id="tokenExpiryNotice" class="rounded-xl bg-[#F6F6F7] border border-[#E4E4E5] px-4 py-3 text-xs text-[#555558] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                            <span>Süreli, kişisel bilgisiz indirme bağlantısı oluşturuldu.</span>
                            <a id="opaqueDownloadPageLink" href="#" class="font-bold text-[#C4161C] hover:underline">Süreli İndirme Sayfasını Aç</a>
                        </div>
                        <div class="certificate-preview-frame"><canvas id="participantPreviewCanvas" class="certificate-preview-canvas"></canvas></div>
                    </div>
                </div>
                <section class="portal-card p-6 space-y-2">
                    <div class="flex items-center gap-2"><span class="w-2 h-2 rounded-full bg-[#C4161C]"></span><h2 id="kvkkHeading" class="font-display font-bold text-sm text-[#414042]">${e(branding.kvkk_notice_title)}</h2></div>
                    ${kvkkBody}
                </section>
            </section>
            <script src="/assets/js/profanity-filter.js" defer></script>
            <script src="/assets/js/participant.js" defer></script>`;
            return sendHtml(res, 200, renderLayout({ title: 'Sertifika Oluştur', activeNav: 'home', branding, sessionData: sess, includeExportLibs: true, bodyHtml }));
        }

        if (pathname === '/download.php') {
            const token = (u.searchParams.get('token') || '').trim();
            const bodyHtml = `
            <section class="max-w-[1200px] mx-auto px-4 sm:px-6 py-10 space-y-6">
                <input type="hidden" id="downloadPageToken" value="${e(token)}">
                <div id="downloadStatusBanner" class="hidden rounded-xl p-5 border text-sm font-semibold"></div>
                <div id="downloadCard" class="hidden portal-card p-6 sm:p-8 space-y-5">
                    <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#E4E4E5] pb-4">
                        <div><span class="portal-eyebrow">Süreli İndirme Bağlantısı</span><h1 id="resultHeaderTitle" class="font-display text-2xl font-bold text-[#414042] mt-1"></h1><p id="resultHeaderMeta" class="text-xs text-[#6E6F71] mt-1"></p></div>
                        <div class="flex flex-wrap gap-2">
                            <button type="button" id="participantDownloadPdfBtn" class="portal-btn-primary px-4 py-2.5 text-sm">PDF İndir (Tek Sayfa A4)</button>
                            <button type="button" id="participantDownloadPngBtn" class="portal-btn-charcoal px-4 py-2.5 text-sm">PNG İndir (300 DPI)</button>
                        </div>
                    </div>
                    <div id="participantOverflowAlert" class="hidden rounded-xl p-3.5 text-xs font-semibold bg-[#FDF1F1] border border-[#C4161C] text-[#8E1014]"></div>
                    <div class="certificate-preview-frame"><canvas id="participantPreviewCanvas" class="certificate-preview-canvas"></canvas></div>
                </div>
            </section>
            <script src="/assets/js/profanity-filter.js" defer></script>
            <script src="/assets/js/participant.js" defer></script>`;
            return sendHtml(res, 200, renderLayout({ title: 'Sertifika İndir', activeNav: 'home', branding, sessionData: sess, includeExportLibs: true, bodyHtml }));
        }

        if (pathname === '/admin/login.php') {
            if (sess.admin) { res.writeHead(302, { Location: '/admin/index.php' }); res.end(); return; }
            let errorMsg = '', status = 200;
            const infoMsg = u.searchParams.get('logged_out') ? 'Oturumunuz güvenli biçimde sonlandırıldı.' : '';
            if (req.method === 'POST') {
                const form = new URLSearchParams((await readBody(req)).toString('utf8'));
                if (form.get('csrf_token') !== sess.csrf) { status = 403; errorMsg = 'CSRF güvenlik doğrulaması başarısız.'; }
                else {
                    const id = (form.get('identifier') || '').trim().toLowerCase();
                    const pw = form.get('password') || '';
                    const lim = rateLimitCheck('admin_login_pair', `${ip}|${id}`, LOGIN_MAX_ATTEMPTS, LOGIN_WINDOW_SEC);
                    if (!lim.allowed) { status = 429; errorMsg = `Çok fazla başarısız deneme. Lütfen ${Math.ceil(lim.retryAfter / 60)} dakika sonra deneyin.`; }
                    else {
                        const row = db.prepare('SELECT * FROM admins WHERE LOWER(username)=? OR LOWER(email)=? LIMIT 1').get(id, id);
                        if (!row || !verifyPassword(pw, row.password_hash) || Number(row.is_active) !== 1) {
                            rateLimitHit('admin_login_pair', `${ip}|${id}`, LOGIN_WINDOW_SEC);
                            logAudit('admin_login_failed', 'admin', row ? row.id : null, {}, null, ip);
                            status = 401; errorMsg = 'Kullanıcı adı veya parola hatalı.';
                        } else {
                            rateLimitClear('admin_login_pair', `${ip}|${id}`);
                            sess.admin = { id: row.id, username: row.username, full_name: row.full_name, role: row.role };
                            sess.csrf = crypto.randomBytes(32).toString('hex');
                            logAudit('admin_login_success', 'admin', row.id, {}, row.id, ip);
                            res.writeHead(303, { Location: '/admin/index.php' }); res.end(); return;
                        }
                    }
                }
            }
            const bodyHtml = `
            <section class="max-w-md mx-auto px-4 py-14">
                <div class="portal-panel overflow-hidden">
                    <div class="px-6 py-7 text-white bg-[#C4161C]">
                        <div class="mb-4">${branding.logo.exists ? `<span class="inline-flex rounded-lg bg-white px-2.5 py-1.5">${renderApprovedLogo(branding, 'login')}</span>` : renderApprovedLogo(branding, 'login')}</div>
                        <h1 class="font-display text-xl font-bold text-white">Yönetici Paneli Girişi</h1>
                        <p class="text-xs text-white/85 mt-1">${e(branding.institution_name)}</p>
                    </div>
                    <form method="POST" action="/admin/login.php" class="p-6 space-y-4">
                        <input type="hidden" name="csrf_token" value="${e(sess.csrf)}">
                        ${infoMsg ? `<div class="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm">${e(infoMsg)}</div>` : ''}
                        ${errorMsg ? `<div class="p-3 rounded-lg bg-[#FDF1F1] border border-[#C4161C] text-[#8E1014] text-sm">${e(errorMsg)}</div>` : ''}
                        <div><label class="block text-xs font-bold uppercase text-[#414042] mb-1">Kullanıcı Adı veya E-Posta</label><input type="text" name="identifier" required class="w-full px-4 py-2.5 rounded-lg border border-[#E4E4E5] bg-[#F6F6F7] focus:bg-white focus:ring-2 focus:ring-[#C4161C]"></div>
                        <div><label class="block text-xs font-bold uppercase text-[#414042] mb-1">Parola</label><input type="password" name="password" required class="w-full px-4 py-2.5 rounded-lg border border-[#E4E4E5] bg-[#F6F6F7] focus:bg-white focus:ring-2 focus:ring-[#C4161C]"></div>
                        <button type="submit" class="portal-btn-primary w-full py-3 text-sm">Giriş Yap</button>
                    </form>
                </div>
            </section>`;
            return sendHtml(res, status, renderLayout({ title: 'Yönetici Girişi', activeNav: 'admin', branding, sessionData: sess, includeExportLibs: false, bodyHtml }));
        }

        if (pathname === '/admin/logout.php') {
            if (req.method !== 'POST') { res.writeHead(405, { Allow: 'POST' }); res.end('Method Not Allowed'); return; }
            const form = new URLSearchParams((await readBody(req)).toString('utf8'));
            if (form.get('csrf_token') !== sess.csrf) { res.writeHead(403); res.end('CSRF failed'); return; }
            if (sess.admin) logAudit('admin_logout', 'admin', sess.admin.id, {}, sess.admin.id, ip);
            sess.admin = null;
            sess.csrf = crypto.randomBytes(32).toString('hex');
            res.writeHead(303, { Location: '/admin/login.php?logged_out=1' }); res.end(); return;
        }

        if (pathname === '/admin' || pathname === '/admin/' || pathname === '/admin/index.php') {
            if (!sess.admin) { res.writeHead(302, { Location: '/admin/login.php' }); res.end(); return; }
            const logoMissingBanner = !branding.logo.exists ? `
                <div class="mt-5 rounded-xl border border-[#F3C6C8] bg-[#FDF1F1] px-4 py-3 text-sm text-[#8E1014] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div><strong>Onaylı GençTek logosu projede bulunamadı.</strong> Sahte logo çizilmedi; <code class="px-1.5 py-0.5 rounded bg-white border border-[#F3C6C8] font-mono text-xs">assets/img/logo.png</code> konumuna koyabilir veya <strong>Logo, Tema &amp; KVKK</strong> sekmesinden yükleyebilirsiniz.</div>
                    <button type="button" data-tab-jump="branding" class="portal-btn-primary shrink-0 px-3.5 py-1.5 text-xs">Logo Ekleme Alanına Git</button>
                </div>` : '';
            const logoBoxInner = branding.logo.exists
                ? `<span class="inline-flex rounded-lg bg-white p-2"><img id="currentApprovedLogoImg" src="${e(branding.logo.url)}" alt="Onaylı GençTek Logosu" class="max-h-16 max-w-[240px] w-auto h-auto object-contain"></span><span class="mt-2 text-[11px] text-white/90 font-mono">${e(branding.logo.relative_path)}</span>`
                : `<p class="text-sm font-bold text-white">Onaylı logo dosyası henüz eklenmedi</p><p class="text-xs text-white/85 mt-1">Aşağıdan yükleyebilir veya <code class="font-mono underline">assets/img/logo.png</code> yoluna koyabilirsiniz.</p>`;

            const bodyHtml = `
            <section class="max-w-[1200px] mx-auto px-4 sm:px-6 py-8 space-y-6">
                <div class="portal-card p-6">
                    <div class="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                        <div>
                            <span class="portal-eyebrow">MEB GençTek Yönetici Paneli</span>
                            <h1 id="adminWelcomeHeading" class="font-display text-2xl font-bold text-[#414042] mt-1">Hoş geldiniz, ${e(sess.admin.full_name)}</h1>
                        </div>
                        <div class="flex flex-wrap gap-2">
                            <button type="button" data-tab="templates" class="admin-tab-btn px-4 py-2 rounded-lg text-sm font-bold text-white bg-[#C4161C]">Şablon &amp; Yerleşim</button>
                            <button type="button" data-tab="events" class="admin-tab-btn px-4 py-2 rounded-lg text-sm font-bold bg-[#F6F6F7] text-[#414042]">Etkinlikler &amp; QR</button>
                            <button type="button" data-tab="reports" class="admin-tab-btn px-4 py-2 rounded-lg text-sm font-bold bg-[#F6F6F7] text-[#414042]">Sertifika Raporlama</button>
                            <button type="button" data-tab="branding" class="admin-tab-btn px-4 py-2 rounded-lg text-sm font-bold bg-[#F6F6F7] text-[#414042]">Logo, Tema &amp; KVKK</button>
                            <button type="button" data-tab="admins" class="admin-tab-btn px-4 py-2 rounded-lg text-sm font-bold bg-[#F6F6F7] text-[#414042]">Yöneticiler</button>
                        </div>
                    </div>
                    ${logoMissingBanner}
                </div>

                <!-- SEKME 1: ŞABLON & YERLEŞİM -->
                <div id="tab-templates" class="admin-tab-panel grid grid-cols-1 lg:grid-cols-12 gap-6">
                    <div class="lg:col-span-5">
                        <form id="templateForm" class="portal-card p-6 space-y-4">
                            <div class="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#E4E4E5]"><h2 class="font-display font-bold text-lg text-[#414042]">Şablon &amp; Yerleşim Ayarları</h2><div class="flex gap-1.5"><button type="button" id="newTemplateBtn" class="portal-btn-secondary text-xs px-3 py-1.5">+ Yeni Şablon</button><button type="button" id="deleteTemplateBtn" class="text-xs font-bold px-3 py-1.5 rounded-lg border border-[#F3C6C8] bg-[#FDF1F1] text-[#8E1014] hover:bg-[#f9dedf] disabled:opacity-40">Şablonu Kaldır</button></div></div>
                            <select id="templateSelect" class="w-full px-3 py-2 rounded-lg border border-[#E4E4E5] bg-[#F6F6F7] text-sm"></select>
                            <div class="grid grid-cols-2 gap-3"><input type="text" id="tplName" required class="px-3 py-2 rounded-lg border border-[#E4E4E5] text-sm"><select id="tplOrientation" class="px-3 py-2 rounded-lg border border-[#E4E4E5] text-sm"><option value="landscape">Yatay A4 (297×210 mm)</option><option value="portrait">Dikey A4 (210×297 mm)</option></select></div>
                            <input type="file" id="tplFile" accept=".pdf,application/pdf,image/png,image/jpeg" class="w-full text-xs">
                            <div class="space-y-2 p-3 rounded-xl bg-[#F6F6F7] border border-[#E4E4E5]">
                                <div><label for="nameFontFamily" class="block text-[11px] font-bold uppercase text-[#414042] mb-1">Yazı Tipi (Google Fonts — Türkçe)</label><select id="nameFontFamily" class="layout-input w-full px-2.5 py-2 rounded-lg border border-[#E4E4E5] bg-white text-sm font-semibold text-[#414042]"><option value="Noto Sans">Noto Sans</option></select></div>
                                <div class="flex gap-1.5"><input type="text" id="customGoogleFontInput" placeholder="Arşivden başka font (örn: Cinzel, Roboto)" class="flex-1 px-2.5 py-1.5 rounded-lg border border-[#E4E4E5] bg-white text-xs"><button type="button" id="addGoogleFontBtn" class="portal-btn-charcoal shrink-0 px-3 py-1.5 text-xs">Ekle</button></div>
                            </div>
                            <div class="grid grid-cols-3 gap-2">
                                <div><label class="text-[11px] text-[#6E6F71]">X (mm)</label><input type="number" step="0.5" id="nameXMm" class="layout-input w-full px-2 py-1.5 rounded-lg border border-[#E4E4E5] text-sm"></div>
                                <div><label class="text-[11px] text-[#6E6F71]">Y (mm)</label><input type="number" step="0.5" id="nameYMm" class="layout-input w-full px-2 py-1.5 rounded-lg border border-[#E4E4E5] text-sm"></div>
                                <div><label class="text-[11px] text-[#6E6F71]">Genişlik (mm)</label><input type="number" step="1" id="nameMaxWidthMm" class="layout-input w-full px-2 py-1.5 rounded-lg border border-[#E4E4E5] text-sm"></div>
                                <div><label class="text-[11px] text-[#6E6F71]">Punto</label><input type="number" step="0.5" id="nameFontSizePt" class="layout-input w-full px-2 py-1.5 rounded-lg border border-[#E4E4E5] text-sm"></div>
                                <div><label class="text-[11px] text-[#6E6F71]">Min Punto</label><input type="number" step="0.5" id="nameMinFontSizePt" class="layout-input w-full px-2 py-1.5 rounded-lg border border-[#E4E4E5] text-sm"></div>
                                <div><label class="text-[11px] text-[#6E6F71]">Hizalama</label><select id="nameAlign" class="layout-input w-full px-2 py-1.5 rounded-lg border border-[#E4E4E5] text-sm"><option value="center">Ortala</option><option value="left">Sola</option><option value="right">Sağa</option></select></div>
                                <div><label class="text-[11px] text-[#6E6F71]">Kalınlık</label><select id="nameFontWeight" class="layout-input w-full px-2 py-1.5 rounded-lg border border-[#E4E4E5] text-sm"><option value="bold">Kalın</option><option value="normal">Normal</option></select></div>
                                <div><label class="text-[11px] text-[#6E6F71]">Renk</label><input type="color" id="nameColor" value="#414042" class="layout-input w-full h-9 rounded-lg border border-[#E4E4E5] p-1"></div>
                                <div><label class="text-[11px] text-[#6E6F71]">Harf</label><select id="nameTransform" class="layout-input w-full px-2 py-1.5 rounded-lg border border-[#E4E4E5] text-sm"><option value="none">Normal</option><option value="uppercase">BÜYÜK</option></select></div>
                            </div>
                            <label class="inline-flex items-center gap-2 text-xs"><input type="checkbox" id="tplIsDefault"> Varsayılan şablon</label>
                            <button type="submit" id="saveTemplateBtn" class="portal-btn-primary w-full py-2.5 text-sm">Şablonu ve Yerleşimi Kaydet</button>
                        </form>
                    </div>
                    <div class="lg:col-span-7 portal-card p-6 space-y-4">
                        <div class="flex items-center justify-between"><div><h2 class="font-display font-bold text-lg text-[#414042]">Baskı Önizleme</h2><p id="previewSpecLine" class="text-xs text-[#6E6F71]"></p></div><label class="text-xs font-semibold flex items-center gap-1.5"><input type="checkbox" id="showGuidesToggle" checked> Alan Rehberi</label></div>
                        <input type="text" id="previewTestName" value="Çağrı Işık" class="w-full px-3 py-2 rounded-lg border border-[#E4E4E5] bg-[#F6F6F7] text-sm font-semibold">
                        <div class="flex flex-wrap gap-1.5">
                            <button type="button" class="preset-name-btn px-2.5 py-1 rounded-md text-xs font-semibold bg-[#F6F6F7] hover:bg-[#FDF1F1] hover:text-[#8E1014]" data-name="Çağrı Işık">Çağrı Işık</button>
                            <button type="button" class="preset-name-btn px-2.5 py-1 rounded-md text-xs font-semibold bg-[#F6F6F7] hover:bg-[#FDF1F1] hover:text-[#8E1014]" data-name="İpek Şenöz">İpek Şenöz</button>
                            <button type="button" class="preset-name-btn px-2.5 py-1 rounded-md text-xs font-semibold bg-[#F6F6F7] hover:bg-[#FDF1F1] hover:text-[#8E1014]" data-name="Abdurrahman Kılıçarslan-Karahisaroğlu">Uzun Çift Soyad</button>
                        </div>
                        <div id="previewQualityAlert" class="hidden rounded-xl p-3 text-xs border"></div>
                        <div id="previewOverflowAlert" class="hidden rounded-xl p-3 text-xs bg-[#FDF1F1] border border-[#C4161C] text-[#8E1014]"></div>
                        <div id="previewLayoutStats" class="text-xs text-[#555558] bg-[#F6F6F7] rounded-xl px-3 py-2 border border-[#E4E4E5] flex flex-wrap gap-4"></div>
                        <div class="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#555558] bg-[#FDF1F1] border border-[#F3C6C8] rounded-xl px-3.5 py-2">
                            <span><strong class="text-[#8E1014]">Fare ile Yerleşim:</strong> Ad alanını sürükleyip taşıyın, sol/sağ tutamaçlardan genişliği ayarlayın veya boş alana tıklayıp konumlandırın.</span>
                            <button type="button" id="centerHorizontalBtn" class="portal-btn-secondary shrink-0 px-2.5 py-1 text-[11px]">Yatay Ortala</button>
                        </div>
                        <div class="certificate-preview-frame"><canvas id="adminPreviewCanvas" tabindex="0" class="certificate-preview-canvas focus:outline-none focus:ring-2 focus:ring-[#C4161C]"></canvas></div>
                        <div class="flex flex-wrap gap-3">
                            <button type="button" id="adminDownloadPdfBtn" class="portal-btn-primary flex-1 py-2.5 text-sm">Tek Sayfa Vektör PDF İndir</button>
                            <button type="button" id="adminDownloadPngBtn" class="portal-btn-charcoal flex-1 py-2.5 text-sm">300 DPI PNG İndir</button>
                        </div>
                    </div>
                </div>

                <!-- SEKME 2: ETKİNLİKLER & QR -->
                <div id="tab-events" class="admin-tab-panel hidden grid grid-cols-1 lg:grid-cols-12 gap-6">
                    <form id="createEventForm" class="lg:col-span-4 portal-card p-6 space-y-3 h-fit">
                        <input type="hidden" id="evEditId" value="">
                        <div class="flex items-center justify-between gap-2">
                            <h2 id="evFormTitle" class="font-display font-bold text-base text-[#414042]">Yeni Etkinlik / Program</h2>
                            <button type="button" id="evCancelEditBtn" class="hidden portal-btn-secondary px-2.5 py-1 text-[11px]">İptal</button>
                        </div>
                        <input type="text" id="evTitle" required placeholder="Etkinlik Adı" class="w-full px-3 py-2 rounded-lg border border-[#E4E4E5] bg-[#F6F6F7] text-sm">
                        <select id="evTemplateId" required class="w-full px-3 py-2 rounded-lg border border-[#E4E4E5] bg-[#F6F6F7] text-sm"></select>
                        <div class="grid grid-cols-2 gap-2">
                            <div><label for="evIssueDate" class="block text-[10px] font-bold uppercase text-[#6E6F71] mb-0.5">Belge Tarihi</label><input type="date" id="evIssueDate" value="${new Date().toISOString().slice(0, 10)}" class="w-full px-3 py-2 rounded-lg border border-[#E4E4E5] bg-[#F6F6F7] text-sm"></div>
                            <div><label for="evAccessCode" class="block text-[10px] font-bold uppercase text-[#6E6F71] mb-0.5">Erişim Kodu (Ops.)</label><input type="text" id="evAccessCode" maxlength="32" placeholder="Örn: GT2026" class="w-full px-3 py-2 rounded-lg border border-[#E4E4E5] bg-[#F6F6F7] text-sm"></div>
                        </div>
                        <div class="space-y-2.5 pt-2 border-t border-[#E4E4E5]">
                            <div class="text-[11px] font-bold uppercase text-[#414042]">Otomatik Yayın Tarih &amp; Saati (Opsiyonel)</div>
                            <div>
                                <div class="text-[11px] font-semibold text-[#6E6F71] mb-1">Yayına Başlama</div>
                                <div class="grid grid-cols-2 gap-2">
                                    <div><label for="evPublishStartDate" class="block text-[10px] text-[#6E6F71] mb-0.5">Tarih</label><input type="date" id="evPublishStartDate" class="w-full px-2.5 py-2 rounded-lg border border-[#E4E4E5] bg-[#F6F6F7] text-xs"></div>
                                    <div><label for="evPublishStartTime" class="block text-[10px] text-[#6E6F71] mb-0.5">Saat</label><input type="time" id="evPublishStartTime" step="60" class="w-full px-2.5 py-2 rounded-lg border border-[#E4E4E5] bg-[#F6F6F7] text-xs"></div>
                                </div>
                            </div>
                            <div>
                                <div class="text-[11px] font-semibold text-[#6E6F71] mb-1">Yayından Kalkma</div>
                                <div class="grid grid-cols-2 gap-2">
                                    <div><label for="evPublishEndDate" class="block text-[10px] text-[#6E6F71] mb-0.5">Tarih</label><input type="date" id="evPublishEndDate" class="w-full px-2.5 py-2 rounded-lg border border-[#E4E4E5] bg-[#F6F6F7] text-xs"></div>
                                    <div><label for="evPublishEndTime" class="block text-[10px] text-[#6E6F71] mb-0.5">Saat</label><input type="time" id="evPublishEndTime" step="60" class="w-full px-2.5 py-2 rounded-lg border border-[#E4E4E5] bg-[#F6F6F7] text-xs"></div>
                                </div>
                            </div>
                        </div>
                        <button type="submit" id="evSubmitBtn" class="portal-btn-primary w-full py-2.5 text-sm">Taslak Oluştur</button>
                    </form>
                    <div class="lg:col-span-8 portal-card p-6 space-y-4">
                        <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                            <h2 class="font-display font-bold text-lg text-[#414042]">Etkinlikler, Özel Bağlantılar ve Yayımlama</h2>
                            <div class="flex flex-wrap items-center gap-2">
                                <input type="text" id="evSearchInput" placeholder="Etkinlik veya kod ara..." class="px-3 py-1.5 rounded-lg border border-[#E4E4E5] bg-[#F6F6F7] text-xs w-44 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#C4161C]">
                                <select id="evStatusFilter" class="px-2.5 py-1.5 rounded-lg border border-[#E4E4E5] bg-[#F6F6F7] text-xs font-semibold text-[#414042]"><option value="">Tüm Durumlar</option><option value="published">Yayında</option><option value="draft">Taslak</option><option value="archived">Arşiv</option></select>
                            </div>
                        </div>
                        <div class="overflow-x-auto"><table class="w-full text-left text-xs"><thead><tr class="border-b border-[#E4E4E5] text-[#6E6F71] bg-[#F6F6F7]">
                            <th class="py-2.5 px-3"><div class="inline-flex items-center gap-3"><button type="button" data-ev-sort="title" class="ev-sort-btn inline-flex items-center gap-1 font-bold hover:text-[#C4161C] transition"><span>Etkinlik &amp; Bağlantı</span><span class="ev-sort-icon text-[10px] opacity-40">↕</span></button><button type="button" data-ev-sort="issue_date" class="ev-sort-btn inline-flex items-center gap-1 font-bold hover:text-[#C4161C] transition"><span>Belge Tarihi</span><span class="ev-sort-icon text-[10px] opacity-40">↕</span></button></div></th>
                            <th class="py-2.5 px-3"><button type="button" data-ev-sort="status" class="ev-sort-btn inline-flex items-center gap-1 font-bold hover:text-[#C4161C] transition"><span>Durum</span><span class="ev-sort-icon text-[10px] opacity-40">↕</span></button></th>
                            <th class="py-2.5 px-3"><button type="button" data-ev-sort="generation_count" class="ev-sort-btn inline-flex items-center gap-1 font-bold hover:text-[#C4161C] transition"><span>Üretim / İndirme</span><span class="ev-sort-icon text-[10px] opacity-40">↕</span></button></th>
                            <th class="py-2.5 px-3">İşlemler</th>
                        </tr></thead><tbody id="adminEventsTableBody" class="divide-y divide-[#E4E4E5]"></tbody></table></div>
                        <div id="eventsPaginationBar" class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-[#E4E4E5] text-xs">
                            <div class="flex flex-wrap items-center gap-3 text-[#555558]">
                                <span id="evRangeInfo">Toplam 0 etkinlik</span>
                                <label class="inline-flex items-center gap-1.5"><span class="text-[#6E6F71]">Sayfa başına:</span><select id="evPerPageSelect" class="px-2 py-1 rounded-md border border-[#E4E4E5] bg-[#F6F6F7] text-xs font-semibold text-[#414042]"><option value="5">5</option><option value="10" selected>10</option><option value="25">25</option><option value="50">50</option></select></label>
                            </div>
                            <div id="evPageButtons" class="flex flex-wrap items-center gap-1"></div>
                        </div>
                    </div>
                </div>

                <!-- SEKME 3: SERTİFİKA RAPORLAMA -->
                <div id="tab-reports" class="admin-tab-panel hidden space-y-6">
                    <div class="grid grid-cols-2 lg:grid-cols-4 gap-4">
                        <div class="portal-card p-5"><div class="text-xs font-bold uppercase text-[#6E6F71]">Toplam Üretim</div><div id="repTotalGenerations" class="font-display text-3xl font-extrabold text-[#C4161C] mt-1">0</div></div>
                        <div class="portal-card p-5"><div class="text-xs font-bold uppercase text-[#6E6F71]">PDF İndirme</div><div id="repTotalPdf" class="font-display text-3xl font-extrabold text-[#414042] mt-1">0</div></div>
                        <div class="portal-card p-5"><div class="text-xs font-bold uppercase text-[#6E6F71]">PNG İndirme</div><div id="repTotalPng" class="font-display text-3xl font-extrabold text-[#414042] mt-1">0</div></div>
                        <div class="portal-card p-5"><div class="text-xs font-bold uppercase text-[#6E6F71]">Tekil IP Adresi</div><div id="repUniqueIps" class="font-display text-3xl font-extrabold text-[#C4161C] mt-1">0</div></div>
                    </div>
                    <div class="portal-card p-6 space-y-5">
                        <div class="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
                            <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 flex-1">
                                <div><label class="block text-[11px] font-bold uppercase text-[#6E6F71] mb-1">Etkinlik Filtresi</label><select id="repEventFilter" class="w-full px-3 py-2 rounded-lg border border-[#E4E4E5] bg-[#F6F6F7] text-xs font-semibold"><option value="">Tüm Etkinlikler</option></select></div>
                                <div><label class="block text-[11px] font-bold uppercase text-[#6E6F71] mb-1">Ara (Ad, Belge, IP, Konum)</label><input type="text" id="repSearchInput" placeholder="Çağrı, 127.0.0.1..." class="w-full px-3 py-2 rounded-lg border border-[#E4E4E5] bg-[#F6F6F7] text-xs"></div>
                                <div><label class="block text-[11px] font-bold uppercase text-[#6E6F71] mb-1">Başlangıç</label><input type="date" id="repDateFrom" class="w-full px-3 py-2 rounded-lg border border-[#E4E4E5] bg-[#F6F6F7] text-xs"></div>
                                <div><label class="block text-[11px] font-bold uppercase text-[#6E6F71] mb-1">Bitiş</label><input type="date" id="repDateTo" class="w-full px-3 py-2 rounded-lg border border-[#E4E4E5] bg-[#F6F6F7] text-xs"></div>
                            </div>
                            <div class="flex gap-2">
                                <button type="button" id="repApplyFilterBtn" class="portal-btn-charcoal px-4 py-2 text-xs">Filtrele</button>
                                <button type="button" id="repExportCsvBtn" class="portal-btn-primary px-4 py-2 text-xs">CSV / Excel İndir</button>
                            </div>
                        </div>
                        <div class="overflow-x-auto"><table class="w-full text-left text-xs"><thead><tr class="border-b border-[#E4E4E5] text-[#6E6F71] bg-[#F6F6F7]">
                            <th class="py-2.5 px-3"><button type="button" data-rep-sort="created_at" class="rep-sort-btn inline-flex items-center gap-1 font-bold hover:text-[#C4161C] transition"><span>Tarih / Saat</span><span class="rep-sort-icon text-[10px]">↓</span></button></th>
                            <th class="py-2.5 px-3"><button type="button" data-rep-sort="recipient_name" class="rep-sort-btn inline-flex items-center gap-1 font-bold hover:text-[#C4161C] transition"><span>Ad Soyad</span><span class="rep-sort-icon text-[10px] opacity-40">↕</span></button></th>
                            <th class="py-2.5 px-3"><button type="button" data-rep-sort="event_title" class="rep-sort-btn inline-flex items-center gap-1 font-bold hover:text-[#C4161C] transition"><span>Etkinlik &amp; Belge No</span><span class="rep-sort-icon text-[10px] opacity-40">↕</span></button></th>
                            <th class="py-2.5 px-3"><button type="button" data-rep-sort="client_ip" class="rep-sort-btn inline-flex items-center gap-1 font-bold hover:text-[#C4161C] transition"><span>IP Adresi</span><span class="rep-sort-icon text-[10px] opacity-40">↕</span></button></th>
                            <th class="py-2.5 px-3"><button type="button" data-rep-sort="browser_name" class="rep-sort-btn inline-flex items-center gap-1 font-bold hover:text-[#C4161C] transition"><span>Tarayıcı / Cihaz</span><span class="rep-sort-icon text-[10px] opacity-40">↕</span></button></th>
                            <th class="py-2.5 px-3"><button type="button" data-rep-sort="location_summary" class="rep-sort-btn inline-flex items-center gap-1 font-bold hover:text-[#C4161C] transition"><span>Konum</span><span class="rep-sort-icon text-[10px] opacity-40">↕</span></button></th>
                            <th class="py-2.5 px-3"><button type="button" data-rep-sort="downloads" class="rep-sort-btn inline-flex items-center gap-1 font-bold hover:text-[#C4161C] transition"><span>İndirme</span><span class="rep-sort-icon text-[10px] opacity-40">↕</span></button></th>
                        </tr></thead><tbody id="reportsTableBody" class="divide-y divide-[#E4E4E5]"></tbody></table></div>
                        <div id="reportsPaginationBar" class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-[#E4E4E5] text-xs">
                            <div class="flex flex-wrap items-center gap-3 text-[#555558]">
                                <span id="repRangeInfo">Toplam 0 kayıt</span>
                                <label class="inline-flex items-center gap-1.5"><span class="text-[#6E6F71]">Sayfa başına:</span><select id="repPerPageSelect" class="px-2 py-1 rounded-md border border-[#E4E4E5] bg-[#F6F6F7] text-xs font-semibold text-[#414042]"><option value="10">10</option><option value="25" selected>25</option><option value="50">50</option><option value="100">100</option></select></label>
                            </div>
                            <div id="repPageButtons" class="flex flex-wrap items-center gap-1"></div>
                        </div>
                    </div>
                </div>

                <!-- SEKME 4: LOGO, TEMA & KVKK -->
                <div id="tab-branding" class="admin-tab-panel hidden grid grid-cols-1 lg:grid-cols-12 gap-6">
                    <div class="lg:col-span-5 portal-card p-6 space-y-4">
                        <h2 class="font-display font-bold text-lg text-[#414042]">Onaylı GençTek Logosu</h2>
                        <div class="rounded-xl p-5 flex flex-col items-center justify-center min-h-[110px] text-center bg-[#C4161C]">${logoBoxInner}</div>
                        <form id="logoUploadForm" class="space-y-3"><input type="file" id="approvedLogoInput" accept="image/png,image/svg+xml,image/webp,image/jpeg" required class="w-full text-xs"><div class="flex gap-2"><button type="submit" class="portal-btn-primary flex-1 py-2.5 text-sm">Onaylı Logoyu Yükle</button>${branding.logo.source === 'uploaded' ? '<button type="button" id="removeLogoBtn" class="portal-btn-secondary px-3 py-2 text-xs">Kaldır</button>' : ''}</div></form>
                        <button type="button" id="deriveColorsBtn" class="portal-btn-secondary w-full py-2 text-xs">Yüklü Logodan Geçici Tema Renkleri Öner</button>
                    </div>
                    <div class="lg:col-span-7 portal-card p-6">
                        <div class="flex justify-between items-center pb-3 border-b border-[#E4E4E5]"><h2 class="font-display font-bold text-lg text-[#414042]">Merkezi Tema &amp; KVKK Aydınlatma Metni</h2><button type="button" id="resetDefaultPaletteBtn" class="portal-btn-secondary text-xs px-3 py-1.5">GençTek Portal Paletine Sıfırla</button></div>
                        <form id="themeSettingsForm" class="mt-4 space-y-4">
                            <input type="text" id="institutionNameInput" value="${e(branding.institution_name)}" class="w-full px-3 py-2 rounded-lg border border-[#E4E4E5] text-sm">
                            <input type="hidden" id="themePaletteSource" value="${e(branding.theme_palette_source)}">
                            <div class="grid grid-cols-5 gap-2">
                                <label class="text-[11px]">Kırmızı<input type="color" id="themePrimary" value="${e(branding.theme_primary)}" class="w-full h-9"></label>
                                <label class="text-[11px]">Antrasit<input type="color" id="themeSecondary" value="${e(branding.theme_secondary)}" class="w-full h-9"></label>
                                <label class="text-[11px]">Koyu Kırmızı<input type="color" id="themeAccentCyan" value="${e(branding.theme_accent_cyan)}" class="w-full h-9"></label>
                                <label class="text-[11px]">Vurgu<input type="color" id="themeAccentOrange" value="${e(branding.theme_accent_orange)}" class="w-full h-9"></label>
                                <label class="text-[11px]">Zemin<input type="color" id="themeBackground" value="${e(branding.theme_background)}" class="w-full h-9"></label>
                            </div>
                            <input type="text" id="kvkkNoticeTitle" value="${e(branding.kvkk_notice_title)}" class="w-full px-3 py-2 rounded-lg border border-[#E4E4E5] text-sm">
                            <textarea id="kvkkNoticeText" rows="4" placeholder="Kurumun onaylı KVKK aydınlatma metni..." class="w-full px-3 py-2 rounded-lg border border-[#E4E4E5] text-xs">${e(branding.kvkk_notice_text)}</textarea>
                            <button type="submit" class="portal-btn-primary py-2.5 px-6 text-sm">Kaydet</button>
                        </form>
                    </div>
                </div>

                <!-- SEKME 5: YÖNETİCİLER -->
                <div id="tab-admins" class="admin-tab-panel hidden grid grid-cols-1 lg:grid-cols-12 gap-6">
                    <div class="lg:col-span-5 space-y-6">
                        ${sess.admin.role === 'superadmin' ? `
                        <form id="createAdminForm" class="portal-card p-6 space-y-3">
                            <h2 class="font-display font-bold text-base text-[#414042]">Yeni Yönetici Ekle</h2>
                            <input type="text" id="newAdminFullName" required placeholder="Ad Soyad" class="w-full px-3 py-2 rounded-lg border border-[#E4E4E5] bg-[#F6F6F7] text-sm">
                            <div class="grid grid-cols-2 gap-2">
                                <input type="text" id="newAdminUsername" required minlength="3" maxlength="50" placeholder="Kullanıcı adı" class="w-full px-3 py-2 rounded-lg border border-[#E4E4E5] bg-[#F6F6F7] text-sm">
                                <select id="newAdminRole" class="w-full px-3 py-2 rounded-lg border border-[#E4E4E5] bg-[#F6F6F7] text-sm"><option value="editor">Editör</option><option value="superadmin">Süper Yönetici</option></select>
                            </div>
                            <input type="email" id="newAdminEmail" required placeholder="E-posta" class="w-full px-3 py-2 rounded-lg border border-[#E4E4E5] bg-[#F6F6F7] text-sm">
                            <input type="password" id="newAdminPassword" required minlength="8" autocomplete="new-password" placeholder="Parola (en az 8 karakter)" class="w-full px-3 py-2 rounded-lg border border-[#E4E4E5] bg-[#F6F6F7] text-sm">
                            <button type="submit" class="portal-btn-primary w-full py-2.5 text-sm">Yönetici Ekle</button>
                        </form>` : ''}
                        <form id="changeMyPasswordForm" class="portal-card p-6 space-y-3">
                            <h2 class="font-display font-bold text-base text-[#414042]">Kendi Parolamı Değiştir</h2>
                            <input type="password" id="myCurrentPassword" required autocomplete="current-password" placeholder="Mevcut Parola" class="w-full px-3 py-2 rounded-lg border border-[#E4E4E5] bg-[#F6F6F7] text-sm">
                            <div class="grid grid-cols-2 gap-2">
                                <input type="password" id="myNewPassword" required minlength="8" autocomplete="new-password" placeholder="Yeni Parola" class="w-full px-3 py-2 rounded-lg border border-[#E4E4E5] bg-[#F6F6F7] text-sm">
                                <input type="password" id="myNewPasswordConfirm" required minlength="8" autocomplete="new-password" placeholder="Tekrar" class="w-full px-3 py-2 rounded-lg border border-[#E4E4E5] bg-[#F6F6F7] text-sm">
                            </div>
                            <button type="submit" class="portal-btn-charcoal w-full py-2.5 text-sm">Parolamı Güncelle</button>
                        </form>
                    </div>
                    <div class="lg:col-span-7 portal-card p-6">
                        <h2 class="font-display font-bold text-lg text-[#414042] mb-4">Kayıtlı Yönetici Hesapları</h2>
                        <div class="overflow-x-auto"><table class="w-full text-left text-xs"><thead><tr class="border-b border-[#E4E4E5] text-[#6E6F71] bg-[#F6F6F7]"><th class="py-2.5 px-3">Ad Soyad</th><th class="py-2.5 px-3">Kullanıcı / E-Posta</th><th class="py-2.5 px-3">Rol</th><th class="py-2.5 px-3">İşlemler</th></tr></thead><tbody id="adminsTableBody" class="divide-y divide-[#E4E4E5]"></tbody></table></div>
                    </div>
                </div>
            </section>
            <dialog id="adminEditModal" class="rounded-2xl p-0 border border-[#E4E4E5] shadow-2xl max-w-md w-full backdrop:bg-black/50">
                <form id="adminEditModalForm" class="p-6 space-y-4">
                    <input type="hidden" id="editAdminId">
                    <div class="flex items-center justify-between border-b border-[#E4E4E5] pb-3"><h3 id="editAdminModalTitle" class="font-display font-bold text-base text-[#414042] truncate">Kullanıcı Bilgilerini Güncelle</h3><button type="button" id="closeEditAdminModalBtn" class="text-[#6E6F71] text-xl px-1">&times;</button></div>
                    <div><label for="editAdminFullName" class="block text-xs font-bold uppercase text-[#414042] mb-1">Ad Soyad</label><input type="text" id="editAdminFullName" required minlength="2" maxlength="150" class="w-full px-3 py-2 rounded-lg border border-[#E4E4E5] bg-[#F6F6F7] text-sm"></div>
                    <div class="grid grid-cols-2 gap-2">
                        <div><label for="editAdminUsername" class="block text-xs font-bold uppercase text-[#414042] mb-1">Kullanıcı Adı</label><input type="text" id="editAdminUsername" required minlength="3" maxlength="50" class="w-full px-3 py-2 rounded-lg border border-[#E4E4E5] bg-[#F6F6F7] text-sm"></div>
                        <div id="editAdminRoleWrapper"><label for="editAdminRole" class="block text-xs font-bold uppercase text-[#414042] mb-1">Rol</label><select id="editAdminRole" class="w-full px-3 py-2 rounded-lg border border-[#E4E4E5] bg-[#F6F6F7] text-sm"><option value="editor">Editör</option><option value="superadmin">Süper Yönetici</option></select></div>
                    </div>
                    <div><label for="editAdminEmail" class="block text-xs font-bold uppercase text-[#414042] mb-1">E-Posta</label><input type="email" id="editAdminEmail" required class="w-full px-3 py-2 rounded-lg border border-[#E4E4E5] bg-[#F6F6F7] text-sm"></div>
                    <button type="submit" class="portal-btn-primary w-full py-2.5 text-xs">Bilgileri Güncelle</button>
                </form>
            </dialog>
            <dialog id="adminPasswordModal" class="rounded-2xl p-0 border border-[#E4E4E5] shadow-2xl max-w-sm w-full backdrop:bg-black/50">
                <form id="adminPasswordModalForm" class="p-6 space-y-4">
                    <input type="hidden" id="pwModalAdminId">
                    <div class="flex items-center justify-between border-b border-[#E4E4E5] pb-3"><h3 id="pwModalTitle" class="font-display font-bold text-base text-[#414042] truncate">Parola Değiştir</h3><button type="button" id="closePwModalBtn" class="text-[#6E6F71] text-xl px-1">&times;</button></div>
                    <div><label for="pwModalNewPassword" class="block text-xs font-bold uppercase text-[#414042] mb-1">Yeni Parola (En az 8 karakter)</label><input type="password" id="pwModalNewPassword" required minlength="8" autocomplete="new-password" class="w-full px-3 py-2 rounded-lg border border-[#E4E4E5] bg-[#F6F6F7] text-sm"></div>
                    <button type="submit" class="portal-btn-primary w-full py-2.5 text-xs">Parolayı Kaydet</button>
                </form>
            </dialog>
            <dialog id="eventScheduleModal" class="rounded-2xl p-0 border border-[#E4E4E5] shadow-2xl max-w-md w-full backdrop:bg-black/50">
                <form id="eventScheduleForm" class="p-6 space-y-4">
                    <input type="hidden" id="schedEventId">
                    <div class="flex items-center justify-between border-b border-[#E4E4E5] pb-3"><h3 id="schedModalTitle" class="font-display font-bold text-base text-[#414042] truncate">Yayın Tarih &amp; Saati</h3><button type="button" id="closeSchedModalBtn" class="text-[#6E6F71] text-xl px-1">&times;</button></div>
                    <p class="text-xs text-[#6E6F71]">Etkinlik "Yayında" durumundaysa başlama saatinde otomatik açılır, bitiş saatinde otomatik kapanır.</p>
                    <div>
                        <div class="text-xs font-bold uppercase text-[#414042] mb-1">Yayına Başlama</div>
                        <div class="grid grid-cols-2 gap-2">
                            <div><label for="schedStartDate" class="block text-[11px] text-[#6E6F71] mb-0.5">Tarih</label><input type="date" id="schedStartDate" class="w-full px-3 py-2 rounded-lg border border-[#E4E4E5] bg-[#F6F6F7] text-sm"></div>
                            <div><label for="schedStartTime" class="block text-[11px] text-[#6E6F71] mb-0.5">Saat</label><input type="time" id="schedStartTime" step="60" class="w-full px-3 py-2 rounded-lg border border-[#E4E4E5] bg-[#F6F6F7] text-sm"></div>
                        </div>
                    </div>
                    <div>
                        <div class="text-xs font-bold uppercase text-[#414042] mb-1">Yayından Kalkma</div>
                        <div class="grid grid-cols-2 gap-2">
                            <div><label for="schedEndDate" class="block text-[11px] text-[#6E6F71] mb-0.5">Tarih</label><input type="date" id="schedEndDate" class="w-full px-3 py-2 rounded-lg border border-[#E4E4E5] bg-[#F6F6F7] text-sm"></div>
                            <div><label for="schedEndTime" class="block text-[11px] text-[#6E6F71] mb-0.5">Saat</label><input type="time" id="schedEndTime" step="60" class="w-full px-3 py-2 rounded-lg border border-[#E4E4E5] bg-[#F6F6F7] text-sm"></div>
                        </div>
                    </div>
                    <div class="flex gap-2 pt-2"><button type="button" id="clearSchedBtn" class="portal-btn-secondary px-3 py-2 text-xs">Süresiz Yap</button><button type="submit" class="portal-btn-primary flex-1 py-2 text-xs">Zamanlamayı Kaydet</button></div>
                </form>
            </dialog>
            <dialog id="eventQrModal" class="rounded-2xl p-0 border border-[#E4E4E5] shadow-2xl max-w-sm w-full backdrop:bg-black/50">
                <div class="p-6 space-y-4 text-center">
                    <div class="flex items-center justify-between border-b border-[#E4E4E5] pb-3"><h3 id="qrModalTitle" class="font-display font-bold text-base text-[#414042] truncate">Etkinlik QR Kodu</h3><button type="button" id="closeQrModalBtn" class="text-[#6E6F71] text-xl px-1">&times;</button></div>
                    <div id="qrCodeCanvasHost" class="flex items-center justify-center p-4 rounded-xl bg-white border border-[#E4E4E5]"></div>
                    <p id="qrModalUrlText" class="text-[11px] font-mono text-[#6E6F71] break-all"></p>
                    <div class="flex gap-2"><button type="button" id="copyQrUrlBtn" class="portal-btn-secondary flex-1 py-2 text-xs">Bağlantıyı Kopyala</button><button type="button" id="downloadQrPngBtn" class="portal-btn-primary flex-1 py-2 text-xs">QR PNG İndir</button></div>
                </div>
            </dialog>
            <script src="/assets/js/admin.js" defer></script>`;
            return sendHtml(res, 200, renderLayout({ title: 'Yönetim Paneli', activeNav: 'admin', branding, sessionData: sess, includeExportLibs: true, bodyHtml }));
        }

        // --- API UÇ NOKTALARI ---
        if (pathname === '/api/health.php') {
            const payload = { success: true, status: 'ok', timestamp: new Date().toISOString() };
            if (sess.admin) {
                payload.admin_details = {
                    templates: db.prepare('SELECT COUNT(*) AS c FROM certificate_templates WHERE is_active=1').get().c,
                    events: db.prepare('SELECT COUNT(*) AS c FROM events').get().c,
                    generations: db.prepare('SELECT COUNT(*) AS c FROM certificate_generations').get().c,
                    downloads: db.prepare('SELECT COUNT(*) AS c FROM download_requests').get().c,
                };
            }
            return sendJson(res, 200, payload);
        }

        if (pathname === '/api/reports.php') {
            if (!sess.admin) return sendJson(res, 401, { success: false, error: 'Yönetici oturumu gereklidir.' });
            const eventId = Number(u.searchParams.get('event_id') || 0);
            const search = (u.searchParams.get('q') || '').trim();
            const dateFrom = (u.searchParams.get('date_from') || '').trim();
            const dateTo = (u.searchParams.get('date_to') || '').trim();
            const fmt = (u.searchParams.get('format') || 'json').toLowerCase();

            const sortMap = {
                created_at: 'g.created_at',
                recipient_name: 'LOWER(g.recipient_name)',
                event_title: 'LOWER(e.title)',
                client_ip: "COALESCE(g.client_ip, '')",
                browser_name: "LOWER(COALESCE(g.browser_name, ''))",
                location_summary: "LOWER(COALESCE(g.location_summary, g.client_timezone, ''))",
                downloads: '(pdf_downloads + png_downloads)',
            };
            const reqSortBy = (u.searchParams.get('sort_by') || 'created_at').trim();
            const sortBy = Object.prototype.hasOwnProperty.call(sortMap, reqSortBy) ? reqSortBy : 'created_at';
            const sortDir = (u.searchParams.get('sort_dir') || 'desc').toLowerCase() === 'asc' ? 'asc' : 'desc';
            const orderSql = `${sortMap[sortBy]} ${sortDir.toUpperCase()}, g.id ${sortDir.toUpperCase()}`;

            let perPage = Number(u.searchParams.get('per_page') || 25);
            if (!Number.isFinite(perPage) || perPage < 1) perPage = 25;
            if (perPage > 100) perPage = 100;
            perPage = Math.floor(perPage);
            let page = Math.max(1, Math.floor(Number(u.searchParams.get('page') || 1) || 1));

            const where = [], params = [];
            if (eventId > 0) { where.push('g.event_id = ?'); params.push(eventId); }
            if (search) {
                const like = `%${search.toLowerCase()}%`;
                where.push("(LOWER(g.recipient_name) LIKE ? OR LOWER(g.certificate_no) LIKE ? OR LOWER(COALESCE(g.client_ip,'')) LIKE ? OR LOWER(COALESCE(g.location_summary,'')) LIKE ? OR LOWER(COALESCE(g.browser_name,'')) LIKE ?)");
                params.push(like, like, like, like, like);
            }
            if (/^\d{4}-\d{2}-\d{2}$/.test(dateFrom)) { where.push('g.created_at >= ?'); params.push(`${dateFrom} 00:00:00`); }
            if (/^\d{4}-\d{2}-\d{2}$/.test(dateTo)) { where.push('g.created_at <= ?'); params.push(`${dateTo} 23:59:59`); }
            const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';

            const baseSelectSql = `
                SELECT g.*, e.code AS event_code, e.title AS event_title, e.status AS event_status,
                    (SELECT COUNT(*) FROM download_requests dr WHERE dr.generation_id=g.id AND dr.format='pdf') AS pdf_downloads,
                    (SELECT COUNT(*) FROM download_requests dr WHERE dr.generation_id=g.id AND dr.format='png') AS png_downloads
                FROM certificate_generations g
                INNER JOIN events e ON e.id = g.event_id
                ${whereSql}
                ORDER BY ${orderSql}
            `;

            if (fmt === 'csv') {
                const rows = db.prepare(`${baseSelectSql} LIMIT 50000`).all(...params);
                const header = ['ID', 'Tarih / Saat', 'Etkinlik', 'Belge No', 'Ad Soyad', 'IP Adresi', 'Tarayıcı', 'İşletim Sistemi', 'Cihaz', 'Konum', 'Saat Dilimi', 'Dil', 'Enlem', 'Boylam', 'PDF İndirme', 'PNG İndirme'].map(csvCell).join(';');
                const lines = rows.map((r) => [
                    r.id, r.created_at, r.event_title, r.certificate_no, r.recipient_name, r.client_ip,
                    r.browser_name, r.os_name, r.device_type, r.location_summary, r.client_timezone,
                    r.client_language, r.geo_lat, r.geo_lon, r.pdf_downloads, r.png_downloads,
                ].map(csvCell).join(';'));
                const csv = '\uFEFF' + [header, ...lines].join('\r\n');
                res.writeHead(200, {
                    'Content-Type': 'text/csv; charset=utf-8',
                    'Content-Disposition': `attachment; filename="genctek_sertifika_raporu_${eventId || 'tum'}.csv"`,
                    'Cache-Control': 'no-store',
                });
                res.end(csv);
                return;
            }

            const sumRow = db.prepare(`
                SELECT
                    COUNT(*) AS total_generations,
                    COUNT(DISTINCT CASE WHEN g.client_ip IS NOT NULL AND g.client_ip != '' THEN g.client_ip END) AS unique_ips,
                    COALESCE(SUM((SELECT COUNT(*) FROM download_requests dr WHERE dr.generation_id=g.id AND dr.format='pdf')), 0) AS total_pdf,
                    COALESCE(SUM((SELECT COUNT(*) FROM download_requests dr WHERE dr.generation_id=g.id AND dr.format='png')), 0) AS total_png
                FROM certificate_generations g
                INNER JOIN events e ON e.id = g.event_id
                ${whereSql}
            `).get(...params) || {};

            const total = Number(sumRow.total_generations || 0);
            const totalPages = Math.max(1, Math.ceil(total / perPage));
            if (page > totalPages) page = totalPages;
            const offset = (page - 1) * perPage;

            const rows = db.prepare(`${baseSelectSql} LIMIT ${perPage} OFFSET ${offset}`).all(...params);
            return sendJson(res, 200, {
                success: true,
                summary: {
                    total_generations: total,
                    total_pdf: Number(sumRow.total_pdf || 0),
                    total_png: Number(sumRow.total_png || 0),
                    unique_ips: Number(sumRow.unique_ips || 0),
                },
                pagination: {
                    page,
                    per_page: perPage,
                    total,
                    total_pages: totalPages,
                    from: total > 0 ? offset + 1 : 0,
                    to: total > 0 ? Math.min(total, offset + rows.length) : 0,
                },
                sort: { sort_by: sortBy, sort_dir: sortDir },
                records: rows,
            });
        }

        if (pathname === '/api/google_font.php') {
            const family = (u.searchParams.get('family') || '').trim();
            const weight = u.searchParams.get('weight') === '700' ? '700' : '400';
            if (!/^[A-Za-z0-9 \-]{2,60}$/.test(family)) return sendJson(res, 400, { success: false, error: 'Geçersiz Google Font aile adı.' });
            const catPath = path.join(ROOT, 'assets', 'fonts', 'catalog.json');
            if (fs.existsSync(catPath)) {
                const cat = JSON.parse(fs.readFileSync(catPath, 'utf8'));
                const hit = cat.find((x) => x.id.toLowerCase() === family.toLowerCase());
                if (hit) {
                    const abs = path.join(ROOT, weight === '700' && hit.bold ? hit.bold : hit.regular);
                    if (fs.existsSync(abs)) { res.writeHead(200, { 'Content-Type': 'font/ttf', 'Cache-Control': 'public, max-age=31536000' }); fs.createReadStream(abs).pipe(res); return; }
                }
            }
            const fontCacheDir = path.join(ROOT, 'storage', 'fonts');
            fs.mkdirSync(fontCacheDir, { recursive: true });
            const cachePath = path.join(fontCacheDir, `${family.replace(/[^A-Za-z0-9]+/g, '')}-${weight}.ttf`);
            if (fs.existsSync(cachePath) && fs.statSync(cachePath).size > 1000) {
                res.writeHead(200, { 'Content-Type': 'font/ttf', 'Cache-Control': 'public, max-age=604800' }); fs.createReadStream(cachePath).pipe(res); return;
            }
            try {
                const ua = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/534.30 (KHTML, like Gecko) Version/4.0 Safari/534.30';
                let cssRes = await fetch(`https://fonts.googleapis.com/css2?family=${encodeURIComponent(family)}:wght@${weight}`, { headers: { 'User-Agent': ua } });
                if (!cssRes.ok && weight === '700') cssRes = await fetch(`https://fonts.googleapis.com/css2?family=${encodeURIComponent(family)}:wght@400`, { headers: { 'User-Agent': ua } });
                if (!cssRes.ok) return sendJson(res, 404, { success: false, error: `Google Fonts arşivinde "${family}" bulunamadı.` });
                const css = await cssRes.text();
                const m = css.match(/url\((https:\/\/fonts\.gstatic\.com\/[^)]+\.ttf)\)/i);
                if (!m) return sendJson(res, 404, { success: false, error: `"${family}" için statik TTF bulunamadı.` });
                const ttfBuf = Buffer.from(await (await fetch(m[1])).arrayBuffer());
                fs.writeFileSync(cachePath, ttfBuf);
                res.writeHead(200, { 'Content-Type': 'font/ttf', 'Cache-Control': 'public, max-age=604800' }); res.end(ttfBuf); return;
            } catch (err) {
                return sendJson(res, 502, { success: false, error: `Google Fonts bağlantısı kurulamadı (${err.message}).` });
            }
        }

        if (pathname === '/api/template_file.php') {
            const tok = (u.searchParams.get('token') || '').trim();
            const tplId = Number(u.searchParams.get('template_id') || 0);
            let row = null;
            if (tok) {
                if (!/^[a-f0-9]{64}$/.test(tok)) { res.writeHead(400); res.end('Bad token'); return; }
                row = db.prepare(`SELECT dt.expires_at_ts, e.status AS event_status, e.publish_start_at, e.publish_end_at, t.storage_filename, t.file_mime, t.is_active
                    FROM download_tokens dt INNER JOIN certificate_generations g ON g.id=dt.generation_id
                    INNER JOIN events e ON e.id=g.event_id INNER JOIN certificate_templates t ON t.id=g.template_id
                    WHERE dt.token_hash=? LIMIT 1`).get(hmac(tok));
                if (!row) { res.writeHead(404); res.end('Not found'); return; }
                if (Number(row.expires_at_ts) <= Math.floor(Date.now() / 1000)) { res.writeHead(410); res.end('Expired'); return; }
                const pub = evaluateEventPublication(row);
                if (!pub.is_live || Number(row.is_active) !== 1) { res.writeHead(pub.http_status !== 200 ? pub.http_status : 403); res.end(pub.message); return; }
            } else if (tplId > 0) {
                if (!sess.admin) { res.writeHead(401); res.end('Unauthorized'); return; }
                row = db.prepare('SELECT storage_filename, file_mime FROM certificate_templates WHERE id=? LIMIT 1').get(tplId);
                if (!row || !row.storage_filename) { res.writeHead(404); res.end('Not found'); return; }
            } else { res.writeHead(401); res.end('Unauthorized'); return; }
            const abs = path.join(TEMPLATE_STORAGE_DIR, path.basename(row.storage_filename));
            if (!fs.existsSync(abs)) { res.writeHead(404); res.end('Missing file'); return; }
            res.writeHead(200, { 'Content-Type': row.file_mime || 'application/octet-stream', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' });
            fs.createReadStream(abs).pipe(res); return;
        }

        if (pathname === '/api/templates.php') {
            if (!sess.admin) return sendJson(res, 401, { success: false, error: 'Yönetici oturumu gereklidir.' });
            if (req.method === 'GET') {
                const rows = db.prepare('SELECT * FROM certificate_templates WHERE is_active=1 ORDER BY is_default DESC, id ASC').all();
                return sendJson(res, 200, {
                    success: true,
                    templates: rows.map((r) => ({
                        id: r.id, name: r.name, orientation: r.orientation, file_type: r.file_type,
                        has_file: Boolean(r.storage_filename),
                        preview_file_url: r.storage_filename ? `${APP_URL}/api/template_file.php?template_id=${r.id}` : null,
                        layout: JSON.parse(r.layout_json || '{}'), is_default: Number(r.is_default) === 1,
                    })),
                });
            }
            if (req.headers['x-csrf-token'] !== sess.csrf) return sendJson(res, 403, { success: false, error: 'CSRF başarısız.' });
            const rawBuf = await readBody(req);
            const ct = req.headers['content-type'] || '';
            const { fields, files } = ct.includes('multipart/form-data') ? parseMultipart(rawBuf, ct) : { fields: JSON.parse(rawBuf.toString('utf8') || '{}'), files: {} };

            if (fields.action === 'delete') {
                const delId = Number(fields.id || 0);
                if (delId <= 0) return sendJson(res, 400, { success: false, error: 'Geçersiz şablon kimliği.' });
                const tpl = db.prepare('SELECT id, storage_filename FROM certificate_templates WHERE id=? LIMIT 1').get(delId);
                if (!tpl) return sendJson(res, 404, { success: false, error: 'Şablon bulunamadı.' });
                const usedCount = Number(db.prepare('SELECT COUNT(*) AS c FROM certificate_generations WHERE template_id=?').get(delId).c);
                if (usedCount > 0) {
                    db.prepare('UPDATE certificate_templates SET is_active=0, is_default=0 WHERE id=?').run(delId);
                    logAudit('template_deactivated', 'certificate_template', delId, { soft_delete: true }, sess.admin.id, ip);
                    return sendJson(res, 200, { success: true, message: 'Şablon kaldırıldı (geçmiş sertifika kayıtları korundu).' });
                }
                db.prepare('DELETE FROM certificate_templates WHERE id=?').run(delId);
                if (tpl.storage_filename) {
                    const abs = path.join(TEMPLATE_STORAGE_DIR, path.basename(tpl.storage_filename));
                    if (fs.existsSync(abs)) try { fs.unlinkSync(abs); } catch (_) {}
                }
                logAudit('template_deleted', 'certificate_template', delId, { hard_delete: true }, sess.admin.id, ip);
                return sendJson(res, 200, { success: true, message: 'Tasarım şablonu kalıcı olarak kaldırıldı.' });
            }

            const id = Number(fields.id || 0);
            const existing = id > 0 ? db.prepare('SELECT * FROM certificate_templates WHERE id=?').get(id) : null;
            let fileType = existing?.file_type || 'none', storageName = existing?.storage_filename || null, fileMime = existing?.file_mime || null, fSize = existing?.file_size_bytes || null, pdfPages = existing?.pdf_page_count || null, ow = existing?.original_width_px || null, oh = existing?.original_height_px || null;
            if (files.template_file && files.template_file.buffer.length > 0) {
                const check = validateTemplateUpload(files.template_file);
                if (!check.valid) return sendJson(res, 400, { success: false, error: check.error });
                storageName = `${crypto.randomBytes(24).toString('hex')}.${check.ext}`;
                fs.writeFileSync(path.join(TEMPLATE_STORAGE_DIR, storageName), files.template_file.buffer);
                fileType = check.file_type; fileMime = check.mime; fSize = check.size; pdfPages = check.pdf_pages; ow = check.w; oh = check.h;
            }
            const orient = fields.orientation === 'portrait' ? 'portrait' : 'landscape';
            const wMm = orient === 'portrait' ? 210 : 297, hMm = orient === 'portrait' ? 297 : 210;
            const isDef = fields.is_default === '1' || fields.is_default === true ? 1 : 0;
            if (isDef) db.exec('UPDATE certificate_templates SET is_default=0');
            let savedId = id;
            if (existing) {
                db.prepare("UPDATE certificate_templates SET name=?, orientation=?, file_type=?, width_mm=?, height_mm=?, storage_filename=?, file_mime=?, file_size_bytes=?, pdf_page_count=?, original_width_px=?, original_height_px=?, layout_json=?, is_default=?, updated_at=datetime('now','localtime') WHERE id=?")
                    .run(fields.name, orient, fileType, wMm, hMm, storageName, fileMime, fSize, pdfPages, ow, oh, fields.layout_json, isDef, id);
            } else {
                const r = db.prepare('INSERT INTO certificate_templates (name, orientation, file_type, width_mm, height_mm, dpi, storage_filename, file_mime, file_size_bytes, pdf_page_count, original_width_px, original_height_px, layout_json, is_default, is_active, created_by) VALUES (?,?,?,?,?,300,?,?,?,?,?,?,?,?,1,?)')
                    .run(fields.name, orient, fileType, wMm, hMm, storageName, fileMime, fSize, pdfPages, ow, oh, fields.layout_json, isDef, sess.admin.id);
                savedId = Number(r.lastInsertRowid);
            }
            return sendJson(res, 200, { success: true, message: 'Şablon kaydedildi.', template: { id: savedId } });
        }

        if (pathname === '/api/admins.php') {
            if (!sess.admin) return sendJson(res, 401, { success: false, error: 'Yönetici oturumu gereklidir.' });
            if (req.method === 'GET') {
                const rows = sess.admin.role === 'superadmin'
                    ? db.prepare('SELECT id, username, email, full_name, role, is_active, last_login_at, created_at FROM admins ORDER BY id ASC').all()
                    : db.prepare("SELECT id, username, email, full_name, role, is_active, last_login_at, created_at FROM admins WHERE role != 'superadmin' ORDER BY id ASC").all();
                return sendJson(res, 200, {
                    success: true,
                    can_manage_users: sess.admin.role === 'superadmin',
                    current_admin: { id: sess.admin.id, username: sess.admin.username, role: sess.admin.role },
                    admins: rows.map((r) => ({ ...r, is_active: Number(r.is_active) === 1 })),
                });
            }
            if (req.headers['x-csrf-token'] !== sess.csrf) return sendJson(res, 403, { success: false, error: 'CSRF başarısız.' });
            const body = JSON.parse((await readBody(req)).toString('utf8') || '{}');

            if (body.action === 'create') {
                if (sess.admin.role !== 'superadmin') return sendJson(res, 403, { success: false, error: 'Yeni yönetici eklemek için süper yönetici yetkisi gereklidir.' });
                const fullName = String(body.full_name || '').trim();
                const username = String(body.username || '').trim();
                const email = String(body.email || '').trim();
                const password = String(body.password || '');
                const role = body.role === 'superadmin' ? 'superadmin' : 'editor';
                if (fullName.length < 2) return sendJson(res, 400, { success: false, error: 'Ad soyad en az 2 karakter olmalıdır.' });
                if (!/^[A-Za-z0-9._\-]{3,50}$/.test(username)) return sendJson(res, 400, { success: false, error: 'Geçersiz kullanıcı adı (3-50 karakter, harf/rakam/._-).' });
                if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return sendJson(res, 400, { success: false, error: 'Geçerli bir e-posta adresi giriniz.' });
                if (password.length < 8) return sendJson(res, 400, { success: false, error: 'Parola en az 8 karakter olmalıdır.' });
                const dup = db.prepare('SELECT id FROM admins WHERE LOWER(username)=LOWER(?) OR LOWER(email)=LOWER(?) LIMIT 1').get(username, email);
                if (dup) return sendJson(res, 409, { success: false, error: 'Bu kullanıcı adı veya e-posta adresi zaten kayıtlı.' });
                const r = db.prepare('INSERT INTO admins (username, email, full_name, password_hash, role, is_active) VALUES (?, ?, ?, ?, ?, 1)')
                    .run(username, email, fullName.slice(0, 150), hashPassword(password), role);
                logAudit('admin_created', 'admin', Number(r.lastInsertRowid), { role }, sess.admin.id, ip);
                return sendJson(res, 201, { success: true, message: 'Yeni yönetici hesabı oluşturuldu.', admin_id: Number(r.lastInsertRowid) });
            }

            if (body.action === 'update') {
                const targetId = Number(body.id || 0) > 0 ? Number(body.id) : sess.admin.id;
                const fullName = String(body.full_name || '').trim();
                const username = String(body.username || '').trim();
                const email = String(body.email || '').trim();
                if (targetId !== sess.admin.id && sess.admin.role !== 'superadmin') {
                    return sendJson(res, 403, { success: false, error: 'Başka bir yöneticinin bilgilerini güncellemek için süper yönetici yetkisi gereklidir.' });
                }
                if (fullName.length < 2) return sendJson(res, 400, { success: false, error: 'Ad soyad en az 2 karakter olmalıdır.' });
                if (!/^[A-Za-z0-9._\-]{3,50}$/.test(username)) return sendJson(res, 400, { success: false, error: 'Geçersiz kullanıcı adı (3-50 karakter, harf/rakam/._-).' });
                if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return sendJson(res, 400, { success: false, error: 'Geçerli bir e-posta adresi giriniz.' });
                const target = db.prepare('SELECT id, role FROM admins WHERE id=? LIMIT 1').get(targetId);
                if (!target) return sendJson(res, 404, { success: false, error: 'Yönetici hesabı bulunamadı.' });
                let nextRole = target.role;
                if (sess.admin.role === 'superadmin' && body.role !== undefined) {
                    const reqRole = body.role === 'superadmin' ? 'superadmin' : 'editor';
                    if (target.role === 'superadmin' && reqRole !== 'superadmin') {
                        const sc = Number(db.prepare("SELECT COUNT(*) AS c FROM admins WHERE role='superadmin' AND is_active=1").get().c);
                        if (sc <= 1) return sendJson(res, 400, { success: false, error: 'Sistemdeki son aktif süper yönetici rolü düşürülemez.' });
                    }
                    nextRole = reqRole;
                }
                const dup = db.prepare('SELECT id FROM admins WHERE (LOWER(username)=LOWER(?) OR LOWER(email)=LOWER(?)) AND id != ? LIMIT 1').get(username, email, targetId);
                if (dup) return sendJson(res, 409, { success: false, error: 'Bu kullanıcı adı veya e-posta adresi başka bir hesapta kayıtlı.' });
                const safeName = fullName.slice(0, 150);
                db.prepare("UPDATE admins SET full_name=?, username=?, email=?, role=?, updated_at=datetime('now','localtime') WHERE id=?")
                    .run(safeName, username, email, nextRole, targetId);
                if (targetId === sess.admin.id) {
                    sess.admin.full_name = safeName;
                    sess.admin.username = username;
                    sess.admin.role = nextRole;
                }
                logAudit('admin_updated', 'admin', targetId, { self: targetId === sess.admin.id, role: nextRole }, sess.admin.id, ip);
                return sendJson(res, 200, {
                    success: true,
                    message: 'Kullanıcı bilgileri güncellendi.',
                    admin: { id: targetId, full_name: safeName, username, email, role: nextRole },
                });
            }

            if (body.action === 'change_password') {
                const targetId = Number(body.id || 0) > 0 ? Number(body.id) : sess.admin.id;
                const currentPass = String(body.current_password || '');
                const newPass = String(body.new_password || '');
                if (targetId !== sess.admin.id && sess.admin.role !== 'superadmin') {
                    return sendJson(res, 403, { success: false, error: 'Başka bir yöneticinin parolasını değiştirmek için süper yönetici yetkisi gereklidir.' });
                }
                if (newPass.length < 8) return sendJson(res, 400, { success: false, error: 'Yeni parola en az 8 karakter olmalıdır.' });
                const target = db.prepare('SELECT id, password_hash FROM admins WHERE id=? LIMIT 1').get(targetId);
                if (!target) return sendJson(res, 404, { success: false, error: 'Yönetici hesabı bulunamadı.' });
                if (targetId === sess.admin.id && !verifyPassword(currentPass, target.password_hash)) {
                    return sendJson(res, 401, { success: false, error: 'Mevcut parolanız hatalı.' });
                }
                db.prepare("UPDATE admins SET password_hash=?, updated_at=datetime('now','localtime') WHERE id=?").run(hashPassword(newPass), targetId);
                logAudit('admin_password_changed', 'admin', targetId, { self: targetId === sess.admin.id }, sess.admin.id, ip);
                return sendJson(res, 200, { success: true, message: 'Parola başarıyla güncellendi.' });
            }

            if (body.action === 'delete') {
                if (sess.admin.role !== 'superadmin') return sendJson(res, 403, { success: false, error: 'Yönetici silmek için süper yönetici yetkisi gereklidir.' });
                const targetId = Number(body.id || 0);
                if (targetId <= 0) return sendJson(res, 400, { success: false, error: 'Geçersiz yönetici kimliği.' });
                if (targetId === sess.admin.id) return sendJson(res, 400, { success: false, error: 'Kendi oturum açmış yönetici hesabınızı silemezsiniz.' });
                const target = db.prepare('SELECT id, role FROM admins WHERE id=? LIMIT 1').get(targetId);
                if (!target) return sendJson(res, 404, { success: false, error: 'Yönetici hesabı bulunamadı.' });
                if (target.role === 'superadmin') {
                    const sc = Number(db.prepare("SELECT COUNT(*) AS c FROM admins WHERE role='superadmin' AND is_active=1").get().c);
                    if (sc <= 1) return sendJson(res, 400, { success: false, error: 'Sistemdeki son aktif süper yönetici hesabı silinemez.' });
                }
                db.prepare('DELETE FROM admins WHERE id=?').run(targetId);
                logAudit('admin_deleted', 'admin', targetId, {}, sess.admin.id, ip);
                return sendJson(res, 200, { success: true, message: 'Yönetici hesabı silindi.' });
            }
            return sendJson(res, 400, { success: false, error: 'Bilinmeyen işlem.' });
        }

        if (pathname === '/api/events.php') {
            if (!sess.admin) return sendJson(res, 401, { success: false, error: 'Yönetici oturumu gereklidir.' });
            if (req.method === 'GET') {
                const search = (u.searchParams.get('q') || '').trim();
                const statusFilter = (u.searchParams.get('status_filter') || '').trim().toLowerCase();
                const sortMap = {
                    id: 'e.id',
                    title: 'LOWER(e.title)',
                    issue_date: 'e.issue_date',
                    status: 'e.status',
                    generation_count: 'generation_count',
                };
                const reqSortBy = (u.searchParams.get('sort_by') || 'id').trim();
                const sortBy = Object.prototype.hasOwnProperty.call(sortMap, reqSortBy) ? reqSortBy : 'id';
                const sortDir = (u.searchParams.get('sort_dir') || 'desc').toLowerCase() === 'asc' ? 'asc' : 'desc';
                const orderSql = `${sortMap[sortBy]} ${sortDir.toUpperCase()}, e.id ${sortDir.toUpperCase()}`;

                let perPage = Number(u.searchParams.get('per_page') || 10);
                if (!Number.isFinite(perPage) || perPage < 1) perPage = 10;
                if (perPage > 100) perPage = 100;
                perPage = Math.floor(perPage);
                let page = Math.max(1, Math.floor(Number(u.searchParams.get('page') || 1) || 1));

                const where = [], params = [];
                if (search) {
                    const like = `%${search.toLowerCase()}%`;
                    where.push("(LOWER(e.title) LIKE ? OR LOWER(e.code) LIKE ? OR LOWER(COALESCE(t.name,'')) LIKE ?)");
                    params.push(like, like, like);
                }
                if (['draft', 'published', 'archived'].includes(statusFilter)) {
                    where.push('e.status = ?');
                    params.push(statusFilter);
                }
                const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';

                const total = Number(db.prepare(`SELECT COUNT(*) AS c FROM events e LEFT JOIN certificate_templates t ON t.id=e.template_id ${whereSql}`).get(...params).c);
                const totalPages = Math.max(1, Math.ceil(total / perPage));
                if (page > totalPages) page = totalPages;
                const offset = (page - 1) * perPage;

                const rows = db.prepare(`SELECT e.*, t.name AS template_name, t.storage_filename AS tsf,
                    (SELECT COUNT(*) FROM certificate_generations g WHERE g.event_id=e.id) AS generation_count,
                    (SELECT COUNT(*) FROM download_requests dr INNER JOIN certificate_generations g2 ON g2.id=dr.generation_id WHERE g2.event_id=e.id AND dr.format='pdf') AS pdf_downloads,
                    (SELECT COUNT(*) FROM download_requests dr INNER JOIN certificate_generations g3 ON g3.id=dr.generation_id WHERE g3.event_id=e.id AND dr.format='png') AS png_downloads
                    FROM events e LEFT JOIN certificate_templates t ON t.id=e.template_id
                    ${whereSql}
                    ORDER BY ${orderSql}
                    LIMIT ${perPage} OFFSET ${offset}`).all(...params);
                const eventOptions = db.prepare('SELECT id, code, title FROM events ORDER BY id DESC').all();
                return sendJson(res, 200, {
                    success: true,
                    events: rows.map((r) => {
                        const pub = evaluateEventPublication(r);
                        return {
                            ...r,
                            access_code: r.access_code || '',
                            has_access_code: Boolean(r.access_code),
                            effective_status: pub.effective_status,
                            is_live: pub.is_live,
                            participant_url: `${APP_URL}/index.php?e=${encodeURIComponent(r.code)}`,
                        };
                    }),
                    event_options: eventOptions,
                    pagination: {
                        page,
                        per_page: perPage,
                        total,
                        total_pages: totalPages,
                        from: total > 0 ? offset + 1 : 0,
                        to: total > 0 ? Math.min(total, offset + rows.length) : 0,
                    },
                    sort: { sort_by: sortBy, sort_dir: sortDir },
                });
            }
            if (req.headers['x-csrf-token'] !== sess.csrf) return sendJson(res, 403, { success: false, error: 'CSRF başarısız.' });
            const body = JSON.parse((await readBody(req)).toString('utf8') || '{}');
            if (body.action === 'create') {
                const startAt = normalizeScheduleDatetime(body.publish_start_at);
                const endAt = normalizeScheduleDatetime(body.publish_end_at);
                if (startAt === false || endAt === false) return sendJson(res, 400, { success: false, error: 'Geçersiz tarih/saat biçimi.' });
                if (startAt && endAt && parseLocalDatetimeMs(endAt) <= parseLocalDatetimeMs(startAt)) {
                    return sendJson(res, 400, { success: false, error: 'Yayından kalkma tarih ve saati, yayına başlama tarih ve saatinden sonra olmalıdır.' });
                }
                const code = `GT-${new Date().getFullYear()}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
                const ac = String(body.access_code || '').trim().slice(0, 64) || null;
                db.prepare("INSERT INTO events (template_id, code, title, issue_date, access_code, publish_start_at, publish_end_at, status, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, 'draft', ?)")
                    .run(Number(body.template_id) || null, code, String(body.title || '').trim(), body.issue_date || new Date().toISOString().slice(0, 10), ac, startAt, endAt, sess.admin.id);
                return sendJson(res, 200, { success: true, message: 'Etkinlik taslak olarak oluşturuldu.', code });
            }
            if (body.action === 'update') {
                const evId = Number(body.id || 0);
                const title = String(body.title || '').trim();
                const tplId = Number(body.template_id || 0) || null;
                const issueDate = String(body.issue_date || new Date().toISOString().slice(0, 10)).trim();
                const ac = String(body.access_code || '').trim().slice(0, 64) || null;
                const startAt = normalizeScheduleDatetime(body.publish_start_at);
                const endAt = normalizeScheduleDatetime(body.publish_end_at);
                if (evId <= 0) return sendJson(res, 400, { success: false, error: 'Geçersiz etkinlik kimliği.' });
                if (!title) return sendJson(res, 400, { success: false, error: 'Etkinlik başlığı zorunludur.' });
                if (startAt === false || endAt === false) return sendJson(res, 400, { success: false, error: 'Geçersiz tarih/saat biçimi.' });
                if (startAt && endAt && parseLocalDatetimeMs(endAt) <= parseLocalDatetimeMs(startAt)) {
                    return sendJson(res, 400, { success: false, error: 'Yayından kalkma tarih ve saati, yayına başlama tarih ve saatinden sonra olmalıdır.' });
                }
                const curEv = db.prepare('SELECT id, status FROM events WHERE id=? LIMIT 1').get(evId);
                if (!curEv) return sendJson(res, 404, { success: false, error: 'Etkinlik bulunamadı.' });
                if (curEv.status === 'published') {
                    const tplRow = tplId ? db.prepare('SELECT id, storage_filename, is_active FROM certificate_templates WHERE id=? LIMIT 1').get(tplId) : null;
                    if (!tplRow || Number(tplRow.is_active) !== 1 || !tplRow.storage_filename) {
                        return sendJson(res, 400, { success: false, error: 'Yayındaki etkinlik için geçerli ve dosyası yüklü bir şablon seçilmelidir.' });
                    }
                }
                db.prepare("UPDATE events SET title=?, template_id=?, issue_date=?, access_code=?, publish_start_at=?, publish_end_at=?, updated_at=datetime('now','localtime') WHERE id=?")
                    .run(title.slice(0, 220), tplId, issueDate, ac, startAt, endAt, evId);
                logAudit('event_updated', 'event', evId, { start: startAt, end: endAt }, sess.admin.id, ip);
                return sendJson(res, 200, { success: true, message: 'Etkinlik bilgileri güncellendi.', event_id: evId });
            }
            if (body.action === 'update_schedule') {
                const evId = Number(body.id || 0);
                const startAt = normalizeScheduleDatetime(body.publish_start_at);
                const endAt = normalizeScheduleDatetime(body.publish_end_at);
                if (evId <= 0) return sendJson(res, 400, { success: false, error: 'Geçersiz etkinlik.' });
                if (startAt === false || endAt === false) return sendJson(res, 400, { success: false, error: 'Geçersiz tarih/saat biçimi.' });
                if (startAt && endAt && parseLocalDatetimeMs(endAt) <= parseLocalDatetimeMs(startAt)) {
                    return sendJson(res, 400, { success: false, error: 'Yayından kalkma tarih ve saati, yayına başlama tarih ve saatinden sonra olmalıdır.' });
                }
                db.prepare("UPDATE events SET publish_start_at=?, publish_end_at=?, updated_at=datetime('now','localtime') WHERE id=?").run(startAt, endAt, evId);
                return sendJson(res, 200, { success: true, message: 'Yayın tarih ve saat aralığı güncellendi.' });
            }
            if (body.action === 'set_status') {
                const ev = db.prepare('SELECT e.id, t.storage_filename, t.is_active FROM events e LEFT JOIN certificate_templates t ON t.id=e.template_id WHERE e.id=?').get(Number(body.id));
                if (!ev) return sendJson(res, 404, { success: false, error: 'Etkinlik bulunamadı.' });
                if (body.status === 'published' && (!ev.storage_filename || Number(ev.is_active) !== 1)) {
                    return sendJson(res, 400, { success: false, error: 'Yayımlama için geçerli bir şablon dosyası gereklidir.' });
                }
                db.prepare("UPDATE events SET status=?, updated_at=datetime('now','localtime') WHERE id=?").run(body.status, ev.id);
                return sendJson(res, 200, { success: true, message: 'Etkinlik durumu güncellendi.' });
            }
            return sendJson(res, 400, { success: false, error: 'Geçersiz işlem.' });
        }

        if (pathname === '/api/settings.php') {
            if (req.method === 'GET') return sendJson(res, 200, { success: true, branding });
            if (!sess.admin) return sendJson(res, 401, { success: false, error: 'Yönetici oturumu gereklidir.' });
            if (req.headers['x-csrf-token'] !== sess.csrf) return sendJson(res, 403, { success: false, error: 'CSRF başarısız.' });
            const rawBuf = await readBody(req);
            const ct = req.headers['content-type'] || '';
            const upsert = db.prepare("INSERT INTO settings (setting_key, setting_value, setting_group, updated_at) VALUES (?, ?, ?, datetime('now','localtime')) ON CONFLICT(setting_key) DO UPDATE SET setting_value=excluded.setting_value, updated_at=datetime('now','localtime')");
            if (ct.includes('multipart/form-data')) {
                const { files } = parseMultipart(rawBuf, ct);
                const f = files.logo;
                if (!f || !f.buffer.length) return sendJson(res, 400, { success: false, error: 'Logo dosyası seçilmedi.' });
                const ext = path.extname(f.filename).slice(1).toLowerCase();
                if (!['png', 'svg', 'webp', 'jpg', 'jpeg'].includes(ext)) return sendJson(res, 400, { success: false, error: 'Geçersiz logo formatı.' });
                const fname = `logo-${crypto.randomBytes(12).toString('hex')}.${ext}`;
                fs.writeFileSync(path.join(BRANDING_UPLOAD_DIR, fname), f.buffer);
                upsert.run('brand_logo_path', `uploads/branding/${fname}`, 'branding');
                return sendJson(res, 200, { success: true, message: 'Onaylı logo yüklendi.' });
            }
            const body = JSON.parse(rawBuf.toString('utf8') || '{}');
            if (body.action === 'remove_logo') { upsert.run('brand_logo_path', '', 'branding'); return sendJson(res, 200, { success: true, message: 'Logo kaldırıldı.' }); }
            for (const k of ['theme_primary', 'theme_secondary', 'theme_accent_cyan', 'theme_accent_orange', 'theme_background', 'theme_palette_source']) {
                if (body[k]) upsert.run(k, String(body[k]), 'theme');
            }
            if (body.institution_name) upsert.run('institution_name', String(body.institution_name).trim(), 'branding');
            if (body.kvkk_notice_title !== undefined) upsert.run('kvkk_notice_title', String(body.kvkk_notice_title).trim(), 'legal');
            if (body.kvkk_notice_text !== undefined) upsert.run('kvkk_notice_text', String(body.kvkk_notice_text).trim(), 'legal');
            return sendJson(res, 200, { success: true, message: 'Ayarlar kaydedildi.' });
        }

        if (pathname === '/api/generate.php') {
            if (req.method === 'GET') {
                const code = (u.searchParams.get('e') || '').trim();
                if (code) {
                    const r = db.prepare(`SELECT e.*, t.orientation, t.file_type, t.layout_json, t.storage_filename, t.is_active AS tpl_active
                        FROM events e LEFT JOIN certificate_templates t ON t.id=e.template_id WHERE e.code=? LIMIT 1`).get(code);
                    if (!r) return sendJson(res, 404, { success: false, error: 'Sertifika bağlantısı bulunamadı.' });
                    const pub = evaluateEventPublication(r);
                    if (!pub.is_live) return sendJson(res, pub.http_status, { success: false, error: pub.message, effective_status: pub.effective_status });
                    return sendJson(res, 200, { success: true, event: { code: r.code, title: r.title, category: r.category, issue_date: r.issue_date, publish_start_at: r.publish_start_at, publish_end_at: r.publish_end_at, requires_access_code: Boolean(r.access_code), orientation: r.orientation, file_type: r.file_type, layout: JSON.parse(r.layout_json || '{}') } });
                }
                const rows = db.prepare(`SELECT e.code, e.title, e.category, e.issue_date, e.access_code, e.publish_start_at, e.publish_end_at, e.status, t.orientation, t.file_type, t.layout_json
                    FROM events e INNER JOIN certificate_templates t ON t.id=e.template_id
                    WHERE e.status='published' AND t.is_active=1 AND t.storage_filename IS NOT NULL AND t.storage_filename!='' ORDER BY e.id ASC`).all()
                    .filter((r) => evaluateEventPublication(r).is_live);
                return sendJson(res, 200, { success: true, events: rows.map((r) => ({ ...r, requires_access_code: Boolean(r.access_code), layout: JSON.parse(r.layout_json || '{}') })) });
            }

            const lim = rateLimitCheck('cert_generate_ip', ip, GENERATE_MAX_REQ, GENERATE_WINDOW_SEC);
            if (!lim.allowed) return sendJson(res, 429, { success: false, error: 'Çok fazla üretim isteği. Lütfen bekleyin.', retry_after: lim.retryAfter });
            const body = JSON.parse((await readBody(req)).toString('utf8') || '{}');
            for (const f of ['email', 'recipient_email', 'phone', 'tc', 'tckn', 'recipient_tc']) {
                if (body[f]) return sendJson(res, 400, { success: false, error: 'Yalnızca ad soyad kabul edilir.' });
            }
            const name = String(body.recipient_name || '').trim().replace(/\s+/g, ' ');
            if (name.length < 3 || name.length > 120 || !/^[\p{L}\s.\-']+$/u.test(name)) {
                return sendJson(res, 400, { success: false, error: 'Geçerli bir ad soyad giriniz.' });
            }
            const profanityErr = checkRecipientProfanity(name);
            if (profanityErr) {
                return sendJson(res, 400, { success: false, error: profanityErr });
            }
            const ev = db.prepare(`SELECT e.id AS event_id, e.code, e.title, e.issue_date, e.access_code, e.publish_start_at, e.publish_end_at, e.status, t.id AS template_id, t.orientation, t.file_type, t.storage_filename, t.layout_json, t.is_active AS tpl_active
                FROM events e LEFT JOIN certificate_templates t ON t.id=e.template_id WHERE e.code=? LIMIT 1`).get(String(body.event_code || '').trim());
            if (!ev) return sendJson(res, 404, { success: false, error: 'Etkinlik bulunamadı.' });
            const evPub = evaluateEventPublication(ev);
            if (!evPub.is_live) return sendJson(res, evPub.http_status, { success: false, error: evPub.message, effective_status: evPub.effective_status });
            if (ev.access_code) {
                const provided = String(body.access_code || '').trim().toLowerCase();
                if (!provided || provided !== String(ev.access_code).trim().toLowerCase()) {
                    return sendJson(res, 403, { success: false, error: 'Bu etkinlik için geçerli erişim kodunu giriniz.' });
                }
            }

            const clientMeta = collectClientMeta(req, body);
            const clientKey = String(body.idempotency_key || '').trim();
            const dedupKey = clientKey
                ? hmac(`idem|${ev.event_id}|${clientKey}`)
                : hmac(`auto|${ev.event_id}|${name.toLocaleLowerCase('tr-TR')}|${ip}|${Math.floor(Date.now() / 60000)}`);

            let genId, certNo, verCode, deduplicated = false;
            try {
                const nextSeq = Number(db.prepare('SELECT COALESCE(MAX(id),0)+1 AS n FROM certificate_generations').get().n);
                certNo = `MEB-GT-${new Date().getFullYear()}-${String(nextSeq).padStart(6, '0')}`;
                verCode = `GT-${new Date().getFullYear()}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
                const r = db.prepare(`INSERT INTO certificate_generations (
                    event_id, template_id, dedup_key, certificate_no, verification_code, recipient_name,
                    client_ip, user_agent, browser_name, os_name, device_type, client_timezone, client_language,
                    geo_city, geo_region, geo_country, geo_lat, geo_lon, location_source, location_summary, status
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ready')`).run(
                    ev.event_id, ev.template_id, dedupKey, certNo, verCode, name,
                    clientMeta.client_ip, clientMeta.user_agent, clientMeta.browser_name, clientMeta.os_name, clientMeta.device_type,
                    clientMeta.client_timezone, clientMeta.client_language, clientMeta.geo_city, clientMeta.geo_region, clientMeta.geo_country,
                    clientMeta.geo_lat, clientMeta.geo_lon, clientMeta.location_source, clientMeta.location_summary
                );
                genId = Number(r.lastInsertRowid);
                rateLimitHit('cert_generate_ip', ip, GENERATE_WINDOW_SEC);
                logAudit('certificate_generated', 'certificate_generation', genId, { event_id: ev.event_id }, null, ip);
            } catch (err) {
                const ex = db.prepare('SELECT id, certificate_no, verification_code FROM certificate_generations WHERE event_id=? AND dedup_key=? LIMIT 1').get(ev.event_id, dedupKey);
                if (!ex) throw err;
                genId = ex.id; certNo = ex.certificate_no; verCode = ex.verification_code; deduplicated = true;
            }

            const rawToken = crypto.randomBytes(32).toString('hex');
            const expiresTs = Math.floor(Date.now() / 1000) + TOKEN_TTL_SEC;
            db.prepare('INSERT INTO download_tokens (generation_id, token_hash, expires_at_ts) VALUES (?, ?, ?)').run(genId, hmac(rawToken), expiresTs);

            return sendJson(res, deduplicated ? 200 : 201, {
                success: true, deduplicated, generation_id: genId, certificate_no: certNo, verification_code: verCode,
                token: rawToken, expires_at_ts: expiresTs,
                download_page_url: `${APP_URL}/download.php?token=${rawToken}`,
                template_file_url: `${APP_URL}/api/template_file.php?token=${rawToken}`,
                event: { code: ev.code, title: ev.title, issue_date: ev.issue_date },
                template: { orientation: ev.orientation, file_type: ev.file_type, layout: JSON.parse(ev.layout_json || '{}') },
            });
        }

        if (pathname === '/api/download.php') {
            const resolveTok = (rawTok) => {
                if (!/^[a-f0-9]{64}$/.test(rawTok)) return { err: [400, 'Geçersiz belirteç.'] };
                const r = db.prepare(`SELECT dt.id AS token_id, dt.expires_at_ts, g.id AS generation_id, g.certificate_no, g.verification_code, g.recipient_name,
                    e.code AS event_code, e.title AS event_title, e.issue_date AS event_issue_date, e.publish_start_at, e.publish_end_at, e.status AS event_status,
                    t.orientation, t.file_type, t.layout_json, t.is_active AS tpl_active
                    FROM download_tokens dt INNER JOIN certificate_generations g ON g.id=dt.generation_id
                    INNER JOIN events e ON e.id=g.event_id INNER JOIN certificate_templates t ON t.id=g.template_id
                    WHERE dt.token_hash=? LIMIT 1`).get(hmac(rawTok));
                if (!r) return { err: [404, 'İndirme bağlantısı bulunamadı.'] };
                if (Number(r.expires_at_ts) <= Math.floor(Date.now() / 1000)) return { err: [410, 'İndirme bağlantısının süresi dolmuştur.'] };
                const pub = evaluateEventPublication(r);
                if (!pub.is_live) return { err: [pub.http_status, pub.message] };
                return { row: r };
            };

            if (req.method === 'GET') {
                const tok = (u.searchParams.get('token') || '').trim();
                const { err, row } = resolveTok(tok);
                if (err) return sendJson(res, err[0], { success: false, error: err[1] });
                return sendJson(res, 200, {
                    success: true, generation_id: row.generation_id, certificate_no: row.certificate_no, verification_code: row.verification_code,
                    recipient_name: row.recipient_name, expires_at_ts: row.expires_at_ts,
                    template_file_url: `${APP_URL}/api/template_file.php?token=${tok}`,
                    event: { code: row.event_code, title: row.event_title, issue_date: row.event_issue_date },
                    template: { orientation: row.orientation, file_type: row.file_type, layout: JSON.parse(row.layout_json || '{}') },
                });
            }

            const body = JSON.parse((await readBody(req)).toString('utf8') || '{}');
            const fmt = String(body.format || '').toLowerCase();
            if (!['pdf', 'png'].includes(fmt)) return sendJson(res, 400, { success: false, error: 'Geçersiz format.' });
            const tok = String(body.token || '').trim();
            const { err, row } = resolveTok(tok);
            if (err) return sendJson(res, err[0], { success: false, error: err[1] });
            const dr = db.prepare('INSERT INTO download_requests (generation_id, token_id, format) VALUES (?, ?, ?)').run(row.generation_id, row.token_id, fmt);
            logAudit('certificate_downloaded', 'download_request', Number(dr.lastInsertRowid), { generation_id: row.generation_id, format: fmt }, null, ip);
            return sendJson(res, 200, {
                success: true, download_request_id: Number(dr.lastInsertRowid), format: fmt,
                generation_id: row.generation_id, certificate_no: row.certificate_no, verification_code: row.verification_code,
                recipient_name: row.recipient_name, expires_at_ts: row.expires_at_ts,
                template_file_url: `${APP_URL}/api/template_file.php?token=${tok}`,
                event: { code: row.event_code, title: row.event_title, issue_date: row.event_issue_date },
                template: { orientation: row.orientation, file_type: row.file_type, layout: JSON.parse(row.layout_json || '{}') },
            });
        }

        res.writeHead(404); res.end('Not found');
    } catch (err) {
        sendJson(res, 500, { success: false, error: err.message || 'Sunucu hatası' });
    }
});

seedLocalDemoData().then(() => {
    server.listen(PORT, HOST, () => {
        console.log(`GençTek Sertifika Otomasyonu (Portal Teması + Raporlama) çalışıyor: ${APP_URL}`);
        console.log(`Yönetici Girişi: ${APP_URL}/admin/login.php (admin / Genctek2026!Strong)`);
    });
});
