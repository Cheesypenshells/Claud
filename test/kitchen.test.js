import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openDb } from '../src/db.js';
import { hashPassword } from '../src/security.js';
import { createApp } from '../src/app.js';

const MIN = 60000, PW = 'rahasia123', hash = hashPassword(PW);

async function setup(t) {
  const db = openDb(':memory:'), server = createApp({ db, secret: crypto.randomBytes(32) });
  const base = await new Promise((r) => server.listen(0, '127.0.0.1', () => r(`http://127.0.0.1:${server.address().port}`)));
  t.after(() => { server.closeAllConnections(); server.close(); db.close(); });
  const org = db.insert(`INSERT INTO orgs (name) VALUES ('A')`), ev = db.insert(`INSERT INTO events (org_id, name) VALUES (?, 'E')`, org);
  const ten = db.insert(`INSERT INTO tenants (org_id, event_id, name) VALUES (?,?,'T')`, org, ev), other = db.insert(`INSERT INTO tenants (org_id, event_id, name) VALUES (?,?,'L')`, org, ev);
  for (const [role, email, tid] of [['eo', 'eo@x.id', null], ['kasir', 'k@x.id', ten], ['kasir', 'l@x.id', other]])
    db.run('INSERT INTO users (org_id, tenant_id, role, name, email, pass) VALUES (?,?,?,?,?,?)', org, tid, role, email, email, hash);
  const call = (headers) => async (p, body, want = 200) => {
    const res = await fetch(base + '/api/' + p, { headers: { ...headers, ...(body && { 'Content-Type': 'application/json' }) }, ...(body && { method: 'POST', body: JSON.stringify(body) }) });
    const data = await res.json();
    assert.equal(res.status, want, `${p}: ${JSON.stringify(data)}`);
    return { data, res };
  };
  const as = async (email) => {
    const { res } = await call({})('login', { email, password: PW });
    const c = call({ cookie: res.headers.get('set-cookie').split(';')[0] });
    return async (...a) => (await c(...a)).data;
  };
  const eo = await as('eo@x.id'), k = await as('k@x.id'), l = await as('l@x.id');
  const mat = (await eo('materials', { tenant_id: ten, name: 'Oyster' })).id;
  const six = (await eo('products', { tenant_id: ten, name: 'Oyster isi 6', price: 60000, material_id: mat, pieces: 6 })).id;
  const buy = async () => (await k('orders', { method: 'vendor', items: [{ id: six, qty: 1 }] })).id;
  const alerts = async () => (await eo('dashboard?event=' + ev)).alerts;
  return { db, call, eo, k, l, ten, other, ev, mat, buy, alerts };
}

test('antrian: urut, satu kali mulai, tenant lain ditolak, yang batal keluar', async (t) => {
  const { k, l, buy, eo, ev } = await setup(t), a = await buy(), b = await buy();
  let q = await k('dapur');
  assert.deepEqual(q.map((o) => o.queue_no), [1, 2]);
  assert.deepEqual({ ...q[0].items[0] }, { name: 'Oyster isi 6', qty: 1, pieces: 6, material: 'Oyster' });
  assert.equal((await l('dapur')).length, 0);
  await l(`orders/${a}/masak`, { aksi: 'mulai' }, 404);
  await k(`orders/${a}/masak`, { aksi: 'selesai' }, 409);
  await k(`orders/${a}/masak`, { aksi: 'mulai' });
  await k(`orders/${a}/masak`, { aksi: 'mulai' }, 409);
  await k(`orders/${a}/masak`, { aksi: 'selesai' });
  await k(`orders/${b}/batal`, { reason: 'x' });
  assert.equal((await k('dapur')).length, 0);
  const r = await eo('dapur/riwayat?event=' + ev);
  assert.equal(r.cooked[0].items, '1x Oyster isi 6 (6 Oyster)');
  assert.equal(r.cooked[0].cook, 'k@x.id');
});

test('stok: 6 dipesan, 10 terpakai, 4 ketahuan; catatan gosong menjelaskan sebagian', async (t) => {
  const { db, k, l, mat, buy, alerts } = await setup(t);
  await k('stok', { kind: 'hitung', material_id: mat, pieces: 50 });
  await l('stok', { kind: 'hitung', material_id: mat, pieces: 50 }, 404);
  const a = await buy();
  await k('stok', { kind: 'hitung', material_id: mat, pieces: 40 }, 400);
  db.run('UPDATE stock SET at = at - 1000');
  await k(`orders/${a}/masak`, { aksi: 'mulai' });
  await k(`orders/${a}/masak`, { aksi: 'selesai' });
  await k('stok', { kind: 'masuk', material_id: mat, pieces: 20 });
  await k('stok', { kind: 'hitung', material_id: mat, pieces: 60 });
  let [al] = await alerts();
  assert.deepEqual([al.type, al.amount, al.unit], ['Stok terpakai lebih banyak', 4, 'Oyster']);
  db.run('INSERT INTO extras (tenant_id, material_id, user_id, pieces, reason, at) SELECT tenant_id, material_id, user_id, 4, ?, at FROM stock WHERE kind = ?', 'gosong', 'masuk');
  assert.equal((await alerts()).length, 0);
});

test('kamera: 10 terlihat untuk pesanan 6 ketahuan, satu salah hitung diabaikan', async (t) => {
  const { db, call, eo, k, l, ten, ev, mat, buy, alerts } = await setup(t);
  const { key } = await eo('cameras', { tenant_id: ten, name: 'Panggangan' });
  await k('cameras', { tenant_id: ten, name: 'x' }, 403);
  const cam = call({ authorization: 'Bearer ' + key });
  await call({ authorization: 'Bearer salah' })('kamera/hitung', { bahan: 'Oyster', jumlah: 1 }, 401);
  await cam('kamera/hitung', { bahan: 'Kerang', jumlah: 1 }, 404);
  const a = await buy();
  await k(`orders/${a}/masak`, { aksi: 'mulai' });
  await cam('kamera/hitung', { bahan: 'oyster', jumlah: 6 });
  await cam('kamera/hitung', { bahan: 'oyster', jumlah: 10 });
  await cam('kamera/hitung', { bahan: 'oyster', jumlah: 6 });
  assert.equal((await alerts()).length, 0);
  await cam('kamera/hitung', { bahan: 'oyster', jumlah: 9 });
  await cam('kamera/hitung', { bahan: 'oyster', jumlah: 10 });
  const al = await alerts();
  assert.deepEqual(al.map((x) => [x.type, x.amount, x.user]), [['Masak lebih dari pesanan', 4, 'k@x.id']]);
  await k('dapur/ekstra', { material_id: mat, pieces: 4, reason: 'tester' });
  await l('dapur/ekstra', { material_id: mat, pieces: 4, reason: 'x' }, 404);
  assert.equal((await alerts()).length, 0);
  // Pesanan sudah lama selesai tetapi panggangan masih terisi
  db.run('UPDATE orders SET cook_start = cook_start - ?, cook_end = cook_start - ?', 90 * MIN, 60 * MIN);
  assert.equal((await alerts())[0].amount, 6);
  const [{ id }] = await eo('cameras?event=' + ev);
  await eo(`cameras/${id}/hapus`, {});
  await cam('kamera/hitung', { bahan: 'oyster', jumlah: 6 }, 401);
});

test('database versi pertama ikut diperbarui', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pantau-')), file = path.join(dir, 'a.db');
  t.after(() => fs.rmSync(dir, { recursive: true }));
  openDb(file).close();
  const raw = new DatabaseSync(file);
  raw.exec('PRAGMA foreign_keys = OFF; ALTER TABLE orders DROP COLUMN queue_no; ALTER TABLE orders DROP COLUMN cook_end;');
  raw.close();
  const db = openDb(file);
  assert.equal(db.get('SELECT COUNT(queue_no) + COUNT(cook_end) n FROM orders').n, 0);
  db.close();
});
