// Chatbot pelanggan (chat pribadi ke nomor bot dari orang yang BUKAN owner/karyawan).
// Menjawab: cara pesan, harga & stok, status pesanan (kode CPS-… atau otomatis dari nomor pengirim), pembayaran, pengiriman/PO,
// jadwal event, dan "bicara dengan admin". Pesan yang tidak dikenali dibiarkan (bot diam) supaya admin manusia bisa membalas;
// setelah pelanggan meminta admin, bot diam 12 jam di chat itu dan owner diberi tahu.
// Pemesanan lewat chat: kalimat seperti "mau 2 paket 50 kg pakai styrofoam" dipahami; bot menanyakan kemasan (karung gratis / styrofoam berbayar),
// memberi ringkasan + total, dan tautan keranjang yang sudah terisi. Obrolan bebas dijawab Claude kalau ctx.llm terpasang (ANTHROPIC_API_KEY).
import { aturToko, ST, POLA_KODE, rp, nomor62, linkPesanan, kgProduk, buatPesananDariChat, tandaiBuktiChat, biayaStyro, MIN_KG_KARUNG, MAKS_KG_HARGA_TETAP } from './toko.js';
import { serahKeAdmin, BISU_JAM } from './csAdmin.js';
import { tanggalLokal } from './util.js';

const balas = (text) => [{ text }];
const baca = async (ctx, tab) => { try { return await ctx.store.all(tab); } catch { return []; } };
const JAM = 3600 * 1000;
const norm = (t) => ` ${String(t || '').toLowerCase().replace(/[^a-z0-9\s-]/g, ' ').replace(/\s+/g, ' ').trim()} `;
// Kata pendek (≤3 huruf) harus persis; kata lain cocok dari awal kata, jadi "bayarnya"/"transfernya"/"dikirimnya" ikut terbaca.
const ada = (t, ...kata) => kata.some((k) => (k instanceof RegExp ? k.test(t) : k.includes(' ') ? t.includes(` ${k}`) : (k.length <= 3 ? t.includes(` ${k} `) : t.includes(` ${k}`))));

export async function adalahStaf(ctx, senderId) {
  const n = nomor62(senderId);
  if ([...(ctx.ownerIds || [])].some((o) => nomor62(o) === n)) return true;
  return (await baca(ctx, 'Karyawan')).some((k) => k.nomor_wa && nomor62(k.nomor_wa) === n);
}

function menu(a) {
  return ['Halo kak 👋 Selamat datang di *Cheesy Pen Shells*! Saya bot admin. Balas angka atau tulis pertanyaannya ya:', '',
    '1️⃣ Cara pesan', '2️⃣ Harga & stok oyster fresh', '3️⃣ Cek status pesanan', '4️⃣ Pembayaran', '5️⃣ Pengiriman & PO', '6️⃣ Jadwal event / booth', '7️⃣ Bicara dengan admin', '',
    `🛒 Pesan online: ${a.urlUtama}`, `🏪 Resto / reseller / jumlah besar: ${a.urlDistributor}`].join('\n');
}
const caraPesan = (a) => ['🛒 *Cara pesan oyster fresh*', `1. Buka ${a.urlUtama} lalu pilih menu di *Menu Delivery* (oyster fresh mentah untuk dimakan di rumah).`, '2. Masukkan ke keranjang, isi nama, HP aktif, alamat lengkap dan patokan.',
  `3. Transfer sesuai nominal yang muncul (ada *kode unik* di 3 digit terakhir) ke ${a.bank} ${a.rekening} a.n. ${a.atasNama}.`, '4. Unggah foto bukti transfer di halaman yang sama.',
  `5. Admin cek, pesanan masuk antrean *PO ${a.poHari}*, lalu dikirim lewat kurir instan dengan link pantau.`, '',
  `🏪 *Resto / reseller / industri* (paket 10, 50, 100 kg, harga distributor): ${a.urlDistributor}`, '', 'Bingung? Tulis *admin* untuk dibantu langsung.'].join('\n');
const pembayaran = (a) => [`💳 *Pembayaran*`, `${a.bank} *${a.rekening}* a.n. ${a.atasNama}`, 'Nominal transfer harus *persis* seperti yang tampil di halaman pembayaran (termasuk kode unik 3 digit terakhir), jangan dibulatkan. Lalu unggah bukti transfernya di halaman pesanan.',
  `Belum pesan? ${a.urlUtama}`].join('\n');
const pengiriman = (a) => [`🚚 *Pengiriman & PO*`, `Pesanan dikumpulkan dulu *PO ${a.poHari}* setelah pembayaran diverifikasi, supaya oysternya segar.`, 'Dikirim lewat kurir instan (Grab / Gojek) dan Anda mendapat *link pantau*. Mohon alamat detail + patokan jelas dan HP aktif karena kurir akan menelepon.',
  'Ongkir mengikuti tarif kurir dan dikonfirmasi admin.'].join('\n');

async function teksProduk(ctx, a) {
  const p = (await baca(ctx, 'Produk')).filter((x) => String(x.aktif || '').toLowerCase() !== 'tidak').sort((x, y) => (Number(x.urut) || 99) - (Number(y.urut) || 99));
  if (!p.length) return `Katalog sedang disiapkan. Lihat di ${a.urlUtama}`;
  const baris = (daftar) => daftar.map((x) => {
    const stok = String(x.stok ?? '').trim();
    const st = Number(x.harga) > 0 ? (stok === '' ? 'tersedia' : Number(stok) > 0 ? `tersedia (sisa ${stok})` : 'habis') : 'segera dibuka';
    return `• *${x.nama}*: ${Number(x.harga) > 0 ? rp(x.harga) : 'harga segera diumumkan'} / ${x.satuan || 'paket'} · ${st}`;
  });
  const biasa = p.filter((x) => !/distributor/i.test(x.kategori)), dist = p.filter((x) => /distributor/i.test(x.kategori));
  return [`🦪 *Oyster Fresh (pembeli biasa)*`, ...baris(biasa), '', `Pesan: ${a.urlUtama}`,
    ...(dist.length ? ['', `🏪 *Distributor (resto / reseller / industri)*`, ...baris(dist), '', `Pesan: ${a.urlDistributor}`] : [])].join('\n');
}

async function teksEvent(ctx, a) {
  const hari = tanggalLokal(new Date());
  const ev = (await baca(ctx, 'Event')).filter((e) => e.status !== 'BATAL' && e.kota && String(e.selesai || e.mulai) >= hari).sort((x, y) => String(x.mulai).localeCompare(String(y.mulai))).slice(0, 4);
  if (!ev.length) return 'Jadwal event berikutnya segera diumumkan. Ikuti Instagram *@cheesypenshells* ya 🙏';
  const tgl = (s) => String(s).slice(8, 10).replace(/^0/, '') + '/' + String(s).slice(5, 7).replace(/^0/, '');
  return ['📍 *Kami ada di sini*', ...ev.map((e) => `• ${e.kota} · ${tgl(e.mulai)} – ${tgl(e.selesai || e.mulai)}${e.mulai <= hari ? ' (sedang buka)' : ''}`), '', 'Menu event (oyster bakar) dibeli langsung di booth.'].join('\n');
}

function statusTeks(r, a) {
  const petunjuk = {
    [ST.BAYAR]: `Silakan transfer *${rp(r.total)}* (3 digit terakhir *${String(Number(r.total) % 1000).padStart(3, '0')}*) ke ${a.bank} ${a.rekening} a.n. ${a.atasNama}, lalu unggah bukti di link di bawah.${r.catatan_admin ? `\n⚠️ Catatan admin: ${r.catatan_admin}` : ''}`,
    [ST.VERIF]: 'Bukti transfer sudah kami terima dan sedang dicek admin.',
    [ST.PO]: `Pembayaran terverifikasi ✅ Pesanan masuk antrean PO ${a.poHari}, kami kabari saat dikirim.`,
    [ST.KIRIM]: `Sedang dikirim lewat ${r.kurir || 'kurir instan'}.${r.link_kirim ? `\n📍 Pantau: ${r.link_kirim}` : ''}\nMohon HP tetap aktif.`,
    [ST.SELESAI]: 'Pesanan selesai. Terima kasih sudah order! 🙏',
    [ST.BATAL]: `Pesanan dibatalkan.${r.catatan_admin ? ` ${r.catatan_admin}` : ''}`,
  }[r.status] || '';
  return [`📦 *${r.kode}* · *${r.status}*`, `🧾 ${r.ringkas}`, `💰 ${rp(r.total)}`, petunjuk, `🔗 ${linkPesanan(a, r)}`].filter(Boolean).join('\n');
}

async function cekStatus(ctx, pesan, a, teksAsli) {
  const orders = await baca(ctx, 'Pesanan Online');
  const kode = (String(teksAsli).match(POLA_KODE) || [])[0]?.toUpperCase();
  const nomor = nomor62(pesan.senderId);
  if (kode) {
    const r = orders.find((o) => String(o.kode).toUpperCase() === kode);
    const hp4 = (String(teksAsli).replace(POLA_KODE, ' ').match(/\b\d{4}\b/) || [])[0];
    if (!r) return `Pesanan ${kode} tidak ditemukan. Cek lagi kodenya ya.`;
    if (nomor62(r.hp) !== nomor && String(r.hp).slice(-4) !== hp4) return `Untuk keamanan, tulis kode pesanan beserta 4 digit terakhir HP pemesan, contoh: *${kode} 1234*`;
    return statusTeks(r, a);
  }
  const milik = orders.filter((o) => nomor62(o.hp) === nomor).sort((x, y) => String(y.waktu).localeCompare(String(x.waktu))).slice(0, 3);
  if (!milik.length) return `Belum ada pesanan atas nomor ini. Kalau memesan dengan nomor lain, kirim kode pesanannya (contoh *CPS-261205-K7M2*) dan 4 digit terakhir HP pemesan. Pesan baru: ${a.urlToko}`;
  return milik.map((r) => statusTeks(r, a)).join('\n\n');
}

// ---------- pemesanan lewat chat ----------
const TINGKAT = [100, 50, 10];
const KEMASAN_S = ['styro', 'styrofoam', 'sterofoam', 'stereofoam', 'gabus'];
const KEMASAN_K = ['karung', 'goni', 'sak'];
// Kata eksplisit (styrofoam / karung) atau ungkapan "yang aman" / "yang gratis". Kata lepas seperti "gratis" (mis. "ongkir gratis?") tidak dianggap pilihan kemasan.
export const bacaKemasanChat = (t) => (ada(t, ...KEMASAN_S) || /(yang|paling) aman/.test(t) ? 's' : ada(t, ...KEMASAN_K) || /yang (gratis|hemat|murah)/.test(t) ? 'k' : '');
const sebutKemasan = (k) => (k === 's' ? 'styrofoam' : 'karung');

// "2 paket 50 kg", "mau 150 kg" (= 1×100 + 1×50), "50 kg 3 paket" -> [{ kg, qty }] ; paketTidakAda = jumlah kg yang tidak cocok dengan paket
export function bacaItemChat(t) {
  const item = new Map(), tidak = [];
  let dekomposisi = false;
  for (const m of String(t).matchAll(/(?:(\d+)\s*(?:paket|pak|box|dus)\s*)?(\d+)\s*kg(?:\s*(?:x|sebanyak)?\s*(\d+)\s*(?:paket|pak|box|dus))?/g)) {
    const kg = Number(m[2]);
    const qty = Math.max(1, Math.min(20, Number(m[1] || m[3]) || 1));
    if (TINGKAT.includes(kg)) item.set(kg, (item.get(kg) || 0) + qty);
    else if (kg >= 10 && kg % 10 === 0 && !m[1] && !m[3]) {
      let sisa = kg;
      for (const tk of TINGKAT) { const n = Math.floor(sisa / tk); if (n) { item.set(tk, (item.get(tk) || 0) + n); sisa -= n * tk; } }
      dekomposisi = true;
    } else tidak.push(kg);
  }
  return { item: [...item].map(([kg, qty]) => ({ kg, qty })).sort((x, y) => y.kg - x.kg), tidak, dekomposisi };
}

async function paketDistributor(ctx) {
  return (await baca(ctx, 'Produk')).filter((p) => /distributor/i.test(p.kategori) && String(p.aktif || '').toLowerCase() !== 'tidak' && kgProduk(p) > 0);
}

const infoHargaStyro = (a) => `+${rp(a.styroHarga10)} untuk 10 kg, +${rp(a.styroHarga)} untuk ${a.styroPerKg} kg, +${rp(a.styroHarga * 2)} untuk 100 kg (berlaku kelipatan)`;

function hitungPesanChat(draft, paket, a) {
  const baris = [];
  let subtotal = 0, biaya = 0, tanpaHarga = false;
  for (const it of draft.items) {
    const p = paket.find((x) => kgProduk(x) === it.kg);
    if (!p || !(Number(p.harga) > 0)) { tanpaHarga = true; baris.push({ ...it, p, harga: 0 }); continue; }
    const sb = draft.kemasan === 's' ? biayaStyro(it.kg * it.qty, a) : { styro: 0, biaya: 0 };
    const styro = sb.styro;
    subtotal += Number(p.harga) * it.qty; biaya += sb.biaya;
    baris.push({ ...it, p, harga: Number(p.harga) * it.qty, styro });
  }
  return { baris, subtotal, biaya, tanpaHarga };
}

const teksTanyaKemasan = (draft, hit, a) => [
  `Siap kak 🙏 Ringkasannya: ${hit.baris.map((b) => `${b.qty} paket ${b.kg} kg${b.harga ? ` (${rp(b.harga)})` : ''}`).join(' + ')}.`, '',
  'Mau dikemas pakai apa?',
  '1️⃣ *Karung*: gratis, tapi ada risiko oyster rusak kalau perjalanan jauh dan siang hari.',
  `2️⃣ *Styrofoam*: ${infoHargaStyro(a)} (untuk pesanan ini +${rp(hit.baris.reduce((n, b) => n + biayaStyro(b.kg * b.qty, a).biaya, 0))}), lebih aman untuk perjalanan jauh.`, '',
  'Balas *1* atau *2* (atau tulis karung / styrofoam). Kalau tujuannya jauh atau dikirim siang hari, saya sarankan *styrofoam*. Ragu? Tulis *admin*.'].join('\n');

function teksRingkasChat(draft, hit, a) {
  const kode = { 100: 'FRESH-100', 50: 'FRESH-50', 10: 'FRESH-10' };
  const i = draft.items.map((it) => `${kode[it.kg]}:${it.qty}:${draft.kemasan}`).join(',');
  const link = `${a.urlToko}#/keranjang?i=${i}`;
  return ['📦 *Ringkasan pesanan*',
    ...hit.baris.map((b) => `• ${b.qty}× ${b.p.nama} = ${rp(b.harga)}${draft.kemasan === 's' ? ` (${b.styro} styrofoam)` : ''}`),
    `Kemasan: *${sebutKemasan(draft.kemasan)}*${draft.kemasan === 's' ? ` (+${rp(hit.biaya)})` : ' (gratis; risiko rusak di perjalanan jauh / siang hari)'}`,
    `Perkiraan total: *${rp(hit.subtotal + hit.biaya)}* (belum termasuk kode unik Rp 1–199 dan ongkir kurir)`, '',
    '👉 Balas *lanjut* kalau mau saya bantu selesaikan pesanannya langsung di chat ini (saya tanyakan nama, alamat, lalu kirim nomor rekening).',
    `Atau selesaikan sendiri di sini (keranjang sudah terisi):\n${link}`, '',
    'Mau ubah jumlah atau kemasan? Tulis saja, misalnya "ganti jadi 3 paket" atau "pakai styrofoam". Mau bicara dengan admin? Tulis *admin*.'].join('\n');
}

const teksTentangKemasan = (a) => ['📦 *Pilihan kemasan paket distributor*',
  `• *Karung*: gratis, khusus pembelian minimal ${MIN_KG_KARUNG} kg (di bawah itu wajib styrofoam). Ada risiko oyster rusak kalau perjalanan jauh dan siang hari.`,
  `• *Styrofoam*: ${infoHargaStyro(a)}, lebih aman untuk perjalanan jauh.`, '',
  'Saran: tujuan dekat dan dikirim pagi → karung cukup. Tujuan jauh / siang hari → styrofoam. Mau langsung pesan? Tulis contoh: *mau 2 paket 50 kg pakai styrofoam*.'].join('\n');

// ---------- obrolan bebas (Claude), hanya kalau ctx.llm terpasang ----------
async function promptAsisten(ctx, a, nomor) {
  const produk = (await baca(ctx, 'Produk')).filter((p) => String(p.aktif || '').toLowerCase() !== 'tidak');
  const baris = produk.map((p) => `- ${p.nama} [${p.kategori}]: ${Number(p.harga) > 0 ? rp(p.harga) : 'harga belum diumumkan'} / ${p.satuan}${String(p.stok ?? '').trim() === '' ? '' : `, stok ${p.stok}`}`).join('\n');
  const milik = (await baca(ctx, 'Pesanan Online')).filter((o) => nomor62(o.hp) === nomor).sort((x, y) => String(y.waktu).localeCompare(String(x.waktu))).slice(0, 3);
  return [
    'Kamu adalah asisten admin WhatsApp Cheesy Pen Shells (oyster bakar keliling bazaar + oyster fresh yang dikirim). Jawab dalam bahasa Indonesia yang ramah, santai tapi sopan, panggil pelanggan "kak". Singkat (maksimal 5 kalimat), boleh pakai emoji secukupnya.',
    'FAKTA TOKO (jangan mengarang di luar ini):',
    baris || '(katalog sedang disiapkan)',
    `- Karung hanya untuk pembelian minimal 50 kg; di bawah 50 kg wajib styrofoam. Pembelian di atas 100 kg atau langganan bulanan/stok: harga bisa dinegosiasikan, arahkan ke admin ([[ADMIN]]).`,
    `- Kemasan paket distributor 10/50/100 kg: karung gratis (risiko oyster rusak kalau perjalanan jauh dan siang hari) atau styrofoam ${infoHargaStyro(a)} (lebih aman).`,
    '- Oyster yang dijual sekarang adalah oyster WILD: dicari langsung nelayan kami di perairan Brebes yang jernih dan penuh hutan mangrove; Cheesy Pen Shells punya tambak sendiri. Oyster FARM akan keluar nanti: dari bibit pilihan, dibudidayakan dengan sistem flip cage (metode budidaya paling modern), hasilnya bentuk sama dan seragam, cangkang lebih kuat dan lebih bersih, harga lebih mahal; belum ada tanggal rilis, arahkan yang berminat ke admin.',
    '- Harga oyster distributor mulai Rp 22.500 per kg (di atas 100 kg bisa nego), minimal order 10 kg. Estimasi 50–70 biji per 10 kg (ukuran besar, 5–7 biji per kg). Kategori 1 = 10 kg, kategori 2 = 50 kg, kategori 3 = 100 kg atau lebih.',
    `- Pemesanan dikumpulkan PO ${a.poHari}, dikirim lewat kurir instan (Grab/Gojek) dengan link pantau; ongkir mengikuti tarif kurir dan dikonfirmasi admin.`,
    `- Pembayaran transfer ke ${a.bank} ${a.rekening} a.n. ${a.atasNama}; total ada kode unik 3 digit terakhir; kirim foto bukti transfer langsung di chat ini atau unggah di halaman pesanan.`,
    `- Pembeli biasa pesan di ${a.urlUtama}. Resto/reseller/industri di ${a.urlDistributor}.`,
    milik.length ? `PESANAN PELANGGAN INI (data nyata, boleh disebut):\n${milik.map((o) => `- ${o.kode}: ${o.ringkas}, total ${rp(o.total)}, status ${o.status}${o.link_kirim ? `, link pantau ${o.link_kirim}` : ''}`).join('\n')}` : 'Pelanggan ini belum punya pesanan.',
    'ATURAN: jangan menjanjikan harga, stok, diskon, atau jadwal yang tidak ada di fakta. Kalau pelanggan ingin memesan paket 10/50/100 kg, bantu pilih jumlah dan kemasan, lalu arahkan menulis contoh "mau 2 paket 50 kg pakai styrofoam" agar sistem membuatkan ringkasan dan membantu sampai pembayaran di chat.',
    'Jika pertanyaan butuh manusia (komplain, negosiasi harga, kontrak/reseller khusus, pengiriman luar biasa, atau kamu tidak yakin), katakan akan diteruskan ke admin dan akhiri jawaban dengan tanda [[ADMIN]] di baris terakhir.',
  ].join('\n');
}

async function obrolBebas(ctx, pesan, a, sesi, simpan, sekarang) {
  if (!ctx.llm) return null;
  const hari = tanggalLokal(new Date(sekarang));
  const pakai = sesi.llmHari?.tgl === hari ? sesi.llmHari.n : 0;
  if (pakai >= 25) return null;                                   // batas harian per pelanggan (kendali biaya)
  const riwayat = [...(sesi.riwayat || []), { role: 'user', content: String(pesan.text).slice(0, 600) }].slice(-8);
  while (riwayat.length && riwayat[0].role !== 'user') riwayat.shift();
  let teks;
  try { teks = await ctx.llm({ sistem: await promptAsisten(ctx, a, nomor62(pesan.senderId)), riwayat }); } catch { return null; }
  if (!teks) return null;
  const serah = /\[\[ADMIN\]\]/.test(teks);
  teks = teks.replace(/\[\[ADMIN\]\]/g, '').trim();
  simpan({ riwayat: [...riwayat, { role: 'assistant', content: teks.slice(0, 600) }].slice(-8), llmHari: { tgl: hari, n: pakai + 1 }, sapa: sekarang, ...(serah ? { bisu: sekarang + BISU_JAM * JAM, draf: null } : {}) });
  const keluar = [{ text: teks }];
  if (serah) keluar.push(...serahKeAdmin(ctx, pesan.senderId, { alasan: `Claude menyerahkan ke admin. Jawaban bot: ${teks.slice(0, 150)}`, pesan: pesan.text, sekarang }));
  return keluar;
}

// ---------- bukti transfer lewat foto ----------
async function terimaFoto(ctx, pesan, a, nomor, simpan, sekarang) {
  const r = await tandaiBuktiChat(ctx, nomor, new Date(sekarang));
  let buffer = null;
  try { buffer = pesan.ambilFoto ? await pesan.ambilFoto() : null; } catch { buffer = null; }
  if (!r) {
    // Foto di luar urusan pembayaran (mis. foto keluhan): diteruskan ke owner dengan tanda 🆘.
    simpan({ bisu: sekarang + BISU_JAM * JAM, sapa: sekarang });
    const keluar = [{ text: 'Terima kasih kak, fotonya sudah kami terima dan kami teruskan ke admin ya 🙏 Admin akan membalas langsung di chat ini.' }];
    for (const o of serahKeAdmin(ctx, nomor, { alasan: 'Pelanggan mengirim foto (bukan bukti transfer untuk pesanan yang menunggu bayar)', pesan: pesan.text || '(foto)', sekarang })) keluar.push(buffer ? { ...o, gambar: { buffer, namaFile: 'foto-pelanggan.jpg' } } : o);
    return keluar;
  }
  simpan({ sapa: sekarang });
  const keluar = [{ text: `✅ Bukti transfer pesanan *${r.kode}* sudah kami terima kak, terima kasih 🙏\nAdmin akan mencocokkan nominal *${rp(r.total)}* dengan mutasi rekening. Begitu terkonfirmasi, saya kabari di sini dan pesanan masuk antrean PO ${a.poHari}.` }];
  for (const o of ctx.ownerIds || []) {
    keluar.push({ nomor: o, text: [`💳 *Bukti transfer masuk lewat chat WhatsApp* ${r.kode}`, `👤 ${r.nama} · ${r.hp}`, `💰 Cek mutasi ${a.bank}: *${rp(r.total)}* (3 digit terakhir *${String(Number(r.total) % 1000).padStart(3, '0')}*)`, buffer ? '' : '⚠️ Fotonya tidak bisa diunduh bot; minta pelanggan kirim ulang.', `Kalau uangnya sudah masuk: *#pesanan verif ${r.kode}* · kalau tidak sesuai: *#pesanan tolak ${r.kode} alasan*`].filter(Boolean).join('\n'), ...(buffer ? { gambar: { buffer, namaFile: `bukti-${r.kode}.jpg` } } : {}) });
  }
  return keluar;
}

// ---------- langkah pemesanan di chat: nama -> alamat -> patokan -> konfirmasi -> buat pesanan ----------
const YA = /^ ?(ya|iya|yap|yoi|ok|oke|okey|betul|benar|siap|gas|lanjut|buat|setuju|boleh|mau) ?\w{0,8} ?$/;

async function langkahPesan(ctx, pesan, a, draf, t, asli, simpan, sekarang, nomor) {
  if (/^ ?(batal|cancel|stop|ga jadi|gak jadi|nggak jadi|tidak jadi) ?$/.test(t)) { simpan({ draf: null }); return balas('Baik kak, pesanannya tidak jadi dibuat 🙏 Kalau mau pesan lagi, tulis saja kebutuhannya, contoh: *mau 2 paket 50 kg pakai styrofoam*.'); }
  if (ada(t, 'admin')) return null;
  const d = { ...draf, data: { ...draf.data }, waktu: sekarang };
  const bersih = (x, m) => String(x).replace(/\s+/g, ' ').trim().slice(0, m);
  const paket = await paketDistributor(ctx);
  const hit = hitungPesanChat(d, paket, a);
  if (d.langkah === 'nama') {
    const nama = bersih(asli, 60);
    if (nama.length < 2 || /\d{5,}/.test(nama)) return balas('Mohon tulis nama penerima ya kak 🙏');
    d.data.nama = nama;
    // Nomor pengirim kadang disembunyikan WhatsApp (ID non-telepon): tanyakan nomor HP aktif untuk kurir.
    if (!/^62\d{8,13}$/.test(nomor)) { d.langkah = 'hp'; simpan({ draf: d }); return balas(`Terima kasih kak ${nama.split(' ')[0]} 🙏\nNomor HP aktif untuk kurir? (contoh 0812xxxxxxxx)`); }
    d.langkah = 'alamat'; simpan({ draf: d });
    return balas(`Terima kasih kak ${nama.split(' ')[0]} 🙏\nAlamat lengkap pengiriman? Tulis jalan, nomor, RT/RW, kelurahan, kecamatan, dan kota.`);
  }
  if (d.langkah === 'hp') {
    let h = String(asli).replace(/\D/g, ''); if (h.startsWith('0')) h = `62${h.slice(1)}`; else if (h.startsWith('8')) h = `62${h}`;
    if (!/^62\d{8,13}$/.test(h)) return balas('Nomor HP belum benar kak. Contoh: 0812xxxxxxxx 🙏');
    d.data.hp = h; d.langkah = 'alamat'; simpan({ draf: d });
    return balas('Alamat lengkap pengiriman? Tulis jalan, nomor, RT/RW, kelurahan, kecamatan, dan kota.');
  }
  if (d.langkah === 'alamat') {
    const al = bersih(asli, 300);
    if (al.length < 15) return balas('Alamatnya belum lengkap kak. Tulis jalan, nomor, RT/RW, kelurahan, kecamatan, dan kota ya 🙏');
    d.data.alamat = al; d.langkah = 'patokan'; simpan({ draf: d });
    return balas('Patokannya apa kak? (warna pagar, dekat apa, lantai berapa) supaya kurir mudah menemukan. Pastikan HP ini aktif karena kurir akan menelepon.');
  }
  if (d.langkah === 'patokan') {
    const pt = bersih(asli, 200);
    if (pt.length < 5) return balas('Patokannya belum jelas kak. Contoh: "pagar hijau, depan masjid Al-Ikhlas" 🙏');
    d.data.patokan = pt; d.langkah = 'konfirmasi'; simpan({ draf: d });
    return balas(['Mohon dicek dulu ya kak:',
      ...hit.baris.map((b) => `• ${b.qty}× ${b.p.nama} = ${rp(b.harga)}${d.kemasan === 's' ? ` (${b.styro} styrofoam)` : ''}`),
      `Kemasan: ${sebutKemasan(d.kemasan)}${d.kemasan === 's' ? ` (+${rp(hit.biaya)})` : ''}`,
      `Perkiraan total: ${rp(hit.subtotal + hit.biaya)} (+ kode unik, ongkir kurir dikonfirmasi admin)`,
      `Penerima: ${d.data.nama} · HP ${d.data.hp || nomor}`, `Alamat: ${d.data.alamat}`, `Patokan: ${d.data.patokan}`, '',
      'Balas *ya* untuk membuat pesanan, *ubah* untuk mengisi ulang data, atau *batal*.'].join('\n'));
  }
  if (d.langkah === 'konfirmasi') {
    if (/ubah|ganti|salah|revisi/.test(t)) { d.langkah = 'nama'; simpan({ draf: d }); return balas('Baik kak, kita isi ulang ya. Atas nama siapa penerimanya?'); }
    if (!YA.test(t)) return balas('Balas *ya* untuk membuat pesanan, *ubah* untuk mengisi ulang, atau *batal* ya kak 🙏');
    try {
      const baris = await buatPesananDariChat(ctx, {
        nama: d.data.nama, hp: d.data.hp || nomor, alamat: d.data.alamat, patokan: d.data.patokan,
        items: d.items.map((it) => ({ kode: paket.find((p) => kgProduk(p) === it.kg)?.kode, qty: it.qty, kemasan: d.kemasan === 's' ? 'styrofoam' : 'karung' })),
      }, { sekarang: new Date(sekarang) });
      simpan({ draf: null, sapa: sekarang });
      return balas([`✅ *Pesanan dibuat!* Kode: *${baris.kode}*`, `📦 ${baris.ringkas}`,
        `💰 Total transfer: *${rp(baris.total)}* (sudah termasuk kode unik ${rp(baris.kode_unik)}). Mohon transfer *persis* nominal ini ya kak, jangan dibulatkan.`,
        `🏦 ${a.bank} *${a.rekening}* a.n. ${a.atasNama}`, '',
        '📸 Setelah transfer, kirim *foto bukti transfer* langsung di chat ini. Admin akan mengecek lalu pesanan masuk antrean PO ' + a.poHari + '.',
        `Cek status kapan saja: tulis *status*. Ongkir kurir dikonfirmasi admin saat pengiriman.`].join('\n'));
    } catch (err) {
      simpan({ draf: null });
      return balas(`Maaf kak, pesanannya belum bisa dibuat: ${err.message}\nTulis *admin* kalau mau dibantu langsung 🙏`);
    }
  }
  return null;
}

export async function jawabPelanggan(ctx, pesan) {
  const asli = String(pesan.text || '').trim();
  if (pesan.groupId) return null;
  if (!asli && !pesan.adaFoto) return null;
  if (await adalahStaf(ctx, pesan.senderId)) return null;
  const nomor = nomor62(pesan.senderId);
  const kunci = `cs:${nomor}`;
  const sesi = ctx.sesi?.get?.(kunci) || {};
  const sekarang = Date.now();
  const simpan = (o) => ctx.sesi?.set?.(kunci, { ...sesi, ...o });
  const a = await aturToko(ctx);
  // Foto: bukti transfer untuk pesanan yang menunggu bayar (tetap diterima walau bot sedang diam menunggu admin).
  if (pesan.adaFoto) return terimaFoto(ctx, pesan, a, nomor, simpan, sekarang);
  if (sesi.bisu && sekarang < sesi.bisu) return [];
  const t = norm(asli);
  const serah = (alasan) => { simpan({ bisu: sekarang + BISU_JAM * JAM, sapa: sekarang, draf: null }); return serahKeAdmin(ctx, nomor, { alasan, pesan: asli, sekarang }); };

  // --- pemesanan lewat chat (draf pesanan disimpan 30 menit) ---
  const draf = sesi.draf && sekarang - sesi.draf.waktu < 30 * 60 * 1000 ? sesi.draf : null;
  if (draf?.langkah) { const r = await langkahPesan(ctx, pesan, a, draf, t, asli, simpan, sekarang, nomor); if (r) return r; }
  if (draf?.kemasan && !draf.langkah && YA.test(t) && !bacaItemChat(t).item.length) {
    simpan({ draf: { ...draf, langkah: 'nama', data: {}, waktu: sekarang } });
    return balas(`Siap kak, kita lanjutkan di sini 🙏\nPesanan atas nama siapa (nama penerima)?${pesan.senderName ? ` Kalau sama dengan nama WhatsApp, tulis: ${pesan.senderName}` : ''}`);
  }
  const baru = bacaItemChat(t);
  let kemasanTulis = bacaKemasanChat(t);
  if (draf && !draf.kemasan && /^ ?[12] ?$/.test(t)) kemasanTulis = t.trim() === '1' ? 'k' : 's';
  if (baru.item.length || (draf && !draf.langkah && kemasanTulis) || baru.tidak.length) {
    const paket = await paketDistributor(ctx);
    if (baru.tidak.length && !baru.item.length) {
      simpan({ sapa: sekarang });
      return balas(`Paket distributor yang tersedia: ${paket.map(kgProduk).sort((x, y) => x - y).join(', ')} kg (kelipatan 10 kg juga bisa, otomatis dipecah ke paket terbesar). Untuk jumlah lain, tulis *admin* ya kak 🙏`);
    }
    const draftBaru = {
      items: baru.item.length ? baru.item : draf.items,
      kemasan: kemasanTulis || (baru.item.length && draf ? draf.kemasan : ''),
      waktu: sekarang,
    };
    const kgTotal = draftBaru.items.reduce((n, i) => n + i.kg * i.qty, 0);
    if (kgTotal > MAKS_KG_HARGA_TETAP) {
      return [...balas(`Untuk pembelian di atas ${MAKS_KG_HARGA_TETAP} kg (${kgTotal} kg) atau langganan bulanan / stok, harganya bisa dibicarakan ya kak 🙏 Saya teruskan ke admin supaya dihubungi langsung.`), ...serah(`Calon pembeli distributor ${kgTotal} kg (di atas ${MAKS_KG_HARGA_TETAP} kg): harga nego / langganan bulanan`)];
    }
    // Karung hanya untuk minimal 50 kg per item; di bawah itu otomatis styrofoam.
    const kecil = draftBaru.items.some((i) => i.kg * i.qty < MIN_KG_KARUNG);
    const paksa = kecil && draftBaru.kemasan !== 's';
    if (kecil) draftBaru.kemasan = 's';
    const hit = hitungPesanChat(draftBaru, paket, a);
    if (hit.tanpaHarga || !hit.baris.length) {
      return [...balas(`Baik kak, untuk ${draftBaru.items.map((i) => `${i.qty} paket ${i.kg} kg`).join(' + ')} harganya belum kami umumkan di sistem, jadi saya teruskan ke admin untuk dikonfirmasi langsung ya 🙏`), ...serah('Calon pembeli distributor, tetapi harga paket belum diisi di sistem')];
    }
    simpan({ draf: draftBaru, sapa: sekarang });
    const pendek = (baru.dekomposisi ? `Dari permintaan Anda: ${baru.item.map((i) => `${i.qty} paket ${i.kg} kg`).join(' + ')}.\n` : '')
      + (paksa ? `ℹ️ Karung hanya untuk pembelian minimal ${MIN_KG_KARUNG} kg, jadi pesanan ini dikemas *styrofoam*.\n` : '');
    if (!draftBaru.kemasan) return balas(pendek + teksTanyaKemasan(draftBaru, hit, a));
    return balas(pendek + teksRingkasChat(draftBaru, hit, a));
  }
  if (ada(t, 'karung', 'styrofoam', 'styro', 'kemasan', 'packing', 'bungkus') && !draf) { simpan({ sapa: sekarang }); return balas(teksTentangKemasan(a)); }

  // --- barang sudah sampai: ucapkan terima kasih, minta review, kabari owner ---
  const katakanSampai = /\b(sudah|udah|telah|sdh)\s+(sampai|sampe|nyampe|diterima|terima|datang|tiba)\b/.test(t) || /\bbarang(nya)?\s+(sampai|sampe|nyampe|datang)\b/.test(t);
  if (katakanSampai) {
    const orders = (await baca(ctx, 'Pesanan Online')).filter((o) => nomor62(o.hp) === nomor && [ST.KIRIM, ST.PO].includes(o.status)).sort((x, y) => String(y.waktu).localeCompare(String(x.waktu)));
    if (orders.length) {
      const r = orders[0];
      simpan({ sapa: sekarang });
      const keluar = balas(`Alhamdulillah, terima kasih sudah memberi kabar kak ${r.nama.split(' ')[0]} 🙏 Semoga oysternya segar dan puas ya!\n\nKalau berkenan, bantu kami dengan review dan bintang di sini: ${linkPesanan(a, r)}\n\nDitunggu orderan berikutnya ya kak, tinggal chat di sini kapan saja 🦪✨`);
      for (const o of ctx.ownerIds || []) keluar.push({ nomor: o, text: `📬 *Pelanggan konfirmasi barang sudah sampai* ${r.kode}\n👤 ${r.nama} · ${r.hp}\n💬 "${asli.slice(0, 200)}"\nKalau benar, tandai selesai: *#pesanan selesai ${r.kode}*` });
      return keluar;
    }
  }

  let intent = '';
  if (katakanSampai) intent = 'status';            // tidak ada pesanan berjalan: arahkan ke cek status
  else if (/^ ?[1-7] ?$/.test(t) && sesi.menu && sekarang - sesi.menu < 30 * 60 * 1000) intent = ['', 'cara', 'harga', 'status', 'bayar', 'kirim', 'event', 'admin'][Number(t.trim())];
  else if (POLA_KODE.test(asli) || ada(t, 'status', 'resi', 'tracking', 'lacak', 'cek pesanan', 'pesanan saya', 'sampai mana', 'sampai kapan')) intent = 'status';
  else if (ada(t, 'admin', 'cs', 'operator', 'manusia', 'komplain', 'keluhan', 'refund', 'retur', 'rusak')) intent = 'admin';
  else if (ada(t, 'stok', 'ready', 'tersedia', 'harga', 'pricelist', 'price', 'masih ada') || (ada(t, 'berapa') && !ada(t, 'ongkir', 'kirim', 'hari', 'bayar', 'transfer', 'jam', 'lama'))) intent = 'harga';
  else if (ada(t, 'cara pesan', 'cara order', 'cara beli', 'cara memesan', 'gimana pesan', 'gimana order', 'bagaimana pesan', 'bagaimana order', 'mau pesan', 'mau order', 'mau beli', 'order dimana', 'pesan dimana')) intent = 'cara';
  else if (ada(t, 'bayar', 'transfer', 'rekening', 'norek', 'pembayaran', 'kode unik', 'dp')) intent = 'bayar';
  else if (ada(t, 'kirim', 'pengiriman', 'ongkir', 'grab', 'gojek', 'kurir', 'po', 'estimasi', 'berapa hari', 'kapan sampai', 'kapan dikirim')) intent = 'kirim';
  else if (ada(t, 'event', 'jadwal', 'booth', 'bazaar', 'dimana', 'lokasi', 'buka')) intent = 'event';
  else if (ada(t, 'terima kasih', 'makasih', 'thanks', 'thank you', 'thx', 'oke makasih')) intent = 'terima';
  else if (/^ ?(halo|hallo|hai|hi|hello|p|pagi|siang|sore|malam|assalamualaikum|assalamu alaikum|permisi|selamat \w+|info|menu|bantuan|tanya) ?\w{0,12} ?$/.test(t) || t.trim().split(' ').length <= 2 && /^ ?(halo|hai|hi|p|min|kak|admin)/.test(t)) intent = 'sapa';

  // Kalau obrolan bebas (Claude) aktif, kalimat panjang yang bukan status/admin/sapaan dijawab Claude supaya terasa seperti ngobrol,
  // bukan jawaban baku. Pertanyaan pendek & menu angka tetap dijawab aturan (gratis dan pasti).
  if (intent && ctx.llm && t.trim().split(' ').length > 6 && !['status', 'admin', 'sapa', 'terima'].includes(intent)) intent = '';
  if (!intent) {
    const obrol = await obrolBebas(ctx, pesan, a, sesi, simpan, sekarang);
    if (obrol) return obrol;
    // Tidak dikenali: sapa sekali (12 jam), dan owner diberi tanda 🆘 (paling sering tiap 3 jam per pelanggan) supaya membalas manual.
    const tandai = !sesi.mentokAt || sekarang - sesi.mentokAt > 3 * JAM;
    const ke = tandai ? serahKeAdmin(ctx, nomor, { alasan: 'Bot tidak memahami pesan ini', pesan: asli, sekarang }) : [];
    if (!sesi.sapa || sekarang - sesi.sapa > 12 * JAM) { simpan({ sapa: sekarang, menu: sekarang, mentokAt: tandai ? sekarang : sesi.mentokAt }); return [...balas(`${menu(a)}\n\n_Pesan Anda juga sudah kami baca. Kalau tidak ada di pilihan, admin akan membalas._`), ...ke]; }
    if (tandai) simpan({ mentokAt: sekarang });
    return ke;
  }
  if (intent === 'sapa') { simpan({ sapa: sekarang, menu: sekarang }); return balas(menu(a)); }
  if (intent === 'terima') return balas('Sama-sama kak 🙏 Senang bisa membantu. Ditunggu orderan berikutnya ya, salam dari Cheesy Pen Shells 🦪');
  if (intent === 'admin') return [...balas('Baik kak 🙏 Pesan Anda kami teruskan ke admin. Admin akan membalas langsung di chat ini. Terima kasih sudah menunggu.'), ...serah('Pelanggan meminta admin')];
  simpan({ sapa: sekarang });
  if (intent === 'cara') return balas(`${caraPesan(a)}\n\n💬 Atau langsung tulis kebutuhan Anda di sini, contoh: *mau 2 paket 50 kg pakai styrofoam*. Saya bantu hitungkan sampai pesanan dibuat.`);
  if (intent === 'harga') return balas(await teksProduk(ctx, a));
  if (intent === 'bayar') return balas(pembayaran(a));
  if (intent === 'kirim') return balas(pengiriman(a));
  if (intent === 'event') return balas(await teksEvent(ctx, a));
  return balas(await cekStatus(ctx, pesan, a, asli));
}
