import http from 'node:http';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { sha256, token, hashPassword, checkPassword, encrypt, decrypt } from './security.js';
import { parseCsv, guessColumns, readTransactions, parseTime } from './csv.js';
import { rematch, alerts } from './match.js';
import { stockPeriods } from './kitchen.js';
import { midtrans, applyGateway } from './midtrans.js';

const SESSION_MS = 14 * 24 * 3600 * 1000;
const PUBLIC = Object.fromEntries([
  ['/', 'index.html', 'text/html'], ['/app.js', 'app.js', 'text/javascript'], ['/style.css', 'style.css', 'text/css'],
].map(([url, f, type]) => [url, { body: fs.readFileSync(new URL('../public/' + f, import.meta.url)), type }]));

class Bad extends Error { constructor(msg, status = 400) { super(msg); this.status = status; } }

const str = (v, label, max = 100) => {
  if (typeof v !== 'string' || !v.trim() || v.length > max) throw new Bad(`${label} wajib diisi (maksimal ${max} huruf)`);
  return v.trim();
};
const int = (v, label, min = 0, max = 1e9) => {
  if (!Number.isInteger(v) || v < min || v > max) throw new Bad(`${label} tidak valid`);
  return v;
};

export function createApp({ db, secret, demo = false, midtransUrl }) {
  const fails = new Map();
  const dummyHash = hashPassword(token());
  const routes = [];
  const on = (method, pattern, roles, fn) =>
    routes.push({ method, re: new RegExp('^' + pattern.replace(/:\w+/g, '(\\d+)') + '$'), roles, fn });

  const audit = (u, action, detail) =>
    db.run('INSERT INTO audit (org_id, user_id, action, detail, at) VALUES (?,?,?,?,?)', u.org_id, u.id, action, detail, Date.now());

  // Semua akses data tenant lewat sini: EO hanya organisasinya, tenant/kasir hanya booth-nya.
  const tenantFor = (u, id) => {
    const t = db.get('SELECT t.*, e.tz FROM tenants t JOIN events e ON e.id = t.event_id WHERE t.id = ? AND t.org_id = ?', Number(id) || 0, u.org_id);
    if (!t || (u.role !== 'eo' && u.tenant_id !== t.id)) throw new Bad('Tenant tidak ditemukan', 404);
    return t;
  };
  const eventFor = (u, id) => {
    const e = db.get('SELECT * FROM events WHERE id = ? AND org_id = ?', Number(id) || 0, u.org_id);
    if (!e) throw new Bad('Event tidak ditemukan', 404);
    return e;
  };
  const orderFor = (u, id) => {
    const o = db.get('SELECT * FROM orders WHERE id = ? AND org_id = ?', Number(id), u.org_id);
    if (!o || (u.role !== 'eo' && u.tenant_id !== o.tenant_id)) throw new Bad('Pesanan tidak ditemukan', 404);
    return o;
  };
  const gatewayOf = (org) => org.gateway === 'midtrans' ? midtrans(decrypt(org.midtrans_key, secret), !!org.midtrans_prod, midtransUrl) : null;
  const orgOf = (id) => db.get('SELECT * FROM orgs WHERE id = ?', id);
  const cookie = (req, value, age) =>
    `sid=${value}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${age}` + (req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '');

  // ---- akun ----
  on('POST', '/api/login', null, ({ req, res, body }) => {
    const email = str(body.email, 'Email').toLowerCase(), pw = str(body.password, 'Kata sandi', 200);
    const now = Date.now();
    const f = fails.get(email);
    if (f && f.until > now && f.n >= 10) throw new Bad('Terlalu banyak percobaan. Coba lagi 15 menit lagi.', 429);
    const u = db.get('SELECT * FROM users WHERE email = ? AND active = 1', email);
    const ok = checkPassword(pw, u?.pass ?? dummyHash);
    if (!u || !ok) {
      if (fails.size > 10000) fails.clear();
      fails.set(email, { n: (f && f.until > now ? f.n : 0) + 1, until: now + 15 * 60000 });
      throw new Bad('Email atau kata sandi salah', 401);
    }
    fails.delete(email);
    const t = token();
    db.run('DELETE FROM sessions WHERE expires < ?', now);
    db.run('INSERT INTO sessions VALUES (?,?,?)', sha256(t), u.id, now + SESSION_MS);
    res.setHeader('Set-Cookie', cookie(req, t, SESSION_MS / 1000));
    return {};
  });
  on('POST', '/api/logout', ['eo', 'tenant', 'kasir'], ({ req, res, sid }) => {
    db.run('DELETE FROM sessions WHERE token_hash = ?', sha256(sid));
    res.setHeader('Set-Cookie', cookie(req, '', 0));
    return {};
  });
  on('GET', '/api/me', ['eo', 'tenant', 'kasir'], ({ u }) => {
    const org = orgOf(u.org_id);
    const own = u.role === 'eo' ? '' : ' AND t.id = ' + u.tenant_id;
    const tenants = db.all(`SELECT t.id, t.name, t.event_id FROM tenants t WHERE t.org_id = ?${own} ORDER BY t.name`, u.org_id);
    const events = db.all('SELECT id, name, tz FROM events WHERE org_id = ? ORDER BY id DESC', u.org_id)
      .filter((e) => u.role === 'eo' || tenants[0].event_id === e.id);
    return { demo, user: { name: u.name, role: u.role, tenant_id: u.tenant_id },
      org: { id: org.id, name: org.name, gateway: org.gateway, midtrans_prod: !!org.midtrans_prod }, events, tenants };
  });

  // ---- pengaturan EO ----
  on('POST', '/api/events', ['eo'], ({ u, body }) => {
    const tz = int(body.tz, 'Zona waktu', 7, 9);
    const id = db.insert('INSERT INTO events (org_id, name, tz) VALUES (?,?,?)', u.org_id, str(body.name, 'Nama event'), tz);
    audit(u, 'buat event', body.name);
    return { id };
  });
  on('POST', '/api/tenants', ['eo'], ({ u, body }) => {
    const e = eventFor(u, body.event_id);
    const id = db.insert('INSERT INTO tenants (org_id, event_id, name) VALUES (?,?,?)', u.org_id, e.id, str(body.name, 'Nama tenant'));
    audit(u, 'buat tenant', body.name);
    return { id };
  });
  on('GET', '/api/users', ['eo', 'tenant'], ({ u }) => db.all(
    `SELECT u.id, u.name, u.email, u.role, u.active, t.name tenant, t.event_id FROM users u LEFT JOIN tenants t ON t.id = u.tenant_id
     WHERE u.org_id = ? AND (? = 'eo' OR u.tenant_id = ?) ORDER BY u.role, u.name`, u.org_id, u.role, u.tenant_id));
  on('POST', '/api/users', ['eo', 'tenant'], ({ u, body }) => {
    const t = tenantFor(u, body.tenant_id);
    const role = u.role === 'eo' && body.role === 'tenant' ? 'tenant' : 'kasir';
    const email = str(body.email, 'Email').toLowerCase(), name = str(body.name, 'Nama');
    if (!/^\S+@\S+\.\S+$/.test(email)) throw new Bad('Format email salah');
    const pw = str(body.password, 'Kata sandi', 200);
    if (pw.length < 8) throw new Bad('Kata sandi minimal 8 huruf');
    if (db.get('SELECT 1 FROM users WHERE email = ?', email)) throw new Bad('Email sudah dipakai');
    const id = db.insert('INSERT INTO users (org_id, tenant_id, role, name, email, pass) VALUES (?,?,?,?,?,?)', u.org_id, t.id, role, name, email, hashPassword(pw));
    audit(u, 'buat akun', `${role} ${email}`);
    return { id };
  });
  on('POST', '/api/users/:id/active', ['eo', 'tenant'], ({ u, p, body }) => {
    const t = db.get(`SELECT * FROM users WHERE id = ? AND org_id = ? AND role <> 'eo'`, p[0], u.org_id);
    if (!t || (u.role === 'tenant' && (t.tenant_id !== u.tenant_id || t.role !== 'kasir'))) throw new Bad('Akun tidak ditemukan', 404);
    db.run('UPDATE users SET active = ? WHERE id = ?', body.active ? 1 : 0, t.id);
    if (!body.active) db.run('DELETE FROM sessions WHERE user_id = ?', t.id);
    audit(u, body.active ? 'aktifkan akun' : 'nonaktifkan akun', t.email);
    return {};
  });
  on('POST', '/api/gateway', ['eo'], ({ u, body }) => {
    if (body.gateway === 'midtrans')
      db.run(`UPDATE orgs SET gateway = 'midtrans', midtrans_key = ?, midtrans_prod = ? WHERE id = ?`,
        encrypt(str(body.key, 'Server key', 200), secret), body.prod ? 1 : 0, u.org_id);
    else if (body.gateway === 'none' || (demo && body.gateway === 'simulasi'))
      db.run('UPDATE orgs SET gateway = ?, midtrans_key = NULL WHERE id = ?', body.gateway, u.org_id);
    else throw new Bad('Gateway tidak dikenal');
    audit(u, 'ubah gateway', body.gateway);
    return {};
  });
  on('GET', '/api/audit', ['eo'], ({ u }) => db.all(
    'SELECT a.action, a.detail, a.at, u.name user FROM audit a LEFT JOIN users u ON u.id = a.user_id WHERE a.org_id = ? ORDER BY a.id DESC LIMIT 100', u.org_id));

  const materialFor = (t, id) => {
    const m = db.get('SELECT * FROM materials WHERE id = ? AND tenant_id = ?', Number(id) || 0, t.id);
    if (!m) throw new Bad('Bahan tidak ditemukan', 404);
    return m;
  };

  // ---- menu ----
  on('GET', '/api/products', ['eo', 'tenant', 'kasir'], ({ u, q }) =>
    db.all('SELECT id, name, price, pieces, (SELECT name FROM materials m WHERE m.id = material_id) material FROM products WHERE tenant_id = ? AND active = 1 ORDER BY name', tenantFor(u, q.get('tenant')).id));
  on('POST', '/api/products', ['eo', 'tenant'], ({ u, body }) => {
    const t = tenantFor(u, body.tenant_id);
    const name = str(body.name, 'Nama produk'), price = int(body.price, 'Harga', 1);
    audit(u, 'tambah produk', `${t.name}: ${name} Rp${price}`);
    const m = body.material_id ? materialFor(t, body.material_id) : null;
    return { id: db.insert('INSERT INTO products (tenant_id, name, price, material_id, pieces) VALUES (?,?,?,?,?)',
      t.id, name, price, m?.id ?? null, m ? int(body.pieces, 'Isi per porsi', 1, 10000) : null) };
  });
  on('POST', '/api/products/:id/hapus', ['eo', 'tenant'], ({ u, p }) => {
    const x = db.get('SELECT * FROM products WHERE id = ?', p[0]);
    if (!x) throw new Bad('Produk tidak ditemukan', 404);
    tenantFor(u, x.tenant_id);
    db.run('UPDATE products SET active = 0 WHERE id = ?', x.id);
    audit(u, 'hapus produk', `${x.name} Rp${x.price}`);
    return {};
  });

  // ---- shift kas ----
  const openShift = (u) => db.get('SELECT * FROM shifts WHERE user_id = ? AND closed_at IS NULL', u.id);
  on('GET', '/api/shift', ['kasir'], ({ u }) => {
    const s = openShift(u);
    return { shift: s ? { opened_at: s.opened_at, float: s.float } : null };
  });
  on('POST', '/api/shift/buka', ['kasir'], ({ u, body }) => {
    if (openShift(u)) throw new Bad('Shift sudah dibuka');
    db.run('INSERT INTO shifts (org_id, tenant_id, user_id, opened_at, float) VALUES (?,?,?,?,?)', u.org_id, u.tenant_id, u.id, Date.now(), int(body.float, 'Modal awal'));
    return {};
  });
  on('POST', '/api/shift/tutup', ['kasir'], ({ u, body }) => {
    const counted = int(body.counted, 'Jumlah uang');
    return db.tx(() => {
      const s = openShift(u);
      if (!s) throw new Bad('Tidak ada shift yang terbuka');
      const { cash } = db.get(`SELECT COALESCE(SUM(total), 0) cash FROM orders WHERE shift_id = ? AND method = 'tunai' AND status = 'lunas'`, s.id);
      db.run('UPDATE shifts SET closed_at = ?, counted = ?, expected = ? WHERE id = ?', Date.now(), counted, s.float + cash, s.id);
      return {};
    });
  });

  // ---- pesanan ----
  on('GET', '/api/orders', ['eo', 'tenant', 'kasir'], ({ u, q }) => {
    const eo = u.role === 'eo';
    const rows = db.all(
      `SELECT o.id, o.queue_no, o.code, o.total, o.method, o.status, o.vendor_ref, o.created_at, o.void_reason, t.name tenant, u.name user,
       (SELECT group_concat(i.qty || 'x ' || i.name, ', ') FROM order_items i WHERE i.order_id = o.id) items
       FROM orders o JOIN tenants t ON t.id = o.tenant_id JOIN users u ON u.id = o.user_id
       WHERE o.org_id = ? AND t.${eo ? 'event_id' : 'id'} = ? ORDER BY o.id DESC LIMIT 200`,
      u.org_id, eo ? eventFor(u, q.get('event')).id : u.tenant_id);
    return rows;
  });
  on('POST', '/api/orders', ['kasir'], async ({ u, body }) => {
    const t = tenantFor(u, u.tenant_id), org = orgOf(u.org_id);
    if (!Array.isArray(body.items) || !body.items.length || body.items.length > 100) throw new Bad('Pilih minimal satu produk');
    // Harga selalu dari database, bukan dari layar kasir.
    const items = body.items.map((i) => {
      const x = db.get('SELECT * FROM products WHERE id = ? AND tenant_id = ? AND active = 1', int(i.id, 'Produk', 1), t.id);
      if (!x) throw new Bad('Produk tidak ditemukan. Muat ulang halaman.');
      return { name: x.name, price: x.price, material_id: x.material_id, pieces: x.pieces, qty: int(i.qty, 'Jumlah', 1, 999) };
    });
    const total = items.reduce((s, i) => s + i.price * i.qty, 0);
    const status = { qris: 'menunggu', vendor: 'diklaim', tunai: 'lunas' }[body.method];
    if (!status) throw new Bad('Pilih cara bayar');
    if (body.method === 'qris' && org.gateway === 'none') throw new Bad('QRIS otomatis belum diaktifkan oleh EO');
    const shift = body.method === 'tunai' ? openShift(u) : null;
    if (body.method === 'tunai' && !shift) throw new Bad('Buka shift dulu sebelum menerima tunai');
    const ref = body.vendor_ref ? str(body.vendor_ref, 'Nomor referensi') : null;
    const now = Date.now(), code = `P${now.toString(36)}${crypto.randomBytes(4).toString('hex')}`.toUpperCase();
    const id = db.tx(() => {
      // Nomor antrian mulai lagi dari 1 setiap hari (jam lokal event).
      const day = 86400000, dayStart = Math.floor((now + t.tz * 3600000) / day) * day - t.tz * 3600000;
      const queueNo = db.get('SELECT COALESCE(MAX(queue_no), 0) + 1 n FROM orders WHERE tenant_id = ? AND created_at >= ?', t.id, dayStart).n;
      const oid = db.insert(
        `INSERT INTO orders (org_id, tenant_id, user_id, shift_id, code, total, method, status, vendor_ref, created_at, paid_at, queue_no) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
        u.org_id, t.id, u.id, shift?.id ?? null, code, total, body.method, status, body.method === 'vendor' ? ref : null, now, status === 'lunas' ? now : null, queueNo);
      for (const i of items) db.run('INSERT INTO order_items (order_id, name, price, qty, material_id, pieces) VALUES (?,?,?,?,?,?)', oid, i.name, i.price, i.qty, i.material_id, i.pieces);
      if (body.method === 'vendor') rematch(db, t.id);
      return oid;
    });
    if (body.method === 'qris' && org.gateway === 'midtrans') {
      try { db.run('UPDATE orders SET qr_url = ? WHERE id = ?', await gatewayOf(org).charge(code, total), id); }
      catch (e) {
        console.error('Gagal membuat QR:', e.message);
        db.run(`UPDATE orders SET status = 'batal', void_at = ?, void_reason = 'QR gagal dibuat' WHERE id = ? AND status = 'menunggu'`, Date.now(), id);
        throw new Bad('QR gagal dibuat. Coba lagi atau pakai cara bayar lain.', 502);
      }
    }
    return { id };
  });
  // Status satu pesanan; untuk QRIS yang belum lunas sekaligus menanyakan langsung ke gateway.
  on('GET', '/api/orders/:id', ['eo', 'tenant', 'kasir'], async ({ u, p }) => {
    let o = orderFor(u, p[0]);
    if (o.method === 'qris' && o.status === 'menunggu') {
      const gw = gatewayOf(orgOf(o.org_id));
      if (gw) try { applyGateway(db, o, await gw.status(o.code)); } catch (e) { console.error('Cek status gagal:', e.message); }
      o = orderFor(u, p[0]);
    }
    return { id: o.id, queue_no: o.queue_no, code: o.code, total: o.total, method: o.method, status: o.status, qr_url: o.qr_url };
  });
  on('POST', '/api/orders/:id/batal', ['eo', 'tenant', 'kasir'], ({ u, p, body }) => {
    const reason = str(body.reason, 'Alasan', 200);
    return db.tx(() => {
      const o = orderFor(u, p[0]);
      if (o.status === 'batal') throw new Bad('Pesanan sudah dibatalkan');
      if (o.status === 'lunas' && u.role === 'kasir') throw new Bad('Pesanan lunas hanya bisa dibatalkan pemilik tenant atau EO', 403);
      if (o.shift_id && db.get('SELECT closed_at FROM shifts WHERE id = ?', o.shift_id).closed_at) throw new Bad('Shift pesanan ini sudah ditutup, kasnya sudah dihitung');
      db.run(`UPDATE orders SET status = 'batal', void_at = ?, void_by = ?, void_reason = ? WHERE id = ?`, Date.now(), u.id, reason, o.id);
      audit(u, 'batalkan pesanan', `${o.code} Rp${o.total}: ${reason}`);
      return {};
    });
  });
  if (demo) on('POST', '/api/orders/:id/simulasi', ['kasir'], ({ u, p }) => {
    const o = orderFor(u, p[0]);
    if (o.method !== 'qris' || orgOf(u.org_id).gateway !== 'simulasi') throw new Bad('Bukan pesanan simulasi');
    applyGateway(db, o, { state: 'masuk', ref: 'SIM-' + o.code, amount: o.total, at: Date.now() });
    return {};
  });

  // ---- bahan, antrian dapur, stok ----
  const all3 = ['eo', 'tenant', 'kasir'];
  // Hanya pesanan yang sudah dibayar (atau dicatat lewat QR vendor) yang masuk antrian dapur.
  const QUEUE = `o.queue_no IS NOT NULL AND o.cook_end IS NULL AND o.status IN ('lunas','diklaim')`;
  on('GET', '/api/materials', all3, ({ u, q }) => db.all('SELECT id, name FROM materials WHERE tenant_id = ? ORDER BY name', tenantFor(u, q.get('tenant')).id));
  on('POST', '/api/materials', ['eo', 'tenant'], ({ u, body }) => {
    const t = tenantFor(u, body.tenant_id), name = str(body.name, 'Nama bahan', 60);
    if (db.get('SELECT 1 FROM materials WHERE tenant_id = ? AND lower(name) = lower(?)', t.id, name)) throw new Bad('Bahan itu sudah ada');
    audit(u, 'tambah bahan', `${t.name}: ${name}`);
    return { id: db.insert('INSERT INTO materials (tenant_id, name) VALUES (?,?)', t.id, name) };
  });
  on('GET', '/api/dapur', ['kasir'], ({ u }) => db.all(
    `SELECT o.id, o.queue_no, o.created_at, o.cook_start, c.name cook FROM orders o LEFT JOIN users c ON c.id = o.cook_by
     WHERE o.tenant_id = ? AND ${QUEUE} ORDER BY o.id`, u.tenant_id)
    .map((o) => ({ ...o, items: db.all(`SELECT i.name, i.qty, i.pieces * i.qty pieces, m.name material FROM order_items i LEFT JOIN materials m ON m.id = i.material_id WHERE i.order_id = ?`, o.id) })));
  on('POST', '/api/orders/:id/masak', ['kasir'], ({ u, p, body }) => {
    const o = orderFor(u, p[0]), now = Date.now();
    const r = body.aksi === 'mulai'
      ? db.run(`UPDATE orders AS o SET cook_start = ?, cook_by = ? WHERE o.id = ? AND o.cook_start IS NULL AND ${QUEUE}`, now, u.id, o.id)
      : db.run(`UPDATE orders AS o SET cook_end = ? WHERE o.id = ? AND o.cook_start IS NOT NULL AND ${QUEUE}`, now, o.id);
    if (!r.changes) throw new Bad('Pesanan ini sudah berubah. Muat ulang antrian.', 409);
    return {};
  });
  on('POST', '/api/dapur/ekstra', ['kasir'], ({ u, body }) => {
    const m = materialFor(tenantFor(u, u.tenant_id), body.material_id);
    db.run('INSERT INTO extras (tenant_id, material_id, user_id, pieces, reason, at) VALUES (?,?,?,?,?,?)',
      u.tenant_id, m.id, u.id, int(body.pieces, 'Jumlah', 1, 100000), str(body.reason, 'Alasan', 200), Date.now());
    return {};
  });
  on('POST', '/api/stok', ['kasir', 'tenant'], ({ u, body }) => {
    const m = materialFor(tenantFor(u, u.tenant_id), body.material_id), pieces = int(body.pieces, 'Jumlah', body.kind === 'masuk' ? 1 : 0, 1e6);
    if (!['hitung', 'masuk'].includes(body.kind)) throw new Bad('Jenis stok tidak dikenal');
    return db.tx(() => {
      // Hitungan di tengah masakan pasti selisih, jadi antrian bahan ini harus kosong dulu.
      if (body.kind === 'hitung' && db.get(`SELECT 1 FROM orders o JOIN order_items i ON i.order_id = o.id WHERE o.tenant_id = ? AND i.material_id = ? AND ${QUEUE}`, u.tenant_id, m.id))
        throw new Bad(`Selesaikan dulu antrian ${m.name} sebelum menghitung stok`);
      db.run('INSERT INTO stock (tenant_id, material_id, user_id, kind, pieces, at) VALUES (?,?,?,?,?,?)', u.tenant_id, m.id, u.id, body.kind, pieces, Date.now());
      return {};
    });
  });
  on('GET', '/api/dapur/riwayat', ['eo', 'tenant'], ({ u, q }) => {
    const scope = u.role === 'eo' ? ['t.event_id', eventFor(u, q.get('event')).id] : ['t.id', u.tenant_id];
    return {
      cooked: db.all(`SELECT o.queue_no, o.code, o.cook_start, o.cook_end, c.name cook, t.name tenant,
        (SELECT group_concat(i.qty || 'x ' || i.name || COALESCE(' (' || (i.qty * i.pieces) || ' ' || m.name || ')', ''), ', ') FROM order_items i LEFT JOIN materials m ON m.id = i.material_id WHERE i.order_id = o.id) items
        FROM orders o JOIN tenants t ON t.id = o.tenant_id JOIN users c ON c.id = o.cook_by WHERE ${scope[0]} = ? ORDER BY o.cook_start DESC LIMIT 100`, scope[1]),
      extras: db.all(`SELECT x.at, x.pieces, x.reason, m.name material, c.name user, t.name tenant FROM extras x JOIN materials m ON m.id = x.material_id
        JOIN users c ON c.id = x.user_id JOIN tenants t ON t.id = x.tenant_id WHERE ${scope[0]} = ? ORDER BY x.id DESC LIMIT 100`, scope[1]),
      stock: stockPeriods(db, ...scope).reverse().slice(0, 100),
    };
  });

  // ---- kamera ----
  on('GET', '/api/cameras', ['eo'], ({ u, q }) => db.all(
    `SELECT c.id, c.name, c.last_seen, t.name tenant FROM cameras c JOIN tenants t ON t.id = c.tenant_id
     WHERE t.event_id = ? AND c.token_hash IS NOT NULL ORDER BY c.id`, eventFor(u, q.get('event')).id));
  on('POST', '/api/cameras', ['eo'], ({ u, body }) => {
    const t = tenantFor(u, body.tenant_id), key = token(), name = str(body.name, 'Nama kamera');
    db.run('INSERT INTO cameras (tenant_id, name, token_hash) VALUES (?,?,?)', t.id, name, sha256(key));
    audit(u, 'tambah kamera', `${t.name}: ${name}`);
    return { key };
  });
  on('POST', '/api/cameras/:id/hapus', ['eo'], ({ u, p }) => {
    const c = db.get('SELECT * FROM cameras WHERE id = ? AND token_hash IS NOT NULL', p[0]);
    if (!c) throw new Bad('Kamera tidak ditemukan', 404);
    tenantFor(u, c.tenant_id);
    db.run('UPDATE cameras SET token_hash = NULL WHERE id = ?', c.id); // hasil pengamatannya tetap disimpan
    audit(u, 'hapus kamera', c.name);
    return {};
  });
  // Dipanggil program penghitung di lokasi: berapa biji bahan yang terlihat sedang dimasak saat ini.
  on('POST', '/api/kamera/hitung', null, ({ req, body }) => {
    const key = (req.headers.authorization ?? '').match(/^Bearer ([\w-]+)$/)?.[1];
    const c = key && db.get('SELECT * FROM cameras WHERE token_hash = ?', sha256(key));
    if (!c) throw new Bad('Kunci kamera salah', 401);
    const m = db.get('SELECT * FROM materials WHERE tenant_id = ? AND lower(name) = lower(?)', c.tenant_id, str(body.bahan, 'Bahan', 60));
    if (!m) throw new Bad('Bahan tidak ditemukan', 404);
    const now = Date.now();
    db.run('INSERT INTO sightings (camera_id, material_id, pieces, at) VALUES (?,?,?,?)', c.id, m.id, int(body.jumlah, 'Jumlah', 0, 100000), now);
    db.run('UPDATE cameras SET last_seen = ? WHERE id = ?', now, c.id);
    return {};
  });

  // ---- impor laporan vendor (hanya EO, supaya tenant tidak bisa mengarang bukti) ----
  on('POST', '/api/import/baca', ['eo'], ({ body }) => {
    const { headers, rows } = parseCsv(str(body.text, 'Isi file', 5e6));
    if (headers.length < 3 || !rows.length) throw new Bad('File tidak terbaca sebagai CSV. Unduh ulang laporan dalam format CSV.');
    return { headers, sample: rows.slice(0, 3), guess: guessColumns(headers), count: rows.length };
  });
  on('POST', '/api/import', ['eo'], ({ u, body }) => {
    const t = tenantFor(u, body.tenant_id);
    const from = parseTime(str(body.from, 'Awal periode'), t.tz), to = parseTime(str(body.to, 'Akhir periode'), t.tz);
    if (!from || !to || from >= to) throw new Bad('Periode laporan tidak valid');
    if (to > Date.now() + 60000) throw new Bad('Akhir periode laporan tidak boleh di masa depan');
    const text = str(body.text, 'Isi file', 5e6), m = body.map ?? {};
    const map = { time: int(m.time, 'Kolom waktu'), amount: int(m.amount, 'Kolom nominal'), ref: int(m.ref, 'Kolom referensi'), status: int(m.status, 'Kolom status', -1) };
    const { good, skipped } = readTransactions(text, map, t.tz);
    if (!good.length && skipped.length) throw new Bad(`Tidak ada baris yang bisa dipakai. Baris ${skipped[0].line}: ${skipped[0].why}`);
    return db.tx(() => {
      const imp = db.insert('INSERT INTO imports (org_id, tenant_id, user_id, filename, from_at, to_at, created_at, added) VALUES (?,?,?,?,?,?,?,0)',
        u.org_id, t.id, u.id, str(body.filename, 'Nama file', 200), from, to, Date.now());
      let added = 0;
      for (const g of good)
        added += Number(db.run(`INSERT INTO payments (org_id, tenant_id, import_id, source, ref, amount, paid_at) VALUES (?,?,?,'impor',?,?,?) ON CONFLICT DO NOTHING`,
          u.org_id, t.id, imp, g.ref, g.amount, g.at).changes);
      db.run('UPDATE imports SET added = ? WHERE id = ?', added, imp);
      const matched = rematch(db, t.id);
      audit(u, 'impor laporan', `${t.name}: ${body.filename}, ${added} transaksi baru`);
      return { added, duplicate: good.length - added, matched, skipped: skipped.length, skippedSample: skipped.slice(0, 10) };
    });
  });

  on('GET', '/api/imports', ['eo'], ({ u, q }) => db.all(
    `SELECT i.id, i.filename, i.from_at, i.to_at, i.created_at, i.added, t.name tenant FROM imports i JOIN tenants t ON t.id = i.tenant_id
     WHERE i.org_id = ? AND t.event_id = ? ORDER BY i.id DESC LIMIT 100`, u.org_id, eventFor(u, q.get('event')).id));
  on('POST', '/api/imports/:id/batal', ['eo'], ({ u, p }) => db.tx(() => {
    const i = db.get('SELECT * FROM imports WHERE id = ? AND org_id = ?', p[0], u.org_id);
    if (!i) throw new Bad('Impor tidak ditemukan', 404);
    db.run(`UPDATE orders SET status = 'diklaim', paid_at = NULL WHERE status = 'lunas' AND id IN (SELECT order_id FROM payments WHERE import_id = ?)`, i.id);
    db.run('DELETE FROM payments WHERE import_id = ?', i.id);
    db.run('DELETE FROM imports WHERE id = ?', i.id);
    rematch(db, i.tenant_id);
    audit(u, 'batalkan impor', `${i.filename}, ${i.added} transaksi dihapus`);
    return {};
  }));

  // ---- dashboard ----
  on('GET', '/api/dashboard', ['eo'], ({ u, q }) => {
    const e = eventFor(u, q.get('event'));
    const tenants = db.all(
      `SELECT t.id, t.name,
        COALESCE((SELECT SUM(total) FROM orders o WHERE o.tenant_id = t.id AND o.status IN ('lunas','diklaim')), 0) sales,
        COALESCE((SELECT SUM(amount) FROM payments p WHERE p.tenant_id = t.id AND p.status = 'masuk'), 0) proven,
        COALESCE((SELECT SUM(total) FROM orders o WHERE o.tenant_id = t.id AND o.status = 'lunas' AND o.method = 'tunai'), 0) cash,
        COALESCE((SELECT SUM(MAX(o.total - COALESCE(p.amount, 0), 0)) FROM orders o LEFT JOIN payments p ON p.order_id = o.id
                  WHERE o.tenant_id = t.id AND o.status = 'diklaim'), 0) unproven,
        (SELECT MAX(to_at) FROM imports i WHERE i.tenant_id = t.id) reported
       FROM tenants t WHERE t.org_id = ? AND t.event_id = ? ORDER BY t.name`, u.org_id, e.id);
    return { tenants, alerts: alerts(db, u.org_id, e.id) };
  });
  on('POST', '/api/alerts/tinjau', ['eo'], ({ u, body }) => {
    const key = str(body.key, 'Peringatan'), note = str(body.note, 'Catatan', 300);
    if (!/^(hilang|nominal|yatim|kas|batal|refund|stok|kamera):\d+$/.test(key)) throw new Bad('Peringatan tidak dikenal');
    db.run('INSERT INTO reviews VALUES (?,?,?,?,?) ON CONFLICT DO UPDATE SET user_id = excluded.user_id, note = excluded.note, at = excluded.at', u.org_id, key, u.id, note, Date.now());
    audit(u, 'tinjau peringatan', `${key}: ${note}`);
    return {};
  });

  // ---- notifikasi Midtrans ----
  on('POST', '/webhook/midtrans/:org', null, async ({ p, body }) => {
    const org = orgOf(p[0]);
    if (org?.gateway !== 'midtrans') throw new Bad('Tidak ditemukan', 404);
    const gw = gatewayOf(org);
    if (!gw.validSignature(body)) throw new Bad('Tanda tangan salah', 403);
    const o = db.get('SELECT * FROM orders WHERE code = ? AND org_id = ?', String(body.order_id), org.id);
    if (!o) return {}; // misalnya notifikasi uji coba dari dashboard Midtrans
    // Tanda tangan tidak mencakup transaction_status, jadi statusnya ditanyakan ulang ke Midtrans.
    applyGateway(db, o, await gw.status(o.code));
    return {};
  });

  const readBody = async (req) => {
    if (!/^application\/json\b/.test(req.headers['content-type'] ?? '')) throw new Bad('Harus JSON', 415);
    const chunks = [];
    let size = 0;
    for await (const c of req) {
      if ((size += c.length) > 8e6) throw new Bad('File terlalu besar (maksimal 5 MB)', 413);
      chunks.push(c);
    }
    let v;
    try { v = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { throw new Bad('JSON tidak valid'); }
    if (!v || typeof v !== 'object') throw new Bad('JSON tidak valid');
    return v;
  };

  return http.createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' https://api.midtrans.com https://api.sandbox.midtrans.com; frame-ancestors 'none'");
    const send = (status, data) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(data));
    };
    try {
      const url = new URL(req.url, 'http://x');
      const file = req.method === 'GET' && Object.hasOwn(PUBLIC, url.pathname) && PUBLIC[url.pathname];
      if (file) { res.writeHead(200, { 'Content-Type': file.type + '; charset=utf-8' }); return res.end(file.body); }
      let p;
      const r = routes.find((x) => x.method === req.method && (p = url.pathname.match(x.re)));
      if (!r) throw new Bad('Tidak ditemukan', 404);
      const ctx = { req, res, q: url.searchParams, p: p.slice(1).map(Number) };
      if (r.roles) {
        ctx.sid = (req.headers.cookie ?? '').match(/(?:^|;\s*)sid=([\w-]+)/)?.[1];
        ctx.u = ctx.sid && db.get('SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires > ? AND u.active = 1', sha256(ctx.sid), Date.now());
        if (!ctx.u) throw new Bad('Silakan masuk dulu', 401);
        if (!r.roles.includes(ctx.u.role)) throw new Bad('Anda tidak punya akses', 403);
      }
      if (req.method === 'POST') ctx.body = await readBody(req);
      send(200, await r.fn(ctx));
    } catch (e) {
      if (!(e instanceof Bad)) console.error(e);
      if (!res.headersSent) send(e.status ?? 500, { error: e instanceof Bad ? e.message : 'Terjadi kesalahan di server' });
    }
  });
}
