// Grup pengeluaran pribadi (contoh: "Pengeluaran George Valentino").
// Lebih sederhana dari grup pengeluaran event: hanya pengeluaran, 9 kategori pribadi,
// dan jatah tetap per bulan (default Rp 5.000.000). Kalau sebulan lewat dari jatah,
// kelebihannya menjadi utang yang memotong jatah bulan berikutnya.
// Data disimpan di FILE PRIBADI owner (spreadsheet terpisah di folder pribadinya), tidak pernah di PEMBUKUAN
// perusahaan. Owner menyambungkan file itu lewat "#sambung <link spreadsheet>" di grup pribadi.

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { findMoney, parseMoney, rupiah, tanggalLokal, waktuLokal, namaBulan, bersihkan, BULAN } from './util.js';
import { ambilTanggal } from './parsers.js';
import { bacaGambar, nominalUtama, tanggalBukti } from './bukti.js';
import { STATUS } from './schema.js';

export const TAB_PRIBADI = 'Pengeluaran Pribadi';

// File pribadi per grup: { groupId: spreadsheetId } disimpan di HP bot (data-bot/file-pribadi.json),
// bukan di PEMBUKUAN, supaya tidak ada jejak data pribadi di file perusahaan.
// buatStore(id) -> store untuk spreadsheet itu (SheetsStore dengan KOLOM_PRIBADI, atau MemoryStore saat tes).
export function buatFilePribadi({ file = null, buatStore, idDefault = '', emailBot = '' }) {
  let peta = {};
  try {
    if (file && existsSync(file)) peta = JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    peta = {};
  }
  const cache = new Map();
  const buka = async (id) => {
    if (!cache.has(id)) {
      const st = buatStore(id);
      await st.init();
      cache.set(id, st);
    }
    return cache.get(id);
  };
  return {
    emailBot,
    idUntuk: (groupId) => peta[groupId] || idDefault || '',
    async store(groupId) {
      const id = peta[groupId] || idDefault;
      return id ? buka(id) : null;
    },
    async sambung(groupId, id) {
      cache.delete(id);
      await buka(id); // gagal (belum dibagikan ke bot) -> error, peta tidak diubah
      peta[groupId] = id;
      if (file) writeFileSync(file, JSON.stringify(peta, null, 2));
    },
  };
}

// ID spreadsheet dari link "https://docs.google.com/spreadsheets/d/<ID>/edit..." atau ID saja.
export function idDariLink(teks) {
  const t = String(teks || '');
  return (t.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]{20,})/) || t.match(/(?:^|\s)([a-zA-Z0-9_-]{30,})(?:\s|$)/) || [])[1] || '';
}

function caraSambung(emailBot) {
  return [
    '*Cara menyambungkan file pribadi:*',
    '1. Buka Google Drive, masuk ke *folder data pribadi* kamu.',
    '2. Buat spreadsheet baru (kosong), beri nama misalnya *Pengeluaran George Valentino*.',
    `3. Klik *Bagikan*, masukkan email bot${emailBot ? `: *${emailBot}*` : ' (sama dengan email bot di PEMBUKUAN)'}, pilih *Editor*.`,
    '4. Salin link spreadsheet itu, lalu kirim di grup ini:',
    '   *#sambung https://docs.google.com/spreadsheets/d/...*',
    '_Hanya file ini yang dibagikan ke bot, folder lainnya tetap pribadi._',
  ].join('\n');
}
export const JATAH_DEFAULT = 5_000_000;

// Urutan = nomor pilihan kategori (1-9). Aturan kata kunci diperiksa dari atas ke bawah.
export const KATEGORI_PRIBADI = [
  {
    nama: 'Konsumsi', tag: ['konsumsi', 'makan', 'minum', 'makanan', 'minuman'],
    kata: ['makan', 'minum', 'minuman', 'makanan', 'air minum', 'aqua', 'nasi', 'kopi', 'coffee', 'snack', 'jajan', 'sarapan', 'gofood',
      'grabfood', 'shopeefood', 'bakso', 'mie', 'mi ayam', 'ayam', 'sate', 'padang', 'warteg', 'roti', 'es teh', 'teh', 'jus', 'boba',
      'kfc', 'mcd', 'mcdonald', 'starbucks', 'pizza', 'burger', 'seblak', 'martabak', 'gorengan', 'buah', 'konsumsi'],
  },
  {
    nama: 'Transportasi', tag: ['transportasi', 'transport', 'bensin'],
    kata: ['bensin', 'bbm', 'pertalite', 'pertamax', 'solar', 'parkir', 'tol', 'e-toll', 'etoll', 'gojek', 'goride', 'gocar', 'grab',
      'maxim', 'indriver', 'ojol', 'ojek', 'taksi', 'taxi', 'kereta', 'krl', 'mrt', 'lrt', 'busway', 'transjakarta', 'bus', 'travel',
      'tiket pesawat', 'pesawat', 'servis motor', 'servis mobil', 'service motor', 'service mobil', 'ganti oli', 'oli', 'tambal ban',
      'cuci motor', 'cuci mobil', 'transport', 'transportasi'],
  },
  {
    nama: 'Tagihan', tag: ['tagihan', 'listrik', 'sewa'],
    kata: ['listrik', 'pln', 'token', 'gudang', 'ruko', 'pdam', 'tagihan air', 'air pam', 'wifi', 'internet', 'indihome', 'biznet',
      'sewa rumah', 'cicilan rumah', 'kontrakan', 'kos', 'kost', 'iuran', 'ipl', 'tagihan'],
  },
  {
    nama: 'Kebutuhan Pribadi', tag: ['kebutuhan', 'kebutuhanpribadi', 'butuh'],
    kata: ['sabun', 'sampo', 'shampoo', 'odol', 'pasta gigi', 'sikat gigi', 'deodoran', 'parfum', 'skincare', 'sunscreen', 'pelembab',
      'potong rambut', 'cukur', 'barbershop', 'pangkas', 'laundry', 'londri', 'pulsa', 'paket data', 'kuota', 'tisu', 'tissue',
      'detergen', 'deterjen', 'pewangi', 'handuk', 'celana dalam', 'kaos kaki', 'kebutuhan'],
  },
  {
    nama: 'Keinginan Pribadi', tag: ['keinginan', 'keinginanpribadi', 'ingin', 'hiburan', 'hobi'],
    kata: ['nonton', 'bioskop', 'cgv', 'xxi', 'netflix', 'spotify', 'youtube premium', 'disney', 'game', 'top up', 'topup', 'steam',
      'hobi', 'baju', 'kemeja', 'celana', 'sepatu', 'tas', 'jam tangan', 'gadget', 'aksesoris', 'nongkrong', 'karaoke', 'liburan',
      'jalan-jalan', 'jalan jalan', 'staycation', 'hiburan', 'keinginan'],
  },
  {
    nama: 'Kesehatan', tag: ['kesehatan', 'obat', 'sehat'],
    kata: ['obat', 'apotek', 'apotik', 'kimia farma', 'dokter', 'klinik', 'rumah sakit', 'puskesmas', 'vitamin', 'suplemen', 'bpjs',
      'cek lab', 'lab', 'gigi', 'masker', 'kesehatan', 'halodoc'],
  },
  {
    nama: 'Sosial & Keluarga', tag: ['sosial', 'keluarga', 'traktir'],
    kata: ['traktir', 'nraktir', 'kado', 'hadiah', 'kondangan', 'nikahan', 'sumbangan', 'donasi', 'perpuluhan', 'persembahan',
      'kolekte', 'angpao', 'angpau', 'arisan', 'keluarga', 'mama', 'papa', 'orang tua', 'ortu', 'adik', 'kakak', 'oma', 'opa', 'sosial'],
  },
  {
    nama: 'Pendidikan', tag: ['pendidikan', 'belajar', 'kursus'],
    kata: ['kursus', 'les', 'buku', 'ebook', 'seminar', 'webinar', 'kelas', 'workshop', 'pelatihan', 'sertifikasi', 'kuliah', 'udemy',
      'coursera', 'pendidikan'],
  },
  {
    nama: 'Tak Terduga', tag: ['takterduga', 'tidakterduga', 'darurat', 'lainlain', 'lain'],
    kata: ['tak terduga', 'tidak terduga', 'darurat', 'denda', 'tilang', 'ganti rugi', 'kecelakaan'],
  },
];

export const NAMA_KATEGORI_PRIBADI = KATEGORI_PRIBADI.map((k) => k.nama);
const TAK_TERDUGA = 'Tak Terduga';

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\&]/g, '\\$&');
const adaKata = (t, k) => new RegExp(`(^|[^a-z])${escapeRe(k)}($|[^a-z])`).test(t);

// Kategori dari kata kunci; null kalau belum jelas.
export function tebakKategoriPribadi(teks) {
  const t = ` ${String(teks).toLowerCase()} `;
  for (const k of KATEGORI_PRIBADI) if (k.kata.some((w) => adaKata(t, w))) return k.nama;
  return null;
}

// "#konsumsi" / "#makan" / "#sosial" -> nama kategori.
export function kategoriDariTag(tag) {
  const t = String(tag).toLowerCase().replace(/[^a-z]/g, '');
  return KATEGORI_PRIBADI.find((k) => k.tag.includes(t))?.nama || null;
}

// "3" / "kesehatan" / "sosial" / "tak terduga" -> nama kategori.
export function kategoriDariJawaban(teks) {
  const t = bersihkan(String(teks)).toLowerCase().replace(/^(masuk|pindah|ganti|kategori|ke)\s+/g, '').replace(/^#/, '');
  if (/^[1-9]$/.test(t)) return NAMA_KATEGORI_PRIBADI[Number(t) - 1];
  return kategoriDariTag(t) || NAMA_KATEGORI_PRIBADI.find((n) => n.toLowerCase().startsWith(t) && t.length >= 3) || null;
}

const METODE = [
  ['Kartu Kredit', /\b(kartu kredit|kredit card|credit card|cc)\b/],
  ['Debit', /\b(debit|kartu debit)\b/],
  ['QRIS', /\bqris\b/],
  ['GoPay', /\bgopay\b/],
  ['OVO', /\bovo\b/],
  ['DANA', /\bdana\b/],
  ['ShopeePay', /\bshopee ?pay\b/],
  ['Transfer', /\b(transfer|trf|tf|bca|mandiri|bri|bni|m-banking|mbanking)\b/],
  ['Cash', /\b(cash|tunai)\b/],
];
const RE_METODE = new RegExp(`\\b(pakai|pake|via|bayar|dibayar)?\\s*(${['kartu kredit', 'credit card', 'kartu debit', 'debit', 'qris', 'gopay', 'ovo', 'dana', 'shopee ?pay', 'transfer', 'trf', 'tf', 'm-banking', 'mbanking', 'cash', 'tunai'].join('|')})\\b`, 'gi');

export function tebakMetodePribadi(teks) {
  const t = String(teks).toLowerCase();
  return METODE.find(([, re]) => re.test(t))?.[0] || '';
}

const NAMA_BLN = ['', 'Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
export const tglIndo = (ymd) => {
  const [y, m, d] = String(ymd).slice(0, 10).split('-').map(Number);
  return y ? `${d} ${NAMA_BLN[m]} ${y}` : '-';
};

const bulanBerikut = (ym) => {
  const [y, m] = ym.split('-').map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
};

const aktif = (r) => r.status !== STATUS.BATAL;
const jatahPerBulan = (ctx) => Number(ctx.jatahPribadi || process.env.JATAH_PRIBADI || JATAH_DEFAULT);

// Jatah, terpakai, dan sisa satu bulan, untuk satu grup.
// Kelebihan bulan sebelumnya (utang) memotong jatah bulan ini; sisa yang tidak terpakai tidak dibawa.
export function hitungJatah(rows, ym, jatah = JATAH_DEFAULT) {
  const perBulan = {};
  for (const r of rows.filter(aktif)) {
    const b = String(r.tanggal).slice(0, 7);
    perBulan[b] = (perBulan[b] || 0) + Number(r.nominal || 0);
  }
  const awal = Object.keys(perBulan).sort()[0];
  let utang = 0;
  if (awal && awal < ym) {
    for (let b = awal; b < ym; b = bulanBerikut(b)) utang = Math.max(0, (perBulan[b] || 0) - (jatah - utang));
  }
  const jatahBulan = jatah - utang;
  const terpakai = perBulan[ym] || 0;
  return { jatah: jatahBulan, jatahDasar: jatah, utangLalu: utang, terpakai, sisa: jatahBulan - terpakai };
}

function barisJatah({ jatah, jatahDasar, utangLalu, terpakai, sisa }, ym) {
  const baris = [`📊 *${namaBulan(ym)}*`];
  baris.push(utangLalu
    ? `Jatah: ${rupiah(jatah)} _(${rupiah(jatahDasar)} − utang bulan lalu ${rupiah(utangLalu)})_`
    : `Jatah: ${rupiah(jatah)}`);
  baris.push(`Terpakai: ${rupiah(terpakai)}`);
  if (sisa >= 0) {
    baris.push(`💰 Sisa jatah: *${rupiah(sisa)}*`);
    if (jatah > 0 && terpakai >= 0.8 * jatah) baris.push(`⚠️ Sudah terpakai ${Math.round((terpakai / jatah) * 100)}% dari jatah bulan ini.`);
  } else {
    baris.push(`🚨 *Lewat jatah ${rupiah(-sisa)}*`, `Kelebihan ini jadi *utang* dan memotong jatah ${namaBulan(bulanBerikut(ym))}.`);
  }
  return baris.join('\n');
}

// Membaca pesan menjadi daftar item { keterangan, nominal, kategori, metode, tanggal }.
// Dua cara menulis:
//   1) Satu pengeluaran, boleh beberapa baris (format yang disepakati):
//        #konsumsi
//        Makan siang nasi padang
//        25000
//        cash
//   2) Beberapa pengeluaran, satu per baris: "bensin 50rb\nparkir 5rb"
export function bacaPengeluaranPribadi(teks, hariIni) {
  let kategoriTag = null;
  const tanpaTag = String(teks || '').replace(/#([a-z_]+)/gi, (m, tag) => {
    const k = kategoriDariTag(tag);
    if (k) { kategoriTag = kategoriTag || k; return ' '; }
    return m;
  });
  const baris = tanpaTag.split('\n').map((b) => bersihkan(b)).filter(Boolean);
  const barisUang = baris.filter((b) => findMoney(b).length);
  if (!barisUang.length) return { items: [], kategoriTag, keterangan: bersihkan(baris.join(' ')) };

  const buatItem = (teksItem, teksUang) => {
    const uang = findMoney(teksUang);
    const nominal = uang[uang.length - 1].nilai;
    const { tanggal, sisa } = ambilTanggal(teksItem.replace(/^\s*(tanggal|tgl)\s*:?\s*/i, 'tgl '), hariIni);
    let ket = sisa;
    for (const u of findMoney(ket).reverse()) ket = ket.slice(0, u.index) + ' ' + ket.slice(u.index + u.panjang);
    ket = bersihkan(ket.replace(RE_METODE, ' ').replace(/\b(tgl|tanggal)\b\.?\s*:?/gi, ' ').replace(/\b(rp|nominal|harga|keterangan|ket|metode)\s*:?/gi, ' ')
      .replace(/^[\s,.:;\-–]+|[\s,.:;\-–]+$/g, ''));
    return {
      keterangan: ket || 'Pengeluaran',
      nominal,
      kategori: kategoriTag || tebakKategoriPribadi(teksItem),
      metode: tebakMetodePribadi(teksItem) || 'Cash',
      tanggal: tanggal || '',
    };
  };

  // Satu nominal di seluruh pesan: semua baris adalah satu pengeluaran.
  if (barisUang.length === 1) return { items: [buatItem(baris.join('\n'), barisUang[0])], kategoriTag };
  return { items: barisUang.map((b) => buatItem(b, b)), kategoriTag };
}

async function semuaBaris(ctx, groupId) {
  return (await ctx.store.all(TAB_PRIBADI)).filter((r) => r.group_id === groupId);
}

async function idBaru(store) {
  const maks = (await store.all(TAB_PRIBADI)).reduce((m, r) => Math.max(m, Number(String(r.id).replace(/\D/g, '')) || 0), 0);
  return `GV${String(maks + 1).padStart(4, '0')}`;
}

const balas = (text) => [{ text }];
const namaPengirim = (pesan) => (pesan.senderName ? `${pesan.senderName} (${pesan.senderId})` : pesan.senderId);

function barisCatatan(r) {
  return [
    `🆔 ${r.id} · 📅 ${tglIndo(r.tanggal)}`,
    `🏷️ ${r.kategori} – ${r.keterangan}`,
    `💵 *${rupiah(r.nominal)}* (${r.metode || 'Cash'})`,
    `📸 Bukti: ${r.bukti}`,
  ].join('\n');
}

const PILIHAN = NAMA_KATEGORI_PRIBADI.map((n, i) => `${i + 1} = ${n}`).join('\n');

// Foto dibaca sekali: { teks } atau { gagal: true }.
async function bacaFoto(ctx, pesan) {
  if (pesan._foto) return pesan._foto;
  try {
    const buffer = await pesan.ambilFoto();
    const teks = await (ctx.bacaGambar || bacaGambar)(buffer);
    pesan._foto = teks ? { teks, buffer } : { gagal: true };
  } catch {
    pesan._foto = { gagal: true };
  }
  return pesan._foto;
}

async function catat(ctx, pesan, teks) {
  const hariIni = tanggalLokal(pesan.waktu);
  let { items, kategoriTag, keterangan } = bacaPengeluaranPribadi(teks, hariIni);
  let foto = null;

  // Foto tanpa nominal di caption: nominal & tanggal dibaca dari struk.
  if (!items.length && pesan.adaFoto && pesan.ambilFoto) {
    foto = await bacaFoto(ctx, pesan);
    const n = foto.teks ? nominalUtama(foto.teks) : null;
    if (!n) return balas('⚠️ Nominal tidak terbaca dari foto. Tulis di caption, contoh:\n#konsumsi\nMakan siang nasi padang\n25000\ncash');
    items = [{
      keterangan: keterangan || 'Belanja (dari foto struk)',
      nominal: n,
      kategori: kategoriTag || tebakKategoriPribadi(`${keterangan} ${foto.teks}`),
      metode: tebakMetodePribadi(`${keterangan} ${foto.teks}`) || 'Cash',
      tanggal: tanggalBukti(foto.teks) || '',
      _dariFoto: true,
    }];
  }
  if (!items.length) {
    // Ada tag kategori tapi lupa nominal: ingatkan. Obrolan biasa diabaikan.
    if (kategoriTag || pesan.adaFoto) return balas('⚠️ Nominalnya belum ada. Contoh:\n#konsumsi\nMakan siang nasi padang\n25000\ncash');
    return [];
  }

  const rows = [];
  for (const it of items) {
    const row = {
      id: await idBaru(ctx.store),
      group_id: pesan.groupId,
      tanggal: it.tanggal || hariIni,
      kategori: it.kategori || TAK_TERDUGA,
      keterangan: it.keterangan,
      nominal: it.nominal,
      metode: it.metode,
      bukti: pesan.adaFoto ? 'Foto struk ✓' : 'Tanpa foto',
      pengirim: namaPengirim(pesan),
      status: STATUS.OK,
      dicatat: waktuLokal(pesan.waktu),
    };
    await ctx.store.append(TAB_PRIBADI, row);
    rows.push({ ...row, _belumJelas: !it.kategori, _dariFoto: it._dariFoto });
  }

  const ym = String(rows[rows.length - 1].tanggal).slice(0, 7);
  const semua = await semuaBaris(ctx, pesan.groupId);
  const out = [`✅ *Tercatat*`, ...rows.map(barisCatatan).join('\n\n').split('\n')];
  if (rows.length > 1) out.push('', `Total: *${rupiah(rows.reduce((s, r) => s + Number(r.nominal), 0))}*`);
  out.push('', barisJatah(hitungJatah(semua, ym, jatahPerBulan(ctx)), ym));
  if (rows.some((r) => r._belumJelas)) {
    out.push('', `❓ Kategori ${rows.filter((r) => r._belumJelas).map((r) => r.id).join(', ')} belum jelas, sementara masuk *${TAK_TERDUGA}*.`,
      `Reply pesan ini dengan angka untuk memindahkan:\n${PILIHAN}`);
  }
  if (rows.some((r) => r._dariFoto)) out.push('', '_📷 Nominal dibaca dari foto. Kalau salah, reply: *harusnya 25rb*_');
  out.push('', `_Salah? Reply pesan ini: *batal* · *harusnya 30rb* · angka kategori (1-9)_`);
  return balas(out.join('\n'));
}

// Reply ke pesan bot "Tercatat": ganti kategori, batal, atau ganti nominal.
async function koreksiReply(ctx, pesan, teks) {
  const ids = [...new Set(String(pesan.kutipan?.teks || '').match(/GV\d{4,}/g) || [])];
  if (!ids.length) return null;
  const t = teks.trim().toLowerCase();
  const rows = (await semuaBaris(ctx, pesan.groupId)).filter((r) => ids.includes(r.id) && aktif(r));
  if (!rows.length) return balas('⚠️ Catatan itu sudah dibatalkan.');

  if (/^(#?batal|hapus|salah|cancel)$/.test(t)) {
    for (const r of rows) await ctx.store.update(TAB_PRIBADI, 'id', r.id, { status: STATUS.BATAL });
    return balas(`❎ Dibatalkan: ${rows.map((r) => `${r.id} ${r.keterangan} ${rupiah(r.nominal)}`).join(', ')}`);
  }
  const kategori = kategoriDariJawaban(t);
  if (kategori && !parseMoney(t)) {
    const target = rows.filter((r) => r.kategori === TAK_TERDUGA).length && rows.length > 1 ? rows.filter((r) => r.kategori === TAK_TERDUGA) : rows;
    for (const r of target) await ctx.store.update(TAB_PRIBADI, 'id', r.id, { kategori });
    return balas(`✏️ ${target.map((r) => r.id).join(', ')} dipindah ke *${kategori}*.`);
  }
  const nominal = /\b(harusnya|seharusnya|ralat|koreksi|jadi)\b/.test(t) || /^[\d.,]+\s*(rb|ribu|k|jt|juta)?$/.test(t) ? parseMoney(t) : null;
  if (nominal) {
    if (rows.length > 1) return balas(`Pesan itu berisi ${rows.length} catatan. Pakai *#ubah ${rows[0].id} 30rb*.`);
    await ctx.store.update(TAB_PRIBADI, 'id', rows[0].id, { nominal });
    const semua = await semuaBaris(ctx, pesan.groupId);
    const ym = String(rows[0].tanggal).slice(0, 7);
    return balas(`✏️ ${rows[0].id} ${rows[0].keterangan}: ${rupiah(rows[0].nominal)} → *${rupiah(nominal)}*\n\n${barisJatah(hitungJatah(semua, ym, jatahPerBulan(ctx)), ym)}`);
  }
  return null;
}

// "#rekap" / "#rekap oktober" / "#rekap 2026-10" / "#rekap bulan lalu"
function bulanDiminta(argTeks, hariIni) {
  const t = String(argTeks || '').toLowerCase();
  const ini = hariIni.slice(0, 7);
  if (/lalu|kemarin|sebelum/.test(t)) {
    const [y, m] = ini.split('-').map(Number);
    return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
  }
  const iso = t.match(/(\d{4})-(\d{1,2})/);
  if (iso) return `${iso[1]}-${iso[2].padStart(2, '0')}`;
  const nama = Object.keys(BULAN).sort((a, b) => b.length - a.length).find((b) => new RegExp(`\\b${b}\\b`).test(t));
  if (nama) {
    const tahun = (t.match(/\b(20\d{2})\b/) || [])[1] || ini.slice(0, 4);
    const ym = `${tahun}-${String(BULAN[nama]).padStart(2, '0')}`;
    return ym > ini && !(t.match(/\b(20\d{2})\b/)) ? `${Number(tahun) - 1}${ym.slice(4)}` : ym;
  }
  return ini;
}

export async function rekapPribadi(ctx, groupId, ym) {
  const semua = await semuaBaris(ctx, groupId);
  const bulan = semua.filter((r) => aktif(r) && String(r.tanggal).startsWith(ym));
  const per = {};
  for (const r of bulan) per[r.kategori] = (per[r.kategori] || 0) + Number(r.nominal || 0);
  const j = hitungJatah(semua, ym, jatahPerBulan(ctx));
  const baris = [`🧾 *Rekap Pengeluaran ${namaBulan(ym)}*`, `${bulan.length} catatan`, ''];
  if (!bulan.length) baris.push('_Belum ada pengeluaran bulan ini._');
  for (const n of NAMA_KATEGORI_PRIBADI) {
    if (!per[n]) continue;
    const pct = j.terpakai ? Math.round((per[n] / j.terpakai) * 100) : 0;
    baris.push(`• ${n}: *${rupiah(per[n])}* (${pct}%)`);
  }
  const terbesar = [...bulan].sort((a, b) => Number(b.nominal) - Number(a.nominal)).slice(0, 3);
  if (terbesar.length) baris.push('', '*Pengeluaran terbesar:*', ...terbesar.map((r) => `${r.id} ${tglIndo(r.tanggal)} ${r.keterangan} – ${rupiah(r.nominal)}`));
  baris.push('', barisJatah(j, ym));
  return baris.join('\n');
}

export const BANTUAN_PRIBADI = `*Grup pengeluaran pribadi*
• Kirim *foto struk* dengan caption:
  #konsumsi
  Makan siang nasi padang
  25000
  cash
• Atau singkat, satu per baris: *bensin 50rb* · *parkir 5rb*
• Tanggal lain: tambahkan *tgl 25 nov*
• Kategori (pakai tag di awal pesan):
  #konsumsi · #transport · #tagihan · #kebutuhan · #keinginan · #kesehatan · #sosial · #pendidikan · #takterduga
• Metode bayar: cash (default) / transfer / qris / gopay / ovo / dana / shopeepay / debit / kartu kredit
• *#rekap* - rekap bulan ini · *#rekap oktober* · *#rekap bulan lalu*
• *#sisa* - sisa jatah bulan ini
• Koreksi: reply pesan bot dengan *batal* / *harusnya 30rb* / angka kategori
• *#batal GV0012* · *#kategori GV0012 kesehatan* · *#ubah GV0012 30rb*
• Jatah Rp 5.000.000/bulan. Lewat jatah = utang, memotong jatah bulan depan.
• *#sambung <link spreadsheet>* - sambungkan/ganti file pribadi (owner)
• *#file* - lihat link file pribadi`;

export function sambutanPribadi(ctx, groupId) {
  const tersambung = Boolean(ctx.pribadi?.idUntuk(groupId));
  return `✅ Grup ini sekarang *grup pengeluaran pribadi*.
Jatah: *${rupiah(jatahPerBulan(ctx))} per bulan* (mulai tanggal 1). Kalau lewat, kelebihannya jadi utang yang memotong jatah bulan depan.
Data disimpan di *file pribadi terpisah*, tidak dicampur dengan pembukuan perusahaan.

${tersambung ? BANTUAN_PRIBADI.split('\n').slice(1).join('\n') : `⚠️ *Langkah terakhir: sambungkan file pribadi.* Sebelum tersambung, pengeluaran belum bisa dicatat.\n\n${caraSambung(ctx.pribadi?.emailBot)}`}`;
}

// Pintu masuk dari handlers.js untuk grup berjenis "pribadi".
export async function tanganiPengeluaranPribadi(ctxUtama, pesan, { cmd, teks }) {
  const hariIni = tanggalLokal(pesan.waktu);
  const isOwner = ctxUtama.ownerIds.has(pesan.senderId);
  const fp = ctxUtama.pribadi;

  if (cmd?.perintah === 'sambung') {
    if (!isOwner) return balas('⚠️ Perintah ini khusus owner.');
    if (!fp) return balas('⚠️ Bot belum tersambung ke Google Sheets, file pribadi belum bisa dipakai.');
    const id = idDariLink(cmd.sisaBaris + ' ' + cmd.badan);
    if (!id) return balas(caraSambung(fp.emailBot));
    try {
      await fp.sambung(pesan.groupId, id);
    } catch {
      return balas(`⚠️ File itu belum bisa dibuka bot. Pastikan sudah *dibagikan* ke email bot sebagai *Editor*, lalu kirim lagi *#sambung*.\n\n${caraSambung(fp.emailBot)}`);
    }
    return balas(`✅ *File pribadi tersambung.* Tab *${TAB_PRIBADI}* sudah dibuat di file itu.\nhttps://docs.google.com/spreadsheets/d/${id}\n\nSekarang kirim pengeluaran pertama, contoh:\n#konsumsi\nMakan siang nasi padang\n25000\ncash`);
  }

  const store = fp ? await fp.store(pesan.groupId).catch(() => 'gagal') : null;
  if (store === 'gagal') return balas('⚠️ File pribadi tidak bisa dibuka (mungkin dihapus atau aksesnya dicabut). Pengeluaran *belum dicatat*. Sambungkan lagi dengan *#sambung <link>*.');
  if (!store) {
    // Tanpa file pribadi tidak ada yang dicatat: data pribadi tidak boleh masuk ke file perusahaan.
    if (cmd || parseMoney(teks) || pesan.adaFoto) return balas(`⚠️ File pribadi belum disambungkan, jadi pengeluaran *belum dicatat*.\n\n${caraSambung(fp?.emailBot)}`);
    return [];
  }
  const ctx = { ...ctxUtama, store };
  if (cmd?.perintah === 'file') return balas(`📁 File pribadi: https://docs.google.com/spreadsheets/d/${fp.idUntuk(pesan.groupId)}`);

  if (cmd && !kategoriDariTag(cmd.perintah)) {
    const cari = async (id) => (await semuaBaris(ctx, pesan.groupId)).find((r) => r.id === String(id || '').toUpperCase());
    switch (cmd.perintah) {
      case 'rekap':
        return balas(await rekapPribadi(ctx, pesan.groupId, bulanDiminta(cmd.sisaBaris, hariIni)));
      case 'sisa':
      case 'jatah':
      case 'budget': {
        const ym = hariIni.slice(0, 7);
        return balas(barisJatah(hitungJatah(await semuaBaris(ctx, pesan.groupId), ym, jatahPerBulan(ctx)), ym));
      }
      case 'batal':
      case 'hapus': {
        const r = await cari(cmd.argumen[0]);
        if (!r) return balas('Format: *#batal GV0012* (atau reply pesan bot dengan *batal*).');
        await ctx.store.update(TAB_PRIBADI, 'id', r.id, { status: STATUS.BATAL });
        return balas(`❎ ${r.id} ${r.keterangan} ${rupiah(r.nominal)} dibatalkan.`);
      }
      case 'kategori': {
        const r = await cari(cmd.argumen[0]);
        const k = kategoriDariJawaban(cmd.argumen.slice(1).join(' '));
        if (!r || !k) return balas(`Format: *#kategori GV0012 kesehatan*\nPilihan:\n${PILIHAN}`);
        await ctx.store.update(TAB_PRIBADI, 'id', r.id, { kategori: k });
        return balas(`✏️ ${r.id} dipindah ke *${k}*.`);
      }
      case 'ubah': {
        const r = await cari(cmd.argumen[0]);
        const n = parseMoney(cmd.argumen.slice(1).join(' '));
        if (!r || !n) return balas('Format: *#ubah GV0012 30rb*');
        await ctx.store.update(TAB_PRIBADI, 'id', r.id, { nominal: n });
        return balas(`✏️ ${r.id} ${r.keterangan}: ${rupiah(r.nominal)} → *${rupiah(n)}*`);
      }
      default:
        return [];
    }
  }

  if (pesan.kutipan?.teks && !pesan.adaFoto) {
    const k = await koreksiReply(ctx, pesan, teks);
    if (k) return k;
  }
  return catat(ctx, pesan, teks);
}
