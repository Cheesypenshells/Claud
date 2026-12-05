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

test('penilaian harian: balasan pada pertanyaan lama dicatat untuk ORANG & TANGGAL yang dikutip, bukan yang kebetulan giliran', async () => {
  const { handlePesan } = await import('../src/handlers.js');
  const { bacaKutipanNilai, mulaiNilaiHarian } = await import('../src/nilaiHarian.js');
  const PIC = '6282222222222';
  assert.deepEqual(bacaKutipanNilai('📝 *Penilaian harian PLM26-12* – 4 Des (5/5)\n*Bima* – Getok\n• Es batu dipesan jam 09.30', new Date('2026-12-05T15:44:00Z')), { kode: 'PLM26-12', tanggal: '2026-12-04', nama: 'Bima' });
  const ctx = await siap();
  await ctx.store.append('Karyawan', { nama: 'George', nomor_wa: '081111111111' });
  for (const [tgl, nama, bagian] of [['2026-12-04', 'Bima', 'Getok'], ['2026-12-05', 'Adit', 'Plating'], ['2026-12-05', 'Bima', 'Getok']]) await ctx.store.append('Tugas Harian', { tanggal: tgl, kode_event: 'PLM26-12', bagian, nama, status: 'OK' });
  await mulaiNilaiHarian(ctx, event, '2026-12-05', { nomor: PIC });   // sesi: giliran Adit (5 Des)
  const dm = (text, kutipan) => handlePesan(ctx, { id: `d${Math.random()}`, groupId: 'dm', pribadi: true, senderId: PIC, senderName: 'George', text, adaFoto: false, kutipan, waktu: new Date('2026-12-05T15:44:00Z') }).then((r) => r.map((x) => x.text).join('\n'));
  ctx.ownerIds.add(PIC);
  const r = await dm('60 oyster pecah', { teks: '📝 *Penilaian harian PLM26-12* – 4 Des (5/5)\n*Bima* – Getok\n• Es batu dipesan jam 09.30 & cooler box siap?' });
  assert.match(r, /Bima\*: 60 → \*Sudah cukup\*.*oyster pecah.*\(4 Des\)/s);
  const rows = (await ctx.store.all('Nilai Harian')).filter((x) => x.status === 'OK');
  assert.deepEqual(rows.map((x) => [x.tanggal, x.nama, x.poin, x.bagian]), [['2026-12-04', 'Bima', 60, 'Getok']]);   // Adit TIDAK terisi 60
  // balasan tanpa kutipan / kutipan giliran sekarang tetap berjalan normal untuk orang yang sedang giliran
  const normal = await dm('80 rapi', { teks: '📝 *Penilaian harian PLM26-12* – 5 Des (1/2)\n*Adit* – Plating' });
  assert.match(normal, /Adit\*: 80/);
  assert.ok((await ctx.store.all('Nilai Harian')).some((x) => x.nama === 'Adit' && x.tanggal === '2026-12-05' && x.poin === 80));
});
