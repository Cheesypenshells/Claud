const crypto = require('node:crypto');
const { categories, materials, dirtLevels, services, handovers } = require('./config');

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

// Rincian biaya dari pilihan pesanan. Hasil: { lines: [[label, rupiah]], total }
function calcPrice(o) {
  const c = categories[o.category];
  if (!c) return null;
  const lines = [[c.label, c.price]];
  if (c.needsMaterial !== false) {
    const m = materials[o.material];
    if (m && m.add) lines.push([`Bahan ${m.label}`, m.add]);
  }
  const d = dirtLevels[o.dirt_level];
  if (d && d.add) lines.push([`Kotor ${d.label} (${d.title.toLowerCase()})`, d.add]);
  const s = services[o.service];
  if (s && s.price) lines.push([`${s.label} (${s.daysText})`, s.price]);
  const h = handovers[o.handover];
  if (h && h.price) lines.push([h.label, h.price]);
  return { lines, total: lines.reduce((t, l) => t + l[1], 0) };
}

// Total akhir = harga hitungan + penyesuaian dari admin (boleh minus untuk diskon)
function finalTotal(order) {
  if (order.base_price == null) return null;
  return order.base_price + (order.extra_price || 0);
}

// Data harga untuk perhitungan langsung di browser
function priceTable() {
  const pick = (obj, key) => Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, v[key]]));
  return {
    categories: pick(categories, 'price'),
    noMaterial: Object.keys(categories).filter((k) => categories[k].needsMaterial === false),
    materials: pick(materials, 'add'),
    dirt: pick(dirtLevels, 'add'),
    services: pick(services, 'price'),
    handovers: pick(handovers, 'price'),
  };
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

module.exports = { esc, rupiah, calcPrice, finalTotal, priceTable, waNumber, waLink, orderCode, fmtDate, fmtDateTime, addDaysWIB };
