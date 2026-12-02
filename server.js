const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const express = require('express');
const multer = require('multer');

const db = require('./src/db');
const { categories, materials, dirtLevels, services, handovers, damageLevels, statuses } = require('./src/config');
const { orderCode, addDaysWIB, calcPrice } = require('./src/helpers');
const views = require('./src/views');

const PORT = process.env.PORT || 3000;
const ADMIN_USER = process.env.ADMIN_USER || 'admin';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';
const uploadDir = process.env.UPLOAD_DIR || path.join(__dirname, 'uploads');
fs.mkdirSync(uploadDir, { recursive: true });

const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(express.urlencoded({ extended: false, limit: '50kb' }));
app.use('/static', express.static(path.join(__dirname, 'public'), { maxAge: '1h' }));

// ---------- Upload foto ----------
const EXT = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/heic': '.heic', 'image/heif': '.heif' };
const upload = multer({
  storage: multer.diskStorage({
    destination: uploadDir,
    filename: (req, file, cb) => cb(null, crypto.randomUUID() + (EXT[file.mimetype] || '.jpg')),
  }),
  limits: { fileSize: 15 * 1024 * 1024, files: 3, fields: 10 },
  fileFilter: (req, file, cb) => cb(null, Boolean(EXT[file.mimetype])),
});
const photoFields = upload.fields([
  { name: 'photo_top', maxCount: 1 },
  { name: 'photo_left', maxCount: 1 },
  { name: 'photo_right', maxCount: 1 },
]);

// Batas sederhana anti-spam: maks 10 pesanan per IP per jam
const hits = new Map();
function rateLimit(req, res, next) {
  const now = Date.now();
  const list = (hits.get(req.ip) || []).filter((t) => now - t < 3600_000);
  if (list.length >= 10) return res.status(429).send(views.simplePage('Terlalu banyak pesanan', 'Coba lagi nanti atau hubungi kami via WhatsApp.'));
  list.push(now);
  hits.set(req.ip, list);
  next();
}

const publicUrl = (req) => (process.env.PUBLIC_URL || `${req.protocol}://${req.get('host')}`).replace(/\/$/, '');

// ---------- Halaman customer ----------
app.get('/', (req, res) => {
  res.send(views.layout('Pesan cuci sepatu', views.orderForm()));
});

app.post('/pesan', rateLimit, (req, res) => {
  photoFields(req, res, (err) => {
    const files = req.files || {};
    const cleanup = () => Object.values(files).flat().forEach((f) => fs.unlink(f.path, () => {}));
    const body = req.body || {};
    const errors = [];

    if (err) errors.push(err.code === 'LIMIT_FILE_SIZE' ? 'Ukuran foto maksimal 15 MB per foto.' : 'Gagal mengunggah foto, coba lagi.');
    const name = String(body.name || '').trim().slice(0, 80);
    const phone = String(body.phone || '').trim().slice(0, 20);
    const notes = String(body.notes || '').trim().slice(0, 500);
    if (!name) errors.push('Nama wajib diisi.');
    if (String(phone).replace(/\D/g, '').length < 9) errors.push('Nomor WhatsApp tidak valid.');
    const cat = categories[body.category];
    const needsMaterial = cat && cat.needsMaterial !== false;
    const handover = handovers[body.handover] ? body.handover : 'jam';
    const address = String(body.address || '').trim().slice(0, 300);
    if (!cat) errors.push('Pilih jenis cucian.');
    if (needsMaterial && !materials[body.material]) errors.push('Pilih bahan sepatu.');
    if (!dirtLevels[body.dirt_level]) errors.push('Pilih tingkat kotor sepatu.');
    if (!services[body.service]) errors.push('Pilih waktu pengerjaan.');
    if (handovers[handover].needsAddress && !address) errors.push('Isi alamat untuk antar/ambil di luar jam operasional.');
    for (const [f, l] of [['photo_top', 'atas'], ['photo_left', 'kiri'], ['photo_right', 'kanan']]) {
      if (!files[f]?.[0]) errors.push(`Foto ${l} wajib diunggah (format JPG/PNG/WEBP/HEIC).`);
    }

    if (errors.length) {
      cleanup();
      return res.status(400).send(views.layout('Pesan cuci sepatu', views.orderForm({ values: body, errors })));
    }

    const choice = {
      category: body.category,
      material: needsMaterial ? body.material : '',
      dirt_level: String(body.dirt_level),
      service: body.service,
      handover,
    };
    const order = db.createOrder({
      code: orderCode(),
      name, phone, notes,
      ...choice,
      address: handovers[handover].needsAddress ? address : address || null,
      base_price: calcPrice(choice).total,
      photo_top: files.photo_top[0].filename,
      photo_left: files.photo_left[0].filename,
      photo_right: files.photo_right[0].filename,
    });
    res.redirect(303, `/pesanan/${order.code}?baru=1`);
  });
});

app.get('/pesanan/:code', (req, res) => {
  const o = db.getByCode(req.params.code.toUpperCase());
  if (!o) return res.status(404).send(views.simplePage('Pesanan tidak ditemukan', 'Periksa kembali kode pesanan kamu.'));
  res.send(views.layout(`Pesanan ${o.code}`, views.orderStatusPage(o, { justCreated: req.query.baru === '1', baseUrl: publicUrl(req) })));
});

// Foto disimpan dengan nama acak (UUID) sehingga tidak bisa ditebak
app.get('/foto/:file', (req, res) => {
  const file = path.basename(req.params.file);
  if (!/^[0-9a-f-]{36}\.(jpg|png|webp|heic|heif)$/.test(file)) return res.sendStatus(404);
  res.sendFile(path.join(uploadDir, file), { maxAge: '7d' }, (e) => e && !res.headersSent && res.sendStatus(404));
});

// ---------- Admin ----------
function safeEqual(a, b) {
  const ha = crypto.createHash('sha256').update(a).digest();
  const hb = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}

function requireAdmin(req, res, next) {
  if (!ADMIN_PASSWORD) return res.status(503).send(views.simplePage('Admin belum aktif', 'Set ADMIN_PASSWORD di environment server terlebih dahulu.'));
  const [scheme, encoded] = (req.headers.authorization || '').split(' ');
  if (scheme === 'Basic' && encoded) {
    const [u, ...rest] = Buffer.from(encoded, 'base64').toString().split(':');
    if (safeEqual(u, ADMIN_USER) && safeEqual(rest.join(':'), ADMIN_PASSWORD)) return next();
  }
  res.set('WWW-Authenticate', 'Basic realm="Admin", charset="UTF-8"').status(401).send('Login diperlukan.');
}

// Tolak POST admin dari situs lain (proteksi CSRF)
function sameOrigin(req, res, next) {
  const src = req.headers.origin || req.headers.referer;
  if (src) {
    try {
      if (new URL(src).host !== req.headers.host) return res.sendStatus(403);
    } catch {
      return res.sendStatus(403);
    }
  }
  next();
}

app.use('/admin', requireAdmin);

app.get('/admin', (req, res) => {
  const status = statuses[req.query.status] ? req.query.status : '';
  res.send(views.layout('Admin', views.adminList(db.list(status), db.countByStatus(), status), { admin: true }));
});

app.get('/admin/pesanan/:id', (req, res) => {
  const o = db.getById(Number(req.params.id));
  if (!o) return res.sendStatus(404);
  res.send(views.layout(`Admin · ${o.code}`, views.adminDetail(o, { saved: req.query.ok === '1', baseUrl: publicUrl(req) }), { admin: true }));
});

app.post('/admin/pesanan/:id', sameOrigin, (req, res) => {
  const o = db.getById(Number(req.params.id));
  if (!o) return res.sendStatus(404);
  const b = req.body;
  const pick = (v, list) => (list.includes(v) ? v : null);

  const choice = {
    category: categories[b.category] ? b.category : o.category,
    material: materials[b.material] ? b.material : '',
    dirt_level: dirtLevels[b.dirt_level] ? String(b.dirt_level) : o.dirt_level,
    service: services[b.service] ? b.service : o.service,
    handover: handovers[b.handover] ? b.handover : o.handover || 'jam',
  };
  const status = statuses[b.status] ? b.status : o.status;
  let due = /^\d{4}-\d{2}-\d{2}$/.test(b.due_date || '') ? b.due_date : null;
  if (!due && status === 'dikerjakan') due = addDaysWIB(services[choice.service].days);
  const extra = Number(b.extra_price);

  db.update(o.id, {
    ...choice,
    status,
    damage_level: pick(b.damage_level, damageLevels),
    address: String(b.address || '').trim().slice(0, 300) || null,
    base_price: calcPrice(choice)?.total ?? o.base_price,
    extra_price: b.extra_price === '' || Number.isNaN(extra) ? null : Math.round(extra),
    admin_note: String(b.admin_note || '').trim().slice(0, 500) || null,
    due_date: due,
  });
  res.redirect(303, `/admin/pesanan/${o.id}?ok=1`);
});

app.use((req, res) => res.status(404).send(views.simplePage('Halaman tidak ditemukan', '')));

app.listen(PORT, () => {
  console.log(`Server jalan di http://localhost:${PORT}`);
  if (!ADMIN_PASSWORD) console.warn('PERINGATAN: ADMIN_PASSWORD belum di-set, halaman /admin tidak aktif.');
});
