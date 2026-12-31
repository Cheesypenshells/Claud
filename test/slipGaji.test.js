import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MemoryStore } from '../src/store/memory.js';
import { buatSesi } from '../src/sesi.js';
import { handlePesan } from '../src/handlers.js';
import { tugasSlipGaji, teksSlip } from '../src/slipGaji.js';
import { gajiBulanan, teksGajiBulan } from '../src/gajiBulanan.js';

const OWNER = '6285930250416';
async function siapkan() {
  const store = new MemoryStore();
  const ctx = { store, ownerIds: new Set([OWNER]), sesi: buatSesi(null) };
  await store.append('Event', { kode: 'TGL26-11', kota: 'Tegal', mulai: '2026-11-24', selesai: '2026-11-29', status: 'AKTIF', bagi_hasil_persen: 30 });
  for (const [nama, hp] of [['Veri', '087781278232'], ['Adit', '085183051702'], ['Bima', '']]) {
    await store.append('Karyawan', { nama, nomor_wa: hp, bank: 'DANA', no_rekening: hp, atas_nama: nama });
    await store.append('Tim Event', { kode_event: 'TGL26-11', nama, peran: 'Tetap', status: 'AKTIF', mulai: '2026-11-24' });
    await store.append('Absensi', { kode_event: 'TGL26-11', tanggal: '2026-11-25', nama, telat_menit: nama === 'Adit' ? 20 : 0, denda: nama === 'Adit' ? 25000 : 0, status: 'OK' });
  }
  for (let h = 24; h <= 29; h++) await store.append('Omzet', { kode_event: 'TGL26-11', tanggal: `2026-11-${h}`, omzet: 3000000, status: 'OK' });
  await store.append('Denda', { tanggal: '2026-11-26', kode_event: 'TGL26-11', nama: 'Adit', jumlah: 100000, jenis: 'Denda owner/PIC', alasan: 'oyster gosong', oleh: 'George', status: 'OK', bagian: 'Pemanggang', tempat: 'Tegal' });
  return { store, ctx };
}
const waktu = (tgl, hhmm) => new Date(`${tgl}T${hhmm}:00+07:00`);

test('slip gaji tanggal 3 jam 08.00: semua slip ke OWNER saja (tidak ke karyawan), satu pesan per orang; sekali; bisa dimatikan', async () => {
  const { store, ctx } = await siapkan();
  assert.equal((await tugasSlipGaji(ctx, waktu('2026-12-02', '09:00'))).length, 0);
  assert.equal((await tugasSlipGaji(ctx, waktu('2026-12-03', '07:30'))).length, 0);
  const k = await tugasSlipGaji(ctx, waktu('2026-12-03', '08:05'));
  assert.ok(k.every((x) => x.nomor === OWNER)); // tidak pernah ke karyawan
  assert.equal(k.length, 4);                    // 1 pengantar + 3 file Excel (Veri, Adit, Bima)
  assert.match(k[0].text, /Bot tidak mengirim ke karyawan/);
  const veri = k.find((x) => /Veri/.test(x.dokumen?.namaFile || ''));
  assert.match(veri.dokumen.namaFile, /Slip Gaji Veri November 2026\.xlsx/);
  assert.match(veri.text, /Slip gaji November 2026 — \*Veri\*.*Total diterima/s);
  assert.equal(veri.dokumen.buffer.subarray(0, 2).toString(), 'PK'); // berkas zip/xlsx valid
  const adit = k.find((x) => /Adit/.test(x.dokumen?.namaFile || ''));
  assert.match(adit.text, /potongan Rp 125.000/);
  assert.equal((await tugasSlipGaji(ctx, waktu('2026-12-03', '12:00'))).length, 0);
  await store.append('Pengaturan', { kunci: 'slip_gaji_otomatis', nilai: 'tidak' });
  assert.equal((await tugasSlipGaji({ ...ctx, sesi: buatSesi(null) }, waktu('2026-12-03', '08:05'))).length, 0);
});

test('#slip: owner melihat semua atau satu orang, satu pesan per orang; tidak ada pengiriman ke karyawan; bukan owner ditolak', async () => {
  const { ctx } = await siapkan();
  const dm = (senderId, text) => handlePesan(ctx, { id: `s${Math.random()}`, groupId: `${senderId}@s.whatsapp.net`, senderId, senderName: 'X', text, pribadi: true, adaFoto: false, waktu: waktu('2026-12-02', '10:00') });
  assert.match((await dm('6281234567890', '#slip'))[0].text, /hanya untuk owner/);
  const satu = await dm(OWNER, '#slip Veri 2026-11');
  assert.equal(satu.length, 1);
  assert.match(satu[0].text, /Slip gaji November 2026 — \*Veri\*/);
  assert.match(satu[0].dokumen.namaFile, /Veri/);
  const semua = await dm(OWNER, '#slip');
  assert.equal(semua.length, 3);
  const kirim = await dm(OWNER, '#slip kirim');
  assert.match(kirim[0].text, /Bot tidak mengirim slip ke karyawan/);
  assert.ok(kirim.every((x) => !x.nomor));
});

test('#gajibulan: ringkasan "worth it" untuk owner (total gaji, ditanggung perusahaan, persen dari omzet)', async () => {
  const { ctx } = await siapkan();
  const dm = (text) => handlePesan(ctx, { id: `g${Math.random()}`, groupId: `${OWNER}@s.whatsapp.net`, senderId: OWNER, senderName: 'G', text, pribadi: true, adaFoto: false, waktu: waktu('2026-12-02', '10:00') }).then((r) => r.map((x) => x.text).join('\n'));
  const r = await dm('#gajibulan 2026-11');
  assert.match(r, /Ringkasan bulan ini \(patokan owner\).*Total gaji karyawan tetap: Rp .*\(3 orang\).*Omzet event bulan ini: Rp 18.000.000.*% dari omzet/s);
  assert.doesNotMatch(r, /gajian|reminder/i);
});

test('slip: potongan dan bonus tampil dengan alasan; event sedikit tanpa surplus', () => {
  const g = gajiBulanan([{ event: { kode: 'A', kota: 'Semarang', mulai: '2026-11-14', selesai: '2026-11-22' }, barisTim: [{ nama: 'Alam', peran: 'Tetap', hari: 20, upah: 0, bonus: 0 }], bonusKerajinan: { orang: ['Alam'], nominal: 200000, total: 200000 } }], {}, {})[0];
  const t = teksSlip({ g, kpi: { skor: 92, rewardBatas: 90, peringkat: 1 }, skorEvent: [{ kode: 'A', total: 92, absen: 20, kinerja: 36, attitude: 18, karir: 18, potongan: [] }], rekening: 'BCA 123 a.n. Alam', bulan: '2026-11' });
  assert.match(t, /20 hari × Rp 250.000 \(1 senior\).*penghasilan event \*Rp 5.000.000\*/s);
  assert.match(t, /Bonus bulanan \(event banyak\): Rp 2.500.000/);
  assert.match(t, /Bonus kerajinan absensi: Rp 200.000/);
  assert.match(t, /TOTAL DITERIMA: Rp 5.200.000.*BCA 123.*Skor bulan ini: \*92 \/ 100\*.*peringkat 1/s);
});
