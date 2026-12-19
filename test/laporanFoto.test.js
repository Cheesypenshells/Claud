import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handlePesan } from '../src/handlers.js';
import { MemoryStore } from '../src/store/memory.js';
import { buatSesi } from '../src/sesi.js';
import { followersDari, tugasLaporan } from '../src/laporanFoto.js';

const OWNER = '6281111111111';
const PIC = '6282222222222';
const DENA = '6284444444444';
const TIAR = '6285555555555';
const G_KELUAR = 'keluar@g.us';
const G_TIM = 'tim@g.us';
const pada = (tgl, hhmm) => new Date(`2026-11-${tgl}T${hhmm}:00+07:00`);

test('followersDari: angka followers dari teks OCR Instagram', () => {
  assert.equal(followersDari('cheesypenshells\n312 12,5 rb 401\nPostingan Pengikut Mengikuti'), 12500);
  assert.equal(followersDari('312 posts 12.540 followers 401 following'), 12540);
  assert.equal(followersDari('1.204\nPostingan\n'), null);
});

test('laporan foto: loading in, harian (followers OCR, temuan, pulang), loading out', async () => {
  const store = new MemoryStore();
  let ocr = '';
  const ctx = { store, ownerIds: new Set([OWNER]), sesi: buatSesi(null), terakhir: new Map(), bacaGambar: async () => ocr };
  let n = 0;
  const kirimRaw = (groupId, senderId, text, waktu, extra = {}) => handlePesan(ctx, {
    id: `f${++n}`, groupId, groupName: groupId, senderId, senderName: 'X', text, adaFoto: false, waktu, ...extra,
  });
  const kirim = async (...a) => (await kirimRaw(...a)).map((r) => r.text).join('\n');
  const foto = (isi) => ({ adaFoto: true, ambilFoto: async () => Buffer.from(isi) });
  await kirim(G_KELUAR, OWNER, '#event\nKode: JMB26-11\nKota: Jambi\nIO: Kepo\nTanggal: 2-8 Nov 2026\nWilayah harga: Sumatra\nBagi hasil: 25%\nAdmin: 500rb\nJam buka: 11.00\nPIC: Budi\nSenior: Dena, Tiar', pada('01', '20:00'));
  await kirim(G_TIM, OWNER, '#daftar event JMB26-11', pada('01', '20:01'));
  await kirim(G_TIM, DENA, 'saya Dena', pada('01', '20:02'));
  await kirim(G_TIM, TIAR, 'saya Tiar', pada('01', '20:03'));
  await kirim(G_TIM, PIC, 'saya Budi', pada('01', '20:04'));

  // ---- loading in (hari pertama, 2 Nov) ----
  assert.match(await kirim(G_TIM, DENA, '#loadingin', pada('02', '06:00')), /Loading in JMB26-11 – 2026-11-02.*❌ Barang tiba → \*#tiba\*.*❌ Data pengiriman.*#kirim.*❌ ACC PIC/s);
  assert.match(await kirim(G_TIM, TIAR, 'barang sudah tiba semua pak', pada('02', '06:10'), foto('tiba1')),
    /Barang tiba\* \(#tiba\) dari \*Tiar\* jam 06:10 WIB tercatat.*Belum: #booth, #gudang, #listrik, #display, #kirim, #acc/s);
  assert.deepEqual(await kirimRaw(G_TIM, TIAR, '', pada('02', '06:11'), foto('tiba2')), []); // album: diam-diam
  await kirimRaw(G_TIM, TIAR, '', pada('02', '06:11'), foto('tiba3'));
  assert.equal((await store.all('Laporan Foto'))[0].jumlah_foto, 3);
  assert.match(await kirim(G_TIM, DENA, '#booth', pada('02', '08:00')), /wajib pakai foto/);
  assert.match(await kirim(G_TIM, DENA, '#booth', pada('02', '08:01'), { ...foto('b'), diteruskan: true }), /terusan \(forward\) tidak diterima/);
  assert.match(await kirim(G_TIM, DENA, '#booth', pada('02', '08:02'), foto('tiba1')), /sama persis/);
  assert.match(await kirim(G_TIM, DENA, 'booth sudah siap', pada('02', '08:03'), foto('booth1')), /Booth bagian bawah.*Dena/s);
  assert.match(await kirim(G_TIM, DENA, '#acc', pada('02', '09:00')), /hanya oleh PIC atau owner/);
  assert.match(await kirim(G_TIM, PIC, '#acc semua aman', pada('02', '09:01')), /ACC PIC sebelum buka.*Budi.*Belum: #gudang, #listrik, #display, #kirim/s);

  // ---- harian ----
  ocr = 'cheesypenshells\n312 12.500 401\nPostingan Pengikut Mengikuti';
  const pagi = await kirim(G_TIM, DENA, '#followers', pada('02', '10:50'), foto('ig1'));
  assert.match(pagi, /Followers terbaca: \*12.500\*/);
  assert.doesNotMatch(pagi.split('Belum:')[1] || '', /#omzet|#bersih|#pulang/); // laporan pagi tidak ditagih laporan closing
  // saat buka: pengingat laporan sebelum buka & loading in yang belum
  const ingat = await tugasLaporan(ctx, pada('02', '11:00'));
  assert.equal(ingat[0].groupId, G_TIM);
  assert.match(ingat[0].text, /sudah buka.*#depan, #grill, #cooler, #nampan.*Loading in belum lengkap.*Gudang belakang.*Data pengiriman/s);
  assert.equal((await tugasLaporan(ctx, pada('02', '11:01'))).length, 0);
  // temuan diteruskan ke grup pengeluaran
  const temuan = await kirimRaw(G_TIM, TIAR, '#temuan oyster bau 3 pcs, sudah dibuang', pada('02', '15:00'), foto('bau'));
  assert.match(temuan[0].text, /Temuan dari \*Tiar\* tercatat.*diteruskan/s);
  assert.equal(temuan[1].groupId, G_KELUAR);
  assert.match(temuan[1].text, /TEMUAN JMB26-11.*Tiar.*oyster bau 3 pcs/s);
  ocr = '312 12.540 401\nPostingan Pengikut Mengikuti';
  assert.match(await kirim(G_TIM, DENA, 'followers tutup', pada('02', '22:10'), foto('ig2')), /12.540\* \(\+40 sejak 10:50 WIB\)/);
  assert.match(await kirim(G_TIM, DENA, '#pulang', pada('02', '22:30')), /Absen pulang.*Dena/s);
  assert.match(await kirim(G_TIM, DENA, '#pulang', pada('02', '22:31')), /sudah #pulang/);
  const harian = await kirim(G_TIM, PIC, '#harian', pada('02', '22:40'));
  assert.match(harian, /Laporan harian JMB26-11 – 2026-11-02.*❌ Pembagian tugas.*✅ Followers.*12.500.*12.540.*✅ Temuan.*❌ Omzet harian.*Absen pulang: 1\/2 \(belum: Tiar\)/s);
  // obrolan tanpa foto tidak dibalas
  assert.equal(await kirim(G_TIM, DENA, 'cooler nya dimana ya', pada('03', '09:00')), '');

  // ---- loading out (hari terakhir, 8 Nov) ----
  assert.match(await kirim(G_TIM, TIAR, 'koli sudah dilabel 12 koli', pada('08', '23:00'), foto('koli')), /Koli balik\* \(#koli\).*Belum: #bongkarbawah, #bongkaratas, #cuci, #stokakhir, #bongkar, #alat, #muat, #terima/s);
  assert.match(await kirim(G_TIM, TIAR, '#loadingout', pada('08', '23:05')), /Loading out JMB26-11 – 2026-11-08.*✅ Koli balik: Tiar 23:00 WIB, 1 foto/s);
});

test('jobdesk loading in: dibagi rata H-2 jam 10.00 di grup tim, PJ tampil di #loadingin, #jobdesk', async () => {
  const { bagiJobdesk, tugasJobdesk } = await import('../src/jobdesk.js');
  // 6 orang: 4 tim booth (60%), 2 tim barang (40%); senior tersebar; penghitung koli dari tim barang
  const b6 = Object.fromEntries(bagiJobdesk(['S1', 'S2', 'S3', 'S4', 'D1', 'D2']).map((t) => [t.tag, t.nama]));
  assert.deepEqual(b6, { tiba: ['S2'], booth: ['S1', 'D2'], listrik: ['S3'], display: ['S4'], gudang: ['S2', 'D1'] });
  // 4 senior: booth 2 senior, stok bahan baku 2 orang
  const b4 = Object.fromEntries(bagiJobdesk(['S1', 'S2', 'S3', 'S4']).map((t) => [t.tag, t.nama]));
  assert.deepEqual(b4.gudang, ['S2', 'S4']);
  assert.deepEqual([...new Set([...b4.booth, ...b4.listrik, ...b4.display])], ['S1', 'S3']);
  // 2 orang: 1 booth (semua bagian), 1 barang + hitung koli
  const b2 = Object.fromEntries(bagiJobdesk(['A', 'B']).map((t) => [t.tag, t.nama]));
  assert.deepEqual(b2, { tiba: ['B'], booth: ['A'], listrik: ['A'], display: ['A'], gudang: ['B'] });

  const store = new MemoryStore();
  const ctx = { store, ownerIds: new Set([OWNER]), sesi: buatSesi(null), terakhir: new Map() };
  let n = 0;
  const kirim = async (groupId, senderId, text, waktu, extra = {}) => (await handlePesan(ctx, {
    id: `j${++n}`, groupId, groupName: groupId, senderId, senderName: 'X', text, adaFoto: false, waktu, ...extra,
  })).map((r) => r.text).join('\n');
  await kirim(G_KELUAR, OWNER, '#event\nKode: JMB26-11\nKota: Jambi\nIO: Kepo\nTanggal: 5-8 Nov 2026\nWilayah harga: Sumatra\nBagi hasil: 25%\nAdmin: 500rb\nJam buka: 11.00\nPIC: Budi\nSenior: Dena, Tiar\nDW: Joko, Tono', pada('01', '09:00'));
  await kirim(G_TIM, OWNER, '#daftar event JMB26-11', pada('01', '09:01'));
  const foto = (isi) => ({ adaFoto: true, ambilFoto: async () => Buffer.from(isi) });
  const { tanggalLokal } = await import('../src/util.js');
  assert.equal((await tugasJobdesk(ctx, pada('02', '12:00'), { tanggalLokal })).length, 0); // H-3: belum
  assert.equal((await tugasJobdesk(ctx, pada('03', '09:59'), { tanggalLokal })).length, 0); // H-2 sebelum jam 10
  // H-2: DRAF hanya ke PIC & owner lewat chat pribadi, belum ke grup.
  const draf = await tugasJobdesk(ctx, pada('03', '10:00'), { tanggalLokal });
  assert.ok(draf.length >= 1 && draf.every((x) => x.nomor && !x.groupId));
  assert.match(draf[0].text, /DRAF, belum dikirim ke grup/);
  assert.match(await kirim(G_TIM, DENA, '#jobdesk', pada('03', '11:00')), /masih disusun PIC/);
  assert.equal((await tugasJobdesk(ctx, pada('03', '12:00'), { tanggalLokal })).length, 0); // draf sekali saja
  // Alur angka lewat chat pribadi owner: 2 (ubah) -> bagian -> orang -> 1 (kirim)
  const dm = async (text, waktu) => (await handlePesan(ctx, { id: `dm${++n}`, groupId: OWNER, senderId: OWNER, senderName: 'Owner', text, adaFoto: false, waktu, pribadi: true })).map((r) => r.text).join('\n');
  assert.match(await dm('2', pada('03', '12:30')), /Bagian mana yang mau diubah/);
  assert.match(await dm('4', pada('03', '12:31')), /Siapa penanggung jawabnya.*\*1\* /s);
  assert.match(await dm('1', pada('03', '12:32')), /Diubah.*DRAF/s);
  assert.match(await dm('3', pada('03', '12:33')), /diacak ulang/);
  // PIC/owner ubah satu bagian, lalu kirim
  assert.match(await kirim(G_TIM, OWNER, '#jobdesk ganti display Nobody', pada('03', '13:00')), /Bukan tim kerja/);
  assert.match(await kirim(G_TIM, OWNER, '#jobdesk kirim', pada('03', '13:30')), /JOBDESK LOADING IN/);
  assert.match(await kirim(G_TIM, OWNER, '#jobdesk ulang', pada('03', '13:40')), /sudah dikirim ke grup dan bersifat tetap/);
  const j = await tugasJobdesk(ctx, pada('04', '10:00'), { tanggalLokal }); // sudah dikirim PIC lewat #jobdesk kirim: bot tidak umumkan lagi
  assert.equal(j.length, 0);
  const j0 = { groupId: G_TIM, text: await kirim(G_TIM, OWNER, '#jobdesk', pada('04', '10:30')) };
  assert.match(j0.text, /JOBDESK LOADING IN JMB26-11.*SEMUA turunkan barang.*Hitung & cek koli.*TIM BOOTH.*bagian BAWAH.*#booth.*bagian ATAS.*#listrik.*TIM BARANG.*#gudang/s);
  assert.doesNotMatch(j0.text, /Budi/); // PIC tidak dibagi pekerjaan
  assert.match(await kirim(G_TIM, DENA, '#jobdesk', pada('04', '11:00')), /JOBDESK LOADING IN/);
  assert.match(await kirim(G_TIM, DENA, '#jobdesk ulang', pada('04', '11:01')), /hanya oleh owner atau PIC/);
  assert.match(await kirim(G_TIM, OWNER, '#loadingin', pada('05', '07:00')), /Booth bagian bawah.*👷/s);
  assert.match(await kirim(G_TIM, TIAR, 'lampu sudah nyala semua', pada('05', '08:00'), foto('lampu')), /Booth bagian atas.*\(#listrik\)/);
});

test('penilaian jobdesk: foto laporan -> bot tanya PIC lewat chat pribadi, jawaban jadi Poin KPI penanggung jawab', async () => {
  const store = new MemoryStore();
  const ctx = { store, ownerIds: new Set([OWNER]), sesi: buatSesi(null), terakhir: new Map() };
  let n = 0;
  const raw = (groupId, senderId, text, waktu, extra = {}) => handlePesan(ctx, {
    id: `n${++n}`, groupId, groupName: groupId, senderId, senderName: senderId === PIC ? 'Budi' : 'X', text, adaFoto: false, waktu, pribadi: groupId === 'dm', ...extra,
  });
  const foto = (isi) => ({ adaFoto: true, ambilFoto: async () => Buffer.from(isi) });
  await raw(G_KELUAR, OWNER, '#event\nKode: JMB26-11\nKota: Jambi\nIO: Kepo\nTanggal: 5-8 Nov 2026\nWilayah harga: Sumatra\nBagi hasil: 25%\nAdmin: 500rb\nJam buka: 11.00\nPIC: Budi\nSenior: Dena, Tiar', pada('01', '09:00'));
  await raw(G_TIM, OWNER, '#daftar event JMB26-11', pada('01', '09:01'));
  await raw(G_TIM, PIC, 'saya Budi', pada('01', '09:02'));
  await raw(G_TIM, DENA, 'saya Dena', pada('01', '09:03'));
  await raw(G_TIM, OWNER, '#jobdesk', pada('03', '10:00'));
  const { pjPerTag } = await import('../src/jobdesk.js');
  const pj = (await pjPerTag(ctx, 'JMB26-11', { denganBantu: true })).booth; // penanggung jawab + pembantu
  // foto booth -> pertanyaan ke chat pribadi PIC
  const r = await raw(G_TIM, DENA, '#booth', pada('05', '08:00'), foto('booth'));
  const tanya = r.find((b) => b.nomor === PIC);
  assert.match(tanya.text, new RegExp(`Cek jobdesk JMB26-11: Rakit booth bagian BAWAH.*Penanggung jawab: \\*${pj.join(', ')}\\*.*sesuai 10`, 's'));
  assert.match(r[0].text, /PIC akan mengecek/);
  // foto listrik juga -> antre
  const r2 = await raw(G_TIM, DENA, '#listrik', pada('05', '08:10'), foto('listrik'));
  assert.match(r2.find((b) => b.nomor === PIC).text, /masih ada 1 pekerjaan lain/);
  // PIC menjawab di chat pribadi
  const j = await raw('dm', PIC, 'kurang 7 banner miring', pada('05', '09:00'));
  assert.match(j[0].text, /Rakit booth bagian BAWAH.*kurang sesuai, \*\+7 poin\* untuk .*banner miring.*Cek jobdesk JMB26-11: Rakit booth bagian ATAS/s);
  const poin = await store.all('Poin KPI');
  assert.deepEqual(poin.map((p) => [p.nama, p.poin]), pj.map((nm) => [nm, 7]));
  assert.match(poin[0].alasan, /^Jobdesk #booth .*kurang sesuai – banner miring/);
  assert.match((await store.all('Laporan Foto')).find((x) => x.tag === 'booth').penilaian, /kurang sesuai, 7 poin/);
  assert.match((await raw('dm', PIC, 'sesuai 10', pada('05', '09:05')))[0].text, /bagian ATAS.*sesuai, \*\+10 poin\*/s);
  // pekerjaan yang sudah dinilai tidak ditanya lagi
  const r3 = await raw(G_TIM, DENA, '#booth', pada('05', '09:30'), foto('booth2'));
  assert.ok(!r3.some((b) => b.nomor));
});

test('jobdesk: PJ cek barang tiba membantu rakit booth; pembantu ikut tercantum & dapat poin booth', async () => {
  const { bagiJobdesk, pembantuDari } = await import('../src/jobdesk.js');
  const b = bagiJobdesk(['Adit', 'Alam', 'Bima', 'Imam', 'TiarA', 'Veri']);
  assert.deepEqual(b.find((t) => t.tag === 'booth').nama, ['Adit', 'Veri']);
  assert.deepEqual(b.find((t) => t.tag === 'tiba').nama, ['Alam']);
  assert.deepEqual(pembantuDari(Object.fromEntries(b.map((t) => [t.tag, t.nama]))), { booth: ['Alam'] });

  const store = new MemoryStore();
  const ctx = { store, ownerIds: new Set([OWNER]), sesi: buatSesi(null), terakhir: new Map() };
  let n = 0;
  const raw = (groupId, senderId, text, waktu, extra = {}) => handlePesan(ctx, {
    id: `b${++n}`, groupId, groupName: groupId, senderId, senderName: 'X', text, adaFoto: false, waktu, pribadi: groupId === 'dm', ...extra,
  });
  await raw(G_KELUAR, OWNER, '#event\nKode: SMR26-11\nKota: Semarang\nIO: Kepo\nTanggal: 5-8 Nov 2026\nWilayah harga: Jawa\nBagi hasil: 30%\nAdmin: 0\nJam buka: 10.00\nPIC: Budi\nSenior: Adit, Alam, Bima, Imam, TiarA, Veri', pada('01', '09:00'));
  await raw(G_TIM, OWNER, '#daftar event SMR26-11', pada('01', '09:01'));
  await raw(G_TIM, PIC, 'saya Budi', pada('01', '09:02'));
  const j = (await raw(G_TIM, OWNER, '#jobdesk', pada('03', '10:00')))[0].text;
  assert.match(j, /bagian BAWAH.*👷 Adit, Veri.*🤝 Dibantu: Alam \(setelah hitung koli selesai\)/s);
  assert.match(j, /Hitung & cek koli.*👷 Alam.*Setelah selesai, bantu rakit booth/s);
  assert.match((await raw(G_TIM, OWNER, '#loadingin', pada('05', '07:00'))).map((x) => x.text).join('\n'), /Booth bagian bawah.*👷 Adit, Veri 🤝 Alam/s);
  const r = await raw(G_TIM, PIC, '#booth', pada('05', '08:00'), { adaFoto: true, ambilFoto: async () => Buffer.from('b') });
  assert.match(r.find((x) => x.nomor === PIC).text, /Penanggung jawab: \*Adit, Veri, Alam\*/);
  await raw('dm', PIC, 'sesuai 9', pada('05', '09:00'));
  assert.deepEqual((await store.all('Poin KPI')).map((p) => p.nama), ['Adit', 'Veri', 'Alam']);
});

test('pengingat laporan jobdesk tiap 2 jam di hari loading in, menyebut yang belum lapor', async () => {
  const { tugasIngatJobdesk } = await import('../src/jobdesk.js');
  const { tanggalLokal } = await import('../src/util.js');
  const store = new MemoryStore();
  const ctx = { store, ownerIds: new Set([OWNER]), sesi: buatSesi(null), terakhir: new Map() };
  let n = 0;
  const raw = (groupId, senderId, text, waktu, extra = {}) => handlePesan(ctx, {
    id: `i${++n}`, groupId, groupName: groupId, senderId, senderName: 'X', text, adaFoto: false, waktu, ...extra,
  });
  await raw(G_KELUAR, OWNER, '#event\nKode: JMB26-11\nKota: Jambi\nIO: Kepo\nTanggal: 5-8 Nov 2026\nWilayah harga: Sumatra\nBagi hasil: 25%\nAdmin: 0\nJam buka: 11.00\nPIC: Budi\nSenior: Dena, Tiar', pada('01', '09:00'));
  await raw(G_TIM, OWNER, '#daftar event JMB26-11', pada('01', '09:01'));
  await raw(G_TIM, DENA, 'saya Dena', pada('01', '09:02'));
  await raw(G_TIM, OWNER, '#jobdesk', pada('03', '10:00'));
  const opsi = { tanggalLokal };
  assert.equal((await tugasIngatJobdesk(ctx, pada('03', '12:00'), opsi)).length, 0); // H-2: bukan hari loading in
  const a = await tugasIngatJobdesk(ctx, pada('04', '12:05'), opsi); // H-1 jam 12
  assert.match(a[0].text, /Update loading in JMB26-11.*jam 12:05.*Dena.*#booth.*Tiar.*#gudang/s);
  assert.equal((await tugasIngatJobdesk(ctx, pada('04', '13:00'), opsi)).length, 0); // slot jam 12 sudah
  await raw(G_TIM, DENA, '#booth', pada('04', '13:30'), { adaFoto: true, ambilFoto: async () => Buffer.from('b') });
  const b = await tugasIngatJobdesk(ctx, pada('04', '14:00'), opsi);
  assert.doesNotMatch(b[0].text, /#booth →/);
  assert.match(b[0].text, /Sudah lapor: #booth/);
  assert.equal((await tugasIngatJobdesk(ctx, pada('05', '11:30'), opsi)).length, 0); // hari pertama setelah buka: berhenti
});

test('info loading in: ditanya bersama jobdesk, dijawab tim, pertanyaan "loading jam berapa?" dijawab; pengingat ikut jam loading', async () => {
  const { tugasJobdesk, tugasIngatJobdesk } = await import('../src/jobdesk.js');
  const { bacaWaktuLoading } = await import('../src/loadingInfo.js');
  const { tanggalLokal } = await import('../src/util.js');
  assert.equal(bacaWaktuLoading('malam ini jam 10', pada('04', '15:00')), '2026-11-04 22:00');
  assert.equal(bacaWaktuLoading('loading in 4 nov jam 22.00', pada('03', '15:00')), '2026-11-04 22:00');
  assert.equal(bacaWaktuLoading('besok jam 6 pagi', pada('04', '15:00')), '2026-11-05 06:00');
  const store = new MemoryStore();
  const ctx = { store, ownerIds: new Set([OWNER]), sesi: buatSesi(null), terakhir: new Map() };
  let n = 0;
  const kirim = async (groupId, senderId, text, waktu, extra = {}) => (await handlePesan(ctx, {
    id: `q${++n}`, groupId, groupName: groupId, senderId, senderName: 'X', text, adaFoto: false, waktu, ...extra,
  })).map((r) => r.text).join('\n');
  await kirim(G_KELUAR, OWNER, '#event\nKode: JMB26-11\nKota: Jambi\nIO: Kepo\nTanggal: 5-8 Nov 2026\nWilayah harga: Sumatra\nBagi hasil: 25%\nAdmin: 0\nJam buka: 11.00\nPIC: Budi\nSenior: Dena, Tiar', pada('01', '09:00'));
  await kirim(G_TIM, OWNER, '#daftar event JMB26-11', pada('01', '09:01'));
  const draf = await tugasJobdesk(ctx, pada('03', '10:00'), { tanggalLokal });
  assert.ok(draf.every((x) => x.nomor)); // H-2: draf ke PIC/owner dulu
  const j = await tugasJobdesk(ctx, pada('04', '10:00'), { tanggalLokal }); // belum dikirim PIC: H-1 jam 10 diumumkan otomatis
  assert.match(j.map((x) => x.text).join('\n'), /JOBDESK LOADING IN.*Info loading in JMB26-11.*kapan & jam berapa.*lokasi pintu/s);
  assert.equal((await tugasJobdesk(ctx, pada('04', '11:00'), { tanggalLokal })).length, 0); // sudah diumumkan
  assert.match(await kirim(G_TIM, DENA, 'loading in 4 nov jam 22.00', pada('03', '12:00')), /Waktu: \*Rabu 2026-11-04 jam 22:00\*.*lokasi pintu/s);
  assert.match(await kirim(G_TIM, DENA, 'lewat pintu 3 belakang hall B dekat parkir motor', pada('03', '12:05')), /Lokasi\/pintu: \*(lewat )?pintu 3 belakang hall B dekat parkir motor\*/);
  assert.match(await kirim(G_TIM, '6289999999999', 'loading in jam berapa ya?', pada('04', '18:00')), /jam 22:00.*pintu 3 belakang/s);
  const ev = (await store.all('Event'))[0];
  assert.equal(ev.loading_in, '2026-11-04 22:00');
  // pengingat mulai 2 jam setelah loading in (00.00), tiap 2 jam, sampai booth buka
  await kirim(G_TIM, OWNER, '#jobdesk', pada('04', '18:01'));
  assert.equal((await tugasIngatJobdesk(ctx, pada('04', '23:00'), { tanggalLokal })).length, 0);
  assert.match((await tugasIngatJobdesk(ctx, new Date('2026-11-05T00:05:00+07:00'), { tanggalLokal }))[0].text, /Update loading in/);
  assert.equal((await tugasIngatJobdesk(ctx, new Date('2026-11-05T01:00:00+07:00'), { tanggalLokal })).length, 0);
  assert.match((await tugasIngatJobdesk(ctx, new Date('2026-11-05T02:10:00+07:00'), { tanggalLokal }))[0].text, /Update loading in/);
});

test('kontak lokasi: simpan nomor es batu/katering per kota (bukan pengeluaran), cari lagi', async () => {
  const store = new MemoryStore();
  const ctx = { store, ownerIds: new Set([OWNER]), sesi: buatSesi(null), terakhir: new Map() };
  let n = 0;
  const kirim = async (groupId, senderId, text, extra = {}) => (await handlePesan(ctx, {
    id: `k${++n}`, groupId, groupName: groupId, senderId, senderName: 'George', text, adaFoto: false, waktu: pada('03', '10:00'), pribadi: groupId === 'dm', ...extra,
  })).map((r) => r.text).join('\n');
  await kirim(G_KELUAR, OWNER, '#event\nKode: SMR26-11\nKota: Semarang\nIO: Kepo market\nTanggal: 14-22 Nov 2026\nWilayah harga: Jawa\nBagi hasil: 30%\nAdmin: 0\nPIC: Budi');
  assert.match(await kirim(G_KELUAR, OWNER, 'simpan nomor tukang es batu Pak Joko 0812-3456-7890'), /Kontak disimpan – \*Semarang\*.*Es batu: \*Pak Joko\* 081234567890/s);
  assert.match(await kirim(G_KELUAR, OWNER, '#kontak katering Bu Sri 081311112222'), /Katering: \*Bu Sri\* 081311112222/);
  assert.equal((await store.all('Transaksi')).length, 0);
  assert.match(await kirim(G_KELUAR, OWNER, 'nomor es batu semarang?'), /Kontak Semarang.*Es batu: \*Pak Joko\*/s);
  assert.match(await kirim(G_KELUAR, OWNER, '#kontak'), /Es batu.*Katering/s);
  assert.match(await kirim('dm', OWNER, '#kontak semarang'), /Kontak Semarang/);
  assert.match(await kirim(G_KELUAR, OWNER, '#kontak bali'), /Belum ada kontak/);
  // pengeluaran biasa tetap jalan
  assert.match(await kirim(G_KELUAR, OWNER, 'es batu 50rb'), /T0001 es batu/);
});

test('#bantu: poin sama otomatis ke yang membantu, ucapan terima kasih tanpa angka poin', async () => {
  const store = new MemoryStore();
  const ctx = { store, ownerIds: new Set([OWNER]), sesi: buatSesi(null), terakhir: new Map() };
  let n = 0;
  const raw = (groupId, senderId, text, waktu, extra = {}) => handlePesan(ctx, {
    id: `h${++n}`, groupId, groupName: groupId, senderId, senderName: senderId === OWNER ? 'George' : 'X', text, adaFoto: false, waktu, ...extra,
  });
  await raw(G_KELUAR, OWNER, '#event\nKode: JMB26-11\nKota: Jambi\nIO: Kepo\nTanggal: 2-8 Nov 2026\nWilayah harga: Sumatra\nBagi hasil: 25%\nAdmin: 0\nJam buka: 11.00\nPIC: Budi\nSenior: Dena, Tiar\nDW: Joko', pada('01', '09:00'));
  await raw(G_TIM, OWNER, '#daftar event JMB26-11', pada('01', '09:01'));
  await raw(G_TIM, DENA, 'saya Dena', pada('01', '09:02'));
  assert.match((await raw(G_TIM, DENA, '#bantu', pada('03', '15:00')))[0].text, /Tulis juga \*bantu apa\*/);
  const r = await raw(G_TIM, DENA, '#bantu Joko dan saya angkat freezer ke mobil pak george', pada('03', '15:05'), { adaFoto: true, ambilFoto: async () => Buffer.from('f') });
  assert.equal(r.length, 1); // tidak ada pertanyaan ke owner
  assert.match(r[0].text, /Terima kasih banyak \*Dena, Joko\*.*tambahan poin KPI/s);
  assert.doesNotMatch(r[0].text, /\d+ poin|\+\d/);
  const p = await store.all('Poin KPI');
  assert.deepEqual(p.map((x) => [x.nama, x.poin]), [['Dena', 5], ['Joko', 5]]);
  assert.match(p[0].alasan, /^Bantu owner: Joko dan saya angkat freezer/);
  // poin bisa diatur owner di Pengaturan
  await store.append('Pengaturan', { kunci: 'poin_bantu', nilai: 3 });
  await raw(G_TIM, DENA, '#bantu beli es batu', pada('03', '17:00'));
  assert.equal((await store.all('Poin KPI')).at(-1).poin, 3);
  assert.doesNotMatch((await raw(G_TIM, OWNER, '#harian', pada('03', '18:00')))[0].text, /Bantu kerjaan owner/);
});

test('loading in lewat tengah malam tidak diulang dari awal; belum selesai tetap bisa dilaporkan besoknya', async () => {
  const store = new MemoryStore();
  const ctx = { store, ownerIds: new Set([OWNER]), sesi: buatSesi(null), terakhir: new Map() };
  let n = 0;
  const kirim = async (groupId, senderId, text, waktu, extra = {}) => (await handlePesan(ctx, {
    id: `m${++n}`, groupId, groupName: groupId, senderId, senderName: 'X', text, adaFoto: false, waktu, ...extra,
  })).map((r) => r.text).join('\n');
  const foto = (isi) => ({ adaFoto: true, ambilFoto: async () => Buffer.from(isi) });
  await kirim(G_KELUAR, OWNER, '#event\nKode: SMR26-11\nKota: Semarang\nIO: Kepo\nTanggal: 14-16 Nov 2026\nWilayah harga: Jawa\nBagi hasil: 25%\nAdmin: 500rb\nJam buka: 10.00\nPIC: Budi\nSenior: Dena, Tiar', pada('10', '09:00'));
  await kirim(G_TIM, OWNER, '#daftar event SMR26-11', pada('10', '09:01'));
  await kirim(G_TIM, DENA, 'saya Dena', pada('10', '09:02'));
  await kirim(G_TIM, TIAR, 'saya Tiar', pada('10', '09:03'));
  assert.match(await kirim(G_TIM, TIAR, '#tiba', pada('13', '22:30'), foto('tiba')), /Belum: #booth/);
  const lewat = await kirim(G_TIM, DENA, '#booth', pada('14', '01:00'), foto('booth'));
  assert.match(lewat, /Booth bagian bawah.*Dena/s);
  assert.doesNotMatch(lewat, /#tiba/);
  assert.match(await kirim(G_TIM, DENA, '#loadingin', pada('14', '01:05')), /✅ Barang tiba: Tiar 22:30.*✅ Booth bagian bawah.*: Dena 01:00/s);
  // hari kedua: loading in belum lengkap masih diterima
  assert.match(await kirim(G_TIM, DENA, '#listrik', pada('15', '09:00'), foto('lampu')), /Booth bagian atas.*\(#listrik\)/);
});

test('penilaian harian tidak mencuri balasan untuk pertanyaan "Cek jobdesk"', async () => {
  const { jawabNilaiHarian } = await import('../src/nilaiHarian.js');
  const ctx = { sesi: { get: () => ({ waktu: Date.now(), tahap: 'nilai', langkah: 'nilai', i: 0, daftar: [{ nama: 'TiarA', bagian: [] }], kode: 'X', tanggal: '2026-11-22' }), set() {}, hapus() {} }, store: new MemoryStore() };
  const pesan = { pribadi: true, senderId: 'p1', text: '10', kutipan: { teks: 'Cek jobdesk TGL26-11: Hitung koli (#tiba) Foto laporan dari Veri (L0123)' } };
  assert.equal(await jawabNilaiHarian(ctx, pesan), null);
});

test('tugas harian: pembagian tetap sejak hari pertama; ganti kasir = tukar bagian dengan kasir lama', async () => {
  const { bagiTugas, lanjutkanTugas } = await import('../src/tugasHarian.js');
  const tim = ['A', 'B', 'C', 'D', 'E', 'F'];
  const hari1 = bagiTugas(tim, { kasir: 'A', pemanggang: 'B', hariKe: 0 });
  const bag = (d, n) => d.filter((x) => x.nama === n).map((x) => x.bagian).join('+');
  // hari berikutnya tanpa perubahan: sama persis (tidak diputar)
  assert.deepEqual(lanjutkanTugas(hari1, tim, { kasir: 'A', pemanggang: 'B' }), hari1);
  // kasir ganti dari A ke D (getok): A ambil getok milik D, D jadi kasir; yang lain tidak berubah
  const hari2 = lanjutkanTugas(hari1, tim, { kasir: 'D', pemanggang: 'B' });
  assert.equal(bag(hari2, 'D'), 'Kasir');
  assert.equal(bag(hari2, 'A'), 'Getok');
  assert.equal(bag(hari2, 'C'), bag(hari1, 'C'));
  assert.equal(bag(hari2, 'B'), 'Pemanggang');
});

test('#sisa dengan koma setelah perintah, setengah (½), nampan & keju parut diabaikan', async () => {
  const { parsePerintah, parseBahan } = await import('../src/parsers.js');
  const c = parsePerintah('#sisa, kemas bahan dingin\n•Saos Keju 13');
  assert.equal(c.perintah, 'sisa');
  const harga = [{ bahan: 'Saus Keju', satuan: 'kg' }, { bahan: 'Bumbu Garlic', satuan: 'pack' }, { bahan: 'Topping Cumi', satuan: 'kantong' }, { bahan: 'Mozzarella', satuan: 'pack' }];
  const cocok = (baris) => harga.find((h) => ({ 'Saus Keju': /saos|saus/i, 'Bumbu Garlic': /garlic/i, 'Topping Cumi': /cumi/i, Mozzarella: /mozzarella|keju/i })[h.bahan].test(baris));
  const hasil = parseBahan('• oyster mozzarella 2 nampan\n•Saos Keju 13\n•Garlic 20 ½\n•Cumi 2 ½\n•Keju Balok 41\n•Keju Parut 1', harga, cocok);
  assert.deepEqual(hasil.map((h) => `${h.bahan} ${h.jumlah}`), ['Saus Keju 13', 'Bumbu Garlic 20.5', 'Topping Cumi 2.5', 'Mozzarella 41']);
});

test('pengembalian deposit/refund dikenali sebagai uang masuk, pembelian biasa tidak', async () => {
  const { uangMasukKembali } = await import('../src/parsers.js');
  for (const t of ['pengembalian deposit 1000k ya', 'refund deposit 500rb', 'deposit lpg dikembalikan 600rb', 'jaminan dikembalikan']) assert.equal(uangMasukKembali(t), true, t);
  for (const t of ['beli deposit galon 50rb', 'es batu 30rb', 'konsumsi 200rb', 'bayar deposit booth 1jt']) assert.equal(uangMasukKembali(t), false, t);
});

test('tugas harian: pemanggang baru ditetapkan = pindah dari bagiannya, bagian lain tetap (kasus Tegal)', async () => {
  const { lanjutkanTugas } = await import('../src/tugasHarian.js');
  const tim = ['Alam', 'Veri', 'Adit', 'Imam', 'Bima'];
  const kemarin = [{ bagian: 'Kasir', nama: 'Alam' }, { bagian: 'Plating', nama: 'Adit' }, { bagian: 'Getok', nama: 'Imam' }, { bagian: 'Getok', nama: 'Bima' }, { bagian: 'Getok', nama: 'Veri' }];
  const hasil = lanjutkanTugas(kemarin, tim, { kasir: 'Alam', pemanggang: 'Imam' });
  const peta = hasil.map((d) => `${d.bagian}:${d.nama}`).sort();
  assert.deepEqual(peta, ['Getok:Bima', 'Getok:Veri', 'Kasir:Alam', 'Pemanggang:Imam', 'Plating:Adit']);
});

test('Tegal: Alam & Imam pulang -> #berhenti, #pemanggang, #kasirnya membentuk pembagian tetap Veri kasir+plating, Adit bakar, Bima getok', async () => {
  const store = new MemoryStore();
  const ctx = { store, ownerIds: new Set([OWNER]), sesi: buatSesi(null), terakhir: new Map() };
  await store.append('Event', { kode: 'TGL26-11', kota: 'Tegal', mulai: '2026-11-24', selesai: '2026-11-29', status: 'AKTIF', kasir_antrian: 'Alam', pemanggang: 'Imam' });
  await store.append('Grup', { group_id: 'p@g.us', kode_event: 'TGL26-11', jenis: 'pengeluaran', nama: 'Pengeluaran' });
  for (const [nama, peran] of [['George', 'PIC'], ['Alam', 'Tetap'], ['Veri', 'Tetap'], ['Adit', 'Tetap'], ['Imam', 'Tetap'], ['Bima', 'Tetap']]) {
    await store.append('Tim Event', { kode_event: 'TGL26-11', nama, peran, status: 'AKTIF', mulai: '2026-11-24', selesai: '2026-11-29' });
  }
  for (const [bagian, nama] of [['Kasir', 'Alam'], ['Pemanggang', 'Imam'], ['Plating', 'Adit'], ['Getok', 'Veri'], ['Getok', 'Bima']]) {
    await store.append('Tugas Harian', { tanggal: '2026-11-27', kode_event: 'TGL26-11', bagian, nama, rangkap: '', status: 'OK', dicatat: 'tes' });
  }
  let n = 0;
  const kirim = async (text) => (await handlePesan(ctx, { id: `t${++n}`, groupId: 'p@g.us', groupName: 'p', senderId: OWNER, senderName: 'George', text, adaFoto: false, waktu: new Date('2026-11-28T09:00:00+07:00') })).map((r) => r.text).join('\n');
  assert.match(await kirim('#berhenti Alam Imam'), /Alam.*berhenti.*Imam.*berhenti.*2026-11-27/s);
  await kirim('#pemanggang Adit');
  await kirim('#kasirnya Veri');
  const hasil = (await store.all('Tugas Harian')).filter((r) => r.tanggal === '2026-11-28' && r.status !== 'BATAL').map((r) => `${r.bagian}:${r.nama}${r.rangkap ? '*' : ''}`).sort();
  assert.deepEqual(hasil, ['Getok:Bima', 'Kasir:Veri', 'Pemanggang:Adit', 'Plating:Veri*']);
  // hari berikutnya menyalin pembagian ini
  const { buatTugas } = await import('../src/tugasHarian.js');
  const ev = (await store.all('Event'))[0];
  const besok = (await buatTugas(ctx, ev, '2026-11-29')).map((d) => `${d.bagian}:${d.nama}${d.rangkap ? '*' : ''}`).sort();
  assert.deepEqual(besok, hasil);
});
