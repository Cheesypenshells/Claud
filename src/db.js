const path = require('node:path');
const fs = require('node:fs');
const { DatabaseSync } = require('node:sqlite');

const dataDir = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
fs.mkdirSync(dataDir, { recursive: true });

const db = new DatabaseSync(path.join(dataDir, 'orders.db'));
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  -- Satu pesanan = satu customer + jadwal serah terima
  CREATE TABLE IF NOT EXISTS orders (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    code        TEXT NOT NULL UNIQUE,
    created_at  TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at  TEXT NOT NULL DEFAULT (datetime('now')),
    name        TEXT NOT NULL,
    phone       TEXT NOT NULL,
    notes       TEXT,
    status      TEXT NOT NULL DEFAULT 'baru',
    method      TEXT,            -- antar / jemput
    pickup_at   TEXT,            -- jadwal serah terima, 'YYYY-MM-DD HH:MM' (WIB)
    address     TEXT,
    fee         INTEGER,         -- biaya di luar jam operasional
    base_price  INTEGER,         -- total hitungan (semua sepatu + fee)
    extra_price INTEGER,         -- penyesuaian admin (boleh minus)
    admin_note  TEXT,
    received_at TEXT,            -- kapan sepatu diterima (WIB)
    due_date    TEXT             -- tenggat paling akhir dari semua sepatu
  );
  CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);

  -- Satu baris per sepatu
  CREATE TABLE IF NOT EXISTS items (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    order_id     INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    pos          INTEGER NOT NULL,
    category     TEXT,
    material     TEXT,
    dirt_level   TEXT,
    service      TEXT,
    notes        TEXT,
    damage_level TEXT,
    photo_top    TEXT,
    photo_left   TEXT,
    photo_right  TEXT,
    price        INTEGER,
    due_date     TEXT,
    done_at      TEXT,
    after_left   TEXT,           -- foto hasil setelah dicuci
    after_right  TEXT,
    after_front  TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_items_order ON items(order_id);
`);

// ---- Migrasi dari versi lama (1 sepatu per pesanan, data di tabel orders) ----
const cols = db.prepare('PRAGMA table_info(orders)').all().map((c) => c.name);
for (const [name, type] of [['method', 'TEXT'], ['pickup_at', 'TEXT'], ['address', 'TEXT'], ['fee', 'INTEGER'], ['base_price', 'INTEGER'], ['received_at', 'TEXT']]) {
  if (!cols.includes(name)) db.exec(`ALTER TABLE orders ADD COLUMN ${name} ${type}`);
}
const itemCols = db.prepare('PRAGMA table_info(items)').all().map((c) => c.name);
for (const name of ['after_left', 'after_right', 'after_front']) {
  if (!itemCols.includes(name)) db.exec(`ALTER TABLE items ADD COLUMN ${name} TEXT`);
}
if (cols.includes('photo_top')) {
  const old = db.prepare('SELECT o.* FROM orders o WHERE NOT EXISTS (SELECT 1 FROM items i WHERE i.order_id = o.id)').all();
  const ins = db.prepare(`INSERT INTO items (order_id, pos, category, material, dirt_level, service, damage_level, photo_top, photo_left, photo_right, price, due_date)
                          VALUES (?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  for (const o of old) {
    ins.run(o.id, o.category ?? null, o.material ?? null, o.dirt_level ?? null, o.service ?? null, o.damage_level ?? null,
      o.photo_top, o.photo_left, o.photo_right, o.base_price ?? null, o.due_date ?? null);
    if (!o.method) db.prepare("UPDATE orders SET method = 'antar' WHERE id = ?").run(o.id);
  }
}

function tx(fn) {
  db.exec('BEGIN');
  try {
    const r = fn();
    db.exec('COMMIT');
    return r;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

const orderCols = db.prepare('PRAGMA table_info(orders)').all();
// Kolom lama yang NOT NULL (versi sebelumnya) diisi nilai kosong agar insert tetap jalan
const legacyRequired = orderCols.filter((c) => c.notnull && c.dflt_value == null && !['code', 'name', 'phone', 'status'].includes(c.name) && c.name !== 'id');

module.exports = {
  createOrder(order, items) {
    return tx(() => {
      const legacy = Object.fromEntries(legacyRequired.map((c) => [c.name, '']));
      const all = { ...legacy, ...order };
      const keys = Object.keys(all);
      db.prepare(`INSERT INTO orders (${keys.join(', ')}) VALUES (${keys.map((k) => ':' + k).join(', ')})`).run(all);
      const o = db.prepare('SELECT * FROM orders WHERE code = ?').get(order.code);
      const ins = db.prepare(`INSERT INTO items (order_id, pos, category, material, dirt_level, service, notes, photo_top, photo_left, photo_right, price)
                              VALUES (:order_id, :pos, :category, :material, :dirt_level, :service, :notes, :photo_top, :photo_left, :photo_right, :price)`);
      items.forEach((it, i) => ins.run({ ...it, order_id: o.id, pos: i + 1 }));
      return o;
    });
  },
  getByCode(code) {
    return db.prepare('SELECT * FROM orders WHERE code = ?').get(code);
  },
  getById(id) {
    return db.prepare('SELECT * FROM orders WHERE id = ?').get(id);
  },
  items(orderId) {
    return db.prepare('SELECT * FROM items WHERE order_id = ? ORDER BY pos').all(orderId);
  },
  itemsFor(orderIds) {
    if (!orderIds.length) return {};
    const rows = db.prepare(`SELECT * FROM items WHERE order_id IN (${orderIds.map(() => '?').join(',')}) ORDER BY pos`).all(...orderIds);
    const map = {};
    for (const r of rows) (map[r.order_id] ||= []).push(r);
    return map;
  },
  list(status) {
    if (status) return db.prepare('SELECT * FROM orders WHERE status = ? ORDER BY id DESC').all(status);
    return db.prepare('SELECT * FROM orders ORDER BY id DESC').all();
  },
  byStatuses(statuses) {
    return db.prepare(`SELECT * FROM orders WHERE status IN (${statuses.map(() => '?').join(',')})`).all(...statuses);
  },
  // Antrian kerja: sepatu dari pesanan yang sedang dikerjakan & belum selesai
  queue() {
    return db.prepare(`
      SELECT i.*, o.code, o.name, o.phone, o.id AS oid,
        (SELECT COUNT(*) FROM items x WHERE x.order_id = i.order_id) AS total_items
      FROM items i JOIN orders o ON o.id = i.order_id
      WHERE o.status = 'dikerjakan' AND i.done_at IS NULL
      ORDER BY (i.due_date IS NULL), i.due_date, (i.service != 'instan'), o.id, i.pos
    `).all();
  },
  countByStatus() {
    const rows = db.prepare('SELECT status, COUNT(*) AS n FROM orders GROUP BY status').all();
    return Object.fromEntries(rows.map((r) => [r.status, r.n]));
  },
  updateOrder(id, f) {
    const keys = Object.keys(f);
    db.prepare(`UPDATE orders SET ${keys.map((k) => `${k} = :${k}`).join(', ')}, updated_at = datetime('now') WHERE id = :id`).run({ ...f, id });
  },
  updateItem(id, f) {
    const keys = Object.keys(f);
    db.prepare(`UPDATE items SET ${keys.map((k) => `${k} = :${k}`).join(', ')} WHERE id = :id`).run({ ...f, id });
  },
  getItem(id) {
    return db.prepare('SELECT * FROM items WHERE id = ?').get(id);
  },
  tx,
};
