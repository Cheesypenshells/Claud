import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handlePesan } from '../src/handlers.js';
import { MemoryStore } from '../src/store/memory.js';
import { buatSesi } from '../src/sesi.js';
import { bacaPengeluaranPribadi, hitungJatah, tebakKategoriPribadi, TAB_PRIBADI, buatFilePribadi, idDariLink } from '../src/pribadi.js';
import { KOLOM_PRIBADI } from '../src/schema.js';

const OWNER = '6281111111111';
const G = 'pribadi@g.us';
const WAKTU = new Date('2026-11-28T07:00:00Z'); // 28 Nov 2026, 14.00 WIB

const ID_FILE = '1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789';

function setup() {
  const store = new MemoryStore();
  const filePribadi = {};
  const pribadi = buatFilePribadi({
    emailBot: 'bot-cps@contoh.iam.gserviceaccount.com',
    buatStore: (id) => {
      if (id !== ID_FILE) return { init: async () => { throw new Error('403'); } };
      filePribadi[id] = filePribadi[id] || new MemoryStore(KOLOM_PRIBADI);
      return filePribadi[id];
    },
  });
  const ctx = { store, pribadi, ownerIds: new Set([OWNER]), sesi: buatSesi(null), terakhir: new Map() };
  let n = 0;
  const kirim = async (text, extra = {}) => {
    const res = await handlePesan(ctx, {
      id: `m${++n}`, groupId: G, groupName: 'Pengeluaran George Valentino', senderId: OWNER, senderName: 'George',
      text, adaFoto: false, waktu: WAKTU, ...extra,
    });
    return res.map((r) => r.text).join('\n');
  };
  return { store, ctx, kirim, filePribadi };
}

async function daftar(kirim) {
  assert.match(await kirim('#mulai'), /5 = Grup \*pengeluaran pribadi\*/);
  const r = await kirim('5');
  assert.match(r, /grup pengeluaran pribadi/);
  assert.match(r, /sambungkan file pribadi[\s\S]*bot-cps@contoh/);
  assert.match(await kirim(`#sambung https://docs.google.com/spreadsheets/d/${ID_FILE}/edit#gid=0`), /File pribadi tersambung/);
}

test('format multi-baris yang disepakati: tag kategori, keterangan, nominal, metode', () => {
  const { items } = bacaPengeluaranPribadi('#konsumsi\nMakan siang nasi padang\n25000\ncash', '2026-11-28');
  assert.deepEqual(items, [{ keterangan: 'Makan siang nasi padang', nominal: 25000, kategori: 'Konsumsi', metode: 'Cash', tanggal: '' }]);
});

test('satu per baris: kategori ditebak, metode & tanggal dibaca', () => {
  const { items } = bacaPengeluaranPribadi('bensin 50rb\nobat batuk 35rb qris\ntraktir mama 200rb tgl 25 nov', '2026-11-28');
  assert.deepEqual(items.map((i) => [i.keterangan, i.nominal, i.kategori, i.metode, i.tanggal]), [
    ['bensin', 50000, 'Transportasi', 'Cash', ''],
    ['obat batuk', 35000, 'Kesehatan', 'QRIS', ''],
    ['traktir mama', 200000, 'Sosial & Keluarga', 'Cash', '2026-11-25'],
  ]);
  assert.equal(tebakKategoriPribadi('token listrik gudang ruko'), 'Tagihan');
  assert.equal(tebakKategoriPribadi('sikat gigi'), 'Kebutuhan Pribadi');
  assert.equal(tebakKategoriPribadi('nonton bioskop'), 'Keinginan Pribadi');
  assert.equal(tebakKategoriPribadi('kursus bahasa inggris'), 'Pendidikan');
  assert.equal(tebakKategoriPribadi('beli sesuatu'), null);
});

test('jatah 5 juta: lewat jatah jadi utang yang memotong bulan berikutnya, sisa tidak dibawa', () => {
  const rows = [
    { tanggal: '2026-10-05', nominal: 5_300_000, status: 'OK' },
    { tanggal: '2026-11-02', nominal: 1_000_000, status: 'OK' },
    { tanggal: '2026-11-03', nominal: 999_999, status: 'BATAL' },
  ];
  assert.deepEqual(hitungJatah(rows, '2026-10'), { jatah: 5_000_000, jatahDasar: 5_000_000, utangLalu: 0, terpakai: 5_300_000, sisa: -300_000 });
  assert.deepEqual(hitungJatah(rows, '2026-11'), { jatah: 4_700_000, jatahDasar: 5_000_000, utangLalu: 300_000, terpakai: 1_000_000, sisa: 3_700_000 });
  // November tidak lewat jatah: Desember kembali penuh 5 juta.
  assert.equal(hitungJatah(rows, '2026-12').jatah, 5_000_000);
});

test('alur grup: daftar, catat dengan foto, sisa jatah, koreksi reply, rekap', async () => {
  const { store, kirim, filePribadi } = setup();
  await daftar(kirim);

  const r1 = await kirim('#konsumsi\nMakan siang nasi padang\n25000\ncash', { adaFoto: true });
  assert.match(r1, /Tercatat/);
  assert.match(r1, /GV0001 · 📅 28 Nov 2026/);
  assert.match(r1, /Konsumsi – Makan siang nasi padang/);
  assert.match(r1, /\*Rp 25.000\* \(Cash\)/);
  assert.match(r1, /Bukti: Foto struk ✓/);
  assert.match(r1, /Sisa jatah: \*Rp 4.975.000\*/);

  // Kategori tidak jelas -> Tak Terduga sementara, reply angka untuk pindah.
  const r2 = await kirim('beli sesuatu 100rb');
  assert.match(r2, /GV0002 belum jelas/);
  assert.match(await kirim('6', { kutipan: { teks: r2, id: 'x' } }), /GV0002 dipindah ke \*Kesehatan\*/);
  assert.match(await kirim('harusnya 120rb', { kutipan: { teks: r2, id: 'x' } }), /Rp 100.000 → \*Rp 120.000\*/);

  // Obrolan tanpa nominal diabaikan.
  assert.equal(await kirim('oke siap'), '');

  const rekap = await kirim('rekap');
  assert.match(rekap, /Rekap Pengeluaran November 2026/);
  assert.match(rekap, /Konsumsi: \*Rp 25.000\*/);
  assert.match(rekap, /Kesehatan: \*Rp 120.000\*/);
  assert.match(rekap, /Sisa jatah: \*Rp 4.855.000\*/);

  assert.match(await kirim('#batal GV0001'), /GV0001 .* dibatalkan/);
  assert.match(await kirim('#sisa'), /Sisa jatah: \*Rp 4.880.000\*/);

  // Lewat jatah.
  assert.match(await kirim('#keinginan\nhp baru 6jt\ntransfer'), /Lewat jatah Rp 1.120.000[\s\S]*Desember 2026/);

  // Data pribadi hanya di file pribadi; PEMBUKUAN perusahaan tidak punya tab itu dan Transaksi tetap kosong.
  assert.equal((await store.all('Transaksi')).length, 0);
  assert.equal(store.data[TAB_PRIBADI], undefined);
  assert.equal((await filePribadi[ID_FILE].all(TAB_PRIBADI)).length, 3);
});

test('foto tanpa nominal di caption: nominal dibaca dari struk', async () => {
  const { ctx, kirim } = setup();
  await daftar(kirim);
  ctx.bacaGambar = async () => 'APOTEK SEHAT\n26/11/2026\nPanadol 1 x 18.500\nTOTAL Rp 18.500';
  const r = await kirim('#kesehatan', { adaFoto: true, ambilFoto: async () => Buffer.from('x') });
  assert.match(r, /Kesehatan – Belanja \(dari foto struk\)/);
  assert.match(r, /Rp 18.500/);
  assert.match(r, /26 Nov 2026/);
});

test('sebelum file pribadi disambungkan, tidak ada yang dicatat di mana pun', async () => {
  const { store, kirim, filePribadi } = setup();
  await kirim('#mulai');
  await kirim('5');
  assert.match(await kirim('bensin 50rb'), /belum disambungkan[\s\S]*belum dicatat/);
  assert.equal(await kirim('oke'), '');
  // Link yang belum dibagikan ke bot ditolak, tetap belum tersambung.
  assert.match(await kirim('#sambung https://docs.google.com/spreadsheets/d/1ZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZ/edit'), /belum bisa dibuka bot/);
  assert.match(await kirim('bensin 50rb'), /belum disambungkan/);
  assert.equal((await store.all('Transaksi')).length, 0);
  assert.equal(Object.keys(filePribadi).length, 0);
  assert.equal(idDariLink('1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789'), '1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789');
});
