import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MemoryStore } from '../src/store/memory.js';
import { buatSesi } from '../src/sesi.js';
import { tugasPengingatOwner } from '../src/pengingatOwner.js';

const OWNER = '6285930250416';
const waktu = (tgl, hhmm) => new Date(`${tgl}T${hhmm}:00+07:00`);

async function siapkan() {
  const store = new MemoryStore();
  const ctx = { store, ownerIds: new Set([OWNER]), sesi: buatSesi(null) };
  await store.append('Event', { kode: 'TGL26-11', kota: 'Tegal', mulai: '2026-11-24', selesai: '2026-11-29', status: 'AKTIF', pemanggang: 'Imam', kasir_antrian: 'Alam' });
  for (const [nama, peran, status] of [['Alam', 'Tetap', 'AKTIF'], ['Imam', 'Tetap', 'AKTIF'], ['Adit', 'Tetap', 'AKTIF'], ['Veri', 'Tetap', 'AKTIF']]) {
    await store.append('Tim Event', { kode_event: 'TGL26-11', nama, peran, status });
  }
  await store.append('Nilai Harian', { tanggal: '2026-11-25', kode_event: 'TGL26-11', nama: 'Veri', poin: 80, status: 'OK' });
  await store.append('Laporan Foto', { id: 'L1', kode_event: 'TGL26-11', tahap: 'Loading in', tag: 'tiba', nama: 'Veri', status: 'OK', penilaian: '' });
  return { store, ctx };
}

test('pengingat owner: pagi hari terakhir (cek data, ✅/⏳), sekali saja, tidak di hari lain', async () => {
  const { ctx } = await siapkan();
  assert.equal((await tugasPengingatOwner(ctx, waktu('2026-11-28', '08:30'))).length, 0); // bukan hari terakhir
  assert.equal((await tugasPengingatOwner(ctx, waktu('2026-11-29', '07:30'))).length, 0); // belum jam 08
  const r = await tugasPengingatOwner(ctx, waktu('2026-11-29', '08:05'));
  assert.equal(r.length, 1);
  assert.equal(r[0].nomor, OWNER);
  assert.match(r[0].text, /Hari terakhir TGL26-11/);
  assert.match(r[0].text, /⏳ #berhenti Alam Imam/);
  assert.match(r[0].text, /⏳ #pemanggang Adit/);
  assert.match(r[0].text, /⏳ #kasirnya Veri/);
  assert.match(r[0].text, /belum tanggal 24\/11, 26\/11, 27\/11, 28\/11/);
  assert.match(r[0].text, /1 belum \(balas pertanyaan "Cek jobdesk"/);
  assert.equal((await tugasPengingatOwner(ctx, waktu('2026-11-29', '09:00'))).length, 0); // sekali
});

test('pengingat owner: yang sudah beres tampil ✅; malam jam 22.30 menanyakan sisa, loading out, omzet', async () => {
  const { store, ctx } = await siapkan();
  await store.updateWhere('Tim Event', (o) => o.nama === 'Alam', { status: 'BERHENTI' });
  await store.updateWhere('Tim Event', (o) => o.nama === 'Imam', { status: 'BERHENTI' });
  await store.updateWhere('Event', (e) => e.kode === 'TGL26-11', { pemanggang: 'Adit', kasir_antrian: 'Veri' });
  const pagi = (await tugasPengingatOwner(ctx, waktu('2026-11-29', '08:05')))[0].text;
  assert.match(pagi, /1️⃣ Tim & tugas TGL26-11: ✅ sudah diatur/);
  assert.equal((await tugasPengingatOwner(ctx, waktu('2026-11-29', '22:10'))).length, 0);
  const malam = (await tugasPengingatOwner(ctx, waktu('2026-11-29', '22:35')))[0].text;
  assert.match(malam, /Penutupan TGL26-11/);
  assert.match(malam, /⏳ \*Sisa bahan\*.*#sisa/s);
  assert.match(malam, /⏳ \*Loading out\*/);
  assert.match(malam, /⏳ \*Omzet hari ini\*/);
  await store.append('Bahan Event', { kode_event: 'TGL26-11', bahan: 'Mozzarella', gerak: 'Kembali', jumlah: 10, status: 'OK' });
  assert.equal((await tugasPengingatOwner(ctx, waktu('2026-11-29', '23:10'))).length, 0); // sekali per malam
});

test('pengingat gajian bulanan: tanggal 1 jam 9 rincian gaji bulan lalu ke owner, sekali', async () => {
  const { store, ctx } = await siapkan();
  await store.append('Omzet', { kode_event: 'TGL26-11', tanggal: '2026-11-24', omzet: 2525000, status: 'OK' });
  await store.updateWhere('Event', (e) => e.kode === 'TGL26-11', { bagi_hasil_persen: 30 });
  assert.equal((await tugasPengingatOwner(ctx, waktu('2026-12-01', '08:30'))).length, 0);
  const r = await tugasPengingatOwner(ctx, waktu('2026-12-01', '09:10'));
  assert.equal(r.length, 1);
  assert.match(r[0].text, /Gaji bulan lalu sudah bisa dihitung.*Gaji bulanan November 2026.*dibayar tanggal 3 Desember 2026/s);
  assert.equal((await tugasPengingatOwner(ctx, waktu('2026-12-01', '12:00'))).length, 0);
  assert.match((await tugasPengingatOwner(ctx, waktu('2026-12-03', '08:05')))[0].text, /Hari ini gajian/);
});
