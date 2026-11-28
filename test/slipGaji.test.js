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

test('slip gaji tanggal 3 jam 08.00: ke tiap karyawan (yang bernomor), laporan ke owner; sekali; bisa dimatikan; tanpa pengingat owner di hari lain', async () => {
  const { store, ctx } = await siapkan();
  assert.equal((await tugasSlipGaji(ctx, waktu('2026-12-02', '09:00'))).length, 0);
  assert.equal((await tugasSlipGaji(ctx, waktu('2026-12-03', '07:30'))).length, 0);
  const k = await tugasSlipGaji(ctx, waktu('2026-12-03', '08:05'));
  const veri = k.find((x) => x.nomor === '6287781278232');
  assert.match(veri.text, /SLIP GAJI NOVEMBER 2026.*Kepada: \*Veri\*.*Dibayar: 3 Desember 2026.*TGL26-11.*TOTAL DITERIMA.*PENILAIAN KPI/s);
  const adit = k.find((x) => x.nomor === '6285183051702');
  assert.match(adit.text, /Potongan: −Rp 125.000.*Telat absen.*telat 20 menit.*Denda owner\/PIC.*oyster gosong.*oleh George/s);
  const lapor = k.find((x) => x.nomor === OWNER);
  assert.match(lapor.text, /terkirim ke: Adit, Veri.*Belum ada nomor WhatsApp: Bima/s);
  assert.equal((await tugasSlipGaji(ctx, waktu('2026-12-03', '12:00'))).length, 0);
  // dimatikan lewat Pengaturan
  await store.append('Pengaturan', { kunci: 'slip_gaji_otomatis', nilai: 'tidak' });
  const { ctx: ctx2 } = { ctx: { ...ctx, sesi: buatSesi(null) } };
  assert.equal((await tugasSlipGaji(ctx2, waktu('2026-12-03', '08:05'))).length, 0);
});

test('#slip: pratinjau satu orang atau semua; #slip kirim mengirim ke chat pribadi karyawan; bukan owner ditolak', async () => {
  const { ctx } = await siapkan();
  const dm = (senderId, text) => handlePesan(ctx, { id: `s${Math.random()}`, groupId: `${senderId}@s.whatsapp.net`, senderId, senderName: 'X', text, pribadi: true, adaFoto: false, waktu: waktu('2026-12-02', '10:00') });
  assert.match((await dm('6281234567890', '#slip'))[0].text, /hanya untuk owner/);
  const satu = await dm(OWNER, '#slip Veri 2026-11');
  assert.equal(satu.length, 1);
  assert.match(satu[0].text, /Kepada: \*Veri\*/);
  const kirim = await dm(OWNER, '#slip kirim');
  assert.deepEqual(kirim.filter((x) => x.nomor).map((x) => x.nomor).sort(), ['6285183051702', '6287781278232']);
  assert.match(kirim.at(-1).text, /dikirim ke 2 orang.*Belum ada nomor: Bima/s);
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
