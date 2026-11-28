import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gajiBulanan, bonusBulananPerBulan, teksGajiBulan } from '../src/gajiBulanan.js';

const hasilEvent = (kode, mulai, selesai, barisTim, bonusKerajinan = { orang: [], nominal: 200000, total: 0 }) => ({ event: { kode, mulai, selesai }, barisTim, bonusKerajinan });
const tetap = (nama, hari, extra = {}) => ({ nama, peran: 'Tetap', hari, upah: 0, bonus: 0, owner: false, ...extra });
const pengisi = (n, hari) => Array.from({ length: n }, (_, i) => tetap(`Lain${i + 1}`, hari)); // senior lain di event itu

test('upah harian senior menurut jumlah yang jaga: 1=250rb, 2=200rb, 3-4=150rb, 5+=100rb', () => {
  const tarif = (n) => gajiBulanan([hasilEvent('A', '2026-12-01', '2026-12-10', [tetap('Alam', 10), ...pengisi(n - 1, 10)])], {}, {}).find((g) => g.nama === 'Alam').events[0].upahHari;
  assert.deepEqual([1, 2, 3, 4, 5, 6].map(tarif), [250000, 200000, 150000, 150000, 100000, 100000]);
});

test('gaji bulanan: 2 event 25 hari dengan 3 senior (Rp 150.000) = 3,75 jt -> pokok 2,5 jt + surplus 1,25 jt (bonus bulanan), dengan catatan', () => {
  const hasil = [hasilEvent('A', '2026-12-01', '2026-12-12', [tetap('Alam', 12), ...pengisi(2, 12)]), hasilEvent('B', '2026-12-18', '2026-12-30', [tetap('Alam', 13), ...pengisi(2, 13)])];
  const g = gajiBulanan(hasil, {}, {}).find((x) => x.nama === 'Alam');
  assert.equal(g.hari, 25);
  assert.equal(g.penghasilan, 3750000);
  assert.equal(g.surplus, 1250000);
  assert.equal(g.pokokDibayar, 2500000);
  assert.equal(g.total, 3750000);
  assert.match(g.catatan[0], /Bonus bulanan Rp 1.250.000.*A 12 hari × Rp 150.000 \(3 senior\) \+ B 13 hari × Rp 150.000 \(3 senior\) = Rp 3.750.000.*gaji pokok Rp 2.500.000/);
  assert.deepEqual(bonusBulananPerBulan([g]), { '2026-12': 1250000 });
});

test('gaji bulanan November (6 dan 5 senior = Rp 100.000/hari): minus ditanggung perusahaan, pokok penuh; potongan dari pokok; bonus dijumlah dengan catatan', () => {
  const sm = ['Veri', 'Adit', 'Alam', 'Bima', 'Imam', 'Tiara'].map((n) => tetap(n, 8));
  const tg = ['Veri', 'Adit', 'Alam', 'Bima', 'Imam'].map((n) => tetap(n, n === 'Adit' ? 4 : 6));
  const hasil = [hasilEvent('A', '2026-11-14', '2026-11-22', sm, { orang: ['Veri'], nominal: 200000, total: 200000 }), hasilEvent('B', '2026-11-24', '2026-11-29', tg)];
  const bahan = { absensi: [{ kode_event: 'A', nama: 'Adit', tanggal: '2026-11-15', telat_menit: 20, denda: 25000, status: 'OK' }],
    denda: [{ kode_event: 'B', nama: 'Adit', tanggal: '2026-11-26', jumlah: 100000, jenis: 'Denda owner/PIC', alasan: 'gosong', oleh: 'George', status: 'OK' }] };
  const g = Object.fromEntries(gajiBulanan(hasil, bahan, {}).map((x) => [x.nama, x]));
  assert.equal(g.Veri.hari, 14);
  assert.equal(g.Veri.penghasilan, 1400000);           // 14 hari x Rp 100.000
  assert.equal(g.Veri.surplus, 0);
  assert.equal(g.Veri.defisit, 1100000);
  assert.equal(g.Veri.pokokDibayar, 2500000);          // pokok penuh walau penghasilan < 2,5 jt
  assert.equal(g.Veri.kerajinan, 200000);
  assert.equal(g.Veri.total, 2700000);
  assert.equal(g.Adit.potongan, 125000);               // telat 25rb + denda 100rb, dari gaji pokok
  assert.equal(g.Adit.pokokDibayar, 2375000);
  assert.match(g.Adit.catatan.join(' '), /Potongan Rp 125.000 dari gaji pokok/);
  assert.match(teksGajiBulan(gajiBulanan(hasil, bahan, {}), '2026-11'), /Veri.*A 8 hari × Rp 100.000 \+ B 6 hari × Rp 100.000.*🔴 \*Minus Rp 1.100.000\* ditanggung perusahaan.*bonus kerajinan Rp 200.000.*Total diterima: Rp 2.700.000/s);
});

test('event sedikit: 1 senior 5 hari x Rp 250.000 = 1,25 jt; 2 senior x Rp 200.000; pokok tetap penuh, minus ditanggung perusahaan', () => {
  const sendiri = gajiBulanan([hasilEvent('A', '2026-12-10', '2026-12-14', [tetap('Alam', 5)])], {}, {})[0];
  assert.equal(sendiri.penghasilan, 1250000);
  assert.equal(sendiri.defisit, 1250000);
  assert.equal(sendiri.total, 2500000);
  const berdua = gajiBulanan([hasilEvent('A', '2026-12-10', '2026-12-14', [tetap('Alam', 5), tetap('Adit', 5)])], {}, {})[0];
  assert.equal(berdua.penghasilan, 1000000);
  assert.equal(berdua.defisit, 1500000);
  assert.match(berdua.catatan[0], /Gaji pokok tetap dibayar penuh; kekurangan Rp 1.500.000 ditanggung perusahaan/);
});

test('upah harian datar bisa mengganti tingkat (Pengaturan upah_harian_tetap)', () => {
  const hasil = [hasilEvent('A', '2026-12-01', '2026-12-20', [tetap('Bima', 20)])];
  assert.equal(gajiBulanan(hasil, {}, {})[0].penghasilan, 5000000);                           // 1 senior: 20 x 250rb
  assert.equal(gajiBulanan(hasil, {}, { upah_harian_tetap: '175000' })[0].penghasilan, 3500000); // datar 175rb
});

test('#gajibulan: owner melihat gaji bulanan lengkap; bukan owner ditolak', async () => {
  const { MemoryStore } = await import('../src/store/memory.js');
  const { buatSesi } = await import('../src/sesi.js');
  const { handlePesan } = await import('../src/handlers.js');
  const store = new MemoryStore();
  const OWNER = '6285930250416';
  const ctx = { store, ownerIds: new Set([OWNER]), sesi: buatSesi(null) };
  await store.append('Event', { kode: 'TGL26-11', kota: 'Tegal', mulai: '2026-11-24', selesai: '2026-11-29', status: 'AKTIF', bagi_hasil_persen: 30 });
  await store.append('Tim Event', { kode_event: 'TGL26-11', nama: 'Veri', peran: 'Tetap', status: 'AKTIF', mulai: '2026-11-24' });
  await store.append('Omzet', { kode_event: 'TGL26-11', tanggal: '2026-11-24', omzet: 2525000, status: 'OK' });
  const dm = (senderId, text) => handlePesan(ctx, { id: `g${Math.random()}`, groupId: `${senderId}@s.whatsapp.net`, senderId, senderName: 'X', text, pribadi: true, adaFoto: false, waktu: new Date('2026-11-30T03:00:00Z') }).then((r) => r.map((x) => x.text).join('\n'));
  assert.match(await dm('6281234567890', '#gajibulan'), /hanya untuk owner/);
  const r = await dm(OWNER, '#gajibulan 2026-11');
  assert.match(r, /Gaji bulanan November 2026.*Veri.*TGL26-11 \d+ hari × Rp 250.000.*Gaji pokok Rp 2.500.000/s);
});

test('contoh owner: November = Semarang 9 hari + Tegal 7 hari = 16 hari x Rp 100.000 = Rp 1,6 jt; selisih Rp 900.000 ditanggung perusahaan; dibayar tgl 3', () => {
  const lima = (hari) => ['A', 'B', 'C', 'D', 'E'].map((n) => tetap(n, hari));
  const hasil = [{ ...hasilEvent('SMR', '2026-11-14', '2026-11-22', lima(9)), event: { kode: 'SMR', kota: 'Semarang', mulai: '2026-11-14', selesai: '2026-11-22' } },
    { ...hasilEvent('TGL', '2026-11-24', '2026-11-30', lima(7)), event: { kode: 'TGL', kota: 'Tegal', mulai: '2026-11-24', selesai: '2026-11-30' } }];
  const g = gajiBulanan(hasil, {}, {}).find((x) => x.nama === 'A');
  assert.equal(g.hari, 16);
  assert.equal(g.penghasilan, 1600000);
  assert.equal(g.defisit, 900000);
  assert.equal(g.total, 2500000);
  const teks = teksGajiBulan(gajiBulanan(hasil, {}, {}), '2026-11');
  assert.match(teks, /dibayar tanggal 3 Desember 2026/);
  assert.match(teks, /Semarang 14–22\/11 \(9 hari\) \+ Tegal 24–30\/11 \(7 hari\)/);
  assert.match(teks, /Minus Rp 900.000\* ditanggung perusahaan/);
});

test('bulan penggajian = bulan dengan hari event terbanyak (25 Nov–10 Des -> Desember; seri -> bulan mulai)', async () => {
  const { bulanDominan } = await import('../src/util.js');
  assert.equal(bulanDominan('2026-11-25', '2026-12-10'), '2026-12'); // Nov 6 hari, Des 10 hari
  assert.equal(bulanDominan('2026-11-20', '2026-12-02'), '2026-11'); // Nov 11 hari, Des 2 hari
  assert.equal(bulanDominan('2026-11-28', '2026-12-03'), '2026-11'); // seri 3-3: bulan mulai
  assert.equal(bulanDominan('2026-12-30', '2027-01-08'), '2027-01'); // Des 2, Jan 8
  assert.equal(bulanDominan('2026-11-14', '2026-11-22'), '2026-11');
  const t = (n, h) => ({ nama: n, peran: 'Tetap', hari: h, upah: 0, bonus: 0, owner: false });
  const hasil = [{ event: { kode: 'BDG', kota: 'Bandung', mulai: '2026-11-25', selesai: '2026-12-10' }, barisTim: [t('Veri', 16)], bonusKerajinan: { orang: [], nominal: 200000, total: 0 } }];
  assert.equal(gajiBulanan(hasil, {}, {})[0].bulan, '2026-12');
});
