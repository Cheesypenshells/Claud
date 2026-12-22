// Komplain pelanggan -> bagian yang bertanggung jawab -> PIC memutuskan tindakan (bot menanyakan lewat chat pribadi).
//   Gosong / mentah / keju tidak meleleh            -> Pemanggang
//   Oyster tidak fresh / kotor / bau / tidak sehat  -> Getok
//   Keju sedikit / oyster kecil / isi kotor / tidak sesuai -> Plating
//   Pelayanan lama / judes / tidak ramah / salah hitung   -> Kasir
// Tindakan: 1 DENDA (nominal, masuk tab Denda -> dipotong dari gaji pokok) · 2 TURUN NILAI (poin, mengurangi skor KPI event ->
// bonus berkurang proporsional) · 3 SOLUSI/teguran (catatan saja) · 0 ABAIKAN. Tidak ada potongan otomatis dari komplain.
import { tanggalLokal, waktuLokal, rupiah, parseMoney } from './util.js';
import { STATUS } from './schema.js';
import { PERAN } from './parsers.js';

export const BAGIAN_KOMPLAIN = ['Pemanggang', 'Getok', 'Plating', 'Kasir'];
const sama = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
const aktif = (r) => String(r.status || 'OK').toUpperCase() !== 'BATAL';

// Urutan pemeriksaan penting: yang paling spesifik dulu.
const ATURAN = [
  ['Pemanggang', /gosong|hangus|terbakar|mentah|kurang matang|tidak matang|terlalu matang|keras|keju (belum|tidak) meleleh|bakar/i],
  ['Kasir', /lama|menunggu|antri|judes|ketus|tidak ramah|kurang ramah|galak|cuek|salah (hitung|kembali)|kembalian|harga|pembayaran|pelayan|kasir/i],
  ['Getok', /tidak fresh|tidak segar|kurang fresh|bau|amis|busuk|tidak sehat|sakit perut|keracunan|pasir|cangkang|pecah|kotor.*oyster|oyster.*kotor/i],
  ['Plating', /keju.*(sedikit|kurang|dikit|pelit)|(sedikit|kurang|dikit).*keju|oyster.*(kecil|tidak sesuai)|(kecil).*oyster|isi.*kotor|kotor|penyajian|porsi|topping|tidak sesuai|orderan|pesanan/i],
];

export function bagianKomplain(kategori, detail) {
  const teks = `${kategori || ''} ${detail || ''}`;
  for (const [bagian, re] of ATURAN) if (re.test(teks)) return bagian;
  return null;
}

// Orang yang bertugas di bagian itu pada tanggal komplain (tab Tugas Harian); kalau hari itu kosong, hari terdekat sebelumnya.
export async function orangBertugas(ctx, kode, tanggal, bagian) {
  let rows = [];
  try { rows = (await ctx.store.all('Tugas Harian')).filter((r) => r.kode_event === kode && aktif(r)); } catch { rows = []; }
  const tanggalAda = [...new Set(rows.map((r) => String(r.tanggal)))].sort();
  const pakai = tanggalAda.filter((t) => t <= tanggal).pop() || tanggalAda[0];
  return [...new Set(rows.filter((r) => String(r.tanggal) === pakai && r.bagian === bagian).map((r) => r.nama))];
}

const kunciSesi = (nomor) => `tindakkomplain:${nomor}`;

function teksTanya(k) {
  const baris = [
    `🚨 *Tindakan komplain ${k.kode}* — ${k.tanggal}`,
    `🗂️ ${k.kategori}`,
    `💬 ${k.detail}`,
  ];
  if (!k.bagian) {
    baris.push('', 'Komplain ini mengarah ke bagian mana? Balas (reply) angka:', '*1* Pemanggang · *2* Getok · *3* Plating · *4* Kasir · *0* abaikan');
    return baris.join('\n');
  }
  baris.push('', `Bagian: *${k.bagian}* → bertugas hari itu: *${k.orang.join(', ') || '(belum ada pembagian)'}*`,
    'Balas (reply) pesan ini dengan angka:',
    '*1* Denda — tulis nominal, contoh: *1 100rb*',
    '*2* Turunkan nilai — tulis poin, contoh: *2 5* (mengurangi skor KPI event → bonus berkurang)',
    '*3* Solusi / teguran saja — tulis catatan, contoh: *3 sudah ditegur*',
    '*0* Abaikan (komplain tidak valid)',
    '_Mau satu orang saja? Tambah namanya di akhir, contoh: *1 100rb Bima*. Denda wajib untuk kasus fatal (oyster busuk, merusak brand)._');
  return baris.join('\n');
}

async function nomorPenentu(ctx, event) {
  const [tim, kary] = await Promise.all([ctx.store.all('Tim Event'), ctx.store.all('Karyawan')]);
  const pic = tim.filter((o) => o.kode_event === event?.kode && o.peran === PERAN.PIC && aktif(o))
    .map((o) => kary.find((x) => sama(x.nama, o.nama))?.nomor_wa).filter(Boolean)
    .map((n) => String(n).replace(/\D/g, '').replace(/^0/, '62'));
  return [...new Set([...pic, ...(ctx.ownerIds || [])])];
}

// Dipanggil saat komplain baru: kirim pertanyaan ke PIC & owner. Mengembalikan [{nomor, text}].
export async function mulaiTindak(ctx, komplain, event, sekarang = new Date()) {
  if (!ctx.sesi) return [];
  const tanggal = String(komplain.waktu || '').slice(0, 10) || tanggalLokal(sekarang);
  const bagian = bagianKomplain(komplain.kategori, komplain.detail);
  const item = {
    id: komplain.id, kode: komplain.kode_event || event?.kode || '', tanggal, kategori: komplain.kategori, detail: komplain.detail,
    bagian, orang: bagian ? await orangBertugas(ctx, komplain.kode_event || event?.kode, tanggal, bagian) : [],
  };
  const keluar = [];
  for (const n of await nomorPenentu(ctx, event || { kode: item.kode })) {
    const s = ctx.sesi.get(kunciSesi(n)) || { antre: [] };
    s.antre.push(item);
    ctx.sesi.set(kunciSesi(n), s);
    // Hanya pertanyaan pertama yang dikirim; sisanya menyusul setelah dijawab.
    if (s.antre.length === 1) keluar.push({ nomor: n, text: teksTanya(item) });
  }
  return keluar;
}

export async function jumlahMenunggu(ctx) {
  let n = 0;
  for (const o of ctx.ownerIds || []) n = Math.max(n, ctx.sesi?.get(kunciSesi(o))?.antre?.length || 0);
  return n;
}

async function simpanTindakan(ctx, item, orang, { tindakan, nominal = '', poin = '', catatan = '', oleh, waktu }) {
  const urut = (await ctx.store.all('Tindakan Komplain')).length;
  let i = urut;
  for (const nama of orang) {
    i += 1;
    await ctx.store.append('Tindakan Komplain', {
      id: `TK${String(i).padStart(4, '0')}`, komplain_id: item.id, kode_event: item.kode, tanggal: item.tanggal, bagian: item.bagian || '',
      nama, tindakan, nominal, poin, catatan: catatan || `${item.kategori}: ${item.detail}`.slice(0, 280), oleh, status: STATUS.OK, dicatat: waktuLokal(waktu),
    });
    if (tindakan === 'DENDA') {
      await ctx.store.append('Denda', {
        tanggal: item.tanggal, kode_event: item.kode, nama, jumlah: nominal, jenis: 'Komplain pelanggan',
        alasan: `${item.kategori} (${item.bagian}): ${item.detail}`.slice(0, 300), oleh, status: STATUS.OK, dicatat: waktuLokal(waktu),
      });
    }
  }
}

// Jawaban PIC (reply ke pertanyaan "Tindakan komplain"). Mengembalikan balasan, atau null kalau bukan jawaban tindakan.
export async function jawabTindak(ctx, pesan) {
  if (!ctx.sesi || !pesan.pribadi) return null;
  const s = ctx.sesi.get(kunciSesi(pesan.senderId));
  if (!s?.antre?.length) return null;
  if (!/Tindakan komplain/i.test(pesan.kutipan?.teks || '')) return null;
  const teks = String(pesan.text || '').trim();
  const m = teks.match(/^([0-4])\b\s*(.*)$/s);
  if (!m) return [{ text: 'Balas dengan angka di awal, contoh: *1 100rb* (denda), *2 5* (turun nilai), *3 catatan*, *0* abaikan.' }];
  const angka = m[1];
  const sisa = m[2].trim();
  const item = s.antre[0];
  const lanjut = () => {
    s.antre.shift();
    if (s.antre.length) { ctx.sesi.set(kunciSesi(pesan.senderId), s); return [{ text: `Berikutnya:\n\n${teksTanya(s.antre[0])}` }]; }
    ctx.sesi.hapus(kunciSesi(pesan.senderId));
    return [];
  };
  const oleh = pesan.senderName || pesan.senderId;
  // Langkah memilih bagian (kalau bot belum yakin).
  if (!item.bagian) {
    if (angka === '0') return [{ text: '👌 Komplain diabaikan.' }, ...lanjut()];
    const bagian = BAGIAN_KOMPLAIN[Number(angka) - 1];
    if (!bagian) return [{ text: 'Pilih angka 1–4 (1 Pemanggang · 2 Getok · 3 Plating · 4 Kasir) atau 0 untuk abaikan.' }];
    item.bagian = bagian;
    item.orang = await orangBertugas(ctx, item.kode, item.tanggal, bagian);
    ctx.sesi.set(kunciSesi(pesan.senderId), s);
    return [{ text: teksTanya(item) }];
  }
  // Nama tertentu di akhir pesan: hanya orang itu.
  const timNama = item.orang;
  let orang = timNama;
  const sebut = timNama.filter((n) => new RegExp(`(^|\\s)${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|\\s|,)`, 'i').test(sisa));
  if (sebut.length) orang = sebut;
  const tanpaNama = sebut.reduce((t, n) => t.replace(new RegExp(n, 'ig'), ''), sisa).trim();
  if (angka === '0') return [{ text: '👌 Komplain diabaikan (tidak ada tindakan).' }, ...lanjut()];
  if (!orang.length) return [{ text: `⚠️ Belum ada pembagian tugas ${item.bagian} untuk hari itu. Tulis nama orangnya di akhir pesan, contoh: *${angka} ${angka === '1' ? '100rb' : angka === '2' ? '5' : 'catatan'} Bima*.` }];
  if (angka === '1') {
    const nominal = parseMoney(tanpaNama);
    if (!nominal || nominal < 1000) return [{ text: 'Tulis nominal dendanya, contoh: *1 100rb* (per orang).' }];
    await simpanTindakan(ctx, item, orang, { tindakan: 'DENDA', nominal, oleh, waktu: pesan.waktu });
    return [{ text: `💸 *Denda ${rupiah(nominal)}* untuk ${orang.join(', ')} (${item.bagian}). Masuk tab Denda, dipotong dari gaji pokok di *#gajian*.` }, ...lanjut()];
  }
  if (angka === '2') {
    const poin = Number((tanpaNama.match(/\d+(?:[.,]\d+)?/) || [])[0]?.replace(',', '.'));
    if (!(poin > 0 && poin <= 100)) return [{ text: 'Tulis poin penurunan nilai (1–100), contoh: *2 5*.' }];
    await simpanTindakan(ctx, item, orang, { tindakan: 'NILAI', poin, oleh, waktu: pesan.waktu });
    return [{ text: `📉 *Nilai turun ${poin} poin* untuk ${orang.join(', ')} (${item.bagian}). Mengurangi skor KPI event ${item.kode}, jadi bonusnya berkurang proporsional.` }, ...lanjut()];
  }
  if (angka === '3') {
    await simpanTindakan(ctx, item, orang, { tindakan: 'SOLUSI', catatan: tanpaNama || 'Ditegur / dibina', oleh, waktu: pesan.waktu });
    return [{ text: `📝 Dicatat: teguran/solusi untuk ${orang.join(', ')} (${item.bagian}).` }, ...lanjut()];
  }
  return [{ text: 'Balas angka 0–3 di awal pesan.' }];
}
