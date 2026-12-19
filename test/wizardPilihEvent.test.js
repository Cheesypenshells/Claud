import test from 'node:test';
import assert from 'node:assert/strict';
import { prosesJawaban } from '../src/wizard.js';

function sesiPalsu() {
  const m = new Map();
  return { get: (k) => m.get(k), set: (k, v) => m.set(k, v), hapus: (k) => m.delete(k) };
}

test('daftar grup tim hanya menawarkan event yang sedang berjalan atau akan datang', () => {
  const ctx = { sesi: sesiPalsu() };
  ctx.sesi.set('g1', { jenis: 'sapaan' });
  const events = [
    { kode: 'TES26-11', kota: 'Jakarta', mulai: '2026-11-06', selesai: '2026-11-12', status: 'AKTIF' },
    { kode: 'TGL26-11', kota: 'Tegal', mulai: '2026-11-24', selesai: '2026-11-29', status: 'AKTIF' },
    { kode: 'PLM26-12', kota: 'Palembang', mulai: '2026-12-03', selesai: '2026-12-13', status: 'AKTIF' },
  ];
  const waktu = new Date('2026-11-30T03:00:00Z');
  const r = prosesJawaban(ctx, { groupId: 'g1', text: '2', waktu }, { events });
  assert.match(r.balasan, /1 = PLM26-12/);
  assert.doesNotMatch(r.balasan, /TES26-11|TGL26-11/);
  assert.deepEqual(ctx.sesi.get('g1').pilihan, ['PLM26-12']);
});

test('event yang selesai hari ini masih ditawarkan; tidak ada yang tersisa -> pesan jelas', () => {
  const ctx = { sesi: sesiPalsu() };
  ctx.sesi.set('g1', { jenis: 'sapaan' });
  const events = [{ kode: 'TGL26-11', kota: 'Tegal', mulai: '2026-11-24', selesai: '2026-11-29', status: 'AKTIF' }];
  assert.match(prosesJawaban(ctx, { groupId: 'g1', text: '2', waktu: new Date('2026-11-29T10:00:00Z') }, { events }).balasan, /1 = TGL26-11/);
  ctx.sesi.set('g1', { jenis: 'sapaan' });
  assert.match(prosesJawaban(ctx, { groupId: 'g1', text: '2', waktu: new Date('2026-11-30T03:00:00Z') }, { events }).balasan, /Belum ada event yang sedang berjalan atau akan datang/);
});
