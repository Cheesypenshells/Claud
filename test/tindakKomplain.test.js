import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MemoryStore } from '../src/store/memory.js';
import { buatSesi } from '../src/sesi.js';
import { handlePesan } from '../src/handlers.js';
import { bagianKomplain } from '../src/tindakKomplain.js';
import { tugasKomplain } from '../src/komplain.js';

const OWNER = '6285930250416';

test('komplain -> bagian yang bertanggung jawab', () => {
  assert.equal(bagianKomplain('Penyajian tidak sesuai', 'oyster gosong di atas'), 'Pemanggang');
  assert.equal(bagianKomplain('Oyster tidak fresh', 'oyster bau dan kotor'), 'Getok');
  assert.equal(bagianKomplain('Penyajian tidak sesuai', 'kejunya terlalu sedikit'), 'Plating');
  assert.equal(bagianKomplain('Penyajian tidak sesuai', 'oysternya terlalu kecil'), 'Plating');
  assert.equal(bagianKomplain('Kebersihan', 'isinya kotor'), 'Plating');
  assert.equal(bagianKomplain('Menunggu terlalu lama', 'nunggu 30 menit'), 'Kasir');
  assert.equal(bagianKomplain('Pelayanan tidak ramah', 'kasirnya judes'), 'Kasir');
  assert.equal(bagianKomplain('Lainnya', 'hmm'), null);
});

async function siapkan() {
  const store = new MemoryStore();
  const ctx = { store, ownerIds: new Set([OWNER]), sesi: buatSesi(null) };
  await store.append('Event', { kode: 'TGL26-11', kota: 'Tegal', mulai: '2026-11-24', selesai: '2026-11-29', status: 'AKTIF' });
  await store.append('Karyawan', { nama: 'George', nomor_wa: '085930250416' });
  await store.append('Tim Event', { kode_event: 'TGL26-11', nama: 'George', peran: 'PIC', status: 'AKTIF' });
  for (const [bagian, nama] of [['Kasir', 'Veri'], ['Pemanggang', 'Adit'], ['Getok', 'Bima'], ['Getok', 'Imam'], ['Plating', 'Veri']]) {
    await store.append('Tugas Harian', { tanggal: '2026-11-25', kode_event: 'TGL26-11', bagian, nama, status: 'OK' });
  }
  return { store, ctx };
}
const dm = (ctx, text, kutip) => handlePesan(ctx, { id: `d${Math.random()}`, groupId: `${OWNER}@s.whatsapp.net`, senderId: OWNER, senderName: 'George', text, pribadi: true, adaFoto: false, waktu: new Date('2026-11-26T03:00:00Z'), kutipan: kutip ? { teks: kutip } : null }).then((r) => r.map((x) => x.text).join('\n'));

test('komplain gosong: bot tanya PIC, DENDA ke pemanggang yang bertugas -> tab Denda; tidak ada potongan otomatis', async () => {
  const { store, ctx } = await siapkan();
  await store.append('Komplain', { id: 'C1', waktu: '2026-11-25 19:00:00', kode_event: 'TGL26-11', kategori: 'Penyajian tidak sesuai', detail: 'oyster gosong', status: 'BARU' });
  const kirim = await tugasKomplain(ctx, new Date('2026-11-25T12:30:00Z'));
  const tanya = kirim.find((k) => /Tindakan komplain/.test(k.text));
  assert.ok(tanya);
  assert.match(tanya.text, /Bagian: \*Pemanggang\* → bertugas hari itu: \*Adit\*/);
  // jawaban tanpa reply ke pertanyaan diabaikan
  assert.equal(await dm(ctx, '1 100rb'), '');
  const r = await dm(ctx, '1 100rb', tanya.text);
  assert.match(r, /Denda Rp 100.000.*Adit.*Pemanggang/s);
  const denda = (await store.all('Denda')).filter((d) => d.jenis === 'Komplain pelanggan');
  assert.deepEqual(denda.map((d) => [d.nama, d.jumlah]), [['Adit', 100000]]);
  assert.equal((await store.all('Tindakan Komplain'))[0].tindakan, 'DENDA');
});

test('komplain oyster kotor: turun nilai 5 poin untuk tim getok (boleh satu orang saja); komplain tidak jelas: PIC pilih bagian dulu', async () => {
  const { store, ctx } = await siapkan();
  await store.append('Komplain', { id: 'C2', waktu: '2026-11-25 19:00:00', kode_event: 'TGL26-11', kategori: 'Oyster tidak fresh', detail: 'oyster kotor dan bau', status: 'BARU' });
  await store.append('Komplain', { id: 'C3', waktu: '2026-11-25 20:00:00', kode_event: 'TGL26-11', kategori: 'Lainnya', detail: 'hmm tidak enak', status: 'BARU' });
  const kirim = await tugasKomplain(ctx, new Date('2026-11-25T13:30:00Z'));
  const tanya = kirim.find((k) => /Tindakan komplain/.test(k.text) && /Getok/.test(k.text));
  assert.match(tanya.text, /bertugas hari itu: \*Bima, Imam\*/);
  const r = await dm(ctx, '2 5 Bima', tanya.text);
  assert.match(r, /Nilai turun 5 poin.*Bima/s);
  const t = (await store.all('Tindakan Komplain'));
  assert.deepEqual(t.map((x) => [x.nama, x.tindakan, x.poin]), [['Bima', 'NILAI', 5]]);
  // pertanyaan berikutnya (komplain tidak jelas) muncul otomatis, minta bagian dulu
  assert.match(r, /Komplain ini mengarah ke bagian mana/);
  const pilih = await dm(ctx, '3', 'Tindakan komplain TGL26-11 ... bagian mana');
  assert.match(pilih, /Bagian: \*Plating\* → bertugas hari itu: \*Veri\*/);
  assert.match(await dm(ctx, '3 sudah ditegur', 'Tindakan komplain TGL26-11 Bagian: Plating'), /teguran.*Veri/s);
  assert.equal((await store.all('Denda')).length, 0);
});
