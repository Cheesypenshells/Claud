import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import { openDb } from '../src/db.js';
import { hashPassword } from '../src/security.js';
import { createApp } from '../src/app.js';
import { parseAmount, parseTime, parseCsv, readTransactions, guessColumns } from '../src/csv.js';
import { pairByTime } from '../src/match.js';

const MIN = 60000, PW = 'rahasia123', hash = hashPassword(PW);
const listen = (s) => new Promise((r) => s.listen(0, '127.0.0.1', () => r(`http://127.0.0.1:${s.address().port}`)));
const wib = (ms) => new Date(ms + 7 * 3600000).toISOString().slice(0, 19).replace('T', ' ');

async function setup(t, opts = {}) {
  const db = openDb(':memory:');
  const server = createApp({ db, secret: crypto.randomBytes(32), ...opts });
  const base = await listen(server);
  t.after(() => { server.closeAllConnections(); server.close(); db.close(); });
  const mkOrg = (n) => {
    const org = db.insert('INSERT INTO orgs (name) VALUES (?)', 'EO' + n);
    const ev = db.insert('INSERT INTO events (org_id, name) VALUES (?,?)', org, 'E' + n);
    const ten = [1, 2].map((i) => db.insert('INSERT INTO tenants (org_id, event_id, name) VALUES (?,?,?)', org, ev, `T${n}${i}`));
    const mk = (role, email, tid) => db.run('INSERT INTO users (org_id, tenant_id, role, name, email, pass) VALUES (?,?,?,?,?,?)', org, tid, role, email, email, hash);
    mk('eo', `eo${n}@x.id`, null); mk('kasir', `k${n}@x.id`, ten[0]); mk('tenant', `t${n}@x.id`, ten[0]);
    const prod = ten.map((tid) => db.insert('INSERT INTO products (tenant_id, name, price) VALUES (?,?,?)', tid, 'Pasta', 25000));
    return { org, ev, ten, prod };
  };
  const as = async (email) => {
    const r = await fetch(base + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: PW }) });
    assert.equal(r.status, 200);
    const cookie = r.headers.get('set-cookie').split(';')[0];
    return async (path, body, want = 200) => {
      const res = await fetch(base + '/api/' + path, { headers: { cookie, ...(body && { 'Content-Type': 'application/json' }) }, ...(body && { method: 'POST', body: JSON.stringify(body) }) });
      const data = await res.json();
      assert.equal(res.status, want, `${path}: ${JSON.stringify(data)}`);
      return data;
    };
  };
  return { db, base, mkOrg, as };
}
const sell = (o, method, extra) => ({ method, items: [{ id: o.prod[0], qty: 1 }], ...extra });
const csv = (rows) => 'Waktu,ID Transaksi,Nominal,Status\n' + rows.map((r) => r.join(',')).join('\n');
const MAP = { time: 0, ref: 1, amount: 2, status: 3 };

test('nominal dan waktu berbagai format', () => {
  for (const [s, n] of [['25.000', 25000], ['25,000.00', 25000], ['Rp 1.250.000,00', 1250000], ['25000', 25000], ['25000.00', 25000], ['25.000,50', null], ['-25.000', null], ['', null], ['25.000.00', null]])
    assert.equal(parseAmount(s), n, s);
  const want = Date.UTC(2026, 11, 25, 3, 5);
  for (const s of ['25/12/2026 10:05', '2026-12-25T10:05:00', '2026-12-25 03:05:00Z', '2026-12-25T11:05:00+08:00', '25-12-2026 10.05 WIB']) assert.equal(parseTime(s, 7), want, s);
  for (const s of ['25/12/2026', '31/02/2026 10:00', '12:00', '25/12/2026 25:00']) assert.equal(parseTime(s, 7), null, s);
});

test('CSV: tanda kutip, titik koma, status gagal dilewati', () => {
  const p = parseCsv('\uFEFFTanggal Transaksi;RRN;Gross Amount;Status\r\n"25/12/2026 10:05";"a;""b";"25.000";Sukses\r\n25/12/2026 10:06;c;1.000;Gagal\r\n');
  assert.deepEqual(guessColumns(p.headers), { time: 0, ref: 1, amount: 2, status: 3 });
  assert.equal(p.rows[0][1], 'a;"b');
  const r = readTransactions(csv([['2026-12-25 10:05', 'x', '25000', 'Gagal'], ['2026-12-25 10:05', 'y', '25000', 'Sukses']]), MAP, 7);
  assert.equal(r.good.length, 1);
  assert.equal(r.skipped.length, 1);
});

test('pencocokan memaksimalkan pasangan', () => {
  const o = [0, 14].map((m) => ({ total: 1, created_at: m * MIN })), p = [13, 28].map((m) => ({ amount: 1, paid_at: m * MIN }));
  assert.equal(pairByTime(o, p).length, 2);
});

test('QR vendor: uang hilang ketahuan, laporan susulan menghapus peringatan, impor ulang aman', async (t) => {
  const { db, mkOrg, as } = await setup(t), o = mkOrg(1), kasir = await as('k1@x.id'), eo = await as('eo1@x.id');
  const a = (await kasir('orders', sell(o, 'vendor'))).id, b = (await kasir('orders', sell(o, 'vendor'))).id;
  const now = Date.now();
  db.run('UPDATE orders SET created_at = ? WHERE id = ?', now - 120 * MIN, a);
  db.run('UPDATE orders SET created_at = ? WHERE id = ?', now - 60 * MIN, b);
  const imp = (rows) => eo('import', { tenant_id: o.ten[0], filename: 'a.csv', text: csv(rows), map: MAP, from: wib(now - 300 * MIN), to: wib(now) });
  const row1 = [wib(now - 119 * MIN), 'R1', '25.000', 'Sukses'], extra = [wib(now - 200 * MIN), 'R9', '99000', 'Sukses'];
  assert.deepEqual((({ added, matched }) => ({ added, matched }))(await imp([row1, extra])), { added: 2, matched: 1 });
  let d = await eo('dashboard?event=' + o.ev);
  assert.deepEqual(d.alerts.map((x) => x.key), [`hilang:${b}`, 'yatim:2']);
  assert.equal(d.tenants[0].unproven, 25000);
  const again = await imp([row1, extra, [wib(now - 61 * MIN), 'R2', '25000', 'Sukses']]);
  assert.equal(again.added, 1); assert.equal(again.duplicate, 2);
  d = await eo('dashboard?event=' + o.ev);
  assert.deepEqual(d.alerts.map((x) => x.key), ['yatim:2']);
  const im = await eo('imports?event=' + o.ev);
  await eo(`imports/${im[0].id}/batal`, {});
  assert.deepEqual((await eo('dashboard?event=' + o.ev)).alerts.map((x) => x.key), [`hilang:${b}`, 'yatim:2']);
  assert.equal((await kasir('orders/' + b)).status, 'diklaim');
  await eo('alerts/tinjau', { key: 'yatim:2', note: 'penjualan lupa dicatat' });
  const orphan = async () => (await eo('dashboard?event=' + o.ev)).alerts.find((x) => x.key.startsWith('yatim'));
  assert.equal((await orphan()).review.note, 'penjualan lupa dicatat');
  // Impor yang dibatalkan lalu diulang tidak mewarisi tanda "sudah dicek".
  await eo(`imports/${im[1].id}/batal`, {});
  await imp([row1, extra]);
  assert.equal((await orphan()).review, null);
});

test('di luar periode laporan belum dituduh; nominal beda dan batal setelah dibayar ketahuan', async (t) => {
  const { db, mkOrg, as } = await setup(t), o = mkOrg(1), kasir = await as('k1@x.id'), eo = await as('eo1@x.id');
  const fresh = (await kasir('orders', sell(o, 'vendor'))).id;
  const beda = (await kasir('orders', sell(o, 'vendor', { vendor_ref: 'abc' }))).id, batal = (await kasir('orders', sell(o, 'vendor'))).id;
  const now = Date.now();
  db.run('UPDATE orders SET created_at = ? WHERE id IN (?,?)', now - 60 * MIN, beda, batal);
  await kasir(`orders/${batal}/batal`, { reason: 'salah input' });
  await eo('import', { tenant_id: o.ten[0], filename: 'a.csv', map: MAP, from: wib(now - 300 * MIN), to: wib(now),
    text: csv([[wib(now - 60 * MIN), 'ABC', '2500', 'Sukses'], [wib(now - 58 * MIN), 'D', '25000', 'Sukses']]) });
  const keys = (await eo('dashboard?event=' + o.ev)).alerts.map((x) => x.key).sort();
  assert.deepEqual(keys, [`batal:${batal}`, `nominal:${beda}`]);
  assert.equal((await eo('orders/' + fresh)).status, 'diklaim');
});

test('kas: selisih dihitung server, batal kasir ditolak setelah lunas', async (t) => {
  const { mkOrg, as } = await setup(t), o = mkOrg(1), kasir = await as('k1@x.id'), eo = await as('eo1@x.id'), pemilik = await as('t1@x.id');
  await kasir('orders', sell(o, 'tunai'), 400);
  await kasir('shift/buka', { float: 100000 });
  const x = (await kasir('orders', sell(o, 'tunai'))).id;
  await kasir('orders', sell(o, 'tunai'));
  await kasir(`orders/${x}/batal`, { reason: 'x' }, 403);
  await pemilik(`orders/${x}/batal`, { reason: 'uang dikembalikan' });
  await kasir('shift/tutup', { counted: 115000 });
  const al = (await eo('dashboard?event=' + o.ev)).alerts;
  assert.deepEqual(al.map((a) => [a.type, a.amount]), [['Kas kurang', -10000], ['Batal padahal dibayar', 25000]]);
});

test('isolasi: EO lain, tenant lain, dan peran', async (t) => {
  const { base, mkOrg, as } = await setup(t), o1 = mkOrg(1), o2 = mkOrg(2);
  const k1 = await as('k1@x.id'), eo2 = await as('eo2@x.id'), t1 = await as('t1@x.id');
  const id = (await k1('orders', sell(o1, 'vendor'))).id;
  await eo2('orders/' + id, null, 404);
  await eo2(`orders/${id}/batal`, { reason: 'x' }, 404);
  await eo2('dashboard?event=' + o1.ev, null, 404);
  await eo2('orders?event=' + o1.ev, null, 404);
  await eo2('tenants', { event_id: o1.ev, name: 'x' }, 404);
  await k1('products?tenant=' + o1.ten[1], null, 404);
  await k1('orders', { method: 'vendor', items: [{ id: o1.prod[1], qty: 1 }] }, 400);
  await k1('orders', { method: 'vendor', items: [{ id: o1.prod[0], qty: -1 }] }, 400);
  await k1('dashboard?event=' + o1.ev, null, 403);
  await t1('import', {}, 403);
  await t1('products', { tenant_id: o1.ten[1], name: 'x', price: 1 }, 404);
  await k1(`orders/${id}/simulasi`, {}, 404);
  assert.equal((await fetch(base + '/api/orders')).status, 401);
  assert.equal((await t1('users')).length, 2);
  void o2;
});

test('Midtrans: hanya server Midtrans yang bisa membuat pesanan lunas', async (t) => {
  let state = { transaction_status: 'pending', status_code: '201' };
  const seen = {};
  const fake = http.createServer(async (req, res) => {
    let b = ''; for await (const c of req) b += c;
    seen.auth = req.headers.authorization;
    if (req.url === '/v2/charge') { seen.charge = JSON.parse(b); return res.end(JSON.stringify({ status_code: '201', actions: [{ name: 'generate-qr-code', url: 'https://api.sandbox.midtrans.com/qr' }] })); }
    res.end(JSON.stringify({ transaction_id: 'TX1', gross_amount: '25000.00', transaction_time: '2026-12-25 10:00:00', ...state }));
  });
  const url = await listen(fake);
  t.after(() => { fake.closeAllConnections(); fake.close(); });
  const { base, db, mkOrg, as } = await setup(t, { midtransUrl: url }), o = mkOrg(1), eo = await as('eo1@x.id'), kasir = await as('k1@x.id');
  await kasir('orders', sell(o, 'qris'), 400);
  await eo('gateway', { gateway: 'simulasi' }, 400);
  await eo('gateway', { gateway: 'midtrans', key: 'SK', prod: false });
  assert.ok(!db.get('SELECT midtrans_key k FROM orgs').k.includes('SK'));
  const id = (await kasir('orders', sell(o, 'qris'))).id;
  assert.equal(seen.auth, 'Basic ' + Buffer.from('SK:').toString('base64'));
  assert.equal(seen.charge.transaction_details.gross_amount, 25000);
  const cur = await kasir('orders/' + id);
  assert.equal(cur.status, 'menunggu');
  const hook = async (sig) => {
    const n = { order_id: cur.code, status_code: '200', gross_amount: '25000.00', transaction_status: 'settlement' };
    n.signature_key = sig ?? crypto.createHash('sha512').update(n.order_id + n.status_code + n.gross_amount + 'SK').digest('hex');
    return (await fetch(`${base}/webhook/midtrans/${o.org}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(n) })).status;
  };
  const status = () => db.get('SELECT status FROM orders WHERE id = ?', id).status;
  assert.equal(await hook('00'), 403);
  assert.equal(await hook(), 200);
  assert.equal(status(), 'menunggu'); // status asli di Midtrans masih pending
  state = { transaction_status: 'settlement', status_code: '200' };
  assert.equal(await hook(), 200); assert.equal(await hook(), 200);
  assert.equal(status(), 'lunas');
  assert.equal(db.get('SELECT COUNT(*) n FROM payments').n, 1);
  state = { transaction_status: 'refund', status_code: '200' };
  await hook();
  assert.deepEqual((await eo('dashboard?event=' + o.ev)).alerts.map((a) => a.type), ['Uang dikembalikan']);
});
