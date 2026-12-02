// ============================================================
//  PENGATURAN USAHA & DAFTAR HARGA
//  Ubah angka di file ini untuk mengganti harga. Semua dalam Rupiah.
// ============================================================

const business = {
  name: process.env.BUSINESS_NAME || 'Cipatu',
  tagline: process.env.BUSINESS_TAGLINE || 'Laundry & perawatan sepatu',
  // Nomor WhatsApp admin/owner: pesanan baru dikirim customer ke nomor ini.
  // Format bebas (0812..., +62812..., 62812...)
  whatsapp: process.env.WHATSAPP_NUMBER || '085759728386',
  instagram: process.env.INSTAGRAM_HANDLE || '',
};

// Harga pembersihan berdasarkan bahan.
// min === max  -> harga tetap
// min  <  max  -> rentang, harga final ditentukan admin setelah cek foto
// min  === null -> ditentukan admin sepenuhnya
const materials = {
  kain: {
    label: 'Kain / Kanvas',
    desc: 'Sneakers kanvas, mesh, knit, bahan yang mudah dicuci',
    icon: '👟',
    min: 35000,
    max: 35000,
  },
  kulit: {
    label: 'Kulit (Leather)',
    desc: 'Sepatu kulit, pantofel, boots',
    icon: '🥾',
    min: 150000,
    max: 250000,
  },
  lainnya: {
    label: 'Lainnya / tidak yakin',
    desc: 'Tenang, kami bantu cek bahannya dari foto',
    icon: '🤔',
    min: null,
    max: null,
  },
};

// Jenis layanan (waktu pengerjaan). Biaya ini DITAMBAHKAN ke harga bahan.
const services = {
  reguler: { label: 'Reguler', days: 3, price: 30000, icon: '🧺', desc: 'Selesai maksimal 3 hari' },
  express: { label: 'Express', days: 1, price: 100000, icon: '⚡', desc: 'Selesai dalam 1 hari' },
};

const damageLevels = ['Tidak ada', 'Ringan', 'Sedang', 'Berat'];
const dirtLevels = ['Ringan', 'Sedang', 'Berat'];

const statuses = {
  baru: 'Baru masuk',
  dikonfirmasi: 'Harga dikirim',
  dikerjakan: 'Sedang dikerjakan',
  selesai: 'Selesai, siap diambil',
  diambil: 'Sudah diambil',
  batal: 'Dibatalkan',
};

module.exports = { business, materials, services, damageLevels, dirtLevels, statuses };
