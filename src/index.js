// Titik masuk: menyambungkan WhatsApp, Google Sheets, dan penjadwal.

import { config } from './config.js';
import { SheetsStore } from './store/sheets.js';
import { MemoryStore } from './store/memory.js';
import { handlePesan, handleGrupBaru } from './handlers.js';
import { buatSesi } from './sesi.js';
import { mkdirSync, existsSync, copyFileSync } from 'node:fs';
import path from 'node:path';
import { buatPenjadwal } from './scheduler.js';
import { mulaiWhatsApp } from './wa.js';
import { isiHargaAwal } from './main.js';
import { perbaruiPembukuan } from './pembukuan.js';
import { tugasPenilaian } from './handlersKpi.js';
import { tugasRapor } from './raporKpi.js';
import { tugasLoadingOut } from './loadingOut.js';
import { tugasArsip } from './arsip.js';
import { catatDenyut } from './denyut.js';
import { tugasPengingatOwner } from './pengingatOwner.js';
import { tugasSlipGaji } from './slipGaji.js';
import { tugasPesananOnline } from './toko.js';
import { buatLlmClaude, MODEL_BAWAAN } from './llm.js';
import { tugasLaporanTim } from './laporanTim.js';
import { tugasAbsensi } from './absensi.js';
import { tugasLaporan } from './laporanFoto.js';
import { tugasRekening } from './rekening.js';
import { tugasJobdesk, tugasIngatJobdesk } from './jobdesk.js';
import { tugasKomplain, tugasLinkKasir, tugasSesiKasir } from './komplain.js';
import { tugasStokHarian } from './stokHarian.js';
import { tugasPembagianHarian } from './tugasHarian.js';
import { tugasNilaiHarian } from './nilaiHarian.js';
import { tugasPengingatBagian } from './pengingatBagian.js';
import { ikutGajian } from './gajian.js';
import { tanggalLokal, setKasirTahunBaruBuka } from './util.js';
import { denganUlang } from './ulang.js';
import { buatFilePribadi } from './pribadi.js';
import { KOLOM_PRIBADI } from './schema.js';
import { pasangRedamanDekripsi } from './redamLog.js';

// Galat jaringan/server WhatsApp (mis. permintaan ulang pesan gagal dibaca)
// tidak boleh mematikan bot: cukup dicatat, bot tetap jalan.
process.on('unhandledRejection', (err) => {
  console.warn('[Bot] Galat tak tertangani diabaikan:', err?.message || err);
});

async function main() {
  pasangRedamanDekripsi();
  let store;
  if (config.spreadsheetId) {
    store = new SheetsStore({ spreadsheetId: config.spreadsheetId, keyFile: config.googleKeyFile });
    await denganUlang('menyiapkan tab', () => store.init());
    console.log('[Sheets] Tersambung ke Google Sheets.');
  } else {
    store = new MemoryStore();
    console.warn('[Sheets] SPREADSHEET_ID kosong: data hanya disimpan sementara di memori (hilang saat bot dimatikan).');
  }

  await denganUlang('harga awal', () => isiHargaAwal(store));
  await denganUlang('hapus tab lama', () => store.hapusTab(store.spreadsheetId, ['Main', 'Data Main'])); // diganti file per event di folder EVENT
  const perbarui = async () => {
    const { catatan } = await perbaruiPembukuan(store);
    for (const c of catatan) console.warn(`[Pembukuan] ${c}`);
  };
  await denganUlang('pembukuan', perbarui);
  console.log('[Sheets] PEMBUKUAN & file event siap.');

  if (!config.ownerIds.size) console.warn('[Bot] OWNER_IDS kosong. Ketik #idsaya di grup untuk melihat ID owner.');

  mkdirSync(config.folderLogin, { recursive: true });
  mkdirSync(config.folderData, { recursive: true });
  // Pindahan dari versi lama (file ingatan ada di dalam folder login).
  for (const f of ['sesi.json', 'terproses.json']) {
    const lama = path.join(config.folderLogin, f), baru = path.join(config.folderData, f);
    if (existsSync(lama) && !existsSync(baru)) copyFileSync(lama, baru);
  }
  // Pengeluaran pribadi owner: spreadsheet TERPISAH (di folder pribadi owner), tidak di PEMBUKUAN.
  const pribadi = config.spreadsheetId
    ? buatFilePribadi({
      file: path.join(config.folderData, 'file-pribadi.json'),
      buatStore: (id) => new SheetsStore({ spreadsheetId: id, keyFile: config.googleKeyFile, kolom: KOLOM_PRIBADI }),
      idDefault: process.env.SPREADSHEET_PRIBADI_ID || '',
      emailBot: store.emailBot,
    })
    : buatFilePribadi({ buatStore: () => new MemoryStore(KOLOM_PRIBADI), idDefault: 'memori' });
  // Obrolan bebas chatbot pelanggan (opsional): aktif hanya kalau ANTHROPIC_API_KEY diisi di .env.
  const llm = buatLlmClaude({ apiKey: process.env.ANTHROPIC_API_KEY, model: process.env.CS_MODEL || MODEL_BAWAAN });
  console.log(llm ? `[Bot] Obrolan bebas pelanggan AKTIF (Claude ${process.env.CS_MODEL || MODEL_BAWAAN}).` : '[Bot] Obrolan bebas pelanggan nonaktif (ANTHROPIC_API_KEY kosong); chatbot memakai jawaban aturan.');
  const ctx = { llm, store, pribadi, ownerIds: config.ownerIds, sesi: buatSesi(path.join(config.folderData, 'sesi.json')), terakhir: new Map(), wajibStruk: true };
  // Sheet Main dihitung ulang paling lambat 30 detik setelah ada laporan baru.
  let perluPerbaruiMain = false;

  // Pesan diproses satu per satu supaya nomor catatan (T0001, T0002, ...) tidak bentrok.
  let antrean = Promise.resolve();
  const jalankan = (fn) => {
    antrean = antrean.then(fn).catch((err) => console.error('[Bot] Error:', err));
    return antrean;
  };

  const wa = await mulaiWhatsApp({
    folderLogin: config.folderLogin,
    folderData: config.folderData,
    nomorBot: config.nomorBot,
    kodePairing: config.kodePairing,
    onPesan: (pesan, balasKe) => jalankan(async () => {
      const balasan = await handlePesan(ctx, pesan);
      // Balasan bisa juga untuk grup lain (contoh: nilai bahan baku dikirim ke grup pengeluaran).
      for (const b of balasan) {
        if (b.gambar) await wa.kirimGambar(b.nomor || b.groupId || pesan.groupId, b.gambar.buffer, b.text); // gambar (QR laporan anonim)
        else if (b.dokumen) await wa.kirimDokumen(b.nomor || pesan.groupId, b.dokumen.buffer, b.dokumen.namaFile, b.text); // file (slip gaji Excel)
        else if (b.nomor) await wa.kirimPribadi(b.nomor, b.text); // chat pribadi (contoh: PIC menilai jobdesk)
        else if (b.groupId && b.groupId !== pesan.groupId) await wa.kirim(b.groupId, b.text);
        else await balasKe(b.text);
      }
      if (balasan.length) perluPerbaruiMain = true;
    }),
    onGrupBaru: (groupId) => jalankan(async () => {
      for (const b of await handleGrupBaru(ctx, groupId)) await wa.kirim(groupId, b.text);
    }),
  });

  ctx.anggotaGrup = wa.anggotaGrup; // daftar nomor anggota grup (untuk mengenali tim & absensi)
  const tugasJatuhTempo = buatPenjadwal({ store, jam: config.jam, sesi: ctx.sesi });
  // Penilaian KPI ke PIC sehari setelah event selesai (dicek tiap 10 menit).
  setInterval(() => jalankan(async () => {
    // Setelah event selesai: rekening senior/DW/kasir untuk transfer gaji & bonus.
    for (const p of [...await tugasPenilaian(ctx), ...await tugasRapor(ctx), ...await tugasArsip(ctx), ...await tugasRekening(ctx, new Date(), { tanggalLokal, ikutGajian })]) {
      if (p.nomor) await wa.kirimPribadi(p.nomor, p.text);
      else await wa.kirim(p.groupId, p.text);
    }
  }), 10 * 60_000);
  setInterval(() => jalankan(async () => {
    // Denyut: penanda bot hidup untuk alarm email (hanya kalau WhatsApp tersambung).
    if (wa.tersambung?.()) await catatDenyut(ctx);
    // Malam tahun baru: selama kasir 31 Des belum ditutup, transaksi tetap dibukukan 31 Des.
    if (Date.now() < Date.parse('2027-01-01T05:00:00Z')) {
      try { setKasirTahunBaruBuka((await store.all('Sesi Kasir')).some((x) => String(x.tanggal).slice(0, 10) === '2026-12-31' && String(x.status).toUpperCase() === 'BUKA')); } catch { /* biarkan nilai lama */ }
    }
    for (const p of await tugasJatuhTempo()) await wa.kirim(p.groupId, p.text);
    // Absensi: gaya foto 2 jam sebelum buka, pengingat saat batas absen (1 jam sebelum buka) lewat.
    for (const p of await tugasAbsensi(ctx)) await wa.kirim(p.groupId, p.text);
    // Laporan foto: saat booth buka, sebut laporan sebelum buka / loading in yang belum masuk.
    for (const p of await tugasLaporan(ctx)) await wa.kirim(p.groupId, p.text);
    // Jobdesk loading in: H-2 sebelum event mulai, jam 10.00, di grup tim.
    for (const p of await tugasJobdesk(ctx, new Date(), { tanggalLokal })) { if (p.nomor) await wa.kirimPribadi(p.nomor, p.text); else await wa.kirim(p.groupId, p.text); }
    // Pengingat foto laporan jobdesk tiap 2 jam selama hari loading in.
    for (const p of await tugasIngatJobdesk(ctx, new Date(), { tanggalLokal })) await wa.kirim(p.groupId, p.text);
    // Loading out: pengumuman pembagian setelah closing hari terakhir, pengingat tiap 2 jam, ringkasan ke owner.
    for (const p of await tugasLoadingOut(ctx)) { if (p.nomor) await wa.kirimPribadi(p.nomor, p.text); else await wa.kirim(p.groupId, p.text); }
    // Pengingat ke owner (chat pribadi): pagi & malam hari terakhir event, dicek dari data.
    for (const p of await tugasPengingatOwner(ctx)) await wa.kirimPribadi(p.nomor, p.text);
    // Slip gaji bulanan tiap tanggal 3 jam 08.00 (ke karyawan; owner mendapat laporan terkirim).
    for (const p of await tugasSlipGaji(ctx)) { if (p.dokumen) await wa.kirimDokumen(p.nomor, p.dokumen.buffer, p.dokumen.namaFile, p.text); else await wa.kirimPribadi(p.nomor, p.text); }
    // Toko online: pesanan baru / bukti transfer masuk -> owner; kabar pembayaran, pengiriman, selesai -> pembeli.
    for (const p of await tugasPesananOnline(ctx)) await wa.kirimPribadi(p.nomor, p.text);
    // Laporan anonim tim (QR di grup) -> PIC & owner, tanpa nama pelapor.
    for (const p of await tugasLaporanTim(ctx)) await wa.kirimPribadi(p.nomor, p.text);
    // Komplain pelanggan dari QR booth -> WhatsApp owner.
    for (const p of await tugasKomplain(ctx)) await wa.kirimPribadi(p.nomor, p.text);
    // Ringkasan tutup kasir antrian -> WhatsApp owner.
    for (const p of await tugasSesiKasir(ctx)) await wa.kirimPribadi(p.nomor, p.text);
    // Pembagian tugas harian jam 08.00 di grup tim.
    for (const p of await tugasPembagianHarian(ctx)) await wa.kirim(p.groupId, p.text);
    // Bot aktif menyuruh & menagih laporan tiap bagian (chat pribadi + grup tim).
    for (const p of await tugasPengingatBagian(ctx)) { if (p.nomor) await wa.kirimPribadi(p.nomor, p.text); else await wa.kirim(p.groupId, p.text); }
    // Penilaian harian ke PIC (jam 22.00 / setelah kasir tutup).
    for (const p of await tugasNilaiHarian(ctx)) { if (p.nomor) await wa.kirimPribadi(p.nomor, p.text); else await wa.kirim(p.groupId, p.text); }
    // Format stok closing ke grup tim setelah kasir tutup (atau jam 23.00).
    for (const p of await tugasStokHarian(ctx)) await wa.kirim(p.groupId, p.text);
    // Link kasir antrian di hari pertama event (chat pribadi kasir, atau grup tim).
    for (const p of await tugasLinkKasir(ctx, new Date(), { tanggalLokal })) {
      if (p.nomor) await wa.kirimPribadi(p.nomor, p.text); else await wa.kirim(p.groupId, p.text);
    }
  }), 60_000);

  // Isian manual di Sheets (INPUT EVENT LAMA, koreksi owner) ikut terbaca setiap 5 menit.
  setInterval(() => { perluPerbaruiMain = true; }, 5 * 60_000);

  setInterval(() => jalankan(async () => {
    if (!perluPerbaruiMain) return;
    perluPerbaruiMain = false;
    await perbarui();
  }), 30_000);
}

main().catch((err) => {
  console.error('Gagal menjalankan bot:', err);
  process.exit(1);
});
