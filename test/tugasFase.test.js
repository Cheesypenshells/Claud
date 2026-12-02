import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MemoryStore } from '../src/store/memory.js';
import { buatSesi } from '../src/sesi.js';
import { perintahTugasFase, faseHari, ringkasChecklist } from '../src/tugasFase.js';
import { buatJobdesk } from '../src/jobdesk.js';

const event = { kode: 'PLM26-12', kota: 'Palembang', mulai: '2026-12-03', selesai: '2026-12-13', status: 'AKTIF', pic: 'George', kasir_antrian: 'Alam', pemanggang: 'Imam' };
async function siap() {
  const store = new MemoryStore();
  const ctx = { store, ownerIds: new Set(['1']), sesi: buatSesi(null), terakhir: new Map() };
  await store.append('Event', event);
  for (const [nama, peran] of [['George', 'PIC'], ['Alam', 'Tetap'], ['Imam', 'Tetap'], ['Adit', 'Tetap'], ['Veri', 'Tetap'], ['Bima', 'Tetap']]) {
    await store.append('Tim Event', { kode_event: 'PLM26-12', nama, peran, status: 'AKTIF', mulai: '2026-12-03' });
  }
  return ctx;
}
const lap = (ctx, tag, nama, tanggal, tahap, jam = '10:00 WIB') => ctx.store.append('Laporan Foto', { id: `L${Math.random()}`, tanggal, kode_event: 'PLM26-12', tahap, tag, nama, jam, status: 'OK', jumlah_foto: 2 });

test('faseHari: sebelum mulai = loading in, hari event = harian, sesudah selesai = loading out', () => {
  assert.equal(faseHari(event, '2026-12-02'), 'loadingin');
  assert.equal(faseHari(event, '2026-12-03'), 'harian');
  assert.equal(faseHari(event, '2026-12-13'), 'harian');
  assert.equal(faseHari(event, '2026-12-14'), 'loadingout');
});

test('#tugas saat loading in: jobdesk dengan centang yang sudah mengumpulkan dan daftar yang belum', async () => {
  const ctx = await siap();
  await buatJobdesk(ctx, event, { waktu: new Date('2026-12-01T03:00:00Z') });
  const pj = (await ctx.store.all('Jobdesk')).find((j) => j.tag === 'booth').nama;
  await lap(ctx, 'booth', pj, '2026-12-02', 'Loading in');
  const r = (await perintahTugasFase(ctx, { waktu: new Date('2026-12-02T16:50:00Z') }, event))[0].text;
  assert.match(r, /TUGAS LOADING IN/);
  assert.match(r, /✅ Booth bagian bawah/);
  assert.match(r, /❌ Gudang/);
  assert.match(r, /Belum mengumpulkan:/);
  assert.match(r, /Kasir|kasir/);
  assert.doesNotMatch(r, /TUGAS HARI INI/);
  assert.equal((await ctx.store.all('Tugas Harian')).length, 0);
});

test('#tugas hari event: pembagian bagian + status laporan tiap bagian, yang belum disebut namanya', async () => {
  const ctx = await siap();
  await lap(ctx, 'grill', 'Imam', '2026-12-04', 'Laporan harian', '08:40 WIB');
  const r = (await perintahTugasFase(ctx, { waktu: new Date('2026-12-04T03:00:00Z') }, event))[0].text;
  assert.match(r, /TUGAS HARI INI PLM26-12/);
  assert.match(r, /STATUS LAPORAN HARI INI/);
  assert.match(r, /🔥 Pemanggang – Imam: ✅ #grill 08:40 WIB/);
  assert.match(r, /🦪 Getok – Veri, Bima: ❌ #cooler/);
  assert.match(r, /Belum mengumpulkan:.*Alam \(#depan\).*Veri, Bima \(#cooler\)|Belum mengumpulkan:.*Alam \(#depan\)/);
  assert.match(r, /Adit \(#nampan\)/);
});

test('#tugas setelah event selesai: loading out; bisa dipaksa dengan argumen', async () => {
  const ctx = await siap();
  const r = (await perintahTugasFase(ctx, { waktu: new Date('2026-12-14T03:00:00Z') }, event))[0].text;
  assert.match(r, /TUGAS LOADING OUT/);
  const paksa = (await perintahTugasFase(ctx, { waktu: new Date('2026-12-04T03:00:00Z') }, event, 'loadingin'))[0].text;
  assert.match(paksa, /TUGAS LOADING IN/);
});

test('ringkasChecklist menyebut siapa yang belum mengumpulkan', () => {
  const r = ringkasChecklist('📋 x\n✅ Booth: Alam 10:00 👷 Alam\n❌ Gudang → *#gudang* + foto _(x)_ 👷 Imam\n❌ Display → *#display* 👷 Alam 🤝 Bima');
  assert.match(r, /Selesai 1\/3/);
  assert.match(r, /Imam \(#gudang\)/);
  assert.match(r, /Alam \(#display\)/);
});
