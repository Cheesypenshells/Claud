// Penilaian harian oleh PIC (chat pribadi; kalau nomor PIC belum dikenal: grup pengeluaran).
// Dikirim setiap hari event setelah ⏹ Tutup kasir (cadangan 23.30). Kemarin belum dinilai -> ditanya juga (kemarin dulu). Satu per satu per orang,
// pertanyaannya sesuai bagian tugas orang itu hari itu (tab Tugas Harian).
// Per orang SATU langkah: nilai 1–100 + catatan/alasan (rahasia), kategori ditentukan bot:
//   Buruk 1–24 · Cukup buruk 25–49 · Sudah cukup 50–74 · Baik sekali 75–100
// Catatan TIDAK dikirim ke karyawan: tersimpan di tab "Nilai Harian" dan tampil di tabel KPI (Nilai per Event & Catatan Penilaian)
// di samping nilainya sebagai alasan. Lainnya: "lewati" · "batal".
// Rata-rata nilai harian dipakai untuk nilai Kinerja KPI.

import { STATUS } from './schema.js';
import { waktuLokal, tambahHari, tanggalLokal } from './util.js';
import { tanggalClosing } from './stokHarian.js';
import { saatClosing } from './absensi.js';
import { tambahCatatan } from './catatanHarian.js';

const balas = (text) => [{ text }];
const sama = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
const nomor62 = (n) => String(n || '').replace(/\D/g, '').replace(/^0/, '62');
const BULAN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const tglPendek = (t) => `${Number(t.slice(8, 10))} ${BULAN[Number(t.slice(5, 7)) - 1]}`;

export const KATEGORI = [
  { nama: 'Buruk', min: 1, maks: 24, ikon: '❌' },
  { nama: 'Cukup buruk', min: 25, maks: 49, ikon: '⚠️' },
  { nama: 'Sudah cukup', min: 50, maks: 74, ikon: '👍' },
  { nama: 'Baik sekali', min: 75, maks: 100, ikon: '🌟' },
];
export const kategoriDari = (poin) => KATEGORI.find((k) => poin >= k.min && poin <= k.maks) || KATEGORI[0];

// Pertanyaan per bagian (sesuai tugas hariannya).
export const PERTANYAAN = {
  Kasir: ['Dekorasi depan rapi, kulkas menyala, cucian kemarin bersih?', 'Ramah & cepat melayani, struk difoto, pelanggan dipanggil tepat waktu?', 'Followers & omzet dilaporkan?'],
  Plating: ['Stok nampan cukup (minimal 7) sepanjang hari?', 'Display oyster fresh menarik & bersih?', 'Area kulkas, nampan bersih & kering, air buangan tertampung?'],
  Pemanggang: ['Area panggang & pajangan oyster rapi, pemanggang bersih?', 'Gas kaleng penuh & aman dari sumber panas?', 'Kualitas bakar (matang, keju meleleh) & atraksi tepok 3x?'],
  Getok: ['Es batu dipesan jam 09.30 & cooler box siap?', 'Getok cepat & cukup, supply ke plating lancar?', 'Area getok bersih, cangkang/sampah tertangani?'],
  Umum: ['Datang tepat waktu & menjalankan tugas?', 'Kerja sama & sikap ke pelanggan?', 'Kebersihan area kerjanya?'],
};

const kunci = (pesan) => `nilaiharian:${pesan.pribadi ? pesan.senderId : pesan.groupId}`;

function teksTanya(s) {
  const o = s.daftar[s.i];
  const bagian = o.bagian.length ? o.bagian : ['Umum'];
  const tanya = [...new Set(bagian.flatMap((b) => PERTANYAAN[b] || PERTANYAAN.Umum))];
  return [
    `📝 *Penilaian harian ${s.kode}* – ${tglPendek(s.tanggal)} (${s.i + 1}/${s.daftar.length})`,
    `*${o.nama}*${o.bagian.length ? ` – ${o.bagian.join(' + ')}` : ''}`,
    ...tanya.map((t) => `• ${t}`),
    '',
    `Kategori: ${KATEGORI.map((k) => `${k.nama} ${k.min}–${k.maks}`).join(' · ')}`,
    '',
    `Balas *nilai 1–100 + catatan*, contoh: *80 cepat & rapi* · *40 sering main hp*`,
    '_Catatan/alasan dicatat di tabel KPI, tidak dikirim ke karyawan · *lewati* · *batal*_',
  ].join('\n');
}
const teksTercatat = (o, j) => `${kategoriDari(j.poin).ikon} *${o.nama}*: ${j.poin} → *${kategoriDari(j.poin).nama}*${j.catatan ? ` – _${j.catatan}_` : ''}\n📊 Tercatat di tabel KPI (tidak dikirim ke karyawan).`;

// Baca jawaban "80 cepat & rapi" / "45" -> { poin, catatan }.
export function bacaJawaban(teks) {
  const m = String(teks || '').trim().match(/^(\d{1,3})(?![\d.,]*\s*(rb|ribu|k|jt|juta|pcs|pack)\b)\s*(?:poin)?\s*[,.-]?\s*(.*)$/is);
  if (!m) return null;
  const poin = Number(m[1]);
  if (poin < 1 || poin > 100) return { salah: 'Nilai 1–100, contoh: *80 cepat & rapi*' };
  return { poin, catatan: m[3].trim(), kategori: kategoriDari(poin).nama };
}

async function tujuanPic(ctx, event) {
  const [tim, karyawan, grup] = await Promise.all(['Tim Event', 'Karyawan', 'Grup'].map((t) => ctx.store.all(t)));
  const picTim = tim.filter((o) => o.kode_event === event.kode && o.peran === 'PIC' && o.status !== STATUS.BATAL);
  const pic = (picTim.find((o) => sama(o.nama, event.pic)) || picTim[0])?.nama || event.pic; // PIC yang tertulis di Event diutamakan
  const k = karyawan.find((x) => sama(x.nama, pic) && x.nomor_wa);
  if (k) return { nomor: nomor62(k.nomor_wa), pic };
  const g = grup.find((x) => x.kode_event === event.kode && x.jenis === 'pengeluaran');
  return g ? { groupId: g.group_id, pic } : null;
}

// Daftar orang yang dinilai hari itu: dari pembagian tugas (gabung bagian rangkap), cadangan: anggota tim.
async function daftarDinilai(ctx, event, tanggal) {
  const baca = async (t) => { try { return await ctx.store.all(t); } catch { return []; } };
  const [tugas, tim] = await Promise.all([baca('Tugas Harian'), baca('Tim Event')]);
  const hari = tugas.filter((r) => r.kode_event === event.kode && String(r.tanggal) === tanggal && r.status !== STATUS.BATAL);
  const nama = hari.length ? [...new Set(hari.map((r) => r.nama))]
    : tim.filter((o) => o.kode_event === event.kode && o.peran !== 'PIC' && o.status !== STATUS.BATAL && o.status !== 'BERHENTI').map((o) => o.nama);
  return nama.map((n) => ({ nama: n, bagian: hari.filter((r) => sama(r.nama, n)).map((r) => r.bagian) }));
}

// tanggal boleh satu tanggal atau beberapa (hari yang terlewat dulu, lalu hari ini): dinilai berurutan.
export async function mulaiNilaiHarian(ctx, event, tanggal, tujuan) {
  const semuaTgl = [tanggal].flat();
  const antri = [];
  for (const t of semuaTgl) { const d = await daftarDinilai(ctx, event, t); if (d.length) antri.push({ tanggal: t, daftar: d }); }
  if (!antri.length) return [];
  const [awal, ...sisa] = antri;
  const s = { kode: event.kode, tanggal: awal.tanggal, daftar: awal.daftar, i: 0, antri: sisa, waktu: Date.now() };
  ctx.sesi.set(tujuan.nomor ? `nilaiharian:${tujuan.nomor}` : `nilaiharian:${tujuan.groupId}`, s);
  const pembuka = antri.length > 1
    ? `Penilaian harian tim *${event.kode}* untuk *${antri.length} hari* (${antri.map((a) => tglPendek(a.tanggal)).join(' lalu ')}) karena kemarin belum dinilai (rahasia, untuk KPI). Mulai dari ${tglPendek(awal.tanggal)}.`
    : `Saatnya penilaian harian tim *${event.kode}* ${tglPendek(awal.tanggal)} (rahasia, untuk KPI).`;
  const teks = `Halo${tujuan.pic ? ` ${tujuan.pic}` : ''}! ${pembuka}\n\n${teksTanya(s)}`;
  return [tujuan.nomor ? { nomor: tujuan.nomor, text: teks } : { groupId: tujuan.groupId, text: teks }];
}

// Setelah kasir ditutup (cadangan 23.30 kalau kasir tidak dipakai) setiap hari event: kirim penilaian ke PIC, sekali per hari.
export async function tugasNilaiHarian(ctx, sekarang = new Date()) {
  const keluar = [];
  if (!ctx.sesi) return keluar;
  const baca = async (t) => { try { return await ctx.store.all(t); } catch { return []; } };
  const [events, sesiKasir, nilaiRows, pengaturan] = await Promise.all([baca('Event'), baca('Sesi Kasir'), baca('Nilai Harian'), baca('Pengaturan')]);
  // Otomatis hanya hari ini. Pengaturan "nilai_susulan_hari" (angka) = berapa hari ke belakang yang ikut ditanyakan otomatis
  // kalau terlewat (bawaan 0). Hari terlewat lainnya: #nilaiharian semua.
  const susulan = Math.max(0, Math.min(6, Number(pengaturan.find((p) => p.kunci === 'nilai_susulan_hari')?.nilai) || 0));
  const tanggal = tanggalClosing(sekarang);
  for (const e of events.filter((x) => x.mulai && x.mulai <= tanggal && (!x.selesai || tanggal <= x.selesai) && x.status !== 'BATAL')) {
    const tanda = `nilaiharian-kirim:${e.kode}:${tanggal}`;
    if (ctx.sesi.get(tanda)) continue;
    if (sekarang < saatClosing(e, tanggal, sesiKasir).saat) continue;
    const tujuan = await tujuanPic(ctx, e);
    if (!tujuan) continue;
    ctx.sesi.set(tanda, { kirim: true });
    // Hari-hari sebelumnya yang terlewat hanya ikut kalau Pengaturan nilai_susulan_hari > 0; selain itu hanya hari ini.
    const daftarTgl = hariBelumDinilai(e, tanggal, nilaiRows, susulan);
    for (const t of daftarTgl) ctx.sesi.set(`nilaiharian-kirim:${e.kode}:${t}`, { kirim: true });
    daftarTgl.push(tanggal);
    keluar.push(...(await mulaiNilaiHarian(ctx, e, daftarTgl, tujuan)));
    // Dikirim ke chat pribadi PIC: kabari juga di grup pengeluaran supaya kelihatan kalau pesan pribadinya tidak sampai.
    if (tujuan.nomor) {
      const g = (await baca('Grup')).find((x) => x.kode_event === e.kode && x.jenis === 'pengeluaran');
      if (g) keluar.push({ groupId: g.group_id, text: `📝 Penilaian harian ${e.kode} ${tanggal} sudah dikirim ke chat pribadi ${tujuan.pic || 'PIC'} (rahasia).\nBelum masuk? Buka chat pribadi ke bot, ketik *#nilaiharian* (atau *#nilaiharian semua* untuk hari yang terlewat).` });
    }
  }
  return keluar;
}

// Hari event (sebelum `sampai`) yang belum punya penilaian harian sama sekali, paling jauh 6 hari ke belakang.
export function hariBelumDinilai(event, sampai, nilaiRows, maksHari = 6) {
  const hasil = [];
  if (maksHari <= 0) return hasil;
  for (let t = tambahHari(sampai, -maksHari); t < sampai; t = tambahHari(t, 1)) {
    if (t < event.mulai || (event.selesai && t > event.selesai)) continue;
    if (!nilaiRows.some((r) => r.kode_event === event.kode && String(r.tanggal) === t && r.status !== STATUS.BATAL)) hasil.push(t);
  }
  return hasil;
}

// #nilaiharian (owner/PIC): mulai penilaian hari ini sekarang juga.
//   #nilaiharian kemarin · #nilaiharian 2 hari · #nilaiharian semua (semua hari yang belum dinilai, lalu hari ini)
export async function perintahNilaiHarian(ctx, pesan, event) {
  if (!event) return balas('⚠️ Sebutkan eventnya, contoh: *#nilaiharian SMR26-11*');
  const hariIni = tanggalClosing(pesan.waktu);
  let tanggal = /\bkemarin\b/i.test(pesan.text || '') ? tambahHari(hariIni, -1) : /\b(2\s*hari|dua\s*hari)\b/i.test(pesan.text || '') ? [tambahHari(hariIni, -1), hariIni] : hariIni;
  if (/\b(semua|susulan|lengkap)\b/i.test(pesan.text || '')) {
    let nilaiRows = [];
    try { nilaiRows = await ctx.store.all('Nilai Harian'); } catch { nilaiRows = []; }
    const belum = hariBelumDinilai(event, hariIni, nilaiRows);
    if (!belum.length) return balas(`✅ Semua hari event ${event.kode} sebelum hari ini sudah dinilai.${nilaiRows.some((r) => r.kode_event === event.kode && String(r.tanggal) === hariIni) ? '' : ' Hari ini: ketik *#nilaiharian*.'}`);
    tanggal = [...belum, hariIni];
  }
  const tujuan = pesan.pribadi ? { nomor: pesan.senderId } : { groupId: pesan.groupId };
  const k = await mulaiNilaiHarian(ctx, event, tanggal, tujuan);
  return k.length ? [{ text: k[0].text }] : balas('⚠️ Belum ada tim untuk dinilai.');
}

const BLN_ID = { jan: 1, feb: 2, mar: 3, apr: 4, mei: 5, jun: 6, jul: 7, agu: 8, sep: 9, okt: 10, nov: 11, des: 12 };
// Balasan (reply) pada pertanyaan "Penilaian harian KODE – 4 Des (5/5) / Bima – Getok": nilai itu untuk ORANG & TANGGAL yang dikutip,
// bukan orang yang kebetulan sedang giliran di sesi (pertanyaan lama bisa dibalas belakangan).
export function bacaKutipanNilai(teks, waktu = new Date()) {
  const m = String(teks || '').match(/Penilaian harian\s+([A-Z]{3}\d{2}-\d{2}[A-Za-z0-9-]*)\*?\s*[–-]\s*(\d{1,2})\s+([A-Za-z]{3})\s*\(\d+\/\d+\)\s*\n\s*\*?([^\n*]+?)\*?\s*(?:[–-]|\n|$)/);
  const bulan = m && BLN_ID[m[3].toLowerCase()];
  if (!bulan) return null;
  const hariIni = tanggalLokal(waktu);
  let tahun = Number(hariIni.slice(0, 4));
  const bentuk = (y) => `${y}-${String(bulan).padStart(2, '0')}-${String(m[2]).padStart(2, '0')}`;
  if (bentuk(tahun) > tambahHari(hariIni, 31)) tahun -= 1;
  return { kode: m[1], tanggal: bentuk(tahun), nama: m[4].trim() };
}

async function simpanNilaiHarian(ctx, { kode, tanggal, o, j, penilai, waktu }) {
  await ctx.store.updateWhere('Nilai Harian', (r) => r.kode_event === kode && String(r.tanggal) === tanggal && sama(r.nama, o.nama) && r.status !== STATUS.BATAL, { status: STATUS.BATAL });
  await ctx.store.append('Nilai Harian', {
    tanggal, kode_event: kode, nama: o.nama, bagian: o.bagian.join(' + '), kategori: j.kategori,
    poin: j.poin, catatan: j.catatan, penilai, status: STATUS.OK, dicatat: waktuLokal(waktu),
  });
}

async function nilaiDariKutipan(ctx, pesan, kutip, teks) {
  const j = bacaJawaban(teks);
  if (!j) return pesan.pribadi ? balas('Balas *nilai 1–100 + catatan*, contoh: *80 cepat & rapi*') : null;
  if (j.salah) return balas(j.salah);
  const event = (await ctx.store.all('Event')).find((e) => e.kode === kutip.kode);
  if (!event) return null;
  const o = (await daftarDinilai(ctx, event, kutip.tanggal)).find((x) => sama(x.nama, kutip.nama)) || { nama: kutip.nama, bagian: [] };
  await simpanNilaiHarian(ctx, { kode: kutip.kode, tanggal: kutip.tanggal, o, j, penilai: pesan.senderName || pesan.senderId, waktu: pesan.waktu });
  return balas(`${teksTercatat(o, j)} _(${tglPendek(kutip.tanggal)})_`);
}

export async function jawabNilaiHarian(ctx, pesan) {
  if (!ctx.sesi) return null;
  const k = kunci(pesan);
  const s = ctx.sesi.get(k);
  const teks = String(pesan.text || '').trim();
  if (!teks || teks.startsWith('#')) return null;
  // Reply ke konfirmasi "Veri: 75 → Baik sekali / Tercatat di tabel KPI": angka = ganti nilai orang itu, teks saja = tambah catatannya.
  const konf = String(pesan.kutipan?.teks || '').replace(/[*_]/g, '').match(/([^\n:]+?):\s*(\d{1,3})\s*→[^\n]*[\s\S]*Tercatat di tabel KPI/);
  // Pesan konfirmasi yang memuat pertanyaan berikutnya: reply = jawaban untuk orang yang ditanyakan (bukan yang baru dikonfirmasi).
  const adaTanya = /Penilaian harian\s+[A-Z]{3}\d{2}-\d{2}[^\n]*\(\d+\/\d+\)|kejadian atau PR/.test(String(pesan.kutipan?.teks || '').replace(/[*_]/g, ''));
  const hanyaKejadian = /kejadian atau PR/.test(String(pesan.kutipan?.teks || '')) && !/\(\d+\/\d+\)/.test(String(pesan.kutipan?.teks || ''));
  // Sesi sudah di pertanyaan terakhir (kejadian/PR): "tidak" / "aman" dst. menutupnya, reply ke pesan bot mana pun (kutipan WhatsApp sering terpotong).
  const tutupKejadian = s?.tahap === 'kejadian' && /^(tidak|tdk|gak|ga|nggak|tidak ada|aman|nihil|-)[.!]*$/i.test(teks) && (pesan.pribadi || Boolean(pesan.kutipan));
  if (konf && !tutupKejadian && (!adaTanya || (hanyaKejadian && /^\d/.test(teks))) && !/^(batal|lewati)$/i.test(teks) && s?.kode) {
    const nama = konf[1].replace(/^[^\p{L}]+/u, '').trim();
    const baris = (await ctx.store.all('Nilai Harian')).filter((r) => r.kode_event === s.kode && String(r.tanggal) === s.tanggal && sama(r.nama, nama) && r.status !== STATUS.BATAL).pop();
    if (baris) {
      if (/^\d/.test(teks)) return nilaiDariKutipan(ctx, pesan, { kode: s.kode, tanggal: s.tanggal, nama: baris.nama }, teks);
      // "semua: ..." / "tim: ..." / "untuk semua ..." = catatan untuk seluruh tim yang sudah dinilai hari itu.
      const semua = teks.match(/^(?:untuk\s+)?(?:semua|tim|seluruh tim)\s*[:,\-]\s*([\s\S]+)$/i);
      if (semua) {
        const rows = (await ctx.store.all('Nilai Harian')).filter((r) => r.kode_event === s.kode && String(r.tanggal) === s.tanggal && r.status !== STATUS.BATAL);
        for (const r of rows) {
          await ctx.store.updateWhere('Nilai Harian', (x) => x.kode_event === s.kode && String(x.tanggal) === s.tanggal && sama(x.nama, r.nama) && x.status !== STATUS.BATAL, { catatan: [r.catatan, semua[1].trim()].filter(Boolean).join('; ') });
        }
        return balas(`📝 Catatan untuk *seluruh tim* (${[...new Set(rows.map((r) => r.nama))].join(', ')}) ditambahkan (tidak dikirim ke karyawan): ${semua[1].trim()}\n\n_Pertanyaan penilaian berikutnya tetap menunggu jawaban Anda._`);
      }
      const catatan = [baris.catatan, teks].filter(Boolean).join('; ');
      await ctx.store.updateWhere('Nilai Harian', (r) => r === baris || (r.kode_event === s.kode && String(r.tanggal) === s.tanggal && sama(r.nama, nama) && r.status !== STATUS.BATAL), { catatan });
      return balas(`📝 Catatan untuk *${baris.nama}* ditambahkan (tidak dikirim ke karyawan): ${teks}\n\n_Pertanyaan penilaian berikutnya tetap menunggu jawaban Anda._`);
    }
  }
  // "veri diganti 80" / "ganti veri 80" / "veri jadi 80 alasan": ganti nilai orang yang sudah dinilai pada hari yang sedang berjalan.
  const ganti = s?.kode && !/^(batal|lewati)$/i.test(teks) && (teks.match(/^(?:ganti\s+)?(\p{L}+)\s+(?:diganti|ganti|jadi|menjadi|=|:)?\s*(\d{1,3})\b\s*(.*)$/isu));
  if (ganti && (pesan.pribadi || /Penilaian harian|Tercatat di tabel KPI|ditambahkan|kejadian atau PR/i.test(pesan.kutipan?.teks || ''))) {
    const baris = (await ctx.store.all('Nilai Harian')).filter((r) => r.kode_event === s.kode && String(r.tanggal) === s.tanggal && r.status !== STATUS.BATAL && sama(String(r.nama).split(' ')[0], ganti[1])).pop();
    if (baris) return nilaiDariKutipan(ctx, pesan, { kode: s.kode, tanggal: s.tanggal, nama: baris.nama }, `${ganti[2]} ${ganti[3] || baris.catatan || ''}`.trim());
  }
  const kutip = bacaKutipanNilai(pesan.kutipan?.teks, pesan.waktu);
  if (kutip && !/^(batal|lewati)$/i.test(teks)) {
    const sesiIni = s && !s.tahap && s.kode === kutip.kode && s.tanggal === kutip.tanggal && sama(s.daftar?.[s.i]?.nama, kutip.nama);
    if (!sesiIni) return nilaiDariKutipan(ctx, pesan, kutip, teks);
  }
  if (!s || Date.now() - s.waktu > 2 * 24 * 3600e3) return null;
  // Balasan (reply) untuk pertanyaan bot yang lain (mis. "Cek jobdesk ...") bukan jawaban penilaian harian.
  if (pesan.kutipan?.teks && /Cek jobdesk|Cek stok|Bahan rusak|Sidak|Tindakan komplain/i.test(pesan.kutipan.teks) && !/Penilaian harian|kejadian atau PR|Pesan untuk/i.test(pesan.kutipan.teks)) return null;
  // Di grup (pengeluaran) hanya balasan yang me-reply pesan penilaian, supaya catatan pengeluaran tidak tertukar.
  if (!pesan.pribadi && !tutupKejadian && !/Penilaian harian|kejadian atau PR|Pesan untuk|penilaian berikutnya tetap menunggu|Tercatat di tabel KPI/i.test(pesan.kutipan?.teks || '')) {
    // Angka saja tanpa reply (mis. "80") sementara penilaian menunggu: beri petunjuk, jangan diam.
    if (!pesan.kutipan && /^(\d{1,3}|lewati)$/i.test(teks) && !s.tahap && s.daftar?.[s.i]) {
      return balas(`ℹ️ Penilaian *${s.daftar[s.i].nama}* (${tglPendek(s.tanggal)}) masih menunggu. Di grup, *reply* (geser/tekan lama) pesan pertanyaan "Penilaian harian ${s.kode} … ${s.daftar[s.i].nama}", lalu ketik nilai + catatan, contoh: *${/^\d/.test(teks) ? teks : '80'} rapi* (atau *lewati*). Atau jawab lewat chat pribadi ke bot tanpa perlu reply.`);
    }
    return null;
  }
  if (/^batal$/i.test(teks)) { ctx.sesi.hapus(k); return balas('👌 Penilaian harian dihentikan. Yang sudah dijawab tetap tersimpan.'); }
  // Langkah terakhir: kejadian / PR hari ini (dibagikan ke tim di pesan tugas besok pagi).
  if (s.tahap === 'kejadian') {
    ctx.sesi.hapus(k);
    let jawab;
    if (/^(tidak|tdk|gak|ga|nggak|tidak ada|aman|nihil|-)$/i.test(teks)) jawab = '👌 Oke, tidak ada kejadian/PR. Terima kasih!';
    else {
      const event = (await ctx.store.all('Event')).find((e) => e.kode === s.kode) || { kode: s.kode };
      const id = await tambahCatatan(ctx, { event, jenis: 'PR', isi: teks, oleh: `${pesan.senderName || pesan.senderId} (PIC)`, tanggal: s.tanggal, waktu: pesan.waktu });
      jawab = `📌 Dicatat (${id}). Akan muncul di pesan tugas besok pagi untuk tim.\n_Barang yang perlu dibeli bisa dicatat terpisah dengan *#beli ...* supaya tetap muncul sampai dibeli._`;
    }
    // Hari berikutnya yang masih antre (mis. kemarin terlewat, lalu hari ini).
    if (s.antri?.length) {
      const [lanjut, ...sisa] = s.antri;
      const s2 = { kode: s.kode, tanggal: lanjut.tanggal, daftar: lanjut.daftar, i: 0, antri: sisa, waktu: Date.now() };
      ctx.sesi.set(k, s2);
      return balas(`${jawab}\n\n➡️ *Lanjut penilaian ${tglPendek(lanjut.tanggal)}.*\n\n${teksTanya(s2)}`);
    }
    return balas(jawab);
  }
  const o = s.daftar[s.i];
  if (/^lewati$/i.test(teks)) {
    s.i += 1;
  } else {
    const j = bacaJawaban(teks);
    if (!j) return pesan.pribadi ? balas('Balas *nilai 1–100 + catatan*, contoh: *80 cepat & rapi*') : null;
    if (j.salah) return balas(j.salah);
    await simpanNilaiHarian(ctx, { kode: s.kode, tanggal: s.tanggal, o, j, penilai: pesan.senderName || pesan.senderId, waktu: pesan.waktu });
    s.i += 1;
    s.waktu = Date.now();
    const info = `${teksTercatat(o, j)}\n\n`;
    if (s.i < s.daftar.length) { ctx.sesi.set(k, s); return balas(`${info}${teksTanya(s)}`); }
    return selesai(ctx, k, s, info);
  }
  s.waktu = Date.now();
  if (s.i < s.daftar.length) { ctx.sesi.set(k, s); return balas(teksTanya(s)); }
  return selesai(ctx, k, s, '');
}

async function selesai(ctx, k, s, awalan) {
  ctx.sesi.set(k, { ...s, tahap: 'kejadian', waktu: Date.now() });
  const rows = (await ctx.store.all('Nilai Harian')).filter((r) => r.kode_event === s.kode && String(r.tanggal) === s.tanggal && r.status !== STATUS.BATAL);
  return balas([`${awalan}✅ *Penilaian harian ${s.kode} – ${tglPendek(s.tanggal)} selesai.* Terima kasih!`,
    ...rows.map((r) => `${kategoriDari(Number(r.poin)).ikon} ${r.nama}: *${r.poin}* (${r.kategori})${r.catatan ? ` – ${r.catatan}` : ''}`),
    '_Rata-rata nilai harian dipakai untuk nilai Kinerja KPI._',
    '',
    '📌 *Terakhir: ada kejadian atau PR hari ini?* (misalnya kompor bocor, antrian sore lama, gas kaleng hampir habis)',
    'Tulis saja, nanti dibagikan ke tim di pesan tugas besok pagi. Kalau tidak ada, balas *tidak*.'].join('\n'));
}
