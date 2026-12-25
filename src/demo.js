// Data contoh di memori: hilang saat server dimatikan, tidak menyentuh folder data.
import crypto from 'node:crypto';
import { openDb } from './db.js';
import { hashPassword } from './security.js';
import { createApp } from './app.js';
import { rematch } from './match.js';

const db = openDb(':memory:');
const MIN = 60000, now = Date.now(), t0 = now - 6 * 60 * MIN;
const pass = hashPassword('demo12345');
const org = db.insert(`INSERT INTO orgs (name, gateway) VALUES ('EO Contoh', 'simulasi')`);
const ev = db.insert(`INSERT INTO events (org_id, name, tz) VALUES (?, 'Festival Kuliner Contoh', 7)`, org);
const user = (role, name, email, t = null) =>
  db.insert('INSERT INTO users (org_id, tenant_id, role, name, email, pass) VALUES (?,?,?,?,?,?)', org, t, role, name, email, pass);
user('eo', 'Admin EO', 'eo@demo.id');
const booth = (name, slug, cashier, menu) => {
  const id = db.insert('INSERT INTO tenants (org_id, event_id, name) VALUES (?,?,?)', org, ev, name);
  user('tenant', 'Pemilik ' + name, `pemilik.${slug}@demo.id`, id);
  const u = user('kasir', cashier, `kasir.${slug}@demo.id`, id);
  for (const [n, p] of menu) db.run('INSERT INTO products (tenant_id, name, price) VALUES (?,?,?)', id, n, p);
  return { id, u, menu };
};
const pasta = booth('Cheesy Pasta', 'pasta', 'Kasir A', [['Pasta keju', 35000], ['Mac and cheese', 32000], ['Garlic bread', 18000], ['Es teh', 8000]]);
const kopi = booth('Kopi Pojok', 'kopi', 'Kasir B', [['Kopi susu', 22000], ['Americano', 18000], ['Croissant', 25000]]);
const sate = booth('Sate Madura', 'sate', 'Kasir C', [['Sate ayam', 30000], ['Lontong', 7000], ['Es jeruk', 10000]]);

const order = (b, min, method, status, item, qty = 1, extra = {}) => {
  const [n, price] = b.menu[item], at = t0 + min * MIN;
  const id = db.insert(`INSERT INTO orders (org_id, tenant_id, user_id, shift_id, code, total, method, status, vendor_ref, created_at, paid_at, void_at, void_by, void_reason) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    org, b.id, b.u, extra.shift ?? null, 'D' + crypto.randomBytes(4).toString('hex').toUpperCase(), price * qty, method, status, extra.ref ?? null, at,
    status === 'lunas' || extra.wasPaid ? at : null, extra.reason ? at + 5 * MIN : null, extra.reason ? b.u : null, extra.reason ?? null);
  db.run('INSERT INTO order_items VALUES (?,?,?,?)', id, n, price, qty);
  if (method === 'qris' && status === 'lunas')
    db.run(`INSERT INTO payments (org_id, tenant_id, order_id, source, ref, amount, paid_at) VALUES (?,?,?,'gateway',?,?,?)`, org, b.id, id, 'SIM-' + id, price * qty, at + MIN);
};
const paid = (b, imp, min, ref, amount) =>
  db.run(`INSERT INTO payments (org_id, tenant_id, import_id, source, ref, amount, paid_at) VALUES (?,?,?,'impor',?,?,?)`, org, b.id, imp, ref, amount, t0 + min * MIN);
const report = (b, name, n) =>
  db.insert('INSERT INTO imports (org_id, tenant_id, user_id, filename, from_at, to_at, created_at, added) VALUES (?,?,1,?,?,?,?,?)', org, b.id, name, t0, t0 + 240 * MIN, now, n);

for (let i = 0; i < 14; i++) order(pasta, 10 + i * 22, 'qris', 'lunas', i % 4, 1 + (i % 3));
const s1 = db.insert('INSERT INTO shifts (org_id, tenant_id, user_id, opened_at, float, closed_at, counted, expected) VALUES (?,?,?,?,200000,?,?,?)', org, pasta.id, pasta.u, t0, t0 + 300 * MIN, 270000, 270000);
order(pasta, 60, 'tunai', 'lunas', 0, 2, { shift: s1 });

const ik = report(kopi, 'laporan-vendor-kopi.csv', 8);
for (let i = 0; i < 9; i++) { order(kopi, 12 + i * 24, 'vendor', 'diklaim', i % 3, 1 + (i % 2)); if (i !== 4 && i !== 7) paid(kopi, ik, 13 + i * 24, 'KP' + (1001 + i), kopi.menu[i % 3][1] * (1 + (i % 2))); }
paid(kopi, ik, 100, 'KP1090', 47000);
order(kopi, 330, 'vendor', 'diklaim', 0, 2);

const is = report(sate, 'laporan-vendor-sate.csv', 8);
for (let i = 0; i < 7; i++) { order(sate, 20 + i * 30, 'vendor', 'diklaim', i % 3, 2); paid(sate, is, 21 + i * 30, 'SM' + (501 + i), sate.menu[i % 3][1] * 2); }
order(sate, 225, 'vendor', 'diklaim', 0, 3, { ref: 'SM600' });
paid(sate, is, 226, 'SM600', 9000);
const s3 = db.insert('INSERT INTO shifts (org_id, tenant_id, user_id, opened_at, float, closed_at, counted, expected) VALUES (?,?,?,?,100000,?,?,?)', org, sate.id, sate.u, t0, t0 + 290 * MIN, 230000, 280000);
order(sate, 80, 'tunai', 'lunas', 0, 4, { shift: s3 });
order(sate, 95, 'tunai', 'lunas', 0, 2, { shift: s3 });
for (const b of [kopi, sate]) db.tx(() => rematch(db, b.id));

const port = Number(process.env.PORT ?? 3000);
createApp({ db, secret: crypto.randomBytes(32), demo: true }).listen(port, '127.0.0.1', () =>
  console.log(`DEMO: http://localhost:${port}\nKata sandi semua akun: demo12345\nEO: eo@demo.id\nKasir: kasir.pasta@demo.id, kasir.kopi@demo.id, kasir.sate@demo.id\nPemilik tenant: pemilik.pasta@demo.id`));
