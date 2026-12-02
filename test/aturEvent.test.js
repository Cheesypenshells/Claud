import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MemoryStore } from '../src/store/memory.js';
import { buatSesi } from '../src/sesi.js';
import { jalankanPerintahOwner } from '../src/aturEvent.js';

test('atur-event: tambah tim, pemanggang, kasir -> pembagian tetap Alam kasir, Imam bakar, Adit plating, Veri & Bima getok', async () => {
  const store = new MemoryStore();
  const ctx = { store, ownerIds: new Set(['6281111111111']), sesi: buatSesi(null), terakhir: new Map() };
  await store.append('Event', { kode: 'PLM26-12', kota: 'Palembang', mulai: '2026-12-03', selesai: '2026-12-13', status: 'AKTIF', pic: 'George' });
  await store.append('Grup', { group_id: 'g@g.us', nama_grup: 'Pengeluaran palembang', jenis: 'pengeluaran', kode_event: 'PLM26-12' });
  for (const [nama, peran] of [['George', 'PIC'], ['Alam', 'Tetap'], ['Imam', 'Tetap']]) {
    await store.append('Tim Event', { kode_event: 'PLM26-12', nama, peran, status: 'AKTIF', mulai: '2026-12-03' });
  }
  const h = await jalankanPerintahOwner(ctx, 'PLM26-12',
    ['#tambah Tetap Adit, Veri, Bima', '#kasirnya Alam', '#pemanggang Imam', '#tugas'], { waktu: new Date('2026-12-02T05:00:00Z') });
  assert.match(h[0].balasan, /Adit.*Veri.*Bima/s);
  const akhir = h[3].balasan;
  assert.match(akhir, /KASIR\*?:\s*\*?Alam/i);
  assert.match(akhir, /PEMANGGANG\*?:\s*\*?Imam/i);
  assert.match(akhir, /PLATING\*?:\s*\*?Adit/i);
  assert.match(akhir, /GETOK\*?:\s*\*?Veri\*?,\s*\*?Bima/i);
  await assert.rejects(() => jalankanPerintahOwner(ctx, 'XXX', ['#tugas']), /belum terdaftar/);
});

test('#tugas sebelum event mulai menampilkan jobdesk loading in (bukan tugas harian) dan tidak menulis Tugas Harian', async () => {
  const { perintahTugas } = await import('../src/tugasHarian.js');
  const { buatJobdesk } = await import('../src/jobdesk.js');
  const store = new MemoryStore();
  const ctx = { store, ownerIds: new Set(['1']), sesi: buatSesi(null), terakhir: new Map() };
  const event = { kode: 'PLM26-12', kota: 'Palembang', mulai: '2026-12-03', selesai: '2026-12-13', status: 'AKTIF', pic: 'George', kasir_antrian: 'Alam', pemanggang: 'Imam' };
  await store.append('Event', event);
  for (const [nama, peran] of [['George', 'PIC'], ['Alam', 'Tetap'], ['Imam', 'Tetap'], ['Adit', 'Tetap'], ['Veri', 'Tetap'], ['Bima', 'Tetap']]) {
    await store.append('Tim Event', { kode_event: 'PLM26-12', nama, peran, status: 'AKTIF', mulai: '2026-12-03' });
  }
  await buatJobdesk(ctx, event, { waktu: new Date('2026-12-01T03:00:00Z') });
  const r = (await perintahTugas(ctx, { waktu: new Date('2026-12-02T16:50:00Z') }, event))[0].text;
  assert.match(r, /LOADING IN PLM26-12/);
  assert.match(r, /Kasir: Alam.*Pemanggang: Imam.*Plating: Adit.*Getok: Veri, Bima/s);
  assert.doesNotMatch(r, /TUGAS HARI INI/);
  assert.equal((await store.all('Tugas Harian')).length, 0);
  // Saat event berjalan tetap tugas harian
  const hari = (await perintahTugas(ctx, { waktu: new Date('2026-12-03T05:00:00Z') }, event))[0].text;
  assert.match(hari, /TUGAS HARI INI PLM26-12/);
});
