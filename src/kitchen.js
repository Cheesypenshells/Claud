// Membandingkan yang dipesan dengan yang dimasak: dari hitungan stok dan dari kamera.
const MIN = 60000;
const GRACE = 3 * MIN;        // karyawan bisa menekan tombol sedikit terlambat
const EXTRA_NEAR = 30 * MIN;  // catatan "di luar pesanan" menjelaskan kelebihan di sekitar waktu itu
const EPISODE_GAP = 10 * MIN; // kelebihan yang berdekatan dianggap satu kejadian

// Masa di antara dua hitungan stok: terpakai = awal + datang - sisa.
export function stockPeriods(db, col, id) {
  const rows = db.all(
    `SELECT s.*, m.name material, t.name tenant, u.name user FROM stock s JOIN materials m ON m.id = s.material_id
     JOIN tenants t ON t.id = s.tenant_id JOIN users u ON u.id = s.user_id WHERE ${col} = ? ORDER BY s.id`, id);
  const open = new Map(), out = [];
  for (const r of rows) {
    const o = open.get(r.material_id);
    if (r.kind === 'masuk') { if (o) o.incoming += r.pieces; continue; }
    if (o) {
      const { n: sold } = db.get(
        `SELECT COALESCE(SUM(i.qty * i.pieces), 0) n FROM order_items i JOIN orders x ON x.id = i.order_id
         WHERE x.tenant_id = ? AND i.material_id = ? AND x.cook_end > ? AND x.cook_end <= ?`, r.tenant_id, r.material_id, o.at, r.at);
      const { n: extra } = db.get('SELECT COALESCE(SUM(pieces), 0) n FROM extras WHERE material_id = ? AND at > ? AND at <= ?', r.material_id, o.at, r.at);
      const used = o.pieces + o.incoming - r.pieces;
      out.push({ id: r.id, tenant: r.tenant, material: r.material, user: r.user, from: o.at, at: r.at, used, sold, extra, diff: used - sold - extra });
    }
    open.set(r.material_id, { at: r.at, pieces: r.pieces, incoming: 0 });
  }
  return out.sort((a, b) => a.at - b.at);
}

// Kamera melihat lebih banyak daripada pesanan yang sedang dimasak. Satu hitungan yang
// meleset diabaikan: kelebihan harus terlihat minimal dua kali berturut-turut.
export function cameraEpisodes(db, orgId, eventId) {
  const rows = db.all(
    `SELECT s.*, c.name camera, c.tenant_id, t.name tenant, m.name material FROM sightings s JOIN cameras c ON c.id = s.camera_id
     JOIN tenants t ON t.id = c.tenant_id JOIN materials m ON m.id = s.material_id
     WHERE t.org_id = ? AND t.event_id = ? AND s.pieces > 0 ORDER BY s.camera_id, s.material_id, s.at, s.id`, orgId, eventId);
  const episodes = [];
  let cur = null;
  for (const s of rows) {
    const active = db.all(
      `SELECT x.queue_no, SUM(i.qty * i.pieces) n, u.name cook FROM orders x JOIN order_items i ON i.order_id = x.id JOIN users u ON u.id = x.cook_by
       WHERE x.tenant_id = ? AND i.material_id = ? AND x.cook_start <= ? AND COALESCE(x.cook_end, x.void_at, ?) >= ?
       GROUP BY x.id`, s.tenant_id, s.material_id, s.at + GRACE, s.at, s.at - GRACE);
    const { n: extra } = db.get('SELECT COALESCE(SUM(pieces), 0) n FROM extras WHERE material_id = ? AND at BETWEEN ? AND ?', s.material_id, s.at - EXTRA_NEAR, s.at + EXTRA_NEAR);
    const ordered = active.reduce((t, a) => t + a.n, 0), over = s.pieces - ordered - extra;
    const same = cur && cur.camera_id === s.camera_id && cur.material_id === s.material_id && s.at - cur.last <= EPISODE_GAP;
    if (over <= 0) { if (same) cur = null; continue; }
    if (!same) { cur = { ...s, count: 0, over: 0, last: s.at }; episodes.push(cur); }
    cur.count++; cur.last = s.at;
    if (over > cur.over) Object.assign(cur, { over, seen: s.pieces, ordered, extra, cooks: [...new Set(active.map((a) => a.cook))].join(', ') });
  }
  return episodes.filter((e) => e.count >= 2);
}

export function kitchenAlerts(db, orgId, eventId, add) {
  for (const s of stockPeriods(db, 't.event_id', eventId)) if (s.diff)
    add(s.diff > 0 ? 'tinggi' : 'sedang', s.diff > 0 ? 'Stok terpakai lebih banyak' : 'Stok terpakai kurang', `stok:${s.id}`, s, s.diff,
      `${s.material} terpakai ${s.used} biji: ${s.sold} untuk pesanan, ${s.extra} dicatat di luar pesanan, ${Math.abs(s.diff)} ${s.diff > 0 ? 'tidak ada catatannya' : 'lebih sedikit dari seharusnya'}.`, s.material);
  for (const e of cameraEpisodes(db, orgId, eventId))
    add('tinggi', 'Masak lebih dari pesanan', `kamera:${e.id}`, { ...e, user: e.cooks || null }, e.over,
      `${e.camera} melihat ${e.seen} ${e.material} dimasak, sedangkan pesanan yang sedang dimasak ${e.ordered} biji${e.extra ? ` dan catatan di luar pesanan ${e.extra}` : ''}. Cek rekaman sekitar waktu ini.`, e.material);
}
