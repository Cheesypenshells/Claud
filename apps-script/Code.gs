//
// Cheesy Pen Shells – Antrian pesanan & komplain pelanggan (Google Apps Script web app).
//
// Halaman (satu link web app, dibedakan parameter p):
// ?p=kasir                  -> halaman kasir (PIN): foto struk -> nomor antrian + QR pesanan,
// kolom Menunggu / Dibakar / Siap, foto pesanan saat dibakar, tombol Panggil.
// ?p=pesanan&t=TOKEN        -> halaman pelanggan (dari QR di layar kasir): foto struk, menu (dibaca dari
// struk), nomor antrian, nomor yang sedang dipanggil, status & foto saat dibakar,
// bunyi + getar saat dipanggil.
// ?p=komplain[&e=KODE]      -> form komplain pelanggan (QR di depan booth). Bot WhatsApp meneruskan ke owner.
//
// Data: Google Sheet pembukuan (Script Property SPREADSHEET_ID), tab "Antrian" & "Komplain".
// Foto: folder Drive "CPS ANTRIAN (foto struk & pesanan)", dibagikan "siapa saja yang punya link: lihat".
// PIN kasir: Script Property KASIR_PIN.
// Dipasang sekali oleh owner; tidak ada data rahasia di file ini.

var KOLOM_ANTRIAN = [
  ['id', 'ID'], ['token', 'Token'], ['kode_event', 'Kode Event'], ['tanggal', 'Tanggal'], ['nomor', 'No. Antrian'],
  ['status', 'Status'], ['menu', 'Menu (dari struk)'], ['foto_struk', 'Foto Struk'], ['foto_bakar', 'Foto Dibakar'],
  ['teks_struk', 'Teks Struk'], ['dibuat', 'Dibuat'], ['dibakar', 'Mulai Dibakar'], ['dipanggil', 'Dipanggil'],
  ['panggil_ke', 'Dipanggil Ke'], ['diambil', 'Diambil'], ['kasir', 'Kasir'], ['sesi', 'Sesi Kasir'],
  ['rating', 'Bintang'], ['ulasan', 'Ulasan'], ['dinilai', 'Dinilai'],
  ['total', 'Total Belanja (Rp)'], ['sumber_total', 'Sumber Total'], ['foto_trf', 'Foto Bukti Trf'],
];
// Sesi kasir: dibuka (▶ Mulai kasir) dan ditutup (⏹ Tutup kasir) di halaman kasir. Ringkasan diteruskan bot ke owner.
var KOLOM_SESI = [
  ['id', 'ID'], ['kode_event', 'Kode Event'], ['tanggal', 'Tanggal'], ['kasir', 'Kasir'], ['dibuka', 'Dibuka'], ['ditutup', 'Ditutup'],
  ['jumlah_struk', 'Struk Dilayani'], ['diambil', 'Diambil'], ['batal', 'Batal'], ['belum', 'Belum Selesai'],
  ['rata_tunggu_menit', 'Rata-rata Tunggu (menit)'], ['rating_rata', 'Bintang Rata-rata'], ['jumlah_rating', 'Jumlah Penilaian'],
  ['rating_kasir', 'Bintang per Kasir'], ['ulasan_buruk', 'Ulasan Bintang Rendah'], ['status', 'Status'], ['diteruskan', 'Diteruskan ke Owner'],
  ['omzet', 'Omzet dari Struk (Rp)'], ['tanpa_total', 'Struk Tanpa Total'],
];
var KOLOM_KOMPLAIN = [
  ['id', 'ID'], ['waktu', 'Waktu'], ['kode_event', 'Kode Event'], ['lokasi', 'Lokasi'], ['kategori', 'Kategori'],
  ['detail', 'Detail'], ['nama', 'Nama (opsional)'], ['kontak', 'Kontak (opsional)'], ['status', 'Status'],
  ['diteruskan', 'Diteruskan ke Owner'],
];
var KATEGORI_KOMPLAIN = [
  'Pelayanan tidak ramah', 'Oyster tidak fresh', 'Penyajian tidak sesuai', 'Orderan tidak sesuai',
  'Menunggu terlalu lama', 'Harga / pembayaran', 'Kebersihan', 'Lainnya',
];
var STATUS = { MENUNGGU: 'MENUNGGU', DIBAKAR: 'DIBAKAR', SIAP: 'SIAP', DIAMBIL: 'DIAMBIL', BATAL: 'BATAL' };

// ---------------------------------------------------------------- pemasangan

// Jalankan SEKALI dari editor (tombol ▶ Jalankan) setelah menempel kode ini lewat
// sheet pembukuan > Ekstensi > Apps Script. Menghubungkan sheet, membuat tab Antrian/Komplain & folder foto,
// sekaligus meminta izin akses Google.
function MULAI_PASANG() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (ss) PropertiesService.getScriptProperties().setProperty('SPREADSHEET_ID', ss.getId());
  tab_('Antrian', KOLOM_ANTRIAN);
  tab_('Komplain', KOLOM_KOMPLAIN);
  tab_('Laporan Tim', KOLOM_LAPOR);
  tab_('Sesi Kasir', KOLOM_SESI);
  produkSemua_();
  tab_('Pesanan Online', KOLOM_PESANAN_ONLINE);
  folder_();
  folderToko_();
  PASANG_PEMBERSIH();
  PASANG_CADANGAN();
  var t = Utilities.formatDate(new Date(), 'Asia/Jakarta', 'yyyy-MM-dd');
  Logger.log('✅ Siap. Sheet: ' + ss_().getName() + ' · PIN kasir: ' + (pinKasir_() ? 'ada' : 'BELUM (isi pin_kasir di tab Pengaturan)') + ' · ' + t);
  Logger.log('Lanjut: Terapkan > Deployment baru > Aplikasi web (Jalankan sebagai: Saya, Akses: Siapa saja).');
}

// Nilai tab Pengaturan (kolom A kunci, kolom B nilai), disimpan sementara 5 menit.
function atur_(kunci) {
  var c = CacheService.getScriptCache(), simpan = c.get('atur:' + kunci);
  if (simpan !== null) return simpan;
  var v = '';
  var sh = ss_().getSheetByName('Pengaturan');
  if (sh && sh.getLastRow() >= 2) {
    var nilai = sh.getRange(2, 1, sh.getLastRow() - 1, 2).getValues();
    for (var i = 0; i < nilai.length; i++) {
      if (String(nilai[i][0]).trim() === kunci) { v = String(nilai[i][1]).trim(); break; }
    }
  }
  c.put('atur:' + kunci, v, 300);
  return v;
}

// PIN kasir: Script Property / Konfig.gs, atau baris "pin_kasir" di tab Pengaturan (diisi bot / owner).
function pinKasir_() { return prop_('KASIR_PIN') || atur_('pin_kasir'); }
// PIN khusus PIC (Pengaturan: pin_pic): hanya PIC yang boleh membatalkan struk/pesanan, kasir senior maupun DW tidak.
function pinPic_() { return prop_('PIC_PIN') || atur_('pin_pic'); }

// ---------------------------------------------------------------- dasar

// Nilai dari Script Properties, atau dari file Konfig.gs (KONFIG_CPS = { SPREADSHEET_ID: '...', KASIR_PIN: '...' })
// yang dibuat saat pemasangan dan TIDAK disimpan di repo GitHub.
function prop_(k) {
  var v = PropertiesService.getScriptProperties().getProperty(k);
  if (v) return v;
  return (typeof KONFIG_CPS !== 'undefined' && KONFIG_CPS[k]) ? String(KONFIG_CPS[k]) : '';
}
function ss_() {
  var id = prop_('SPREADSHEET_ID');
  if (id) return SpreadsheetApp.openById(id);
  // Script dibuat dari menu Ekstensi > Apps Script di sheet pembukuan: pakai sheet itu dan ingat ID-nya.
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new Error('Sheet pembukuan belum terhubung. Jalankan MULAI_PASANG dari editor.');
  PropertiesService.getScriptProperties().setProperty('SPREADSHEET_ID', ss.getId());
  return ss;
}

function sekarang_() { return Utilities.formatDate(new Date(), 'Asia/Jakarta', 'yyyy-MM-dd HH:mm:ss'); }
function hariIni_() {
  var h = Utilities.formatDate(new Date(), 'Asia/Jakarta', 'yyyy-MM-dd');
  // Khusus malam tahun baru 2026→2027: selama kasir 31 Des belum ditutup (atau sebelum 05.00), struk tetap tanggal 31 Des.
  // Batas aman: berhenti berlaku 1 Jan 2027 jam 12.00 WIB.
  if (h === '2027-01-01') {
    var jam = Number(Utilities.formatDate(new Date(), 'Asia/Jakarta', 'H'));
    if (jam < 5) return '2026-12-31';
    if (jam < 12 && baca_(tab_('Sesi Kasir', KOLOM_SESI)).some(function (x) { return x.status === 'BUKA' && tglStr_(x.tanggal) === '2026-12-31'; })) return '2026-12-31';
  }
  return h;
}
// Sel waktu bisa terbaca sebagai Date (Sheets mengubah teks waktu otomatis): seragamkan jadi 'yyyy-MM-dd HH:mm:ss'.
function waktuStr_(v) { return v instanceof Date ? Utilities.formatDate(v, 'Asia/Jakarta', 'yyyy-MM-dd HH:mm:ss') : String(v || ''); }
function waktuDate_(v) {
  if (v instanceof Date) return v;
  var m = String(v || '').match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{1,2}):(\d{2})(?::(\d{2}))?/);
  return m ? new Date(m[1] + '-' + m[2] + '-' + m[3] + 'T' + ('0' + m[4]).slice(-2) + ':' + m[5] + ':' + (m[6] || '00') + '+07:00') : null;
}
function tglStr_(v) { return v instanceof Date ? Utilities.formatDate(v, 'Asia/Jakarta', 'yyyy-MM-dd') : String(v || '').slice(0, 10); }

// Tab dengan judul kolom (label). Tab & kolom yang belum ada dibuat.
function tab_(nama, kolom) {
  var ss = ss_();
  var sh = ss.getSheetByName(nama);
  if (!sh) {
    sh = ss.insertSheet(nama);
    sh.getRange(1, 1, 1, kolom.length).setValues([kolom.map(function (k) { return k[1]; })]).setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  var judul = sh.getRange(1, 1, 1, Math.max(1, sh.getLastColumn())).getValues()[0];
  kolom.forEach(function (k) {
    if (judul.indexOf(k[1]) < 0) { sh.getRange(1, judul.length + 1).setValue(k[1]).setFontWeight('bold'); judul.push(k[1]); }
  });
  var idx = {};
  kolom.forEach(function (k) { idx[k[0]] = judul.indexOf(k[1]); });
  return { sh: sh, idx: idx, lebar: judul.length };
}

function baca_(t) {
  var n = t.sh.getLastRow() - 1;
  if (n < 1) return [];
  var nilai = t.sh.getRange(2, 1, n, t.lebar).getValues();
  return nilai.map(function (r, i) {
    var o = { _baris: i + 2 };
    Object.keys(t.idx).forEach(function (k) { o[k] = r[t.idx[k]]; });
    return o;
  });
}

function tulisBaris_(t, o) {
  var r = new Array(t.lebar).fill('');
  Object.keys(o).forEach(function (k) { if (t.idx[k] >= 0) r[t.idx[k]] = o[k]; });
  t.sh.appendRow(r);
}

function ubah_(t, baris, o) {
  Object.keys(o).forEach(function (k) { if (t.idx[k] >= 0) t.sh.getRange(baris, t.idx[k] + 1).setValue(o[k]); });
}

// PIN kasir (staf) ATAU PIN owner boleh masuk halaman kasir; riwayat omzet & riwayat transaksi hanya untuk PIN owner.
function cekPin_(pin) {
  var benar = pinKasir_();
  var p = String(pin === undefined || pin === null ? '' : pin);
  if (benar && p === benar) return;                 // PIN kasir tidak pernah dikunci (kasir jualan tetap lancar)
  if (peranPin_(p) === 'owner') return;
  gagalPin_();
  throw new Error(ownerTerkunci_() ? 'Terlalu banyak PIN yang salah. Coba lagi beberapa menit lagi.' : 'PIN salah');
}
// Perlindungan PIN owner dari tebak-tebakan: 8 PIN salah dalam 10 menit -> PIN OWNER dikunci 15 menit (PIN kasir tetap jalan).
function gagalPin_() {
  var c = CacheService.getScriptCache();
  var n = Number(c.get('gagal_pin') || 0) + 1;
  c.put('gagal_pin', String(n), 600);
  if (n >= 8) c.put('kunci_owner', '1', 900);
}
function ownerTerkunci_() { return CacheService.getScriptCache().get('kunci_owner') === '1'; }
function peranPin_(pin) {
  return pinPemimpin_().indexOf(String(pin)) >= 0 && String(pin) !== '' && !ownerTerkunci_() ? 'owner' : 'kasir';
}

// Membatalkan struk: PIN PIC atau PIN owner (kasir/staf tidak boleh).
function cekPinPic_(pin) {
  var daftar = pinPemimpin_();
  if (!daftar.length) throw new Error('PIN PIC belum diatur. Owner: isi Pengaturan pin_pic.');
  if (ownerTerkunci_() || daftar.indexOf(String(pin || '')) < 0) throw new Error('PIN PIC salah. Pembatalan struk hanya boleh oleh PIC atau owner.');
}

function url_() { return ScriptApp.getService().getUrl(); }

function folder_() {
  var id = prop_('FOLDER_FOTO');
  if (id) { try { return DriveApp.getFolderById(id); } catch (e) { /* dibuat ulang */ } }
  var f = DriveApp.createFolder('CPS ANTRIAN (foto struk & pesanan)');
  PropertiesService.getScriptProperties().setProperty('FOLDER_FOTO', f.getId());
  return f;
}

// dataUrl "data:image/jpeg;base64,..." -> file Drive publik (lihat). Mengembalikan id.
function simpanFoto_(dataUrl, nama) {
  var m = String(dataUrl).match(/^data:(image\/[a-z]+);base64,(.+)$/);
  if (!m) throw new Error('Foto tidak terbaca');
  var blob = Utilities.newBlob(Utilities.base64Decode(m[2]), m[1], nama + '.jpg');
  var file = folder_().createFile(blob);
  file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  return { id: file.getId(), blob: blob };
}

function linkFoto_(id) { return /^[\w-]{20,}$/.test(String(id || '')) ? 'https://drive.google.com/thumbnail?id=' + id + '&sz=w1000' : ''; }

// ---------------------------------------------------------------- hapus foto otomatis
// Foto struk & foto dibakar dipindahkan ke Sampah Drive 7 hari setelah event selesai (data pesanan di sheet tetap).
// Berjalan tiap hari jam 03.00 (pemicu dipasang oleh MULAI_PASANG / PASANG_PEMBERSIH).
var HAPUS_FOTO_HARI = 7;

function PASANG_PEMBERSIH() {
  var ada = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'bersihkanFoto'; });
  if (!ada) ScriptApp.newTrigger('bersihkanFoto').timeBased().everyDays(1).atHour(3).inTimezone('Asia/Jakarta').create();
  Logger.log('🧹 Pembersih foto aktif: foto dihapus ' + HAPUS_FOTO_HARI + ' hari setelah event selesai, dicek tiap hari jam 03.00.');
}

// ---------------------------------------------------------------- cadangan harian
// Salinan seluruh spreadsheet ke folder "CADANGAN PEMBUKUAN" di Drive, tiap hari jam 02.00. Yang disimpan 14 hari terakhir;
// salinan yang lebih lama dipindahkan ke Sampah. Salinan dimiliki akun Google pemilik script (bukan akun robot bot).
var CADANGAN_SIMPAN_HARI = 14;
var CADANGAN_FOLDER = 'CADANGAN PEMBUKUAN';

function PASANG_CADANGAN() {
  var ada = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'cadanganHarian'; });
  if (!ada) ScriptApp.newTrigger('cadanganHarian').timeBased().everyDays(1).atHour(2).inTimezone('Asia/Jakarta').create();
  Logger.log('💾 Cadangan harian aktif: salinan spreadsheet tiap hari jam 02.00 ke folder ' + CADANGAN_FOLDER + ', disimpan ' + CADANGAN_SIMPAN_HARI + ' hari terakhir.');
}

function cadanganFolder_() {
  var it = DriveApp.getFoldersByName(CADANGAN_FOLDER);
  return it.hasNext() ? it.next() : DriveApp.createFolder(CADANGAN_FOLDER);
}

// Bisa juga dijalankan manual dari editor (Run) kapan saja.
function cadanganHarian() {
  var folder = cadanganFolder_();
  var hari = hariIni_();
  var nama = 'Cadangan Pembukuan ' + hari;
  // Dijalankan lagi di hari yang sama: salinan hari itu diganti, bukan ditumpuk.
  var sama = folder.getFilesByName(nama);
  while (sama.hasNext()) sama.next().setTrashed(true);
  DriveApp.getFileById(ss_().getId()).makeCopy(nama, folder);
  // Simpan 14 salinan terakhir (hari ini + 13 hari sebelumnya).
  var batas = Utilities.formatDate(new Date(Date.now() - (CADANGAN_SIMPAN_HARI - 1) * 86400000), 'Asia/Jakarta', 'yyyy-MM-dd');
  var dihapus = 0;
  var semua = folder.getFiles();
  while (semua.hasNext()) {
    var f = semua.next();
    var m = f.getName().match(/^Cadangan Pembukuan (\d{4}-\d{2}-\d{2})$/);
    if (m && m[1] < batas) { f.setTrashed(true); dihapus++; }
  }
  Logger.log('💾 Cadangan ' + hari + ' tersimpan. ' + dihapus + ' salinan lama (lebih dari ' + CADANGAN_SIMPAN_HARI + ' hari) dipindahkan ke Sampah.');
  return dihapus;
}

// Tanggal selesai tiap event (tab Event), untuk semua event termasuk yang sudah selesai.
function selesaiEvent_() {
  var sh = ss_().getSheetByName('Event');
  var peta = {};
  if (!sh || sh.getLastRow() < 2) return peta;
  var v = sh.getRange(1, 1, sh.getLastRow(), sh.getLastColumn()).getValues();
  var j = v[0], iKode = j.indexOf('Kode Event'), iMulai = j.indexOf('Tanggal Mulai'), iSelesai = j.indexOf('Tanggal Selesai');
  v.slice(1).forEach(function (r) {
    var kode = String(r[iKode] || '');
    if (kode) peta[kode] = tglStr_(r[iSelesai]) || tglStr_(r[iMulai]);
  });
  return peta;
}

function bersihkanFoto() {
  var hari = hariIni_();
  var batas = Utilities.formatDate(new Date(Date.now() - HAPUS_FOTO_HARI * 86400000), 'Asia/Jakarta', 'yyyy-MM-dd');
  var selesai = selesaiEvent_();
  var t = tab_('Antrian', KOLOM_ANTRIAN);
  var dihapus = 0;
  baca_(t).forEach(function (o) {
    // Event tidak dikenal (pesanan tes): hitung dari tanggal pesanan.
    var akhir = selesai[o.kode_event] || tglStr_(o.tanggal);
    if (!akhir || akhir > batas) return;
    var isi = {};
    ['foto_struk', 'foto_bakar', 'foto_trf'].forEach(function (kolom) {
      var id = String(o[kolom] || '');
      if (!/^[\w-]{20,}$/.test(id)) return;
      try { DriveApp.getFileById(id).setTrashed(true); dihapus++; } catch (e) { /* sudah terhapus */ }
      isi[kolom] = 'DIHAPUS ' + hari;
    });
    if (Object.keys(isi).length) ubah_(t, o._baris, isi);
  });
  Logger.log('🧹 ' + dihapus + ' foto dipindahkan ke Sampah (event selesai sebelum ' + batas + ').');
  return dihapus;
}

// OCR struk: unggah ke Drive sebagai Google Docs (Drive membaca teks gambar), ambil teks, buang dokumennya.
function ocr_(blob) {
  try {
    var batas = 'cpsbatas' + Date.now();
    var meta = { name: 'ocr-struk-' + Date.now(), mimeType: 'application/vnd.google-apps.document' };
    var kepala = Utilities.newBlob('--' + batas + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' + JSON.stringify(meta) +
      '\r\n--' + batas + '\r\nContent-Type: ' + blob.getContentType() + '\r\n\r\n').getBytes();
    var ekor = Utilities.newBlob('\r\n--' + batas + '--').getBytes();
    var res = UrlFetchApp.fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&ocrLanguage=id', {
      method: 'post', contentType: 'multipart/related; boundary=' + batas, payload: kepala.concat(blob.getBytes()).concat(ekor),
      headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }, muteHttpExceptions: true,
    });
    var id = JSON.parse(res.getContentText()).id;
    if (!id) return '';
    var teks = DocumentApp.openById(id).getBody().getText();
    DriveApp.getFileById(id).setTrashed(true);
    return teks;
  } catch (e) {
    return '';
  }
}

// Daftar menu dari tab "Harga Menu" (Menu + Kata yang Dikenali Bot). Alias terpanjang dicocokkan dulu.
function daftarMenu_() {
  var sh = ss_().getSheetByName('Harga Menu');
  if (!sh || sh.getLastRow() < 2) return [];
  var v = sh.getRange(1, 1, sh.getLastRow(), sh.getLastColumn()).getValues();
  var iMenu = v[0].indexOf('Menu');
  var iAlias = v[0].indexOf('Kata yang Dikenali Bot');
  var hasil = [];
  v.slice(1).forEach(function (r) {
    var menu = String(r[iMenu] || '').trim();
    if (!menu) return;
    var alias = [menu].concat(String(iAlias >= 0 ? r[iAlias] : '').split(',')).map(function (a) { return a.trim().toLowerCase(); }).filter(String);
    alias.forEach(function (a) { hasil.push({ menu: menu, alias: a }); });
  });
  return hasil.sort(function (a, b) { return b.alias.length - a.alias.length; });
}

// Teks struk -> "2× Mozzarella\n1× Garlic". Kosong kalau tidak ada menu yang dikenali.
function bacaMenu_(teks) {
  var menu = daftarMenu_();
  var jumlah = {};
  String(teks || '').split(/\r?\n/).forEach(function (baris) {
    var b = ' ' + baris.toLowerCase() + ' ';
    if (/total|tunai|kembali|cash|pajak|ppn|diskon|subtotal|bayar|qris|kartu|debit/.test(b)) return;
    for (var i = 0; i < menu.length; i++) {
      var a = menu[i].alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      if (new RegExp('(^|[^a-z])' + a + '([^a-z]|$)').test(b)) {
        var q = b.match(/(\d{1,2})\s*[x×]\s/) || b.match(/\s[x×]\s*(\d{1,2})\b/) || b.match(/^\s*(\d{1,2})\s+[a-z]/) || b.match(/\s(\d{1,2})\s*(pcs|porsi|pc)\b/);
        jumlah[menu[i].menu] = (jumlah[menu[i].menu] || 0) + (q ? Number(q[1]) : 1);
        break;
      }
    }
  });
  return Object.keys(jumlah).map(function (m) { return jumlah[m] + '× ' + m; }).join('\n');
}

// Event yang sedang berjalan (tanggal hari ini di antara mulai & selesai), lalu yang terdekat.
// Jadwal untuk website (tanpa data keuangan): semua event kecuali BATAL & event tes. Disimpan sementara 10 menit.
function jadwalPublik_() {
  var c = CacheService.getScriptCache(), simpan = c.get('jadwal');
  if (simpan) return JSON.parse(simpan);
  var sh = ss_().getSheetByName('Event');
  if (!sh) return [];
  var v = sh.getRange(1, 1, sh.getLastRow(), sh.getLastColumn()).getValues();
  var j = v[0];
  var i = function (label) { return j.indexOf(label); };
  var hasil = v.slice(1).map(function (r) {
    return { kode: String(r[i('Kode Event')] || ''), kota: String(r[i('Kota')] || ''), nama: String(r[i('Event Organizer (IO)')] || ''),
      mulai: tglStr_(r[i('Tanggal Mulai')]), selesai: tglStr_(r[i('Tanggal Selesai')]), status: String(r[i('Status')] || '') };
  }).filter(function (e) { return e.kode && e.mulai && e.status !== 'BATAL' && !/^TES/i.test(e.kode); })
    .map(function (e) { return { kota: e.kota, nama: e.nama, mulai: e.mulai, selesai: e.selesai }; })
    .sort(function (a, b) { return a.mulai.localeCompare(b.mulai); });
  c.put('jadwal', JSON.stringify(hasil), 600);
  return hasil;
}

function daftarEvent() {
  var sh = ss_().getSheetByName('Event');
  if (!sh) return [];
  var v = sh.getRange(1, 1, sh.getLastRow(), sh.getLastColumn()).getValues();
  var j = v[0];
  var i = function (label) { return j.indexOf(label); };
  var hari = hariIni_();
  return v.slice(1).map(function (r) {
    return { kode: String(r[i('Kode Event')] || ''), kota: String(r[i('Kota')] || ''), io: String(r[i('Event Organizer (IO)')] || ''),
      mulai: tglStr_(r[i('Tanggal Mulai')]), selesai: tglStr_(r[i('Tanggal Selesai')]), status: String(r[i('Status')] || ''),
      kasir: i('Kasir Antrian') >= 0 ? String(r[i('Kasir Antrian')] || '').replace(/\s*\(\d+\)/g, '').split(',')[0].trim() : '' };
  }).filter(function (e) { return e.kode && e.status !== 'BATAL' && e.status !== 'SELESAI' && e.selesai >= hari; })
    .sort(function (a, b) {
      var aj = a.mulai <= hari ? 0 : 1; var bj = b.mulai <= hari ? 0 : 1;
      return aj - bj || a.mulai.localeCompare(b.mulai);
    });
}

// ---------------------------------------------------------------- antrian (kasir)

function ringkas_(o, denganToken) {
  return {
    id: o.id, token: denganToken ? o.token : undefined, nomor: Number(o.nomor), status: o.status, menu: String(o.menu || ''),
    fotoStruk: linkFoto_(o.foto_struk), fotoBakar: linkFoto_(o.foto_bakar), dibuat: waktuStr_(o.dibuat).slice(11, 16),
    dipanggil: waktuStr_(o.dipanggil), panggilKe: Number(o.panggil_ke || 0), kodeEvent: o.kode_event,
    rating: Number(o.rating || 0), ulasan: String(o.ulasan || ''), kasir: String(o.kasir || ''),
    total: Number(o.total || 0), sumberTotal: String(o.sumber_total || ''), fotoTrf: linkFoto_(o.foto_trf), sesiId: String(o.sesi || ''),
    link: denganToken ? (atur_('url_pelanggan') ? atur_('url_pelanggan') + '?t=' : url_() + '?p=pesanan&t=') + o.token : undefined,
  };
}

function kasirMasuk(pin) { cekPin_(pin); return { ok: true, peran: peranPin_(pin), events: daftarEvent() }; }

function daftarAntrian(pin, kode) {
  cekPin_(pin);
  var t = tab_('Antrian', KOLOM_ANTRIAN);
  // Semua pesanan event yang belum selesai (nomor berlanjut selama event, termasuk lewat tengah malam).
  var pesanan = baca_(t).filter(function (o) { return o.kode_event === kode && o.status !== STATUS.DIAMBIL && o.status !== STATUS.BATAL; })
    .map(function (o) { return ringkas_(o, true); }).sort(function (a, b) { return a.nomor - b.nomor; });
  var s = sesiAktif_(kode);
  return { pesanan: pesanan, sesi: s ? ringkasSesi_(s) : null };
}

// Omzet yang dilaporkan tim lewat #omzet (tab Omzet), per tanggal; laporan terbaru menggantikan yang lama.
function omzetLaporanTim_(kode) {
  var hasil = {};
  var sh = ss_().getSheetByName('Omzet');
  if (!sh || sh.getLastRow() < 2) return hasil;
  var v = sh.getRange(1, 1, sh.getLastRow(), sh.getLastColumn()).getValues();
  var j = v[0];
  var iT = j.indexOf('Tanggal Jualan'), iK = j.indexOf('Kode Event'), iO = j.indexOf('Omzet'), iS = j.indexOf('Status');
  if (iT < 0 || iK < 0 || iO < 0) return hasil;
  v.slice(1).forEach(function (r) {
    if (String(r[iK]) !== kode || (iS >= 0 && String(r[iS]) === 'BATAL')) return;
    var t = tglStr_(r[iT]);
    if (t) hasil[t] = Number(r[iO]) || 0;
  });
  return hasil;
}

// Riwayat omzet dari struk kasir: per hari (semua sesi di tanggal itu), akumulasi, dan total event.
// Hanya PIN owner: riwayat omzet menampilkan angka penjualan.
function riwayatOmzet(pin, kode) {
  cekPinOwner_(pin);
  var sesi = baca_(tab_('Sesi Kasir', KOLOM_SESI)).filter(function (x) { return x.kode_event === kode; });
  var antrian = baca_(tab_('Antrian', KOLOM_ANTRIAN)).filter(function (o) { return o.kode_event === kode; });
  var tim = omzetLaporanTim_(kode);
  var perSesi = {};
  antrian.forEach(function (o) { (perSesi[o.sesi] = perSesi[o.sesi] || []).push(o); });
  var menit = function (a, b) { var p = waktuDate_(a), q = waktuDate_(b); if (!p || !q) return null; var d = (q - p) / 60000; return d < 0 ? null : d; };
  var hari = {};
  sesi.forEach(function (x) {
    var t = tglStr_(x.tanggal) || waktuStr_(x.dibuka).slice(0, 10);
    var h = hari[t] || (hari[t] = { tanggal: t, sesi: 0, struk: 0, omzet: 0, tanpaTotal: 0, batal: 0, kasir: [], tunggu: [], bintang: [], masihBuka: false });
    var semua = perSesi[x.id] || [];
    // Event yang sudah diarsipkan: baris struk dibersihkan, pakai ringkasan sesi yang tetap tersimpan di tab Sesi Kasir.
    if (!semua.length && Number(x.jumlah_struk) > 0) {
      h.sesi++;
      h.struk += Number(x.jumlah_struk) || 0;
      h.batal += Number(x.batal) || 0;
      h.omzet += Number(x.omzet) || 0;
      h.tanpaTotal += Number(x.tanpa_total) || 0;
      for (var i = 0; i < Math.min(500, Number(x.jumlah_struk) || 0); i++) { if (x.rata_tunggu_menit !== '' && x.rata_tunggu_menit !== undefined) h.tunggu.push(Number(x.rata_tunggu_menit)); }
      for (var j = 0; j < Math.min(500, Number(x.jumlah_rating) || 0); j++) { if (Number(x.rating_rata) > 0) h.bintang.push(Number(x.rating_rata)); }
      String(x.kasir || '').split(',').forEach(function (k) { k = k.trim(); if (k && h.kasir.indexOf(k) < 0) h.kasir.push(k); });
      return;
    }
    var layan = semua.filter(function (o) { return o.status !== STATUS.BATAL; });
    h.sesi++;
    h.struk += layan.length;
    h.batal += semua.length - layan.length;
    h.omzet += layan.reduce(function (m, o) { return m + (Number(o.total) || 0); }, 0);
    h.tanpaTotal += layan.filter(function (o) { return !Number(o.total); }).length;
    layan.forEach(function (o) {
      var w = o.dipanggil ? menit(o.dibuat, o.dipanggil) : null;
      if (w !== null) h.tunggu.push(w);
      if (Number(o.rating) > 0) h.bintang.push(Number(o.rating));
    });
    String(x.kasir || '').split(',').forEach(function (k) { k = k.trim(); if (k && h.kasir.indexOf(k) < 0) h.kasir.push(k); });
    if (x.status === 'BUKA') h.masihBuka = true;
  });
  var rata = function (a) { return a.length ? Math.round(a.reduce(function (m, v) { return m + v; }, 0) / a.length * 10) / 10 : null; };
  var urut = Object.keys(hari).sort();
  var kumOmzet = 0, kumStruk = 0;
  var daftar = urut.map(function (t) {
    var h = hari[t];
    kumOmzet += h.omzet; kumStruk += h.struk;
    return { tanggal: t, sesi: h.sesi, struk: h.struk, omzet: h.omzet, tanpaTotal: h.tanpaTotal, batal: h.batal, kasir: h.kasir.join(', '),
      rataTunggu: rata(h.tunggu), bintang: rata(h.bintang), laporanTim: tim[t] === undefined ? null : tim[t], masihBuka: h.masihBuka,
      kumulatifOmzet: kumOmzet, kumulatifStruk: kumStruk };
  });
  return { hari: daftar, total: { hari: daftar.length, struk: kumStruk, omzet: kumOmzet, tanpaTotal: daftar.reduce(function (m, h) { return m + h.tanpaTotal; }, 0),
    rataPerHari: daftar.length ? Math.round(kumOmzet / daftar.length) : 0, laporanTim: Object.keys(tim).reduce(function (m, t) { return m + tim[t]; }, 0) } };
}


// ---------------------------------------------------------------- riwayat transaksi (maksimal 31 hari)

var HARI_RIWAYAT = 31;
// PIN owner (Pengaturan: pin_owner, atau Script Property OWNER_PIN). Kalau belum diisi, PIN PIC dipakai (owner = PIC).
// Akses "selayaknya owner" (riwayat, ubah data) HANYA untuk PIN owner dan PIN PIC. Kasir/staf yang ditunjuk tidak punya keduanya.
function pinPemimpin_() {
  var daftar = [];
  var o = prop_('OWNER_PIN') || atur_('pin_owner');
  if (o) daftar.push(String(o));
  var p = pinPic_();
  if (p && daftar.indexOf(String(p)) < 0) daftar.push(String(p));
  return daftar;
}
function pinOwner_() { return pinPemimpin_()[0] || ''; }
function cekPinOwner_(pin) {
  var daftar = pinPemimpin_();
  if (!daftar.length) throw new Error('PIN owner belum diatur. Owner: isi Pengaturan pin_owner atau pin_pic.');
  if (ownerTerkunci_()) throw new Error('Terlalu banyak PIN yang salah. Coba lagi beberapa menit lagi.');
  if (daftar.indexOf(String(pin || '')) < 0) { gagalPin_(); throw new Error('PIN owner salah. Riwayat transaksi hanya boleh diubah owner atau PIC.'); }
}
function tambahHariTgl_(ymd, n) {
  var p = String(ymd).split('-');
  var d = new Date(Date.UTC(Number(p[0]), Number(p[1]) - 1, Number(p[2]) + n));
  return d.getUTCFullYear() + '-' + ('0' + (d.getUTCMonth() + 1)).slice(-2) + '-' + ('0' + d.getUTCDate()).slice(-2);
}
function tglAntrian_(o) { return tglStr_(o.tanggal) || waktuStr_(o.dibuat).slice(0, 10); }

// Daftar tanggal (31 hari terakhir, ada transaksinya) + transaksi yang sudah selesai (diambil) / batal pada satu tanggal.
function riwayatTransaksi(pin, tanggal) {
  cekPinOwner_(pin);
  var hari = hariIni_();
  var batas = tambahHariTgl_(hari, -HARI_RIWAYAT);
  var t = /^\d{4}-\d{2}-\d{2}$/.test(String(tanggal || '')) ? String(tanggal) : hari;
  if (t < batas) t = batas;
  if (t > hari) t = hari;
  var semua = baca_(tab_('Antrian', KOLOM_ANTRIAN)).filter(function (o) { return tglAntrian_(o) >= batas && (o.status === STATUS.DIAMBIL || o.status === STATUS.BATAL); });
  var perHari = {};
  semua.forEach(function (o) {
    var k = tglAntrian_(o);
    var h = perHari[k] || (perHari[k] = { tanggal: k, jumlah: 0, batal: 0, omzet: 0 });
    if (o.status === STATUS.BATAL) h.batal++; else { h.jumlah++; h.omzet += Number(o.total) || 0; }
  });
  var tanggalTersedia = Object.keys(perHari).sort().reverse().map(function (k) { return perHari[k]; });
  var transaksi = semua.filter(function (o) { return tglAntrian_(o) === t; })
    .sort(function (a, b) { return waktuStr_(a.dibuat) < waktuStr_(b.dibuat) ? -1 : waktuStr_(a.dibuat) > waktuStr_(b.dibuat) ? 1 : Number(a.nomor) - Number(b.nomor); })
    .map(function (o) {
      var r = ringkas_(o, false);
      r.diambil = waktuStr_(o.diambil).slice(11, 16);
      r.dipanggilJam = waktuStr_(o.dipanggil).slice(11, 16);
      r.tanggal = tglAntrian_(o);
      return r;
    });
  return { tanggal: t, batas: batas, hariIni: hari, tanggalTersedia: tanggalTersedia, transaksi: transaksi };
}

// Transaksi yang sudah selesai (diambil) atau dibatalkan = riwayat: hanya PIN owner yang boleh mengubahnya, bukan kasir/staf.
function tolakKalauSelesai_(o, pin) {
  if ((o.status === STATUS.DIAMBIL || o.status === STATUS.BATAL) && peranPin_(pin) !== 'owner') {
    throw new Error('Transaksi yang sudah selesai atau dibatalkan hanya bisa diubah owner (mode owner).');
  }
}

// Setiap perubahan riwayat oleh owner dicatat: kapan, transaksi mana, apa yang diubah, sebelum dan sesudahnya.
var KOLOM_LOG = [['waktu', 'Waktu'], ['kode_event', 'Kode Event'], ['nomor', 'No. Antrian'], ['id', 'ID Pesanan'], ['bagian', 'Yang Diubah'], ['lama', 'Sebelum'], ['baru', 'Sesudah'], ['oleh', 'Diubah Oleh']];
function catatLog_(o, isi, pin) {
  var ownerPin = prop_('OWNER_PIN') || atur_('pin_owner');
  var oleh = ownerPin && String(pin) === String(ownerPin) ? 'Owner' : 'PIC';
  var t = tab_('Log Ubah Transaksi', KOLOM_LOG);
  var nama = { total: 'Total belanja', menu: 'Menu', status: 'Status', sumber_total: 'Asal total' };
  Object.keys(isi).forEach(function (k) {
    if (k === 'sumber_total') return;
    tulisBaris_(t, { waktu: sekarang_(), kode_event: o.kode_event, nomor: o.nomor, id: o.id, bagian: nama[k] || k, lama: String(o[k] === undefined ? '' : o[k]), baru: String(isi[k]), oleh: oleh });
  });
}

// Hanya OWNER (PIN owner, tidak disimpan di HP): ubah total / menu, batalkan, atau pulihkan transaksi yang sudah selesai.
function ubahRiwayat(pin, pinOwner, id, perubahan) {
  cekPin_(pin);
  cekPinOwner_(pinOwner);
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var t = tab_('Antrian', KOLOM_ANTRIAN);
    var o = baca_(t).filter(function (x) { return x.id === id; })[0];
    if (!o) throw new Error('Transaksi tidak ditemukan');
    if (tglAntrian_(o) < tambahHariTgl_(hariIni_(), -HARI_RIWAYAT)) throw new Error('Transaksi lebih dari ' + HARI_RIWAYAT + ' hari tidak bisa diubah.');
    var p = perubahan || {};
    var isi = {};
    if (p.total !== undefined && p.total !== '') {
      var n = angkaRupiah_(p.total);
      if (!(n >= 1000 && n <= 99999999)) throw new Error('Total belanja tidak masuk akal (isi rupiah penuh, contoh 125000).');
      isi.total = n; isi.sumber_total = 'owner';
    }
    if (p.menu !== undefined) isi.menu = String(p.menu || '').slice(0, 500);
    if (p.status === STATUS.BATAL || p.status === STATUS.DIAMBIL) isi.status = p.status;
    if (!Object.keys(isi).length) throw new Error('Tidak ada yang diubah.');
    catatLog_(o, isi, pinOwner);
    ubah_(t, o._baris, isi);
    CacheService.getScriptCache().remove('status:' + o.kode_event);
    return ringkas_(baca_(t).filter(function (x) { return x.id === id; })[0], false);
  } finally { lock.releaseLock(); }
}

// ---------------------------------------------------------------- sesi kasir

function sesiAktif_(kode) {
  return baca_(tab_('Sesi Kasir', KOLOM_SESI)).filter(function (x) { return x.kode_event === kode && x.status === 'BUKA'; }).pop() || null;
}
function ringkasSesi_(x) {
  var layan = baca_(tab_('Antrian', KOLOM_ANTRIAN)).filter(function (o) { return o.sesi === x.id && o.status !== STATUS.BATAL; });
  var omzet = layan.reduce(function (m, o) { return m + (Number(o.total) || 0); }, 0);
  var tanpa = layan.filter(function (o) { return !Number(o.total); }).length;
  return { id: x.id, kasir: String(x.kasir || ''), dibuka: waktuStr_(x.dibuka), jumlah: layan.length, omzet: omzet, tanpaTotal: tanpa };
}
function kunci_(fn) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try { return fn(); } finally { lock.releaseLock(); }
}

// ▶ Mulai kasir. Kalau sudah dibuka dari HP lain, sesi yang ada dipakai.
function mulaiKasir(pin, kode, nama) {
  cekPin_(pin);
  return kunci_(function () {
    var ada = sesiAktif_(kode);
    if (ada) return ringkasSesi_(ada);
    var t = tab_('Sesi Kasir', KOLOM_SESI);
    var x = { id: 'S' + Utilities.formatDate(new Date(), 'Asia/Jakarta', 'yyMMddHHmmss'), kode_event: kode, tanggal: hariIni_(),
      kasir: String(nama || '').trim().slice(0, 60) || 'Kasir', dibuka: sekarang_(), status: 'BUKA' };
    tulisBaris_(t, x);
    return ringkasSesi_(x);
  });
}

// 👤 Ganti kasir di tengah sesi (misalnya setengah hari): pesanan berikutnya tercatat atas nama kasir baru.
function gantiKasir(pin, kode, nama) {
  cekPin_(pin);
  return kunci_(function () {
    var x = sesiAktif_(kode);
    if (!x) throw new Error('Kasir belum dibuka.');
    var baru = String(nama || '').trim().slice(0, 60);
    if (!baru) throw new Error('Nama kasir kosong.');
    var daftar = String(x.kasir || '').split(',').map(function (k) { return k.trim(); }).filter(Boolean);
    if (daftar.indexOf(baru) < 0) daftar.push(baru);
    ubah_(tab_('Sesi Kasir', KOLOM_SESI), x._baris, { kasir: daftar.join(', ') });
    return true;
  });
}
function kasirSekarang_(x) { var d = String(x.kasir || '').split(','); return d[d.length - 1].trim(); }

// Ringkasan pesanan sebuah sesi.
function hitungSesi_(x) {
  var semua = baca_(tab_('Antrian', KOLOM_ANTRIAN)).filter(function (o) { return o.sesi === x.id; });
  var layan = semua.filter(function (o) { return o.status !== STATUS.BATAL; });
  var menit = function (a, b) { var x = waktuDate_(a), y = waktuDate_(b); if (!x || !y) return null; var d = (y - x) / 60000; return d < 0 ? null : d; };
  var tunggu = layan.map(function (o) { return o.dipanggil ? menit(o.dibuat, o.dipanggil) : null; }).filter(function (v) { return v !== null; });
  var dinilai = layan.filter(function (o) { return Number(o.rating) > 0; });
  var perKasir = {};
  dinilai.forEach(function (o) { var k = String(o.kasir || 'Kasir'); perKasir[k] = perKasir[k] || []; perKasir[k].push(Number(o.rating)); });
  var rata = function (a) { return a.length ? Math.round(a.reduce(function (m, v) { return m + v; }, 0) / a.length * 10) / 10 : 0; };
  return {
    jumlah_struk: layan.length,
    omzet: layan.reduce(function (m, o) { return m + (Number(o.total) || 0); }, 0),
    tanpa_total: layan.filter(function (o) { return !Number(o.total); }).length,
    diambil: semua.filter(function (o) { return o.status === STATUS.DIAMBIL; }).length,
    batal: semua.length - layan.length,
    belum: semua.filter(function (o) { return [STATUS.MENUNGGU, STATUS.DIBAKAR, STATUS.SIAP].indexOf(o.status) >= 0; }).length,
    rata_tunggu_menit: tunggu.length ? Math.round(rata(tunggu)) : '',
    rating_rata: rata(dinilai.map(function (o) { return Number(o.rating); })),
    jumlah_rating: dinilai.length,
    rating_kasir: Object.keys(perKasir).map(function (k) { return k + ' ' + String(rata(perKasir[k])).replace('.', ',') + ' (' + perKasir[k].length + ')'; }).join(' · '),
    ulasan_buruk: dinilai.filter(function (o) { return Number(o.rating) <= 2; })
      .map(function (o) { return '#' + o.nomor + ' ' + Number(o.rating) + '★ ' + (o.kasir ? '(' + o.kasir + ') ' : '') + String(o.ulasan || '-'); }).join('\n'),
  };
}

// ⏹ Tutup kasir: hitung ringkasan, simpan, bot meneruskan ke WhatsApp owner.
function tutupKasir(pin, kode) {
  cekPin_(pin);
  return kunci_(function () {
    var x = sesiAktif_(kode);
    if (!x) throw new Error('Kasir sudah ditutup (mungkin dari HP lain).');
    var r = hitungSesi_(x);
    r.ditutup = sekarang_();
    r.status = 'TUTUP';
    ubah_(tab_('Sesi Kasir', KOLOM_SESI), x._baris, r);
    r.kode_event = x.kode_event; r.kasir = x.kasir; r.dibuka = waktuStr_(x.dibuka);
    return r;
  });
}


function buatPesanan(pin, kode, dataUrl) {
  cekPin_(pin);
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var t = tab_('Antrian', KOLOM_ANTRIAN);
    var hari = hariIni_();
    var semua = baca_(t);
    var sesi = sesiAktif_(kode);
    if (!sesi) throw new Error('Kasir belum dibuka. Tekan ▶ Mulai kasir dulu.');
    // Nomor antrian mulai dari 1 di setiap sesi kasir (setiap kali ▶ Mulai kasir), tidak bercampur dengan sesi sebelumnya.
    var nomor = semua.filter(function (o) { return o.kode_event === kode && o.sesi === sesi.id; })
      .reduce(function (m, o) { return Math.max(m, Number(o.nomor) || 0); }, 0) + 1;
    // ID unik walau beberapa HP kasir memotret struk di detik yang sama.
    var id = 'Q' + Utilities.formatDate(new Date(), 'Asia/Jakarta', 'yyMMddHHmmss') + Utilities.getUuid().replace(/-/g, '').slice(0, 6);
    var token = Utilities.getUuid().replace(/-/g, '').slice(0, 16);
    var foto = simpanFoto_(dataUrl, kode + '-' + hari + '-no' + nomor + '-struk');
    var o = { id: id, token: token, kode_event: kode, tanggal: hari, nomor: nomor, status: STATUS.MENUNGGU, menu: '',
      foto_struk: foto.id, foto_bakar: '', teks_struk: '', dibuat: sekarang_(), panggil_ke: 0, kasir: kasirSekarang_(sesi), sesi: sesi.id };
    tulisBaris_(t, o);
    lock.releaseLock();
    // OCR setelah nomor keluar (kasir tidak perlu menunggu nomor).
    var teks = ocr_(foto.blob);
    o.teks_struk = teks.slice(0, 2000);
    o.menu = bacaMenu_(teks);
    o.total = bacaTotalStruk_(teks);
    o.sumber_total = o.total ? 'struk' : '';
    var baris = baca_(t).filter(function (x) { return x.id === id; })[0];
    if (baris) ubah_(t, baris._baris, { teks_struk: o.teks_struk, menu: o.menu, total: o.total || '', sumber_total: o.sumber_total });
    return ringkas_(o, true);
  } finally {
    try { lock.releaseLock(); } catch (e) { /* sudah dilepas */ }
  }
}

// "Rp 125.000", "IDR 75,000.00", "125,000" -> rupiah utuh. 0 kalau bukan angka rupiah.
function angkaRupiah_(s) {
  var t = String(s).replace(/rp\.?|idr/ig, '').replace(/\s/g, '');
  t = t.replace(/[.,]00$/, '');
  t = t.replace(/[.,](?=\d{3}(\D|$))/g, '');
  var n = Number(t.replace(/[^\d]/g, ''));
  return isFinite(n) ? n : 0;
}
// Hanya angka berpemisah ribuan atau berawalan Rp/IDR (angka polos seperti tahun, nomor referensi, jam tidak dianggap uang).
var POLA_ANGKA = /(?:(?:rp\.?|idr)\s*)?\d{1,3}(?:[.,]\d{3})+(?:[.,]\d{2})?|(?:rp\.?|idr)\s*\d{4,}/ig;
function angkaDi_(s) {
  var m = String(s).match(POLA_ANGKA);
  return m ? m.map(angkaRupiah_).filter(function (n) { return n >= MIN_STRUK; }) : [];
}
// Harga menu paling murah Rp 60.000: angka di bawah Rp 10.000 pasti bukan total belanja (nomor, jam, kode).
var MIN_STRUK = 10000;
// Total belanja dari teks struk: baris "Total / Grand Total / Total Bayar / Tagihan". Angkanya di baris itu, atau
// dalam 6 baris sesudahnya, atau 6 baris sebelumnya (struk mesin EDC/cashUP menaruh "Rp ..." di luar baris TOTAL).
function bacaTotal_(teks) {
  var baris = String(teks || '').split(/\r?\n/);
  var hasil = 0;
  for (var i = 0; i < baris.length; i++) {
    var b = baris[i].toLowerCase();
    if (/sub\s*total|kembali|change/.test(b)) continue;
    if (!/grand\s*total|\btotal\b|jumlah\s*(bayar|tagihan)|tagihan/.test(b)) continue;
    var a = angkaDi_(baris[i]);
    if (!a.length) {
      var p = b.match(/total\s*[:=]?\s*(?:rp\.?|idr)?\s*(\d{4,})\b/);
      if (p && Number(p[1]) >= MIN_STRUK) a = [Number(p[1])];
    }
    for (var j = i + 1; !a.length && j <= Math.min(baris.length - 1, i + 6); j++) a = angkaDi_(baris[j]);
    for (var k = i - 1; !a.length && k >= Math.max(0, i - 6); k--) a = angkaDi_(baris[k]);
    if (a.length) hasil = a[a.length - 1];
  }
  return hasil;
}
// Nominal dari foto bukti transfer / QRIS: baris total, kalau tidak ada angka "Rp ..." / "IDR ..." pertama.
function bacaNominalTrf_(teks) {
  var t = bacaTotal_(teks);
  if (t) return t;
  var cari = String(teks || '').match(/(?:rp\.?|idr)\s*\d{1,3}(?:[.,]\d{3})+(?:[.,]\d{2})?|(?:rp\.?|idr)\s*\d{4,}/ig) || [];
  var a = cari.map(angkaRupiah_).filter(function (n) { return n >= MIN_STRUK; });
  return a.length ? a[0] : 0;
}
// Foto struk: baris total; kalau yang difoto ternyata layar bukti bayar (QRIS berhasil, transfer, OVO, dsb.), nominalnya.
function bacaTotalStruk_(teks) {
  var t = bacaTotal_(teks);
  if (t) return t;
  if (/berhasil|successful|diproses|bukti transaksi|pembayaran qris|qris payment/i.test(String(teks || ''))) return bacaNominalTrf_(teks);
  return 0;
}

// Menjalankan ulang pembacaan total untuk pesanan yang totalnya masih kosong (dari "Teks Struk" yang sudah tersimpan).
// Jalankan sekali dari editor Apps Script setelah parser diperbarui.
function HITUNG_ULANG_TOTAL() {
  var t = tab_('Antrian', KOLOM_ANTRIAN);
  var terisi = 0;
  baca_(t).forEach(function (o) {
    if (Number(o.total) || !o.teks_struk) return;
    var n = bacaTotalStruk_(o.teks_struk);
    if (n) { ubah_(t, o._baris, { total: n, sumber_total: 'struk' }); terisi++; }
  });
  Logger.log('Total terisi untuk ' + terisi + ' pesanan.');
  return terisi;
}

// Kasir memperbaiki / mengisi total belanja satu pesanan.
function ubahTotal(pin, id, total) {
  cekPin_(pin);
  var n = angkaRupiah_(total);
  if (!(n >= 1000 && n <= 99999999)) throw new Error('Total belanja tidak masuk akal (isi rupiah penuh, contoh 125000).');
  var t = tab_('Antrian', KOLOM_ANTRIAN);
  var o = baca_(t).filter(function (x) { return x.id === id; })[0];
  if (!o) throw new Error('Pesanan tidak ditemukan');
  tolakKalauSelesai_(o, pin);
  ubah_(t, o._baris, { total: n, sumber_total: 'manual' });
  return n;
}

// Foto bukti transfer / QRIS pelanggan: nominalnya dibaca dan dipakai sebagai total belanja pesanan itu.
function buktiTransfer(pin, id, dataUrl) {
  cekPin_(pin);
  var t = tab_('Antrian', KOLOM_ANTRIAN);
  var o = baca_(t).filter(function (x) { return x.id === id; })[0];
  if (!o) throw new Error('Pesanan tidak ditemukan');
  tolakKalauSelesai_(o, pin);
  var foto = simpanFoto_(dataUrl, o.kode_event + '-' + tglStr_(o.tanggal) + '-no' + o.nomor + '-trf');
  var nominal = bacaNominalTrf_(ocr_(foto.blob));
  var isi = { foto_trf: foto.id };
  if (nominal) { isi.total = nominal; isi.sumber_total = 'trf'; }
  ubah_(t, o._baris, isi);
  return { nominal: nominal };
}

function ubahMenu(pin, id, menu) {
  cekPin_(pin);
  var t = tab_('Antrian', KOLOM_ANTRIAN);
  var o = baca_(t).filter(function (x) { return x.id === id; })[0];
  if (!o) throw new Error('Pesanan tidak ditemukan');
  tolakKalauSelesai_(o, pin);
  ubah_(t, o._baris, { menu: String(menu || '').slice(0, 500) });
  return true;
}

// status: DIBAKAR (boleh dengan foto), SIAP (panggil / panggil ulang), DIAMBIL, BATAL
// Perpindahan status yang sah. Kasir bisa membuka halaman di beberapa HP sekaligus; tombol dari tampilan yang
// belum diperbarui (misalnya "Panggil ulang" setelah HP lain menandai "Sudah diambil") ditolak.
var STATUS_BOLEH = {
  MENUNGGU: ['DIBAKAR', 'SIAP', 'BATAL'], DIBAKAR: ['SIAP', 'BATAL'], SIAP: ['SIAP', 'DIAMBIL', 'BATAL'], DIAMBIL: [], BATAL: [],
};
var NAMA_STATUS = { MENUNGGU: 'menunggu', DIBAKAR: 'sedang dibakar', SIAP: 'dipanggil', DIAMBIL: 'sudah diambil', BATAL: 'dibatalkan' };

function ubahStatus(pin, id, status, dataUrl, pinPic) {
  cekPin_(pin);
  if (status === STATUS.BATAL) cekPinPic_(pinPic);
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try { return ubahStatusTerkunci_(id, status, dataUrl); } finally { lock.releaseLock(); }
}

function ubahStatusTerkunci_(id, status, dataUrl) {
  var t = tab_('Antrian', KOLOM_ANTRIAN);
  var o = baca_(t).filter(function (x) { return x.id === id; })[0];
  if (!o) throw new Error('Pesanan tidak ditemukan');
  var boleh = STATUS_BOLEH[o.status];
  if (boleh && boleh.indexOf(status) < 0) {
    throw new Error('Pesanan #' + o.nomor + ' sudah diubah dari HP lain (sekarang: ' + (NAMA_STATUS[o.status] || o.status) + '). Tampilan diperbarui.');
  }
  var isi = { status: status };
  if (status === STATUS.DIBAKAR) {
    isi.dibakar = sekarang_();
    if (dataUrl) isi.foto_bakar = simpanFoto_(dataUrl, o.kode_event + '-no' + o.nomor + '-dibakar').id;
  }
  if (status === STATUS.SIAP) { isi.dipanggil = sekarang_(); isi.panggil_ke = Number(o.panggil_ke || 0) + 1; }
  if (status === STATUS.DIAMBIL) isi.diambil = sekarang_();
  ubah_(t, o._baris, isi);
  CacheService.getScriptCache().remove('status:' + o.kode_event);
  return true;
}

// ---------------------------------------------------------------- halaman pelanggan

function statusPesanan(token) {
  var t = tab_('Antrian', KOLOM_ANTRIAN);
  var semua = baca_(t);
  var o = semua.filter(function (x) { return x.token === token; })[0];
  if (!o) return { ada: false };
  var hariItu = semua.filter(function (x) { return x.kode_event === o.kode_event; });
  var dipanggil = hariItu.filter(function (x) { return x.status === STATUS.SIAP || x.status === STATUS.DIAMBIL; })
    .sort(function (a, b) { return waktuStr_(b.dipanggil).localeCompare(waktuStr_(a.dipanggil)); })[0];
  var didepan = hariItu.filter(function (x) { return (x.status === STATUS.MENUNGGU || x.status === STATUS.DIBAKAR) && Number(x.nomor) < Number(o.nomor); }).length;
  var ev = daftarEvent().filter(function (e) { return e.kode === o.kode_event; })[0];
  var r = ringkas_(o, false);
  r.ada = true;
  r.nomorDipanggil = dipanggil ? Number(dipanggil.nomor) : null;
  r.antrianDidepan = o.status === STATUS.MENUNGGU || o.status === STATUS.DIBAKAR ? didepan : 0;
  r.lokasi = ev ? ev.kota + (ev.io ? ' · ' + ev.io : '') : o.kode_event;
  r.komplain = url_() + '?p=komplain&e=' + encodeURIComponent(o.kode_event);
  r.bolehNilai = o.status === STATUS.SIAP || o.status === STATUS.DIAMBIL;
  return r;
}

// ⭐ Penilaian pelayanan kasir dari pelanggan (1–5 bintang + ulasan), seperti di aplikasi ojek online.
function nilaiPesanan(token, bintang, ulasan) {
  var b = Math.round(Number(bintang));
  if (!(b >= 1 && b <= 5)) throw new Error('Pilih 1 sampai 5 bintang.');
  return kunci_(function () {
    var t = tab_('Antrian', KOLOM_ANTRIAN);
    var o = baca_(t).filter(function (x) { return x.token === String(token || ''); })[0];
    if (!o) throw new Error('Pesanan tidak ditemukan.');
    if (o.status !== STATUS.SIAP && o.status !== STATUS.DIAMBIL) throw new Error('Penilaian bisa diberikan setelah pesanan siap.');
    ubah_(t, o._baris, { rating: b, ulasan: String(ulasan || '').trim().slice(0, 300), dinilai: sekarang_() });
    return true;
  });
}

// ---------------------------------------------------------------- komplain

function kirimKomplain(f) {
  var kategori = KATEGORI_KOMPLAIN.indexOf(f.kategori) >= 0 ? f.kategori : 'Lainnya';
  var detail = String(f.detail || '').trim().slice(0, 1500);
  if (detail.length < 3) throw new Error('Mohon tulis detail keluhannya');
  var evs = daftarEvent();
  var ev = evs.filter(function (e) { return e.kode === f.kode; })[0] || evs[0];
  var t = tab_('Komplain', KOLOM_KOMPLAIN);
  tulisBaris_(t, {
    id: 'C' + Utilities.formatDate(new Date(), 'Asia/Jakarta', 'yyMMddHHmmss'), waktu: sekarang_(), kode_event: ev ? ev.kode : String(f.kode || ''),
    lokasi: ev ? ev.kota + (ev.io ? ' – ' + ev.io : '') : '', kategori: kategori, detail: detail,
    nama: String(f.nama || '').slice(0, 80), kontak: String(f.kontak || '').slice(0, 40), status: 'BARU', diteruskan: '',
  });
  return true;
}

// ---------------------------------------------------------------- toko online (oyster fresh)
// Website toko (GitHub Pages: docs/pesan/) memanggil fungsi di bawah lewat doGet (?p=toko, ?p=lacak) dan doPost (JSON).
// Tab: "Produk" (harga/stok, diatur dari halaman admin) dan "Pesanan Online". Bukti transfer disimpan PRIVAT di Drive owner.
var KOLOM_PRODUK = [
  ['kode', 'Kode'], ['kategori', 'Kategori'], ['nama', 'Nama'], ['deskripsi', 'Deskripsi'], ['harga', 'Harga (Rp)'],
  ['satuan', 'Satuan'], ['stok', 'Stok (kosong = tanpa batas)'], ['foto', 'Foto (nama file di img/ atau URL)'], ['aktif', 'Aktif'], ['urut', 'Urut'],
];
var KOLOM_PESANAN_ONLINE = [
  ['kode', 'Kode Pesanan'], ['token', 'Token'], ['waktu', 'Waktu'], ['nama', 'Nama'], ['hp', 'HP'], ['alamat', 'Alamat'],
  ['patokan', 'Patokan'], ['catatan', 'Catatan Pembeli'], ['item', 'Item (JSON)'], ['ringkas', 'Ringkasan'], ['subtotal', 'Subtotal (Rp)'],
  ['kode_unik', 'Kode Unik'], ['total', 'Total Transfer (Rp)'], ['status', 'Status'], ['bukti', 'Bukti Transfer (ID file)'],
  ['bukti_waktu', 'Waktu Bukti'], ['kurir', 'Kurir'], ['link_kirim', 'Link Pantau Kurir'], ['catatan_admin', 'Catatan Admin'],
  ['waktu_status', 'Waktu Status'], ['bintang', 'Bintang'], ['ulasan', 'Ulasan'], ['notif', 'Notif Bot'],
  ['biaya_kemasan', 'Biaya Kemasan (Rp)'], ['kemasan', 'Kemasan'],
];
var ST_TOKO = { BAYAR: 'MENUNGGU BAYAR', VERIF: 'MENUNGGU VERIFIKASI', PO: 'PO', KIRIM: 'DIKIRIM', SELESAI: 'SELESAI', BATAL: 'BATAL' };
var LABEL_TOKO = {
  'MENUNGGU BAYAR': 'Menunggu pembayaran', 'MENUNGGU VERIFIKASI': 'Menunggu verifikasi admin', 'PO': 'Pesanan masuk antrean PO',
  'DIKIRIM': 'Sedang dikirim', 'SELESAI': 'Selesai', 'BATAL': 'Dibatalkan',
};
// Harga 0 = belum diatur: produk tampil "segera" dan belum bisa dipesan. Owner mengisinya dari halaman admin.
var PRODUK_AWAL = [
  ['FRESH-ECER', 'Oyster Fresh', 'Oyster Fresh (Mentah)', 'Oyster wild dari perairan Brebes yang jernih dan penuh mangrove, mentah segar untuk dimakan di rumah, dikemas dingin. Oyster farm menyusul.', 0, 'pcs', '', 'oyster-fresh-box.jpg', 'ya', 1],
  ['FRESH-10', 'Distributor', 'Kategori 1 · 10 kg', 'Mulai Rp 22.500 per kg, minimal order 10 kg. Estimasi 50–70 biji (ukuran besar, 5–7 biji per kg). Untuk reseller dan usaha kecil.', 225000, 'paket 10 kg', '', 'oyster-fresh-box.jpg', 'ya', 11],
  ['FRESH-50', 'Distributor', 'Kategori 2 · 50 kg', 'Mulai Rp 22.500 per kg. Estimasi 250–350 biji (5–7 biji per kg). Untuk restoran dan usaha kuliner.', 1125000, 'paket 50 kg', '', 'oyster-fresh-box.jpg', 'ya', 12],
  ['FRESH-100', 'Distributor', 'Kategori 3 · 100 kg atau lebih', 'Mulai Rp 22.500 per kg. Estimasi 500–700 biji (5–7 biji per kg). Untuk industri dan pasokan besar; butuh lebih dari 100 kg? Hubungi admin.', 2250000, 'paket 100 kg', '', 'oyster-fresh-box.jpg', 'ya', 13],
];
var KUNCI_ATUR_TOKO = ['toko_buka', 'toko_pesan_tutup', 'rekening_bank', 'rekening_no', 'rekening_nama', 'admin_wa', 'po_hari', 'ongkir_info', 'styrofoam_harga', 'styrofoam_harga_10kg', 'styrofoam_per_kg'];

function folderToko_() {
  var id = prop_('FOLDER_TOKO');
  if (id) { try { return DriveApp.getFolderById(id); } catch (e) { /* dibuat ulang */ } }
  var f = DriveApp.createFolder('CPS TOKO ONLINE (bukti transfer, PRIVAT)');
  PropertiesService.getScriptProperties().setProperty('FOLDER_TOKO', f.getId());
  return f;
}

function bersih_(s, maks) { return String(s === undefined || s === null ? '' : s).replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, maks); }
// 0812-xxx / +62812xxx / 812xxx -> 62812xxx; selain itu kosong.
function normalHp_(v) {
  var d = String(v || '').replace(/\D/g, '');
  if (d.indexOf('0') === 0) d = '62' + d.slice(1);
  else if (d.indexOf('8') === 0) d = '62' + d;
  return /^62\d{8,13}$/.test(d) ? d : '';
}
function rupiah_(n) { return 'Rp ' + String(Math.round(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, '.'); }

function setelanToko_() {
  return {
    buka: atur_('toko_buka') !== '0',
    pesanTutup: atur_('toko_pesan_tutup') || 'Pemesanan sedang ditutup sementara. Silakan hubungi admin lewat WhatsApp.',
    bank: atur_('rekening_bank') || 'BCA',
    rekening: atur_('rekening_no') || '1270236941',
    atasNama: atur_('rekening_nama') || 'George Vallentino',
    adminWa: atur_('admin_wa') || '6287766444003',
    poHari: atur_('po_hari') || '2-3 hari',
    ongkirInfo: atur_('ongkir_info') || 'Pengiriman memakai kurir instan (Grab / Gojek). Ongkir mengikuti tarif kurir dan dikonfirmasi admin lewat WhatsApp.',
    // Kemasan paket distributor: karung (gratis, berisiko untuk perjalanan jauh / siang hari) atau styrofoam (berbayar per 50 kg).
    styroHarga: Number(atur_('styrofoam_harga')) || 100000,
    styroHarga10: Number(atur_('styrofoam_harga_10kg')) || 35000,
    styroPerKg: Number(atur_('styrofoam_per_kg')) || 50,
  };
}

function produkSemua_() {
  var t = tab_('Produk', KOLOM_PRODUK);
  var baris = baca_(t);
  if (!baris.length) {
    PRODUK_AWAL.forEach(function (p) {
      var o = {};
      KOLOM_PRODUK.forEach(function (k, i) { o[k[0]] = p[i]; });
      tulisBaris_(t, o);
    });
    baris = baca_(t);
  }
  return { t: t, baris: baris.map(function (r) {
    var stok = String(r.stok === undefined || r.stok === null ? '' : r.stok).trim();
    return { _baris: r._baris, kode: String(r.kode), kategori: String(r.kategori || ''), nama: String(r.nama || ''), deskripsi: String(r.deskripsi || ''),
      harga: Number(r.harga) || 0, satuan: String(r.satuan || ''), stok: stok === '' ? null : Number(stok), foto: String(r.foto || ''),
      aktif: String(r.aktif || '').toLowerCase() !== 'tidak', urut: Number(r.urut) || 99 };
  }).sort(function (a, b) { return a.urut - b.urut; }) };
}

// Katalog untuk halaman publik.
function tokoPublik() {
  var s = setelanToko_();
  var produk = produkSemua_().baris.filter(function (p) { return p.aktif; }).map(function (p) {
    return { kode: p.kode, kategori: p.kategori, nama: p.nama, deskripsi: p.deskripsi, harga: p.harga, satuan: p.satuan, foto: p.foto,
      stok: p.stok, habis: p.stok !== null && p.stok <= 0, segera: p.harga <= 0 };
  });
  return { buka: s.buka, pesanTutup: s.pesanTutup, produk: produk, bank: s.bank, rekening: s.rekening, atasNama: s.atasNama,
    adminWa: s.adminWa, poHari: s.poHari, ongkirInfo: s.ongkirInfo, styroHarga: s.styroHarga, styroHarga10: s.styroHarga10, styroPerKg: s.styroPerKg };
}

// Pembatas pesanan beruntun (anti-spam): 5 per nomor HP dan 200 seluruhnya per jam.
function batasLaju_(hp) {
  var c = CacheService.getScriptCache();
  var a = 'laju:' + hp, b = 'laju:semua';
  var na = Number(c.get(a) || 0) + 1, nb = Number(c.get(b) || 0) + 1;
  if (na > 5 || nb > 200) throw new Error('Terlalu banyak pesanan dalam waktu singkat. Coba lagi nanti atau hubungi admin lewat WhatsApp.');
  c.put(a, String(na), 3600); c.put(b, String(nb), 3600);
}

// Tiga digit terakhir total transfer dibuat unik per pesanan (acak, tidak sama dengan pesanan 14 hari terakhir yang masih tercatat),
// supaya owner bisa mencocokkan transfer di mutasi bank. Pertama dicoba tambahan Rp 1-199; kalau terpakai semua, sampai Rp 999.
function kodeUnik_(subtotal, semua) {
  var pakai = {};
  var batas = Date.now() - 14 * 86400000;
  semua.forEach(function (o) {
    var w = waktuDate_(o.waktu);
    if (o.status === ST_TOKO.BATAL) return;
    if (o.status === ST_TOKO.BAYAR || o.status === ST_TOKO.VERIF || (w && w.getTime() >= batas)) pakai[Number(o.total) % 1000] = true;
  });
  var rentang = [199, 999];
  for (var r = 0; r < rentang.length; r++) {
    for (var i = 0; i < 400; i++) {
      var k = 1 + Math.floor(Math.random() * rentang[r]);
      var akhir = (subtotal + k) % 1000;
      if (akhir !== 0 && !pakai[akhir]) return k;
    }
  }
  throw new Error('Sistem pembayaran sedang penuh. Mohon coba lagi sebentar lagi atau hubungi admin.');
}

function kodePesanan_(semua) {
  var abj = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  var ada = {};
  semua.forEach(function (o) { ada[String(o.kode)] = true; });
  for (var n = 0; n < 50; n++) {
    var s = '';
    for (var i = 0; i < 4; i++) s += abj.charAt(Math.floor(Math.random() * abj.length));
    var kode = 'CPS-' + Utilities.formatDate(new Date(), 'Asia/Jakarta', 'yyMMdd') + '-' + s;
    if (!ada[kode]) return kode;
  }
  throw new Error('Gagal membuat kode pesanan, coba lagi.');
}

function bacaPesanan_() { var t = tab_('Pesanan Online', KOLOM_PESANAN_ONLINE); return { t: t, baris: baca_(t) }; }
function cariPesanan_(semua, f) {
  var tok = String(f.t || f.token || '').replace(/[^a-z0-9]/gi, '');
  var kode = String(f.k || f.kode || '').toUpperCase().replace(/[^A-Z0-9-]/g, '');
  var hp4 = String(f.h || f.hp4 || '').replace(/\D/g, '').slice(-4);
  var cocok = semua.filter(function (o) {
    if (tok) return String(o.token) === tok;
    return kode && String(o.kode) === kode && hp4.length === 4 && String(o.hp).slice(-4) === hp4;
  })[0];
  return cocok || null;
}

// Pesanan baru dari website. Harga dan stok SELALU dihitung ulang di server (isi keranjang dari browser tidak dipercaya).
// Berat paket (kg) dari satuan / nama produk, mis. "paket 50 kg" -> 50. 0 kalau tidak ada.
function kgProduk_(p) { var m = String(p.satuan + ' ' + p.nama).match(/(\d+(?:[.,]\d+)?)\s*kg/i); return m ? Number(m[1].replace(',', '.')) : 0; }
function paketDistributor_(p) { return /distributor/i.test(String(p.kategori)) && kgProduk_(p) > 0; }
// Biaya styrofoam menurut total berat: tiap 50 kg Rp100.000; sisanya per 10 kg Rp35.000 (maksimal Rp100.000).
// 10 kg = 35rb, 50 kg = 100rb, 100 kg = 200rb, 60 kg = 135rb.
function biayaStyro_(kg, s) {
  var penuh = Math.floor(kg / s.styroPerKg), sisa = kg - penuh * s.styroPerKg;
  var n = penuh + (sisa > 0 ? 1 : 0);
  var biaya = penuh * s.styroHarga + (sisa > 0 ? Math.min(Math.ceil(sisa / 10) * s.styroHarga10, s.styroHarga) : 0);
  return { styro: n, biaya: biaya };
}
function hitungKemasan_(p, qty, pilih, s) {
  if (!paketDistributor_(p)) return { kemasan: '', styro: 0, biaya: 0 };
  // Karung hanya untuk minimal 50 kg per item; di bawah itu wajib styrofoam.
  if (String(pilih) !== 'styrofoam' && kgProduk_(p) * qty >= s.styroPerKg) return { kemasan: 'karung', styro: 0, biaya: 0 };
  var b = biayaStyro_(kgProduk_(p) * qty, s);
  return { kemasan: 'styrofoam', styro: b.styro, biaya: b.biaya };
}

function buatPesananToko(f) {
  var s = setelanToko_();
  if (!s.buka) throw new Error(s.pesanTutup);
  var nama = bersih_(f.nama, 60);
  if (nama.length < 2) throw new Error('Mohon isi nama penerima.');
  var hp = normalHp_(f.hp);
  if (!hp) throw new Error('Nomor HP belum benar. Contoh: 0812xxxxxxxx (harus aktif karena kurir akan menelepon).');
  var alamat = bersih_(f.alamat, 300);
  if (alamat.length < 15) throw new Error('Alamat belum lengkap. Tulis jalan, nomor, RT/RW, kelurahan, kecamatan, kota.');
  var patokan = bersih_(f.patokan, 200);
  if (patokan.length < 5) throw new Error('Mohon tulis patokan yang jelas (warna pagar, dekat apa) supaya kurir mudah menemukan.');
  var catatan = bersih_(f.catatan, 300);
  batasLaju_(hp);
  return kunci_(function () {
    var pr = produkSemua_();
    var item = [], subtotal = 0, biayaKemasan = 0;
    (f.items || []).forEach(function (x) {
      var p = pr.baris.filter(function (q) { return q.kode === String(x.kode); })[0];
      var qty = Math.floor(Number(x.qty) || 0);
      if (!p || !p.aktif || qty < 1) return;
      if (qty > 20) throw new Error('Maksimal 20 paket per produk. Untuk jumlah lebih besar hubungi admin.');
      if (p.harga <= 0) throw new Error(p.nama + ' belum dibuka untuk dipesan.');
      if (p.stok !== null && p.stok < qty) throw new Error('Stok ' + p.nama + ' tinggal ' + p.stok + '.');
      if (item.some(function (y) { return y.kode === p.kode; })) throw new Error('Produk ganda di keranjang.');
      var km = hitungKemasan_(p, qty, x.kemasan, s);
      item.push({ kode: p.kode, nama: p.nama, satuan: p.satuan, qty: qty, harga: p.harga, kemasan: km.kemasan, styro: km.styro, biayaKemasan: km.biaya });
      subtotal += p.harga * qty;
      biayaKemasan += km.biaya;
    });
    if (!item.length) throw new Error('Keranjang masih kosong.');
    var ps = bacaPesanan_();
    var k = kodeUnik_(subtotal + biayaKemasan, ps.baris);
    var o = {
      kode: kodePesanan_(ps.baris), token: Utilities.getUuid().replace(/-/g, '').slice(0, 20), waktu: sekarang_(), nama: nama, hp: hp,
      alamat: alamat, patokan: patokan, catatan: catatan, item: JSON.stringify(item),
      ringkas: item.map(function (y) { return y.qty + '× ' + y.nama + (y.kemasan ? ' (' + (y.kemasan === 'styrofoam' ? y.styro + ' styrofoam' : 'karung') + ')' : ''); }).join('; '),
      subtotal: subtotal, biaya_kemasan: biayaKemasan, kemasan: item.map(function (y) { return y.kemasan; }).filter(function (v, i, a) { return v && a.indexOf(v) === i; }).join(' + '),
      kode_unik: k, total: subtotal + biayaKemasan + k,
      status: ST_TOKO.BAYAR, waktu_status: sekarang_(),
    };
    tulisBaris_(ps.t, o);
    item.forEach(function (y) {
      var p = pr.baris.filter(function (q) { return q.kode === y.kode; })[0];
      if (p && p.stok !== null) ubah_(pr.t, p._baris, { stok: p.stok - y.qty });
    });
    return ringkasPesanan_(o, s);
  });
}

function maskHp_(hp) { var h = String(hp || ''); return h.length > 4 ? '••••' + h.slice(-4) : h; }
// Isi yang aman ditampilkan ke pembeli (tanpa alamat & nomor HP lengkap).
function ringkasPesanan_(o, s) {
  s = s || setelanToko_();
  var st = String(o.status);
  var item = []; try { item = JSON.parse(o.item || '[]'); } catch (e) { item = []; }
  return {
    kode: String(o.kode), token: String(o.token), status: st, label: LABEL_TOKO[st] || st, nama: String(o.nama), hp: maskHp_(o.hp),
    ringkas: String(o.ringkas || ''), item: item, subtotal: Number(o.subtotal) || 0, biayaKemasan: Number(o.biaya_kemasan) || 0, kemasan: String(o.kemasan || ''), kodeUnik: Number(o.kode_unik) || 0, total: Number(o.total) || 0,
    waktu: waktuStr_(o.waktu), waktuStatus: waktuStr_(o.waktu_status), sudahBukti: !!o.bukti,
    linkKirim: String(o.link_kirim || ''), kurir: String(o.kurir || ''), catatanAdmin: String(o.catatan_admin || ''),
    bisaUnggah: st === ST_TOKO.BAYAR || st === ST_TOKO.VERIF, bisaNilai: (st === ST_TOKO.KIRIM || st === ST_TOKO.SELESAI) && !Number(o.bintang),
    bintang: Number(o.bintang) || 0, bank: s.bank, rekening: s.rekening, atasNama: s.atasNama, poHari: s.poHari, adminWa: s.adminWa,
  };
}

function lacakPesanan(f) {
  var o = cariPesanan_(bacaPesanan_().baris, f);
  if (!o) throw new Error('Pesanan tidak ditemukan. Cek kode pesanan dan 4 digit terakhir HP Anda.');
  return ringkasPesanan_(o);
}

// Foto bukti transfer dari pembeli (sudah diperkecil di browser). Disimpan PRIVAT di Drive owner.
function unggahBukti(f) {
  var dataUrl = String(f.foto || '');
  if (dataUrl.length > 3500000) throw new Error('Foto terlalu besar. Coba foto ulang atau screenshot saja.');
  return kunci_(function () {
    var ps = bacaPesanan_();
    var o = cariPesanan_(ps.baris, { t: f.token });
    if (!o) throw new Error('Pesanan tidak ditemukan.');
    if (o.status !== ST_TOKO.BAYAR && o.status !== ST_TOKO.VERIF) throw new Error('Pesanan ini sudah tidak menunggu bukti transfer.');
    var m = dataUrl.match(/^data:(image\/[a-z+]+);base64,(.+)$/);
    if (!m) throw new Error('Foto tidak terbaca. Pilih foto atau screenshot bukti transfer.');
    var blob = Utilities.newBlob(Utilities.base64Decode(m[2]), m[1], 'bukti-' + o.kode + '.jpg');
    var file = folderToko_().createFile(blob);
    ubah_(ps.t, o._baris, { bukti: file.getId(), bukti_waktu: sekarang_(), status: ST_TOKO.VERIF, waktu_status: sekarang_(), notif: String(o.notif || '').replace(/B/g, '') });
    o.status = ST_TOKO.VERIF; o.bukti = file.getId();
    return ringkasPesanan_(o);
  });
}

function nilaiToko(f) {
  var b = Math.floor(Number(f.bintang) || 0);
  if (b < 1 || b > 5) throw new Error('Pilih 1 sampai 5 bintang.');
  return kunci_(function () {
    var ps = bacaPesanan_();
    var o = cariPesanan_(ps.baris, { t: f.token });
    if (!o) throw new Error('Pesanan tidak ditemukan.');
    if (o.status !== ST_TOKO.KIRIM && o.status !== ST_TOKO.SELESAI) throw new Error('Penilaian bisa diberikan setelah pesanan dikirim.');
    ubah_(ps.t, o._baris, { bintang: b, ulasan: bersih_(f.ulasan, 300) });
    return true;
  });
}

// Semua tindakan admin: PIN owner atau PIN PIC (dikunci kalau salah berulang). Tidak ada PIN yang tersimpan di halaman.
function adminToko(f) {
  cekPinPic_(f.pin);
  var op = String(f.op || '');
  var s = setelanToko_();
  if (op === 'daftar') {
    var ps = bacaPesanan_();
    var urut = ps.baris.slice().sort(function (a, b) { return waktuStr_(b.waktu).localeCompare(waktuStr_(a.waktu)); }).slice(0, 300);
    var hitung = {};
    ps.baris.forEach(function (o) { hitung[o.status] = (hitung[o.status] || 0) + 1; });
    return {
      pesanan: urut.map(function (o) {
        var r = ringkasPesanan_(o, s);
        r.hpLengkap = String(o.hp); r.alamat = String(o.alamat); r.patokan = String(o.patokan); r.catatan = String(o.catatan || '');
        return r;
      }),
      hitung: hitung, produk: produkSemua_().baris, setelan: s,
    };
  }
  if (op === 'bukti') {
    var o1 = cariPesanan_(bacaPesanan_().baris, { t: f.token });
    if (!o1 || !o1.bukti) throw new Error('Belum ada bukti transfer.');
    var blob = DriveApp.getFileById(String(o1.bukti)).getBlob();
    return { dataUrl: 'data:' + blob.getContentType() + ';base64,' + Utilities.base64Encode(blob.getBytes()) };
  }
  if (op === 'produk') {
    return kunci_(function () {
      var pr = produkSemua_();
      var kode = bersih_(f.kode, 30).toUpperCase().replace(/[^A-Z0-9-]/g, '');
      if (!kode) throw new Error('Kode produk kosong.');
      var ada = pr.baris.filter(function (p) { return p.kode === kode; })[0];
      var nilai = {};
      ['kategori', 'nama', 'deskripsi', 'satuan', 'foto'].forEach(function (k) { if (f[k] !== undefined) nilai[k] = bersih_(f[k], k === 'deskripsi' ? 500 : 120); });
      if (f.harga !== undefined) nilai.harga = Math.max(0, Math.round(Number(f.harga) || 0));
      if (f.stok !== undefined) nilai.stok = String(f.stok).trim() === '' ? '' : Math.max(0, Math.round(Number(f.stok) || 0));
      if (f.aktif !== undefined) nilai.aktif = f.aktif ? 'ya' : 'tidak';
      if (f.urut !== undefined) nilai.urut = Math.round(Number(f.urut) || 99);
      if (ada) ubah_(pr.t, ada._baris, nilai);
      else { nilai.kode = kode; nilai.aktif = nilai.aktif || 'ya'; tulisBaris_(pr.t, nilai); }
      return { ok: true };
    });
  }
  if (op === 'atur') {
    var kunci = String(f.kunci || '');
    if (KUNCI_ATUR_TOKO.indexOf(kunci) < 0) throw new Error('Pengaturan tidak dikenal.');
    aturSimpan_(kunci, bersih_(f.nilai, 300));
    return { ok: true };
  }
  // Perubahan status pesanan.
  return kunci_(function () {
    var ps = bacaPesanan_();
    var o = cariPesanan_(ps.baris, { t: f.token });
    if (!o) throw new Error('Pesanan tidak ditemukan.');
    var st = String(o.status), ubahan = { waktu_status: sekarang_() }, catat = bersih_(f.catatan, 300);
    if (op === 'verifikasi') {
      if (st !== ST_TOKO.VERIF && st !== ST_TOKO.BAYAR) throw new Error('Pesanan ini tidak menunggu verifikasi.');
      ubahan.status = ST_TOKO.PO; ubahan.catatan_admin = '';
    } else if (op === 'tolak') {
      if (st !== ST_TOKO.VERIF) throw new Error('Tidak ada bukti yang bisa ditolak.');
      ubahan.status = ST_TOKO.BAYAR; ubahan.catatan_admin = catat || 'Bukti transfer belum sesuai. Mohon unggah ulang.';
    } else if (op === 'kirim') {
      if (st !== ST_TOKO.PO) throw new Error('Pesanan baru bisa dikirim setelah transfer diverifikasi.');
      var link = bersih_(f.link, 400);
      if (link && !/^https?:\/\//i.test(link)) throw new Error('Link pantau harus diawali https://');
      ubahan.status = ST_TOKO.KIRIM; ubahan.link_kirim = link; ubahan.kurir = bersih_(f.kurir, 40) || 'Kurir instan'; ubahan.catatan_admin = catat;
    } else if (op === 'selesai') {
      if (st !== ST_TOKO.KIRIM && st !== ST_TOKO.PO) throw new Error('Pesanan belum dikirim.');
      ubahan.status = ST_TOKO.SELESAI;
    } else if (op === 'batal') {
      if (st === ST_TOKO.SELESAI || st === ST_TOKO.BATAL) throw new Error('Pesanan ini sudah ' + st.toLowerCase() + '.');
      ubahan.status = ST_TOKO.BATAL; ubahan.catatan_admin = catat;
      var pr = produkSemua_();
      var item = []; try { item = JSON.parse(o.item || '[]'); } catch (e) { item = []; }
      item.forEach(function (y) {
        var p = pr.baris.filter(function (q) { return q.kode === y.kode; })[0];
        if (p && p.stok !== null) ubah_(pr.t, p._baris, { stok: p.stok + Number(y.qty) });
      });
    } else if (op === 'catatan') {
      delete ubahan.waktu_status; ubahan.catatan_admin = catat;
    } else throw new Error('Tindakan tidak dikenal.');
    ubah_(ps.t, o._baris, ubahan);
    Object.keys(ubahan).forEach(function (k) { o[k] = ubahan[k]; });
    return ringkasPesanan_(o, s);
  });
}

function aturSimpan_(kunci, nilai) {
  var sh = ss_().getSheetByName('Pengaturan');
  if (!sh) throw new Error('Tab Pengaturan tidak ada.');
  var n = Math.max(0, sh.getLastRow() - 1);
  var baris = 0;
  if (n) {
    var v = sh.getRange(2, 1, n, 1).getValues();
    for (var i = 0; i < v.length; i++) if (String(v[i][0]).trim() === kunci) { baris = i + 2; break; }
  }
  if (baris) sh.getRange(baris, 2).setValue(nilai);
  else sh.appendRow([kunci, nilai, 'Toko online']);
  CacheService.getScriptCache().remove('atur:' + kunci);
}

// ---------------------------------------------------------------- laporan tim (nama atau anonim)
// Halaman ?p=lapor&e=KODE (QR di setiap grup tim): karyawan melaporkan masalah / temuan (oyster pecah, bahan basi, alat rusak, dll.)
// dengan DUA pilihan: pakai nama (kolom Pelapor terisi) atau TANPA NAMA (kolom Pelapor kosong, tidak ada identitas lain yang dicatat).
var KOLOM_LAPOR = [
  ['id', 'ID'], ['waktu', 'Waktu'], ['kode_event', 'Kode Event'], ['bagian', 'Bagian'], ['kategori', 'Kategori'], ['detail', 'Detail'],
  ['foto', 'Foto (ID file)'], ['status', 'Status'], ['diteruskan', 'Diteruskan ke PIC & Owner'], ['pelapor', 'Pelapor (kosong = anonim)'],
];
var KATEGORI_LAPOR = [
  'Oyster pecah / rusak', 'Bahan kurang / basi / busuk', 'Alat rusak / hilang', 'Kebersihan / keamanan makanan',
  'Sikap / kerja sama tim', 'Pelanggan / komplain di booth', 'Lainnya',
];
var BAGIAN_LAPOR = ['Kasir', 'Pemanggang', 'Getok', 'Plating', 'Gudang', 'Umum / tidak tahu'];

// Nama anggota tim event (saran isian untuk pelapor yang memilih memakai nama).
function namaTim_(kode) {
  var sh = ss_().getSheetByName('Tim Event');
  if (!sh || sh.getLastRow() < 2) return [];
  var v = sh.getRange(1, 1, sh.getLastRow(), sh.getLastColumn()).getValues();
  var i = function (label) { return v[0].indexOf(label); };
  var hasil = [];
  v.slice(1).forEach(function (r) {
    var nama = String(r[i('Nama')] || '').trim(), st = String(r[i('Status')] || '');
    if (nama && String(r[i('Kode Event')]) === kode && st !== 'BATAL' && st !== 'BERHENTI' && hasil.indexOf(nama) < 0) hasil.push(nama);
  });
  return hasil;
}

function kirimLaporanTim(f) {
  var kategori = KATEGORI_LAPOR.indexOf(f.kategori) >= 0 ? f.kategori : 'Lainnya';
  var bagian = BAGIAN_LAPOR.indexOf(f.bagian) >= 0 ? f.bagian : 'Umum / tidak tahu';
  var detail = String(f.detail || '').trim().slice(0, 1500);
  var foto = String(f.foto || '');
  if (detail.length < 5 && !foto) throw new Error('Mohon tulis detail laporannya atau lampirkan foto.');
  if (foto.length > 3500000) throw new Error('Foto terlalu besar. Coba foto ulang.');
  var kode = String(f.kode || '').replace(/[^A-Za-z0-9-]/g, '').slice(0, 30);
  // Batas per event (bukan per orang, supaya tetap anonim): 40 laporan per jam.
  var c = CacheService.getScriptCache(), kunci = 'lapor:' + kode, n = Number(c.get(kunci) || 0) + 1;
  if (n > 40) throw new Error('Terlalu banyak laporan dalam satu jam. Coba lagi nanti.');
  c.put(kunci, String(n), 3600);
  // Anonim: nama dari browser diabaikan sama sekali. Pakai nama: wajib diisi.
  var pelapor = '';
  if (f.denganNama) {
    pelapor = String(f.nama || '').replace(/\s+/g, ' ').trim().slice(0, 60);
    if (pelapor.length < 2) throw new Error('Mohon isi namamu, atau pilih "Tanpa nama".');
  }
  var id = 'A' + Utilities.formatDate(new Date(), 'Asia/Jakarta', 'yyMMddHHmmss') + Math.floor(Math.random() * 90 + 10);
  var idFoto = foto ? simpanFoto_(foto, 'lapor-' + id).id : '';
  tulisBaris_(tab_('Laporan Tim', KOLOM_LAPOR), {
    id: id, waktu: sekarang_(), kode_event: kode, bagian: bagian, kategori: kategori, detail: detail, foto: idFoto, status: 'BARU', diteruskan: '', pelapor: pelapor,
  });
  return true;
}

// ---------------------------------------------------------------- web

function doGet(e) {
  var p = (e && e.parameter && e.parameter.p) || 'komplain';
  var html;
  if (p === 'api') {
    // Status pesanan JSON untuk halaman pelanggan di luar Apps Script (GitHub Pages, supaya HP bisa bergetar).
    var hasil = statusPesanan(String(e.parameter.t || '').replace(/[^a-z0-9]/gi, ''));
    return ContentService.createTextOutput(JSON.stringify(hasil)).setMimeType(ContentService.MimeType.JSON);
  }
  if (p === 'jadwal') {
    return ContentService.createTextOutput(JSON.stringify(jadwalPublik_())).setMimeType(ContentService.MimeType.JSON);
  }
  if (p === 'toko') return jsonToko_(function () { return tokoPublik(); });
  if (p === 'lacak') return jsonToko_(function () { return lacakPesanan({ t: e.parameter.t, k: e.parameter.k, h: e.parameter.h }); });
  if (p === 'nilai') {
    var jawab;
    try { nilaiPesanan(String(e.parameter.t || '').replace(/[^a-z0-9]/gi, ''), e.parameter.b, e.parameter.u); jawab = { ok: true }; }
    catch (err) { jawab = { ok: false, pesan: err.message }; }
    return ContentService.createTextOutput(JSON.stringify(jawab)).setMimeType(ContentService.MimeType.JSON);
  }
  if (p === 'kasir') html = HTML_KASIR.replace('__K__', String(e.parameter.k || '').replace(/[^0-9A-Za-z]/g, '')).replace('__E__', String(e.parameter.e || '').replace(/[^A-Za-z0-9-]/g, ''));
  else if (p === 'pesanan') html = HTML_PESANAN.replace('__TOKEN__', String(e.parameter.t || '').replace(/[^a-z0-9]/gi, ''));
  else if (p === 'lapor') html = HTML_LAPOR.replace('__KODE__', String((e && e.parameter && e.parameter.e) || '').replace(/[^A-Za-z0-9-]/g, ''))
    .replace('__KATEGORI__', JSON.stringify(KATEGORI_LAPOR)).replace('__BAGIAN__', JSON.stringify(BAGIAN_LAPOR))
    .replace('__NAMA__', JSON.stringify(namaTim_(String((e && e.parameter && e.parameter.e) || '').replace(/[^A-Za-z0-9-]/g, ''))));
  else html = HTML_KOMPLAIN.replace('__KODE__', String((e && e.parameter && e.parameter.e) || '').replace(/[^A-Za-z0-9-]/g, ''))
    .replace('__KATEGORI__', JSON.stringify(KATEGORI_KOMPLAIN));
  return HtmlService.createHtmlOutput((GAYA + html).replace(/__ASET__/g, ASET))
    .setTitle('Cheesy Pen Shells')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1, maximum-scale=1');
}

// Hasil JSON untuk website toko: {ok:true, data} atau {ok:false, pesan}.
function jsonToko_(fn) {
  var jawab;
  try { jawab = { ok: true, data: fn() }; } catch (err) { jawab = { ok: false, pesan: String(err && err.message ? err.message : err) }; }
  return ContentService.createTextOutput(JSON.stringify(jawab)).setMimeType(ContentService.MimeType.JSON);
}

// Tulis dari website toko (fetch POST, isi JSON sebagai teks biasa supaya tanpa preflight CORS).
function doPost(e) {
  var f = {};
  try { f = JSON.parse((e && e.postData && e.postData.contents) || '{}'); } catch (err) { f = {}; }
  var aksi = String(f.aksi || '');
  return jsonToko_(function () {
    if (aksi === 'pesan') return buatPesananToko(f);
    if (aksi === 'bukti') return unggahBukti(f);
    if (aksi === 'lacak') return lacakPesanan(f);
    if (aksi === 'nilai') return nilaiToko(f);
    if (aksi === 'admin') return adminToko(f);
    throw new Error('Permintaan tidak dikenal.');
  });
}

// Dijalankan sekali saat pemasangan (dari editor atau API): simpan ID sheet & PIN, buat tab & folder.
function pasang(spreadsheetId, pin) {
  var p = PropertiesService.getScriptProperties();
  if (spreadsheetId) p.setProperty('SPREADSHEET_ID', spreadsheetId);
  if (pin) p.setProperty('KASIR_PIN', String(pin));
  tab_('Antrian', KOLOM_ANTRIAN);
  tab_('Komplain', KOLOM_KOMPLAIN);
  folder_();
  return 'ok';
}

// ---------------------------------------------------------------- tampilan

// ==== TAMPILAN (dibuat otomatis oleh scripts/bangun-apps-script.mjs dari apps-script/klien/, jangan diedit di sini) ====
var ASET = "https://raw.githubusercontent.com/cheesypenshells/Claud/claude/cheesy-pen-shells-management-nq92xx/docs/img/";
var GAYA =
  "<link rel=\"stylesheet\" href=\"https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@700;800&family=Caveat:wght@700&family=Nunito:wght@400;700;800&display=swap\">\n" +
  "<style>\n" +
  ":root{--navy:#22348C;--navy-tua:#16226A;--kuning:#F6B800;--kuning-muda:#FFF1BF;--kertas:#F7F6F1;--putih:#FFFFFF;--teks:#1A2050;--redup:#5F6690;--garis:#DCDDEA;--hijau:#0B8043;--merah:#D93025;--abu:#8A8FA8; --judul:\"Barlow Condensed\",\"Arial Narrow\",Impact,sans-serif;--isi:\"Nunito\",system-ui,-apple-system,\"Segoe UI\",Roboto,sans-serif;--skrip:\"Caveat\",\"Comic Sans MS\",cursive;--kuas:url(\"data:image/svg+xml,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27 viewBox=%270 0 400 60%27 preserveAspectRatio=%27none%27%3E%3Cpath fill=%27%23F6B800%27 d=%27M8 16C62 5 140 11 212 6 C282 2 350 9 394 12 L386 21 L398 29 L384 40 C330 52 252 47 182 54 C120 59 62 52 10 49 L19 39 L2 31 L15 23Z%27/%3E%3Cpath fill=%27%23F6B800%27 opacity=%27.55%27 d=%27M30 8 L120 4 L118 7 L32 11Z M250 52 L360 48 L358 51 L252 55Z%27/%3E%3C/svg%3E\")}\n" +
  "*{box-sizing:border-box}\n" +
  "html{-webkit-text-size-adjust:100%}\n" +
  "body{margin:0;font-family:var(--isi);font-size:16px;line-height:1.5;color:var(--teks);background:var(--kertas) url(\"data:image/svg+xml,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27 width=%27260%27 height=%27150%27%3E%3Cg fill=%27%2322348C%27 fill-opacity=%27.075%27 font-family=%27Arial,sans-serif%27 font-weight=%27900%27 font-size=%2712%27 transform=%27rotate%28-8 130 75%29%27%3E%3Ctext x=%270%27 y=%2720%27%3ECHEESY PEN SHELLS %C2%B7 oyster bakar %C2%B7%3C/text%3E%3Ctext x=%27-60%27 y=%2752%27%3Echeesy pen shells %C2%B7 CHEESY PEN SHELLS%3C/text%3E%3Ctext x=%2710%27 y=%2784%27%3Eoyster %C2%B7 CHEESY PEN SHELLS %C2%B7 bakar%3C/text%3E%3Ctext x=%27-40%27 y=%27116%27%3ECHEESY PEN SHELLS %C2%B7 cheesy pen shells%3C/text%3E%3Ctext x=%270%27 y=%27148%27%3Ebakar %C2%B7 CHEESY PEN SHELLS %C2%B7 oyster %C2%B7%3C/text%3E%3C/g%3E%3C/svg%3E\") repeat}\n" +
  "a{color:var(--navy);font-weight:700}\n" +
  "header,.kepala{background:var(--navy);color:var(--putih);padding:10px max(16px,env(safe-area-inset-right,0px)) 14px max(16px,env(safe-area-inset-left,0px));display:flex;align-items:center;gap:12px;position:relative;font-weight:800}\n" +
  "header::after,.kepala::after{content:\"\";position:absolute;left:0;right:0;bottom:-7px;height:12px;background:var(--kuas) center/100% 100% no-repeat}\n" +
  "header img,.kepala img{width:52px;height:52px;object-fit:contain;flex:none}\n" +
  ".merek{display:flex;flex-direction:column;line-height:1.05;min-width:0}\n" +
  ".merek b{font-family:var(--judul);font-weight:800;font-size:24px;letter-spacing:.04em}\n" +
  ".merek small{font-family:var(--skrip);font-size:19px;color:var(--kuning);font-weight:700}\n" +
  "header .kanan{margin-left:auto;font-family:var(--judul);font-size:20px;color:var(--kuning)}\n" +
  "main{padding:22px max(16px,env(safe-area-inset-right,0px)) 28px max(16px,env(safe-area-inset-left,0px));max-width:1100px;margin:0 auto}\n" +
  ".kartu{background:var(--putih);border-radius:18px;padding:18px;margin-bottom:16px;border:2px solid var(--garis);box-shadow:0 3px 0 var(--garis)}\n" +
  "h2,h3{font-family:var(--judul);font-weight:800;letter-spacing:.02em;text-transform:uppercase;color:var(--navy);margin:0 0 10px}\n" +
  "h3{font-size:22px}\n" +
  ".judul{font-size:26px;line-height:1.1;margin:0 0 12px}\n" +
  ".judul span{display:inline-block;padding:4px 18px 6px;background:var(--kuas) center/100% 100% no-repeat}\n" +
  ".skrip{font-family:var(--skrip);font-size:24px;color:var(--navy);margin:-6px 0 10px;font-weight:700}\n" +
  "button,.tombol{border:0;border-radius:14px;padding:15px 16px;font:800 17px var(--isi);cursor:pointer;background:var(--navy);color:var(--putih);width:100%;box-shadow:0 4px 0 var(--navy-tua);display:block}\n" +
  "button:active,.tombol:active{transform:translateY(2px);box-shadow:0 2px 0 var(--navy-tua)}\n" +
  "button:focus-visible,.tombol:focus-within,a:focus-visible,input:focus-visible,textarea:focus-visible,select:focus-visible{outline:3px solid var(--kuning);outline-offset:2px}\n" +
  "button.kecil{padding:10px 12px;font-size:14px;width:auto;box-shadow:0 3px 0 rgba(0,0,0,.18)}\n" +
  "button.hijau{background:var(--hijau)}button.biru{background:var(--navy)}button.abu{background:var(--abu)}button.merah{background:var(--merah)}\n" +
  "button.kuning,.tombol.kuning{background:var(--kuning);color:var(--navy-tua);box-shadow:0 4px 0 #C99700}\n" +
  "input,select,textarea{width:100%;padding:13px;border:2px solid var(--garis);border-radius:12px;font:16px var(--isi);color:var(--teks);background:var(--putih)}\n" +
  "label{font-weight:800;display:block;margin:12px 0 6px}\n" +
  ".nomor{font-family:var(--judul);font-size:96px;font-weight:800;color:var(--navy);text-align:center;line-height:.95}\n" +
  ".redup{color:var(--redup);font-size:14px}\n" +
  ".lencana{display:inline-block;padding:6px 14px;border-radius:999px;font-weight:800;color:var(--putih);font-size:15px}\n" +
  ".MENUNGGU{background:var(--abu)}.DIBAKAR{background:#E8710A}.SIAP{background:var(--hijau)}.DIAMBIL{background:var(--navy)}.BATAL{background:var(--merah)}\n" +
  "img.foto{width:100%;border-radius:14px;display:block;background:#E9E9F2}\n" +
  ".kolom{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px}@media(max-width:800px){.kolom{grid-template-columns:1fr}}\n" +
  ".kolom h3{display:inline-block;padding:2px 16px 4px;background:var(--kuas) center/100% 100% no-repeat}\n" +
  ".pesanan{background:var(--putih);border-radius:14px;padding:12px;margin-bottom:10px;border:2px solid var(--garis);border-left:8px solid var(--abu)}.pesanan.DIBAKAR{border-left-color:#E8710A}.pesanan.SIAP{border-left-color:var(--hijau)}\n" +
  ".pesanan .no{font-family:var(--judul);font-size:36px;font-weight:800;color:var(--navy);line-height:1}.pesanan img{width:86px;height:86px;object-fit:cover;border-radius:10px;float:right;margin-left:8px}\n" +
  ".aksi{display:flex;gap:6px;flex-wrap:wrap;margin-top:10px;clear:both}\n" +
  ".modal{position:fixed;inset:0;background:rgba(22,34,106,.7);display:flex;align-items:center;justify-content:center;padding:16px;z-index:9}\n" +
  ".modal .kartu{max-width:440px;width:100%;max-height:92vh;overflow:auto}\n" +
  ".pilihan label{font-weight:600;display:flex;gap:10px;align-items:center;background:var(--putih);border:2px solid var(--garis);border-radius:12px;padding:12px;margin:6px 0}\n" +
  ".pilihan label:has(input:checked){border-color:var(--navy);background:var(--kuning-muda)}\n" +
  ".pilihan input{width:auto;accent-color:var(--navy)}\n" +
  "/* tiket antrian pelanggan */ .tiket{background:var(--putih);border-radius:22px;padding:18px 18px 16px;margin-bottom:16px;text-align:center;border:3px solid var(--navy);box-shadow:0 6px 0 var(--navy);position:relative}\n" +
  ".tiket::before,.tiket::after{content:\"\";position:absolute;top:56%;width:22px;height:22px;border-radius:50%;background:var(--kertas);border:3px solid var(--navy)}\n" +
  ".tiket::before{left:-13px;border-left-color:transparent;border-bottom-color:transparent;transform:rotate(45deg)}.tiket::after{right:-13px;border-right-color:transparent;border-top-color:transparent;transform:rotate(45deg)}\n" +
  ".uap{display:flex;justify-content:center;color:var(--navy);margin-bottom:-4px}.uap svg{width:84px;height:36px}\n" +
  ".tiket .label{font-family:var(--skrip);font-size:24px;font-weight:700;color:var(--redup)}\n" +
  ".tiket .nomor{font-size:120px}\n" +
  ".langkah{list-style:none;display:flex;gap:6px;padding:0;margin:16px 0 14px;counter-reset:l}\n" +
  ".langkah li{flex:1;display:flex;flex-direction:column;align-items:center;gap:4px;font-size:13px;font-weight:700;color:var(--abu);position:relative}\n" +
  ".langkah li span{width:44px;height:44px;border-radius:50%;display:grid;place-items:center;font-size:21px;background:#EEEFF5;border:2px dashed var(--garis)}\n" +
  ".langkah li.lewat span{background:var(--kuning-muda);border:2px solid var(--kuning)}.langkah li.lewat{color:var(--navy)}\n" +
  ".langkah li.kini span{background:var(--kuning);border:2px solid var(--navy);animation:denyut 1.6s ease-in-out infinite}.langkah li.kini{color:var(--navy)}\n" +
  "@keyframes denyut{50%{transform:scale(1.1)}}\n" +
  ".info{display:grid;grid-template-columns:1fr 1fr;border-top:2px dashed var(--garis);margin-top:4px}\n" +
  ".info div{padding:10px 4px 2px;display:flex;flex-direction:column}.info div+div{border-left:2px dashed var(--garis)}\n" +
  ".info small{color:var(--redup);font-weight:700}.info b{font-family:var(--judul);font-size:34px;color:var(--navy);line-height:1.1}\n" +
  ".lokasi{margin-top:8px;color:var(--redup);font-size:14px;font-weight:700}\n" +
  ".menu-pesanan{white-space:pre-line;font-size:19px;font-weight:800;color:var(--navy)}\n" +
  "details{margin-top:12px}summary{cursor:pointer;font-weight:800;color:var(--navy)}details img{margin-top:10px}\n" +
  ".ajak{background:var(--kuning);border-radius:18px;padding:14px;margin-bottom:16px;box-shadow:0 4px 0 #C99700;text-align:center}\n" +
  ".ajak button{background:var(--navy)}.ajak p{margin:10px 0 0;font-weight:700;color:var(--navy-tua);font-size:14px}\n" +
  ".ajak.aktif{background:var(--kuning-muda);box-shadow:none;border:2px solid var(--kuning)}\n" +
  ".geser{display:flex;gap:12px;overflow-x:auto;scroll-snap-type:x mandatory;padding:4px 2px 12px;margin:0 -2px}\n" +
  ".geser figure{flex:0 0 74%;max-width:300px;margin:0;scroll-snap-align:start;background:var(--putih);border-radius:16px;overflow:hidden;border:2px solid var(--garis)}\n" +
  ".geser img{width:100%;aspect-ratio:1/1.1;object-fit:cover;display:block}\n" +
  ".geser figcaption{padding:8px 12px;font-weight:800;color:var(--navy);display:flex;justify-content:space-between;gap:8px}\n" +
  ".geser figcaption em{font-style:normal;background:var(--kuning);border-radius:999px;padding:0 10px;color:var(--navy-tua)}\n" +
  ".poster{width:100%;border-radius:18px;display:block;margin-top:6px;border:3px solid var(--navy)}\n" +
  ".kaki{text-align:center;padding:18px 0 4px;display:flex;flex-direction:column;gap:6px;font-size:14px;color:var(--redup)}\n" +
  ".kaki .tagar{font-family:var(--skrip);font-size:22px;color:var(--navy);font-weight:700}\n" +
  ".siap-besar{position:fixed;inset:0;background:var(--kuning);color:var(--navy-tua);display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:24px;z-index:10;gap:6px}\n" +
  ".siap-besar .judul-siap{font-family:var(--judul);font-weight:800;font-size:40px;line-height:1;text-transform:uppercase}\n" +
  ".siap-besar .nomor{font-size:150px;color:var(--navy)}.siap-besar .uap svg{width:120px;height:52px}\n" +
  ".siap-besar p{font-weight:800;font-size:19px;margin:0}.siap-besar small{opacity:.75;font-weight:700}\n" +
  "@media (prefers-reduced-motion:reduce){.langkah li.kini span{animation:none}}.ig{display:flex;align-items:center;gap:14px;background:var(--navy);color:var(--putih);border-radius:18px;padding:16px;margin-bottom:16px;text-decoration:none;box-shadow:0 4px 0 var(--navy-tua)}\n" +
  ".ig svg{width:46px;height:46px;flex:none;color:var(--kuning)}\n" +
  ".ig span{display:flex;flex-direction:column;line-height:1.25;min-width:0}\n" +
  ".ig small{font-weight:700;opacity:.85}\n" +
  ".ig b{font-family:var(--judul);font-size:26px;letter-spacing:.02em}\n" +
  ".ig em{margin-left:auto;flex:none;font-style:normal;background:var(--kuning);color:var(--navy-tua);border-radius:999px;padding:8px 14px;font-weight:800;font-size:14px}\n" +
  ".ig:active{transform:translateY(2px)}.cara{list-style:none;padding:0;margin:14px 0 0;display:grid;gap:10px;counter-reset:c}\n" +
  ".cara li{counter-increment:c;display:grid;grid-template-columns:36px minmax(0,1fr);gap:10px;align-items:start}\n" +
  ".cara li::before{content:counter(c);width:36px;height:36px;border-radius:50%;background:var(--kuning);color:var(--navy-tua);font:800 20px var(--judul);display:grid;place-items:center}\n" +
  ".cara b{color:var(--navy)}\n" +
  ".tepok .poster{border-width:2px}\n" +
  "\n" +
  "/* ---- sesi kasir ---- */\n" +
  ".sesi{margin-top:14px;border-radius:16px;padding:14px;border:2px dashed var(--garis)}\n" +
  ".sesi.buka{border:2px solid var(--hijau);background:#EFF8F2}\n" +
  ".sesi.tutup{background:var(--kuning-muda);border-color:var(--kuning)}\n" +
  ".lampu{display:inline-block;width:10px;height:10px;border-radius:50%;background:var(--hijau);margin-right:6px;box-shadow:0 0 0 0 rgba(11,128,67,.5);animation:lampu 1.6s infinite}\n" +
  "@keyframes lampu{70%{box-shadow:0 0 0 8px rgba(11,128,67,0)}100%{box-shadow:0 0 0 0 rgba(11,128,67,0)}}\n" +
  ".ringkas{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin:12px 0}\n" +
  ".ringkas div{background:var(--kuning-muda);border-radius:14px;padding:10px;text-align:center}\n" +
  ".ringkas b{display:block;font-family:var(--judul);font-size:34px;color:var(--navy);line-height:1}\n" +
  ".ringkas small{font-weight:700;color:var(--redup)}\n" +
  "/* ---- penilaian bintang ---- */\n" +
  ".nilai{text-align:center}\n" +
  ".baris-bintang{display:flex;justify-content:center;gap:6px;margin:8px 0 2px}\n" +
  ".bintang{width:52px;height:52px;padding:0;border-radius:50%;font-size:34px;line-height:1;background:#EEEFF5;color:#C9CBDB;box-shadow:none}\n" +
  ".bintang.nyala{background:var(--kuning-muda);color:var(--kuning)}\n" +
  ".label-bintang{font-weight:800;color:var(--navy);margin:4px 0 8px}\n" +
  ".bintang-teks{color:var(--kuning);font-size:22px;letter-spacing:2px}\n" +
  "button:disabled{opacity:.5;cursor:not-allowed}\n" +
  "/* ---- panggung animasi di kiri & kanan nomor ---- */\n" +
  ".panggung{display:grid;grid-template-columns:minmax(0,1fr) auto minmax(0,1fr);align-items:end;gap:4px}\n" +
  ".panggung .sisi{display:flex;justify-content:center;min-width:0}\n" +
  ".adegan{width:100%;max-width:110px;height:auto;overflow:visible}\n" +
  ".adegan.a-laut{overflow:hidden;border-radius:0 0 12px 12px}\n" +
  ".tiket .nomor.panjang{font-size:92px}\n" +
  ".cerita{font-size:14px;font-weight:700;color:var(--redup);margin:6px 0 10px}\n" +
  ".siap-besar .panggung{width:100%;max-width:460px;background:var(--putih);border-radius:22px;padding:10px 8px;box-shadow:0 6px 0 rgba(22,34,106,.18)}\n" +
  ".siap-besar .adegan{max-width:130px}\n" +
  "/* uap di atas nomor: bergoyang seperti asap */\n" +
  ".uap path{animation:uap 2.4s ease-in-out infinite;transform-box:fill-box;transform-origin:50% 100%}\n" +
  ".uap .u2{animation-delay:-.8s}.uap .u3{animation-delay:-1.6s}\n" +
  "@keyframes uap{0%,100%{transform:translateY(0) skewX(0);opacity:1}25%{transform:translateY(-2px) skewX(8deg)}50%{transform:translateY(-4px) skewX(-6deg);opacity:.75}75%{transform:translateY(-2px) skewX(5deg)}}\n" +
  "/* bagian tubuh */\n" +
  ".adegan .kepala,.adegan .lengan-kiri,.adegan .lengan-kanan,.adegan .koki,.adegan g{transform-box:view-box}\n" +
  "/* menunggu: membungkuk terima kasih, perahu & ombak, tiram terbang ke dapur */\n" +
  ".a-terimakasih .koki{transform-origin:40px 104px;animation:bungkuk 2.2s ease-in-out infinite}\n" +
  "@keyframes bungkuk{0%,55%,100%{transform:rotate(0)}20%,40%{transform:rotate(14deg)}}\n" +
  ".a-terimakasih .gelembung{animation:muncul 2.2s ease-in-out infinite}\n" +
  "@keyframes muncul{0%,10%{opacity:0;transform:translateY(4px)}25%,85%{opacity:1;transform:none}100%{opacity:0}}\n" +
  ".a-laut .ombak{animation:ombak 2.4s linear infinite}\n" +
  "@keyframes ombak{to{transform:translateX(40px)}}\n" +
  ".a-laut .perahu{animation:goyang 2.4s ease-in-out infinite;transform-origin:30px 96px}\n" +
  "@keyframes goyang{0%,100%{transform:rotate(-4deg) translateY(0)}50%{transform:rotate(4deg) translateY(2px)}}\n" +
  ".a-laut .tiram-terbang{animation:tiram 4s ease-in-out infinite}\n" +
  "@keyframes tiram{0%{transform:translate(38px,100px) scale(.6);opacity:0}15%{opacity:1}35%{transform:translate(38px,60px) scale(.8)}75%{transform:translate(64px,22px) scale(.7);opacity:1}85%,100%{transform:translate(66px,24px) scale(.3);opacity:0}}\n" +
  ".a-laut .asap-dapur{animation:uap 2s ease-in-out infinite}\n" +
  "/* dibakar: joget keren, keju jatuh, api menari, asap */\n" +
  ".a-joget .penari{transform-origin:40px 106px;animation:joget .8s ease-in-out infinite alternate}\n" +
  "@keyframes joget{0%{transform:rotate(-8deg) translateY(0)}50%{transform:rotate(0) translateY(-4px)}100%{transform:rotate(8deg) translateY(0)}}\n" +
  ".a-joget .lengan-kiri{animation:ayun .4s ease-in-out infinite alternate}\n" +
  "@keyframes ayun{from{transform:rotate(-15deg)}to{transform:rotate(20deg)}}\n" +
  ".a-joget .lengan-kanan{animation:tabur .6s ease-in-out infinite alternate}\n" +
  "@keyframes tabur{from{transform:rotate(0)}to{transform:rotate(-18deg)}}\n" +
  ".a-joget .keju{animation:jatuh 1.2s linear infinite;opacity:0}\n" +
  ".a-joget .k1{animation-delay:.2s}.a-joget .k2{animation-delay:.4s}.a-joget .k3{animation-delay:.6s}.a-joget .k4{animation-delay:.8s}.a-joget .k5{animation-delay:1s}\n" +
  "@keyframes jatuh{0%{transform:translateY(0);opacity:0}10%{opacity:1}100%{transform:translateY(48px);opacity:0}}\n" +
  ".a-joget .not{animation:muncul 1.6s ease-in-out infinite}\n" +
  ".a-panggang .f{transform-origin:50% 100%;transform-box:fill-box;animation:api .5s ease-in-out infinite alternate}\n" +
  ".a-panggang .f2{animation-duration:.4s}.a-panggang .f3{animation-duration:.6s}\n" +
  "@keyframes api{from{transform:scaleY(.8) skewX(-4deg)}to{transform:scaleY(1.12) skewX(4deg)}}\n" +
  ".a-panggang .asap-panggang path{animation:uap 2s ease-in-out infinite}\n" +
  "/* siap: koki memeluk makanan, cemas; anjing mengejar */\n" +
  ".a-jaga .penjaga{animation:waspada 1.8s ease-in-out infinite;transform-origin:40px 110px}\n" +
  "@keyframes waspada{0%,100%{transform:translate(0,8px) rotate(0)}30%{transform:translate(-3px,8px) rotate(-5deg)}60%{transform:translate(2px,8px) rotate(4deg)}}\n" +
  ".a-jaga .keringat{animation:keringat 1.2s ease-in infinite}\n" +
  "@keyframes keringat{0%{transform:translateY(0);opacity:1}100%{transform:translateY(8px);opacity:0}}\n" +
  ".a-jaga .pikir{animation:muncul 3s ease-in-out infinite}\n" +
  ".a-anjing .anjing{animation:lompat .35s ease-in-out infinite alternate}\n" +
  ".a-anjing .a2{animation-delay:.12s}.a-anjing .a3{animation-delay:.24s}\n" +
  "@keyframes lompat{from{translate:0 0}to{translate:0 -4px}}\n" +
  ".a-anjing .lari{animation:kejar 1.6s ease-in-out infinite alternate}\n" +
  "@keyframes kejar{from{transform:translateX(6px)}to{transform:translateX(-8px)}}\n" +
  ".a-anjing .ka{animation:langkah .2s linear infinite alternate}.a-anjing .kb{animation:langkah .2s linear infinite alternate-reverse}\n" +
  "@keyframes langkah{from{transform:translateX(-1.5px)}to{transform:translateX(1.5px)}}\n" +
  ".a-anjing .ekor{animation:ayun .15s linear infinite alternate;transform-box:fill-box;transform-origin:0 100%}\n" +
  ".a-anjing .guk{animation:muncul 1s ease-in-out infinite}\n" +
  ".a-anjing .debu circle{animation:debu 1s ease-out infinite}\n" +
  "@keyframes debu{from{opacity:.9;transform:translateX(0)}to{opacity:0;transform:translateX(10px)}}\n" +
  ".a-hati text{animation:naik 2.4s ease-in infinite;opacity:0}\n" +
  ".a-hati .h2{animation-delay:.8s}.a-hati .h3{animation-delay:1.6s}\n" +
  "@keyframes naik{0%{transform:translateY(0);opacity:0}20%{opacity:1}100%{transform:translateY(-70px);opacity:0}}\n" +
  "@media (prefers-reduced-motion:reduce){.adegan *,.uap path,.lampu{animation:none!important}}\n" +
  "\n" +
  "/* ---- gerak ala kartun klasik: memantul, mengempis-memanjang, kepala mendongak saat gembira ---- */\n" +
  ".adegan{filter:drop-shadow(0 3px 2px rgba(22,34,106,.28))}\n" +
  ".adegan .tubuh,.adegan .bayangan,.adegan .kaki-kiri,.adegan .kaki-kanan{transform-box:view-box}\n" +
  ".adegan .tubuh{transform-origin:40px 107px;animation:napas 1.1s ease-in-out infinite}\n" +
  ".adegan .bayangan{transform-origin:40px 107px;animation:bayang-napas 1.1s ease-in-out infinite}\n" +
  "@keyframes napas{0%,100%{transform:scale(1,1)}50%{transform:scale(1.03,.97)}}\n" +
  "@keyframes bayang-napas{0%,100%{transform:scale(1)}50%{transform:scale(1.06)}}\n" +
  ".a-laut .bayangan{display:none}\n" +
  "/* menunggu: membungkuk \"makasih\" lalu melompat kecil kegirangan */\n" +
  ".a-terimakasih .koki{animation:none}\n" +
  ".a-terimakasih .tubuh{animation:makasih 2.2s cubic-bezier(.4,0,.2,1) infinite}\n" +
  "@keyframes makasih{0%{transform:scale(1,1)}12%{transform:scale(1.06,.92)}24%,40%{transform:rotate(16deg) scale(1,1)}52%{transform:scale(1.08,.9)}64%{transform:translateY(-10px) scale(.94,1.07)}76%{transform:translateY(0) scale(1.08,.92)}88%,100%{transform:scale(1,1)}}\n" +
  ".a-terimakasih .bayangan{animation:bayang-makasih 2.2s cubic-bezier(.4,0,.2,1) infinite}\n" +
  "@keyframes bayang-makasih{0%,52%,76%,100%{transform:scale(1);opacity:.22}64%{transform:scale(.6);opacity:.12}}\n" +
  ".a-terimakasih .kaki-kiri{animation:none}\n" +
  "/* dibakar: joget gembira — melompat, kepala mendongak, kaki menendang bergantian */\n" +
  ".a-joget .penari{animation:none}\n" +
  ".a-joget .tubuh{animation:joget-lompat .62s cubic-bezier(.45,0,.55,1) infinite}\n" +
  "@keyframes joget-lompat{0%,100%{transform:translateY(0) scale(1.07,.93) rotate(0)}30%{transform:translateY(-11px) scale(.94,1.07) rotate(-5deg)}50%{transform:translateY(-12px) scale(.96,1.05) rotate(0)}70%{transform:translateY(-6px) scale(.97,1.03) rotate(5deg)}}\n" +
  ".a-joget .bayangan{animation:bayang-lompat .62s cubic-bezier(.45,0,.55,1) infinite}\n" +
  "@keyframes bayang-lompat{0%,100%{transform:scale(1.1);opacity:.25}50%{transform:scale(.55);opacity:.1}}\n" +
  ".a-joget .kepala{transform-origin:40px 44px;animation:mendongak .62s ease-in-out infinite}\n" +
  "@keyframes mendongak{0%,100%{transform:rotate(0)}40%{transform:rotate(-14deg)}75%{transform:rotate(8deg)}}\n" +
  ".a-joget .kaki-kiri{animation:tendang-kiri .31s ease-in-out infinite alternate}\n" +
  ".a-joget .kaki-kanan{animation:tendang-kanan .31s ease-in-out infinite alternate}\n" +
  "@keyframes tendang-kiri{from{transform:rotate(0)}to{transform:rotate(28deg)}}\n" +
  "@keyframes tendang-kanan{from{transform:rotate(-28deg)}to{transform:rotate(0)}}\n" +
  ".a-joget .lengan-kiri{animation:ayun .31s ease-in-out infinite alternate}\n" +
  "/* siap: koki cemas memeluk makanan, melompat kecil sambil menoleh kiri-kanan */\n" +
  ".a-jaga .penjaga{animation:none}\n" +
  ".a-jaga .tubuh{animation:cemas 1.4s ease-in-out infinite}\n" +
  "@keyframes cemas{0%,100%{transform:translateX(0) scale(1,1)}15%{transform:translateX(-4px) scale(1.05,.95)}30%{transform:translate(-4px,-6px) scale(.96,1.05)}45%{transform:translateX(-4px) scale(1.04,.96)}60%{transform:translateX(4px) scale(1,1)}75%{transform:translate(4px,-5px) scale(.96,1.05)}90%{transform:translateX(4px) scale(1.04,.96)}}\n" +
  ".a-jaga .bayangan{animation:bayang-cemas 1.4s ease-in-out infinite}\n" +
  "@keyframes bayang-cemas{0%,100%,15%,45%,60%,90%{transform:scale(1)}30%,75%{transform:scale(.7)}}\n" +
  ".a-jaga .kepala{transform-origin:40px 44px;animation:menoleh 1.4s ease-in-out infinite}\n" +
  "@keyframes menoleh{0%,100%{transform:rotate(0)}20%,40%{transform:rotate(-10deg)}65%,85%{transform:rotate(10deg)}}\n" +
  ".a-jaga .kaki-kiri{animation:tendang-kiri .35s ease-in-out infinite alternate}\n" +
  ".a-jaga .kaki-kanan{animation:tendang-kanan .35s ease-in-out infinite alternate}\n" +
  "/* anjing: lari memantul dengan badan mengempis-memanjang */\n" +
  ".a-anjing .anjing{animation:none}\n" +
  ".a-anjing .anjing{transform-box:fill-box;transform-origin:50% 100%}\n" +
  ".a-anjing .anjing{animation:galop .36s ease-in-out infinite}\n" +
  "@keyframes galop{0%,100%{translate:0 0;scale:1.05 .93}50%{translate:0 -5px;scale:.95 1.06}}\n" +
  ".a-anjing .a2{animation-delay:-.12s}.a-anjing .a3{animation-delay:-.24s}\n" +
  "/* selamat makan: lompat-lompat gembira */\n" +
  "@media (prefers-reduced-motion:reduce){.adegan .tubuh,.adegan .bayangan,.adegan .kepala,.adegan .kaki-kiri,.adegan .kaki-kanan,.a-anjing .anjing{animation:none!important}}\n" +
  "\n" +
  "/* ---- panggung bercerita: lapis belakang | angka | lapis depan ---- */\n" +
  ".panggung2{position:relative;width:100%;max-width:460px;margin:2px auto 0;aspect-ratio:320/150}\n" +
  ".panggung2 .lapis{position:absolute;inset:0;width:100%;height:100%;overflow:hidden;filter:drop-shadow(0 3px 2px rgba(22,34,106,.25))}\n" +
  ".panggung2 .belakang{z-index:0}.panggung2 .depan{z-index:2;pointer-events:none}\n" +
  ".panggung2 .nomor{position:absolute;inset:0;z-index:1;display:flex;align-items:center;justify-content:center;font-size:min(118px,30vw);line-height:1;padding-bottom:7%;text-shadow:0 4px 0 rgba(22,34,106,.15)}\n" +
  ".panggung2 .nomor.panjang{font-size:min(92px,23vw)}\n" +
  ".panggung2 g{transform-box:view-box}\n" +
  ".panggung2 .tubuh{transform-origin:40px 107px;animation:napas 1.1s ease-in-out infinite}\n" +
  ".panggung2 .bayangan{transform-origin:40px 107px}\n" +
  ".panggung2 .laut{animation:ombak 2.4s linear infinite}\n" +
  ".panggung2 .f{transform-origin:50% 100%;transform-box:fill-box;animation:api .45s ease-in-out infinite alternate}\n" +
  ".panggung2 .f2{animation-duration:.35s}.panggung2 .f3{animation-duration:.55s}\n" +
  ".seru{display:inline-block;margin:6px auto 0;background:var(--merah);color:#fff;font-weight:800;border-radius:999px;padding:6px 14px;animation:seru .8s ease-in-out infinite alternate}\n" +
  "@keyframes seru{from{transform:scale(1) rotate(-1.5deg)}to{transform:scale(1.07) rotate(1.5deg)}}\n" +
  ".siap-besar .papan{width:100%;max-width:480px;background:var(--putih);border-radius:22px;padding:6px;box-shadow:0 6px 0 rgba(22,34,106,.18)}\n" +
  ".siap-besar .panggung2 .nomor{color:var(--navy)}\n" +
  "/* menunggu */\n" +
  ".m-bungkuk .tubuh{animation:bow 1.2s ease-in-out infinite}\n" +
  "@keyframes bow{0%,100%{transform:rotate(0)}35%,70%{transform:rotate(20deg) scale(1.03,.97)}}\n" +
  ".m-lari .kaki-kiri,.s-lari .kaki-kiri,.b-bawa .kaki-kiri{animation:tendang-kiri .16s linear infinite alternate}\n" +
  ".m-lari .kaki-kanan,.s-lari .kaki-kanan,.b-bawa .kaki-kanan{animation:tendang-kanan .16s linear infinite alternate}\n" +
  ".m-lari .tubuh,.s-lari .tubuh,.b-bawa .tubuh{animation:lari-mantul .32s ease-in-out infinite}\n" +
  "@keyframes lari-mantul{0%,100%{transform:translateY(0) scale(1.05,.95)}50%{transform:translateY(-6px) scale(.96,1.05)}}\n" +
  ".m-ambil .tubuh{animation:membungkuk 1.4s ease-in-out infinite}\n" +
  "@keyframes membungkuk{0%,100%{transform:rotate(18deg)}50%{transform:rotate(32deg)}}\n" +
  ".bintang-pusing{transform-origin:0 -94px;animation:putar 1s linear infinite}\n" +
  "@keyframes putar{to{transform:rotate(360deg)}}\n" +
  ".m-bangga .tubuh{animation:bangga .9s ease-in-out infinite}\n" +
  "@keyframes bangga{0%,100%{transform:scale(1,1)}50%{transform:translateY(-3px) scale(.98,1.03)}}\n" +
  "/* dibakar */\n" +
  ".b-bumbu .botol{transform-origin:52px 66px;animation:kocok .18s ease-in-out infinite alternate}\n" +
  "@keyframes kocok{from{transform:rotate(-30deg)}to{transform:rotate(30deg)}}\n" +
  ".b-keju .parut{transform-origin:52px 60px;animation:kocok .22s ease-in-out infinite alternate}\n" +
  ".putar-gaya{transform-origin:0 0;animation:gaya-putar 1.4s ease-in-out infinite}\n" +
  "@keyframes gaya-putar{0%,100%{transform:scaleX(1)}45%,55%{transform:scaleX(-1)}}\n" +
  ".b-bumbu .tubuh,.b-keju .tubuh,.b-torch .tubuh{animation:joget-lompat .62s cubic-bezier(.45,0,.55,1) infinite}\n" +
  ".b-torch .kepala,.b-bumbu .kepala{transform-origin:40px 44px;animation:mendongak .62s ease-in-out infinite}\n" +
  ".b-torch .kaki-kiri{animation:tendang-kiri .31s ease-in-out infinite alternate}.b-torch .kaki-kanan{animation:tendang-kanan .31s ease-in-out infinite alternate}\n" +
  ".butir{animation:jatuh-butir .9s linear infinite}\n" +
  ".butir.j1{animation-delay:.22s}.butir.j2{animation-delay:.45s}.butir.j3{animation-delay:.67s}\n" +
  "@keyframes jatuh-butir{0%{transform:translateY(0);opacity:0}15%{opacity:1}100%{transform:translateY(22px);opacity:0}}\n" +
  ".torch-putar{transform-origin:0 0;animation:torch-dansa 1.2s ease-in-out infinite}\n" +
  "@keyframes torch-dansa{0%{transform:rotate(0) translateY(0)}25%{transform:rotate(90deg) translateY(-3px)}50%{transform:rotate(180deg)}75%{transform:rotate(270deg) translateY(3px)}100%{transform:rotate(360deg)}}\n" +
  ".api-torch{transform-origin:50% 100%;transform-box:fill-box;animation:api .12s linear infinite alternate}\n" +
  ".not-musik{animation:muncul 1.4s ease-in-out infinite}\n" +
  "/* siap */\n" +
  ".s-buka .tubuh{animation:bangga .8s ease-in-out infinite}\n" +
  ".anjing-lari>g{transform-origin:14px 21px;animation:galop2 .3s ease-in-out infinite}\n" +
  "@keyframes galop2{0%,100%{transform:translate(-14px,-21px) scale(1.05,.93)}50%{transform:translate(-14px,-26px) scale(.95,1.06)}}\n" +
  ".anjing-lari .ka{animation:langkah .15s linear infinite alternate}.anjing-lari .kb{animation:langkah .15s linear infinite alternate-reverse}\n" +
  ".anjing-lari .ekor{transform-box:fill-box;transform-origin:0 100%;animation:ayun .12s linear infinite alternate}\n" +
  "/* diambil */\n" +
  ".lompat-senang .tubuh{animation:joget-lompat .62s cubic-bezier(.45,0,.55,1) infinite}\n" +
  ".hati-naik text{animation:naik 2.4s ease-in infinite;opacity:0}\n" +
  ".hati-naik text:nth-child(2){animation-delay:.8s}.hati-naik text:nth-child(3){animation-delay:1.6s}\n" +
  "@media (prefers-reduced-motion:reduce){.panggung2 *{animation:none!important}.panggung2 .pose{opacity:0}.panggung2 .pose:first-child{opacity:1}}\n" +
  "</style>";
var HTML_KASIR =
  "<header><img src=\"__ASET__logo-putih.png\" alt=\"Cheesy Pen Shells\"><div class=\"merek\"><b>KASIR ANTRIAN</b><small>Cheesy Pen Shells</small></div><span id=\"ev\" class=\"kanan\"></span></header>\n" +
  "<main>\n" +
  "<div id=\"masuk\" class=\"kartu\"><label for=\"pin\">Masukkan PIN</label><p class=\"redup\" style=\"margin:2px 0 6px\">PIN staf = mode kasir · PIN owner = mode owner</p><input id=\"pin\" type=\"password\" inputmode=\"numeric\"><br><br><button onclick=\"masuk()\">Masuk</button><p id=\"salah\" style=\"color:var(--merah)\"></p></div>\n" +
  "<div id=\"isi\" style=\"display:none\">\n" +
  "<div class=\"kartu\">\n" +
  "<label for=\"event\">Event</label><select id=\"event\" onchange=\"gantiEvent()\"></select>\n" +
  "<div id=\"sesiBox\"></div>\n" +
  "<p id=\"proses\" class=\"redup\"></p><p id=\"sinkron\" class=\"redup\" style=\"margin:0\"></p>\n" +
  "<span id=\"tombolOwner\"></span>\n" +
  "</div>\n" +
  "<div class=\"kolom\"><div><h3>⏳ Menunggu</h3><div id=\"k-MENUNGGU\"></div></div><div><h3>🔥 Dibakar</h3><div id=\"k-DIBAKAR\"></div></div><div><h3>✅ Siap / dipanggil</h3><div id=\"k-SIAP\"></div></div></div>\n" +
  "</div>\n" +
  "</main>\n" +
  "<div id=\"modal\"></div><input id=\"fotoBakar\" type=\"file\" accept=\"image/*\" capture=\"environment\" style=\"display:none\"><input id=\"fotoTrf\" type=\"file\" accept=\"image/*\" style=\"display:none\">\n" +
  "<script src=\"https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.js\"></script>\n" +
  "<script>\n" +
  "var KUNCI = \"__K__\", EVLINK = \"__E__\";\n" +
  "// Penyimpanan browser bisa ditolak (mode samaran, dsb.): halaman tetap jalan tanpa mengingat PIN/event.\n" +
  "function ambil(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }\n" +
  "function simpan(k, v) { try { localStorage.setItem(k, v); } catch (e) { } }\n" +
  "function hapus(k) { try { localStorage.removeItem(k); } catch (e) { } }\n" +
  "// PIN hanya dari link kasir dari bot (&k=...), TIDAK diingat di perangkat: perangkat yang membuka link tanpa PIN selalu diminta mengetik PIN.\n" +
  "hapus(\"cps_pin\");\n" +
  "var PIN = KUNCI || \"\";\n" +
  "var PERAN = \"kasir\", PIN_OWNER = \"\";\n" +
  "var data = [], sesi = null, saranKasir = {}, tandaSesi = \"\", events = [];\n" +
  "if (EVLINK) simpan(\"cps_ev\", EVLINK);\n" +
  "\n" +
  "function el(i) { return document.getElementById(i); }\n" +
  "function aman(s) { return String(s || \"\").replace(/[&<>\"]/g, function (c) { return { \"&\": \"&amp;\", \"<\": \"&lt;\", \">\": \"&gt;\", \"\\\"\": \"&quot;\" }[c]; }); }\n" +
  "function jamDari(waktu) { return String(waktu || \"\").slice(11, 16); }\n" +
  "function rp(n) { return \"Rp \" + String(Math.round(Number(n) || 0)).replace(/\\B(?=(\\d{3})+(?!\\d))/g, \".\"); }\n" +
  "function pesan(t) { el(\"proses\").textContent = t; if (t) setTimeout(function () { if (el(\"proses\").textContent === t) el(\"proses\").textContent = \"\"; }, 7000); }\n" +
  "\n" +
  "function kecilkan(file, cb) {\n" +
  "  var r = new FileReader();\n" +
  "  r.onload = function () {\n" +
  "    var g = new Image();\n" +
  "    g.onload = function () {\n" +
  "      var m = 1280, s = Math.min(1, m / Math.max(g.width, g.height));\n" +
  "      var c = document.createElement(\"canvas\"); c.width = g.width * s; c.height = g.height * s;\n" +
  "      c.getContext(\"2d\").drawImage(g, 0, 0, c.width, c.height);\n" +
  "      cb(c.toDataURL(\"image/jpeg\", 0.72));\n" +
  "    };\n" +
  "    g.src = r.result;\n" +
  "  };\n" +
  "  r.readAsDataURL(file);\n" +
  "}\n" +
  "\n" +
  "function masuk() {\n" +
  "  var p = el(\"pin\").value || PIN;\n" +
  "  google.script.run.withSuccessHandler(function (r) {\n" +
  "    PIN = p; PERAN = r.peran || \"kasir\";\n" +
  "    // PIN owner TIDAK disimpan di perangkat: harus diketik lagi tiap kali halaman dibuka. PIN kasir (staf) boleh diingat.\n" +
  "    if (PERAN === \"owner\") { PIN_OWNER = p; }\n" +
  "    gambarOwner();\n" +
  "    el(\"masuk\").style.display = \"none\"; el(\"isi\").style.display = \"\";\n" +
  "    events = r.events;\n" +
  "    r.events.forEach(function (e) { saranKasir[e.kode] = e.kasir || \"\"; });\n" +
  "    var s = el(\"event\");\n" +
  "    s.innerHTML = r.events.map(function (e) { return \"<option value=\\\"\" + e.kode + \"\\\">\" + e.kode + \" – \" + e.kota + \"</option>\"; }).join(\"\");\n" +
  "    var ingat = EVLINK || ambil(\"cps_ev\"); if (ingat) s.value = ingat;\n" +
  "    // Event yang diingat HP sudah tidak ada (selesai): pilih event pertama supaya pilihan tidak kosong.\n" +
  "    if (!s.value && s.options.length) s.selectedIndex = 0;\n" +
  "    muat(); setInterval(muat, 4000);\n" +
  "  }).withFailureHandler(function (e) { el(\"salah\").textContent = e.message; hapus(\"cps_pin\"); }).kasirMasuk(p);\n" +
  "}\n" +
  "function kode() { var k = el(\"event\").value; simpan(\"cps_ev\", k); el(\"ev\").textContent = k + (PERAN === \"owner\" ? \" 👑\" : \"\"); return k; }\n" +
  "// ---- mode owner: ditentukan dari PIN yang diketik di layar login (tidak ada tombol \"masuk owner\" di dalam halaman kasir) ----\n" +
  "function gambarOwner() {\n" +
  "  var t = el(\"tombolOwner\"); if (!t) return;\n" +
  "  t.innerHTML = PERAN === \"owner\"\n" +
  "    ? \"<button class=\\\"kecil abu\\\" style=\\\"margin-top:10px\\\" onclick=\\\"riwayat()\\\">📊 Riwayat omzet</button> <button class=\\\"kecil abu\\\" style=\\\"margin-top:10px\\\" onclick=\\\"riwayatTrx()\\\">📜 Riwayat transaksi</button> <button class=\\\"kecil merah\\\" style=\\\"margin-top:10px\\\" onclick=\\\"keluarOwner()\\\">🚪 Keluar (kunci lagi)</button>\"\n" +
  "    : \"\";\n" +
  "  el(\"ev\").textContent = (el(\"event\") && el(\"event\").value ? el(\"event\").value : \"\") + (PERAN === \"owner\" ? \" 👑\" : \"\");\n" +
  "}\n" +
  "function keluarOwner() {\n" +
  "  // Kembali ke layar login (PIN owner tidak tersimpan di mana pun).\n" +
  "  PIN = \"\"; PIN_OWNER = \"\"; PERAN = \"kasir\"; location.href = location.href.replace(/([?&])k=[^&]*&?/, \"$1\").replace(/[?&]$/, \"\");\n" +
  "}\n" +
  "function gantiEvent() { tandaSesi = \"\"; muat(); }\n" +
  "function muat() { google.script.run.withSuccessHandler(tampil).daftarAntrian(PIN, kode()); }\n" +
  "\n" +
  "// ---- sesi kasir: mulai / ganti kasir / tutup ----\n" +
  "function gambarSesi() {\n" +
  "  var tanda = sesi ? sesi.id + \"|\" + sesi.kasir : \"tutup|\" + kode();\n" +
  "  if (tanda !== tandaSesi) {\n" +
  "    tandaSesi = tanda;\n" +
  "    el(\"sesiBox\").innerHTML = sesi\n" +
  "      ? \"<div class=\\\"sesi buka\\\"><div><span class=lampu></span><b>Kasir buka</b> sejak \" + jamDari(sesi.dibuka) + \" · kasir <b>\" + aman(sesi.kasir) + \"</b></div>\" +\n" +
  "        \"<div class=redup id=statSesi></div><div id=omzetSesi style=\\\"margin-top:4px\\\"></div>\" +\n" +
  "        \"<label class=\\\"tombol kuning\\\" style=\\\"text-align:center;margin-top:12px\\\">📷 Pesanan baru – foto struk<input id=struk type=file accept=\\\"image/*\\\" capture=environment style=\\\"display:none\\\" onchange=\\\"pesananBaru(this)\\\"></label>\" +\n" +
  "        \"<div class=aksi><button class=\\\"kecil abu\\\" onclick=\\\"gantiKasirUI()\\\">👤 Ganti kasir</button><button class=\\\"kecil merah\\\" onclick=\\\"tutupKasirUI()\\\">⏹ Tutup kasir</button></div></div>\"\n" +
  "      : \"<div class=\\\"sesi tutup\\\"><b>Kasir belum dibuka</b><p class=redup style=\\\"margin:4px 0 0\\\">Tekan <b>Mulai kasir</b> sebelum melayani pelanggan pertama. Nomor antrian mulai dari 1 setiap kali kasir dibuka, jadi tidak bercampur dengan hari sebelumnya.</p>\" +\n" +
  "        \"<label for=namaKasir>Nama kasir</label><input id=namaKasir value=\\\"\" + aman(saranKasir[kode()] || \"\") + \"\\\" placeholder=\\\"Contoh: Tiara\\\">\" +\n" +
  "        \"<button class=kuning style=\\\"margin-top:12px\\\" onclick=\\\"mulaiKasir()\\\">▶ Mulai kasir</button></div>\";\n" +
  "  }\n" +
  "  if (sesi && el(\"statSesi\")) {\n" +
  "    var n = function (st) { return data.filter(function (o) { return o.status === st; }).length; };\n" +
  "    el(\"statSesi\").textContent = sesi.jumlah + \" struk dilayani · \" + n(\"MENUNGGU\") + \" menunggu · \" + n(\"DIBAKAR\") + \" dibakar · \" + n(\"SIAP\") + \" dipanggil\";\n" +
  "    el(\"omzetSesi\").innerHTML = \"💰 Omzet sesi ini: <b>\" + rp(sesi.omzet) + \"</b>\" + (sesi.tanpaTotal ? \" <span class=redup>(\" + sesi.tanpaTotal + \" struk belum ada total)</span>\" : \"\");\n" +
  "  }\n" +
  "}\n" +
  "function mulaiKasir() {\n" +
  "  var nama = el(\"namaKasir\").value.trim();\n" +
  "  if (!nama) { pesan(\"Isi nama kasir dulu.\"); return; }\n" +
  "  pesan(\"Membuka kasir...\");\n" +
  "  google.script.run.withSuccessHandler(function () { pesan(\"\"); muat(); }).withFailureHandler(function (e) { pesan(\"⚠️ \" + e.message); }).mulaiKasir(PIN, kode(), nama);\n" +
  "}\n" +
  "function gantiKasirUI() {\n" +
  "  el(\"modal\").innerHTML = \"<div class=modal onclick=\\\"if(event.target===this)tutup()\\\"><div class=kartu><h3>Ganti kasir</h3><p class=redup>Pesanan berikutnya tercatat atas nama kasir baru (untuk penilaian bintang).</p><label for=kasirBaru>Nama kasir baru</label><input id=kasirBaru><br><br><button class=kuning onclick=\\\"gantiKasir()\\\">Simpan</button><br><button class=abu onclick=\\\"tutup()\\\">Batal</button></div></div>\";\n" +
  "  el(\"kasirBaru\").focus();\n" +
  "}\n" +
  "function gantiKasir() {\n" +
  "  var nama = el(\"kasirBaru\").value.trim(); if (!nama) return;\n" +
  "  google.script.run.withSuccessHandler(function () { tutup(); muat(); }).withFailureHandler(function (e) { tutup(); pesan(\"⚠️ \" + e.message); }).gantiKasir(PIN, kode(), nama);\n" +
  "}\n" +
  "function tutupKasirUI() {\n" +
  "  var belum = data.length;\n" +
  "  el(\"modal\").innerHTML = \"<div class=modal onclick=\\\"if(event.target===this)tutup()\\\"><div class=kartu><h3>Tutup kasir?</h3>\" +\n" +
  "    (belum ? \"<p>⚠️ Masih ada <b>\" + belum + \" pesanan</b> yang belum diambil. Pesanan itu tetap tampil dan bisa diselesaikan setelah kasir ditutup.</p>\" : \"<p>Semua pesanan sudah selesai.</p>\") +\n" +
  "    \"<p class=redup>Ringkasan sesi ini ditampilkan dan dikirim ke WhatsApp owner.</p><button class=merah onclick=\\\"tutupKasir()\\\">⏹ Ya, tutup kasir</button><br><button class=abu onclick=\\\"tutup()\\\">Batal</button></div></div>\";\n" +
  "}\n" +
  "function tutupKasir() {\n" +
  "  el(\"modal\").innerHTML = \"<div class=modal><div class=kartu><p>Menutup kasir & menghitung ringkasan...</p></div></div>\";\n" +
  "  google.script.run.withSuccessHandler(function (r) { tampilRingkasan(r); muat(); }).withFailureHandler(function (e) { tutup(); pesan(\"⚠️ \" + e.message); muat(); }).tutupKasir(PIN, kode());\n" +
  "}\n" +
  "function tampilRingkasan(r) {\n" +
  "  var bintang = r.jumlah_rating ? \"⭐ \" + String(r.rating_rata).replace(\".\", \",\") + \" dari \" + r.jumlah_rating + \" penilaian\" : \"Belum ada penilaian bintang\";\n" +
  "  el(\"modal\").innerHTML = \"<div class=modal onclick=\\\"if(event.target===this)tutup()\\\"><div class=kartu><h2 class=judul><span>Kasir ditutup</span></h2>\" +\n" +
  "    \"<p class=redup>\" + aman(r.kode_event) + \" · \" + jamDari(r.dibuka) + \"–\" + jamDari(r.ditutup) + \" · kasir \" + aman(r.kasir) + \"</p>\" +\n" +
  "    \"<p style=\\\"font-size:1.3em;margin:6px 0\\\">💰 Omzet dari struk: <b>\" + rp(r.omzet) + \"</b>\" + (r.tanpa_total ? \"<br><span class=redup style=\\\"font-size:.7em\\\">\" + r.tanpa_total + \" struk belum ada totalnya (belum terhitung)</span>\" : \"\") + \"</p>\" +\n" +
  "    \"<div class=ringkas><div><b>\" + r.jumlah_struk + \"</b><small>struk dilayani</small></div><div><b>\" + r.diambil + \"</b><small>sudah diambil</small></div><div><b>\" + r.batal + \"</b><small>batal</small></div><div><b>\" + (r.rata_tunggu_menit || \"–\") + \"</b><small>menit rata-rata tunggu</small></div></div>\" +\n" +
  "    \"<p><b>\" + bintang + \"</b>\" + (r.rating_kasir ? \"<br><span class=redup>\" + aman(r.rating_kasir) + \"</span>\" : \"\") + \"</p>\" +\n" +
  "    (r.belum ? \"<p>⚠️ \" + r.belum + \" pesanan belum diambil saat ditutup.</p>\" : \"\") +\n" +
  "    (r.ulasan_buruk ? \"<p class=redup>Ulasan bintang rendah:<br>\" + aman(r.ulasan_buruk).replace(/\\n/g, \"<br>\") + \"</p>\" : \"\") +\n" +
  "    \"<button onclick=\\\"tutup()\\\">Selesai</button></div></div>\";\n" +
  "}\n" +
  "\n" +
  "// ---- daftar pesanan ----\n" +
  "function tampil(d) {\n" +
  "  data = d.pesanan || []; sesi = d.sesi || null;\n" +
  "  var j = new Date();\n" +
  "  el(\"sinkron\").textContent = \"🔄 Tersinkron \" + (\"0\" + j.getHours()).slice(-2) + \":\" + (\"0\" + j.getMinutes()).slice(-2) + \":\" + (\"0\" + j.getSeconds()).slice(-2) + \" · boleh dibuka di beberapa HP sekaligus\";\n" +
  "  gambarSesi();\n" +
  "  [\"MENUNGGU\", \"DIBAKAR\", \"SIAP\"].forEach(function (st) {\n" +
  "    el(\"k-\" + st).innerHTML = data.filter(function (o) { return o.status === st; }).map(kartu).join(\"\") || \"<p class=redup>–</p>\";\n" +
  "  });\n" +
  "}\n" +
  "function kartu(o) {\n" +
  "  var a = \"\";\n" +
  "  if (o.status === \"MENUNGGU\") a = \"<button class=\\\"kecil\\\" onclick=\\\"bakar('\" + o.id + \"')\\\">📷 Foto & mulai bakar</button><button class=\\\"kecil abu\\\" onclick=\\\"status('\" + o.id + \"','DIBAKAR')\\\">Bakar tanpa foto</button>\";\n" +
  "  if (o.status === \"DIBAKAR\") a = \"<button class=\\\"kecil hijau\\\" onclick=\\\"status('\" + o.id + \"','SIAP')\\\">🔔 Panggil</button>\";\n" +
  "  if (o.status === \"SIAP\") a = \"<button class=\\\"kecil biru\\\" onclick=\\\"status('\" + o.id + \"','SIAP')\\\">🔔 Panggil ulang (\" + o.panggilKe + \"x)</button><button class=\\\"kecil hijau\\\" onclick=\\\"status('\" + o.id + \"','DIAMBIL')\\\">✓ Sudah diambil</button>\";\n" +
  "  return \"<div class=\\\"pesanan \" + o.status + \"\\\"><img src=\\\"\" + (o.fotoBakar || o.fotoStruk) + \"\\\" onclick=\\\"lihat('\" + o.id + \"')\\\" alt=\\\"\\\"><div class=no>#\" + o.nomor + (sesi && o.sesiId && o.sesiId !== sesi.id ? \" <small class=redup>(sesi lama)</small>\" : \"\") + \"</div><div class=redup>\" + o.dibuat + \"</div><div style=\\\"white-space:pre-line\\\">\" + (aman(o.menu) || \"<i class=redup>menu: lihat struk</i>\") + \"</div><div>\" + (o.total ? \"💰 \" + rp(o.total) + (o.sumberTotal === \"trf\" ? \" <small class=redup>(bukti trf)</small>\" : \"\") : \"<i class=redup>💰 total belum terbaca</i>\") + \"</div><div class=aksi>\" + a + \"<button class=\\\"kecil abu\\\" onclick=\\\"lihat('\" + o.id + \"')\\\">QR / detail</button></div></div>\";\n" +
  "}\n" +
  "function cari(id) { return data.filter(function (o) { return o.id === id; })[0]; }\n" +
  "function pesananBaru(inp) {\n" +
  "  var f = inp.files[0]; inp.value = \"\"; if (!f) return;\n" +
  "  el(\"proses\").textContent = \"Menyimpan struk & membuat nomor antrian...\";\n" +
  "  kecilkan(f, function (u) {\n" +
  "    google.script.run.withSuccessHandler(function (o) { el(\"proses\").textContent = \"\"; data.push(o); lihat(o.id, o); muat(); })\n" +
  "      .withFailureHandler(function (e) { pesan(\"Gagal: \" + e.message); muat(); }).buatPesanan(PIN, kode(), u);\n" +
  "  });\n" +
  "}\n" +
  "function lihat(id, o) {\n" +
  "  o = o || cari(id); if (!o) return;\n" +
  "  el(\"modal\").innerHTML = \"<div class=modal onclick=\\\"if(event.target===this)tutup()\\\"><div class=kartu><div class=redup style=\\\"text-align:center\\\">Nomor antrian</div><div class=nomor>#\" + o.nomor + \"</div><p style=\\\"text-align:center\\\">Minta pelanggan <b>scan QR ini</b> untuk melihat pesanannya:</p><div id=qr style=\\\"display:flex;justify-content:center;margin:10px 0\\\"></div><label for=menuEdit>Menu (dari struk, bisa diperbaiki)</label><textarea id=menuEdit rows=4>\" + aman(o.menu) + \"</textarea><br><br><button class=\\\"kecil hijau\\\" onclick=\\\"simpanMenu('\" + o.id + \"')\\\">Simpan menu</button> <br><br><label for=totalEdit>Total belanja (Rp) – dari struk / bukti trf, bisa diperbaiki</label><input id=totalEdit inputmode=numeric value=\\\"\" + (o.total || \"\") + \"\\\" placeholder=\\\"contoh: 125000\\\"><br><br><button class=\\\"kecil hijau\\\" onclick=\\\"simpanTotal('\" + o.id + \"')\\\">Simpan total</button> <button class=\\\"kecil biru\\\" onclick=\\\"buktiTrf('\" + o.id + \"')\\\">📷 Bukti trf</button>\" + (o.fotoTrf ? \" <a href=\\\"\" + o.fotoTrf + \"\\\" target=_blank>lihat bukti trf</a>\" : \"\") + \"<br><br> <button class=\\\"kecil merah\\\" onclick=\\\"batalkan('\" + o.id + \"',\" + o.nomor + \")\\\">🔒 Batalkan (PIC)</button><br><br><img class=foto src=\\\"\" + o.fotoStruk + \"\\\" alt=\\\"Struk\\\">\" + (o.fotoBakar ? \"<br><img class=foto src=\\\"\" + o.fotoBakar + \"\\\" alt=\\\"Foto dibakar\\\">\" : \"\") + \"<br><button onclick=\\\"tutup()\\\">Tutup</button></div></div>\";\n" +
  "  var q = qrcode(0, \"L\"); q.addData(o.link); q.make();\n" +
  "  el(\"qr\").innerHTML = q.createSvgTag({ cellSize: 5, margin: 4, scalable: true }).replace(\"<svg \", \"<svg style=\\\"width:min(86vw,380px);height:auto;background:#fff\\\" \");\n" +
  "}\n" +
  "function tutup() { el(\"modal\").innerHTML = \"\"; }\n" +
  "// ---- riwayat omzet per hari + akumulasi ----\n" +
  "var NAMA_HARI = [\"Min\", \"Sen\", \"Sel\", \"Rab\", \"Kam\", \"Jum\", \"Sab\"], NAMA_BULAN = [\"Jan\", \"Feb\", \"Mar\", \"Apr\", \"Mei\", \"Jun\", \"Jul\", \"Agu\", \"Sep\", \"Okt\", \"Nov\", \"Des\"];\n" +
  "function tglIndo(t) { var d = new Date(t + \"T00:00:00\"); return NAMA_HARI[d.getDay()] + \" \" + Number(t.slice(8, 10)) + \" \" + NAMA_BULAN[Number(t.slice(5, 7)) - 1]; }\n" +
  "function riwayat() {\n" +
  "  el(\"modal\").innerHTML = \"<div class=modal><div class=kartu><p>Menghitung riwayat omzet...</p></div></div>\";\n" +
  "  google.script.run.withSuccessHandler(tampilRiwayat).withFailureHandler(function (e) { tutup(); pesan(\"⚠️ \" + e.message); }).riwayatOmzet(PIN_OWNER, kode());\n" +
  "}\n" +
  "function tampilRiwayat(r) {\n" +
  "  var baris = r.hari.map(function (h) {\n" +
  "    return \"<tr><td><b>\" + tglIndo(h.tanggal) + \"</b>\" + (h.masihBuka ? \" <small class=redup>(berjalan)</small>\" : \"\") + \"<br><small class=redup>\" + h.struk + \" struk\" + (h.sesi > 1 ? \" · \" + h.sesi + \" sesi\" : \"\") + (h.rataTunggu !== null ? \" · tunggu \" + String(h.rataTunggu).replace(\".\", \",\") + \" mnt\" : \"\") + (h.tanpaTotal ? \" · \" + h.tanpaTotal + \" tanpa total\" : \"\") + \"</small>\" +\n" +
  "      (h.laporanTim !== null ? \"<br><small class=redup>laporan tim \" + rp(h.laporanTim) + \"</small>\" : \"\") + \"</td>\" +\n" +
  "      \"<td style=\\\"text-align:right\\\"><b>\" + rp(h.omzet) + \"</b></td><td style=\\\"text-align:right\\\">\" + rp(h.kumulatifOmzet) + \"</td></tr>\";\n" +
  "  }).join(\"\");\n" +
  "  el(\"modal\").innerHTML = \"<div class=modal onclick=\\\"if(event.target===this)tutup()\\\"><div class=kartu><h2 class=judul><span>📊 Riwayat omzet</span></h2><p class=redup>\" + aman(kode()) + \" · dari struk kasir (hasil bacaan struk, bisa diperbaiki di detail pesanan)</p>\" +\n" +
  "    \"<p style=\\\"font-size:1.35em;margin:6px 0\\\">💰 Total: <b>\" + rp(r.total.omzet) + \"</b><br><small class=redup>\" + r.total.hari + \" hari · \" + r.total.struk + \" struk · rata-rata \" + rp(r.total.rataPerHari) + \"/hari\" + (r.total.tanpaTotal ? \" · \" + r.total.tanpaTotal + \" struk belum ada total (belum terhitung)\" : \"\") + \"</small></p>\" +\n" +
  "    \"<table style=\\\"width:100%;border-collapse:collapse\\\"><thead><tr><th style=\\\"text-align:left\\\">Hari</th><th style=\\\"text-align:right\\\">Omzet</th><th style=\\\"text-align:right\\\">Akumulasi</th></tr></thead><tbody>\" + (baris || \"<tr><td colspan=3 class=redup>Belum ada sesi kasir.</td></tr>\") + \"</tbody></table>\" +\n" +
  "    \"<br><button onclick=\\\"tutup()\\\">Tutup</button></div></div>\";\n" +
  "}\n" +
  "// ---- riwayat transaksi: antrian yang sudah selesai, per tanggal (maks. 31 hari); ubah hanya owner ----\n" +
  "var rwTrx = null;\n" +
  "function riwayatTrx(tgl) {\n" +
  "  el(\"modal\").innerHTML = \"<div class=modal><div class=kartu><p>Memuat riwayat transaksi...</p></div></div>\";\n" +
  "  google.script.run.withSuccessHandler(tampilTrx).withFailureHandler(function (e) { tutup(); pesan(\"⚠️ \" + e.message); }).riwayatTransaksi(PIN_OWNER, tgl || \"\");\n" +
  "}\n" +
  "function tampilTrx(r) {\n" +
  "  rwTrx = r;\n" +
  "  var chip = r.tanggalTersedia.map(function (h) {\n" +
  "    return \"<button class=\\\"kecil \" + (h.tanggal === r.tanggal ? \"\" : \"abu\") + \"\\\" style=\\\"margin:2px\\\" onclick=\\\"riwayatTrx('\" + h.tanggal + \"')\\\">\" + tglIndo(h.tanggal) + \"<br><small>\" + h.jumlah + \" struk</small></button>\";\n" +
  "  }).join(\"\");\n" +
  "  var tot = r.transaksi.filter(function (o) { return o.status !== \"BATAL\"; }).reduce(function (m, o) { return m + (o.total || 0); }, 0);\n" +
  "  var baris = r.transaksi.map(function (o, i) {\n" +
  "    var batal = o.status === \"BATAL\";\n" +
  "    return \"<tr\" + (batal ? \" style=\\\"opacity:.5;text-decoration:line-through\\\"\" : \"\") + \"><td><b>#\" + o.nomor + \"</b><br><small class=redup>\" + o.dibuat + (o.diambil ? \"–\" + o.diambil : \"\") + \"</small></td>\" +\n" +
  "      \"<td>\" + aman(o.menu || \"–\") + \"<br><small class=redup>\" + aman(o.kodeEvent) + (o.kasir ? \" · \" + aman(o.kasir.split(\",\").pop().trim()) : \"\") + (o.sumberTotal ? \" · \" + aman(o.sumberTotal) : \"\") + \"</small></td>\" +\n" +
  "      \"<td style=\\\"text-align:right\\\"><b>\" + (o.total ? rp(o.total) : \"–\") + \"</b>\" + (batal ? \"<br><small>batal</small>\" : \"\") + \"</td>\" +\n" +
  "      \"<td><button class=\\\"kecil abu\\\" onclick=\\\"ubahTrx(\" + i + \")\\\">✏️</button></td></tr>\";\n" +
  "  }).join(\"\");\n" +
  "  el(\"modal\").innerHTML = \"<div class=modal onclick=\\\"if(event.target===this)tutup()\\\"><div class=kartu><h2 class=judul><span>📜 Riwayat transaksi</span></h2>\" +\n" +
  "    \"<p class=redup>Antrian yang sudah selesai, \" + tglIndo(r.batas) + \" s/d \" + tglIndo(r.hariIni) + \" (maks. 31 hari). Mengubah data hanya boleh owner (PIN owner).</p>\" +\n" +
  "    \"<div style=\\\"overflow-x:auto;white-space:nowrap;margin:6px 0\\\">\" + (chip || \"<span class=redup>Belum ada transaksi selesai.</span>\") + \"</div>\" +\n" +
  "    \"<p style=\\\"font-size:1.2em;margin:6px 0\\\"><b>\" + tglIndo(r.tanggal) + \"</b> · \" + r.transaksi.filter(function (o) { return o.status !== \"BATAL\"; }).length + \" struk · 💰 <b>\" + rp(tot) + \"</b></p>\" +\n" +
  "    \"<table style=\\\"width:100%;border-collapse:collapse\\\"><tbody>\" + (baris || \"<tr><td class=redup>Tidak ada transaksi pada tanggal ini.</td></tr>\") + \"</tbody></table>\" +\n" +
  "    \"<br><button onclick=\\\"tutup()\\\">Tutup</button></div></div>\";\n" +
  "}\n" +
  "function ubahTrx(i) {\n" +
  "  var o = rwTrx.transaksi[i]; if (!o) return;\n" +
  "  el(\"modal\").innerHTML = \"<div class=modal onclick=\\\"if(event.target===this)tutup()\\\"><div class=kartu><h3>Ubah #\" + o.nomor + \" · \" + tglIndo(o.tanggal) + \"</h3><p class=redup>Mode owner aktif: perubahan tercatat atas PIN owner.</p>\" +\n" +
  "    \"<label for=trxTotal>Total belanja (Rp)</label><input id=trxTotal inputmode=numeric value=\\\"\" + (o.total || \"\") + \"\\\">\" +\n" +
  "    \"<label for=trxMenu>Menu</label><input id=trxMenu value=\\\"\" + aman(o.menu) + \"\\\">\" +\n" +
  "    \"<br><br><button onclick=\\\"simpanTrx(\" + i + \")\\\">💾 Simpan perubahan</button><br>\" +\n" +
  "    (o.status === \"BATAL\" ? \"<button class=abu onclick=\\\"statusTrx(\" + i + \",'DIAMBIL')\\\">↩️ Pulihkan (jadi selesai)</button>\" : \"<button class=merah onclick=\\\"statusTrx(\" + i + \",'BATAL')\\\">🗑 Batalkan transaksi</button>\") +\n" +
  "    \"<br><button class=abu onclick=\\\"tampilTrx(rwTrx)\\\">Kembali</button></div></div>\";\n" +
  "}\n" +
  "function kirimUbahTrx(i, perubahan) {\n" +
  "  var o = rwTrx.transaksi[i];\n" +
  "  google.script.run.withSuccessHandler(function () { riwayatTrx(rwTrx.tanggal); muat(); })\n" +
  "    .withFailureHandler(function (e) { pesan(\"⚠️ \" + e.message); }).ubahRiwayat(PIN, PIN_OWNER, o.id, perubahan);\n" +
  "}\n" +
  "function simpanTrx(i) {\n" +
  "  var o = rwTrx.transaksi[i];\n" +
  "  var perubahan = {};\n" +
  "  var total = el(\"trxTotal\").value.trim(), menu = el(\"trxMenu\").value;\n" +
  "  if (total !== String(o.total || \"\")) perubahan.total = total;\n" +
  "  if (menu !== String(o.menu || \"\")) perubahan.menu = menu;\n" +
  "  if (!Object.keys(perubahan).length) { tampilTrx(rwTrx); return; }\n" +
  "  kirimUbahTrx(i, perubahan);\n" +
  "}\n" +
  "function statusTrx(i, st) { kirimUbahTrx(i, { status: st }); }\n" +
  "function simpanTotal(id) {\n" +
  "  google.script.run.withSuccessHandler(function () { tutup(); muat(); }).withFailureHandler(function (e) { pesan(\"⚠️ \" + e.message); }).ubahTotal(PIN, id, el(\"totalEdit\").value);\n" +
  "}\n" +
  "function buktiTrf(id) {\n" +
  "  var i = el(\"fotoTrf\");\n" +
  "  i.onchange = function () {\n" +
  "    var f = i.files[0]; i.value = \"\"; if (!f) return;\n" +
  "    el(\"proses\").textContent = \"Membaca bukti transfer...\";\n" +
  "    kecilkan(f, function (u) {\n" +
  "      google.script.run.withSuccessHandler(function (r) { tutup(); muat(); pesan(r.nominal ? \"💰 Nominal terbaca: \" + rp(r.nominal) : \"⚠️ Nominal tidak terbaca, isi total manual.\"); })\n" +
  "        .withFailureHandler(function (e) { tutup(); pesan(\"⚠️ \" + e.message); }).buktiTransfer(PIN, id, u);\n" +
  "    });\n" +
  "  };\n" +
  "  i.click();\n" +
  "}\n" +
  "function simpanMenu(id) { google.script.run.withSuccessHandler(function () { tutup(); muat(); }).ubahMenu(PIN, id, el(\"menuEdit\").value); }\n" +
  "function status(id, st, foto, pinPic) {\n" +
  "  google.script.run.withSuccessHandler(function () { tutup(); muat(); })\n" +
  "    .withFailureHandler(function (e) { tutup(); pesan(\"⚠️ \" + e.message); muat(); }).ubahStatus(PIN, id, st, foto || \"\", pinPic || \"\");\n" +
  "}\n" +
  "// Hanya PIC yang boleh membatalkan struk: PIN PIC ditanyakan setiap kali dan tidak disimpan di HP.\n" +
  "function batalkan(id, nomor) {\n" +
  "  var p = prompt(\"Batalkan pesanan #\" + nomor + \"?\\nHanya PIC yang boleh. Masukkan PIN PIC:\");\n" +
  "  if (!p) return;\n" +
  "  status(id, \"BATAL\", \"\", p);\n" +
  "}\n" +
  "function bakar(id) {\n" +
  "  var i = el(\"fotoBakar\");\n" +
  "  i.onchange = function () {\n" +
  "    var f = i.files[0]; i.value = \"\"; if (!f) return;\n" +
  "    el(\"proses\").textContent = \"Menyimpan foto pesanan...\";\n" +
  "    kecilkan(f, function (u) { el(\"proses\").textContent = \"\"; status(id, \"DIBAKAR\", u); });\n" +
  "  };\n" +
  "  i.click();\n" +
  "}\n" +
  "if (PIN) { el(\"pin\").value = PIN; masuk(); }\n" +
  "</script>";
// Halaman pelanggan: dipakai juga untuk GitHub Pages (docs/antrian, lihat scripts/halaman-pelanggan.mjs).
var BADAN_PESANAN =
  "<header class=\"kepala\"><img src=\"__ASET__logo-putih.png\" alt=\"Cheesy Pen Shells\"><div class=\"merek\"><b>CHEESY PEN SHELLS</b><small>oyster bakar favoritmu</small></div></header>\n" +
  "<main><div class=\"ajak\" id=\"bunyi\"><button onclick=\"aktifkan()\">🔔 Ketuk untuk aktifkan bunyi &amp; getar</button><p>Wajib diketuk sekali. Biarkan halaman ini terbuka: saat oyster kamu siap, HP berbunyi dan bergetar.</p></div><div id=\"tiketBox\"><section class=\"tiket\"><div class=\"label\">Nomor antrian kamu</div><p class=\"redup\">Memuat pesanan...</p></section></div>\n" +
  "<div id=\"nilai\"></div>\n" +
  "<div id=\"isi\"></div><section class=\"kartu\"><h2 class=\"judul\"><span>Sambil nunggu</span></h2><p class=\"skrip\">Intip menu andalan kami!</p><div class=\"geser\"><figure><img src=\"__ASET__menu-garlic.jpg\" alt=\"Oyster bakar garlic\" loading=\"lazy\"><figcaption>Garlic <em>15K/pcs</em></figcaption></figure><figure><img src=\"__ASET__menu-mozzarella.jpg\" alt=\"Oyster bakar mozzarella\" loading=\"lazy\"><figcaption>Mozzarella <em>20K/pcs</em></figcaption></figure><figure><img src=\"__ASET__menu-seafood.jpg\" alt=\"Oyster bakar seafood mix\" loading=\"lazy\"><figcaption>Seafood Mix <em>25K/pcs</em></figcaption></figure><figure><img src=\"__ASET__fresh-oyster.jpg\" alt=\"Fresh oyster dengan lemon\" loading=\"lazy\"><figcaption>Fresh Oyster <em>+ lemon</em></figcaption></figure></div></section>\n" +
  "<section class=\"kartu tepok\"><h2 class=\"judul\"><span>Tepok 3x!</span></h2><p class=\"skrip\">Cara seru ala Cheesy Pen Shells</p><img class=\"poster\" src=\"__ASET__tepok-3x.jpg\" alt=\"Poster Tepok 3x, kami besarin apinya\" loading=\"lazy\"><ol class=\"cara\"><li><span><b>Siapkan kamera</b> saat oyster kamu mulai dibakar.</span></li><li><span><b>Tepuk tangan 3 kali</b> di depan booth.</span></li><li><span><b>Apinya kami besarin!</b> Rekam momen apinya membesar.</span></li><li><span><b>Upload &amp; tag @cheesypenshells</b> di sosial media kamu. Kami otomatis follow back!</span></li></ol></section>\n" +
  "<a class=\"ig\" href=\"https://www.instagram.com/cheesypenshells/\" target=\"_blank\" rel=\"noopener\"><svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" aria-hidden=\"true\"><rect x=\"3\" y=\"3\" width=\"18\" height=\"18\" rx=\"5\"/><circle cx=\"12\" cy=\"12\" r=\"4\"/><circle cx=\"17.5\" cy=\"6.5\" r=\"1.2\" fill=\"currentColor\" stroke=\"none\"/></svg><span><small>Follow kami di Instagram</small><b>@cheesypenshells</b></span><em>Buka</em></a><footer class=\"kaki\"><span class=\"tagar\">#cheesypenshellslovers</span><a id=\"komplainLink\" href=\"#\" target=\"_top\">Ada keluhan? Sampaikan di sini</a></footer></main><div id=\"siap\"></div>";
var JS_PESANAN =
  "// Animasi koki Cheesy Pen Shells di kiri & kanan nomor antrian (SVG + CSS, tanpa gambar tambahan).\n" +
  "// Koki: baju koki lengan panjang biru dengan logo Cheesy Pen Shells di saku kiri, celana kuning,\n" +
  "// topi bergaris kuning-biru, kulit putih.\n" +
  "var WARNA = { navy: \"#22348C\", navyTua: \"#16226A\", kuning: \"#F6B800\", kulit: \"#FBE3D3\", pipi: \"#F4A7A0\", putih: \"#FFFFFF\", sepatu: \"#2B2B2B\", laut: \"#5DA9E9\", lautTua: \"#2F6FB2\" };\n" +
  "\n" +
  "// Gradien & kilap untuk efek 3D (dipakai semua adegan; id sama di tiap SVG, isinya identik).\n" +
  "var DEFS = \"<defs>\" +\n" +
  "  \"<radialGradient id='cps-kulit' cx='.35' cy='.3' r='.75'><stop offset='0' stop-color='#FFF4EC'/><stop offset='.6' stop-color='#FBE0CF'/><stop offset='1' stop-color='#E9BFA6'/></radialGradient>\" +\n" +
  "  \"<linearGradient id='cps-baju' x1='0' x2='1'><stop offset='0' stop-color='#3550C2'/><stop offset='.45' stop-color='#22348C'/><stop offset='1' stop-color='#121C58'/></linearGradient>\" +\n" +
  "  \"<linearGradient id='cps-lengan' x1='0' x2='1'><stop offset='0' stop-color='#3A56C8'/><stop offset='1' stop-color='#17246A'/></linearGradient>\" +\n" +
  "  \"<linearGradient id='cps-celana' x1='0' x2='1'><stop offset='0' stop-color='#FFE07A'/><stop offset='.5' stop-color='#F6B800'/><stop offset='1' stop-color='#C98E00'/></linearGradient>\" +\n" +
  "  \"<linearGradient id='cps-kilap' x1='0' y1='0' x2='0' y2='1'><stop offset='0' stop-color='#fff' stop-opacity='.55'/><stop offset='1' stop-color='#fff' stop-opacity='0'/></linearGradient>\" +\n" +
  "  \"<radialGradient id='cps-cangkang' cx='.4' cy='.35' r='.8'><stop offset='0' stop-color='#B8A897'/><stop offset='1' stop-color='#6E5E4F'/></radialGradient>\" +\n" +
  "  \"<radialGradient id='cps-anjing' cx='.35' cy='.3' r='.8'><stop offset='0' stop-color='#C99260'/><stop offset='1' stop-color='#7E5328'/></radialGradient>\" +\n" +
  "  \"<linearGradient id='cps-api' x1='0' y1='1' x2='0' y2='0'><stop offset='0' stop-color='#E2470F'/><stop offset='.6' stop-color='#F6B800'/><stop offset='1' stop-color='#FFE9A0'/></linearGradient>\" +\n" +
  "  \"<linearGradient id='cps-besi' x1='0' y1='0' x2='0' y2='1'><stop offset='0' stop-color='#3A4FB8'/><stop offset='1' stop-color='#121C58'/></linearGradient>\" +\n" +
  "  \"</defs>\";\n" +
  "\n" +
  "// Topi bergaris kuning-biru.\n" +
  "function topiKoki() {\n" +
  "  return \"<g class=topi><rect x=27 y=8 width=26 height=14 rx=7 fill='\" + WARNA.kuning + \"'/>\" +\n" +
  "    \"<rect x=31 y=8 width=4 height=14 fill='\" + WARNA.navy + \"'/><rect x=39 y=8 width=4 height=14 fill='\" + WARNA.navy + \"'/><rect x=47 y=8 width=4 height=14 fill='\" + WARNA.navy + \"'/>\" +\n" +
  "    \"<rect x=27 y=8 width=26 height=7 rx=3.5 fill='url(#cps-kilap)'/>\" +\n" +
  "    \"<rect x=28 y=20 width=24 height=6 rx=2 fill='\" + WARNA.navy + \"'/><rect x=28 y=22 width=24 height=2 fill='\" + WARNA.kuning + \"'/></g>\";\n" +
  "}\n" +
  "// Kepala; gaya: senyum | kacamata | cemas | bungkuk\n" +
  "function kepalaKoki(gaya) {\n" +
  "  var muka = \"<rect x=37 y=41 width=6 height=6 fill='#E2B39A'/><circle cx=40 cy=34 r=10 fill='url(#cps-kulit)'/><ellipse cx=36.5 cy=29.5 rx=3 ry=1.8 fill='#fff' opacity='.5'/>\" +\n" +
  "    \"<circle cx=35 cy=37 r=2 fill='\" + WARNA.pipi + \"' opacity='.7'/><circle cx=45 cy=37 r=2 fill='\" + WARNA.pipi + \"' opacity='.7'/>\";\n" +
  "  if (gaya === \"kacamata\") muka += \"<rect x=32 y=30 width=7 height=4 rx=1.5 fill='#111'/><rect x=41 y=30 width=7 height=4 rx=1.5 fill='#111'/><rect x=38.5 y=31 width=3 height=1 fill='#111'/><path d='M36 39 q4 3 8 0' stroke='#7A3B2E' stroke-width=1.5 fill=none stroke-linecap='round'/>\";\n" +
  "  else if (gaya === \"cemas\") muka += \"<circle cx=36 cy=32 r=1.3 fill='#222'/><circle cx=44 cy=32 r=1.3 fill='#222'/><path d='M33 29 l4 1 M47 29 l-4 1' stroke='#222' stroke-width=1.2 stroke-linecap='round'/><path d='M37 39 q3 -2 6 0' stroke='#7A3B2E' stroke-width=1.5 fill=none stroke-linecap='round'/><path class=keringat d='M51 28 q2 3 0 5 q-2 -2 0 -5z' fill='#7EC8F2'/>\";\n" +
  "  else muka += \"<path d='M34 32 q2 -2 4 0 M42 32 q2 -2 4 0' stroke='#222' stroke-width=1.3 fill=none stroke-linecap='round'/><path d='M35 38 q5 4 10 0' stroke='#7A3B2E' stroke-width=1.6 fill=none stroke-linecap='round'/>\";\n" +
  "  return \"<g class=kepala>\" + muka + topiKoki() + \"</g>\";\n" +
  "}\n" +
  "// Badan: baju koki biru lengan panjang + logo di saku kiri (kanan gambar), celana kuning.\n" +
  "function badanKoki() {\n" +
  "  return \"<g class=kaki-kiri style='transform-origin:35px 84px'><rect x=31 y=82 width=8 height=22 rx=3 fill='url(#cps-celana)'/><rect x=29 y=102 width=11 height=5 rx=2.5 fill='\" + WARNA.sepatu + \"'/><rect x=30 y=102.5 width=6 height=1.5 rx=.75 fill='#fff' opacity='.35'/></g>\" +\n" +
  "    \"<g class=kaki-kanan style='transform-origin:45px 84px'><rect x=41 y=82 width=8 height=22 rx=3 fill='url(#cps-celana)'/><rect x=40 y=102 width=11 height=5 rx=2.5 fill='\" + WARNA.sepatu + \"'/><rect x=41 y=102.5 width=6 height=1.5 rx=.75 fill='#fff' opacity='.35'/></g>\" +\n" +
  "    \"<path d='M27 48 q13 -6 26 0 l2 36 h-30z' fill='url(#cps-baju)'/>\" +\n" +
  "    \"<path d='M29 50 q6 -3 11 -3 l-1 30 h-11z' fill='url(#cps-kilap)' opacity='.6'/>\" +\n" +
  "    \"<path d='M36 45 l4 6 l4 -6' fill='\" + WARNA.putih + \"'/>\" +\n" +
  "    \"<circle cx=37 cy=58 r=1.4 fill='\" + WARNA.putih + \"'/><circle cx=37 cy=66 r=1.4 fill='\" + WARNA.putih + \"'/><circle cx=37 cy=74 r=1.4 fill='\" + WARNA.putih + \"'/>\" +\n" +
  "    \"<rect x=43 y=55 width=9 height=8 rx=1.5 fill='\" + WARNA.navyTua + \"'/>\" +\n" +
  "    \"<path d='M47.5 61.5 c-3 -2 -3.5 -4 -1.8 -4.6 c.8 -.3 1.5 .2 1.8 .8 c.3 -.6 1 -1.1 1.8 -.8 c1.7 .6 1.2 2.6 -1.8 4.6z' fill='\" + WARNA.kuning + \"'/>\";\n" +
  "}\n" +
  "function lengan(kelas, x, rot, tangan) {\n" +
  "  return \"<g class='\" + kelas + \"' style='transform-origin:\" + x + \"px 52px'><g transform='rotate(\" + rot + \" \" + x + \" 52)'>\" +\n" +
  "    \"<rect x=\" + (x - 3.5) + \" y=50 width=7 height=24 rx=3.5 fill='url(#cps-lengan)'/><circle cx=\" + x + \" cy=75 r=3.6 fill='url(#cps-kulit)'/>\" + (tangan || \"\") + \"</g></g>\";\n" +
  "}\n" +
  "function koki(gaya, isi) {\n" +
  "  return \"<g class=koki><ellipse class=bayangan cx=40 cy=107 rx=15 ry=3 fill='#16226A' opacity='.22'/><g class=tubuh>\" + badanKoki() + (isi && isi.belakang || \"\") + lengan(\"lengan-kiri\", 28, isi && isi.rotKiri || 10, isi && isi.tanganKiri) +\n" +
  "    lengan(\"lengan-kanan\", 52, isi && isi.rotKanan || -10, isi && isi.tanganKanan) + kepalaKoki(gaya) + (isi && isi.depan || \"\") + \"</g></g>\";\n" +
  "}\n" +
  "function oyster(x, y, keju) {\n" +
  "  return \"<g transform='translate(\" + x + \" \" + y + \")'><ellipse cx=0 cy=1.5 rx=11 ry=4 fill='#000' opacity='.12'/><ellipse cx=0 cy=0 rx=11 ry=5 fill='url(#cps-cangkang)'/><ellipse cx=0 cy=-1 rx=8.5 ry=3.4 fill='\" + (keju ? \"#FFD66B\" : \"#EDE3D6\") + \"'/>\" +\n" +
  "    (keju ? \"<circle cx=-3 cy=-1.5 r=1.2 fill='#E8962E'/><circle cx=3 cy=-.5 r=1 fill='#E8962E'/>\" : \"\") + \"</g>\";\n" +
  "}\n" +
  "function svg(kelas, isi) { return \"<svg class='adegan \" + kelas + \"' viewBox='0 0 80 120' aria-hidden='true'>\" + DEFS + isi + \"</svg>\"; }\n" +
  "\n" +
  "// ---------- panggung bercerita (lapis belakang | nomor | lapis depan) ----------\n" +
  "// Koordinat panggung 320 x 150; kaki karakter di titik (x, y). Lapis belakang ada di balik angka, lapis depan di atasnya,\n" +
  "// jadi koki bisa berlari mengelilingi angka (lewat depan & belakang).\n" +
  "function taruh(isi, s) { return \"<g transform='scale(\" + s + \") translate(-40 -107)'>\" + isi + \"</g>\"; }\n" +
  "function pose(nama, isi) { return \"<g class='pose \" + nama + \"'>\" + isi + \"</g>\"; }\n" +
  "function bintang(x, y, s) { return \"<text x=\" + x + \" y=\" + y + \" font-size=\" + s + \" fill='#F6B800' stroke='#16226A' stroke-width=.6>★</text>\"; }\n" +
  "function teksGelembung(x, y, w, teks, kelas) {\n" +
  "  return \"<g class='\" + (kelas || \"\") + \"'><rect x=\" + x + \" y=\" + y + \" width=\" + w + \" height=16 rx=8 fill='#fff' stroke='#22348C' stroke-width='1.5'/>\" +\n" +
  "    \"<path d='M\" + (x + 14) + \" \" + (y + 15) + \" l3 6 l4 -6z' fill='#fff' stroke='#22348C' stroke-width='1.2'/>\" +\n" +
  "    \"<text x=\" + (x + w / 2) + \" y=\" + (y + 11.5) + \" text-anchor=middle font-size=8.5 font-weight=800 fill='#22348C' font-family='Nunito,sans-serif'>\" + teks + \"</text></g>\";\n" +
  "}\n" +
  "function kantong() {\n" +
  "  return \"<g transform='translate(52 76)'><path d='M-8 0 h16 l3 16 q-11 6 -22 0z' fill='#C9A46A' stroke='#7A5A2B' stroke-width='1'/><path d='M-6 0 q6 -6 12 0' stroke='#7A5A2B' stroke-width=1.5 fill='none'/>\" +\n" +
  "    \"<ellipse cx=-3 cy=6 rx=4 ry=2 fill='url(#cps-cangkang)'/><ellipse cx=3 cy=9 rx=4 ry=2 fill='url(#cps-cangkang)'/><text x=0 y=15 text-anchor=middle font-size=4 font-weight=800 fill='#22348C'>CPS</text></g>\";\n" +
  "}\n" +
  "function tiramBuka(kelasTutup) {\n" +
  "  return \"<g transform='translate(40 72)'><ellipse cx=0 cy=0 rx=10 ry=4.5 fill='url(#cps-cangkang)'/><ellipse cx=0 cy=-1 rx=7.5 ry=3 fill='#FFD66B'/>\" +\n" +
  "    \"<g class='\" + (kelasTutup || \"\") + \"' style='transform-origin:-10px 0px'><ellipse cx=0 cy=-2 rx=10 ry=4 fill='url(#cps-cangkang)'/></g></g>\";\n" +
  "}\n" +
  "function anjingG(kelas) {\n" +
  "  return \"<g class='\" + kelas + \"'><g transform='translate(-14 -21)'><ellipse cx=14 cy=22 rx=12 ry=2 fill='#000' opacity='.15'/>\" +\n" +
  "    \"<ellipse cx=14 cy=10 rx=12 ry=6 fill='url(#cps-anjing)'/><circle cx=2 cy=4 r=6 fill='url(#cps-anjing)'/><path d='M-1 0 l-3 -6 l6 3z' fill='#6B4523'/><circle cx=0 cy=3 r=1 fill='#111'/><circle cx=-4 cy=5 r=1.3 fill='#111'/>\" +\n" +
  "    \"<path class=ekor d='M25 7 q6 -6 4 -10' stroke='#A0703F' stroke-width=3 fill='none' stroke-linecap='round'/>\" +\n" +
  "    \"<rect class=ka x=5 y=14 width=3 height=7 fill='#6B4523'/><rect class=kb x=11 y=14 width=3 height=7 fill='#6B4523'/><rect class=ka x=18 y=14 width=3 height=7 fill='#6B4523'/><rect class=kb x=23 y=14 width=3 height=7 fill='#6B4523'/></g></g>\";\n" +
  "}\n" +
  "\n" +
  "// Gerak & kemunculan dibuat sebagai @keyframes sekali saat halaman dimuat.\n" +
  "function jendela(nama, rentang) {\n" +
  "  // opacity 1 hanya di dalam rentang [a,b] (persen)\n" +
  "  var k = [\"0%{opacity:0}\"];\n" +
  "  rentang.forEach(function (r) { k.push((r[0] ? (r[0] - 0.01) + \"%{opacity:0}\" : \"\") + r[0] + \"%{opacity:1}\" + r[1] + \"%{opacity:1}\" + (r[1] < 100 ? (r[1] + 0.01) + \"%{opacity:0}\" : \"\")); });\n" +
  "  if (rentang[rentang.length - 1][1] < 100) k.push(\"100%{opacity:0}\");\n" +
  "  return \"@keyframes \" + nama + \"{\" + k.join(\"\") + \"}\";\n" +
  "}\n" +
  "var ELIPS = { cx: 160, cy: 124, rx: 142, ry: 18 };\n" +
  "function titikElips(t) { return { x: ELIPS.cx + ELIPS.rx * Math.cos(t), y: ELIPS.cy + ELIPS.ry * Math.sin(t), depan: Math.sin(t) >= -0.05 }; }\n" +
  "// Lari mengelilingi angka dari persen a sampai 100, putaran kali; lapis: \"depan\" / \"belakang\".\n" +
  "function kelilingKf(nama, lapis, mulaiDiam, a, putaran, tunda, skala, kanan) {\n" +
  "  var k = [];\n" +
  "  var kf = function (p, x, y, s, hadap, op) { k.push(p.toFixed(2) + \"%{transform:translate(\" + x.toFixed(1) + \"px,\" + y.toFixed(1) + \"px) scale(\" + (s * hadap).toFixed(3) + \",\" + s.toFixed(3) + \");opacity:\" + op + \"}\"); };\n" +
  "  var dalam = function (d) { return lapis === \"depan\" ? (d ? 1 : 0) : (d ? 0 : 1); };\n" +
  "  mulaiDiam.forEach(function (m) { kf(m.p, m.x, m.y, skala, m.hadap || 1, lapis === \"depan\" ? 1 : 0); });\n" +
  "  var N = 70;\n" +
  "  for (var i = 0; i <= N; i++) {\n" +
  "    var p = a + (100 - a) * i / N;\n" +
  "    var t = Math.PI + putaran * 2 * Math.PI * i / N - tunda;\n" +
  "    var q = titikElips(t), arahX = -Math.sin(t);\n" +
  "    var s = skala * (0.72 + 0.28 * (Math.sin(t) + 1) / 2);\n" +
  "    kf(p, q.x, q.y, s, kanan ? (arahX > 0 ? 1 : -1) : (arahX > 0 ? -1 : 1), dalam(q.depan));\n" +
  "  }\n" +
  "  return \"@keyframes \" + nama + \"{\" + k.join(\"\") + \"}\";\n" +
  "}\n" +
  "function cssAnimasi() {\n" +
  "  var css = [];\n" +
  "  // 1) MENUNGGU — terima kasih, lari ke laut, ambil tiram, terhempas ombak, berdiri bangga dengan sekantong tiram (10 detik)\n" +
  "  css.push(\"@keyframes m-jalan{0%,11%{transform:translate(48px,128px) rotate(0)}33%{transform:translate(246px,128px) rotate(0)}37%,46%{transform:translate(266px,134px) rotate(0)}50%{transform:translate(262px,128px) rotate(0)}55%{transform:translate(196px,46px) rotate(-200deg)}61%{transform:translate(84px,128px) rotate(-360deg)}62%,100%{transform:translate(84px,128px) rotate(-360deg)}}\");\n" +
  "  css.push(jendela(\"m-bungkuk\", [[0, 11.9]]), jendela(\"m-lari\", [[12, 36.9], [49, 61.9]]), jendela(\"m-ambil\", [[37, 48.9]]), jendela(\"m-pusing\", [[62, 74.9]]), jendela(\"m-bangga\", [[75, 100]]));\n" +
  "  css.push(jendela(\"m-makasih\", [[0, 11.9]]), jendela(\"m-dapat\", [[77, 100]]), jendela(\"m-cipratan\", [[50, 60]]));\n" +
  "  css.push(\"@keyframes m-tiram{0%,44%{opacity:1}45%,100%{opacity:0}}\");\n" +
  "  css.push(\"@keyframes m-ombak{0%,42%{transform:scaleY(.05);opacity:0}48%{transform:scaleY(1);opacity:1}54%{transform:translateX(-30px) scaleY(.95);opacity:1}60%,100%{transform:translateX(-70px) scaleY(.15);opacity:0}}\");\n" +
  "  // 2) DIBAKAR — bumbu spesial, tabur keju bergaya, bawa ke pemanggang, torch berputar seperti dansa (10 detik)\n" +
  "  css.push(\"@keyframes b-jalan{0%,40%{transform:translate(250px,128px)}44%{transform:translate(200px,112px)}48%{transform:translate(140px,128px)}52%,100%{transform:translate(78px,128px)}}\");\n" +
  "  css.push(jendela(\"b-bumbu\", [[0, 27.9]]), jendela(\"b-keju\", [[28, 41.9]]), jendela(\"b-bawa\", [[42, 51.9]]), jendela(\"b-torch\", [[52, 100]]));\n" +
  "  css.push(jendela(\"b-nampan\", [[0, 41.9]]), jendela(\"b-butir-bumbu\", [[3, 27]]), jendela(\"b-butir-keju\", [[29, 41]]), jendela(\"b-tiram-panggang\", [[50, 100]]));\n" +
  "  css.push(\"@keyframes b-matang{0%,55%{opacity:0}100%{opacity:1}}\");\n" +
  "  // 3) SIAP — buka oyster, baunya tercium anjing, lari mengelilingi angka sambil dikejar (9 detik)\n" +
  "  var mulai = 30, putar = 2;\n" +
  "  var diamKoki = [{ p: 0, x: 22, y: 126 }, { p: mulai, x: 22, y: 126 }];\n" +
  "  css.push(kelilingKf(\"s-koki-depan\", \"depan\", diamKoki, mulai, putar, 0, 0.82, false), kelilingKf(\"s-koki-belakang\", \"belakang\", diamKoki, mulai, putar, 0, 0.82, false));\n" +
  "  [[0.6, 282, 122], [1.0, 302, 132], [1.4, 262, 134]].forEach(function (d, i) {\n" +
  "    var t0 = Math.PI - d[0], q = titikElips(t0);\n" +
  "    var diam = [{ p: 0, x: d[1], y: d[2] }, { p: 22, x: d[1], y: d[2] }, { p: mulai, x: q.x, y: q.y }];\n" +
  "    css.push(kelilingKf(\"s-anjing\" + i + \"-depan\", \"depan\", diam, mulai, putar, d[0], 1.35, true), kelilingKf(\"s-anjing\" + i + \"-belakang\", \"belakang\", diam, mulai, putar, d[0], 1.35, true));\n" +
  "  });\n" +
  "  css.push(jendela(\"s-buka\", [[0, 29.9]]), jendela(\"s-lari\", [[30, 100]]), jendela(\"s-bau\", [[8, 30]]), jendela(\"s-kaget\", [[22, 32]]));\n" +
  "  css.push(\"@keyframes s-tutup{0%,6%{transform:rotate(0)}14%,100%{transform:rotate(-70deg)}}\");\n" +
  "  css.push(\"@keyframes s-bau-geser{0%,8%{transform:translateX(0)}30%,100%{transform:translateX(200px)}}\");\n" +
  "  // Ikatan kelas -> animasi (durasi cerita: menunggu 10 dtk, dibakar 10 dtk, siap 9 dtk)\n" +
  "  var ikat = function (adegan, kelas, nama, dur, gaya) { css.push(\".s-\" + adegan + \" .\" + kelas + \"{animation:\" + nama + \" \" + dur + \"s \" + (gaya || \"linear\") + \" infinite}\"); };\n" +
  "  [\"m-jalan\", \"m-bungkuk\", \"m-lari\", \"m-ambil\", \"m-pusing\", \"m-bangga\", \"m-makasih\", \"m-dapat\", \"m-cipratan\"].forEach(function (k) { ikat(\"MENUNGGU\", k, k, 10); });\n" +
  "  ikat(\"MENUNGGU\", \"m-tiram-laut\", \"m-tiram\", 10); ikat(\"MENUNGGU\", \"m-ombak-besar\", \"m-ombak\", 10, \"ease-in-out\");\n" +
  "  [\"b-jalan\", \"b-bumbu\", \"b-keju\", \"b-bawa\", \"b-torch\", \"b-nampan\", \"b-butir-bumbu\", \"b-butir-keju\", \"b-tiram-panggang\", \"b-matang\"].forEach(function (k) { ikat(\"DIBAKAR\", k, k, 10); });\n" +
  "  ikat(\"DIBAKAR\", \"b-torch-pos\", \"b-torch\", 10);\n" +
  "  [\"s-koki-depan\", \"s-koki-belakang\", \"s-anjing0-depan\", \"s-anjing0-belakang\", \"s-anjing1-depan\", \"s-anjing1-belakang\", \"s-anjing2-depan\", \"s-anjing2-belakang\", \"s-buka\", \"s-lari\", \"s-bau\", \"s-kaget\", \"s-bau-geser\"].forEach(function (k) { ikat(\"SIAP\", k, k, 9); });\n" +
  "  ikat(\"SIAP\", \"s-tutup-tiram\", \"s-tutup\", 9, \"ease-out\");\n" +
  "  return css.join(\"\\n\");\n" +
  "}\n" +
  "(function () {\n" +
  "  if (typeof document === \"undefined\" || document.getElementById(\"cps-anim\")) return;\n" +
  "  var st = document.createElement(\"style\"); st.id = \"cps-anim\"; st.textContent = cssAnimasi(); document.head.appendChild(st);\n" +
  "})();\n" +
  "\n" +
  "var PANGGUNG = {\n" +
  "  MENUNGGU: function () {\n" +
  "    var koki9 = function (gaya, isi) { return taruh(koki(gaya, isi), 0.9); };\n" +
  "    return {\n" +
  "      belakang:\n" +
  "        // kios Cheesy Pen Shells kecil di kiri, pasir, laut di kanan\n" +
  "        \"<g><rect x=4 y=96 width=30 height=30 fill='#fff' stroke='#22348C' stroke-width='1.5'/><path d='M0 98 h38 l-4 -10 h-30z' fill='#F6B800' stroke='#22348C' stroke-width='1.5'/><path d='M7 88 v10 M15 88 v10 M23 88 v10 M31 88 v10' stroke='#22348C' stroke-width='2'/><text x=19 y=114 text-anchor=middle font-size=6 font-weight=800 fill='#22348C'>CPS</text></g>\" +\n" +
  "        \"<path d='M0 126 h232 q14 -4 28 0 v24 h-260z' fill='#F3DFAE'/><path d='M0 126 h232' stroke='#E2C98A' stroke-width='1.5'/>\" +\n" +
  "        \"<g class=laut><path d='M214 122 q10 -6 20 0 t20 0 t20 0 t20 0 t20 0 t20 0 t20 0 v40 h-160z' fill='#5DA9E9'/><path d='M214 130 q10 -5 20 0 t20 0 t20 0 t20 0 t20 0 t20 0 t20 0 v40 h-160z' fill='#2F6FB2'/></g>\" +\n" +
  "        \"<g class=m-tiram-laut>\" + oyster(286, 131) + \"</g>\",\n" +
  "      depan:\n" +
  "        teksGelembung(8, 44, 72, \"Makasih! 🙏\", \"m-makasih\") +\n" +
  "        \"<g class=m-jalan>\" +\n" +
  "          pose(\"m-bungkuk\", koki9(\"senyum\", { rotKiri: 35, rotKanan: -35 })) +\n" +
  "          pose(\"m-lari\", koki9(\"senyum\", { rotKiri: -45, rotKanan: 45 })) +\n" +
  "          pose(\"m-ambil\", koki9(\"senyum\", { rotKiri: 20, rotKanan: -20, tanganKanan: \"<g transform='translate(52 80)'><ellipse cx=0 cy=0 rx=6 ry=3 fill='url(#cps-cangkang)'/></g>\" })) +\n" +
  "          pose(\"m-pusing\", koki9(\"cemas\", { rotKiri: 60, rotKanan: -60 }) + \"<g class=bintang-pusing>\" + bintang(-14, -96, 10) + bintang(4, -102, 9) + bintang(-4, -90, 8) + \"</g>\") +\n" +
  "          pose(\"m-bangga\", koki9(\"senyum\", { rotKiri: 150, rotKanan: -20, tanganKanan: kantong() })) +\n" +
  "        \"</g>\" +\n" +
  "        \"<g class=m-ombak-besar><path d='M232 150 q-8 -60 34 -96 q36 -24 54 0 q-26 -6 -32 18 q22 -6 24 16 q-20 -10 -30 8 q-6 20 6 54z' fill='#5DA9E9' stroke='#2F6FB2' stroke-width='2'/><path d='M262 64 q16 -14 34 -6' stroke='#fff' stroke-width=3 fill='none' stroke-linecap='round'/></g>\" +\n" +
  "        \"<g class=m-cipratan><circle cx=240 cy=96 r=3 fill='#9CD3F7'/><circle cx=226 cy=84 r=2 fill='#9CD3F7'/><circle cx=252 cy=80 r=2.5 fill='#9CD3F7'/></g>\" +\n" +
  "        teksGelembung(58, 24, 70, \"Dapat 1 kantong!\", \"m-dapat\")\n" +
  "    };\n" +
  "  },\n" +
  "  DIBAKAR: function () {\n" +
  "    var koki9 = function (gaya, isi) { return taruh(koki(gaya, isi), 0.9); };\n" +
  "    var botol = \"<g class=botol transform='translate(52 70)'><rect x=-3 y=-10 width=6 height=11 rx=1.5 fill='#C0392B'/><rect x=-3.5 y=-12 width=7 height=3 rx=1 fill='#7A1F15'/><text x=0 y=-2 text-anchor=middle font-size=3.2 fill='#fff' font-weight=800>CPS</text></g>\";\n" +
  "    var parutan = \"<g class=parut transform='translate(52 66)'><rect x=-4 y=-10 width=8 height=12 rx=1.5 fill='#C9CBDB' stroke='#5F6690' stroke-width='.6'/><rect x=-3 y=-6 width=6 height=6 fill='#F6B800'/></g>\";\n" +
  "    var torch = \"<g class=torch-putar><g transform='translate(10 0) rotate(35)'><rect x=-3 y=-3 width=6 height=14 rx=2 fill='#C0392B'/><rect x=-2 y=-7 width=4 height=5 fill='#999'/>\" +\n" +
  "      \"<path class=api-torch d='M0 -7 q-4 -8 0 -16 q4 8 0 16z' fill='#4FA3FF'/><path class=api-torch d='M0 -9 q-2.5 -5 0 -10 q2.5 5 0 10z' fill='#BFE3FF'/></g></g>\";\n" +
  "    var butir = function (kelas, warna, x0) { var r = \"<g class=\" + kelas + \">\"; for (var i = 0; i < 7; i++) r += \"<rect class='butir j\" + (i % 4) + \"' x=\" + (x0 + i * 3) + \" y=84 width=2.2 height=2.2 fill='\" + warna + \"'/>\"; return r + \"</g>\"; };\n" +
  "    return {\n" +
  "      belakang:\n" +
  "        // meja persiapan di kanan dengan nampan oyster\n" +
  "        \"<rect x=262 y=112 width=54 height=6 rx=2 fill='#B5642D'/><rect x=266 y=118 width=4 height=20 fill='#7A4B2A'/><rect x=308 y=118 width=4 height=20 fill='#7A4B2A'/>\" +\n" +
  "        \"<g class=b-nampan><rect x=268 y=106 width=42 height=6 rx=2 fill='#C9CBDB'/>\" + oyster(279, 106) + oyster(299, 106) + \"</g>\" +\n" +
  "        butir(\"b-butir-bumbu\", \"#C0392B\", 280) + butir(\"b-butir-keju\", \"#F6B800\", 278) +\n" +
  "        \"<g class=not-musik><text x=170 y=20 font-size=12 fill='#22348C'>♪</text><text x=140 y=14 font-size=10 fill='#F6B800'>♫</text></g>\",\n" +
  "      depan:\n" +
  "        \"<g class=b-jalan>\" +\n" +
  "          pose(\"b-bumbu\", koki9(\"kacamata\", { rotKiri: 30, rotKanan: -150, tanganKanan: botol })) +\n" +
  "          pose(\"b-keju\", \"<g class=putar-gaya>\" + koki9(\"kacamata\", { rotKiri: 150, rotKanan: -160, tanganKanan: parutan }) + \"</g>\") +\n" +
  "          pose(\"b-bawa\", koki9(\"senyum\", { rotKiri: -70, rotKanan: 70, depan: \"<rect x=26 y=66 width=28 height=4 rx=2 fill='#C9CBDB'/>\" + oyster(34, 66) + oyster(46, 66) })) +\n" +
  "          pose(\"b-torch\", koki9(\"kacamata\", { rotKiri: 150, rotKanan: -80 })) +\n" +
  "        \"</g>\" +\n" +
  "        // pemanggang di kiri (di depan kaki koki)\n" +
  "        \"<g class=b-panggang><g class=api-kecil><path class='f f1' d='M22 116 q-5 -12 3 -20 q2 7 6 9 q1 -6 0 -10 q10 8 5 21z' fill='url(#cps-api)'/><path class='f f2' d='M50 116 q-5 -14 3 -22 q2 7 6 9 q1 -6 0 -10 q10 9 5 23z' fill='url(#cps-api)'/><path class='f f3' d='M78 116 q-5 -12 3 -20 q2 7 6 9 q1 -6 0 -10 q10 8 5 21z' fill='url(#cps-api)'/></g>\" +\n" +
  "          \"<rect x=12 y=104 width=88 height=4 rx=2 fill='#555'/><rect x=12 y=104 width=88 height=1.5 fill='#aaa'/>\" +\n" +
  "          \"<g class=b-tiram-panggang>\" + oyster(36, 102, true) + oyster(60, 102, true) + oyster(84, 102, true) + \"<g class=b-matang><ellipse cx=60 cy=100 rx=34 ry=6 fill='#FFB347' opacity='.35'/></g></g>\" +\n" +
  "          \"<rect x=8 y=116 width=96 height=14 rx=3 fill='url(#cps-besi)'/><rect x=10 y=117 width=92 height=3 rx=1.5 fill='url(#cps-kilap)'/><rect x=16 y=130 width=6 height=6 fill='#121C58'/><rect x=90 y=130 width=6 height=6 fill='#121C58'/></g>\" +\n" +
  "        \"<g class=b-torch-pos><g transform='translate(60 84)'>\" + torch + \"</g></g>\"\n" +
  "    };\n" +
  "  },\n" +
  "  SIAP: function () {\n" +
  "    var koki8 = function (gaya, isi) { return taruh(koki(gaya, isi), 1); };\n" +
  "    var lariKoki = koki8(\"cemas\", { rotKiri: -50, rotKanan: -150, tanganKanan: \"<g transform='translate(52 74)'><ellipse cx=0 cy=0 rx=7 ry=3 fill='url(#cps-cangkang)'/><ellipse cx=0 cy=-1 rx=5 ry=2 fill='#FFD66B'/></g>\" });\n" +
  "    var buka = koki8(\"senyum\", { rotKiri: -40, rotKanan: 40, depan: tiramBuka(\"s-tutup-tiram\") });\n" +
  "    var kokiLapis = function (lapis) {\n" +
  "      return \"<g class='s-koki-\" + lapis + \"'>\" + (lapis === \"depan\" ? pose(\"s-buka\", buka) : \"\") + pose(\"s-lari\", lariKoki) + \"</g>\";\n" +
  "    };\n" +
  "    var anjingLapis = function (lapis) { var r = \"\"; for (var i = 0; i < 3; i++) r += \"<g class='s-anjing\" + i + \"-\" + lapis + \"'>\" + anjingG(\"anjing-lari\") + \"</g>\"; return r; };\n" +
  "    return {\n" +
  "      belakang: anjingLapis(\"belakang\") + kokiLapis(\"belakang\"),\n" +
  "      depan:\n" +
  "        \"<g class=s-bau><g class=s-bau-geser><path d='M44 92 q6 -6 0 -12 q-6 -6 0 -12' stroke='#8BC34A' stroke-width=2.5 fill='none' stroke-linecap='round'/><path d='M56 96 q6 -6 0 -12 q-6 -6 0 -12' stroke='#8BC34A' stroke-width=2.5 fill='none' stroke-linecap='round'/></g></g>\" +\n" +
  "        \"<g class=s-kaget><text x=270 y=96 font-size=16 font-weight=900 fill='#D93025'>!</text><text x=294 y=104 font-size=14 font-weight=900 fill='#D93025'>!</text></g>\" +\n" +
  "        anjingLapis(\"depan\") + kokiLapis(\"depan\")\n" +
  "    };\n" +
  "  },\n" +
  "  DIAMBIL: function () {\n" +
  "    return {\n" +
  "      belakang: \"<g class=hati-naik><text x=230 y=120 font-size=18>💛</text><text x=262 y=130 font-size=14>💙</text><text x=246 y=140 font-size=12>💛</text></g>\",\n" +
  "      depan: teksGelembung(18, 30, 80, \"Selamat menikmati!\", \"\") + \"<g transform='translate(60 128)'><g class=lompat-senang>\" + taruh(koki(\"senyum\", { rotKiri: 150, rotKanan: -150 }), 0.9) + \"</g></g>\"\n" +
  "    };\n" +
  "  }\n" +
  "};\n" +
  "function panggung(status, nomor) {\n" +
  "  var a = PANGGUNG[status] ? PANGGUNG[status]() : { belakang: \"\", depan: \"\" };\n" +
  "  var lapis = function (k, isi) { return \"<svg class='lapis \" + k + \"' viewBox='0 0 320 150' preserveAspectRatio='xMidYMid meet' aria-hidden='true'>\" + DEFS + isi + \"</svg>\"; };\n" +
  "  return \"<div class='panggung2 s-\" + status + \"'>\" + lapis(\"belakang\", a.belakang) +\n" +
  "    \"<div class='nomor\" + (String(nomor).length > 2 ? \" panjang\" : \"\") + \"'>\" + nomor + \"</div>\" + lapis(\"depan\", a.depan) + \"</div>\";\n" +
  "}\n" +
  "\n" +
  "// Halaman pelanggan (dibuka dari QR di layar kasir). Butuh dari halaman induk: TOKEN, muat(), kirimNilai(b,u,ok,gagal).\n" +
  "// animasi.js dimuat sebelum file ini (fungsi panggung(status, nomor)).\n" +
  "var UAP = \"<svg viewBox='0 0 120 50' aria-hidden='true'><g fill='none' stroke='currentColor' stroke-width='7' stroke-linecap='round'><path class=u1 d='M24 46c-12-9 10-15 0-24S16 8 26 3'/><path class=u2 d='M60 46c-12-9 10-15 0-24S52 8 62 3'/><path class=u3 d='M96 46c-12-9 10-15 0-24S88 8 98 3'/></g></svg>\";\n" +
  "var ctx = null, aktif = false, terakhirPanggil = -1, alarm = null, ulang = 0, kunciLayar = null, suaraId = null;\n" +
  "var tandaTiket = \"\", tandaIsi = \"\", tandaNilai = \"\", pilihBintang = 0;\n" +
  "\n" +
  "function el(i) { return document.getElementById(i); }\n" +
  "function aman(s) { return String(s || \"\").replace(/[&<>\"]/g, function (c) { return { \"&\": \"&amp;\", \"<\": \"&lt;\", \">\": \"&gt;\", \"\\\"\": \"&quot;\" }[c]; }); }\n" +
  "\n" +
  "// ---------- suara, getar, layar tetap menyala ----------\n" +
  "function pilihSuara() { if (!window.speechSynthesis) return; var v = speechSynthesis.getVoices(); suaraId = v.filter(function (x) { return /^id|^in/i.test(x.lang); })[0] || null; }\n" +
  "if (window.speechSynthesis) { pilihSuara(); speechSynthesis.onvoiceschanged = pilihSuara; }\n" +
  "function bicara(teks) { if (!window.speechSynthesis) return; var u = new SpeechSynthesisUtterance(teks); u.lang = \"id-ID\"; if (suaraId) u.voice = suaraId; u.rate = 0.92; u.pitch = 1; u.volume = 1; speechSynthesis.speak(u); }\n" +
  "function getar(pola) { try { if (navigator.vibrate) navigator.vibrate(pola); } catch (e) { } }\n" +
  "function jagaLayar() { try { if (navigator.wakeLock && document.visibilityState === \"visible\") navigator.wakeLock.request(\"screen\").then(function (k) { kunciLayar = k; }).catch(function () { }); } catch (e) { } }\n" +
  "document.addEventListener(\"visibilitychange\", function () { if (aktif && document.visibilityState === \"visible\") jagaLayar(); });\n" +
  "function lonceng(f, t, dur, vol) {\n" +
  "  var n = ctx.currentTime + t;\n" +
  "  [[1, 1], [2.76, 0.35], [5.4, 0.12]].forEach(function (h) {\n" +
  "    var o = ctx.createOscillator(), g = ctx.createGain(); o.type = \"sine\"; o.frequency.value = f * h[0];\n" +
  "    g.gain.setValueAtTime(0.0001, n); g.gain.exponentialRampToValueAtTime(vol * h[1], n + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, n + dur);\n" +
  "    o.connect(g); g.connect(ctx.destination); o.start(n); o.stop(n + dur + 0.05);\n" +
  "  });\n" +
  "}\n" +
  "function nada() { if (!ctx) return; if (ctx.state === \"suspended\") ctx.resume(); lonceng(523.25, 0, 1.6, 0.5); lonceng(659.25, 0.45, 1.6, 0.5); lonceng(783.99, 0.9, 1.6, 0.5); lonceng(1046.5, 1.35, 2.4, 0.45); }\n" +
  "function aktifkan() {\n" +
  "  try { ctx = ctx || new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { }\n" +
  "  aktif = true; nada(); getar(200); jagaLayar();\n" +
  "  setTimeout(function () { bicara(\"Bunyi panggilan aktif\"); }, 1600);\n" +
  "  el(\"bunyi\").className = \"ajak aktif\";\n" +
  "  el(\"bunyi\").innerHTML = \"<p style=\\\"margin:0\\\">🔔 <b>Bunyi & getar panggilan aktif.</b> Biarkan halaman ini terbuka, layar tetap menyala.</p>\";\n" +
  "}\n" +
  "function umumkan(d) {\n" +
  "  nada(); getar([700, 250, 700, 250, 1200]);\n" +
  "  setTimeout(function () { if (window.speechSynthesis) speechSynthesis.cancel(); bicara(\"Nomor antrian \" + d.nomor + \", sudah boleh datang ke kasir untuk mengambil pesanan kamu. Terima kasih.\"); }, 2300);\n" +
  "}\n" +
  "function panggil(d) {\n" +
  "  ulang = 0; umumkan(d); clearInterval(alarm);\n" +
  "  alarm = setInterval(function () { ulang++; umumkan(d); }, 11000);\n" +
  "  el(\"siap\").innerHTML = \"<div class=siap-besar onclick=\\\"berhenti()\\\"><div class=uap>\" + UAP + \"</div><div class=judul-siap>Oyster kamu sudah siap!</div>\" +\n" +
  "    \"<div class=seru>📱 Kamu di mana? Ayo ambil!</div><div class=papan>\" + panggung(\"SIAP\", d.nomor) + \"</div>\" +\n" +
  "    \"<p>Silakan datang ke kasir untuk mengambil pesanan kamu 🦪</p><small>Ketuk layar untuk mematikan bunyi</small></div>\";\n" +
  "}\n" +
  "function berhenti() { if (!alarm && !el(\"siap\").innerHTML) return; clearInterval(alarm); alarm = null; if (window.speechSynthesis) speechSynthesis.cancel(); getar(0); el(\"siap\").innerHTML = \"\"; }\n" +
  "\n" +
  "// ---------- tampilan ----------\n" +
  "var NAMA = { MENUNGGU: \"⏳ Menunggu dibakar\", DIBAKAR: \"🔥 Sedang dibakar\", SIAP: \"🔔 Siap diambil!\", DIAMBIL: \"🙏 Sudah diambil, selamat menikmati!\", BATAL: \"Pesanan dibatalkan\" };\n" +
  "var CERITA = {\n" +
  "  MENUNGGU: \"Koki kami berterima kasih, lalu lari ke laut mengambil tiram segar untukmu!\",\n" +
  "  DIBAKAR: \"Koki profesional kami membumbui, menabur keju, dan membakar oyster kamu dengan torch!\",\n" +
  "  SIAP: \"Wangi oyster kamu tercium anjing! Koki kami lari dikejar. Cepat ambil di kasir ya!\",\n" +
  "  DIAMBIL: \"Terima kasih sudah jajan di Cheesy Pen Shells!\"\n" +
  "};\n" +
  "\n" +
  "function tiket(d) {\n" +
  "  var urut = [\"MENUNGGU\", \"DIBAKAR\", \"SIAP\", \"DIAMBIL\"], i = urut.indexOf(d.status);\n" +
  "  var langkah = [[\"⏳\", \"Menunggu\"], [\"🔥\", \"Dibakar\"], [\"🔔\", \"Siap\"]].map(function (x, k) {\n" +
  "    return \"<li class=\\\"\" + (k < i || i === 3 ? \"lewat\" : k === i ? \"kini\" : \"\") + \"\\\"><span>\" + x[0] + \"</span>\" + x[1] + \"</li>\";\n" +
  "  }).join(\"\");\n" +
  "  return \"<section class=tiket><div class=uap>\" + UAP + \"</div><div class=label>Nomor antrian kamu</div>\" +\n" +
  "    (d.status === \"SIAP\" ? \"<div class=seru>📱 Kamu di mana? Ayo ambil!</div>\" : \"\") + panggung(d.status, d.nomor) +\n" +
  "    \"<p class=cerita>\" + (CERITA[d.status] || \"\") + \"</p>\" +\n" +
  "    \"<span class=\\\"lencana \" + d.status + \"\\\">\" + (NAMA[d.status] || d.status) + \"</span><ol class=langkah>\" + langkah + \"</ol>\" +\n" +
  "    \"<div class=info><div><small>Sedang dipanggil</small><b id=dipanggil>–</b></div><div><small>Antrian di depan kamu</small><b id=didepan>–</b></div></div>\" +\n" +
  "    (d.lokasi ? \"<div class=lokasi>📍 \" + aman(d.lokasi) + \"</div>\" : \"\") + \"</section>\";\n" +
  "}\n" +
  "function rincian(d) {\n" +
  "  return (d.fotoBakar ? \"<section class=kartu><h2 class=judul><span>Lagi dibakar</span></h2><p class=skrip>Ini oyster kamu di atas bara!</p><img class=foto src=\\\"\" + d.fotoBakar + \"\\\" alt=\\\"Foto pesanan kamu saat dibakar\\\"></section>\" : \"\") +\n" +
  "    \"<section class=kartu><h2 class=judul><span>Pesanan kamu</span></h2><div class=menu-pesanan>\" + (aman(d.menu) || \"<span class=redup>Lihat struk di bawah</span>\") + \"</div>\" +\n" +
  "    \"<details><summary>Lihat bukti pembayaran</summary><img class=foto src=\\\"\" + d.fotoStruk + \"\\\" alt=\\\"Struk pembayaran\\\"></details></section>\";\n" +
  "}\n" +
  "\n" +
  "// ---------- penilaian bintang kasir ----------\n" +
  "function kotakNilai(d) {\n" +
  "  if (!d.bolehNilai) return \"\";\n" +
  "  var siapa = d.kasir ? \"kasir kami, <b>\" + aman(d.kasir) + \"</b>\" : \"kasir kami\";\n" +
  "  if (d.rating) {\n" +
  "    return \"<section class=\\\"kartu nilai\\\"><h2 class=judul><span>Terima kasih!</span></h2><p>Kamu memberi \" + siapa + \" <b class=bintang-teks>\" + \"★★★★★\".slice(0, d.rating) + \"<span class=redup>\" + \"★★★★★\".slice(d.rating) + \"</span></b></p>\" +\n" +
  "      (d.ulasan ? \"<p class=redup>“\" + aman(d.ulasan) + \"”</p>\" : \"\") + \"<button class=\\\"kecil abu\\\" onclick=\\\"ubahNilai()\\\">Ubah penilaian</button></section>\";\n" +
  "  }\n" +
  "  var b = \"\";\n" +
  "  for (var i = 1; i <= 5; i++) b += \"<button type=button class=\\\"bintang\" + (i <= pilihBintang ? \" nyala\" : \"\") + \"\\\" aria-label=\\\"\" + i + \" bintang\\\" onclick=\\\"pilih(\" + i + \")\\\">★</button>\";\n" +
  "  var label = [\"\", \"Buruk\", \"Kurang\", \"Cukup\", \"Baik\", \"Sempurna!\"][pilihBintang] || \"Ketuk bintang\";\n" +
  "  return \"<section class=\\\"kartu nilai\\\"><h2 class=judul><span>Nilai pelayanan</span></h2><p>Bagaimana pelayanan \" + siapa + \"?</p>\" +\n" +
  "    \"<div class=baris-bintang>\" + b + \"</div><p class=label-bintang id=labelBintang>\" + label + \"</p>\" +\n" +
  "    \"<label for=ulasan>Ceritakan pengalamanmu (opsional)</label><textarea id=ulasan rows=3 maxlength=300 placeholder=\\\"Contoh: kasirnya ramah dan cepat\\\"></textarea><br><br>\" +\n" +
  "    \"<button class=kuning onclick=\\\"kirimBintang()\\\" \" + (pilihBintang ? \"\" : \"disabled\") + \" id=tombolNilai>Kirim penilaian</button><p class=redup id=infoNilai></p></section>\";\n" +
  "}\n" +
  "var dataTerakhir = null;\n" +
  "function gambarNilai(paksa) {\n" +
  "  var d = dataTerakhir; if (!d) return;\n" +
  "  var tanda = [d.bolehNilai, d.rating, d.ulasan, pilihBintang].join(\"|\");\n" +
  "  if (!paksa && tanda === tandaNilai) return;\n" +
  "  var ulasanLama = el(\"ulasan\") ? el(\"ulasan\").value : \"\";\n" +
  "  tandaNilai = tanda;\n" +
  "  el(\"nilai\").innerHTML = kotakNilai(d);\n" +
  "  if (el(\"ulasan\") && ulasanLama) el(\"ulasan\").value = ulasanLama;\n" +
  "}\n" +
  "function pilih(b) { pilihBintang = b; gambarNilai(true); }\n" +
  "function ubahNilai() { pilihBintang = dataTerakhir.rating || 0; dataTerakhir.rating = 0; gambarNilai(true); if (el(\"ulasan\")) el(\"ulasan\").value = dataTerakhir.ulasan || \"\"; }\n" +
  "function kirimBintang() {\n" +
  "  if (!pilihBintang) return;\n" +
  "  var u = el(\"ulasan\") ? el(\"ulasan\").value : \"\";\n" +
  "  el(\"tombolNilai\").disabled = true; el(\"infoNilai\").textContent = \"Mengirim...\";\n" +
  "  kirimNilai(pilihBintang, u, function () { dataTerakhir.rating = pilihBintang; dataTerakhir.ulasan = u; gambarNilai(true); },\n" +
  "    function (e) { el(\"tombolNilai\").disabled = false; el(\"infoNilai\").textContent = \"Gagal mengirim: \" + ((e && e.message) || e) + \". Coba lagi.\"; });\n" +
  "}\n" +
  "\n" +
  "function tampil(d) {\n" +
  "  if (!d.ada) { el(\"isi\").innerHTML = \"<section class=tiket><h2>Pesanan tidak ditemukan</h2><p>Mohon scan ulang QR dari layar kasir.</p></section>\"; return; }\n" +
  "  dataTerakhir = d;\n" +
  "  // Tiket (dengan animasi) digambar ulang hanya saat status berubah, supaya animasi tidak terulang dari awal.\n" +
  "  var tanda = d.status + \"|\" + d.nomor;\n" +
  "  if (tanda !== tandaTiket) { tandaTiket = tanda; el(\"tiketBox\").innerHTML = tiket(d); }\n" +
  "  var aktifAntri = d.status === \"MENUNGGU\" || d.status === \"DIBAKAR\";\n" +
  "  el(\"dipanggil\").textContent = d.nomorDipanggil ? \"#\" + d.nomorDipanggil : \"–\";\n" +
  "  el(\"didepan\").textContent = aktifAntri ? d.antrianDidepan : \"–\";\n" +
  "  var tIsi = [d.fotoBakar, d.menu, d.fotoStruk].join(\"|\");\n" +
  "  if (tIsi !== tandaIsi) { tandaIsi = tIsi; el(\"isi\").innerHTML = rincian(d); }\n" +
  "  gambarNilai(false);\n" +
  "  if (d.komplain) el(\"komplainLink\").href = d.komplain;\n" +
  "  if (d.status === \"SIAP\" && d.panggilKe !== terakhirPanggil) panggil(d);\n" +
  "  if (d.status !== \"SIAP\") berhenti();\n" +
  "  terakhirPanggil = d.status === \"SIAP\" ? d.panggilKe : terakhirPanggil;\n" +
  "  if (d.status === \"DIAMBIL\" || d.status === \"BATAL\") clearInterval(timer);\n" +
  "}";
var HTML_PESANAN = BADAN_PESANAN + '<script>var TOKEN="__TOKEN__";' + JS_PESANAN +
  'function muat(){google.script.run.withSuccessHandler(tampil).statusPesanan(TOKEN)}' +
  'function kirimNilai(b,u,ok,gagal){google.script.run.withSuccessHandler(ok).withFailureHandler(gagal).nilaiPesanan(TOKEN,b,u)}' +
  'var timer=setInterval(muat,5000);muat();</script>';
var HTML_KOMPLAIN =
  "<header>\n" +
  "<img src=\"__ASET__logo-putih.png\" alt=\"Cheesy Pen Shells\">\n" +
  "<div class=\"merek\">\n" +
  "<b>CHEESY PEN SHELLS</b>\n" +
  "<small>kami dengar, kami perbaiki</small>\n" +
  "</div>\n" +
  "</header>\n" +
  "<main style=\"max-width:560px\">\n" +
  "<div class=\"kartu\" id=\"form\">\n" +
  "<h2 class=\"judul\">\n" +
  "<span>Sampaikan keluhan</span>\n" +
  "</h2>\n" +
  "<p>Mohon maaf atas ketidaknyamanannya 🙏 Keluhan kamu langsung diterima pemilik Cheesy Pen Shells dan segera ditindaklanjuti.</p>\n" +
  "<label>Keluhan tentang</label>\n" +
  "<div class=\"pilihan\" id=\"kat\">\n" +
  "</div>\n" +
  "<label>Ceritakan detailnya</label>\n" +
  "<textarea id=\"detail\" rows=\"4\" placeholder=\"Contoh: oyster yang saya terima berbau, pesanan nomor 12\">\n" +
  "</textarea>\n" +
  "<label>Nama (opsional)</label>\n" +
  "<input id=\"nama\">\n" +
  "<label>No. WhatsApp (opsional, kalau ingin kami hubungi)</label>\n" +
  "<input id=\"kontak\" inputmode=\"tel\">\n" +
  "<br>\n" +
  "<br>\n" +
  "<button class=\"kuning\" onclick=\"kirim()\">Kirim keluhan</button>\n" +
  "<p id=\"pesan\" style=\"color:var(--merah)\">\n" +
  "</p>\n" +
  "</div>\n" +
  "<a class=\"ig\" href=\"https://www.instagram.com/cheesypenshells/\" target=\"_blank\" rel=\"noopener\">\n" +
  "<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" aria-hidden=\"true\">\n" +
  "<rect x=\"3\" y=\"3\" width=\"18\" height=\"18\" rx=\"5\"/>\n" +
  "<circle cx=\"12\" cy=\"12\" r=\"4\"/>\n" +
  "<circle cx=\"17.5\" cy=\"6.5\" r=\"1.2\" fill=\"currentColor\" stroke=\"none\"/>\n" +
  "</svg>\n" +
  "<span>\n" +
  "<small>Follow kami di Instagram</small>\n" +
  "<b>@cheesypenshells</b>\n" +
  "</span>\n" +
  "<em>Buka</em>\n" +
  "</a>\n" +
  "</main>\n" +
  "<script>\n" +
  "var KODE=\"__KODE__\",KAT=__KATEGORI__;\n" +
  "function el(i){return document.getElementById(i)}el(\"kat\").innerHTML=KAT.map(function(k,i){return \"<label><input type=radio name=kat value=\\\"\"+k+\"\\\"\"+(i===0?\" checked\":\"\")+\"> \"+k+\"</label>\"}).join(\"\");\n" +
  "function kirim(){var k=document.querySelector(\"input[name=kat]:checked\").value;el(\"pesan\").textContent=\"Mengirim...\";google.script.run.withSuccessHandler(function(){el(\"form\").innerHTML=\"<h2 class=judul><span>Terima kasih 🙏</span></h2><p>Keluhan kamu sudah kami terima dan langsung diteruskan ke pemilik Cheesy Pen Shells.</p>\"}).withFailureHandler(function(e){el(\"pesan\").textContent=e.message}).kirimKomplain({kode:KODE,kategori:k,detail:el(\"detail\").value,nama:el(\"nama\").value,kontak:el(\"kontak\").value})}\n" +
  "</script>";
var HTML_LAPOR =
  "<header>\n" +
  "<img src=\"__ASET__logo-putih.png\" alt=\"Cheesy Pen Shells\">\n" +
  "<div class=\"merek\">\n" +
  "<b>CHEESY PEN SHELLS</b>\n" +
  "<small>suara tim</small>\n" +
  "</div>\n" +
  "</header>\n" +
  "<main style=\"max-width:560px\">\n" +
  "<div class=\"kartu\" id=\"form\">\n" +
  "<h2 class=\"judul\">\n" +
  "<span>Lapor masalah / temuan</span>\n" +
  "</h2>\n" +
  "<p>Tulis jujur dan spesifik supaya cepat dibereskan. Foto boleh dilampirkan, informasi lokasi foto otomatis dihapus.</p>\n" +
  "<label>Kirim sebagai</label>\n" +
  "<div class=\"pilihan\" id=\"mode\">\n" +
  "<label><input type=\"radio\" name=\"mode\" value=\"anon\" checked onchange=\"ubahMode()\"> 🙈 Tanpa nama (anonim): PIC dan owner tidak tahu siapa pelapornya</label>\n" +
  "<label><input type=\"radio\" name=\"mode\" value=\"nama\" onchange=\"ubahMode()\"> 🙋 Pakai nama saya: PIC dan owner tahu siapa yang melapor</label>\n" +
  "</div>\n" +
  "<div id=\"kotakNama\" style=\"display:none\">\n" +
  "<label>Nama kamu</label>\n" +
  "<input id=\"nama\" list=\"daftarNama\" autocomplete=\"off\" placeholder=\"Pilih atau ketik namamu\">\n" +
  "<datalist id=\"daftarNama\">\n" +
  "</datalist>\n" +
  "</div>\n" +
  "<label>Bagian yang terkait</label>\n" +
  "<div class=\"pilihan\" id=\"bag\">\n" +
  "</div>\n" +
  "<label>Jenis masalah</label>\n" +
  "<div class=\"pilihan\" id=\"kat\">\n" +
  "</div>\n" +
  "<label>Ceritakan</label>\n" +
  "<textarea id=\"detail\" rows=\"4\" placeholder=\"Contoh: dua kantong oyster pecah di cooler box, cangkangnya retak sejak dari gudang\">\n" +
  "</textarea>\n" +
  "<label>Foto (opsional)</label>\n" +
  "<label class=\"tombol\" style=\"text-align:center\">📷 Ambil / pilih foto<input id=\"foto\" type=\"file\" accept=\"image/*\" style=\"display:none\" onchange=\"pilihFoto(this)\"></label>\n" +
  "<img id=\"pratinjau\" class=\"foto\" alt=\"\" style=\"display:none;margin-top:10px\">\n" +
  "<br>\n" +
  "<button class=\"kuning\" id=\"kirimTombol\" onclick=\"kirim()\">Kirim laporan anonim</button>\n" +
  "<p id=\"pesan\" style=\"color:var(--merah)\">\n" +
  "</p>\n" +
  "</div>\n" +
  "</main>\n" +
  "<script>\n" +
  "var KODE=\"__KODE__\",KAT=__KATEGORI__,BAG=__BAGIAN__,NAMA=__NAMA__,FOTO=\"\";\n" +
  "function el(i){return document.getElementById(i)}\n" +
  "el(\"daftarNama\").innerHTML=NAMA.map(function(n){return \"<option value=\\\"\"+n+\"\\\">\"}).join(\"\");\n" +
  "function ubahMode(){var n=document.querySelector(\"input[name=mode]:checked\").value===\"nama\";el(\"kotakNama\").style.display=n?\"block\":\"none\";el(\"kirimTombol\").textContent=n?\"Kirim laporan dengan nama\":\"Kirim laporan anonim\"}\n" +
  "el(\"bag\").innerHTML=BAG.map(function(k,i){return \"<label><input type=radio name=bag value=\\\"\"+k+\"\\\"\"+(i===BAG.length-1?\" checked\":\"\")+\"> \"+k+\"</label>\"}).join(\"\");\n" +
  "el(\"kat\").innerHTML=KAT.map(function(k,i){return \"<label><input type=radio name=kat value=\\\"\"+k+\"\\\"\"+(i===0?\" checked\":\"\")+\"> \"+k+\"</label>\"}).join(\"\");\n" +
  "function kecilkan(file,cb){var r=new FileReader();r.onload=function(){var g=new Image();g.onload=function(){var m=1280,s=Math.min(1,m/Math.max(g.width,g.height));var c=document.createElement(\"canvas\");c.width=g.width*s;c.height=g.height*s;c.getContext(\"2d\").drawImage(g,0,0,c.width,c.height);cb(c.toDataURL(\"image/jpeg\",0.72))};g.src=r.result};r.readAsDataURL(file)}\n" +
  "function pilihFoto(i){var f=i.files&&i.files[0];if(!f)return;kecilkan(f,function(d){FOTO=d;el(\"pratinjau\").src=d;el(\"pratinjau\").style.display=\"block\"})}\n" +
  "function kirim(){var b=document.querySelector(\"input[name=bag]:checked\").value,k=document.querySelector(\"input[name=kat]:checked\").value,dn=document.querySelector(\"input[name=mode]:checked\").value===\"nama\";el(\"pesan\").textContent=\"Mengirim...\";el(\"kirimTombol\").disabled=true;google.script.run.withSuccessHandler(function(){el(\"form\").innerHTML=\"<h2 class=judul><span>Terima kasih 🙏</span></h2><p>Laporanmu sudah diterima dan diteruskan ke PIC dan owner (\"+(dn?\"dengan namamu\":\"<b>tanpa nama pelapor</b>\")+\"). Terima kasih sudah berani bersuara.</p>\"}).withFailureHandler(function(e){el(\"kirimTombol\").disabled=false;el(\"pesan\").textContent=e.message}).kirimLaporanTim({kode:KODE,bagian:b,kategori:k,detail:el(\"detail\").value,foto:FOTO,denganNama:dn,nama:dn?el(\"nama\").value:\"\"})}\n" +
  "</script>";
// ==== AKHIR TAMPILAN ====
