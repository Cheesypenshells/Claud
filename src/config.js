// ============================================================
//  PENGATURAN USAHA & DAFTAR HARGA CIPATU
//  Ubah angka di file ini untuk mengganti harga. Semua dalam Rupiah,
//  tulis tanpa titik (35000, bukan 35.000).
//
//  Total = harga jenis cucian + tambahan bahan + tambahan tingkat kotor
//          + tambahan kecepatan + tambahan di luar jam operasional
// ============================================================

const business = {
  name: process.env.BUSINESS_NAME || 'Cipatu',
  tagline: process.env.BUSINESS_TAGLINE || 'Laundry & perawatan sepatu',
  // Nomor WhatsApp admin/owner: pesanan baru dikirim customer ke nomor ini.
  whatsapp: process.env.WHATSAPP_NUMBER || '085759728386',
  instagram: process.env.INSTAGRAM_HANDLE || '',
  hours: '09.00–17.00',
  maxDistanceKm: 10,
  cleaners: 'Octopus Shoes Cleaner & Collagen Shoes Cleaner',
};

// 1. Jenis cucian (harga dasar untuk kotor standar / level 1)
const categories = {
  crocs: {
    label: 'Crocs / Sandal',
    desc: 'Crocs, sandal, slide',
    icon: '🩴',
    price: 25000,
    needsMaterial: false, // tidak perlu memilih bahan
  },
  luar: {
    label: 'Sepatu – Cuci Luar',
    desc: 'Bagian luar: upper, midsole, dan sol',
    icon: '👟',
    price: 35000,
  },
  luardalam: {
    label: 'Sepatu – Cuci Luar Dalam',
    desc: 'Luar + bagian dalam, insole, dan tali',
    icon: '✨',
    price: 45000,
  },
};

// 2. Bahan yang bisa kami tangani (tambahan dari harga normal)
const materials = {
  mesh: { label: 'Mesh', add: 0 },
  knit: { label: 'Knit', add: 0 },
  canvas: { label: 'Canvas', add: 0 },
  suede: { label: 'Suede', add: 25000 },
  nubuck: { label: 'Nubuck', add: 50000 },
  leather: { label: 'Leather (Kulit)', add: 30000 },
};

// 3. Tingkat kotor. Ganti `image` dengan foto contoh asli,
//    misalnya taruh file di public/contoh/level-1.jpg lalu tulis '/static/contoh/level-1.jpg'
const dirtLevels = {
  1: { label: 'Level 1', title: 'Kotor standar', desc: 'Debu dan noda ringan', add: 0, image: '/static/contoh/level-1.svg' },
  2: { label: 'Level 2', title: 'Kotor cukup parah', desc: 'Noda menempel, sol kusam atau kena tanah', add: 10000, image: '/static/contoh/level-2.svg' },
  3: { label: 'Level 3', title: 'Kotor sangat parah', desc: 'Lumpur, noda tebal, kotor menyeluruh', add: 20000, image: '/static/contoh/level-3.svg' },
};

// 4. Kecepatan pengerjaan (days = batas maksimal, dipakai untuk estimasi selesai)
const services = {
  reguler: { label: 'Reguler', days: 3, daysText: '2–3 hari', price: 0, icon: '🧺' },
  instan: { label: 'Instan', days: 1, daysText: '1 hari', price: 75000, icon: '⚡' },
};

// 5. Waktu antar / ambil sepatu
const handovers = {
  jam: { label: 'Di jam operasional', desc: `Pukul ${business.hours}`, price: 0, icon: '🕘' },
  luar: { label: 'Di luar jam operasional', desc: `Sebelum 09.00 atau setelah 17.00, jarak maks. ${business.maxDistanceKm} km`, price: 25000, icon: '🌙', needsAddress: true },
};

// Untuk catatan admin saat cek sepatu
const damageLevels = ['Tidak ada', 'Ringan', 'Sedang', 'Berat'];

const statuses = {
  baru: 'Baru masuk',
  dikonfirmasi: 'Dikonfirmasi',
  dikerjakan: 'Sedang dikerjakan',
  selesai: 'Selesai, siap diambil',
  diambil: 'Sudah diambil',
  batal: 'Dibatalkan',
};

module.exports = { business, categories, materials, dirtLevels, services, handovers, damageLevels, statuses };
