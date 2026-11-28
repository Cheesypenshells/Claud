// Bonus kerajinan (di luar bonus omzet), diatur owner lewat Pengaturan:
//  - bonus_absen_event  (bawaan 200.000): per event, untuk yang tidak pernah telat dan tidak bolos. Dibayar BERSIH langsung di gaji
//    (tidak terpotong denda), diinfokan sebagai "bonus kerajinan absensi".
//  - bonus_nilai_batas (bawaan 90) & bonus_nilai_nominal (bawaan 500.000): reward penilaian per BULAN untuk skor KPI bulanan
//    di atas/sama dengan batas.
import { PERAN } from './parsers.js';

// Upah harian karyawan tetap (senior) di event menurut jumlah senior yang jaga: 1 orang 250rb, 2 orang 200rb, 3-4 orang 150rb, 5+ orang 100rb.
export const UPAH_SENIOR = { satu: 250000, dua: 200000, tigaEmpat: 150000, limaLebih: 100000 };
export const BONUS_BAWAAN = { absenEvent: 200000, nilaiBatas: 90, nilaiNominal: 500000, upahTetapHarian: null, gajiPokok: 2500000 };

export function aturBonus(atur = {}) {
  const angka = (v, d) => {
    let t = String(v ?? '').replace(/rp|\s/gi, '');
    if (t === '') return d;
    if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, ''); // 150.000 = seratus lima puluh ribu
    const n = Number(t.replace(',', '.'));
    return Number.isFinite(n) ? n : d;
  };
  return {
    absenEvent: angka(atur.bonus_absen_event, BONUS_BAWAAN.absenEvent),
    nilaiBatas: angka(atur.bonus_nilai_batas, BONUS_BAWAAN.nilaiBatas),
    nilaiNominal: angka(atur.bonus_nilai_nominal, BONUS_BAWAAN.nilaiNominal),
    // Kalau Pengaturan upah_harian_tetap diisi, dipakai sebagai upah datar; kalau kosong, memakai tingkat menurut jumlah senior.
    upahTetapHarian: String(atur.upah_harian_tetap ?? '').trim() === '' ? null : angka(atur.upah_harian_tetap, null),
    upahSenior: {
      satu: angka(atur.upah_senior_1, UPAH_SENIOR.satu), dua: angka(atur.upah_senior_2, UPAH_SENIOR.dua),
      tigaEmpat: angka(atur.upah_senior_3_4, UPAH_SENIOR.tigaEmpat), limaLebih: angka(atur.upah_senior_5, UPAH_SENIOR.limaLebih),
    },
    gajiPokok: angka(atur.gaji_pokok_tetap, BONUS_BAWAAN.gajiPokok),
  };
}

const sama = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
const tambahHari = (ymd, n) => new Date(new Date(`${ymd}T00:00:00Z`).getTime() + n * 86400000).toISOString().slice(0, 10);
const aktif = (r) => String(r.status || 'OK').toUpperCase() !== 'BATAL';

// Telat = ada menit telat dan dendanya tidak dihapus owner ("bebas denda"). Denda kosong = ikut menit telat.
const telat = (a) => Number(a.telat_menit) > 0 && (a.denda === undefined || a.denda === '' || a.denda === null || Number(a.denda) > 0);

// Siapa yang berhak bonus kerajinan absensi di satu event. hariIni = tanggal hari ini (WIB).
export function bonusKerajinanAbsen({ event, tim = [], absensi = [], izin = [], arsipKpi = [], atur = {}, hariIni }) {
  const a = aturBonus(atur);
  const kosong = { nominal: a.absenEvent, orang: [], total: 0 };
  if (!event || !a.absenEvent) return kosong;
  const orangTim = tim.filter((o) => o.kode_event === event.kode && aktif(o) && o.peran !== PERAN.PIC);
  const absenEv = absensi.filter((x) => x.kode_event === event.kode && String(x.status || 'OK').toUpperCase() !== 'DITOLAK');
  const orang = [];
  if (absenEv.length) {
    const hariAda = [...new Set(absenEv.map((x) => String(x.tanggal)))].sort();
    for (const o of orangTim) {
      const milik = absenEv.filter((x) => sama(x.nama, o.nama));
      if (!milik.length || milik.some(telat)) continue;
      const awal = String(o.mulai || '') > event.mulai ? String(o.mulai) : event.mulai;
      const akhirTim = o.selesai || event.selesai || '9999-12-31';
      const kemarin = hariIni ? tambahHari(hariIni, -1) : '9999-12-31';
      const akhir = [akhirTim, event.selesai || akhirTim, kemarin].sort()[0];
      const bolos = hariAda.some((t) => t >= awal && t <= akhir && !milik.some((x) => String(x.tanggal) === t)
        && !izin.some((z) => z.kode_event === event.kode && aktif(z) && String(z.tanggal) === t && sama(z.nama, o.nama)));
      if (!bolos) orang.push(o.nama);
    }
  } else {
    // Event yang absensinya sudah diarsipkan: pakai KPI yang dibekukan.
    for (const o of orangTim) {
      const baris = arsipKpi.find((x) => x.kode_event === event.kode && sama(x.nama, o.nama));
      let s = null;
      try { s = baris?.data_json ? JSON.parse(baris.data_json) : null; } catch { s = null; }
      const ab = s?.otomatis?.absen;
      if (ab && Number(ab.telat) === 0 && Number(ab.tidakHadir) === 0 && Number(ab.hadir) >= 1) orang.push(o.nama);
    }
  }
  return { nominal: a.absenEvent, orang, total: orang.length * a.absenEvent };
}

export function upahSeniorHarian(jumlahSenior, a) {
  if (a.upahTetapHarian) return a.upahTetapHarian;
  const t = a.upahSenior || UPAH_SENIOR;
  return jumlahSenior <= 1 ? t.satu : jumlahSenior === 2 ? t.dua : jumlahSenior <= 4 ? t.tigaEmpat : t.limaLebih;
}
