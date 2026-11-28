// Slip gaji bulanan per karyawan tetap (seperti invoice): penghasilan event, gaji pokok, potongan beserta alasannya, semua bonus,
// total diterima, rekening, dan penilaian KPI (skor bulan + rincian per event). Dikirim otomatis tanggal 3 jam 08.00 ke chat pribadi
// tiap karyawan yang nomornya dikenal; owner mendapat laporan terkirim. Pengaturan "slip_gaji_otomatis" = tidak -> hanya manual.
// Perintah owner: #slip [Nama] [2026-11] (pratinjau) · #slip kirim [2026-11] (kirim sekarang ke semua).
import { bacaData } from './main.js';
import { hitungEvent } from './laporan.js';
import { ikutGajian } from './gajian.js';
import { bahanKpi, rekapBulanKPI, skorEventAtauArsip } from './kpi.js';
import { gajiBulanan } from './gajiBulanan.js';
import { teksPotongan } from './potongan.js';
import { namaBulan, rupiah, tanggalLokal, bulanDominan } from './util.js';

const sama = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
const nomor62 = (n) => String(n || '').replace(/\D/g, '').replace(/^0/, '62');
const f = (n) => (n === null || n === undefined ? '-' : String(Math.round(n * 10) / 10).replace('.', ','));
const BULAN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const tgl = (t) => `${Number(String(t).slice(8, 10))} ${BULAN[Number(String(t).slice(5, 7)) - 1]}`;

export function teksSlip({ g, kpi, skorEvent, rekening, bulan }) {
  const [th, bl] = bulan.split('-').map(Number);
  const berikut = bl === 12 ? `${th + 1}-01` : `${th}-${String(bl + 1).padStart(2, '0')}`;
  const b = [`🧾 *SLIP GAJI ${namaBulan(bulan).toUpperCase()}*`, '*Cheesy Pen Shells*', `Kepada: *${g.nama}* (Karyawan Tetap)`, `Dibayar: 3 ${namaBulan(berikut)}`, '', '*EVENT & PENGHASILAN*'];
  for (const e of g.events) b.push(`• ${e.kota || e.kode} (${e.kode})${e.mulai ? ` ${tgl(e.mulai)}–${tgl(e.selesai)}` : ''}: ${e.hari} hari × ${rupiah(e.upahHari)} (${e.senior} senior)`);
  b.push(`Total ${g.hari} hari kerja → penghasilan event *${rupiah(g.penghasilan)}*`, '', '*GAJI*', `Gaji pokok: ${rupiah(g.pokok)}`);
  if (g.potongan) {
    b.push(`Potongan: −${rupiah(g.potongan)}`);
    for (const s of skorEvent) for (const p of s.potongan || []) if (p.nominal) b.push(`   • ${teksPotongan(p, { rupiah })}`);
    b.push(`Gaji pokok diterima: ${rupiah(g.pokokDibayar)}`);
  }
  if (g.surplus) b.push(`🟢 Bonus bulanan (event banyak): ${rupiah(g.surplus)}`, `   _${g.catatan[0]}_`);
  else if (g.defisit) b.push(`_Event bulan ini sedikit; gaji pokok tetap dibayar penuh._`);
  if (g.bonusEvent) b.push(`+ Bonus event (omzet): ${rupiah(g.bonusEvent)}`);
  if (g.kerajinan) b.push(`+ 🎁 Bonus kerajinan absensi: ${rupiah(g.kerajinan)} _(tidak pernah telat & tidak bolos)_`);
  if (g.reward) b.push(`+ 🏅 Bonus kinerja bagus: ${rupiah(g.reward)} _(skor ${f(kpi?.skor)} ≥ ${kpi?.rewardBatas})_`);
  b.push('', `*TOTAL DITERIMA: ${rupiah(g.total)}*`);
  if (rekening) b.push(`🏦 ${rekening}`);
  b.push('', '*PENILAIAN KPI*');
  if (kpi && kpi.skor !== null) b.push(`Skor bulan ini: *${f(kpi.skor)} / 100*${kpi.peringkat ? ` (peringkat ${kpi.peringkat})` : ''}`);
  else b.push('Skor bulan ini belum bisa dihitung (belum semua penilaian masuk).');
  for (const s of skorEvent) {
    b.push(`• ${s.kode}: ${f(s.total)}/100 — absen ${f(s.absen)}/20 · kinerja ${f(s.kinerja)}/40 · sikap ${f(s.attitude)}/20 · pengembangan ${f(s.karir)}/20${s.laporanMinus ? ` · laporan terlewat −${s.laporanMinus}` : ''}${s.potongNilai ? ` · nilai turun −${s.potongNilai} (komplain)` : ''}`);
  }
  b.push('', 'Terima kasih atas kerja kerasnya! Kalau ada yang kurang jelas, tanya langsung ke owner.');
  return b.join('\n');
}

// Kumpulkan data slip semua karyawan tetap untuk satu bulan.
export async function kumpulSlip(ctx, bulan) {
  const data = await bacaData(ctx.store);
  const hasil = data.events.filter((e) => ikutGajian(e, data.atur)).map((e) => hitungEvent(e, data));
  const bahan = await bahanKpi(ctx.store);
  const baris = gajiBulanan(hasil, bahan, data.atur).filter((g) => g.bulan === bulan);
  const kpi = rekapBulanKPI(hasil, { ...bahan, poin: (await ctx.store.all('Poin KPI').catch(() => [])) });
  const kary = data.karyawan || [];
  return baris.map((g) => {
    const k = kary.find((x) => sama(x.nama, g.nama));
    const rekening = k?.no_rekening ? `${k.bank} ${k.no_rekening}${k.atas_nama ? ` a.n. ${k.atas_nama}` : ''}` : '';
    const skorEvent = hasil.filter((r) => bulanDominan(r.event.mulai, r.event.selesai) === bulan)
      .flatMap((r) => skorEventAtauArsip(r, bahan).filter((s) => sama(s.nama, g.nama)));
    return { g, nomor: nomor62(k?.nomor_wa), teks: teksSlip({ g, kpi: kpi.find((x) => x.bulan === bulan && sama(x.nama, g.nama)), skorEvent, rekening, bulan }) };
  });
}

const bulanLalu = (hariIni) => { const [th, bl] = hariIni.split('-').map(Number); return bl === 1 ? `${th - 1}-12` : `${th}-${String(bl - 1).padStart(2, '0')}`; };

// Tanggal 3 jam 08.00 (WIB): slip ke tiap karyawan + laporan terkirim ke owner. Sekali per bulan.
export async function tugasSlipGaji(ctx, sekarang = new Date()) {
  const keluar = [];
  if (!ctx.sesi) return keluar;
  const hariIni = tanggalLokal(sekarang);
  const jam = Number(sekarang.toLocaleString('en-GB', { timeZone: 'Asia/Jakarta', hour: '2-digit', hour12: false }).slice(0, 2));
  if (Number(hariIni.slice(8)) !== 3 || jam < 8) return keluar;
  const bulan = bulanLalu(hariIni);
  const kunci = `slipgaji:${bulan}`;
  if (ctx.sesi.get(kunci)) return keluar;
  const atur = Object.fromEntries((await ctx.store.all('Pengaturan')).map((r) => [r.kunci, r.nilai]));
  if (/^(tidak|no|off|mati)$/i.test(String(atur.slip_gaji_otomatis || ''))) return keluar;
  ctx.sesi.set(kunci, { kirim: true });
  let slip;
  try { slip = await kumpulSlip(ctx, bulan); } catch { ctx.sesi.hapus(kunci); return keluar; }
  if (!slip.length) return keluar;
  const terkirim = []; const tanpaNomor = [];
  for (const s of slip) {
    if (s.nomor) { keluar.push({ nomor: s.nomor, text: s.teks }); terkirim.push(s.g.nama); } else tanpaNomor.push(s.g.nama);
  }
  for (const o of ctx.ownerIds || []) {
    keluar.push({ nomor: o, text: `📨 Slip gaji ${namaBulan(bulan)} terkirim ke: ${terkirim.join(', ') || '(tidak ada)'}.${tanpaNomor.length ? `\n⚠️ Belum ada nomor WhatsApp: ${tanpaNomor.join(', ')} (lihat dengan *#slip Nama*, lalu teruskan manual).` : ''}\n_Lihat slip siapa pun: *#slip Nama*._` });
  }
  return keluar;
}

// #slip [Nama] [2026-11]  |  #slip kirim [2026-11]  (owner)
export async function perintahSlip(ctx, pesan, argumen, { isOwner }) {
  if (!isOwner) return [{ text: '🔒 Slip gaji hanya untuk owner.' }];
  const kata = argumen.map(String);
  const bulan = kata.find((a) => /^\d{4}-\d{2}$/.test(a)) || bulanLalu(tanggalLokal(pesan.waktu));
  const kirim = kata.some((a) => /^(kirim|send)$/i.test(a));
  const nama = kata.filter((a) => !/^\d{4}-\d{2}$/.test(a) && !/^(kirim|send)$/i.test(a)).join(' ');
  const slip = await kumpulSlip(ctx, bulan);
  if (!slip.length) return [{ text: `Belum ada data gaji ${namaBulan(bulan)}.` }];
  if (kirim) {
    const keluar = []; const tanpa = [];
    for (const s of slip) { if (s.nomor) keluar.push({ nomor: s.nomor, text: s.teks }); else tanpa.push(s.g.nama); }
    keluar.push({ text: `📨 Slip gaji ${namaBulan(bulan)} dikirim ke ${slip.length - tanpa.length} orang${tanpa.length ? `. Belum ada nomor: ${tanpa.join(', ')}` : ''}.` });
    return keluar;
  }
  const pilih = nama ? slip.filter((s) => sama(s.g.nama, nama) || String(s.g.nama).toLowerCase().startsWith(nama.toLowerCase())) : slip;
  if (!pilih.length) return [{ text: `Tidak ada slip untuk "${nama}" di ${namaBulan(bulan)}.` }];
  return pilih.map((s) => ({ text: s.teks }));
}
