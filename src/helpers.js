const crypto = require('node:crypto');
const { materials, services } = require('./config');

function esc(v) {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const rupiahFmt = new Intl.NumberFormat('id-ID');
function rupiah(n) {
  return 'Rp' + rupiahFmt.format(n);
}

function priceRange(min, max) {
  if (min == null) return 'Ditentukan setelah dicek';
  if (min === max) return rupiah(min);
  return `${rupiah(min)} – ${rupiah(max)}`;
}

// Estimasi awal untuk customer: harga bahan + biaya layanan
function estimate(materialKey, serviceKey) {
  const m = materials[materialKey];
  const s = services[serviceKey];
  if (!m || !s) return null;
  if (m.min == null) return { text: `Bahan dicek dulu + ${rupiah(s.price)} layanan`, min: null, max: null };
  return { text: priceRange(m.min + s.price, m.max + s.price), min: m.min + s.price, max: m.max + s.price };
}

function finalTotal(order) {
  if (order.material_price == null) return null;
  const s = services[order.service];
  return order.material_price + (order.extra_price || 0) + (s ? s.price : 0);
}

// Ubah nomor HP Indonesia menjadi format wa.me (62xxxx)
function waNumber(phone) {
  let d = String(phone || '').replace(/\D/g, '');
  if (d.startsWith('0')) d = '62' + d.slice(1);
  else if (d.startsWith('8')) d = '62' + d;
  return d;
}

function waLink(phone, text) {
  const n = waNumber(phone);
  if (!n) return null;
  return `https://wa.me/${n}?text=${encodeURIComponent(text)}`;
}

// Kode pesanan acak, mudah dibaca (tanpa 0/O/1/I)
function orderCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(8);
  let s = '';
  for (const b of bytes) s += chars[b % chars.length];
  return `SP-${s.slice(0, 4)}-${s.slice(4)}`;
}

const dateFmt = new Intl.DateTimeFormat('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Jakarta' });
const dateTimeFmt = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' });

function fmtDate(isoDate) {
  if (!isoDate) return '';
  return dateFmt.format(new Date(isoDate + 'T12:00:00+07:00'));
}
function fmtDateTime(sqliteUtc) {
  if (!sqliteUtc) return '';
  return dateTimeFmt.format(new Date(sqliteUtc.replace(' ', 'T') + 'Z'));
}

// Tanggal hari ini (WIB) + n hari, format YYYY-MM-DD
function addDaysWIB(n) {
  const now = new Date(Date.now() + 7 * 3600 * 1000);
  now.setUTCDate(now.getUTCDate() + n);
  return now.toISOString().slice(0, 10);
}

module.exports = { esc, rupiah, priceRange, estimate, finalTotal, waNumber, waLink, orderCode, fmtDate, fmtDateTime, addDaysWIB };
