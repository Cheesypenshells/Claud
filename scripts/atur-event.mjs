// Pemakaian (di Termux, folder bot):  node scripts/atur-event.mjs PLM26-12 "#tambah Tetap Adit, Veri, Bima" "#pemanggang Imam" "#kasirnya Alam" "#tugas"
// Menjalankan perintah owner untuk event itu, memakai kunci Google yang sudah ada di HP.
import path from 'node:path';
import { config } from '../src/config.js';
import { SheetsStore } from '../src/store/sheets.js';
import { buatSesi } from '../src/sesi.js';
import { jalankanPerintahOwner } from '../src/aturEvent.js';

const [kode, ...perintah] = process.argv.slice(2);
if (!kode || !perintah.length) {
  console.error('Pemakaian: node scripts/atur-event.mjs KODE_EVENT "#perintah 1" "#perintah 2" ...');
  process.exit(1);
}
const store = new SheetsStore({ spreadsheetId: config.spreadsheetId, keyFile: config.googleKeyFile });
await store.init();
const ctx = { store, ownerIds: config.ownerIds, sesi: buatSesi(path.join(config.folderData, 'sesi.json')), terakhir: new Map(), wajibStruk: true };
for (const h of await jalankanPerintahOwner(ctx, kode.toUpperCase(), perintah)) {
  console.log(`\n▶ ${h.perintah}\n${h.balasan || '(tidak ada balasan)'}`);
}
process.exit(0);
