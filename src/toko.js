// Toko online oyster fresh (website docs/pesan, data di tab "Produk" & "Pesanan Online").
//  - tugasPesananOnline: bot menyampaikan ke OWNER pesanan baru & bukti transfer masuk, dan ke PEMBELI (WhatsApp) kabar
//    pembayaran diterima / pesanan dikirim / selesai. Penanda yang sudah terkirim disimpan di kolom "Notif Bot".
//  - perintahPesanan (owner, chat pribadi): #pesanan · #pesanan KODE · #pesanan verif|tolak|kirim|selesai|batal KODE
import { randomUUID } from 'node:crypto';
import { waktuLokal, tanggalLokal } from './util.js';

export const ST = { BAYAR: 'MENUNGGU BAYAR', VERIF: 'MENUNGGU VERIFIKASI', PO: 'PO', KIRIM: 'DIKIRIM', SELESAI: 'SELESAI', BATAL: 'BATAL' };
export const POLA_KODE = /CPS-\d{6}-[A-Z0-9]{4}/i;
const balas = (text) => [{ text }];
const baca = async (ctx, tab) => { try { return await ctx.store.all(tab); } catch { return []; } };
export const rp = (n) => `Rp ${Math.round(Number(n) || 0).toLocaleString('id-ID')}`;
const akhir3 = (total) => String(Number(total) % 1000).padStart(3, '0');
// Berat paket (kg) dari satuan / nama produk, mis. "paket 50 kg" -> 50. 0 kalau tidak ada.
export const kgProduk = (p) => { const m = String(`${p.satuan} ${p.nama}`).match(/(\d+(?:[.,]\d+)?)\s*kg/i); return m ? Number(m[1].replace(',', '.')) : 0; };
export const nomor62 = (n) => String(n || '').replace(/\D/g, '').replace(/^0/, '62');

export async function aturToko(ctx) {
  const a = Object.fromEntries((await baca(ctx, 'Pengaturan')).map((p) => [p.kunci, p.nilai]));
  return {
    urlToko: String(a.url_toko || 'https://cheesypenshells.github.io/Claud/pesan/').replace(/\/?$/, '/'),
    // Halaman utama (menu biasa) dan halaman distributor (resto/reseller/industri) satu tingkat di atas halaman pesan.
    get urlUtama() { return this.urlToko.replace(/pesan\/$/, ''); },
    get urlDistributor() { return String(a.url_distributor || `${this.urlUtama}distributor/`).replace(/\/?$/, '/'); },
    bank: a.rekening_bank || 'BCA', rekening: a.rekening_no || '1270236941', atasNama: a.rekening_nama || 'George Vallentino',
    poHari: a.po_hari || '2-3 hari', adminWa: a.admin_wa || '6287766444003',
    notifPelanggan: String(a.notif_pelanggan ?? '1') !== '0',
    styroHarga: Number(a.styrofoam_harga) || 100000, styroHarga10: Number(a.styrofoam_harga_10kg) || 35000, styroPerKg: Number(a.styrofoam_per_kg) || 50,
  };
}
// Karung hanya untuk pembelian minimal 50 kg per item; di bawah itu wajib styrofoam. Di atas 100 kg harga dinegosiasikan dengan admin.
export const MIN_KG_KARUNG = 50, MAKS_KG_HARGA_TETAP = 100;
// Biaya styrofoam menurut total berat (kg): tiap 50 kg Rp100.000, sisanya per 10 kg Rp35.000 (maks. Rp100.000).
export function biayaStyro(kg, a) {
  const penuh = Math.floor(kg / a.styroPerKg), sisa = kg - penuh * a.styroPerKg;
  return { styro: penuh + (sisa > 0 ? 1 : 0), biaya: penuh * a.styroHarga + (sisa > 0 ? Math.min(Math.ceil(sisa / 10) * a.styroHarga10, a.styroHarga) : 0) };
}
export const linkPesanan = (a, p) => `${a.urlToko}#/pesanan/${p.token}`;
export const linkAdmin = (a) => `${a.urlToko}admin.html`;

function teksBaru(r, a) {
  return [`🛒 *Pesanan baru ${r.kode}*`, `👤 ${r.nama} · ${r.hp}`, `📦 ${r.ringkas}`, Number(r.biaya_kemasan) ? `📦 Kemasan: ${r.kemasan} (biaya styrofoam ${rp(r.biaya_kemasan)})` : (r.kemasan ? `📦 Kemasan: ${r.kemasan}` : ''), `💰 *${rp(r.total)}* (kode unik ${rp(r.kode_unik)}, 3 digit terakhir *${akhir3(r.total)}*)`,
    `📍 ${r.alamat}`, `🧭 ${r.patokan}`, r.catatan ? `📝 ${r.catatan}` : '', '⏳ Menunggu pembayaran dan bukti transfer dari pembeli.'].filter(Boolean).join('\n');
}
function teksBukti(r, a) {
  return [`💳 *Bukti transfer masuk ${r.kode}*`, `👤 ${r.nama} · ${r.hp}`, `💰 Cek di mutasi ${a.bank}: *${rp(r.total)}* (3 digit terakhir *${akhir3(r.total)}*)`,
    `🕒 Bukti diunggah ${r.bukti_waktu || ''}`, '', `Buka admin untuk melihat bukti: ${linkAdmin(a)}`,
    `Kalau uangnya sudah masuk, balas di sini: *#pesanan verif ${r.kode}*`].join('\n');
}
function teksPelanggan(jenis, r, a) {
  const link = linkPesanan(a, r);
  if (jenis === 'P') return `✅ Halo kak ${r.nama}, pembayaran pesanan *${r.kode}* sudah kami terima. Terima kasih! 🙏\n\nPesanan masuk antrean *PO ${a.poHari}* (kami kumpulkan dulu supaya oysternya segar). Nanti kami kabari lagi saat dikirim.\n\nPantau status: ${link}`;
  if (jenis === 'K') return `🚚 Halo kak ${r.nama}, pesanan *${r.kode}* sedang dikirim lewat ${r.kurir || 'kurir instan'}.\n${r.link_kirim ? `📍 Pantau kurir: ${r.link_kirim}\n` : ''}Mohon pastikan HP aktif karena kurir akan menelepon, dan siapkan orang di lokasi untuk menerima.\n\nStatus pesanan: ${link}`;
  if (jenis === 'S') return `🦪 Halo kak ${r.nama}, pesanan *${r.kode}* sudah selesai. Terima kasih banyak sudah order di Cheesy Pen Shells! 🙏\n\nKalau berkenan, bantu kami dengan review dan bintang di sini: ${link}\n\nDitunggu orderan berikutnya ya kak, kapan pun mau pesan lagi tinggal chat di sini atau buka ${a.urlUtama}. Salam hangat dari Cheesy Pen Shells 🦪✨`;
  return `ℹ️ Halo kak ${r.nama}, pesanan *${r.kode}* dibatalkan.${r.catatan_admin ? ` Catatan: ${r.catatan_admin}` : ''} Kalau ada pertanyaan, balas pesan ini.`;
}

export async function tugasPesananOnline(ctx) {
  const rows = await baca(ctx, 'Pesanan Online');
  if (!rows.length) return [];
  const a = await aturToko(ctx);
  const owner = [...(ctx.ownerIds || [])];
  const keluar = [];
  for (const r of rows) {
    if (!r.kode) continue;
    const tanda = new Set(String(r.notif || '').split(''));
    let berubah = false;
    const untukOwner = (t) => { for (const n of owner) keluar.push({ nomor: n, text: t }); };
    const untukPembeli = (t) => { if (a.notifPelanggan && r.hp) keluar.push({ nomor: r.hp, text: t }); };
    if (!tanda.has('N') && r.status !== ST.BATAL) { untukOwner(teksBaru(r, a)); tanda.add('N'); berubah = true; }
    if (r.status === ST.VERIF && !tanda.has('B')) { untukOwner(teksBukti(r, a)); tanda.add('B'); berubah = true; }
    if (r.status === ST.PO && !tanda.has('P')) { untukPembeli(teksPelanggan('P', r, a)); tanda.add('P'); berubah = true; }
    if (r.status === ST.KIRIM && !tanda.has('K')) { untukPembeli(teksPelanggan('K', r, a)); tanda.add('K'); berubah = true; }
    if (r.status === ST.SELESAI && !tanda.has('S')) { untukPembeli(teksPelanggan('S', r, a)); tanda.add('S'); berubah = true; }
    if (r.status === ST.BATAL && tanda.has('N') && !tanda.has('X')) { untukPembeli(teksPelanggan('X', r, a)); tanda.add('X'); berubah = true; }
    if (berubah) await ctx.store.updateWhere('Pesanan Online', (x) => x.kode === r.kode, { notif: [...tanda].join('') });
  }
  return keluar;
}

// ---------- perintah owner ----------
const BUTUH = [ST.VERIF, ST.PO];
function baris(r) { return `• *${r.kode}* ${r.nama} · ${rp(r.total)} · ${r.status}\n   ${r.ringkas}`; }
function detail(r, a) {
  return [`📦 *${r.kode}* · ${r.status}`, `👤 ${r.nama} · ${r.hp}`, `📍 ${r.alamat}`, `🧭 ${r.patokan}`, r.catatan ? `📝 ${r.catatan}` : '', `🧾 ${r.ringkas}`,
    `💰 ${rp(r.total)} (3 digit terakhir *${akhir3(r.total)}*)`, r.link_kirim ? `🚚 ${r.kurir}: ${r.link_kirim}` : '', r.catatan_admin ? `🗒️ ${r.catatan_admin}` : '',
    r.bintang ? `⭐ ${r.bintang}/5 ${r.ulasan || ''}` : '', `🔗 ${linkPesanan(a, r)}`].filter(Boolean).join('\n');
}

async function kembalikanStok(ctx, r) {
  let item = [];
  try { item = JSON.parse(r.item || '[]'); } catch { item = []; }
  for (const y of item) {
    const p = (await baca(ctx, 'Produk')).find((q) => q.kode === y.kode);
    if (p && String(p.stok).trim() !== '') await ctx.store.updateWhere('Produk', (q) => q.kode === y.kode, { stok: Number(p.stok) + Number(y.qty) });
  }
}

export async function perintahPesanan(ctx, pesan, argumen, { isOwner }) {
  if (!isOwner) return balas('⚠️ Perintah ini khusus owner.');
  const a = await aturToko(ctx);
  const rows = await baca(ctx, 'Pesanan Online');
  const kata = argumen.map(String);
  const kode = (kata.join(' ').match(POLA_KODE) || [])[0]?.toUpperCase();
  const sub = (kata[0] || '').toLowerCase();
  const cari = () => rows.find((r) => String(r.kode).toUpperCase() === kode);
  const ubah = (nilai) => ctx.store.updateWhere('Pesanan Online', (x) => String(x.kode).toUpperCase() === kode, { waktu_status: waktuLokal(pesan.waktu || new Date()), ...nilai });

  if (!kata.length || /^(daftar|semua|list)$/.test(sub)) {
    const hitung = {};
    for (const r of rows) hitung[r.status] = (hitung[r.status] || 0) + 1;
    const butuh = rows.filter((r) => BUTUH.includes(r.status));
    return balas([`🛒 *Pesanan online*`, Object.keys(hitung).length ? Object.entries(hitung).map(([s, n]) => `${s}: ${n}`).join(' · ') : 'Belum ada pesanan.',
      butuh.length ? `\n*Perlu tindakan:*\n${butuh.map(baris).join('\n')}` : '', `\nDetail: *#pesanan KODE* · verifikasi: *#pesanan verif KODE* · kirim: *#pesanan kirim KODE <link> [kurir]*`, `Admin: ${linkAdmin(a)}`].filter(Boolean).join('\n'));
  }
  if (!kode) return balas('Tulis kode pesanannya, contoh: *#pesanan verif CPS-261205-K7M2*');
  const r = cari();
  if (!r) return balas(`⚠️ Pesanan ${kode} tidak ditemukan.`);
  if (!/^(verif|verifikasi|lunas|acc|tolak|kirim|selesai|batal)$/.test(sub)) return balas(detail(r, a));

  if (/^(verif|verifikasi|lunas|acc)$/.test(sub)) {
    if (![ST.VERIF, ST.BAYAR].includes(r.status)) return balas(`⚠️ ${kode} berstatus ${r.status}, tidak menunggu verifikasi.`);
    await ubah({ status: ST.PO, catatan_admin: '' });
    return balas(`✅ ${kode} diverifikasi, masuk antrean PO ${a.poHari}. Pembeli dikabari lewat WhatsApp.`);
  }
  if (sub === 'tolak') {
    if (r.status !== ST.VERIF) return balas(`⚠️ ${kode} tidak punya bukti yang menunggu.`);
    const alasan = kata.slice(1).join(' ').replace(POLA_KODE, '').trim() || 'Bukti transfer belum sesuai. Mohon unggah ulang.';
    await ubah({ status: ST.BAYAR, catatan_admin: alasan });
    return balas(`↩️ Bukti ${kode} ditolak. Pembeli diminta unggah ulang: "${alasan}"`);
  }
  if (sub === 'kirim') {
    if (r.status !== ST.PO) return balas(`⚠️ ${kode} berstatus ${r.status}. Kirim hanya setelah diverifikasi (PO).`);
    const link = kata.find((x) => /^https?:\/\//i.test(x)) || '';
    const kurir = kata.slice(1).filter((x) => !/^https?:\/\//i.test(x) && !POLA_KODE.test(x)).join(' ') || 'Kurir instan';
    await ubah({ status: ST.KIRIM, link_kirim: link, kurir, catatan_admin: '' });
    return balas(`🚚 ${kode} ditandai dikirim (${kurir}).${link ? '' : ' ⚠️ Belum ada link pantau. Tambahkan: #pesanan kirim KODE <link>'}\nPembeli dikabari lewat WhatsApp. Pastikan alamat dan HP pembeli sudah dicek: ${r.hp}`);
  }
  if (sub === 'selesai') {
    if (![ST.KIRIM, ST.PO].includes(r.status)) return balas(`⚠️ ${kode} berstatus ${r.status}.`);
    await ubah({ status: ST.SELESAI });
    return balas(`✅ ${kode} selesai. Pembeli diminta memberi review.`);
  }
  if (r.status === ST.SELESAI || r.status === ST.BATAL) return balas(`⚠️ ${kode} sudah ${r.status}.`);
  await ubah({ status: ST.BATAL, catatan_admin: kata.slice(1).join(' ').replace(POLA_KODE, '').trim() });
  await kembalikanStok(ctx, r);
  return balas(`🛑 ${kode} dibatalkan, stok dikembalikan.`);
}

// ---------- pesanan langsung dari chat WhatsApp ----------
// Menyalin aturan buatPesananToko di Apps Script (harga & stok dari tab Produk, kode unik, kemasan) supaya bot bisa membuatkan
// pesanan tanpa pembeli membuka website. Tab "Pesanan Online" yang sama, jadi admin, notifikasi, dan pelacakan otomatis ikut.
const normalHp = (v) => { let d = String(v || '').replace(/\D/g, ''); if (d.startsWith('0')) d = `62${d.slice(1)}`; else if (d.startsWith('8')) d = `62${d}`; return /^62\d{8,13}$/.test(d) ? d : ''; };
const bersihTeks = (x, maks) => String(x ?? '').replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, maks);
const waktuBaris = (v) => { const m = String(v || '').match(/(\d{4})-(\d{2})-(\d{2})[ T](\d{1,2}):(\d{2})/); return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4] - 7, +m[5]) : null; };

export async function buatPesananDariChat(ctx, { nama, hp, alamat, patokan, catatan = '', items }, { sekarang = new Date() } = {}) {
  const a = await aturToko(ctx);
  const pengaturan = Object.fromEntries((await baca(ctx, 'Pengaturan')).map((p) => [p.kunci, p.nilai]));
  if (String(pengaturan.toko_buka ?? '1') === '0') throw new Error(pengaturan.toko_pesan_tutup || 'Pemesanan sedang ditutup sementara.');
  const namaB = bersihTeks(nama, 60); if (namaB.length < 2) throw new Error('Nama penerima belum diisi.');
  const hpB = normalHp(hp); if (!hpB) throw new Error('Nomor HP belum benar.');
  const alamatB = bersihTeks(alamat, 300); if (alamatB.length < 15) throw new Error('Alamat belum lengkap. Tulis jalan, nomor, RT/RW, kelurahan, kecamatan, kota.');
  const patokanB = bersihTeks(patokan, 200); if (patokanB.length < 5) throw new Error('Patokan belum jelas (warna pagar, dekat apa) supaya kurir mudah menemukan.');
  const produk = await baca(ctx, 'Produk');
  const item = []; let subtotal = 0, biayaKemasan = 0;
  for (const x of items) {
    const p = produk.find((q) => q.kode === x.kode);
    const qty = Math.floor(Number(x.qty) || 0);
    if (!p || String(p.aktif || '').toLowerCase() === 'tidak' || qty < 1) continue;
    if (qty > 20) throw new Error('Maksimal 20 paket per produk. Untuk jumlah lebih besar hubungi admin.');
    const harga = Number(p.harga) || 0;
    if (harga <= 0) throw new Error(`${p.nama} belum dibuka untuk dipesan.`);
    const stok = String(p.stok ?? '').trim() === '' ? null : Number(p.stok);
    if (stok !== null && stok < qty) throw new Error(`Stok ${p.nama} tinggal ${stok}.`);
    const dist = /distributor/i.test(p.kategori) && kgProduk(p) > 0;
    const sb = dist && (x.kemasan === 'styrofoam' || kgProduk(p) * qty < MIN_KG_KARUNG) ? biayaStyro(kgProduk(p) * qty, a) : { styro: 0, biaya: 0 };
    const styro = sb.styro;
    const kemasan = dist ? (styro ? 'styrofoam' : 'karung') : '';
    item.push({ kode: p.kode, nama: p.nama, satuan: p.satuan, qty, harga, kemasan, styro, biayaKemasan: sb.biaya, _stok: stok });
    subtotal += harga * qty; biayaKemasan += sb.biaya;
  }
  if (!item.length) throw new Error('Pesanan masih kosong.');
  const semua = await baca(ctx, 'Pesanan Online');
  // kode unik: tiga digit terakhir total tidak boleh sama dengan pesanan aktif / 14 hari terakhir
  const pakai = new Set(); const batas = sekarang.getTime() - 14 * 86400000;
  for (const o of semua) { if (o.status === ST.BATAL) continue; const w = waktuBaris(o.waktu); if (o.status === ST.BAYAR || o.status === ST.VERIF || (w && w >= batas)) pakai.add(Number(o.total) % 1000); }
  let kodeUnik = 0;
  for (const rentang of [199, 999]) { for (let i = 0; i < 400 && !kodeUnik; i++) { const k = 1 + Math.floor(Math.random() * rentang); const akhir = (subtotal + biayaKemasan + k) % 1000; if (akhir !== 0 && !pakai.has(akhir)) kodeUnik = k; } if (kodeUnik) break; }
  if (!kodeUnik) throw new Error('Sistem pembayaran sedang penuh. Mohon coba lagi sebentar lagi atau hubungi admin.');
  const ada = new Set(semua.map((o) => String(o.kode)));
  const abj = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; let kode = '';
  for (let n = 0; n < 50 && !kode; n++) { let sfx = ''; for (let i = 0; i < 4; i++) sfx += abj[Math.floor(Math.random() * abj.length)]; const c = `CPS-${tanggalLokal(sekarang).slice(2).replace(/-/g, '')}-${sfx}`; if (!ada.has(c)) kode = c; }
  if (!kode) throw new Error('Gagal membuat kode pesanan, coba lagi.');
  const bersihItem = item.map(({ _stok, ...r }) => r);
  const baris = {
    kode, token: randomUUID().replace(/-/g, '').slice(0, 20), waktu: waktuLokal(sekarang), nama: namaB, hp: hpB, alamat: alamatB, patokan: patokanB, catatan: bersihTeks(catatan, 300),
    item: JSON.stringify(bersihItem),
    ringkas: bersihItem.map((y) => `${y.qty}× ${y.nama}${y.kemasan ? ` (${y.kemasan === 'styrofoam' ? `${y.styro} styrofoam` : 'karung'})` : ''}`).join('; '),
    subtotal, biaya_kemasan: biayaKemasan, kemasan: [...new Set(bersihItem.map((y) => y.kemasan).filter(Boolean))].join(' + '),
    kode_unik: kodeUnik, total: subtotal + biayaKemasan + kodeUnik, status: ST.BAYAR, waktu_status: waktuLokal(sekarang), notif: '',
  };
  await ctx.store.append('Pesanan Online', baris);
  for (const y of item) if (y._stok !== null) await ctx.store.updateWhere('Produk', (q) => q.kode === y.kode, { stok: y._stok - y.qty });
  return baris;
}

// Foto bukti transfer dari chat: pesanan terbaru yang menunggu bayar jadi MENUNGGU VERIFIKASI. Fotonya diteruskan ke owner oleh pemanggil.
export async function tandaiBuktiChat(ctx, nomor, sekarang = new Date()) {
  const semua = (await baca(ctx, 'Pesanan Online')).filter((o) => nomor62(o.hp) === nomor62(nomor) && (o.status === ST.BAYAR || o.status === ST.VERIF));
  const r = semua.sort((x, y) => String(y.waktu).localeCompare(String(x.waktu)))[0];
  if (!r) return null;
  const tanda = new Set(String(r.notif || '').split('')); tanda.add('B');          // owner sudah menerima fotonya langsung: tidak perlu notifikasi teks ganda
  await ctx.store.updateWhere('Pesanan Online', (x) => x.kode === r.kode, { status: ST.VERIF, bukti: 'via WhatsApp', bukti_waktu: waktuLokal(sekarang), waktu_status: waktuLokal(sekarang), notif: [...tanda].join('') });
  return { ...r, status: ST.VERIF };
}
