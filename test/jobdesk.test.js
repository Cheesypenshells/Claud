import { test } from 'node:test';
import assert from 'node:assert/strict';
test('anggotaKerja: pemanggang tetap event paling depan, jadi memegang tim booth', async () => {
  const { anggotaKerja, bagiJobdesk } = await import('../src/jobdesk.js');
  const { MemoryStore } = await import('../src/store/memory.js');
  const store = new MemoryStore();
  for (const [nama, peran] of [['Veri', 'Tetap'], ['ELGAN', 'DW']]) await store.append('Tim Event', { kode_event: 'X1', nama, peran, status: 'AKTIF' });
  assert.deepEqual(await anggotaKerja({ store }, { kode: 'X1' }), ['Veri', 'ELGAN']);
  const orang = await anggotaKerja({ store }, { kode: 'X1', pemanggang: 'Elgan' });
  assert.deepEqual(orang, ['ELGAN', 'Veri']);
  const bagi = Object.fromEntries(bagiJobdesk(orang).map((t) => [t.tag, t.nama]));
  assert.deepEqual(bagi.booth, ['ELGAN']);
  assert.deepEqual(bagi.gudang, ['Veri']);
});

test('waktuTutup: tutup_khusus per tanggal menggantikan jam tutup biasa (Natal/tahun baru 01.00 dini hari)', async () => {
  const { waktuTutup } = await import('../src/absensi.js');
  const e = { kota: 'SUMARECON BANDUNG', jam_tutup: '', tutup_khusus: '2026-12-25=01:00; 2026-12-31=01.00' };
  assert.equal(waktuTutup(e, '2026-12-24').toISOString(), '2026-12-24T15:00:00.000Z'); // 22.00 WIB
  assert.equal(waktuTutup(e, '2026-12-25').toISOString(), '2026-12-25T18:00:00.000Z'); // 01.00 WIB tanggal 26
  assert.equal(waktuTutup(e, '2026-12-31').toISOString(), '2026-12-31T18:00:00.000Z');
});

test('aktifPada: anggota yang sudah selesai (Tim Event.selesai) tidak ikut hari sesudahnya', async () => {
  const { aktifPada } = await import('../src/absensi.js');
  const alam = { nama: 'Alam', mulai: '2026-12-18', selesai: '2026-12-19' };
  assert.equal(aktifPada(alam, '2026-12-19'), true);
  assert.equal(aktifPada(alam, '2026-12-20'), false);
  assert.equal(aktifPada({ nama: 'Imam', mulai: '2026-12-18', selesai: '' }, '2027-01-02'), true);
  assert.equal(aktifPada({ nama: 'Veri', mulai: '2026-12-21', selesai: '' }, '2026-12-20'), true); // loading-in sebelum mulai tetap ikut
});
