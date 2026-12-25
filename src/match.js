import { kitchenAlerts } from './kitchen.js';

// Inti anti-fraud: mencocokkan pesanan dengan uang yang terbukti masuk.
export const WINDOW = 15 * 60 * 1000;

// Pasangkan pesanan dan uang bernominal sama, urut waktu, selisih maksimal WINDOW.
// Urut waktu (bukan "yang terdekat dulu") menjamin jumlah pasangan terbanyak,
// sehingga kasir tidak dituduh hanya karena salah urutan pencocokan.
export function pairByTime(orders, payments) {
  const pairs = [];
  const amounts = new Set(orders.map((o) => o.total));
  for (const amount of amounts) {
    const os = orders.filter((o) => o.total === amount).sort((a, b) => a.created_at - b.created_at);
    const ps = payments.filter((p) => p.amount === amount).sort((a, b) => a.paid_at - b.paid_at);
    for (let i = 0, j = 0; i < os.length && j < ps.length;) {
      const diff = ps[j].paid_at - os[i].created_at;
      if (diff < -WINDOW) j++;
      else if (diff > WINDOW) i++;
      else pairs.push([os[i++], ps[j++]]);
    }
  }
  return pairs;
}

// Dipanggil di dalam transaksi database.
export function rematch(db, tenantId) {
  const orders = (void_) => db.all(
    `SELECT * FROM orders o WHERE tenant_id = ? AND method = 'vendor' AND status = ?
     AND NOT EXISTS (SELECT 1 FROM payments p WHERE p.order_id = o.id)`, tenantId, void_ ? 'batal' : 'diklaim');
  const free = () => db.all(
    `SELECT * FROM payments WHERE tenant_id = ? AND source = 'impor' AND order_id IS NULL`, tenantId);
  const link = (o, p) => {
    db.run('UPDATE payments SET order_id = ? WHERE id = ?', o.id, p.id);
    if (o.status === 'diklaim' && o.total === p.amount)
      db.run(`UPDATE orders SET status = 'lunas', paid_at = ? WHERE id = ?`, p.paid_at, o.id);
  };
  let n = 0;
  // 1) nomor referensi yang dicatat kasir (nominal beda tetap ditautkan, lalu jadi peringatan)
  const byRef = new Map(free().map((p) => [p.ref.toLowerCase(), p]));
  for (const o of [...orders(false), ...orders(true)]) {
    const key = o.vendor_ref?.toLowerCase();
    const p = key && byRef.get(key);
    if (p) { link(o, p); byRef.delete(key); n++; }
  }
  // 2) nominal + waktu; pesanan batal hanya mendapat sisa uang yang tidak punya pesanan aktif
  for (const isVoid of [false, true])
    for (const [o, p] of pairByTime(orders(isVoid), free())) { link(o, p); n++; }
  return n;
}

const rp = (n) => 'Rp' + Math.abs(n).toLocaleString('id-ID');

// Peringatan dihitung dari data setiap kali dibuka, jadi hilang sendiri saat uangnya ternyata ada.
export function alerts(db, orgId, eventId) {
  const out = [];
  const add = (level, type, key, r, amount, text, unit = null) =>
    out.push({ level, type, key, tenant: r.tenant, user: r.user ?? null, code: r.code ?? null, at: r.at, amount, unit, text });

  for (const r of db.all(
    `SELECT o.*, t.name tenant, u.name user, o.created_at at FROM orders o
     JOIN tenants t ON t.id = o.tenant_id JOIN users u ON u.id = o.user_id
     WHERE o.org_id = ? AND t.event_id = ? AND o.status = 'diklaim'
     AND NOT EXISTS (SELECT 1 FROM payments p WHERE p.order_id = o.id)
     AND EXISTS (SELECT 1 FROM imports i WHERE i.tenant_id = o.tenant_id
                 AND o.created_at >= i.from_at AND o.created_at + ? <= i.to_at)`, orgId, eventId, WINDOW))
    add('tinggi', 'Uang tidak ditemukan', `hilang:${r.id}`, r, r.total,
      `Dicatat dibayar lewat QR vendor, tetapi tidak ada uang ${rp(r.total)} di laporan vendor sekitar waktu itu.`);

  for (const r of db.all(
    `SELECT o.*, p.amount got, t.name tenant, u.name user, o.created_at at FROM payments p
     JOIN orders o ON o.id = p.order_id JOIN tenants t ON t.id = o.tenant_id JOIN users u ON u.id = o.user_id
     WHERE o.org_id = ? AND t.event_id = ? AND p.status = 'masuk' AND p.amount <> o.total AND o.status <> 'batal'`, orgId, eventId))
    add('tinggi', 'Nominal berbeda', `nominal:${r.id}`, r, r.got - r.total,
      `Pesanan ${rp(r.total)}, uang yang masuk ${rp(r.got)}.`);

  for (const r of db.all(
    `SELECT p.*, t.name tenant, p.paid_at at FROM payments p JOIN tenants t ON t.id = p.tenant_id
     WHERE p.org_id = ? AND t.event_id = ? AND p.order_id IS NULL AND p.status = 'masuk'`, orgId, eventId))
    add('sedang', 'Uang tanpa pesanan', `yatim:${r.id}`, r, r.amount,
      `Ada uang masuk (ref ${r.ref}) yang tidak dicatat di kasir.`);

  for (const r of db.all(
    `SELECT s.*, t.name tenant, u.name user, s.closed_at at FROM shifts s
     JOIN tenants t ON t.id = s.tenant_id JOIN users u ON u.id = s.user_id
     WHERE s.org_id = ? AND t.event_id = ? AND s.closed_at IS NOT NULL AND s.counted <> s.expected`, orgId, eventId)) {
    const d = r.counted - r.expected;
    add(d < 0 ? 'tinggi' : 'sedang', d < 0 ? 'Kas kurang' : 'Kas lebih', `kas:${r.id}`, r, d,
      `Seharusnya ${rp(r.expected)}, dihitung ${rp(r.counted)}.`);
  }

  for (const r of db.all(
    `SELECT o.*, p.status pstatus, t.name tenant, COALESCE(v.name, u.name) user, COALESCE(o.void_at, o.created_at) at FROM orders o
     JOIN tenants t ON t.id = o.tenant_id JOIN users u ON u.id = o.user_id
     LEFT JOIN users v ON v.id = o.void_by LEFT JOIN payments p ON p.order_id = o.id
     WHERE o.org_id = ? AND t.event_id = ?
     AND (p.status = 'refund' OR (o.status = 'batal' AND (p.id IS NOT NULL OR o.paid_at IS NOT NULL)))`, orgId, eventId)) {
    if (r.pstatus === 'refund') add('sedang', 'Uang dikembalikan', `refund:${r.id}`, r, r.total, 'Pembayaran di-refund lewat gateway.');
    else add('sedang', 'Batal padahal dibayar', `batal:${r.id}`, r, r.total,
      `Pesanan dibatalkan tetapi uangnya sudah diterima. Alasan: ${r.void_reason ?? '-'}`);
  }

  kitchenAlerts(db, orgId, eventId, add);

  const seen = new Map(db.all(
    `SELECT r.*, u.name by FROM reviews r JOIN users u ON u.id = r.user_id WHERE r.org_id = ?`, orgId).map((r) => [r.key, r]));
  for (const a of out) {
    const r = seen.get(a.key);
    a.review = r ? { note: r.note, by: r.by, at: r.at } : null;
  }
  return out.sort((a, b) => (a.review ? 1 : 0) - (b.review ? 1 : 0) || (a.level === b.level ? b.at - a.at : a.level === 'tinggi' ? -1 : 1));
}
