const path = require('node:path');
const fs = require('node:fs');
const { DatabaseSync } = require('node:sqlite');

const dataDir = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
fs.mkdirSync(dataDir, { recursive: true });

const db = new DatabaseSync(path.join(dataDir, 'orders.db'));
db.exec(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS orders (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    code           TEXT NOT NULL UNIQUE,
    created_at     TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at     TEXT NOT NULL DEFAULT (datetime('now')),
    name           TEXT NOT NULL,
    phone          TEXT NOT NULL,
    category       TEXT,
    material       TEXT,
    service        TEXT NOT NULL,
    handover       TEXT,
    address        TEXT,
    notes          TEXT,
    photo_top      TEXT NOT NULL,
    photo_left     TEXT NOT NULL,
    photo_right    TEXT NOT NULL,
    status         TEXT NOT NULL DEFAULT 'baru',
    damage_level   TEXT,
    dirt_level     TEXT,
    material_price INTEGER,
    base_price     INTEGER,
    extra_price    INTEGER,
    admin_note     TEXT,
    due_date       TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);
`);

// Tambah kolom baru ke database lama (jika sudah pernah dipakai)
const cols = db.prepare('PRAGMA table_info(orders)').all().map((c) => c.name);
for (const [name, type] of [['category', 'TEXT'], ['handover', 'TEXT'], ['address', 'TEXT'], ['base_price', 'INTEGER']]) {
  if (!cols.includes(name)) db.exec(`ALTER TABLE orders ADD COLUMN ${name} ${type}`);
}

const insertStmt = db.prepare(`
  INSERT INTO orders (code, name, phone, category, material, dirt_level, service, handover, address, base_price, notes, photo_top, photo_left, photo_right)
  VALUES (:code, :name, :phone, :category, :material, :dirt_level, :service, :handover, :address, :base_price, :notes, :photo_top, :photo_left, :photo_right)
`);

module.exports = {
  createOrder(o) {
    insertStmt.run(o);
    return db.prepare('SELECT * FROM orders WHERE code = ?').get(o.code);
  },
  getByCode(code) {
    return db.prepare('SELECT * FROM orders WHERE code = ?').get(code);
  },
  getById(id) {
    return db.prepare('SELECT * FROM orders WHERE id = ?').get(id);
  },
  list(status) {
    if (status) return db.prepare('SELECT * FROM orders WHERE status = ? ORDER BY id DESC').all(status);
    return db.prepare('SELECT * FROM orders ORDER BY id DESC').all();
  },
  countByStatus() {
    const rows = db.prepare('SELECT status, COUNT(*) AS n FROM orders GROUP BY status').all();
    return Object.fromEntries(rows.map((r) => [r.status, r.n]));
  },
  update(id, f) {
    db.prepare(`
      UPDATE orders SET
        status = :status, damage_level = :damage_level, dirt_level = :dirt_level,
        category = :category, material = :material, service = :service,
        handover = :handover, address = :address,
        base_price = :base_price, extra_price = :extra_price,
        admin_note = :admin_note, due_date = :due_date, updated_at = datetime('now')
      WHERE id = :id
    `).run({ ...f, id });
  },
};
