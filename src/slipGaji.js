// Slip gaji bulanan per karyawan tetap (seperti invoice): penghasilan event, gaji pokok, potongan beserta alasannya, semua bonus,
// total diterima, rekening, dan penilaian KPI (skor bulan + rincian per event). Dikirim otomatis tanggal 3 jam 08.00 HANYA ke owner
// (satu pesan per orang); owner mengecek lalu meneruskan sendiri ke karyawan. Pengaturan "slip_gaji_otomatis" = tidak -> hanya manual.
// Perintah owner: #slip [Nama] [2026-11].
import { bacaData } from './main.js';
import { hitungEvent } from './laporan.js';
import { ikutGajian } from './gajian.js';
import { bahanKpi, rekapBulanKPI, skorEventAtauArsip } from './kpi.js';
import { gajiBulanan } from './gajiBulanan.js';
import { teksPotongan } from './potongan.js';
import { namaBulan, rupiah, tanggalLokal, bulanDominan } from './util.js';
import { buatXlsx } from './xlsx.js';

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


// ---------- Slip dalam bentuk Excel (.xlsx): tabel harian + KPI + gaji + potongan ----------
const jamDari = (j) => String(j || '').replace('.', ':').slice(0, 5);

export function buatSlipExcel({ g, kpi, skorEvent, rekening, bulan, harian = [] }) {
  const [th, bl] = bulan.split('-').map(Number);
  const berikut = bl === 12 ? `${th + 1}-01` : `${th}-${String(bl + 1).padStart(2, '0')}`;
  const H = (v) => ({ v, s: 'kepala' });
  const T = (v) => ({ v, s: 'tebal' });
  const R = (v) => ({ v, s: 'rupiah' });
  const RT = (v) => ({ v, s: 'rupiahTebal' });
  const baris = [];
  baris.push([{ v: `SLIP GAJI — ${g.nama}`, s: 'judul' }]);
  baris.push([`${namaBulan(bulan)} · Karyawan Tetap · Cheesy Pen Shells · dibayar 3 ${namaBulan(berikut)}`]);
  baris.push([]);
  baris.push([T('A. RINCIAN HARIAN')]);
  baris.push([H('Tanggal'), H('Ikut Event'), H('Lokasi'), H('Estimasi Gaji Pokok per Hari'), H('Absensi'), H('Telat (menit)'), H('Uang Absensi (Denda Telat)'), H('Nilai Harian PIC (Kinerja)'), H('Catatan')]);
  for (const h of harian) baris.push([h.tanggalTeks, h.kode, h.kota, R(h.upahHari), h.absensi, h.telat === '' ? '' : { v: h.telat, s: 'angka' }, h.denda ? R(-h.denda) : R(0), h.nilai === '' ? '' : { v: h.nilai, s: 'angka' }, h.catatan]);
  baris.push([T('TOTAL'), '', '', RT(g.penghasilan), `${g.hari} hari kerja`, '', RT(-harian.reduce((t, h) => t + (h.denda || 0), 0)), '', '']);
  baris.push([]);
  baris.push([T('B. PENILAIAN KPI PER EVENT')]);
  baris.push([H('Event'), H('Absen (maks 20)'), H('Kinerja (maks 40)'), H('Sikap (maks 20)'), H('Pengembangan (maks 20)'), H('Laporan Terlewat (−)'), H('Nilai Turun Komplain (−)'), H('TOTAL KPI (%)'), H('Klaim Bonus Event (% dari maksimal)')]);
  for (const s of skorEvent) baris.push([s.kode, { v: s.absen ?? '', s: 'angka' }, { v: s.kinerja ?? '', s: 'angka' }, { v: s.attitude ?? '', s: 'angka' }, { v: s.karir ?? '', s: 'angka' }, s.laporanMinus ? { v: -s.laporanMinus, s: 'angka' } : '', s.potongNilai ? { v: -s.potongNilai, s: 'angka' } : '', s.total === null ? 'belum dinilai' : { v: Math.round(s.total * 10) / 10, s: 'persen' }, s.total === null ? '' : { v: Math.round(s.total * 10) / 10, s: 'persen' }]);
  if (kpi && kpi.skor !== null) baris.push([T('Skor KPI bulan ini'), '', '', '', '', '', '', { v: Math.round(kpi.skor * 10) / 10, s: 'persen' }, kpi.peringkat ? `peringkat ${kpi.peringkat}` : '']);
  baris.push([]);
  baris.push([T('C. GAJI')]);
  const bersih = !g.potongan;
  const subsidi = g.defisit ? { v: `🔴 Subsidi perusahaan ${rupiah(g.defisit)} (event sedikit, gaji pokok tetap penuh)`, s: 'merah' } : g.surplus ? { v: `🟢 Surplus ${rupiah(g.surplus)} → bonus bulanan`, s: 'hijau' } : 'Pas dengan gaji pokok';
  baris.push([T('Penghasilan event (hari kerja × upah per hari)'), RT(g.penghasilan)]);
  baris.push([T('Gaji pokok bulanan'), RT(g.pokok)]);
  baris.push([T('Potongan (uang absensi / denda)'), RT(-g.potongan), bersih ? { v: '✅ Bersih (tanpa potongan)', s: 'hijau' } : { v: '⚠️ Ada potongan', s: 'merah' }]);
  baris.push([T('Gaji pokok sebenarnya diterima'), RT(g.pokokDibayar)]);
  baris.push([T('Subsidi / surplus'), subsidi]);
  baris.push([T('Bonus bulanan (surplus event banyak)'), RT(g.surplus)]);
  baris.push([T('Bonus event (omzet) × klaim KPI'), RT(g.bonusEvent), g.bonusEvent ? `klaim ${Math.round(skorEvent.reduce((t, s) => t + (s.total || 0), 0) / Math.max(1, skorEvent.filter((s) => s.total !== null).length))}% dari bonus maksimal` : 'omzet belum melewati batas / belum dinilai']);
  baris.push([T('Bonus kerajinan absensi (uang absensi)'), RT(g.kerajinan), g.kerajinan ? { v: '✅ Dapat (tidak pernah telat & tidak bolos)', s: 'hijau' } : { v: 'Tidak dapat', s: 'kuning' }]);
  baris.push([T('Bonus kinerja bagus'), RT(g.reward), g.reward ? { v: `✅ Dapat (skor ${Math.round((kpi?.skor || 0) * 10) / 10} ≥ ${kpi?.rewardBatas})`, s: 'hijau' } : { v: 'Belum dapat', s: 'kuning' }]);
  baris.push([{ v: 'TOTAL DITERIMA', s: 'hijau' }, RT(g.total)]);
  if (rekening) baris.push([T('Rekening tujuan'), rekening]);
  baris.push([]);
  const pot = skorEvent.flatMap((s) => (s.potongan || []).map((p) => ({ ...p })));
  baris.push([T('D. RINCIAN POTONGAN & PENURUNAN NILAI')]);
  if (pot.length) {
    baris.push([H('Tanggal'), H('Tempat'), H('Bagian'), H('Jenis'), H('Potongan (Rp)'), H('Turun Nilai (poin)'), H('Alasan'), H('Diputuskan Oleh')]);
    for (const p of pot) baris.push([tglPendekSlip(p.tanggal), p.tempat, p.bagian, p.jenis, p.nominal ? R(-p.nominal) : '', p.poin ? { v: -p.poin, s: 'angka' } : '', p.alasan, p.oleh]);
  } else baris.push(['Tidak ada potongan bulan ini. Terima kasih! 🙏']);
  baris.push([]);
  baris.push([{ v: 'Catatan gaji: ' + g.catatan.join(' | '), s: 'catatan' }]);
  return buatXlsx([{ nama: `Slip ${g.nama}`.slice(0, 31), baris, lebar: [34, 18, 16, 22, 20, 16, 26, 26, 40] }]);
}
const tglPendekSlip = (t) => `${Number(String(t).slice(8, 10))} ${BULAN[Number(String(t).slice(5, 7)) - 1]}`;

// Baris harian untuk satu orang: tanggal jualan di event bulan itu (dalam rentang kerja orang itu) + absensi & nilai harian.
function barisHarianOrang(hasilBulan, bahan, g) {
  const baris = [];
  for (const r of hasilBulan) {
    const e = g.events.find((x) => x.kode === r.event.kode);
    if (!e) continue;
    const t = (bahan.tim || []).find((o) => o.kode_event === r.event.kode && sama(o.nama, g.nama));
    const mulai = t?.mulai || r.event.mulai; const selesai = t?.selesai || r.event.selesai;
    for (const h of r.hari.filter((x) => x.tanggal >= mulai && x.tanggal <= selesai)) {
      const a = (bahan.absensi || []).find((x) => x.kode_event === r.event.kode && sama(x.nama, g.nama) && String(x.tanggal) === h.tanggal && String(x.status || 'OK').toUpperCase() !== 'DITOLAK');
      const n = (bahan.harian || []).filter((x) => x.kode_event === r.event.kode && sama(x.nama, g.nama) && String(x.tanggal) === h.tanggal && String(x.status || 'OK').toUpperCase() !== 'BATAL').pop();
      const telat = a ? Number(a.telat_menit) || 0 : '';
      baris.push({
        tanggal: h.tanggal, tanggalTeks: tglPendekSlip(h.tanggal), kode: r.event.kode, kota: r.event.kota || '', upahHari: e.upahHari,
        absensi: a ? (telat > 0 ? `Hadir (telat, jam ${jamDari(a.jam)})` : `Hadir tepat waktu${a.jam ? ` (jam ${jamDari(a.jam)})` : ''}`) : '—',
        telat, denda: a && telat > 0 ? Number(a.denda) || 0 : 0, nilai: n ? Number(n.poin) || '' : '', catatan: n?.catatan || '',
      });
    }
  }
  return baris.sort((x, y) => x.tanggal.localeCompare(y.tanggal));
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
    const kpiOrang = kpi.find((x) => x.bulan === bulan && sama(x.nama, g.nama));
    const hasilBulan = hasil.filter((r) => bulanDominan(r.event.mulai, r.event.selesai) === bulan);
    const harian = barisHarianOrang(hasilBulan, { ...bahan, tim: data.tim }, g);
    return {
      g, nomor: nomor62(k?.nomor_wa), teks: teksSlip({ g, kpi: kpiOrang, skorEvent, rekening, bulan }),
      excel: buatSlipExcel({ g, kpi: kpiOrang, skorEvent, rekening, bulan, harian }), namaFile: `Slip Gaji ${g.nama} ${namaBulan(bulan)}.xlsx`,
    };
  });
}

const captionSlip = (s, bulan) => `🧾 Slip gaji ${namaBulan(bulan)} — *${s.g.nama}*\nTotal diterima: *${rupiah(s.g.total)}*${s.g.potongan ? ` (potongan ${rupiah(s.g.potongan)})` : ' (bersih, tanpa potongan)'}\n_File Excel terlampir. Teruskan ke ${s.g.nama} setelah dicek._`;
const bulanLalu = (hariIni) => { const [th, bl] = hariIni.split('-').map(Number); return bl === 1 ? `${th - 1}-12` : `${th}-${String(bl - 1).padStart(2, '0')}`; };

// Tanggal 3 jam 08.00 (WIB): SEMUA slip dikirim ke OWNER saja (satu pesan per orang, siap diteruskan); owner mengecek satu per satu
// lalu meneruskan sendiri ke tiap karyawan. Bot tidak pernah mengirim slip langsung ke karyawan. Sekali per bulan.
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
  for (const o of ctx.ownerIds || []) {
    keluar.push({ nomor: o, text: `🧾 *Slip gaji ${namaBulan(bulan)}* — ${slip.length} file Excel, satu per karyawan, di bawah ini. Cek satu per satu, lalu teruskan sendiri ke masing-masing karyawan. (Bot tidak mengirim ke karyawan.)` });
    for (const s of slip) keluar.push({ nomor: o, text: captionSlip(s, bulan), dokumen: { buffer: s.excel, namaFile: s.namaFile } });
  }
  return keluar;
}

// #slip [Nama] [2026-11]  (owner): tampilkan slip (semua atau satu orang) di chat ini, satu pesan per orang.
export async function perintahSlip(ctx, pesan, argumen, { isOwner }) {
  if (!isOwner) return [{ text: '🔒 Slip gaji hanya untuk owner.' }];
  const kata = argumen.map(String);
  const bulan = kata.find((a) => /^\d{4}-\d{2}$/.test(a)) || bulanLalu(tanggalLokal(pesan.waktu));
  const nama = kata.filter((a) => !/^\d{4}-\d{2}$/.test(a) && !/^(kirim|send)$/i.test(a)).join(' ');
  const slip = await kumpulSlip(ctx, bulan);
  if (!slip.length) return [{ text: `Belum ada data gaji ${namaBulan(bulan)}.` }];
  const pilih = nama ? slip.filter((s) => sama(s.g.nama, nama) || String(s.g.nama).toLowerCase().startsWith(nama.toLowerCase())) : slip;
  if (!pilih.length) return [{ text: `Tidak ada slip untuk "${nama}" di ${namaBulan(bulan)}.` }];
  const awal = kata.some((a) => /^(kirim|send)$/i.test(a)) ? [{ text: 'ℹ️ Bot tidak mengirim slip ke karyawan. Ini slipnya untuk Anda cek, lalu teruskan sendiri.' }] : [];
  return [...awal, ...pilih.map((s) => ({ text: captionSlip(s, bulan), dokumen: { buffer: s.excel, namaFile: s.namaFile } }))];
}
