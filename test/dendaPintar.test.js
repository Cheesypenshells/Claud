import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MemoryStore } from '../src/store/memory.js';
import { buatSesi } from '../src/sesi.js';
import { handlePesan } from '../src/handlers.js';

const OWNER = '6285930250416';
const G = 'peng@g.us';

async function siapkan() {
  const store = new MemoryStore();
  const ctx = { store, ownerIds: new Set([OWNER]), sesi: buatSesi(null) };
  await store.append('Event', { kode: 'TGL26-11', kota: 'Tegal', mulai: '2026-11-24', selesai: '2026-11-29', status: 'AKTIF', bagi_hasil_persen: 30 });
  await store.append('Grup', { group_id: G, kode_event: 'TGL26-11', jenis: 'pengeluaran', nama: 'Pengeluaran' });
  await store.append('Karyawan', { nama: 'George', nomor_wa: '085930250416' });
  await store.append('Karyawan', { nama: 'Imam', nomor_wa: '085198789241' });
  for (const [nama, peran] of [['George', 'PIC'], ['Imam', 'Tetap'], ['Bima', 'Tetap'], ['Adit', 'Tetap']]) {
    await store.append('Tim Event', { kode_event: 'TGL26-11', nama, peran, status: 'AKTIF', mulai: '2026-11-24' });
  }
  for (const [bagian, nama] of [['Pemanggang', 'Imam'], ['Getok', 'Bima'], ['Plating', 'Adit']]) {
    await store.append('Tugas Harian', { tanggal: '2026-11-26', kode_event: 'TGL26-11', bagian, nama, status: 'OK' });
  }
  return { store, ctx };
}
const kirim = (ctx, text, extra = {}) => handlePesan(ctx, { id: `m${Math.random()}`, groupId: G, groupName: 'Pengeluaran', senderId: OWNER, senderName: 'George', text, adaFoto: false, waktu: new Date('2026-11-26T12:00:00Z'), ...extra }).then((r) => r.map((x) => x.text).join('\n'));

test('"denda 100.000 imam pemanggang oyster gosong": bot catat, rinci siapa/alasan/oleh/tanggal/tempat; tanpa #', async () => {
  const { store, ctx } = await siapkan();
  const r = await kirim(ctx, 'denda 100.000 imam pemanggang oyster gosong');
  assert.match(r, /Oke, dicatat.*Denda \*Rp 100.000\* untuk \*Imam\* \(Pemanggang\)/s);
  assert.match(r, /Alasan: oyster gosong/);
  assert.match(r, /Diputuskan: George.*2026-11-26.*Tegal \(TGL26-11\)/s);
  const d = (await store.all('Denda'))[0];
  assert.deepEqual([d.nama, d.jumlah, d.bagian, d.tempat, d.oleh, d.kode_event], ['Imam', 100000, 'Pemanggang', 'Tegal', 'George', 'TGL26-11']);
  assert.match(d.alasan, /oyster gosong/);
});

test('tag WhatsApp (@) dan bagian tanpa nama dikenali; yang bukan owner/PIC diabaikan', async () => {
  const { store, ctx } = await siapkan();
  assert.match(await kirim(ctx, 'kasih denda 50rb @6285198789241 telat buka booth', { mentions: ['6285198789241'] }), /Denda \*Rp 50.000\* untuk \*Imam\*.*telat buka booth/s);
  assert.match(await kirim(ctx, 'denda 75rb getok oyster kurang bersih'), /Denda \*Rp 75.000\* untuk \*Bima\* \(Getok, yang bertugas hari itu\)/);
  // karyawan biasa menulis "denda ..." di grup: diabaikan (bukan keputusan)
  const sebelum = (await store.all('Denda')).length;
  await kirim(ctx, 'denda 100rb adit', { senderId: '6289999999999', senderName: 'Adit' });
  assert.equal((await store.all('Denda')).length, sebelum);
});

test('bot bertanya kalau kurang: nominal, siapa, alasan; "denda parkir 20rb" tetap pengeluaran biasa', async () => {
  const { store, ctx } = await siapkan();
  const tanya1 = await kirim(ctx, 'kasih denda imam gosong');
  assert.match(tanya1, /Berapa nominal dendanya/);
  assert.match(await kirim(ctx, '100rb'), /Oke, dicatat.*Rp 100.000.*Imam/s);
  const tanya2 = await kirim(ctx, 'denda 50rb imam');
  assert.match(tanya2, /Alasannya apa/);
  assert.match(await kirim(ctx, 'telat datang'), /Alasan: telat datang/);
  assert.equal((await store.all('Denda')).length, 2);
  assert.match(await kirim(ctx, 'kasih denda 30rb'), /Untuk siapa/);
  assert.match(await kirim(ctx, 'batal'), /Dibatalkan/);
  // pengeluaran biasa yang kebetulan berawalan "denda": tidak ditanyakan
  const r = await kirim(ctx, 'denda parkir 20rb');
  assert.doesNotMatch(r, /Untuk siapa|Oke, dicatat.*Denda \*/);
  assert.equal((await store.all('Denda')).length, 2);
});

test('turunkan nilai kalimat biasa; #denda daftar & #gajian menampilkan tanggal, tempat, alasan, oleh', async () => {
  const { store, ctx } = await siapkan();
  await kirim(ctx, 'denda 100rb imam pemanggang gosong');
  const nilai = await kirim(ctx, 'turunkan nilai bima 5 poin karena lupa foto cooler');
  assert.match(nilai, /Nilai turun \*5 poin\* untuk \*Bima\*/);
  assert.equal((await store.all('Tindakan Komplain'))[0].tindakan, 'NILAI');
  const daftar = await kirim(ctx, '#denda daftar');
  assert.match(daftar, /Imam.*total denda Rp 100.000.*26 Nov, Tegal \(Pemanggang\).*gosong.*oleh George/s);
  assert.match(daftar, /Bima.*Turun nilai: nilai turun 5 poin.*lupa foto cooler/s);
  const { rincianGajian } = await import('../src/gajian.js');
  const imam = (await rincianGajian({ store }, { kode: 'TGL26-11' })).orang.find((o) => o.nama === 'Imam');
  assert.equal(imam.potongan.length, 1);
  assert.equal(imam.denda.lain, 100000);
});
