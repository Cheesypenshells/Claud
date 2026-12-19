import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { randomUUID } from 'node:crypto';

// Apps Script dijalankan di vm dengan "sheet" di memori.
function buatToko(atur = {}) {
  const c = {};
  vm.createContext(c);
  vm.runInContext(readFileSync(new URL('../apps-script/Code.gs', import.meta.url), 'utf8'), c);
  const tabel = {};
  const cache = new Map();
  let menit = 0;
  const file = [];
  Object.assign(c, {
    JSON: JSON, Math: Math, Date: Date,
    tab_: (nama) => { tabel[nama] ||= []; return { nama }; },
    baca_: (t) => tabel[t.nama].map((r, i) => ({ ...r, _baris: i + 2 })),
    tulisBaris_: (t, o) => { tabel[t.nama].push({ ...o }); },
    ubah_: (t, baris, o) => { Object.assign(tabel[t.nama][baris - 2], o); },
    sekarang_: () => `2026-12-05 10:${String(menit++ % 60).padStart(2, '0')}:00`,
    atur_: (k) => atur[k] || '',
    aturSimpan_: (k, v) => { atur[k] = v; },
    cekPinPic_: (pin) => { if (pin !== '9999') throw new Error('PIN PIC salah.'); },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    CacheService: { getScriptCache: () => ({ get: (k) => cache.get(k) ?? null, put: (k, v) => cache.set(k, v), remove: (k) => cache.delete(k) }) },
    Utilities: {
      formatDate: (d, z, f) => (f === 'yyMMdd' ? '261205' : '2026-12-05'), getUuid: () => randomUUID(),
      newBlob: (b, tipe, nama) => ({ b, tipe, nama, getContentType: () => tipe, getBytes: () => b }),
      base64Decode: (s) => Buffer.from(s, 'base64'), base64Encode: (b) => Buffer.from(b).toString('base64'),
    },
    folderToko_: () => ({ createFile: (blob) => { file.push(blob); return { getId: () => `F${file.length}` }; } }),
    DriveApp: { getFileById: (id) => ({ getBlob: () => file[Number(id.slice(1)) - 1] }) },
    ContentService: { createTextOutput: (t) => ({ isi: t, setMimeType() { return this; } }), MimeType: { JSON: 'json' } },
  });
  return { c, tabel, atur, file };
}
const alamatBagus = { nama: 'Budi Santoso', hp: '0812-3456-7890', alamat: 'Jl. Melati No. 12 RT 03/04 Kelurahan Sukamaju', patokan: 'Pagar hijau dekat masjid', catatan: '' };
const buka = (c, harga = { 'FRESH-10': 450000, 'FRESH-50': 2000000, 'FRESH-100': 3800000 }) => {
  for (const [kode, h] of Object.entries(harga)) c.adminToko({ pin: '9999', op: 'produk', kode, harga: h });
};

test('toko: katalog awal = 1 produk eceran (harga belum diatur = "segera") + 3 kategori Distributor Rp 22.500/kg (10/50/100 kg)', () => {
  const { c } = buatToko();
  const t = JSON.parse(JSON.stringify(c.tokoPublik()));
  assert.deepEqual(t.produk.map((p) => p.kode), ['FRESH-ECER', 'FRESH-10', 'FRESH-50', 'FRESH-100']);
  assert.deepEqual(t.produk.map((p) => p.kategori), ['Oyster Fresh', 'Distributor', 'Distributor', 'Distributor']);
  assert.deepEqual(t.produk.map((p) => p.harga), [0, 225000, 1125000, 2250000]);
  assert.deepEqual(t.produk.map((p) => p.segera), [true, false, false, false]);
  assert.match(t.produk[1].nama, /Kategori 1/); assert.match(t.produk[3].nama, /100 kg atau lebih/);
  assert.equal(t.styroHarga10, 35000);
  assert.equal(t.rekening, '1270236941');
  assert.equal(t.atasNama, 'George Vallentino');
  assert.equal(t.adminWa, '6287766444003');
  assert.throws(() => c.buatPesananToko({ ...alamatBagus, items: [{ kode: 'FRESH-ECER', qty: 1 }] }), /belum dibuka untuk dipesan/);
});

test('toko: pesanan dihitung ulang di server, kode unik 3 digit terakhir acak & tidak sama antar pesanan', () => {
  const { c, tabel } = buatToko();
  buka(c);
  const akhir = new Set();
  for (let i = 0; i < 40; i++) {
    const hp = `0812000${String(i).padStart(4, '0')}`;
    const r = c.buatPesananToko({ ...alamatBagus, hp, items: [{ kode: 'FRESH-10', qty: 1, harga: 1 }] }); // harga dari browser diabaikan
    assert.equal(r.subtotal, 450000);
    assert.ok(r.kodeUnik >= 1 && r.kodeUnik <= 199, `kode unik ${r.kodeUnik}`);
    assert.equal(r.biayaKemasan, 35000); assert.equal(r.kemasan, 'styrofoam'); // di bawah 50 kg karung tidak boleh: otomatis styrofoam
    assert.equal(r.total, 450000 + 35000 + r.kodeUnik);
    assert.ok(!akhir.has(r.total % 1000), 'tiga digit terakhir tidak boleh kembar');
    akhir.add(r.total % 1000);
    assert.match(r.kode, /^CPS-261205-[A-Z2-9]{4}$/);
    assert.equal(r.status, 'MENUNGGU BAYAR');
  }
  assert.equal(tabel['Pesanan Online'].length, 40);
});

test('toko: validasi alamat, HP, patokan, keranjang, jumlah & anti-spam', () => {
  const { c } = buatToko();
  buka(c);
  const ok = { ...alamatBagus, items: [{ kode: 'FRESH-10', qty: 1 }] };
  assert.throws(() => c.buatPesananToko({ ...ok, alamat: 'jl mawar' }), /Alamat belum lengkap/);
  assert.throws(() => c.buatPesananToko({ ...ok, hp: '12345' }), /Nomor HP belum benar/);
  assert.throws(() => c.buatPesananToko({ ...ok, patokan: 'a' }), /patokan/);
  assert.throws(() => c.buatPesananToko({ ...ok, items: [] }), /Keranjang masih kosong/);
  assert.throws(() => c.buatPesananToko({ ...ok, items: [{ kode: 'FRESH-10', qty: 21 }] }), /Maksimal 20/);
  assert.throws(() => c.buatPesananToko({ ...ok, items: [{ kode: 'XXX', qty: 1 }] }), /Keranjang masih kosong/);
  for (let i = 0; i < 5; i++) c.buatPesananToko({ ...ok, hp: '081299990000' });
  assert.throws(() => c.buatPesananToko({ ...ok, hp: '081299990000' }), /Terlalu banyak pesanan/);
});

test('toko: stok berkurang saat pesan, kembali saat dibatalkan, habis tidak bisa dipesan', () => {
  const { c, tabel } = buatToko();
  buka(c);
  c.adminToko({ pin: '9999', op: 'produk', kode: 'FRESH-50', stok: 2 });
  const p = c.buatPesananToko({ ...alamatBagus, items: [{ kode: 'FRESH-50', qty: 2 }] });
  assert.equal(tabel.Produk.find((r) => r.kode === 'FRESH-50').stok, 0);
  assert.throws(() => c.buatPesananToko({ ...alamatBagus, hp: '081211110000', items: [{ kode: 'FRESH-50', qty: 1 }] }), /Stok .* tinggal 0/);
  assert.equal(JSON.parse(JSON.stringify(c.tokoPublik())).produk.find((x) => x.kode === 'FRESH-50').habis, true);
  c.adminToko({ pin: '9999', op: 'batal', token: p.token, catatan: 'dibatalkan pembeli' });
  assert.equal(tabel.Produk.find((r) => r.kode === 'FRESH-50').stok, 2);
});

test('toko: bukti transfer privat, status berjalan, lacak aman (tanpa alamat/HP penuh), admin butuh PIN', () => {
  const { c, tabel, file } = buatToko();
  buka(c);
  const p = c.buatPesananToko({ ...alamatBagus, items: [{ kode: 'FRESH-10', qty: 2 }, { kode: 'FRESH-100', qty: 1 }] });
  assert.equal(p.subtotal, 900000 + 3800000);
  assert.throws(() => c.unggahBukti({ token: p.token, foto: 'bukan foto' }), /Foto tidak terbaca/);
  const foto = `data:image/jpeg;base64,${Buffer.from('bukti-trf').toString('base64')}`;
  const b = c.unggahBukti({ token: p.token, foto });
  assert.equal(b.status, 'MENUNGGU VERIFIKASI');
  assert.equal(file.length, 1);
  assert.equal(tabel['Pesanan Online'][0].bukti, 'F1');
  // lacak: lewat token, atau kode + 4 digit akhir HP
  const l1 = JSON.parse(JSON.stringify(c.lacakPesanan({ t: p.token })));
  assert.equal(l1.hp, '••••7890');
  assert.ok(!JSON.stringify(l1).includes('Melati') && !JSON.stringify(l1).includes('081234567890') && !JSON.stringify(l1).includes('6281234567890'));
  assert.equal(c.lacakPesanan({ k: p.kode.toLowerCase(), h: '7890' }).kode, p.kode);
  assert.throws(() => c.lacakPesanan({ k: p.kode, h: '0000' }), /tidak ditemukan/);
  // admin
  assert.throws(() => c.adminToko({ pin: '0000', op: 'daftar' }), /PIN PIC salah/);
  const d = JSON.parse(JSON.stringify(c.adminToko({ pin: '9999', op: 'daftar' })));
  assert.equal(d.pesanan[0].alamat.includes('Melati'), true);
  assert.equal(d.hitung['MENUNGGU VERIFIKASI'], 1);
  assert.match(c.adminToko({ pin: '9999', op: 'bukti', token: p.token }).dataUrl, /^data:image\/jpeg;base64,/);
  // tolak -> pembeli boleh unggah ulang
  assert.equal(c.adminToko({ pin: '9999', op: 'tolak', token: p.token, catatan: 'nominal beda' }).status, 'MENUNGGU BAYAR');
  assert.equal(c.lacakPesanan({ t: p.token }).catatanAdmin, 'nominal beda');
  c.unggahBukti({ token: p.token, foto });
  assert.throws(() => c.adminToko({ pin: '9999', op: 'kirim', token: p.token, link: 'https://x' }), /setelah transfer diverifikasi/);
  assert.equal(c.adminToko({ pin: '9999', op: 'verifikasi', token: p.token }).status, 'PO');
  assert.throws(() => c.unggahBukti({ token: p.token, foto }), /tidak menunggu bukti/);
  assert.throws(() => c.adminToko({ pin: '9999', op: 'kirim', token: p.token, link: 'javascript:alert(1)' }), /https/);
  const k = c.adminToko({ pin: '9999', op: 'kirim', token: p.token, link: 'https://r.grab.com/abc', kurir: 'Grab' });
  assert.equal(k.status, 'DIKIRIM');
  assert.equal(k.linkKirim, 'https://r.grab.com/abc');
  assert.equal(c.lacakPesanan({ t: p.token }).bisaNilai, true);
  c.nilaiToko({ token: p.token, bintang: 5, ulasan: 'Segar sekali' });
  assert.equal(c.lacakPesanan({ t: p.token }).bintang, 5);
  assert.equal(c.adminToko({ pin: '9999', op: 'selesai', token: p.token }).status, 'SELESAI');
  assert.throws(() => c.adminToko({ pin: '9999', op: 'batal', token: p.token }), /sudah selesai/);
});

test('toko: toko bisa ditutup dari admin; pengaturan rekening hanya kunci yang diizinkan; doPost merutekan aksi', () => {
  const { c, atur } = buatToko();
  buka(c);
  c.adminToko({ pin: '9999', op: 'atur', kunci: 'toko_buka', nilai: '0' });
  assert.equal(atur.toko_buka, '0');
  assert.throws(() => c.buatPesananToko({ ...alamatBagus, items: [{ kode: 'FRESH-10', qty: 1 }] }), /ditutup sementara/);
  assert.throws(() => c.adminToko({ pin: '9999', op: 'atur', kunci: 'pin_owner', nilai: '1' }), /tidak dikenal/);
  c.adminToko({ pin: '9999', op: 'atur', kunci: 'toko_buka', nilai: '1' });
  const hasil = JSON.parse(c.doPost({ postData: { contents: JSON.stringify({ aksi: 'pesan', ...alamatBagus, items: [{ kode: 'FRESH-10', qty: 1 }] }) } }).isi);
  assert.equal(hasil.ok, true);
  assert.equal(hasil.data.subtotal, 450000);
  const gagal = JSON.parse(c.doPost({ postData: { contents: JSON.stringify({ aksi: 'admin', pin: '1', op: 'daftar' }) } }).isi);
  assert.deepEqual(gagal, { ok: false, pesan: 'PIN PIC salah.' });
  assert.equal(JSON.parse(c.doPost({ postData: { contents: 'bukan json' } }).isi).ok, false);
});

test('toko: karung minimal 50 kg per item; di bawah itu paksa styrofoam', () => {
  const { c } = buatToko(); buka(c);
  const ok = { ...alamatBagus, hp: '081299990001' };
  const a = c.buatPesananToko({ ...ok, items: [{ kode: 'FRESH-10', qty: 4, kemasan: 'karung' }] });   // 40 kg
  assert.equal(a.kemasan, 'styrofoam'); assert.equal(a.biayaKemasan, 100000);
  const b = c.buatPesananToko({ ...ok, hp: '081299990002', items: [{ kode: 'FRESH-10', qty: 5, kemasan: 'karung' }] });   // 50 kg
  assert.equal(b.kemasan, 'karung'); assert.equal(b.biayaKemasan, 0);
});

test('toko: kemasan paket distributor — karung gratis (bawaan), styrofoam Rp100.000 per 50 kg (dibulatkan ke atas), masuk total & ringkasan', () => {
  const { c, tabel } = buatToko();
  buka(c, { 'FRESH-ECER': 35000, 'FRESH-10': 450000, 'FRESH-50': 2000000, 'FRESH-100': 3800000 });
  const ok = { ...alamatBagus };
  // karung (bawaan): tanpa biaya
  const a = c.buatPesananToko({ ...ok, hp: '081200000001', items: [{ kode: 'FRESH-50', qty: 1 }] });
  assert.equal(a.biayaKemasan, 0); assert.equal(a.kemasan, 'karung'); assert.equal(a.total, 2000000 + a.kodeUnik);
  assert.match(a.ringkas, /1× .*50 kg.*\(karung\)/);
  // styrofoam: 100 kg = 2 styrofoam = Rp200.000
  const b = c.buatPesananToko({ ...ok, hp: '081200000002', items: [{ kode: 'FRESH-100', qty: 1, kemasan: 'styrofoam' }] });
  assert.equal(b.biayaKemasan, 200000); assert.equal(b.total, 3800000 + 200000 + b.kodeUnik); assert.match(b.ringkas, /\(2 styrofoam\)/);
  // 10 kg x 3 paket = 30 kg -> 1 styrofoam; 50 kg x 3 = 150 kg -> 3 styrofoam
  const d = c.buatPesananToko({ ...ok, hp: '081200000003', items: [{ kode: 'FRESH-10', qty: 3, kemasan: 'styrofoam' }, { kode: 'FRESH-50', qty: 3, kemasan: 'styrofoam' }] });
  assert.equal(d.biayaKemasan, 100000 + 300000);
  // produk eceran: tidak ada kemasan
  const e = c.buatPesananToko({ ...ok, hp: '081200000004', items: [{ kode: 'FRESH-ECER', qty: 1, kemasan: 'styrofoam' }] });
  assert.equal(e.biayaKemasan, 0); assert.equal(e.kemasan, '');
  // pilihan ngawur -> karung; tercatat di sheet
  const f = c.buatPesananToko({ ...ok, hp: '081200000005', items: [{ kode: 'FRESH-50', qty: 1, kemasan: 'ngawur' }] });
  assert.equal(f.kemasan, 'karung');
  assert.equal(tabel['Pesanan Online'][1].kemasan, 'styrofoam'); assert.equal(tabel['Pesanan Online'][1].biaya_kemasan, 200000);
  // harga styrofoam bisa diatur dari Pengaturan
  c.adminToko({ pin: '9999', op: 'atur', kunci: 'styrofoam_harga', nilai: '120000' });
  const g = c.buatPesananToko({ ...ok, hp: '081200000006', items: [{ kode: 'FRESH-50', qty: 1, kemasan: 'styrofoam' }] });
  assert.equal(g.biayaKemasan, 120000);
  assert.equal(JSON.parse(JSON.stringify(c.tokoPublik())).styroHarga, 120000);
});
