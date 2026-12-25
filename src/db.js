import { DatabaseSync } from 'node:sqlite';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS orgs (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL,
  gateway TEXT NOT NULL DEFAULT 'none' CHECK (gateway IN ('none','midtrans','simulasi')),
  midtrans_key TEXT, midtrans_prod INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY, org_id INTEGER NOT NULL REFERENCES orgs(id),
  name TEXT NOT NULL, tz INTEGER NOT NULL DEFAULT 7 CHECK (tz IN (7,8,9)));
CREATE TABLE IF NOT EXISTS tenants (
  id INTEGER PRIMARY KEY, org_id INTEGER NOT NULL REFERENCES orgs(id),
  event_id INTEGER NOT NULL REFERENCES events(id), name TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY, org_id INTEGER NOT NULL REFERENCES orgs(id),
  tenant_id INTEGER REFERENCES tenants(id),
  role TEXT NOT NULL CHECK (role IN ('eo','tenant','kasir')),
  name TEXT NOT NULL, email TEXT NOT NULL UNIQUE, pass TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  CHECK ((role = 'eo') = (tenant_id IS NULL)));
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY, tenant_id INTEGER NOT NULL REFERENCES tenants(id),
  name TEXT NOT NULL, price INTEGER NOT NULL CHECK (price > 0), active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS shifts (
  id INTEGER PRIMARY KEY, org_id INTEGER NOT NULL, tenant_id INTEGER NOT NULL REFERENCES tenants(id),
  user_id INTEGER NOT NULL REFERENCES users(id), opened_at INTEGER NOT NULL, float INTEGER NOT NULL,
  closed_at INTEGER, counted INTEGER, expected INTEGER);
CREATE UNIQUE INDEX IF NOT EXISTS satu_shift_terbuka ON shifts(user_id) WHERE closed_at IS NULL;
CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY, org_id INTEGER NOT NULL, tenant_id INTEGER NOT NULL REFERENCES tenants(id),
  user_id INTEGER NOT NULL REFERENCES users(id), shift_id INTEGER REFERENCES shifts(id),
  code TEXT NOT NULL UNIQUE, total INTEGER NOT NULL,
  method TEXT NOT NULL CHECK (method IN ('qris','vendor','tunai')),
  status TEXT NOT NULL CHECK (status IN ('menunggu','diklaim','lunas','batal')),
  vendor_ref TEXT, qr_url TEXT, created_at INTEGER NOT NULL, paid_at INTEGER,
  void_at INTEGER, void_by INTEGER REFERENCES users(id), void_reason TEXT);
CREATE INDEX IF NOT EXISTS orders_tenant ON orders(tenant_id, created_at);
CREATE TABLE IF NOT EXISTS order_items (
  order_id INTEGER NOT NULL REFERENCES orders(id), name TEXT NOT NULL,
  price INTEGER NOT NULL, qty INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS items_order ON order_items(order_id);
CREATE TABLE IF NOT EXISTS imports (
  id INTEGER PRIMARY KEY, org_id INTEGER NOT NULL, tenant_id INTEGER NOT NULL REFERENCES tenants(id),
  user_id INTEGER NOT NULL REFERENCES users(id), filename TEXT NOT NULL,
  from_at INTEGER NOT NULL, to_at INTEGER NOT NULL, created_at INTEGER NOT NULL, added INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT, -- id tidak boleh terpakai ulang: dipakai sebagai kunci tinjauan
  org_id INTEGER NOT NULL, tenant_id INTEGER NOT NULL REFERENCES tenants(id),
  order_id INTEGER UNIQUE REFERENCES orders(id), import_id INTEGER REFERENCES imports(id),
  source TEXT NOT NULL CHECK (source IN ('gateway','impor')), ref TEXT NOT NULL,
  amount INTEGER NOT NULL, paid_at INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'masuk' CHECK (status IN ('masuk','refund')),
  UNIQUE (tenant_id, source, ref));
CREATE TABLE IF NOT EXISTS materials (
  id INTEGER PRIMARY KEY, tenant_id INTEGER NOT NULL REFERENCES tenants(id), name TEXT NOT NULL, UNIQUE (tenant_id, name));
CREATE TABLE IF NOT EXISTS extras (
  id INTEGER PRIMARY KEY, tenant_id INTEGER NOT NULL REFERENCES tenants(id), material_id INTEGER NOT NULL REFERENCES materials(id),
  user_id INTEGER NOT NULL REFERENCES users(id), pieces INTEGER NOT NULL, reason TEXT NOT NULL, at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS stock (
  id INTEGER PRIMARY KEY, tenant_id INTEGER NOT NULL REFERENCES tenants(id), material_id INTEGER NOT NULL REFERENCES materials(id),
  user_id INTEGER NOT NULL REFERENCES users(id), kind TEXT NOT NULL CHECK (kind IN ('hitung','masuk')), pieces INTEGER NOT NULL, at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS cameras (
  id INTEGER PRIMARY KEY, tenant_id INTEGER NOT NULL REFERENCES tenants(id), name TEXT NOT NULL,
  token_hash TEXT UNIQUE, last_seen INTEGER);
CREATE TABLE IF NOT EXISTS sightings (
  id INTEGER PRIMARY KEY, camera_id INTEGER NOT NULL REFERENCES cameras(id), material_id INTEGER NOT NULL REFERENCES materials(id),
  pieces INTEGER NOT NULL, at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS sightings_urut ON sightings(camera_id, material_id, at);
CREATE TABLE IF NOT EXISTS reviews (
  org_id INTEGER NOT NULL, key TEXT NOT NULL, user_id INTEGER NOT NULL REFERENCES users(id),
  note TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (org_id, key));
CREATE TABLE IF NOT EXISTS audit (
  id INTEGER PRIMARY KEY, org_id INTEGER NOT NULL, user_id INTEGER, action TEXT NOT NULL,
  detail TEXT NOT NULL, at INTEGER NOT NULL);
`;

export function openDb(path) {
  const raw = new DatabaseSync(path);
  raw.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  raw.exec(SCHEMA);
  // Kolom yang ditambahkan setelah versi pertama; database lama ikut diperbarui.
  for (const [table, col, type] of [
    ['products', 'material_id', 'INTEGER REFERENCES materials(id)'], ['products', 'pieces', 'INTEGER'],
    ['order_items', 'material_id', 'INTEGER REFERENCES materials(id)'], ['order_items', 'pieces', 'INTEGER'],
    ['orders', 'queue_no', 'INTEGER'], ['orders', 'cook_by', 'INTEGER REFERENCES users(id)'],
    ['orders', 'cook_start', 'INTEGER'], ['orders', 'cook_end', 'INTEGER'],
  ]) if (!raw.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === col))
    raw.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${type}`);
  const cache = new Map();
  const st = (sql) => cache.get(sql) ?? (cache.set(sql, raw.prepare(sql)), cache.get(sql));
  return {
    get: (sql, ...a) => st(sql).get(...a),
    all: (sql, ...a) => st(sql).all(...a),
    run: (sql, ...a) => st(sql).run(...a),
    insert: (sql, ...a) => Number(st(sql).run(...a).lastInsertRowid),
    // fn harus sinkron: tidak boleh ada await di dalam transaksi.
    tx(fn) {
      raw.exec('BEGIN IMMEDIATE');
      try { const r = fn(); raw.exec('COMMIT'); return r; }
      catch (e) { raw.exec('ROLLBACK'); throw e; }
    },
    close: () => raw.close(),
  };
}
