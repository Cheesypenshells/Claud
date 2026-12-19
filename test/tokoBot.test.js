import { biayaStyro } from '../src/toko.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { MemoryStore } from '../src/store/memory.js';
import { buatSesi } from '../src/sesi.js';
import { KOLOM } from '../src/schema.js';
import { tugasPesananOnline, perintahPesanan } from '../src/toko.js';
import { jawabPelanggan } from '../src/pelanggan.js';
import { handlePesan } from '../src/handlers.js';

const OWNER = '6285930250416';
const PEMBELI = '6281234567890';
function siap(tambah = {}) {
  const store = new MemoryStore();
  const ctx = { store, ownerIds: new Set([OWNER]), sesi: buatSesi(null), terakhir: new Map(), ...tambah };
  return { store, ctx };
}
const pesananContoh = (o = {}) => ({
  kode: 'CPS-261205-K7M2', token: 'tok123', waktu: '2026-12-05 10:00:00', nama: 'Budi', hp: PEMBELI, alamat: 'Jl. Melati 12 Depok', patokan: 'pagar hijau', catatan: '',
  item: JSON.stringify([{ kode: 'FRESH-10', nama: 'Tahap 1', qty: 2, harga: 450000 }]), ringkas: '2× Tahap 1 · Rumahan · 10 kg', subtotal: 900000, kode_unik: 123, total: 900123,
  status: 'MENUNGGU BAYAR', notif: '', ...o,
});

test('skema tab Produk & Pesanan Online sama persis dengan judul kolom di Apps Script', () => {
  const c = {}; vm.createContext(c);
  vm.runInContext(readFileSync(new URL('../apps-script/Code.gs', import.meta.url), 'utf8'), c);
  const dari = (arr) => JSON.parse(JSON.stringify(arr));
  const sama = (nama, kolom) => assert.deepEqual(KOLOM[nama].kolom.map((x) => [x.key, x.label]), dari(kolom), `${nama} tidak sinkron`);
  sama('Produk', c.KOLOM_PRODUK);
  sama('Pesanan Online', c.KOLOM_PESANAN_ONLINE);
});

test('bot memberi tahu owner: pesanan baru, bukti masuk; pembeli: PO, dikirim, selesai; sekali saja', async () => {
  const { store, ctx } = siap();
  await store.append('Pesanan Online', pesananContoh());
  let k = await tugasPesananOnline(ctx);
  assert.equal(k.length, 1);
  assert.equal(k[0].nomor, OWNER);
  assert.match(k[0].text, /Pesanan baru CPS-261205-K7M2.*Budi.*Rp 900\.123.*3 digit terakhir \*123\*/s);
  assert.equal((await tugasPesananOnline(ctx)).length, 0); // tidak diulang
  await store.updateWhere('Pesanan Online', () => true, { status: 'MENUNGGU VERIFIKASI', bukti_waktu: '2026-12-05 10:30:00' });
  k = await tugasPesananOnline(ctx);
  assert.match(k[0].text, /Bukti transfer masuk.*mutasi BCA.*\*123\*.*#pesanan verif CPS-261205-K7M2/s);
  await store.updateWhere('Pesanan Online', () => true, { status: 'PO' });
  k = await tugasPesananOnline(ctx);
  assert.equal(k[0].nomor, PEMBELI);
  assert.match(k[0].text, /pembayaran pesanan \*CPS-261205-K7M2\* sudah kami terima.*PO 2-3 hari.*#\/pesanan\/tok123/s);
  await store.updateWhere('Pesanan Online', () => true, { status: 'DIKIRIM', kurir: 'Grab', link_kirim: 'https://r.grab.com/x' });
  k = await tugasPesananOnline(ctx);
  assert.match(k[0].text, /sedang dikirim lewat Grab.*https:\/\/r\.grab\.com\/x.*HP aktif/s);
  await store.updateWhere('Pesanan Online', () => true, { status: 'SELESAI' });
  assert.match((await tugasPesananOnline(ctx))[0].text, /sudah selesai.*review/s);
  assert.equal((await tugasPesananOnline(ctx)).length, 0);
});

test('notifikasi ke pembeli bisa dimatikan (Pengaturan notif_pelanggan = 0)', async () => {
  const { store, ctx } = siap();
  await store.append('Pengaturan', { kunci: 'notif_pelanggan', nilai: '0' });
  await store.append('Pesanan Online', pesananContoh({ status: 'PO', notif: 'N' }));
  assert.equal((await tugasPesananOnline(ctx)).length, 0);
});

test('#pesanan: daftar, detail, verifikasi, tolak, kirim, selesai, batal (stok kembali); hanya owner', async () => {
  const { store, ctx } = siap();
  await store.append('Produk', { kode: 'FRESH-10', harga: 450000, stok: 3, aktif: 'ya' });
  await store.append('Pesanan Online', pesananContoh({ status: 'MENUNGGU VERIFIKASI' }));
  const k = (arg, owner = true) => perintahPesanan(ctx, { waktu: new Date('2026-12-05T04:00:00Z') }, arg, { isOwner: owner });
  assert.match((await k([], false))[0].text, /khusus owner/);
  const daftar = (await k([]))[0].text;
  assert.match(daftar, /MENUNGGU VERIFIKASI: 1.*Perlu tindakan.*\*CPS-261205-K7M2\* Budi/s);
  assert.match((await k(['CPS-261205-K7M2']))[0].text, /Jl\. Melati.*pagar hijau.*3 digit terakhir \*123\*/s);
  assert.match((await k(['kirim', 'CPS-261205-K7M2', 'https://x']))[0].text, /berstatus MENUNGGU VERIFIKASI/);
  assert.match((await k(['tolak', 'CPS-261205-K7M2', 'nominal', 'beda']))[0].text, /ditolak.*nominal beda/);
  assert.equal((await store.all('Pesanan Online'))[0].status, 'MENUNGGU BAYAR');
  await store.updateWhere('Pesanan Online', () => true, { status: 'MENUNGGU VERIFIKASI' });
  assert.match((await k(['verif', 'cps-261205-k7m2']))[0].text, /diverifikasi, masuk antrean PO/);
  assert.match((await k(['kirim', 'CPS-261205-K7M2', 'https://r.grab.com/abc', 'Grab', 'Express']))[0].text, /dikirim \(Grab Express\)/);
  const r = (await store.all('Pesanan Online'))[0];
  assert.equal(r.status, 'DIKIRIM'); assert.equal(r.link_kirim, 'https://r.grab.com/abc');
  assert.match((await k(['selesai', 'CPS-261205-K7M2']))[0].text, /selesai/);
  assert.match((await k(['batal', 'CPS-261205-K7M2']))[0].text, /sudah SELESAI/);
  await store.append('Pesanan Online', pesananContoh({ kode: 'CPS-261205-AAAA', token: 'b', status: 'PO' }));
  assert.match((await k(['batal', 'CPS-261205-AAAA', 'pembeli', 'batal']))[0].text, /dibatalkan, stok dikembalikan/);
  assert.equal((await store.all('Produk'))[0].stok, 5); // 3 + 2
});

test('chatbot pelanggan: sapa & menu, cara pesan, harga & stok, bayar, kirim, jadwal; staf & grup diabaikan', async () => {
  const { store, ctx } = siap();
  await store.append('Karyawan', { kode: 'K1', nama: 'Adit', nomor_wa: '085711112222' });
  await store.append('Produk', { kode: 'FRESH-ECER', kategori: 'Oyster Fresh', nama: 'Oyster Fresh (Mentah)', harga: 35000, satuan: 'pcs', stok: 8, aktif: 'ya', urut: 1 });
  await store.append('Produk', { kode: 'FRESH-10', kategori: 'Distributor', nama: 'Paket 10 kg · Reseller', harga: 450000, satuan: 'paket 10 kg', stok: 8, aktif: 'ya', urut: 11 });
  await store.append('Produk', { kode: 'FRESH-100', kategori: 'Distributor', nama: 'Tahap 3 · Industri · 100 kg', harga: 0, satuan: 'paket 100 kg', stok: '', aktif: 'ya', urut: 13 });
  await store.append('Event', { kode: 'PLM26-12', kota: 'Palembang', mulai: '2099-12-03', selesai: '2099-12-13', status: 'AKTIF' });
  const t = async (text, id = PEMBELI) => (await jawabPelanggan(ctx, { senderId: id, text }))?.map((x) => x.text).join('\n') ?? null;
  assert.match(await t('Halo kak'), /Selamat datang di \*Cheesy Pen Shells\*.*1️⃣ Cara pesan.*7️⃣ Bicara dengan admin/s);
  assert.match(await t('2'), /pembeli biasa.*Rp 35\.000.*sisa 8.*Distributor.*Rp 450\.000.*sisa 8.*harga segera diumumkan/s);           // pilihan menu angka
  assert.match(await t('gimana cara order ya?'), /Cara pesan oyster fresh.*Menu Delivery.*kode unik.*Resto \/ reseller \/ industri.*\/distributor\//s);
  assert.match(await t('stoknya ready ga?'), /tersedia \(sisa 8\)/);
  assert.match(await t('bayarnya kemana'), /BCA \*1270236941\* a\.n\. George Vallentino/);
  assert.match(await t('ongkirnya berapa?'), /Pengiriman & PO.*PO 2-3 hari.*Grab/s);
  assert.match(await t('lokasi booth dimana'), /Palembang · 3\/12 – 13\/12/);
  assert.match(await t('makasih ya'), /Sama-sama/);
  assert.equal(await t('Halo', '6285711112222'), null);                                 // karyawan
  assert.equal(await t('halo', OWNER), null);                                          // owner
  assert.equal(await jawabPelanggan(ctx, { senderId: PEMBELI, text: 'halo', groupId: 'g@g.us' }), null);
});

test('chatbot: status pesanan lewat nomor pengirim / kode + 4 digit HP; kode orang lain ditolak', async () => {
  const { store, ctx } = siap();
  await store.append('Pesanan Online', pesananContoh({ status: 'DIKIRIM', kurir: 'Grab', link_kirim: 'https://r.grab.com/x' }));
  const t = async (text, id = PEMBELI) => (await jawabPelanggan(ctx, { senderId: id, text }))[0].text;
  assert.match(await t('cek pesanan saya dong'), /CPS-261205-K7M2.*DIKIRIM.*Pantau: https:\/\/r\.grab\.com\/x.*HP tetap aktif/s);
  assert.match(await t('CPS-261205-K7M2'), /\*DIKIRIM\*/);                              // nomor cocok
  const asing = '628111000111';
  assert.match(await t('status CPS-261205-K7M2', asing), /4 digit terakhir HP pemesan/);
  assert.match(await t('status CPS-261205-K7M2 7890', asing), /\*DIKIRIM\*/);
  assert.match(await t('status CPS-261205-ZZZZ', asing), /tidak ditemukan/);
  assert.match(await t('resi saya mana', asing), /Belum ada pesanan atas nomor ini/);
});

test('chatbot: minta admin -> bot diam 12 jam & owner diberi tahu; pesan tak dikenal: bot diam setelah sapaan pertama', async () => {
  const { ctx } = siap();
  const r = await jawabPelanggan(ctx, { senderId: PEMBELI, text: 'mau komplain dong, barang rusak' });
  assert.match(r[0].text, /teruskan ke admin/);
  assert.equal(r[1].nomor, OWNER);
  assert.match(r[1].text, /BOT MENTOK.*Pelanggan meminta admin.*barang rusak/s);
  assert.deepEqual(await jawabPelanggan(ctx, { senderId: PEMBELI, text: 'halo? kok belum dibalas' }), []); // bisu
  const baru = '628222000222';
  const a = await jawabPelanggan(ctx, { senderId: baru, text: 'asdf qwer zxcv uiop lmn' });
  assert.match(a[0].text, /admin akan membalas/);                                         // sapa pertama
  assert.equal(a[1].nomor, OWNER); assert.match(a[1].text, /BOT MENTOK.*Bot tidak memahami pesan ini/s);   // owner diberi tanda
  assert.deepEqual(await jawabPelanggan(ctx, { senderId: baru, text: 'asdf lagi qwer zxcv' }), []);     // tidak spam owner (maks tiap 3 jam)
});

test('handlePesan: chat pribadi pelanggan dijawab bot; #pesanan hanya owner', async () => {
  const { store, ctx } = siap();
  await store.append('Pesanan Online', pesananContoh({ status: 'PO', notif: 'NP' }));
  const kirim = async (id, text) => (await handlePesan(ctx, { id: `m${Math.random()}`, pribadi: true, senderId: id, senderName: 'x', text, waktu: new Date('2026-12-05T04:00:00Z') })).map((x) => x.text).join('\n');
  assert.match(await kirim(PEMBELI, 'halo'), /Selamat datang di \*Cheesy Pen Shells\*/);
  assert.match(await kirim(PEMBELI, '#pesanan'), /khusus owner/);
  assert.match(await kirim(OWNER, '#pesanan'), /Pesanan online.*PO: 1.*Perlu tindakan/s);
});

// ---------- pemesanan lewat chat & obrolan bebas ----------
async function tokoDistributor(harga = { 10: 450000, 50: 2000000, 100: 3800000 }) {
  const store = new MemoryStore();
  const ctx = { store, ownerIds: new Set([OWNER]), sesi: buatSesi(null), terakhir: new Map() };
  for (const kg of [10, 50, 100]) await store.append('Produk', { kode: `FRESH-${kg}`, kategori: 'Distributor', nama: `Paket ${kg} kg`, harga: harga[kg], satuan: `paket ${kg} kg`, aktif: 'ya', urut: kg });
  const t = async (text, id = PEMBELI) => (await jawabPelanggan(ctx, { senderId: id, text })) ?? [];
  return { store, ctx, t, teks: async (text, id) => (await t(text, id)).map((x) => x.text).join('\n') };
}

test('chat: baca item "2 paket 50 kg", "150 kg" (dipecah), "50 kg 3 paket"; kemasan hanya dari kata eksplisit', async () => {
  const { bacaItemChat, bacaKemasanChat } = await import('../src/pelanggan.js');
  const n = (x) => ` ${x} `;
  assert.deepEqual(bacaItemChat(n('mau 2 paket 50 kg')).item, [{ kg: 50, qty: 2 }]);
  assert.deepEqual(bacaItemChat(n('pesan 50 kg 3 paket')).item, [{ kg: 50, qty: 3 }]);
  assert.deepEqual(bacaItemChat(n('mau 150 kg')), { item: [{ kg: 100, qty: 1 }, { kg: 50, qty: 1 }], tidak: [], dekomposisi: true });
  assert.deepEqual(bacaItemChat(n('mau 25 kg')).tidak, [25]);
  assert.deepEqual(bacaItemChat(n('1 paket 100 kg dan 2 paket 10 kg')).item, [{ kg: 100, qty: 1 }, { kg: 10, qty: 2 }]);
  assert.equal(bacaKemasanChat(n('pakai styrofoam ya')), 's');
  assert.equal(bacaKemasanChat(n('yang aman aja')), 's');
  assert.equal(bacaKemasanChat(n('pakai karung')), 'k');
  assert.equal(bacaKemasanChat(n('ongkir gratis ga?')), '');
});

test('chat: "mau 2 paket 50 kg" -> bot tanya kemasan; balas 2 -> ringkasan + total + tautan keranjang terisi', async () => {
  const { teks } = await tokoDistributor();
  const tanya = await teks('Halo, mau 2 paket 50 kg');
  assert.match(tanya, /2 paket 50 kg \(Rp 4\.000\.000\).*Karung.*gratis.*risiko.*Styrofoam.*\+Rp 35\.000 untuk 10 kg.*\+Rp 100\.000 untuk 50 kg.*\+Rp 200\.000 untuk 100 kg.*pesanan ini \+Rp 200\.000/s);
  const hasil = await teks('2');
  assert.match(hasil, /Ringkasan pesanan.*2× Paket 50 kg = Rp 4\.000\.000 \(2 styrofoam\).*Kemasan: \*styrofoam\* \(\+Rp 200\.000\).*Perkiraan total: \*Rp 4\.200\.000\*.*#\/keranjang\?i=FRESH-50:2:s/s);
});

test('chat: sekali jalan "pakai karung", ganti pikiran, 150 kg dipecah, harga belum ada -> serah ke admin', async () => {
  const { teks, t } = await tokoDistributor();
  assert.match(await teks('mau 1 paket 100 kg pakai karung'), /Kemasan: \*karung\* \(gratis.*Perkiraan total: \*Rp 3\.800\.000\*.*i=FRESH-100:1:k/s);
  assert.match(await teks('ganti jadi 1 paket 100 kg pakai styrofoam'), /1× Paket 100 kg = Rp 3\.800\.000 \(2 styrofoam\).*\+Rp 200\.000.*Rp 4\.000\.000/s);
  assert.match(await teks('mau 10 kg pakai karung', '628111222335'), /Karung hanya untuk pembelian minimal 50 kg.*Kemasan: \*styrofoam\*.*Perkiraan total.*\+Rp 35\.000|Kemasan: \*styrofoam\* \(\+Rp 35\.000\)/s);
  const besar = await t('mau 3 paket 100 kg pakai karung', '628111222336');
  assert.match(besar[0].text, /di atas 100 kg.*admin/s); assert.equal(besar[1].nomor, OWNER);
  assert.match(await teks('oke kalau mau 60 kg total', '628111222333'), /Dari permintaan Anda: 1 paket 50 kg \+ 1 paket 10 kg\.\n.*Karung hanya untuk pembelian minimal 50 kg.*Ringkasan pesanan.*Kemasan: \*styrofoam\* \(\+Rp 135\.000\)/s);
  assert.match(await teks('mau 25 kg', '628111222334'), /10, 50, 100 kg.*admin/s);
  const x = await tokoDistributor({ 10: 0, 50: 0, 100: 0 });
  const r = await x.t('mau 1 paket 50 kg styrofoam');
  assert.match(r[0].text, /belum kami umumkan.*admin/s);
  assert.equal(r[1].nomor, OWNER);
});

test('styrofoam: tiap 50 kg Rp100.000, sisa per 10 kg Rp35.000 (maks. Rp100.000), berlaku kelipatan', () => {
  const a = { styroPerKg: 50, styroHarga: 100000, styroHarga10: 35000 };
  const hit = (kg) => biayaStyro(kg, a).biaya;
  assert.deepEqual([10, 20, 30, 40, 50, 60, 100, 150, 110].map(hit), [35000, 70000, 100000, 100000, 100000, 135000, 200000, 300000, 235000]);
});

test('chat: tanya soal kemasan menjelaskan karung vs styrofoam; "ongkir gratis?" tidak dianggap memilih kemasan', async () => {
  const { teks } = await tokoDistributor();
  assert.match(await teks('bedanya karung sama styrofoam apa?'), /Pilihan kemasan.*Karung.*gratis.*Styrofoam.*Rp 35\.000 untuk 10 kg.*Rp 100\.000 untuk 50 kg/s);
  await teks('mau 1 paket 50 kg');
  assert.match(await teks('ongkirnya gratis ga?'), /Pengiriman & PO/);
});

test('obrolan bebas: dijawab Claude kalau ctx.llm terpasang; [[ADMIN]] -> bot diam & owner diberi tahu; batas harian; tanpa llm tetap diam', async () => {
  const { ctx, t, teks } = await tokoDistributor();
  const panggilan = [];
  ctx.llm = async ({ sistem, riwayat }) => { panggilan.push({ sistem, riwayat }); return riwayat.at(-1).content.includes('nego') ? 'Untuk harga khusus saya teruskan ke admin ya kak.\n[[ADMIN]]' : 'Boleh kak, oyster kami dikirim dalam box dingin 🦪'; };
  assert.match(await teks('oyster nya dikirim pakai apa ya biar tetap dingin gitu'), /box dingin/);
  assert.match(panggilan[0].sistem, /FAKTA TOKO.*Paket 50 kg.*Rp 2\.000\.000.*karung gratis.*styrofoam .*Rp 100\.000 untuk 50 kg.*Rp 22\.500 per kg.*\[\[ADMIN\]\]/s);
  await teks('terus kalau jauh gimana kirimnya begitu ya');
  assert.equal(panggilan[1].riwayat.length, 3);                                   // riwayat ikut: user, assistant, user
  const r = await t('boleh nego harga ga kalau ambil banyak banget');
  assert.match(r[0].text, /teruskan ke admin/); assert.ok(!r[0].text.includes('[[ADMIN]]'));
  assert.equal(r[1].nomor, OWNER);
  assert.deepEqual(await t('halo? kok diam'), []);                                // bisu 12 jam setelah serah ke admin
  // tanpa llm: pesan tak dikenal -> sapaan sekali lalu diam (perilaku lama)
  const y = await tokoDistributor();
  assert.match((await y.teks('asdf qwer zxcv uiop lmn')), /admin akan membalas/);
  assert.deepEqual(await y.t('asdf lagi qwer zxcv'), []);
  // llm error -> jatuh ke perilaku lama
  const z = await tokoDistributor(); z.ctx.llm = async () => { throw new Error('putus'); };
  assert.match(await z.teks('asdf qwer zxcv uiop lmn'), /admin akan membalas/);
});

test('klien Claude: POST ke api.anthropic.com dengan kunci & model, mengembalikan teks; tanpa kunci = null', async () => {
  const { buatLlmClaude, MODEL_BAWAAN } = await import('../src/llm.js');
  assert.equal(buatLlmClaude({ apiKey: '' }), null);
  let dikirim;
  const llm = buatLlmClaude({ apiKey: 'kunci-uji', fetchFn: async (url, opsi) => { dikirim = { url, opsi }; return { ok: true, json: async () => ({ content: [{ type: 'text', text: 'Halo kak ' }, { type: 'text', text: '🦪' }] }) }; } });
  assert.equal(await llm({ sistem: 'S', riwayat: [{ role: 'user', content: 'hai' }] }), 'Halo kak 🦪');
  assert.equal(dikirim.url, 'https://api.anthropic.com/v1/messages');
  assert.equal(dikirim.opsi.headers['x-api-key'], 'kunci-uji');
  const badan = JSON.parse(dikirim.opsi.body);
  assert.equal(badan.model, MODEL_BAWAAN); assert.equal(badan.system, 'S'); assert.deepEqual(badan.messages, [{ role: 'user', content: 'hai' }]);
  const gagal = buatLlmClaude({ apiKey: 'k', fetchFn: async () => ({ ok: false, status: 529 }) });
  await assert.rejects(() => gagal({ sistem: 'S', riwayat: [{ role: 'user', content: 'x' }] }), /529/);
});

// ---------- transaksi penuh di chat ----------
const FOTO = (isi = 'bukti') => ({ adaFoto: true, ambilFoto: async () => Buffer.from(isi) });
async function pelangganLanjut(opsi = {}) {
  const x = await tokoDistributor(opsi.harga);
  await x.store.append('Pengaturan', { kunci: 'url_antrian', nilai: 'https://x/exec' });
  return x;
}

test('transaksi di chat: "lanjut" -> nama, alamat, patokan, konfirmasi -> pesanan dibuat (kode unik, kemasan, stok) lalu rekening', async () => {
  const x = await pelangganLanjut();
  await x.store.updateWhere('Produk', (r) => r.kode === 'FRESH-50', { stok: 5 });
  assert.match(await x.teks('mau 2 paket 50 kg pakai styrofoam'), /Ringkasan pesanan.*Balas \*lanjut\*/s);
  assert.match(await x.teks('lanjut'), /Pesanan atas nama siapa/);
  assert.match(await x.teks('Budi Santoso'), /Alamat lengkap pengiriman/);
  assert.match(await x.teks('Jl Melati'), /belum lengkap/);                          // validasi, tetap di langkah alamat
  assert.match(await x.teks('Jl. Melati No. 12 RT 03/04 Sukamaju Depok Jawa Barat'), /Patokannya apa/);
  const cek = await x.teks('pagar hijau depan masjid Al-Ikhlas');
  assert.match(cek, /Mohon dicek.*2× Paket 50 kg = Rp 4\.000\.000 \(2 styrofoam\).*Rp 4\.200\.000.*Penerima: Budi Santoso · HP 6281234567890.*Balas \*ya\*/s);
  const jadi = await x.teks('ya');
  assert.match(jadi, /Pesanan dibuat.*CPS-\d{6}-[A-Z2-9]{4}.*Total transfer: \*Rp 4\.200\.\d{3}\*.*BCA \*1270236941\*.*foto bukti transfer/s);
  const baris = (await x.store.all('Pesanan Online'))[0];
  assert.equal(baris.status, 'MENUNGGU BAYAR'); assert.equal(baris.biaya_kemasan, 200000); assert.equal(baris.kemasan, 'styrofoam');
  assert.equal(baris.total, 4200000 + baris.kode_unik); assert.equal(baris.hp, '6281234567890'); assert.match(baris.token, /^[a-f0-9]{20}$/);
  assert.equal((await x.store.all('Produk')).find((r) => r.kode === 'FRESH-50').stok, 3);   // stok berkurang 2
  // owner otomatis diberi tahu oleh tugas notifikasi yang sudah ada
  assert.match((await tugasPesananOnline(x.ctx))[0].text, /Pesanan baru.*Kemasan: styrofoam \(biaya styrofoam Rp 200\.000\)/s);
});

test('transaksi di chat: batal di tengah jalan, ubah data, kesalahan (stok kurang) -> pesan jelas; tulis admin keluar dari alur', async () => {
  const x = await pelangganLanjut();
  await x.teks('mau 1 paket 100 kg pakai karung'); await x.teks('lanjut');
  assert.match(await x.teks('batal'), /tidak jadi dibuat/);
  assert.equal((await x.store.all('Pesanan Online')).length, 0);
  await x.store.updateWhere('Produk', (r) => r.kode === 'FRESH-50', { stok: 1 });
  await x.teks('mau 2 paket 50 kg pakai karung'); await x.teks('ya'); await x.teks('Budi'); await x.teks('Jl. Melati No. 12 RT 03/04 Depok Jawa Barat'); await x.teks('pagar hijau depan masjid');
  assert.match(await x.teks('ubah'), /isi ulang.*Atas nama siapa/s);
  await x.teks('Budi'); await x.teks('Jl. Melati No. 12 RT 03/04 Depok Jawa Barat'); await x.teks('pagar hijau depan masjid');
  assert.match(await x.teks('ya'), /belum bisa dibuat: Stok Paket 50 kg tinggal 1.*admin/s);
  await x.teks('mau 1 paket 50 kg pakai karung'); await x.teks('lanjut');
  const r = await x.t('tolong admin aja deh');
  assert.match(r[0].text, /teruskan ke admin/); assert.equal(r[1].nomor, OWNER);
});

test('bukti transfer lewat foto: status jadi MENUNGGU VERIFIKASI, foto diteruskan ke owner; tanpa pesanan menunggu -> 🆘 + foto ke owner', async () => {
  const x = await pelangganLanjut();
  await x.store.append('Pesanan Online', pesananContoh({ status: 'MENUNGGU BAYAR', hp: PEMBELI, notif: 'N' }));
  const r = await jawabPelanggan(x.ctx, { senderId: PEMBELI, text: '', ...FOTO('foto-bukti') });
  assert.match(r[0].text, /Bukti transfer pesanan \*CPS-261205-K7M2\* sudah kami terima.*Rp 900\.123/s);
  assert.equal(r[1].nomor, OWNER); assert.equal(r[1].gambar.buffer.toString(), 'foto-bukti'); assert.match(r[1].text, /Bukti transfer masuk lewat chat.*\*123\*.*#pesanan verif CPS-261205-K7M2/s);
  const baris = (await x.store.all('Pesanan Online'))[0];
  assert.equal(baris.status, 'MENUNGGU VERIFIKASI'); assert.equal(baris.bukti, 'via WhatsApp'); assert.match(baris.notif, /B/);
  assert.equal((await tugasPesananOnline(x.ctx)).filter((m) => /Bukti transfer masuk/.test(m.text)).length, 0);   // tidak ada notifikasi ganda
  // foto dari orang tanpa pesanan menunggu bayar (mis. keluhan)
  const lain = await jawabPelanggan(x.ctx, { senderId: '628555000111', text: 'barang saya begini', ...FOTO('foto-keluhan') });
  assert.match(lain[0].text, /teruskan ke admin/);
  assert.equal(lain[1].nomor, OWNER); assert.equal(lain[1].gambar.buffer.toString(), 'foto-keluhan'); assert.match(lain[1].text, /BOT MENTOK.*mengirim foto/s);
});

test('barang sampai: pelanggan bilang sudah sampai -> terima kasih + review + ditunggu order berikutnya, owner diminta tandai selesai; pesan SELESAI otomatis', async () => {
  const x = await pelangganLanjut();
  await x.store.append('Pesanan Online', pesananContoh({ status: 'DIKIRIM', hp: PEMBELI, notif: 'NPK', link_kirim: 'https://r.grab.com/x' }));
  const r = await x.t('Barang sudah sampai kak, makasih ya');
  assert.match(r[0].text, /terima kasih sudah memberi kabar.*review.*#\/pesanan\/tok123.*Ditunggu orderan berikutnya/s);
  assert.equal(r[1].nomor, OWNER); assert.match(r[1].text, /konfirmasi barang sudah sampai.*#pesanan selesai CPS-261205-K7M2/s);
  await x.store.updateWhere('Pesanan Online', () => true, { status: 'SELESAI' });
  const s = await tugasPesananOnline(x.ctx);
  assert.equal(s[0].nomor, PEMBELI);
  assert.match(s[0].text, /sudah selesai.*Terima kasih banyak.*review.*Ditunggu orderan berikutnya.*chat di sini/s);
  // tanpa pesanan berjalan: "sudah sampai" tidak salah arah
  assert.match(await x.teks('sudah sampai kah?', '628555000999'), /Belum ada pesanan/);
});

test('#cs: owner melihat chat yang menunggu admin dan membukanya kembali; pelanggan boleh lanjut dengan bot setelahnya', async () => {
  const { handlePesan } = await import('../src/handlers.js');
  const x = await pelangganLanjut();
  await x.t('mau komplain dong, barang rusak');
  assert.deepEqual(await x.t('halo?'), []);
  const dm = (id, text) => handlePesan(x.ctx, { id: `m${Math.random()}`, pribadi: true, senderId: id, senderName: 'x', text, waktu: new Date() }).then((r) => r.map((m) => m.text).join('\n'));
  assert.match(await dm(PEMBELI, '#cs'), /khusus owner/);
  const daftar = await dm(OWNER, '#cs');
  assert.match(daftar, /Chat pelanggan menunggu admin.*6281234567890.*Pelanggan meminta admin.*barang rusak.*#cs buka NOMOR/s);
  assert.match(await dm(OWNER, '#cs buka 6281234567890'), /Bot menjawab lagi di chat 6281234567890/);
  assert.match(await dm(OWNER, '#cs'), /Tidak ada chat pelanggan yang menunggu admin/);
  assert.match(await x.teks('halo'), /Selamat datang/);
});

test('Claude diberi data pesanan pelanggan itu (bisa menjawab "pesanan saya sudah sampai mana")', async () => {
  const x = await pelangganLanjut();
  await x.store.append('Pesanan Online', pesananContoh({ status: 'DIKIRIM', hp: PEMBELI, link_kirim: 'https://r.grab.com/x' }));
  let sistem = '';
  x.ctx.llm = async (m) => { sistem = m.sistem; return 'Pesanan kakak sedang dikirim ya 🚚'; };
  assert.match(await x.teks('kak tolong bantu cek yang kemarin itu kira kira kapan nyampenya ya soalnya mau dipakai'), /sedang dikirim/);
  assert.match(sistem, /PESANAN PELANGGAN INI.*CPS-261205-K7M2.*status DIKIRIM.*r\.grab\.com/s);
});

test('transaksi di chat: nomor pengirim tersembunyi (bukan nomor telepon) -> bot menanyakan HP aktif untuk kurir', async () => {
  const x = await pelangganLanjut();
  const id = '158736428191833';                                              // ID tersembunyi WhatsApp, bukan nomor telepon
  await x.teks('mau 1 paket 10 kg pakai karung', id); await x.teks('lanjut', id);
  assert.match(await x.teks('Siti', id), /Nomor HP aktif untuk kurir/);
  assert.match(await x.teks('12345', id), /Nomor HP belum benar/);
  assert.match(await x.teks('0812 3456 7890', id), /Alamat lengkap/);
  await x.teks('Jl. Kenanga No. 5 RT 01/02 Bekasi Jawa Barat', id); const cek = await x.teks('pagar putih dekat warung', id);
  assert.match(cek, /HP 6281234567890/);
  assert.match(await x.teks('ya', id), /Pesanan dibuat/);
  assert.equal((await x.store.all('Pesanan Online'))[0].hp, '6281234567890');
});
