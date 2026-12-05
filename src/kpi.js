// KPI karyawan: skor maksimal 100 poin per bulan, 100% INDIVIDU (tanpa penilaian kelompok), dikurangi poin laporan terlewat.
//
// Individu (100, dinilai PIC setiap hari / setelah event, skala 1-5 atau persen):
//   absen 20 · performa kinerja 40 · attitude 20 · karir 20
// Otomatis (kalau datanya ada):
//   absen   = 20 - 2 x telat - 6 x tidak hadir tanpa izin (karyawan tetap), min 0; izin/dispensasi tidak dipotong
//   kinerja = rata-rata bintang pelanggan / 5 x 40 untuk yang pegang kasir (minimal 5 penilaian), digabung 50:50 dengan nilai harian PIC
//   laporan = -2 per laporan foto wajib yang terlewat (jobdesk loading in milik penanggung jawab + laporan bagian harian; #pulang tidak dihitung)
// Nilai bawaan (Pengaturan "kinerja_default", mis. SMR26-11=80): dipakai untuk orang yang belum punya nilai harian sama sekali.
// Skor bulan = rata-rata skor event (ditimbang hari kerja) + poin plus - poin minus, dibatasi 0-100.
// Bonus diterima = bonus maksimal (dari hitungan event) x skor bulan / 100.
// Pengganti penilaian kelompok:
//   omzet   -> menentukan BONUS (bonus dari omzet), bukan skor
//   stok    -> denda (tab Denda, dipotong dari gaji pokok), bukan skor
//   komplain pelanggan -> ditentukan PIC per kasus untuk bagian yang bertanggung jawab (tab Tindakan Komplain):
//                         DENDA (tab Denda) atau PENURUNAN NILAI (poin, mengurangi skor event -> bonus berkurang). Tidak otomatis.
//   kecepatan layanan   -> hanya informasi (hari lambat), tindakannya lewat komplain pelanggan
//   kinerja tim -> dihapus
// Yang otomatis hanya: absensi (telat/bolos) dan laporan foto terlewat.

import { PERAN } from './parsers.js';
import { tanggalLokal, tambahHari, bulanDominan } from './util.js';
import { komplainAktif } from './komplain.js';
import { aturBonus } from './bonusKerajinan.js';
import { daftarPotongan } from './potongan.js';

// Semua data yang dipakai KPI, sekali baca (tab yang belum ada dianggap kosong).
export async function bahanKpi(store) {
  const baca = async (tab) => { try { return await store.all(tab); } catch { return []; } };
  const [nilai, absensi, izin, antrian, laporan, jobdesk, tugas, sidak, harian, pengaturan, arsipKpi, tindakan, denda] = await Promise.all(
    ['Nilai KPI', 'Absensi', 'Jadwal Absen', 'Antrian', 'Laporan Foto', 'Jobdesk', 'Tugas Harian', 'Sidak Stok', 'Nilai Harian', 'Pengaturan', 'Arsip KPI', 'Tindakan Komplain', 'Denda'].map(baca));
  // Pengaturan "bebas_laporan": tanggal (YYYY-MM-DD, pisah koma) yang laporan bagiannya tidak memotong KPI (mis. bot mati).
  const bebasLaporan = String(pengaturan.find((r) => r.kunci === 'bebas_laporan')?.nilai || '').match(/\d{4}-\d{2}-\d{2}/g) || [];
  // Pengaturan "dispensasi_jobdesk": "SMR26-11=2026-11-25, KODE=YYYY-MM-DD" = laporan jobdesk/loading yang belum masuk
  // tidak dihitung sebagai terlewat sampai tanggal itu (mis. bot mati, tim diberi waktu tambahan).
  const dispensasi = Object.fromEntries([...String(pengaturan.find((r) => r.kunci === 'dispensasi_jobdesk')?.nilai || '').matchAll(/([A-Za-z]{3}\d{2}-\d{2}[\w-]*)\s*=\s*(\d{4}-\d{2}-\d{2})/g)].map((m) => [m[1], m[2]]));
  // Pengaturan "kinerja_default": "SMR26-11=80" = nilai harian bawaan (persen) untuk orang yang belum punya nilai harian.
  const kinerjaBawaan = Object.fromEntries([...String(pengaturan.find((r) => r.kunci === 'kinerja_default')?.nilai || '').matchAll(/([A-Za-z]{3}\d{2}-\d{2}[\w-]*)\s*=\s*(\d{1,3}(?:[.,]\d+)?)/g)].map((m) => [m[1], Number(m[2].replace(',', '.'))]));
  const aturBon = aturBonus(Object.fromEntries(pengaturan.map((r) => [r.kunci, r.nilai])));
  return { nilai, komplain: await komplainAktif(store), absensi, izin, antrian, laporan, jobdesk, tugas, sidak, harian, bebasLaporan, dispensasi, kinerjaBawaan, tindakan, denda, arsipKpi, aturBonus: aturBon };
}

// Catatan/alasan penilaian harian PIC untuk satu orang di satu event (rahasia: hanya di tabel KPI, tidak dikirim ke karyawan).
export function catatanHarian(harian, kode, nama) {
  const sm = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
  return (harian || []).filter((h) => h.kode_event === kode && h.status !== 'BATAL' && sm(h.nama, nama))
    .sort((a, b) => String(a.tanggal).localeCompare(String(b.tanggal)))
    .map((h) => ({ tanggal: String(h.tanggal), bagian: String(h.bagian || ''), poin: Number(h.poin), kategori: String(h.kategori || ''), catatan: String(h.catatan || '') }));
}
const BLN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
export const teksCatatanHarian = (daftar) => daftar.map((c) => `${Number(c.tanggal.slice(8, 10))} ${BLN[Number(c.tanggal.slice(5, 7)) - 1]}${c.bagian ? ` (${c.bagian})` : ''} ${c.poin}${c.catatan ? `: ${c.catatan}` : ''}`).join(' | ');

// Menit dari teks waktu "YYYY-MM-DD HH:MM[:SS]" (WIB).
function waktuMenit(v) {
  const m = String(v || '').match(/(\d{4})-(\d{2})-(\d{2})[ T](\d{1,2}):(\d{2})/);
  return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) / 60000 : null;
}

// Rata-rata menit tunggu (struk difoto -> dipanggil) per tanggal untuk satu event.
export function tungguPerHari(antrian, kode) {
  const per = {};
  for (const q of antrian.filter((x) => x.kode_event === kode && x.status !== 'BATAL')) {
    const a = waktuMenit(q.dibuat), b = waktuMenit(q.dipanggil);
    if (a === null || b === null || b < a) continue;
    const t = String(q.tanggal || q.dibuat).slice(0, 10);
    (per[t] = per[t] || []).push(b - a);
  }
  return Object.fromEntries(Object.entries(per).map(([t, v]) => [t, Math.round((v.reduce((x, y) => x + y, 0) / v.length) * 10) / 10]));
}

// Tanggal-tanggal dari a sampai b (YYYY-MM-DD).
function rentangTanggal(a, b) {
  const hasil = [];
  for (let t = a; t && t <= b && hasil.length < 60; t = tambahHari(t, 1)) hasil.push(t);
  return hasil;
}

export const BOBOT = { absen: 20, kinerja: 40, attitude: 20, karir: 20, omzet: 15, stok: 10, komplain: 10, tim: 5 };
export const ASPEK = ['absen', 'kinerja', 'attitude', 'karir'];
export const NAMA_ASPEK = { absen: 'Absen', kinerja: 'Performa kinerja', attitude: 'Attitude', karir: 'Karir' };
export const POIN_KOMPLAIN = 2; // tiap komplain pelanggan mengurangi 2 dari 10 poin kebersihan & komplain
export const ATURAN_OTOMATIS = { telat: 2, tidakHadir: 6, minBintang: 5, laporan: 2, selisihStok: 2, targetTungguMenit: 7, lambat: 2 };
// Foto laporan wajib per bagian tugas harian (lihat tugasHarian.js).
export const LAPORAN_BAGIAN = { Kasir: ['depan', 'followers'], Pemanggang: ['grill'], Getok: ['cooler'], Plating: ['nampan'] };

const num = (v) => (v === '' || v === null || v === undefined || Number.isNaN(Number(v)) ? null : Number(v));
const bulat = (n) => Math.round(n * 100) / 100;
const sama = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
const aktif = (r) => r.status !== 'BATAL';

// Nilai 1-5 -> porsi dari bobot; nilai > 5 dianggap persen (0-100).
export function poinDari(nilai, bobot) {
  const n = num(nilai);
  if (n === null || n < 0) return null;
  const porsi = n <= 5 ? n / 5 : Math.min(n, 100) / 100;
  return bulat(porsi * bobot);
}

// Orang yang dinilai KPI di sebuah event: semua anggota tim kecuali PIC dan owner.
export function yangDinilai(r) {
  return r.barisTim.filter((o) => o.peran !== PERAN.PIC && !o.owner && !o.catatanGaji);
}

// Event yang sudah diarsipkan (#arsip): hasil akhir KPI dibaca dari tab permanen "Arsip KPI", bukan dihitung ulang
// (data harian yang menjadi sumbernya sudah dibersihkan). Event lain dihitung seperti biasa.
export function skorEventAtauArsip(r, bahan = {}) {
  const beku = (bahan.arsipKpi || []).filter((x) => x.kode_event === r.event.kode && x.data_json);
  if (beku.length) return beku.map((x) => JSON.parse(x.data_json));
  return skorEvent(r, bahan);
}

// Skor KPI tiap orang di satu event. r = hasil hitungEvent; nilai = baris tab "Nilai KPI".
export function skorEvent(r, { nilai = [], komplain = [], absensi = [], izin = [], antrian = [], laporan = [], jobdesk = [], tugas = [], sidak = [], harian = [], bebasLaporan = [], dispensasi = {}, kinerjaBawaan = {}, tindakan = [], denda = [], hariIni = tanggalLokal(new Date()) } = {}) {
  const kode = r.event.kode;
  const milik = nilai.filter((n) => n.kode_event === kode && aktif(n));
  const target = num(r.event.target_omzet);
  const omzet = target ? bulat(Math.min(1, r.omzetBersih / target) * BOBOT.omzet) : BOBOT.omzet;
  // Ketepatan stok: tiap bahan yang selisih saat sidak mengurangi 2 poin, rata untuk seluruh tim.
  const selisihStok = sidak.filter((x) => x.kode_event === kode && x.selisih !== '' && x.selisih !== undefined && Number(x.selisih) !== 0).length;
  const stok = Math.max(0, BOBOT.stok - selisihStok * ATURAN_OTOMATIS.selisihStok);
  // Kecepatan layanan: tiap hari dengan rata-rata tunggu di atas 7 menit mengurangi 2 poin kelompok.
  const tunggu = tungguPerHari(antrian, kode);
  const hariLambat = Object.entries(tunggu).filter(([, m]) => m > ATURAN_OTOMATIS.targetTungguMenit);
  const lambatMinus = hariLambat.length * ATURAN_OTOMATIS.lambat;
  const jumlahKomplain = komplain.filter((k) => k.kode_event === kode && aktif(k)).length;
  const komplainPoin = Math.max(0, BOBOT.komplain - jumlahKomplain * POIN_KOMPLAIN);
  const baris = milik.filter((n) => sama(n.nama, 'TIM')).pop();
  // Kinerja tim: nilai PIC (#nilai tim); kalau tidak diisi, rata-rata semua penilaian harian PIC event ini.
  const semuaHarian = harian.filter((x) => x.kode_event === kode && aktif(x) && Number(x.poin) > 0).map((x) => Number(x.poin));
  const timOtomatis = semuaHarian.length ? bulat((semuaHarian.reduce((a, b) => a + b, 0) / semuaHarian.length / 100) * BOBOT.tim) : null;
  const tim = baris ? poinDari(baris.tim, BOBOT.tim) : timOtomatis;
  const kelompok = Math.max(0, bulat(omzet + stok + komplainPoin + (tim ?? 0) - lambatMinus));

  // Data otomatis event ini
  const absenEv = absensi.filter((a) => a.kode_event === kode && String(a.status || 'OK').toUpperCase() !== 'DITOLAK');
  const absenOtomatis = absenEv.length > 0;
  const hariLewat = rentangTanggal(r.event.mulai, r.event.selesai || r.event.mulai).filter((t) => t < hariIni);
  const hariAktif = hariLewat.filter((t) => absenEv.some((a) => String(a.tanggal) === t));
  const izinEv = izin.filter((z) => z.kode_event === kode && aktif(z) && z.nama);
  const lapEv = laporan.filter((l) => l.kode_event === kode && String(l.status || 'OK').toUpperCase() === 'OK');
  const loadingSelesai = hariIni > r.event.mulai;

  return yangDinilai(r).map((o) => {
    const n = milik.filter((x) => sama(x.nama, o.nama)).pop();
    const rinci = Object.fromEntries(ASPEK.map((a) => [a, n ? poinDari(n[a], BOBOT[a]) : null]));
    const otomatis = {};

    // Absen dari absensi foto
    if (absenOtomatis) {
      const milikAbsen = absenEv.filter((a) => sama(a.nama, o.nama));
      const telat = milikAbsen.filter((a) => Number(a.telat_menit) > 0).length;
      const hadir = new Set(milikAbsen.map((a) => String(a.tanggal)));
      const tidakHadir = o.peran === PERAN.TETAP
        ? hariAktif.filter((t) => !hadir.has(t) && !izinEv.some((z) => String(z.tanggal) === t && sama(z.nama, o.nama))).length : 0;
      rinci.absen = Math.max(0, BOBOT.absen - telat * ATURAN_OTOMATIS.telat - tidakHadir * ATURAN_OTOMATIS.tidakHadir);
      otomatis.absen = { telat, tidakHadir, hadir: hadir.size };
    }
    // Kinerja: rata-rata penilaian harian PIC (0-100); kasir digabung 50:50 dengan bintang pelanggan (minimal 5 penilaian).
    const nhAsli = harian.filter((x) => x.kode_event === kode && aktif(x) && sama(x.nama, o.nama) && Number(x.poin) > 0).map((x) => Number(x.poin));
    const bawaan = !nhAsli.length && Number(kinerjaBawaan[kode]) > 0 ? Number(kinerjaBawaan[kode]) : null;
    const nh = nhAsli.length ? nhAsli : (bawaan !== null ? [bawaan] : []);
    const kinerjaHarian = nh.length ? bulat((nh.reduce((a, b) => a + b, 0) / nh.length / 100) * BOBOT.kinerja) : null;
    if (nh.length) otomatis.harian = { rata: bulat(nh.reduce((a, b) => a + b, 0) / nh.length), jumlah: nhAsli.length, ...(bawaan !== null ? { bawaan: true } : {}) };
    const bintang = antrian.filter((q) => q.kode_event === kode && sama(q.kasir, o.nama) && Number(q.rating) > 0).map((q) => Number(q.rating));
    let kinerjaBintang = null;
    if (bintang.length >= ATURAN_OTOMATIS.minBintang) {
      const rata = bintang.reduce((a, b) => a + b, 0) / bintang.length;
      kinerjaBintang = bulat((rata / 5) * BOBOT.kinerja);
      otomatis.bintang = { rata: bulat(rata), jumlah: bintang.length };
    } else if (bintang.length) otomatis.bintang = { rata: bulat(bintang.reduce((a, b) => a + b, 0) / bintang.length), jumlah: bintang.length, kurang: true };
    if (kinerjaHarian !== null && kinerjaBintang !== null) rinci.kinerja = bulat((kinerjaHarian + kinerjaBintang) / 2);
    else if (kinerjaHarian !== null) rinci.kinerja = kinerjaHarian;
    else if (kinerjaBintang !== null) rinci.kinerja = kinerjaBintang;
    // Attitude & karir: nilai PIC (#nilai) kalau ada; kalau tidak, ikut rata-rata penilaian harian PIC (bintang pelanggan hanya memengaruhi kinerja).
    const dasarPersen = nh.length ? nh.reduce((a, b) => a + b, 0) / nh.length : null;
    for (const a of ['attitude', 'karir']) {
      if (rinci[a] === null && dasarPersen !== null) { rinci[a] = bulat((dasarPersen / 100) * BOBOT[a]); otomatis.turunan = true; }
    }

    // Penurunan nilai atas komplain: diputuskan PIC (Tindakan Komplain, tindakan NILAI), mengurangi skor event.
    const potongNilai = tindakan.filter((x) => x.kode_event === kode && aktif(x) && String(x.tindakan).toUpperCase() === 'NILAI' && sama(x.nama, o.nama))
      .reduce((t, x) => t + (Number(x.poin) || 0), 0);

    // Laporan foto wajib yang terlewat
    const terlewat = [];
    const masaDispensasi = dispensasi[kode] && hariIni <= dispensasi[kode];
    if (loadingSelesai && !masaDispensasi) {
      for (const j of jobdesk.filter((x) => x.kode_event === kode && aktif(x) && x.tahap !== 'Loading out (bantu)' && sama(x.nama, o.nama))) {
        if (!lapEv.some((l) => l.tag === j.tag)) terlewat.push(`#${j.tag}`);
      }
    }
    // Laporan wajib bagian tugas harian (kasir #depan #followers, pemanggang #grill, getok #cooler, plating #nampan).
    for (const t of hariLewat.filter((d) => !bebasLaporan.includes(d))) {
      for (const tg of tugas.filter((x) => x.kode_event === kode && aktif(x) && String(x.tanggal) === t && sama(x.nama, o.nama))) {
        for (const tag of LAPORAN_BAGIAN[tg.bagian] || []) {
          if (!lapEv.some((l) => l.tag === tag && String(l.tanggal) === t)) terlewat.push(`#${tag} ${t.slice(5)}`);
        }
      }
    }
    // #pulang hanya formalitas (jam pulang bebas): tidak dihitung terlewat, tidak memotong nilai.
    const laporanMinus = [...new Set(terlewat)].length * ATURAN_OTOMATIS.laporan;

    const adaIndividu = ASPEK.some((a) => rinci[a] !== null);
    const lengkap = ASPEK.every((a) => rinci[a] !== null);
    const individu = adaIndividu ? bulat(ASPEK.reduce((s, a) => s + (rinci[a] ?? 0), 0)) : null;
    return {
      kode, nama: o.nama, peran: o.peran, hari: o.hari, ...rinci, individu,
      omzet, stok, selisihStok, komplain: komplainPoin, jumlahKomplain, potongNilai, potongan: daftarPotongan({ absensi, denda, tindakan }, r.event, o.nama), tim, kelompok, tunggu, hariLambat: hariLambat.map(([t, m]) => `${t.slice(5)} ${m} mnt`), lambatMinus,
      otomatis, laporanMinus, laporanTerlewat: [...new Set(terlewat)],
      total: individu === null || !(n || nh.length) ? null : Math.max(0, Math.min(100, bulat(individu - laporanMinus - potongNilai))),
      lengkap, bonusMaks: o.bonus || 0,
      catatanTarget: target ? '' : 'event tanpa target omzet (poin omzet penuh)',
    };
  });
}

// Ringkasan sumber nilai otomatis, untuk ditampilkan ke owner/PIC.
export function teksOtomatis(s) {
  const b = [];
  const a = s.otomatis?.absen;
  if (a) b.push(`absen otomatis ${s.absen}/20 (${a.hadir} hari hadir${a.telat ? `, telat ${a.telat}×` : ''}${a.tidakHadir ? `, tidak hadir tanpa izin ${a.tidakHadir}×` : ''})`);
  const h = s.otomatis?.harian;
  if (h) b.push(h.bawaan ? `nilai bawaan ${String(h.rata).replace('.', ',')} (belum ada penilaian harian)` : `nilai harian PIC rata-rata ${String(h.rata).replace('.', ',')} (${h.jumlah} hari)`);
  const t = s.otomatis?.bintang;
  if (t) b.push(t.kurang ? `⭐ ${String(t.rata).replace('.', ',')} dari ${t.jumlah} penilaian (belum ${ATURAN_OTOMATIS.minBintang})` : `⭐ ${String(t.rata).replace('.', ',')} dari ${t.jumlah} penilaian`);
  if (h || (t && !t.kurang)) b[b.length - 1] += ` → kinerja ${s.kinerja}/40${h && t && !t.kurang ? ' (harian 50% + bintang 50%)' : ''}`;
  if (s.potongNilai) b.push(`nilai turun −${s.potongNilai} (diputuskan PIC atas komplain pelanggan)`);
  if (s.laporanMinus) b.push(`laporan terlewat ${s.laporanTerlewat.join(', ')} (−${s.laporanMinus})`);
  if (s.selisihStok) b.push(`stok ${s.stok}/10 (${s.selisihStok} selisih saat sidak)`);
  if (s.lambatMinus) b.push(`layanan lambat (> ${ATURAN_OTOMATIS.targetTungguMenit} mnt): ${s.hariLambat.join(', ')} (−${s.lambatMinus})`);
  return b.join(' · ');
}

// Rekap per bulan per orang. hasilEvent = [hitungEvent...]; poin = baris tab "Poin KPI".
export function rekapBulanKPI(hasilEvent, { poin = [], ...bahan } = {}) {
  const aturB = bahan.aturBonus || aturBonus({});
  const peta = new Map(); // `${bulan}|${nama}` -> data
  const ambil = (bulan, nama, peran) => {
    const kunci = `${bulan}|${String(nama).trim().toLowerCase()}`;
    if (!peta.has(kunci)) peta.set(kunci, { bulan, nama, peran: peran || '', events: [], plus: 0, minus: 0, riwayatPoin: [] });
    return peta.get(kunci);
  };
  for (const r of hasilEvent) {
    const bulan = bulanDominan(r.event.mulai, r.event.selesai);
    if (!bulan) continue;
    for (const s of skorEventAtauArsip(r, bahan)) ambil(bulan, s.nama, s.peran).events.push(s);
  }
  for (const p of poin.filter(aktif)) {
    const bulan = String(p.tanggal || '').slice(0, 7);
    if (!bulan || !p.nama) continue;
    const d = ambil(bulan, p.nama, '');
    const n = num(p.poin) || 0;
    if (n >= 0) d.plus += n; else d.minus += -n;
    d.riwayatPoin.push(p);
  }
  const hasil = [...peta.values()].map((d) => {
    const dinilai = d.events.filter((e) => e.total !== null);
    const hariDinilai = dinilai.reduce((s, e) => s + (e.hari || 0), 0);
    const rata = (f) => (dinilai.length
      ? bulat(hariDinilai ? dinilai.reduce((s, e) => s + e[f] * (e.hari || 0), 0) / hariDinilai : dinilai.reduce((s, e) => s + e[f], 0) / dinilai.length)
      : null);
    const skorKomponen = rata('total');
    const skor = skorKomponen === null ? null : bulat(Math.max(0, Math.min(100, skorKomponen + d.plus - d.minus)));
    const bonusMaks = d.events.reduce((s, e) => s + (e.bonusMaks || 0), 0);
    const belum = d.events.length - dinilai.length;
    return {
      bulan: d.bulan, nama: d.nama, peran: d.peran || d.events[0]?.peran || '', jumlahEvent: d.events.length,
      hari: d.events.reduce((s, e) => s + (e.hari || 0), 0),
      individu: rata('individu'), kelompok: rata('kelompok'), skorKomponen, plus: d.plus, minus: d.minus, skor,
      bonusMaks, bonusDiterima: skor === null ? null : Math.round(bonusMaks * skor / 100),
      // Reward penilaian bulanan: skor bulan >= batas -> nominal tetap (dibayar owner terpisah dari gaji event).
      reward: skor !== null && aturB.nilaiNominal && skor >= aturB.nilaiBatas ? aturB.nilaiNominal : 0, rewardBatas: aturB.nilaiBatas,
      belumDinilai: belum, events: d.events, riwayatPoin: d.riwayatPoin,
    };
  });
  // Peringkat per bulan (yang sudah punya skor).
  const perBulan = new Map();
  for (const h of hasil) {
    if (!perBulan.has(h.bulan)) perBulan.set(h.bulan, []);
    perBulan.get(h.bulan).push(h);
  }
  for (const daftar of perBulan.values()) {
    daftar.filter((h) => h.skor !== null).sort((a, b) => b.skor - a.skor).forEach((h, i) => { h.peringkat = i + 1; });
  }
  return hasil.sort((a, b) => b.bulan.localeCompare(a.bulan) || (a.peringkat || 99) - (b.peringkat || 99) || a.nama.localeCompare(b.nama));
}

// Nilai jawaban PIC: "5 4 4 3" (absen kinerja attitude karir) atau "90 80 80 70".
export function bacaNilai(teks) {
  const angka = String(teks || '').match(/\d+(?:[.,]\d+)?/g)?.map((x) => Number(x.replace(',', '.'))) || [];
  if (angka.length !== 4 || angka.some((n) => n < 0 || n > 100)) return null;
  return Object.fromEntries(ASPEK.map((a, i) => [a, angka[i]]));
}
