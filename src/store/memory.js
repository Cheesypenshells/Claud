// Penyimpanan di memori dengan antarmuka yang sama seperti SheetsStore.
// Dipakai untuk tes dan untuk mencoba bot tanpa Google Sheets.

import { TABS } from '../schema.js';

const keyTab = (kolom) => Object.fromEntries(Object.entries(kolom).map(([tab, def]) => [tab, def.kolom.map((c) => c.key)]));

export class MemoryStore {
  // kolom (opsional): daftar tab lain, contoh KOLOM_PRIBADI untuk file pribadi.
  constructor(kolom = null) {
    this.tabs = kolom ? keyTab(kolom) : TABS;
    this.data = Object.fromEntries(Object.keys(this.tabs).map((t) => [t, []]));
    this.spreadsheetId = 'PEMBUKUAN';
    this.files = []; // file di "Drive" tiruan: { id, nama, folder }
    this.fileData = {};
    this.tabel = {};
  }

  async cariFileDiFolder(folderId, mengandung) {
    return this.files.filter((f) => f.folder === folderId && f.nama.includes(mengandung)).map((f) => ({ id: f.id, name: f.nama }));
  }

  async gantiNamaFile(fileId, nama) {
    const f = this.files.find((x) => x.id === fileId);
    if (f) f.nama = nama;
  }

  async siapkanFileEvent(fileId, kode) {
    this.fileData[fileId] = { kode, baris: [] };
  }

  async tulisDataMainDi(fileId, baris) {
    this.fileData[fileId] = { ...this.fileData[fileId], baris };
  }

  async tulisTabel(spreadsheetId, tab, { baris }) {
    this.tabel[`${spreadsheetId}/${tab}`] = baris;
  }

  async hapusTab() {}

  async tulisBanyakTabel(spreadsheetId, daftar) {
    for (const d of daftar) this.tabel[`${spreadsheetId}/${d.tab}`] = { total: d.total, baris: d.baris };
  }

  async bacaInputManual() {
    return this.inputManual || {};
  }

  async init() {}

  async siapkanMain() {}

  async tulisDataMain(baris) {
    this.dataMain = baris;
  }

  async pilihEventDefault() {}

  async all(tab) {
    return this.data[tab].map((r) => ({ ...r }));
  }

  async append(tab, row) {
    const bersih = Object.fromEntries(this.tabs[tab].map((k) => [k, row[k] ?? '']));
    this.data[tab].push(bersih);
    return bersih;
  }

  // Ubah baris pertama yang kolom `kunci`-nya bernilai `nilai`.
  async update(tab, kunci, nilai, patch) {
    const row = this.data[tab].find((r) => String(r[kunci]) === String(nilai));
    if (!row) return null;
    Object.assign(row, patch);
    return { ...row };
  }

  // Menghapus semua baris yang memenuhi `cocok`; mengembalikan jumlah yang dihapus.
  async hapusWhere(tab, cocok) {
    const sebelum = this.data[tab].length;
    this.data[tab] = this.data[tab].filter((r) => !cocok({ ...r }));
    return sebelum - this.data[tab].length;
  }

  // Menulis satu tab arsip di file tujuan (tiruan): disimpan untuk diperiksa tes.
  async tulisArsip(fileId, tab, kolom, baris) {
    this.tabel[`${fileId}/${tab}`] = { kolom, baris };
    return baris.length;
  }

  // Ubah baris pertama yang memenuhi fungsi `cocok(baris)`.
  async updateWhere(tab, cocok, patch) {
    const row = this.data[tab].find((r) => cocok({ ...r }));
    if (!row) return null;
    Object.assign(row, patch);
    return { ...row };
  }
}
