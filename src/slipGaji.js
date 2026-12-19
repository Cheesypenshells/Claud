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
import { readFileSync } from 'node:fs';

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

// Logo Cheesy Pen Shells (docs/img/logo.png); kalau berkas tidak ada, slip tetap dibuat tanpa logo.
let logoCache;
function logo() {
  if (logoCache === undefined) {
    try { logoCache = readFileSync(new URL('../docs/img/logo.png', import.meta.url)); } catch { logoCache = null; }
  }
  return logoCache;
}

export function buatSlipExcel({ g, kpi, skorEvent, rekening, rek = null, bulan, harian = [] }) {
  const [th, bl] = bulan.split('-').map(Number);
  const berikut = bl === 12 ? `${th + 1}-01` : `${th}-${String(bl + 1).padStart(2, '0')}`;
  const N = 9; // jumlah kolom
  const baris = []; const gabung = []; const tinggi = {};
  const kosong = (n) => Array(Math.max(0, n)).fill(null);
  // Satu baris lebar penuh (digabung): judul bagian / keterangan.
  const penuh = (isi, gaya, tgi) => {
    const i = baris.length;
    baris.push([{ v: isi, s: gaya }, ...Array(N - 1).fill({ v: '', s: gaya })]);
    gabung.push(`A${i + 1}:${String.fromCharCode(64 + N)}${i + 1}`);
    if (tgi) tinggi[i] = tgi;
  };
  const pita = (i) => (i % 2 ? 'Pita' : '');
  const kepala = (warna, ...isi) => baris.push(isi.map((v) => ({ v, s: `kepala_${warna}` })));
  const bersih = !g.potongan;
  const klaimRata = (() => { const d = skorEvent.filter((s) => s.total !== null); return d.length ? Math.round((d.reduce((t, s) => t + s.total, 0) / d.length) * 10) / 10 : null; })();

  // Judul & identitas
  // Kolom A diisi logo; judul di B:I.
  const judulBaris = (isi, gaya, tgi) => { const i = baris.length; baris.push([null, { v: isi, s: gaya }, ...Array(N - 2).fill({ v: '', s: gaya })]); gabung.push(`B${i + 1}:${String.fromCharCode(64 + N)}${i + 1}`); if (tgi) tinggi[i] = tgi; };
  judulBaris(`SLIP GAJI KARYAWAN — ${g.nama}`, 'judul', 46);
  judulBaris(`Cheesy Pen Shells · ${namaBulan(bulan)} · dibayar 3 ${namaBulan(berikut)}`, 'sub', 24);
  baris.push([]);
  baris.push([{ v: 'Nama', s: 'label' }, { v: g.nama, s: 'tebal' }, { v: '', s: 'tebal' }, { v: 'Jabatan', s: 'label' }, { v: 'Karyawan Tetap', s: 'sel' }, { v: 'Periode', s: 'label' }, { v: namaBulan(bulan), s: 'sel' }, { v: '', s: 'sel' }, { v: '', s: 'sel' }]);
  gabung.push(`B${baris.length}:C${baris.length}`, `G${baris.length}:I${baris.length}`);
  baris.push([]);
  // Kartu TOTAL (besar) di atas
  const iTot = baris.length;
  baris.push([{ v: 'TOTAL GAJI YANG DITERIMA', s: 'totalLabel' }, ...Array(4).fill({ v: '', s: 'totalLabel' }), { v: g.total, s: 'totalRp' }, ...Array(3).fill({ v: '', s: 'totalRp' })]);
  gabung.push(`A${iTot + 1}:E${iTot + 1}`, `F${iTot + 1}:I${iTot + 1}`); tinggi[iTot] = 32;
  baris.push([{ v: bersih ? '✅ Bersih (tanpa potongan)' : `⚠️ Ada potongan ${rupiah(g.potongan)}`, s: bersih ? 'hijau' : 'merah' }, ...Array(2).fill({ v: '', s: bersih ? 'hijau' : 'merah' }),
    { v: g.defisit ? `🔴 Subsidi perusahaan ${rupiah(g.defisit)}` : g.surplus ? `🟢 Surplus ${rupiah(g.surplus)}` : 'Pas dengan gaji pokok', s: g.defisit ? 'merah' : g.surplus ? 'hijau' : 'kuning' }, ...Array(2).fill({ v: '', s: g.defisit ? 'merah' : g.surplus ? 'hijau' : 'kuning' }),
    { v: g.kerajinan ? '🎁 Bonus kerajinan: Dapat' : 'Bonus kerajinan: Tidak', s: g.kerajinan ? 'hijau' : 'kuning' }, ...Array(2).fill({ v: '', s: g.kerajinan ? 'hijau' : 'kuning' })]);
  gabung.push(`A${baris.length}:C${baris.length}`, `D${baris.length}:F${baris.length}`, `G${baris.length}:I${baris.length}`);
  baris.push([]);

  // Transfer ke rekening (rekening tujuan dari data karyawan)
  penuh('TRANSFER KE REKENING', 'bar_biru', 22);
  kepala('biru', 'Bank / E-wallet', 'Nomor Rekening', '', 'Atas Nama', '', 'Jumlah Ditransfer', '', 'Catatan', '');
  const iRek = baris.length - 1;
  gabung.push(`B${iRek + 1}:C${iRek + 1}`, `D${iRek + 1}:E${iRek + 1}`, `F${iRek + 1}:G${iRek + 1}`, `H${iRek + 1}:I${iRek + 1}`);
  const adaRek = Boolean(rek?.nomor);
  const sRek = adaRek ? 'tebal' : 'merah';
  baris.push([{ v: adaRek ? rek.bank || '-' : '(belum ada)', s: sRek }, { v: adaRek ? String(rek.nomor) : '(belum ada)', s: sRek }, { v: '', s: sRek }, { v: adaRek ? (rek.atasNama || g.nama) : '', s: sRek }, { v: '', s: sRek },
    { v: g.total, s: 'totalRp' }, { v: '', s: 'totalRp' }, { v: adaRek ? 'Dipakai untuk transfer gaji. Kalau rekening berubah, kirim nomor baru ke owner sebelum tanggal 3.' : '⚠️ Mohon kirim nomor rekening (bank, nomor, atas nama) ke owner sebelum tanggal 3.', s: adaRek ? 'sel' : 'merah' }, { v: '', s: adaRek ? 'sel' : 'merah' }]);
  gabung.push(`B${baris.length}:C${baris.length}`, `D${baris.length}:E${baris.length}`, `F${baris.length}:G${baris.length}`, `H${baris.length}:I${baris.length}`);
  tinggi[baris.length - 1] = 36;
  baris.push([]);

  // A. Rincian harian
  penuh('A. RINCIAN HARIAN', 'bar_oranye', 22);
  kepala('oranye', 'Tanggal', 'Ikut Event', 'Lokasi', 'Estimasi Gaji Pokok per Hari', 'Absensi', 'Telat (menit)', 'Uang Absensi (Denda Telat)', 'Nilai Harian PIC (Kinerja)', 'Catatan PIC');
  tinggi[baris.length - 1] = 34;
  harian.forEach((h, i) => baris.push([{ v: h.tanggalTeks, s: `selTengah${pita(i)}` }, { v: h.kode, s: `selTengah${pita(i)}` }, { v: h.kota, s: `selTengah${pita(i)}` }, { v: h.upahHari, s: `rupiah${pita(i)}` },
    { v: h.absensi, s: `sel${pita(i)}` }, { v: h.telat === '' ? '' : h.telat, s: `bulat${pita(i)}` }, { v: h.denda ? -h.denda : 0, s: `rupiah${pita(i)}` }, { v: h.nilai === '' ? '' : h.nilai, s: `bulat${pita(i)}` }, { v: h.catatan, s: `sel${pita(i)}` }]));
  baris.push([{ v: 'TOTAL', s: 'label' }, { v: `${g.hari} hari kerja`, s: 'label' }, { v: '', s: 'label' }, { v: g.penghasilan, s: 'rupiahTebal' }, { v: '', s: 'label' }, { v: '', s: 'label' },
    { v: -harian.reduce((t, h) => t + (h.denda || 0), 0), s: 'rupiahTebal' }, { v: '', s: 'label' }, { v: '', s: 'label' }]);
  baris.push([]);

  // B. KPI
  penuh('B. PENILAIAN KPI PER EVENT', 'bar_ungu', 22);
  kepala('ungu', 'Event', 'Absen (maks 20)', 'Kinerja (maks 40)', 'Sikap (maks 20)', 'Pengembangan (maks 20)', 'Laporan Terlewat (−)', 'Nilai Turun Komplain (−)', 'TOTAL KPI (%)', 'Klaim Bonus Event (% dari maksimal)');
  tinggi[baris.length - 1] = 34;
  skorEvent.forEach((s, i) => baris.push([{ v: s.kode, s: `selTengah${pita(i)}` }, { v: s.absen ?? '', s: `angka${pita(i)}` }, { v: s.kinerja ?? '', s: `angka${pita(i)}` }, { v: s.attitude ?? '', s: `angka${pita(i)}` }, { v: s.karir ?? '', s: `angka${pita(i)}` },
    { v: s.laporanMinus ? -s.laporanMinus : '', s: `angka${pita(i)}` }, { v: s.potongNilai ? -s.potongNilai : '', s: `angka${pita(i)}` },
    s.total === null ? { v: 'belum dinilai', s: 'kuning' } : { v: Math.round(s.total * 10) / 10, s: 'persen' }, s.total === null ? { v: '', s: 'kuning' } : { v: Math.round(s.total * 10) / 10, s: 'persen' }]));
  if (kpi && kpi.skor !== null) {
    baris.push([{ v: 'Skor KPI bulan ini', s: 'label' }, ...Array(6).fill({ v: '', s: 'label' }), { v: Math.round(kpi.skor * 10) / 10, s: 'persen' }, { v: kpi.peringkat ? `peringkat ${kpi.peringkat}` : '', s: 'label' }]);
    gabung.push(`A${baris.length}:G${baris.length}`);
  }
  baris.push([]);

  // C. Gaji
  penuh('C. PERHITUNGAN GAJI', 'bar_hijau', 22);
  kepala('hijau', 'Komponen', 'Jumlah', 'Keterangan', '', '', '', '', '', '');
  gabung.push(`C${baris.length}:I${baris.length}`);
  const gaji = (label, nilai, ket, gayaKet = 'sel', gayaNilai = 'rupiah') => {
    baris.push([{ v: label, s: 'label' }, { v: nilai, s: gayaNilai }, { v: ket, s: gayaKet }, ...Array(6).fill({ v: '', s: gayaKet })]);
    gabung.push(`C${baris.length}:I${baris.length}`);
  };
  gaji('Penghasilan event', g.penghasilan, `${g.hari} hari kerja × upah per hari (lihat tabel A)`);
  gaji('Gaji pokok bulanan', g.pokok, 'Pasti diterima; potongan dikurangkan dari gaji pokok');
  gaji('Potongan (uang absensi / denda)', -g.potongan, bersih ? '✅ Bersih, tidak ada potongan' : '⚠️ Ada potongan: rincian di tabel D', bersih ? 'hijau' : 'merah');
  gaji('Gaji pokok sebenarnya diterima', g.pokokDibayar, 'Gaji pokok setelah potongan', 'sel', 'rupiahTebal');
  gaji('Subsidi perusahaan', g.defisit, g.defisit ? '🔴 Event bulan ini sedikit: kekurangan dari gaji pokok ditanggung perusahaan' : 'Tidak ada subsidi', g.defisit ? 'merah' : 'sel');
  gaji('Bonus bulanan (surplus)', g.surplus, g.surplus ? '🟢 Penghasilan event melebihi gaji pokok (event banyak)' : 'Tidak ada surplus', g.surplus ? 'hijau' : 'sel');
  gaji('Bonus event (omzet × klaim KPI)', g.bonusEvent, g.bonusEvent ? `Klaim ${klaimRata === null ? '-' : klaimRata}% dari bonus maksimal` : 'Omzet belum melewati batas bonus, atau belum dinilai');
  gaji('Bonus kerajinan absensi (uang absensi)', g.kerajinan, g.kerajinan ? '✅ Dapat: tidak pernah telat dan tidak bolos' : 'Tidak dapat (ada telat atau bolos)', g.kerajinan ? 'hijau' : 'kuning');
  gaji('Bonus kinerja bagus', g.reward, g.reward ? `✅ Dapat: skor KPI ${Math.round((kpi?.skor || 0) * 10) / 10} ≥ ${kpi?.rewardBatas}` : 'Belum dapat', g.reward ? 'hijau' : 'kuning');
  const iAkhir = baris.length;
  baris.push([{ v: 'TOTAL GAJI YANG DITERIMA', s: 'totalLabel' }, ...Array(4).fill({ v: '', s: 'totalLabel' }), { v: g.total, s: 'totalRp' }, ...Array(3).fill({ v: '', s: 'totalRp' })]);
  gabung.push(`A${iAkhir + 1}:E${iAkhir + 1}`, `F${iAkhir + 1}:I${iAkhir + 1}`); tinggi[iAkhir] = 32;
  baris.push([]);

  // D. Potongan
  penuh('D. RINCIAN POTONGAN & PENURUNAN NILAI', 'bar_merah', 22);
  const pot = skorEvent.flatMap((s) => (s.potongan || []).map((p) => ({ ...p })));
  if (pot.length) {
    kepala('merah', 'Tanggal', 'Tempat', 'Bagian', 'Jenis', 'Potongan (Rp)', 'Turun Nilai (poin)', 'Alasan', '', 'Diputuskan Oleh');
    gabung.push(`G${baris.length}:H${baris.length}`);
    pot.forEach((p, i) => {
      baris.push([{ v: tglPendekSlip(p.tanggal), s: `selTengah${pita(i)}` }, { v: p.tempat, s: `selTengah${pita(i)}` }, { v: p.bagian, s: `selTengah${pita(i)}` }, { v: p.jenis, s: `sel${pita(i)}` },
        { v: p.nominal ? -p.nominal : '', s: `rupiah${pita(i)}` }, { v: p.poin ? -p.poin : '', s: `bulat${pita(i)}` }, { v: p.alasan, s: `sel${pita(i)}` }, { v: '', s: `sel${pita(i)}` }, { v: p.oleh, s: `sel${pita(i)}` }]);
      gabung.push(`G${baris.length}:H${baris.length}`);
    });
  } else penuh('Tidak ada potongan bulan ini. Terima kasih atas kerja kerasnya! 🙏', 'hijau');
  baris.push([]);
  penuh(`Catatan: ${g.catatan.join(' | ')}`, 'catatan', 44);
  penuh('Dibuat otomatis oleh bot Cheesy Pen Shells. Ada yang kurang jelas? Tanya langsung ke owner.', 'sub');
  const gambar = logo() ? { buffer: logo(), ext: 'png', kolom: 0, baris: 0, offsetX: 6, offsetY: 3, lebarPx: 84, tinggiPx: 83 } : null;
  return buatXlsx([{ nama: `Slip ${g.nama}`.slice(0, 31), baris, lebar: [34, 18, 16, 24, 34, 14, 22, 24, 42], gabung, tinggi, tanpaGaris: true, landscape: true, gambar }]);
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
    const rek = k?.no_rekening ? { bank: k.bank, nomor: k.no_rekening, atasNama: k.atas_nama } : null;
    const skorEvent = hasil.filter((r) => bulanDominan(r.event.mulai, r.event.selesai) === bulan)
      .flatMap((r) => skorEventAtauArsip(r, bahan).filter((s) => sama(s.nama, g.nama)));
    const kpiOrang = kpi.find((x) => x.bulan === bulan && sama(x.nama, g.nama));
    const hasilBulan = hasil.filter((r) => bulanDominan(r.event.mulai, r.event.selesai) === bulan);
    const harian = barisHarianOrang(hasilBulan, { ...bahan, tim: data.tim }, g);
    return {
      g, nomor: nomor62(k?.nomor_wa), teks: teksSlip({ g, kpi: kpiOrang, skorEvent, rekening, bulan }),
      excel: buatSlipExcel({ g, kpi: kpiOrang, skorEvent, rekening, rek, bulan, harian }), namaFile: `Slip Gaji ${g.nama} ${namaBulan(bulan)}.xlsx`,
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
