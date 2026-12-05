import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handlePesan } from '../src/handlers.js';
import { MemoryStore } from '../src/store/memory.js';
import { buatSesi } from '../src/sesi.js';
import { poinDari, bacaNilai, skorEvent, rekapBulanKPI } from '../src/kpi.js';
import { tugasPenilaian } from '../src/handlersKpi.js';
import { tabelKpi } from '../src/pembukuan.js';
import { hitungEvent } from '../src/laporan.js';
import { bacaData } from '../src/main.js';

const OWNER = '6281111111111';
const PIC = '6282222222222';
const G = 'keluar@g.us';
const WAKTU = new Date('2026-11-03T07:00:00Z');
const BLOK = `#event
Kode: JMB26-11
Kota: Jambi
IO: Kepo Market
Tanggal: 2-4 Nov 2026
Wilayah harga: Sumatra
Bagi hasil: 25%
Admin: 0
Target omzet: 100jt
PIC: Budi
Senior: Andi, Rudi
DW: Joko`;

function setup() {
  const store = new MemoryStore();
  const ctx = { store, ownerIds: new Set([OWNER]), sesi: buatSesi(null), terakhir: new Map() };
  let n = 0;
  const kirim = async (senderId, text, extra = {}) => (await handlePesan(ctx, {
    id: `m${++n}`, groupId: G, groupName: G, senderId, senderName: senderId === OWNER ? 'George' : 'Budi', text, adaFoto: false, waktu: WAKTU, ...extra,
  })).map((r) => r.text).join('\n');
  return { store, ctx, kirim };
}

test('poin dari nilai 1-5 atau persen; bacaan 4 angka', () => {
  assert.equal(poinDari(5, 24), 24);
  assert.equal(poinDari(4, 12), 9.6);
  assert.equal(poinDari(80, 12), 9.6);
  assert.equal(poinDari('', 12), null);
  assert.deepEqual(bacaNilai('5 4 4 3'), { absen: 5, kinerja: 4, attitude: 4, karir: 3 });
  assert.equal(bacaNilai('5 4'), null);
});

test('#nilai: sesi tanya satu per satu, lalu kinerja tim; skor = 100% individu', async () => {
  const { store, kirim } = setup();
  await kirim(OWNER, BLOK);
  await kirim(OWNER, '#omzet 2 nov 50jt');
  const r0 = await kirim(OWNER, '#nilai');
  assert.match(r0, /Penilaian KPI JMB26-11\* \(1\/3\).*\*Andi\*/s);
  assert.match(await kirim(OWNER, '5 5 5 5'), /\(2\/3\).*\*Rudi\*/s);
  assert.match(await kirim(OWNER, '4 4 4 4 rajin tapi sering telat'), /\(3\/3\).*\*Joko\*/s);
  assert.match(await kirim(OWNER, 'lewati'), /kinerja tim JMB26-11/);
  const akhir = await kirim(OWNER, '4');
  // 100% individu: Andi 5 5 5 5 = 100 (tanpa penilaian kelompok)
  assert.match(akhir, /Andi: individu 100\/100 = \*100\*/);
  assert.match(akhir, /Rudi: individu 80\/100/);
  assert.match(akhir, /Joko: individu -\/100/);
  const n = await store.all('Nilai KPI');
  assert.equal(n.find((x) => x.nama === 'Rudi').catatan, 'rajin tapi sering telat');
  // ubah satu nilai langsung
  assert.match(await kirim(OWNER, '#nilai Joko 3 3 3 3'), /Nilai Joko \(JMB26-11\): individu \*60\/100\*, total 60/);
});

test('#poin plus/minus, #kpi owner saja, skor bulan dibatasi 100', async () => {
  const { store, kirim } = setup();
  await store.append('Pengaturan', { kunci: 'gaji_mulai', nilai: '2026-01-01' }); // event tes (Nov) ikut penggajian
  await kirim(OWNER, BLOK);
  await kirim(OWNER, '#nilai Andi 5 5 5 5');
  await kirim(OWNER, '#nilai tim 5');
  assert.match(await kirim(OWNER, '#poin Andi -10 SOP closing tidak dikerjakan'), /Andi\* -10 poin.*K0001/s);
  assert.match(await kirim(OWNER, '#poin Andi +20 bantu masak bumbu'), /\+20 poin/);
  assert.match(await kirim(PIC, '#poin Andi +5 rajin'), /hanya bisa dicatat owner/);
  assert.match(await kirim(PIC, '#kpi'), /bersifat pribadi/);
  const kpi = await kirim(OWNER, '#kpi');
  assert.match(kpi, /KPI November 2026.*1\. Andi \(Tetap\): \*100\*/s);
  assert.match(await kirim(OWNER, '#kpi Andi'), /komponen 100 \+ plus 20 − minus 10/);
  assert.match(await kirim(OWNER, '#poinbatal K0002'), /dibatalkan/);
  assert.match(await kirim(OWNER, '#kpi Andi'), /Skor akhir: \*90\/100\*/);
  assert.equal((await store.all('Poin KPI')).length, 2);
});

test('chat pribadi: PIC menjawab penilaian dari bot; orang lain diabaikan', async () => {
  const { store, ctx, kirim } = setup();
  await kirim(OWNER, BLOK);
  await store.append('Karyawan', { kode: 'K01', nama: 'Budi', nomor_wa: '082222222222', peran: 'PIC', status: 'AKTIF' });
  // sehari setelah event selesai (4 Nov) jam 10.00 WIB
  const tugas = await tugasPenilaian(ctx, new Date('2026-11-05T03:30:00Z'));
  assert.equal(tugas.length, 1);
  assert.equal(tugas[0].nomor, PIC);
  assert.match(tugas[0].text, /Penilaian KPI JMB26-11/);
  assert.equal((await tugasPenilaian(ctx, new Date('2026-11-05T05:00:00Z'))).length, 0); // tidak ditanya dua kali
  const dm = async (senderId, text) => (await handlePesan(ctx, { id: 'd', groupId: `${senderId}@s.whatsapp.net`, senderId, text, pribadi: true, waktu: WAKTU })).map((r) => r.text).join('\n');
  assert.match(await dm(PIC, '5 4 4 4'), /\(2\/3\)/);
  assert.equal(await dm('6289999999999', 'halo'), '');
  assert.equal((await store.all('Nilai KPI')).find((n) => n.nama === 'Andi').kinerja, 4);
});

test('tabel file KPI KARYAWAN', async () => {
  const { store, kirim } = setup();
  await kirim(OWNER, BLOK);
  await kirim(OWNER, '#nilai Andi 5 5 5 5');
  const data = await bacaData(store);
  const hasil = data.events.map((e) => hitungEvent(e, data));
  const t = tabelKpi(hasil, { nilai: await store.all('Nilai KPI'), poin: await store.all('Poin KPI') });
  assert.deepEqual(t.map((x) => x.tab), ['Peringkat & Bonus', 'Gaji Bulanan', 'Nilai per Event', 'Catatan Penilaian', 'Riwayat Poin', 'Cara Hitung']);
  const andi = t.find((x) => x.tab === 'Nilai per Event').baris.find((b) => b[3] === 'Andi');
  assert.equal(andi[10], 100);
  assert.match(andi[13], /Dinilai/); // kolom Laporan Terlewat dan TOTAL ada sebelum Status
  assert.ok(skorEvent(hasil[0], {}).length === 3 && rekapBulanKPI(hasil, {}).length === 3);
});

test('komplain dari QR booth: diteruskan ke owner sekali, dicatat sebagai informasi (BATAL tidak dihitung)', async () => {
  const { MemoryStore } = await import('../src/store/memory.js');
  const { tugasKomplain, komplainAktif } = await import('../src/komplain.js');
  const store = new MemoryStore();
  const ctx = { store, ownerIds: new Set(['6281111111111']) };
  await store.append('Komplain', { id: 'C1', waktu: '2026-11-15 19:00:00', kode_event: 'SMR26-11', lokasi: 'Semarang – Kepo market', kategori: 'Oyster tidak fresh', detail: 'oyster bau', nama: '', kontak: '', status: 'BARU', diteruskan: '' });
  await store.append('Komplain', { id: 'C2', waktu: '2026-11-15 19:10:00', kode_event: 'SMR26-11', lokasi: '', kategori: 'Lainnya', detail: 'iseng', status: 'BATAL', diteruskan: '' });
  const t = await tugasKomplain(ctx, new Date('2026-11-15T12:01:00Z'));
  assert.equal(t.length, 1);
  assert.equal(t[0].nomor, '6281111111111');
  assert.match(t[0].text, /Komplain pelanggan SMR26-11.*Oyster tidak fresh.*oyster bau.*anonim/s);
  assert.equal((await tugasKomplain(ctx)).length, 0); // tidak dikirim dua kali
  assert.equal((await store.all('Komplain'))[0].status, 'DITERUSKAN');
  const aktif = await komplainAktif(store);
  assert.deepEqual(aktif.map((k) => k.id), ['C1']);
  const { skorEvent } = await import('../src/kpi.js');
  const r = { event: { kode: 'SMR26-11', target_omzet: '' }, omzetBersih: 0, barisTim: [{ nama: 'Adit', peran: 'Tetap', hari: 9, bonus: 0 }] };
  assert.equal(skorEvent(r, { komplain: aktif })[0].komplain, 8);
  assert.equal(skorEvent(r, { komplain: aktif })[0].jumlahKomplain, 1);
});

test('KPI otomatis: absen (−2 telat, −6 tidak hadir tanpa izin), bintang kasir jadi kinerja, laporan terlewat −2', async () => {
  const { teksOtomatis } = await import('../src/kpi.js');
  const r = {
    event: { kode: 'SMR', mulai: '2026-11-14', selesai: '2026-11-16', target_omzet: '' }, omzetBersih: 0,
    barisTim: [{ nama: 'Tiara', peran: 'Tetap', hari: 3 }, { nama: 'Bima', peran: 'Tetap', hari: 3 }, { nama: 'Joko', peran: 'DW', hari: 3 }],
  };
  const ab = (tanggal, nama, telat = 0) => ({ kode_event: 'SMR', tanggal, nama, telat_menit: telat, status: 'OK' });
  const absensi = [ab('2026-11-14', 'Tiara', 5), ab('2026-11-14', 'Bima'), ab('2026-11-14', 'Joko', 12),
    ab('2026-11-15', 'Tiara'), ab('2026-11-15', 'Joko'), ab('2026-11-16', 'Bima'), ab('2026-11-16', 'Joko')];
  const izin = [{ kode_event: 'SMR', tanggal: '2026-11-16', nama: 'Tiara', jenis: 'IZIN', status: 'OK' }];
  const q = (kasir, rating) => ({ kode_event: 'SMR', kasir, rating });
  const antrian = [5, 5, 4, 5, 5].map((b) => q('tiara', b)).concat([q('Bima', 3), q('Bima', 4)]);
  const jobdesk = [{ kode_event: 'SMR', tag: 'booth', nama: 'Tiara' }, { kode_event: 'SMR', tag: 'gudang', nama: 'Bima' }];
  const lap = (tag, nama, tanggal) => ({ kode_event: 'SMR', tag, nama, tanggal, status: 'OK' });
  const laporan = [lap('booth', 'Tiara', '2026-11-13'), lap('pulang', 'Tiara', '2026-11-14'), lap('pulang', 'Bima', '2026-11-14'), lap('pulang', 'Bima', '2026-11-16')];
  const nilai = [{ kode_event: 'SMR', nama: 'Tiara', absen: 1, kinerja: 1, attitude: 5, karir: 5 }];
  const s = Object.fromEntries(skorEvent(r, { nilai, absensi, izin, antrian, laporan, jobdesk, hariIni: '2026-11-17' }).map((x) => [x.nama, x]));
  assert.equal(s.Tiara.absen, 18);              // telat 1× (tgl 16 izin: tidak dipotong)
  assert.equal(s.Bima.absen, 14);              // tidak hadir tgl 15 tanpa izin
  assert.equal(s.Joko.absen, 18);             // DW: hanya telat yang dihitung
  assert.equal(s.Tiara.kinerja, 38.4);          // ⭐ 4,8 / 5 × 40 (angka PIC 1 tidak dipakai)
  assert.equal(s.Bima.kinerja, null);          // baru 2 penilaian
  assert.deepEqual(s.Tiara.laporanTerlewat, []);   // #pulang tidak dihitung terlewat (formalitas)
  assert.deepEqual(s.Bima.laporanTerlewat, ['#gudang']);
  assert.equal(s.Joko.laporanMinus, 0);
  assert.equal(s.Tiara.total, 96.4);           // 18 + 38,4 + 20 + 20 (100% individu; #pulang tidak memotong)
  assert.match(teksOtomatis(s.Tiara), /absen otomatis 18\/20.*telat 1×.*⭐ 4,8 dari 5 penilaian → kinerja 38.4\/40.*/);
  assert.doesNotMatch(teksOtomatis(s.Tiara), /laporan terlewat/);
  // event tanpa data absensi: absen tetap dari nilai PIC
  const lama = skorEvent(r, { nilai, hariIni: '2026-11-17' }).find((x) => x.nama === 'Tiara');
  assert.equal(lama.absen, 4);
});

test('tugas harian: pembagian 3/4/5/6 orang, kasir & pemanggang tetap, plating bergilir', async () => {
  const { bagiTugas } = await import('../src/tugasHarian.js');
  const s = (d) => d.map((x) => `${x.bagian}:${x.nama}${x.rangkap ? '*' : ''}`).join(' ');
  assert.equal(s(bagiTugas(['Tiara', 'Veri', 'Bima'], { kasir: 'Tiara', pemanggang: 'Veri' })), 'Kasir:Tiara Pemanggang:Veri Plating:Tiara* Getok:Bima');
  assert.equal(s(bagiTugas(['Tiara', 'Veri', 'Bima', 'Imam'], { kasir: 'tiara', pemanggang: 'Veri' })), 'Kasir:Tiara Pemanggang:Veri Plating:Tiara* Getok:Bima Getok:Imam');
  assert.equal(s(bagiTugas(['Tiara', 'Veri', 'Bima', 'Imam', 'Adit'], { kasir: 'Tiara', pemanggang: 'Veri' })), 'Kasir:Tiara Pemanggang:Veri Plating:Bima Getok:Imam Getok:Adit');
  assert.equal(s(bagiTugas(['Tiara', 'Veri', 'Bima', 'Imam', 'Adit'], { kasir: 'Tiara', pemanggang: 'Veri', hariKe: 1 })), 'Kasir:Tiara Pemanggang:Veri Plating:Imam Getok:Adit Getok:Bima');
  assert.equal(s(bagiTugas(['A', 'B', 'C', 'D', 'E', 'F'], { kasir: 'A', pemanggang: 'B' })), 'Kasir:A Pemanggang:B Plating:C Getok:D Getok:E Getok:F');
});

test('KPI: laporan per bagian harian, stok −2 per selisih sidak (rata), hari lambat > 7 menit −2 kelompok', async () => {
  const { tungguPerHari, teksOtomatis } = await import('../src/kpi.js');
  const r = { event: { kode: 'SMR', mulai: '2026-11-14', selesai: '2026-11-15', target_omzet: '' }, omzetBersih: 0,
    barisTim: [{ nama: 'Tiara', peran: 'Tetap', hari: 2 }, { nama: 'Bima', peran: 'Tetap', hari: 2 }] };
  const tugas = [{ kode_event: 'SMR', tanggal: '2026-11-14', bagian: 'Kasir', nama: 'Tiara' }, { kode_event: 'SMR', tanggal: '2026-11-14', bagian: 'Plating', nama: 'Tiara' },
    { kode_event: 'SMR', tanggal: '2026-11-14', bagian: 'Getok', nama: 'Bima' }];
  const lap = (tag, t) => ({ kode_event: 'SMR', tag, tanggal: t, status: 'OK' });
  const laporan = [lap('depan', '2026-11-14'), lap('cooler', '2026-11-14')]; // followers & nampan tidak ada
  const sidak = [{ kode_event: 'SMR', bahan: 'Mozzarella', selisih: -2 }, { kode_event: 'SMR', bahan: 'Garlic', selisih: 0 }, { kode_event: 'SMR', bahan: 'Nampan Garlic', selisih: -1 }];
  const q = (t, a, b) => ({ kode_event: 'SMR', tanggal: t, dibuat: `${t} ${a}:00`, dipanggil: `${t} ${b}:00`, status: 'DIAMBIL' });
  const antrian = [q('2026-11-14', '10:00', '10:05'), q('2026-11-14', '10:10', '10:20'), q('2026-11-15', '11:00', '11:04')];
  assert.deepEqual(tungguPerHari(antrian, 'SMR'), { '2026-11-14': 7.5, '2026-11-15': 4 });
  const s = Object.fromEntries(skorEvent(r, { tugas, laporan, sidak, antrian, hariIni: '2026-11-16' }).map((x) => [x.nama, x]));
  assert.deepEqual(s.Tiara.laporanTerlewat, ['#followers 11-14', '#nampan 11-14']);
  assert.deepEqual(s.Bima.laporanTerlewat, []);
  assert.equal(s.Tiara.stok, 6); assert.equal(s.Bima.stok, 6);   // 2 bahan selisih, sama untuk semua
  assert.equal(s.Tiara.lambatMinus, 2);                          // 14 Nov rata-rata 7,5 menit
  assert.equal(s.Tiara.kelompok, 15 + 6 + 10 - 2);
  assert.match(teksOtomatis(s.Tiara), /stok 6\/10 \(2 selisih saat sidak\).*layanan lambat.*11-14 7.5 mnt/);
});

test('nilai bawaan (#bawaan 80): hanya untuk yang belum punya penilaian harian, 100% individu; harian asli menggantikan', async () => {
  const { skorEvent } = await import('../src/kpi.js');
  const r = {
    event: { kode: 'SMR', mulai: '2026-11-14', selesai: '2026-11-16', target_omzet: '' }, omzetBersih: 0,
    barisTim: [{ nama: 'Veri', peran: 'Tetap', hari: 3 }, { nama: 'Bima', peran: 'Tetap', hari: 3 }],
  };
  const harian = [{ kode_event: 'SMR', nama: 'Bima', poin: 90, status: 'OK', tanggal: '2026-11-15' }];
  const s = Object.fromEntries(skorEvent(r, { harian, kinerjaBawaan: { SMR: 80 }, hariIni: '2026-11-17' }).map((x) => [x.nama, x]));
  assert.equal(s.Veri.kinerja, 32);   // 80% x 40
  assert.equal(s.Veri.attitude, 16);  // 80% x 20
  assert.equal(s.Veri.karir, 16);
  assert.equal(s.Veri.otomatis.harian.bawaan, true);
  assert.equal(s.Bima.kinerja, 36);   // punya nilai harian asli 90 -> bawaan tidak dipakai
  assert.equal(s.Bima.otomatis.harian.bawaan, undefined);
  // tanpa bawaan & tanpa nilai: belum dinilai
  assert.equal(skorEvent(r, { harian, hariIni: '2026-11-17' }).find((x) => x.nama === 'Veri').total, null);
});

test('#bawaan: owner mengisi Pengaturan kinerja_default dan melihat dampaknya', async () => {
  const { store, kirim } = setup();
  await kirim(OWNER, BLOK);
  assert.match(await kirim(PIC, '#bawaan 80'), /hanya oleh owner/);
  const r = await kirim(OWNER, '#bawaan 80');
  assert.match(r, /Nilai bawaan JMB26-11 = 80%/);
  assert.equal((await store.all('Pengaturan')).find((p) => p.kunci === 'kinerja_default').nilai, 'JMB26-11=80');
  assert.match(await kirim(OWNER, '#bawaan JMB26-11 hapus'), /dihapus/);
  assert.equal((await store.all('Pengaturan')).find((p) => p.kunci === 'kinerja_default').nilai, '');
});

test('komplain/lambat/stok/omzet tidak memotong otomatis; penurunan nilai dari PIC (Tindakan Komplain) mengurangi skor event & bonus', async () => {
  const { skorEvent, teksOtomatis } = await import('../src/kpi.js');
  const r = {
    event: { kode: 'TGL', mulai: '2026-11-24', selesai: '2026-11-26', target_omzet: '100000000' }, omzetBersih: 1000,
    barisTim: [{ nama: 'Veri', peran: 'Tetap', hari: 3, bonus: 1000000 }, { nama: 'Bima', peran: 'Tetap', hari: 3, bonus: 1000000 }],
  };
  const harian = ['Veri', 'Bima'].map((nama) => ({ kode_event: 'TGL', nama, poin: 100, status: 'OK', tanggal: '2026-11-25' }));
  const absensi = ['Veri', 'Bima'].map((nama) => ({ kode_event: 'TGL', tanggal: '2026-11-25', nama, telat_menit: 0, status: 'OK' }));
  const laporan = ['Veri', 'Bima'].map((nama) => ({ kode_event: 'TGL', tag: 'pulang', nama, tanggal: '2026-11-25', status: 'OK' }));
  const komplain = [{ kode_event: 'TGL', status: 'BARU' }, { kode_event: 'TGL', status: 'BARU' }];
  const antrian = [{ kode_event: 'TGL', status: 'DIAMBIL', tanggal: '2026-11-25', dibuat: '2026-11-25 10:00:00', dipanggil: '2026-11-25 10:15:00' }];
  const sidak = [{ kode_event: 'TGL', selisih: 2 }];
  const dasar = Object.fromEntries(skorEvent(r, { harian, absensi, laporan, komplain, antrian, sidak, hariIni: '2026-11-27' }).map((x) => [x.nama, x]));
  assert.equal(dasar.Veri.total, 100);   // 2 komplain, hari lambat, selisih stok, omzet jauh di bawah target: tidak ada potongan otomatis
  assert.equal(dasar.Veri.kinerja, 40);
  // PIC memutuskan: Veri turun 20 poin (bagian plating) -> total 80; Bima tidak kena; denda tidak memengaruhi skor
  const tindakan = [
    { kode_event: 'TGL', nama: 'Veri', tindakan: 'NILAI', poin: 20, status: 'OK' },
    { kode_event: 'TGL', nama: 'Bima', tindakan: 'DENDA', nominal: 100000, status: 'OK' },
    { kode_event: 'TGL', nama: 'Bima', tindakan: 'NILAI', poin: 30, status: 'BATAL' },
  ];
  const s = Object.fromEntries(skorEvent(r, { harian, absensi, laporan, komplain, antrian, sidak, tindakan, hariIni: '2026-11-27' }).map((x) => [x.nama, x]));
  assert.equal(s.Veri.total, 80);
  assert.equal(s.Veri.potongNilai, 20);
  assert.equal(s.Bima.total, 100);
  assert.match(teksOtomatis(s.Veri), /nilai turun −20/);
  // dampak ke bonus: skor 80 -> bonus 1.000.000 x 80% = 800.000
  assert.equal(Math.round((1000000 * s.Veri.total) / 100), 800000);
});

test('catatan penilaian harian PIC tampil di tabel KPI (Nilai per Event + tab Catatan Penilaian) dan #kpi, tidak dikirim ke karyawan', async () => {
  const { catatanHarian, teksCatatanHarian } = await import('../src/kpi.js');
  const harian = [
    { tanggal: '2026-12-05', kode_event: 'PLM26-12', nama: 'Bima', bagian: 'Getok', poin: 60, kategori: 'Sudah cukup', catatan: 'ada oyster pecah', status: 'OK', penilai: 'Budi' },
    { tanggal: '2026-12-04', kode_event: 'PLM26-12', nama: 'bima', bagian: 'Getok', poin: 85, kategori: 'Baik sekali', catatan: '', status: 'OK' },
    { tanggal: '2026-12-05', kode_event: 'PLM26-12', nama: 'Adit', bagian: 'Plating', poin: 90, status: 'OK', catatan: 'rapi' },
    { tanggal: '2026-12-03', kode_event: 'PLM26-12', nama: 'Bima', bagian: 'Getok', poin: 10, status: 'BATAL', catatan: 'salah input' },
  ];
  const c = catatanHarian(harian, 'PLM26-12', 'Bima');
  assert.deepEqual(c.map((x) => x.poin), [85, 60]);
  assert.equal(teksCatatanHarian(c), '4 Des (Getok) 85 | 5 Des (Getok) 60: ada oyster pecah');
  const { tabelKpi } = await import('../src/pembukuan.js');
  const t = tabelKpi([], { nilai: [], poin: [], harian });
  const tab = t.find((x) => x.tab === 'Catatan Penilaian');
  assert.deepEqual(tab.baris.map((b) => [b[0], b[2], b[4], b[6]]), [['2026-12-05', 'Adit', 90, 'rapi'], ['2026-12-05', 'Bima', 60, 'ada oyster pecah']]); // hanya yang ada catatan, bukan yang BATAL
});
