import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gajiBulanan, bonusBulananPerBulan, teksGajiBulan } from '../src/gajiBulanan.js';

const hasilEvent = (kode, mulai, selesai, barisTim, bonusKerajinan = { orang: [], nominal: 200000, total: 0 }) => ({ event: { kode, mulai, selesai }, barisTim, bonusKerajinan });
const tetap = (nama, hari, extra = {}) => ({ nama, peran: 'Tetap', hari, upah: 0, bonus: 0, owner: false, ...extra });

test('gaji bulanan: 2 event 25 hari x Rp 150.000 = 3,75 jt -> pokok 2,5 jt + surplus 1,25 jt (bonus bulanan), dengan catatan', () => {
  const hasil = [hasilEvent('A', '2026-12-01', '2026-12-12', [tetap('Alam', 12)]), hasilEvent('B', '2026-12-18', '2026-12-30', [tetap('Alam', 13)])];
  const [g] = gajiBulanan(hasil, {}, {});
  assert.equal(g.hari, 25);
  assert.equal(g.penghasilan, 3750000);
  assert.equal(g.surplus, 1250000);
  assert.equal(g.pokokDibayar, 2500000);
  assert.equal(g.total, 3750000);
  assert.match(g.catatan[0], /Bonus bulanan Rp 1.250.000.*25 hari × Rp 150.000 = Rp 3.750.000.*A 12 hari \+ B 13 hari/);
  assert.deepEqual(bonusBulananPerBulan([g]), { '2026-12': 1250000 });
});

test('gaji bulanan: di bawah pokok tetap dibayar pokok; potongan dari pokok; semua bonus dijumlah dengan catatan', () => {
  const hasil = [hasilEvent('A', '2026-11-14', '2026-11-22', [tetap('Veri', 8), tetap('Adit', 8)], { orang: ['Veri'], nominal: 200000, total: 200000 }),
    hasilEvent('B', '2026-11-24', '2026-11-29', [tetap('Veri', 6), tetap('Adit', 4)])];
  const bahan = { absensi: [{ kode_event: 'A', nama: 'Adit', tanggal: '2026-11-15', telat_menit: 20, denda: 25000, status: 'OK' }],
    denda: [{ kode_event: 'B', nama: 'Adit', tanggal: '2026-11-26', jumlah: 100000, jenis: 'Denda owner/PIC', alasan: 'gosong', oleh: 'George', status: 'OK' }] };
  const g = Object.fromEntries(gajiBulanan(hasil, bahan, {}).map((x) => [x.nama, x]));
  assert.equal(g.Veri.hari, 14);
  assert.equal(g.Veri.penghasilan, 2100000);
  assert.equal(g.Veri.surplus, 0);
  assert.equal(g.Veri.pokokDibayar, 2500000);          // pokok penuh walau penghasilan < 2,5 jt
  assert.equal(g.Veri.kerajinan, 200000);
  assert.equal(g.Veri.total, 2700000);
  assert.equal(g.Adit.potongan, 125000);               // telat 25rb + denda 100rb, dari gaji pokok
  assert.equal(g.Adit.pokokDibayar, 2375000);
  assert.match(g.Adit.catatan.join(' '), /Potongan Rp 125.000 dari gaji pokok/);
  assert.match(teksGajiBulan(gajiBulanan(hasil, bahan, {}), '2026-11'), /Veri.*14 hari.*🔴 \*Minus Rp 400.000\* ditanggung perusahaan.*bonus kerajinan Rp 200.000.*Total diterima: Rp 2.700.000/s);
});

test('gaji bulanan: upah harian tetap bisa diubah (Pengaturan upah_harian_tetap)', () => {
  const hasil = [hasilEvent('A', '2026-12-01', '2026-12-20', [tetap('Bima', 20)])];
  assert.equal(gajiBulanan(hasil, {}, {})[0].surplus, 500000);                         // 20 x 150rb = 3 jt
  assert.equal(gajiBulanan(hasil, {}, { upah_harian_tetap: '175000' })[0].surplus, 1000000); // 20 x 175rb = 3,5 jt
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
  assert.match(r, /Gaji bulanan November 2026.*Veri.*hari × Rp 150.000.*Gaji pokok Rp 2.500.000/s);
});

test('event sedikit: 1 event 5 hari = Rp 750.000, minus Rp 1.750.000 ditanggung perusahaan, gaji pokok tetap penuh', () => {
  const hasil = [hasilEvent('A', '2026-12-10', '2026-12-14', [tetap('Alam', 5), tetap('Adit', 5)])];
  const g = gajiBulanan(hasil, {}, {})[0];
  assert.equal(g.penghasilan, 750000);
  assert.equal(g.defisit, 1750000);
  assert.equal(g.surplus, 0);
  assert.equal(g.pokokDibayar, 2500000);
  assert.equal(g.total, 2500000);
  assert.match(g.catatan[0], /Gaji pokok tetap dibayar penuh; kekurangan Rp 1.750.000 ditanggung perusahaan/);
  assert.match(teksGajiBulan(gajiBulanan(hasil, {}, {}), '2026-12'), /🔴 Ditanggung perusahaan \(event sedikit\): Rp 3.500.000/);
});
