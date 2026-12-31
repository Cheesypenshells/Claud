// Penggajian dari bot, mulai event Semarang (14 Nov 2026). Event sebelumnya sudah dibayar owner,
// jadi tidak ikut daftar gaji / KPI (pembukuan event-event itu tetap seperti apa adanya).
//
// #gajian [KODE]  (owner; grup pengeluaran atau chat pribadi)
//   Karyawan tetap: gaji pokok (2,5 jt ÷ jumlah event sebulan) + bonus omzet × skor KPI / 100.
//   DW & kasir: upah sesuai catatan / daftar tim (dibayar PIC lewat grup).
//   PIC (bukan owner): fee PIC + uang PIC yang terpakai -> lihat juga #setor.
// Batas tanggal bisa diubah di tab Pengaturan: kunci "gaji_mulai" (YYYY-MM-DD).

import { rupiah } from './util.js';
import { bacaData } from './main.js';
import { hitungEvent, ATURAN } from './laporan.js';
import { skorEventAtauArsip, bahanKpi } from './kpi.js';
import { daftarPotongan, teksPotongan } from './potongan.js';
import { PERAN } from './parsers.js';
import { komplainAktif } from './komplain.js';

export const GAJI_MULAI_BAWAAN = '2026-11-14';
const balas = (text) => [{ text }];
const sama = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();

export function gajiMulai(atur = {}) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(atur.gaji_mulai || '')) ? atur.gaji_mulai : GAJI_MULAI_BAWAAN;
}

// Event yang penggajian/KPI-nya dihitung bot (mulai >= batas).
export const ikutGajian = (event, atur) => String(event?.mulai || '') >= gajiMulai(atur);

// SEMUA denda (telat absen, selisih stok, ganti rugi bahan rusak) dipotong dari GAJI POKOK / upah, bukan dari bonus
// (bonus bisa kosong kalau event sepi). Kalau denda lebih besar dari gaji pokok event ini, sisanya dibawa ke event berikutnya.
function dasarGajian(ev, data, kpiBahan, absensi, dendaLain) {
  const r = hitungEvent(ev, data);
  const skor = skorEventAtauArsip(r, kpiBahan);
  const orang = r.barisTim.filter((o) => !o.owner && !o.catatanGaji && o.peran !== PERAN.PIC).map((o) => {
    const s = skor.find((x) => sama(x.nama, o.nama));
    const total = s?.total ?? null;
    const bonusDiterima = o.peran === PERAN.TETAP
      ? (o.bonus ? (total === null ? null : Math.round((o.bonus * total) / 100)) : 0)
      : (o.bonus || 0);
    const absensiEv = absensi.filter((a) => a.kode_event === ev.kode);
    // Event yang sudah diarsipkan: data absensi dibersihkan, denda telat dibaca dari KPI yang dibekukan.
    const telat = !absensiEv.length && s?.dendaTelat !== undefined ? Number(s.dendaTelat) || 0
      : absensiEv.filter((a) => sama(a.nama, o.nama) && String(a.status || 'OK').toUpperCase() !== 'DITOLAK').reduce((t, a) => t + (Number(a.denda) || 0), 0);
    const lain = dendaLain.filter((x) => x.kode_event === ev.kode && sama(x.nama, o.nama) && x.status !== 'BATAL').reduce((t, x) => t + (Number(x.jumlah) || 0), 0);
    return { ...o, skor: total, bonusDiterima, telat, lain, potongan: daftarPotongan({ absensi, denda: dendaLain, tindakan: kpiBahan.tindakan || [] }, ev, o.nama) };
  });
  return { r, orang };
}

export async function rincianGajian(ctx, event) {
  const data = await bacaData(ctx.store);
  const ev = data.events.find((e) => e.kode === event.kode) || event;
  const kpiBahan = await bahanKpi(ctx.store);
  const karyawan = data.karyawan || [];
  const rek = (nama) => {
    const k = karyawan.find((x) => sama(x.nama, nama));
    return k?.no_rekening ? `${k.bank} ${k.no_rekening}${k.atas_nama ? ` a.n. ${k.atas_nama}` : ''}` : '';
  };
  const baca = async (t) => { try { return await ctx.store.all(t); } catch { return []; } };
  const [absensi, dendaLain] = await Promise.all([baca('Absensi'), baca('Denda')]);
  // Sisa denda yang belum habis dipotong dari event-event sebelumnya (yang ikut gajian bot), dihitung berurutan.
  const bawa = new Map();
  const kunci = (n) => String(n || '').trim().toLowerCase();
  const sebelum = (data.events || []).filter((e) => e.kode !== ev.kode && e.status !== 'BATAL' && ikutGajian(e, data.atur) && String(e.mulai) < String(ev.mulai))
    .sort((a, b) => String(a.mulai).localeCompare(String(b.mulai)));
  for (const e of sebelum) {
    for (const o of dasarGajian(e, data, kpiBahan, absensi, dendaLain).orang) {
      const utang = (bawa.get(kunci(o.nama)) || 0) + o.telat + o.lain;
      bawa.set(kunci(o.nama), utang - Math.min(utang, Math.max(0, o.upah)));
    }
  }
  const { r, orang: dasar } = dasarGajian(ev, data, kpiBahan, absensi, dendaLain);
  const orang = dasar.map((o) => {
    const dariLalu = bawa.get(kunci(o.nama)) || 0;
    const total = dariLalu + o.telat + o.lain;
    const potong = Math.min(total, Math.max(0, o.upah));
    // Bonus kerajinan absensi: bersih (tidak terpotong denda), langsung masuk gaji.
    const kerajinan = (r.bonusKerajinan?.orang || []).some((n) => sama(n, o.nama)) ? r.bonusKerajinan.nominal : 0;
    const transfer = o.upah - potong + (o.bonusDiterima ?? 0) + kerajinan;
    return { ...o, kerajinan, denda: { telat: o.telat, lain: o.lain, dariLalu, total, potong, dibawa: total - potong }, transfer, rekening: rek(o.nama) };
  });
  return { r, ev, orang, atur: data.atur };
}

// Teks potongan satu orang (dari gaji pokok).
function teksPotong(o) {
  const d = o.denda;
  if (!d.total) {
    const nilai = (o.potongan || []).filter((p) => !p.nominal);
    return nilai.length ? `\n   📉 penurunan nilai (mengurangi bonus):${nilai.map((p) => `\n      • ${teksPotongan(p, { rupiah })}`).join('')}` : '';
  }
  const asal = [d.telat ? `telat absen ${rupiah(d.telat)}` : '', d.lain ? `denda lain (stok/ganti rugi/owner/PIC) ${rupiah(d.lain)}` : '', d.dariLalu ? `sisa event lalu ${rupiah(d.dariLalu)}` : ''].filter(Boolean).join(' + ');
  const rinci = (o.potongan || []).map((p) => `\n      • ${teksPotongan(p, { rupiah })}`).join('');
  return `\n   ✂️ denda ${rupiah(d.total)} (${asal}) → dipotong dari gaji pokok ${rupiah(d.potong)}${d.dibawa ? `, *sisa ${rupiah(d.dibawa)} dibawa ke event berikutnya*` : ''}${rinci}`;
}

export async function perintahGajian(ctx, pesan, event, { isOwner }) {
  if (!isOwner) return balas('🔒 Daftar gaji hanya untuk owner.');
  if (!event) return balas('⚠️ Event tidak ditemukan. Di chat pribadi tulis kodenya, contoh: *#gajian SMR26-11*');
  const { r, ev, orang, atur } = await rincianGajian(ctx, event);
  if (!ikutGajian(ev, atur)) {
    return balas(`✅ Gaji event ${ev.kode} (${ev.mulai}) *sudah dibayar* di luar bot. Penggajian lewat bot mulai event tanggal ${gajiMulai(atur)}.`);
  }
  const tetap = orang.filter((o) => o.peran === PERAN.TETAP);
  const harian = orang.filter((o) => o.peran !== PERAN.TETAP);
  const omzet = r.omzetBersih;
  const batas = ATURAN.bonusTetap.batasOmzet;
  const baris = [
    `💰 *Gajian ${ev.kode}* (${ev.kota}, ${ev.mulai} s/d ${ev.selesai})`,
    `Omzet kotor: ${rupiah(omzet)} ${omzet > batas ? '✅ di atas 100 jt (ada bonus senior)' : '— belum di atas 100 jt (tanpa bonus senior)'}`,
    '',
    `*Karyawan tetap* (ditransfer owner)`,
  ];
  let totalTetap = 0;
  let adaBelumDinilai = false;
  for (const o of tetap) {
    const bonusTeks = !o.bonus ? 'bonus Rp 0'
      : o.skor === null ? `bonus ${rupiah(o.bonus)} × KPI _(belum dinilai)_`
        : `bonus ${rupiah(o.bonus)} × KPI ${Math.round(o.skor)}% = ${rupiah(o.bonusDiterima)}`;
    if (o.bonus && o.skor === null) adaBelumDinilai = true;
    totalTetap += o.transfer;
    baris.push(`• *${o.nama}*: gaji pokok ${rupiah(o.upah)} + ${bonusTeks}${o.kerajinan ? ` + 🎁 bonus kerajinan absensi ${rupiah(o.kerajinan)}` : ''} → *${rupiah(o.transfer)}*${teksPotong(o)}${o.rekening ? `\n   🏦 ${o.rekening}` : '\n   🏦 _rekening belum ada_'}`);
  }
  if (!tetap.length) baris.push('_(tidak ada karyawan tetap)_');
  baris.push(`*Total karyawan tetap: ${rupiah(totalTetap)}*`);
  if (harian.length) {
    baris.push('', '*DW & kasir* (upah harian, biasanya dibayar PIC di lokasi)');
    for (const o of harian) baris.push(`• ${o.nama} (${o.peran}): ${o.hari} hari → ${rupiah(o.upah + o.bonus)}${o.bonus ? ` (termasuk bonus ${rupiah(o.bonus)})` : ''}${o.kerajinan ? ` + 🎁 bonus kerajinan absensi ${rupiah(o.kerajinan)}` : ''}${o.transfer !== o.upah + o.bonus ? ` → *${rupiah(o.transfer)}*` : ''}${teksPotong(o)}`);
  }
  const dwCatatan = r.barisTim.find((o) => o.catatanGaji);
  if (dwCatatan) baris.push('', `*DW & kasir* sesuai catatan gaji: ${rupiah(dwCatatan.upah)}`);
  if (r.setoranPic?.length) baris.push('', `*PIC*: ${r.setoranPic.map((p) => `${p.nama} ${rupiah(p.total)} (fee + uang terpakai, lihat *#setor*)`).join(', ')}`);
  if (r.bonusKerajinan?.orang?.length) baris.push('', `🎁 *Bonus kerajinan absensi* ${rupiah(r.bonusKerajinan.nominal)}/orang (tidak pernah telat & tidak bolos): ${r.bonusKerajinan.orang.join(', ')}. Dibayar bersih langsung di gaji (tidak terpotong denda).`);
  baris.push('_Reward penilaian bulanan (skor KPI bulan ≥ batas) dibayar terpisah: lihat *#kpi*._');
  baris.push('', adaBelumDinilai
    ? '_Bonus baru final setelah PIC menilai KPI (*#nilai*). Sehari setelah event selesai bot meminta penilaian otomatis._'
    : '_Bonus = bonus omzet × skor KPI. Gaji pokok 2,5 jt dibagi jumlah event yang dijaga dalam sebulan._');
  baris.push('_Semua denda (telat absen, selisih stok, ganti rugi bahan rusak) dipotong dari gaji pokok, bukan bonus. Kalau melebihi gaji pokok, sisanya dibawa ke event berikutnya._');
  return balas(baris.join('\n'));
}
