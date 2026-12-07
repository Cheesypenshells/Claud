// Toko online oyster fresh (website docs/pesan, data di tab "Produk" & "Pesanan Online").
//  - tugasPesananOnline: bot menyampaikan ke OWNER pesanan baru & bukti transfer masuk, dan ke PEMBELI (WhatsApp) kabar
//    pembayaran diterima / pesanan dikirim / selesai. Penanda yang sudah terkirim disimpan di kolom "Notif Bot".
//  - perintahPesanan (owner, chat pribadi): #pesanan · #pesanan KODE · #pesanan verif|tolak|kirim|selesai|batal KODE
import { waktuLokal } from './util.js';

export const ST = { BAYAR: 'MENUNGGU BAYAR', VERIF: 'MENUNGGU VERIFIKASI', PO: 'PO', KIRIM: 'DIKIRIM', SELESAI: 'SELESAI', BATAL: 'BATAL' };
export const POLA_KODE = /CPS-\d{6}-[A-Z0-9]{4}/i;
const balas = (text) => [{ text }];
const baca = async (ctx, tab) => { try { return await ctx.store.all(tab); } catch { return []; } };
export const rp = (n) => `Rp ${Math.round(Number(n) || 0).toLocaleString('id-ID')}`;
const akhir3 = (total) => String(Number(total) % 1000).padStart(3, '0');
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
    styroHarga: Number(a.styrofoam_harga) || 100000, styroPerKg: Number(a.styrofoam_per_kg) || 50,
  };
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
  if (jenis === 'S') return `🦪 Halo kak ${r.nama}, pesanan *${r.kode}* sudah selesai. Terima kasih sudah order di Cheesy Pen Shells! 🙏\n\nKalau berkenan, bantu kami dengan review dan bintang di sini: ${link}\nTag kami di Instagram @cheesypenshells ya.`;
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
