// Denda / penurunan nilai dengan kalimat biasa (tanpa #), diucapkan owner atau PIC di grup:
//   "denda 100.000 imam pemanggang oyster gosong"   |   "kasih denda 50rb @Imam karena telat buka booth"
//   "turunkan nilai bima 5 poin karena lupa foto"   |   "denda 200rb pemanggang gosong parah" (bagian -> orang yang bertugas hari itu)
// Bot menjawab "Oke, dicatat" dengan rinciannya (siapa, berapa, alasan, diputuskan siapa, tanggal, tempat) dan bertanya kalau ada
// yang kurang (nominal, siapa, alasan). Semua masuk tab Denda / Tindakan Komplain -> rincian di #gajian, rapor, dan #denda daftar.
import { tanggalLokal, waktuLokal, rupiah, parseMoney } from './util.js';
import { ambilTanggal } from './parsers.js';
import { STATUS } from './schema.js';
import { orangBertugas, BAGIAN_KOMPLAIN } from './tindakKomplain.js';
import { daftarPotongan, teksPotongan } from './potongan.js';

const balas = (text) => [{ text }];
const sama = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
const aktif = (r) => String(r.status || 'OK').toUpperCase() !== 'BATAL';
const kunci = (pesan) => `dendapintar:${pesan.groupId}:${pesan.senderId}`;
const KATA_BAGIAN = [['Pemanggang', /\b(pemanggang|pembakar|bakar)\b/i], ['Getok', /\b(getok|getokan)\b/i], ['Plating', /\bplating\b/i], ['Kasir', /\bkasir\b/i]];
const FILLER = /^(dan|rata|masing|denda|didenda|kasih|beri|kena|ada|untuk|karena|sebesar|senilai|ya|nih|dong|sih|gara|gara-gara|atas|rp|ke|buat|nilai|turunkan|kurangi|potong|poin|poinnya|oleh|si|yang|itu|ini|saja|aja|tolong|catat|dicatat|tanggal|tgl)$/i;

export const adalahDendaNatural = (t) => /^\s*(?:@\S+\s+)*(?:(?:kasih|beri|kena|ada|tolong)\s+)?(?:denda|didenda)\b/i.test(String(t || ''));
export const adalahNilaiTurunNatural = (t) => /^\s*(?:@\S+\s+)*(?:(?:turunkan|kurangi|potong)\s+nilai\b|nilai\s+\S+\s+(?:turun|dikurangi|dipotong)\b)/i.test(String(t || ''));
const tegasMenunjuk = (t) => /^\s*(?:@\S+\s+)*(?:kasih|beri|kena|tolong)\s+denda\b|\bdidenda\b|\buntuk\s+\S+/i.test(String(t || ''));

async function baca(ctx, tab) { try { return await ctx.store.all(tab); } catch { return []; } }

async function namaDariMention(ctx, n, karyawan) {
  const nomor = String(n).replace(/\D/g, '');
  const k = karyawan.find((x) => String(x.nomor_wa || '').replace(/\D/g, '').replace(/^0/, '62') === nomor);
  return k?.nama || ctx.sesi?.get?.(`kenal:${nomor}`)?.nama || '';
}

export async function bolehMenentukan(ctx, pesan, event) {
  if (ctx.ownerIds?.has(pesan.senderId)) return true;
  if (!event) return false;
  const [tim, kary] = await Promise.all([baca(ctx, 'Tim Event'), baca(ctx, 'Karyawan')]);
  return tim.some((o) => o.kode_event === event.kode && o.peran === 'PIC' && aktif(o)
    && kary.some((k) => sama(k.nama, o.nama) && String(k.nomor_wa || '').replace(/\D/g, '').replace(/^0/, '62') === pesan.senderId));
}

// Urai kalimat. Mengembalikan {nilai (denda/turun), jumlah/poin, kena[], bagian, alasan, tanggal, masing}.
async function uraikan(ctx, pesan, event, teksAsal, jenis) {
  const [tim, kary] = await Promise.all([baca(ctx, 'Tim Event'), baca(ctx, 'Karyawan')]);
  const anggota = tim.filter((t) => t.kode_event === event.kode && aktif(t) && t.peran !== 'PIC').map((t) => t.nama);
  const kenal = [...new Set([...anggota, ...kary.map((x) => x.nama)])];
  // tag WhatsApp -> nama
  const kena = [];
  for (const m of pesan.mentions || []) {
    const nama = await namaDariMention(ctx, m, kary);
    if (nama && !kena.some((x) => sama(x, nama))) kena.push(nama);
  }
  let teks = String(teksAsal).replace(/@\d{5,}/g, ' ');
  const hariIni = tanggalLokal(pesan.waktu);
  const tg = ambilTanggal(teks, hariIni, { mulai: event.mulai, selesai: event.selesai });
  const tanggal = tg?.tanggal || hariIni;
  if (tg?.tanggal) teks = tg.sisa;
  let jumlah = 0; let poin = 0;
  if (jenis === 'DENDA') jumlah = parseMoney(teks) || 0;
  else poin = Number((String(teks).replace(/\d[\d.,]*\s*(rb|ribu|k|jt|juta)\b/ig, ' ').match(/\b\d+(?:[.,]\d+)?\b/) || [])[0]?.replace(',', '.')) || 0;
  const kata = teks.replace(/[\d.,]+\s*(rb|ribu|k|jt|juta)?/ig, ' ').split(/[\s,&:;()]+/).filter(Boolean);
  const sisa = [];
  let bagian = '';
  for (const k of kata) {
    const n = kenal.find((x) => sama(x, k)) || (k.length >= 3 ? kenal.find((x) => String(x).toLowerCase().startsWith(k.toLowerCase())) : null);
    if (n) { if (!kena.some((x) => sama(x, n))) kena.push(n); continue; }
    const b = KATA_BAGIAN.find(([, re]) => re.test(k));
    if (b) { bagian = bagian || b[0]; continue; }
    if (FILLER.test(k)) continue;
    sisa.push(k);
  }
  // Bagian tanpa nama -> orang yang bertugas di bagian itu pada tanggal tsb.
  let dariBagian = false;
  if (!kena.length && bagian) {
    for (const n of await orangBertugas(ctx, event.kode, tanggal, bagian)) kena.push(n);
    dariBagian = kena.length > 0;
  }
  // Bagian dari pembagian tugas kalau hanya nama yang disebut.
  if (!bagian && kena.length === 1) {
    for (const b of BAGIAN_KOMPLAIN) if ((await orangBertugas(ctx, event.kode, tanggal, b)).some((x) => sama(x, kena[0]))) { bagian = b; break; }
  }
  return { jumlah, poin, kena, bagian, dariBagian, alasan: sisa.join(' ').trim(), tanggal, masing: /masing/i.test(teksAsal), adaPenunjuk: kena.length > 0 };
}

async function simpan(ctx, pesan, event, jenis, d) {
  const oleh = pesan.senderName || pesan.senderId;
  const per = jenis === 'DENDA' ? (d.masing || d.kena.length === 1 ? d.jumlah : Math.round(d.jumlah / d.kena.length / 100) * 100) : 0;
  const alasan = d.alasan || 'kelalaian';
  const baris = [];
  for (const nama of d.kena) {
    if (jenis === 'DENDA') {
      await ctx.store.append('Denda', {
        tanggal: d.tanggal, kode_event: event.kode, nama, jumlah: per, jenis: 'Denda owner/PIC',
        alasan: `${alasan}${pesan.adaFoto ? ' (ada foto bukti di grup)' : ''}${d.kena.length > 1 && !d.masing ? ` – dibagi rata ${d.kena.length} orang dari ${rupiah(d.jumlah)}` : ''}`,
        oleh, status: STATUS.OK, dicatat: waktuLokal(pesan.waktu), bagian: d.bagian, tempat: event.kota || '',
      });
    } else {
      const urut = (await ctx.store.all('Tindakan Komplain')).length + 1;
      await ctx.store.append('Tindakan Komplain', {
        id: `TK${String(urut).padStart(4, '0')}`, komplain_id: '', kode_event: event.kode, tanggal: d.tanggal, bagian: d.bagian, nama,
        tindakan: 'NILAI', nominal: '', poin: d.poin, catatan: alasan, oleh, status: STATUS.OK, dicatat: waktuLokal(pesan.waktu),
      });
    }
  }
  const siapa = d.kena.map((n) => `*${n}*`).join(', ');
  const rinci = [
    `✅ *Oke, dicatat.* ${jenis === 'DENDA' ? `Denda *${rupiah(per)}*${d.kena.length > 1 ? ' per orang' : ''}` : `Nilai turun *${d.poin} poin*`} untuk ${siapa}${d.bagian ? ` (${d.bagian}${d.dariBagian ? ', yang bertugas hari itu' : ''})` : ''}.`,
    `📝 Alasan: ${alasan}`,
    `👤 Diputuskan: ${oleh} · 📅 ${d.tanggal} · 📍 ${event.kota || event.kode} (${event.kode})`,
  ];
  rinci.push(jenis === 'DENDA'
    ? '_Dipotong dari gaji pokok di *#gajian*, dan tampil di rincian gaji serta rapor KPI orangnya. Lihat semua: *#denda daftar*. Salah? Ubah Status jadi BATAL di tab Denda._'
    : '_Mengurangi skor KPI event ini, jadi bonusnya berkurang proporsional. Tampil di rapor KPI. Salah? Ubah Status jadi BATAL di tab Tindakan Komplain._');
  baris.push(...rinci);
  return balas(baris.join('\n'));
}

function pertanyaan(d, jenis) {
  const rangkum = `${jenis === 'DENDA' ? 'denda' : 'turun nilai'}${d.jumlah ? ` ${rupiah(d.jumlah)}` : ''}${d.poin ? ` ${d.poin} poin` : ''}${d.kena.length ? ` untuk ${d.kena.join(', ')}` : ''}${d.alasan ? ` – ${d.alasan}` : ''}`;
  if (jenis === 'DENDA' && !d.jumlah) return `🤔 Saya tangkap: ${rangkum}.\nBerapa nominal dendanya? (contoh: *100rb*)`;
  if (jenis !== 'DENDA' && !d.poin) return `🤔 Saya tangkap: ${rangkum}.\nTurun berapa poin? (contoh: *5*)`;
  if (!d.kena.length) return `🤔 Saya tangkap: ${rangkum}.\nUntuk siapa? Sebut nama atau bagiannya (pemanggang / getok / plating / kasir).`;
  if (!d.alasan) return `🤔 Saya tangkap: ${rangkum}.\nAlasannya apa? (supaya tercatat di rincian gaji dan rapor)`;
  return null;
}

// Pesan baru yang diawali "denda ..." / "turunkan nilai ...". Mengembalikan balasan, atau null kalau bukan urusan ini.
export async function prosesDendaNatural(ctx, pesan, event, teks) {
  if (!ctx.sesi || !event) return null;
  const jenis = adalahDendaNatural(teks) ? 'DENDA' : adalahNilaiTurunNatural(teks) ? 'NILAI' : null;
  if (!jenis) return null;
  if (!(await bolehMenentukan(ctx, pesan, event))) return null;
  const d = await uraikan(ctx, pesan, event, teks, jenis);
  // "denda parkir 20rb" tanpa orang/bagian = pengeluaran biasa, bukan denda karyawan.
  if (!d.adaPenunjuk && !bagianAda(teks) && !tegasMenunjuk(teks) && jenis === 'DENDA') return null;
  const tanya = pertanyaan(d, jenis);
  if (tanya) {
    ctx.sesi.set(kunci(pesan), { jenis, d, event: event.kode, waktu: Date.now() });
    return balas(`${tanya}\n_(balas langsung, atau ketik *batal*)_`);
  }
  return simpan(ctx, pesan, event, jenis, d);
}
const bagianAda = (t) => KATA_BAGIAN.some(([, re]) => re.test(String(t || '')));

// Jawaban atas pertanyaan klarifikasi di atas (pengirim & chat yang sama).
export async function lanjutDendaNatural(ctx, pesan, event, teks) {
  const s = ctx.sesi?.get(kunci(pesan));
  if (!s || !event || s.event !== event.kode || !teks) return null;
  if (/^\s*(batal|tidak jadi|gak jadi|nggak jadi)\s*$/i.test(teks)) { ctx.sesi.hapus(kunci(pesan)); return balas('👌 Dibatalkan, tidak ada yang dicatat.'); }
  const d = s.d;
  const jenis = s.jenis;
  if (jenis === 'DENDA' && !d.jumlah) {
    const n = parseMoney(teks);
    if (!n) return balas('Tulis nominalnya, contoh: *100rb*.');
    d.jumlah = n;
  } else if (jenis !== 'DENDA' && !d.poin) {
    const n = Number((teks.match(/\d+(?:[.,]\d+)?/) || [])[0]?.replace(',', '.'));
    if (!(n > 0 && n <= 100)) return balas('Tulis poinnya (1–100), contoh: *5*.');
    d.poin = n;
  } else if (!d.kena.length) {
    const u = await uraikan(ctx, pesan, event, `${jenis === 'DENDA' ? 'denda' : 'nilai'} ${teks}`, jenis);
    if (!u.kena.length) return balas('Nama atau bagiannya belum ketemu. Sebut nama karyawan, atau bagian: pemanggang / getok / plating / kasir.');
    d.kena = u.kena; d.bagian = d.bagian || u.bagian; d.dariBagian = u.dariBagian;
    if (u.alasan && !d.alasan) d.alasan = u.alasan;
  } else if (!d.alasan) {
    d.alasan = teks.trim().slice(0, 250);
  }
  const tanya = pertanyaan(d, jenis);
  if (tanya) { ctx.sesi.set(kunci(pesan), { ...s, d, waktu: Date.now() }); return balas(tanya); }
  ctx.sesi.hapus(kunci(pesan));
  return simpan(ctx, pesan, event, jenis, d);
}

// #denda daftar [nama]: semua denda & penurunan nilai di event ini, lengkap dengan tanggal, tempat, alasan, dan yang memutuskan.
export async function daftarDenda(ctx, event, nama = '') {
  const [absensi, denda, tindakan, tim] = await Promise.all([baca(ctx, 'Absensi'), baca(ctx, 'Denda'), baca(ctx, 'Tindakan Komplain'), baca(ctx, 'Tim Event')]);
  const orang = [...new Set([...tim.filter((t) => t.kode_event === event.kode && aktif(t)).map((t) => t.nama), ...denda.filter((x) => x.kode_event === event.kode).map((x) => x.nama)])]
    .filter((n) => !nama || String(n).toLowerCase().startsWith(String(nama).toLowerCase()));
  const baris = [`📒 *Denda & penurunan nilai ${event.kode}* (${event.kota || ''})`];
  let total = 0; let ada = false;
  for (const n of orang) {
    const p = daftarPotongan({ absensi, denda, tindakan }, event, n);
    if (!p.length) continue;
    ada = true;
    const sub = p.reduce((t, x) => t + x.nominal, 0);
    total += sub;
    baris.push('', `*${n}*${sub ? ` — total denda ${rupiah(sub)}` : ''}`, ...p.map((x) => `• ${teksPotongan(x, { rupiah })}`));
  }
  if (!ada) baris.push('', 'Belum ada denda atau penurunan nilai.');
  else baris.push('', `*Total denda semua: ${rupiah(total)}*`);
  return balas(baris.join('\n'));
}
