import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { MemoryStore } from '../src/store/memory.js';
import { buatSesi } from '../src/sesi.js';
import { KOLOM } from '../src/schema.js';
import { tugasLaporanTim, perintahLapor } from '../src/laporanTim.js';
import { teksCatatanPagi } from '../src/catatanHarian.js';

const OWNER = '6285930250416';
function buatGs() {
  const c = {}; vm.createContext(c);
  vm.runInContext(readFileSync(new URL('../apps-script/Code.gs', import.meta.url), 'utf8'), c);
  const tabel = { 'Laporan Tim': [] }, cache = new Map(), foto = [];
  Object.assign(c, {
    tab_: (n) => ({ nama: n }), namaTim_: () => [], tulisBaris_: (t, o) => tabel[t.nama].push({ ...o }), sekarang_: () => '2026-12-05 10:00:00',
    simpanFoto_: (d, nama) => { foto.push({ d, nama }); return { id: `FOTO${foto.length}` }; },
    CacheService: { getScriptCache: () => ({ get: (k) => cache.get(k) ?? null, put: (k, v) => cache.set(k, v) }) },
    Utilities: { formatDate: () => '261205100000' },
    HtmlService: { createHtmlOutput: (h) => ({ html: h, setTitle() { return this; }, addMetaTag() { return this; } }) },
  });
  return { c, tabel, foto };
}

test('Apps Script: laporan anonim tanpa identitas ATAU pakai nama; foto opsional, validasi & batas per event', () => {
  const { c, tabel, foto } = buatGs();
  const kolom = JSON.parse(JSON.stringify(c.KOLOM_LAPOR)).map((x) => x[0]);
  assert.ok(!kolom.some((k) => /hp|nomor|kontak|email|ip|sesi|perangkat/i.test(k)), 'tidak ada kolom identitas selain Pelapor (diisi hanya kalau pelapor memilih pakai nama)');
  assert.throws(() => c.kirimLaporanTim({ kode: 'PLM26-12', detail: 'x' }), /tulis detail/);
  assert.equal(c.kirimLaporanTim({ kode: 'PLM26-12', bagian: 'Plating', kategori: 'Oyster pecah / rusak', detail: 'tiga oyster pecah di nampan', foto: 'data:image/jpeg;base64,AAA' }), true);
  const r = tabel['Laporan Tim'][0];
  assert.equal(r.pelapor, '');                                         // anonim: kosong
  assert.equal(r.bagian, 'Plating'); assert.equal(r.kategori, 'Oyster pecah / rusak'); assert.equal(r.status, 'BARU'); assert.equal(r.foto, 'FOTO1');
  assert.match(r.id, /^A2612051000\d\d\d{2}$|^A\d{12}\d{2}$/);
  c.kirimLaporanTim({ kode: 'PLM26-12', bagian: 'ngawur', kategori: 'ngawur', detail: 'masalah lain nih' });
  assert.equal(tabel['Laporan Tim'][1].bagian, 'Umum / tidak tahu'); assert.equal(tabel['Laporan Tim'][1].kategori, 'Lainnya');
  assert.equal(foto.length, 1);
  // anonim: nama yang ikut terkirim dari browser DIABAIKAN
  c.kirimLaporanTim({ kode: 'PLM26-12', detail: 'laporan anonim tapi ada nama terselip', nama: 'Budi', denganNama: false });
  assert.equal(tabel['Laporan Tim'][2].pelapor, '');
  // pakai nama: wajib diisi, dirapikan
  assert.throws(() => c.kirimLaporanTim({ kode: 'PLM26-12', detail: 'laporan dengan nama kosong', denganNama: true, nama: ' ' }), /isi namamu/);
  c.kirimLaporanTim({ kode: 'PLM26-12', detail: 'laporan dengan nama saya', denganNama: true, nama: '  Budi   Santoso ' });
  assert.equal(tabel['Laporan Tim'][3].pelapor, 'Budi Santoso');
  assert.throws(() => c.kirimLaporanTim({ kode: 'X', detail: 'halo ini panjang', foto: 'x'.repeat(3600000) }), /terlalu besar/);
  for (let i = 0; i < 35; i++) c.kirimLaporanTim({ kode: 'PLM26-12', detail: 'laporan nomor ' + i });
  assert.throws(() => c.kirimLaporanTim({ kode: 'PLM26-12', detail: 'laporan ke-41 kah' }), /Terlalu banyak laporan/);
});

test('Apps Script: halaman ?p=lapor berisi kode event, kategori, bagian, dua pilihan (anonim / pakai nama) dan saran nama tim', () => {
  const { c } = buatGs();
  const h = c.doGet({ parameter: { p: 'lapor', e: 'PLM26-12' } }).html;
  assert.match(h, /var KODE="PLM26-12"/);
  assert.match(h, /Oyster pecah \/ rusak/);
  assert.match(h, /"Getok"/);
  assert.match(h, /Tanpa nama \(anonim\)/);
  assert.match(h, /Pakai nama saya/);
  assert.match(h, /NAMA=\[\]/);                 // belum ada tim -> daftar saran kosong
  assert.ok(!h.includes('__NAMA__'));
  assert.ok(!h.includes('__KODE__') && !h.includes('__ASET__') && !h.includes('__BAGIAN__'));
});

test('skema tab Laporan Tim sama dengan Apps Script dan tanpa kolom identitas', () => {
  const { c } = buatGs();
  assert.deepEqual(KOLOM['Laporan Tim'].kolom.map((x) => [x.key, x.label]), JSON.parse(JSON.stringify(c.KOLOM_LAPOR)));
});

test('bot: laporan BARU diteruskan ke PIC & owner (anonim tanpa nama, atau dengan nama pelapor), sekali saja; #lapor mengirim QR + link', async () => {
  const store = new MemoryStore();
  const ctx = { store, ownerIds: new Set([OWNER]), sesi: buatSesi(null), terakhir: new Map() };
  await store.append('Pengaturan', { kunci: 'url_antrian', nilai: 'https://script.google.com/macros/s/AKx/exec' });
  const event = { kode: 'PLM26-12', kota: 'Palembang', pic: 'George', mulai: '2026-12-03', selesai: '2026-12-13', status: 'AKTIF' };
  await store.append('Event', event);
  await store.append('Tim Event', { kode_event: 'PLM26-12', nama: 'Melia', peran: 'PIC', status: 'AKTIF' });
  await store.append('Karyawan', { nama: 'Melia', nomor_wa: '081377778888' });
  await store.append('Laporan Tim', { id: 'A1', waktu: '2026-12-05 10:00:00', kode_event: 'PLM26-12', bagian: 'Plating', kategori: 'Oyster pecah / rusak', detail: 'tiga oyster pecah di nampan', foto: 'FILE123', status: 'BARU' });
  const k = await tugasLaporanTim(ctx);
  assert.deepEqual(k.map((x) => x.nomor).sort(), ['6281377778888', OWNER].sort());
  for (const x of k) {
    assert.match(x.text, /Laporan anonim PLM26-12.*Bagian: Plating.*Oyster pecah.*tiga oyster pecah.*drive\.google\.com\/file\/d\/FILE123\/view/s);
    assert.match(x.text, /anonim.*jangan mencari tahu siapa pelapornya/s);
  }
  assert.equal((await store.all('Laporan Tim'))[0].status, 'DITERUSKAN');
  assert.equal((await tugasLaporanTim(ctx)).length, 0);
  assert.match(k[0].text, /Pelapor: anonim/);
  assert.ok(!k[0].text.includes('Budi'));
  await store.append('Laporan Tim', { id: 'A2', waktu: '2026-12-05 11:00:00', kode_event: 'PLM26-12', bagian: 'Getok', kategori: 'Alat rusak / hilang', detail: 'palu getok patah', status: 'BARU', pelapor: 'Budi Santoso' });
  const n = await tugasLaporanTim(ctx);
  assert.match(n[0].text, /Laporan PLM26-12.*Pelapor: \*Budi Santoso\*.*Getok.*palu getok patah/s);
  assert.ok(!n[0].text.includes('anonim'));
  const r = await perintahLapor(ctx, event);
  assert.equal(r[0].gambar.buffer.slice(1, 4).toString(), 'PNG');
  assert.match(r[0].text, /QR LAPOR MASALAH \/ TEMUAN PLM26-12.*pakai nama.*tanpa nama.*\?p=lapor&e=PLM26-12/s);
  assert.match(await teksCatatanPagi(ctx, event, '2026-12-06'), /Ada masalah \/ temuan\?.*pakai nama atau tanpa nama.*\?p=lapor&e=PLM26-12/s);
  const tanpaUrl = { ...ctx, store: new MemoryStore() };
  assert.match((await perintahLapor(tanpaUrl, event))[0].text, /belum dipasang/);
});

test('saat grup tim didaftarkan, bot langsung mengirim QR laporan khusus event itu (untuk foto profil grup)', async () => {
  const { handlePesan } = await import('../src/handlers.js');
  const store = new MemoryStore();
  const ctx = { store, ownerIds: new Set([OWNER]), sesi: buatSesi(null), terakhir: new Map() };
  await store.append('Pengaturan', { kunci: 'url_antrian', nilai: 'https://script.google.com/macros/s/AKx/exec' });
  await store.append('Event', { kode: 'BSD26-12', kota: 'BSD', mulai: '2099-12-20', selesai: '2099-12-30', status: 'AKTIF', pic: 'George' });
  const r = await handlePesan(ctx, { id: 'm1', groupId: 'tim@g.us', groupName: 'Tim BSD', senderId: OWNER, senderName: 'George', text: '#daftar event BSD26-12', adaFoto: false, waktu: new Date('2026-12-06T03:00:00Z') });
  const qr = r.find((x) => x.gambar);
  assert.ok(qr, 'QR dikirim');
  assert.equal(qr.gambar.buffer.slice(1, 4).toString(), 'PNG');
  assert.match(qr.text, /QR LAPOR MASALAH \/ TEMUAN BSD26-12 \(BSD\).*foto profil grup.*\?p=lapor&e=BSD26-12/s);
  // tanpa url_antrian: tidak ada QR, pendaftaran tetap jalan
  const ctx2 = { store: new MemoryStore(), ownerIds: new Set([OWNER]), sesi: buatSesi(null), terakhir: new Map() };
  await ctx2.store.append('Event', { kode: 'BSD26-12', kota: 'BSD', mulai: '2099-12-20', selesai: '2099-12-30', status: 'AKTIF' });
  const r2 = await handlePesan(ctx2, { id: 'm2', groupId: 'tim@g.us', groupName: 'Tim BSD', senderId: OWNER, senderName: 'George', text: '#daftar event BSD26-12', adaFoto: false, waktu: new Date('2026-12-06T03:00:00Z') });
  assert.ok(!r2.some((x) => x.gambar));
  assert.match(r2[0].text, /terdaftar sebagai \*grup event\*/);
});
