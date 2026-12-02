const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const express = require('express');
const multer = require('multer');

const db = require('./src/db');
const { categories, materials, dirtLevels, services, handover, damageLevels, statuses } = require('./src/config');
const { orderCode, addDays, nowWIB, calcItem, calcOrder } = require('./src/helpers');
const views = require('./src/views');

const PORT = process.env.PORT || 3000;
const ADMIN_USER = process.env.ADMIN_USER || 'admin';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';
const uploadDir = process.env.UPLOAD_DIR || path.join(__dirname, 'uploads');
fs.mkdirSync(uploadDir, { recursive: true });

const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(express.urlencoded({ extended: true, limit: '100kb' }));
app.use('/static', express.static(path.join(__dirname, 'public'), { maxAge: '1h' }));

// ---------- Upload foto ----------
const MAX_ITEMS = 10;
const EXT = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/heic': '.heic', 'image/heif': '.heif' };
const upload = multer({
  storage: multer.diskStorage({
    destination: uploadDir,
    filename: (req, file, cb) => cb(null, crypto.randomUUID() + (EXT[file.mimetype] || '.jpg')),
  }),
  limits: { fileSize: 15 * 1024 * 1024, files: MAX_ITEMS * 3, fields: MAX_ITEMS * 8 + 20 },
  fileFilter: (req, file, cb) => cb(null, Boolean(EXT[file.mimetype]) && /^photo_(top|left|right)_\d{1,3}$/.test(file.fieldname)),
});
const photoUpload = upload.any();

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
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^\d{2}:\d{2}$/;

// ---------- Halaman customer ----------
app.get('/', (req, res) => {
  res.send(views.layout('Pesan cuci sepatu', views.orderForm()));
});

app.post('/pesan', rateLimit, (req, res) => {
  photoUpload(req, res, (err) => {
    const files = req.files || [];
    const cleanup = () => files.forEach((f) => fs.unlink(f.path, () => {}));
    const body = req.body || {};
    const errors = [];

    if (err) errors.push(err.code === 'LIMIT_FILE_SIZE' ? 'Ukuran foto maksimal 15 MB per foto.' : `Gagal mengunggah foto (maks. ${MAX_ITEMS} sepatu per pesanan), coba lagi.`);
    const name = String(body.name || '').trim().slice(0, 80);
    const phone = String(body.phone || '').trim().slice(0, 20);
    if (!name) errors.push('Nama wajib diisi.');
    if (phone.replace(/\D/g, '').length < 9) errors.push('Nomor WhatsApp tidak valid.');

    // Kumpulkan sepatu: items[i][...] + foto photo_top_i dst.
    const photoOf = (field, i) => files.find((f) => f.fieldname === `${field}_${i}`)?.filename;
    const rawItems = body.items && typeof body.items === 'object' ? Object.entries(body.items) : [];
    const items = [];
    for (const [i, it] of rawItems.slice(0, MAX_ITEMS)) {
      if (!it || typeof it !== 'object') continue;
      const n = items.length + 1;
      const cat = categories[it.category];
      const needsMaterial = cat && cat.needsMaterial !== false;
      if (!cat) errors.push(`Sepatu ${n}: pilih jenis cucian.`);
      if (needsMaterial && !materials[it.material]) errors.push(`Sepatu ${n}: pilih bahan sepatu.`);
      if (!dirtLevels[it.dirt_level]) errors.push(`Sepatu ${n}: pilih tingkat kotor.`);
      const photos = { photo_top: photoOf('photo_top', i), photo_left: photoOf('photo_left', i), photo_right: photoOf('photo_right', i) };
      if (!photos.photo_top || !photos.photo_left || !photos.photo_right) errors.push(`Sepatu ${n}: lengkapi 3 foto (atas, kiri, kanan), format JPG/PNG/WEBP/HEIC.`);
      const item = {
        category: it.category,
        material: needsMaterial ? it.material : null,
        dirt_level: String(it.dirt_level || ''),
        service: services[it.service] ? it.service : 'reguler',
        notes: String(it.notes || '').trim().slice(0, 300) || null,
        ...photos,
      };
      item.price = calcItem(item)?.total ?? null;
      items.push(item);
    }
    if (!items.length) errors.push('Tambahkan minimal 1 sepatu.');

    const method = handover.methods[body.method] ? body.method : 'antar';
    const date = DATE_RE.test(body.pickup_date || '') ? body.pickup_date : null;
    const time = handover.slots.includes(body.pickup_time) ? body.pickup_time : null;
    const address = String(body.address || '').trim().slice(0, 300);
    if (!date || date < nowWIB().date) errors.push('Pilih tanggal antar/jemput (hari ini atau setelahnya).');
    if (!time) errors.push('Pilih jam antar/jemput.');
    if (handover.methods[method].needsAddress && !address) errors.push('Isi alamat penjemputan.');

    if (errors.length) {
      cleanup();
      return res.status(400).send(views.layout('Pesan cuci sepatu', views.orderForm({ values: body, errors })));
    }

    const pickupAt = `${date} ${time}`;
    const calc = calcOrder(pickupAt, items);
    const order = db.createOrder({
      code: orderCode(),
      name, phone,
      method,
      pickup_at: pickupAt,
      address: address || null,
      fee: calc.fee,
      base_price: calc.total,
    }, items);
    res.redirect(303, `/pesanan/${order.code}?baru=1`);
  });
});

app.get('/pesanan/:code', (req, res) => {
  const o = db.getByCode(req.params.code.toUpperCase());
  if (!o) return res.status(404).send(views.simplePage('Pesanan tidak ditemukan', 'Periksa kembali kode pesanan kamu.'));
  res.send(views.layout(`Pesanan ${o.code}`, views.orderStatusPage(o, db.items(o.id), { justCreated: req.query.baru === '1', baseUrl: publicUrl(req) })));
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
app.post('/admin/*', sameOrigin);

// Hitung ulang total pesanan dari isi sepatunya
function recalc(orderId) {
  const o = db.getById(orderId);
  const items = db.items(orderId);
  const c = calcOrder(o.pickup_at, items);
  const due = items.map((i) => i.due_date).filter(Boolean).sort().pop() || null;
  db.updateOrder(orderId, { fee: c.fee, base_price: c.total, due_date: due });
}

// Sepatu diterima: mulai dikerjakan, tenggat = hari diterima + lama layanan
function receive(o) {
  const now = nowWIB();
  for (const it of db.items(o.id)) {
    if (!it.due_date) db.updateItem(it.id, { due_date: addDays(now.date, services[it.service]?.days ?? 3) });
  }
  db.updateOrder(o.id, { status: 'dikerjakan', received_at: o.received_at || now.stamp });
  recalc(o.id);
}

// Jika semua sepatu sudah selesai → pesanan selesai
function checkAllDone(orderId) {
  const o = db.getById(orderId);
  const items = db.items(orderId);
  if (o.status === 'dikerjakan' && items.length && items.every((i) => i.done_at)) db.updateOrder(orderId, { status: 'selesai' });
}

// Halaman utama admin: jadwal & antrian
app.get('/admin', (req, res) => {
  const pickups = db.byStatuses(['baru', 'dikonfirmasi']).sort((a, b) => (a.pickup_at || '9').localeCompare(b.pickup_at || '9'));
  const ready = db.byStatuses(['selesai']).sort((a, b) => a.id - b.id);
  const queue = db.queue();
  const itemsByOrder = db.itemsFor([...pickups, ...ready].map((o) => o.id));
  res.send(views.layout('Jadwal', views.schedulePage({ pickups, queue, ready, itemsByOrder, baseUrl: publicUrl(req) }), { admin: true, nav: 'jadwal' }));
});

app.get('/admin/pesanan', (req, res) => {
  const status = statuses[req.query.status] ? req.query.status : '';
  const orders = db.list(status);
  res.send(views.layout('Semua pesanan', views.adminList(orders, db.itemsFor(orders.map((o) => o.id)), db.countByStatus(), status), { admin: true, nav: 'pesanan' }));
});

app.get('/admin/pesanan/:id', (req, res) => {
  const o = db.getById(Number(req.params.id));
  if (!o) return res.sendStatus(404);
  res.send(views.layout(`Admin · ${o.code}`, views.adminDetail(o, db.items(o.id), { saved: req.query.ok === '1', baseUrl: publicUrl(req) }), { admin: true, nav: 'pesanan' }));
});

const back = (req, fallback) => {
  const ref = req.get('referer');
  try { if (ref && new URL(ref).host === req.get('host')) return new URL(ref).pathname + new URL(ref).search; } catch {}
  return fallback;
};

app.post('/admin/pesanan/:id/terima', (req, res) => {
  const o = db.getById(Number(req.params.id));
  if (!o) return res.sendStatus(404);
  receive(o);
  res.redirect(303, back(req, '/admin'));
});

app.post('/admin/pesanan/:id/diambil', (req, res) => {
  const o = db.getById(Number(req.params.id));
  if (!o) return res.sendStatus(404);
  db.updateOrder(o.id, { status: 'diambil' });
  res.redirect(303, back(req, '/admin'));
});

// Upload foto hasil (kiri, kanan, depan) lalu tandai sepatu selesai
const AFTER_FIELDS = ['after_left', 'after_right', 'after_front'];
const afterUpload = multer({
  storage: multer.diskStorage({
    destination: uploadDir,
    filename: (req, file, cb) => cb(null, crypto.randomUUID() + (EXT[file.mimetype] || '.jpg')),
  }),
  limits: { fileSize: 15 * 1024 * 1024, files: 3, fields: 5 },
  fileFilter: (req, file, cb) => cb(null, Boolean(EXT[file.mimetype]) && AFTER_FIELDS.includes(file.fieldname)),
}).fields(AFTER_FIELDS.map((name) => ({ name, maxCount: 1 })));

function finishPage(req, res, it, errors = []) {
  const o = db.getById(it.order_id);
  const items = db.items(o.id);
  const pos = items.findIndex((x) => x.id === it.id) + 1;
  res.status(errors.length ? 400 : 200).send(views.layout('Foto hasil', views.finishPage(o, it, pos, items.length, { errors, back: req.query.dari === 'detail' ? `/admin/pesanan/${o.id}` : '/admin' }), { admin: true, nav: 'jadwal' }));
}

app.get('/admin/sepatu/:id/selesai', (req, res) => {
  const it = db.getItem(Number(req.params.id));
  if (!it) return res.sendStatus(404);
  finishPage(req, res, it);
});

app.post('/admin/sepatu/:id/selesai', (req, res) => {
  const it = db.getItem(Number(req.params.id));
  if (!it) return res.sendStatus(404);
  afterUpload(req, res, (err) => {
    const files = req.files || {};
    const got = Object.fromEntries(AFTER_FIELDS.map((f) => [f, files[f]?.[0]?.filename || it[f] || null]));
    const errors = [];
    if (err) errors.push(err.code === 'LIMIT_FILE_SIZE' ? 'Ukuran foto maksimal 15 MB.' : 'Gagal mengunggah foto, coba lagi.');
    const missing = [['after_left', 'kiri'], ['after_right', 'kanan'], ['after_front', 'depan']].filter(([f]) => !got[f]).map(([, l]) => l);
    if (missing.length) errors.push(`Lengkapi foto hasil: ${missing.join(', ')}.`);
    if (errors.length) {
      // simpan yang sudah terunggah supaya tidak perlu foto ulang
      const partial = Object.fromEntries(AFTER_FIELDS.filter((f) => files[f]?.[0]).map((f) => [f, files[f][0].filename]));
      if (Object.keys(partial).length) db.updateItem(it.id, partial);
      return finishPage(req, res, db.getItem(it.id), errors);
    }
    // hapus foto hasil lama yang diganti
    for (const f of AFTER_FIELDS) if (files[f]?.[0] && it[f]) fs.unlink(path.join(uploadDir, it[f]), () => {});
    db.updateItem(it.id, { ...got, done_at: it.done_at || nowWIB().stamp });
    checkAllDone(it.order_id);
    res.redirect(303, req.query.dari === 'detail' ? `/admin/pesanan/${it.order_id}?ok=1` : '/admin');
  });
});

app.post('/admin/pesanan/:id', (req, res) => {
  const o = db.getById(Number(req.params.id));
  if (!o) return res.sendStatus(404);
  const b = req.body;
  const pick = (v, list) => (list.includes(v) ? v : null);
  const itemsIn = b.items && typeof b.items === 'object' ? b.items : {};

  db.tx(() => {
    for (const it of db.items(o.id)) {
      const f = itemsIn[`s${it.id}`];
      if (!f) continue;
      const next = {
        category: categories[f.category] ? f.category : it.category,
        material: materials[f.material] ? f.material : null,
        dirt_level: dirtLevels[f.dirt_level] ? String(f.dirt_level) : it.dirt_level,
        service: services[f.service] ? f.service : it.service,
        damage_level: pick(f.damage_level, damageLevels),
        due_date: DATE_RE.test(f.due_date || '') ? f.due_date : null,
        done_at: f.done ? it.done_at || nowWIB().stamp : null,
      };
      next.price = calcItem(next)?.total ?? it.price;
      db.updateItem(it.id, next);
    }
    const date = DATE_RE.test(b.pickup_date || '') ? b.pickup_date : null;
    const time = TIME_RE.test(b.pickup_time || '') ? b.pickup_time : null;
    const extra = Number(b.extra_price);
    db.updateOrder(o.id, {
      method: handover.methods[b.method] ? b.method : o.method,
      address: String(b.address || '').trim().slice(0, 300) || null,
      pickup_at: date && time ? `${date} ${time}` : o.pickup_at,
      extra_price: b.extra_price === '' || b.extra_price == null || Number.isNaN(extra) ? null : Math.round(extra),
      admin_note: String(b.admin_note || '').trim().slice(0, 500) || null,
      status: statuses[b.status] ? b.status : o.status,
    });
  });
  const after = db.getById(o.id);
  if (after.status === 'dikerjakan') receive(after);
  else recalc(o.id);
  checkAllDone(o.id);
  res.redirect(303, `/admin/pesanan/${o.id}?ok=1`);
});

app.use((req, res) => res.status(404).send(views.simplePage('Halaman tidak ditemukan', '')));

app.listen(PORT, () => {
  console.log(`Server jalan di http://localhost:${PORT}`);
  if (!ADMIN_PASSWORD) console.warn('PERINGATAN: ADMIN_PASSWORD belum di-set, halaman /admin tidak aktif.');
});
