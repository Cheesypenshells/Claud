const crypto = require('node:crypto');
const { categories, materials, dirtLevels, services, handover } = require('./config');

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

// Rincian biaya SATU sepatu. Hasil: { lines: [[label, rupiah]], total } atau null
function calcItem(it) {
  const c = categories[it.category];
  if (!c) return null;
  const lines = [[c.label, c.price]];
  if (c.needsMaterial !== false) {
    const m = materials[it.material];
    if (m && m.add) lines.push([`Bahan ${m.label}`, m.add]);
  }
  const d = dirtLevels[it.dirt_level];
  if (d && d.add) lines.push([`Kotor ${d.label} (${d.title.toLowerCase()})`, d.add]);
  const s = services[it.service];
  if (s && s.price) lines.push([`${s.label} (${s.daysText})`, s.price]);
  return { lines, total: lines.reduce((t, l) => t + l[1], 0) };
}

// Jam 'HH:MM' di luar jam operasional?
function isAfterHours(time) {
  const m = /^(\d{2}):(\d{2})/.exec(time || '');
  if (!m) return false;
  const mins = Number(m[1]) * 60 + Number(m[2]);
  return mins < handover.openHour * 60 || mins > handover.closeHour * 60;
}

// Total pesanan = semua sepatu + biaya luar jam (sekali)
function calcOrder(pickupAt, items) {
  const per = items.map((it) => calcItem(it)?.total || 0);
  const fee = isAfterHours((pickupAt || '').slice(11)) ? handover.afterHoursFee : 0;
  return { per, fee, total: per.reduce((a, b) => a + b, 0) + fee };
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
    open: handover.openHour,
    close: handover.closeHour,
    fee: handover.afterHoursFee,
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

// Waktu sekarang di WIB: { date: 'YYYY-MM-DD', time: 'HH:MM', stamp: 'YYYY-MM-DD HH:MM' }
function nowWIB() {
  const iso = new Date(Date.now() + 7 * 3600 * 1000).toISOString();
  return { date: iso.slice(0, 10), time: iso.slice(11, 16), stamp: `${iso.slice(0, 10)} ${iso.slice(11, 16)}` };
}

// Tanggal 'YYYY-MM-DD' + n hari
function addDays(date, n) {
  const d = new Date(date + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
function addDaysWIB(n) {
  return addDays(nowWIB().date, n);
}

// Selisih hari dari hari ini (WIB): -1 = kemarin, 0 = hari ini, 1 = besok
function daysFromToday(date) {
  if (!date) return null;
  return Math.round((Date.parse(date.slice(0, 10) + 'T00:00:00Z') - Date.parse(nowWIB().date + 'T00:00:00Z')) / 86400000);
}

const shortDateFmt = new Intl.DateTimeFormat('id-ID', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
function fmtShortDate(date) {
  if (!date) return '';
  return shortDateFmt.format(new Date(date.slice(0, 10) + 'T00:00:00Z'));
}
function fmtPickup(stamp) {
  if (!stamp) return '-';
  return `${fmtDate(stamp.slice(0, 10))}, pukul ${stamp.slice(11, 16).replace(':', '.')}`;
}

module.exports = { esc, rupiah, calcItem, calcOrder, isAfterHours, finalTotal, priceTable, waNumber, waLink, orderCode, fmtDate, fmtDateTime, fmtShortDate, fmtPickup, nowWIB, addDays, addDaysWIB, daysFromToday };
