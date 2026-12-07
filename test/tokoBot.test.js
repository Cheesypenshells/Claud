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
  assert.match(r[1].text, /Pelanggan minta admin.*barang rusak/s);
  assert.deepEqual(await jawabPelanggan(ctx, { senderId: PEMBELI, text: 'halo? kok belum dibalas' }), []); // bisu
  const baru = '628222000222';
  const a = await jawabPelanggan(ctx, { senderId: baru, text: 'asdf qwer zxcv uiop lmn' });
  assert.match(a[0].text, /admin akan membalas/);                                         // sapa pertama
  assert.deepEqual(await jawabPelanggan(ctx, { senderId: baru, text: 'asdf lagi qwer zxcv' }), []);
});

test('handlePesan: chat pribadi pelanggan dijawab bot; #pesanan hanya owner', async () => {
  const { store, ctx } = siap();
  await store.append('Pesanan Online', pesananContoh({ status: 'PO', notif: 'NP' }));
  const kirim = async (id, text) => (await handlePesan(ctx, { id: `m${Math.random()}`, pribadi: true, senderId: id, senderName: 'x', text, waktu: new Date('2026-12-05T04:00:00Z') })).map((x) => x.text).join('\n');
  assert.match(await kirim(PEMBELI, 'halo'), /Selamat datang di \*Cheesy Pen Shells\*/);
  assert.match(await kirim(PEMBELI, '#pesanan'), /khusus owner/);
  assert.match(await kirim(OWNER, '#pesanan'), /Pesanan online.*PO: 1.*Perlu tindakan/s);
});
