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
