// Membaca laporan transaksi (CSV) dari vendor pembayaran mana pun.

export function parseCsv(text) {
  text = text.replace(/^\uFEFF/, '');
  const first = text.split(/\r?\n/).find((l) => l.trim()) ?? '';
  const delim = [',', ';', '\t'].map((d) => [first.split(d).length, d]).sort((a, b) => b[0] - a[0])[0][1];
  const rows = [];
  let row = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') { cell += '"'; i++; }
      else quoted = false;
    } else if (c === '"' && cell === '') quoted = true;
    else if (c === delim) { row.push(cell.trim()); cell = ''; }
    else if (c === '\n') { row.push(cell.trim()); rows.push(row); row = []; cell = ''; }
    else if (c !== '\r') cell += c;
  }
  row.push(cell.trim());
  rows.push(row);
  const filled = rows.filter((r) => r.some((x) => x !== ''));
  return { headers: filled[0] ?? [], rows: filled.slice(1) };
}

const NAMES = {
  time: ['waktu transaksi', 'tanggal transaksi', 'transaction time', 'transaction date', 'settlement time', 'paid at', 'waktu', 'tanggal', 'datetime', 'date', 'time'],
  amount: ['gross amount', 'nominal transaksi', 'jumlah transaksi', 'transaction amount', 'nominal', 'amount', 'jumlah', 'total'],
  ref: ['transaction id', 'id transaksi', 'no referensi', 'nomor referensi', 'reference id', 'reference number', 'rrn', 'referensi', 'reference', 'ref', 'order id'],
  status: ['transaction status', 'status transaksi', 'status'],
};
export function guessColumns(headers) {
  const norm = headers.map((h) => h.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim());
  return Object.fromEntries(Object.entries(NAMES).map(([k, names]) => {
    for (const n of names) if (norm.includes(n)) return [k, norm.indexOf(n)];
    return [k, -1];
  }));
}

// "25.000", "25,000.00", "Rp 25.000,00", "25000" -> 25000. Pecahan rupiah selain nol ditolak.
export function parseAmount(s) {
  s = String(s).replace(/^\s*(rp\.?|idr)\s*/i, '').replace(/\s/g, '').replace(/,-$/, '');
  const m = s.match(/^(\d{1,3}(?:([.,])\d{3})(?:\2\d{3})*|\d+)(?:([.,])(\d{1,2}))?$/);
  if (!m || (m[2] && m[2] === m[3]) || (m[4] && Number(m[4]) !== 0)) return null;
  const n = Number(m[1].replace(/[.,]/g, ''));
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

// Tanpa zona waktu di teksnya, jam dianggap jam lokal event (tz = 7/8/9).
export function parseTime(s, tz) {
  s = String(s).trim();
  let y, mo, d, rest;
  let m = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(.*)$/);
  if (m) [, y, mo, d, rest] = m;
  else if ((m = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})(.*)$/))) [, d, mo, y, rest] = m;
  else return null;
  const t = rest.match(/^(?:,?\s+|T)(\d{1,2})[:.](\d{2})(?:[:.](\d{2})(?:\.\d+)?)?\s*(Z|[+-]\d{2}:?\d{2}|WIB|WITA|WIT)?$/i);
  if (!t) return null;
  const [, h, mi, se = '0', z] = t;
  let offset = tz * 60;
  if (z) {
    const named = { Z: 0, WIB: 420, WITA: 480, WIT: 540 }[z.toUpperCase()];
    offset = named ?? (z[0] === '-' ? -1 : 1) * (Number(z.slice(1, 3)) * 60 + Number(z.slice(-2)));
  }
  const ms = Date.UTC(y, mo - 1, d, h, mi, se);
  const back = new Date(ms);
  if (back.getUTCMonth() !== mo - 1 || back.getUTCDate() !== Number(d) || h > 23 || mi > 59 || se > 59) return null;
  return ms - offset * 60000;
}

const OK = new Set(['success', 'successful', 'sukses', 'berhasil', 'settlement', 'settled', 'paid', 'completed', 'complete', 'lunas', 'selesai', 'capture', 'captured']);

export function readTransactions(text, map, tz) {
  const { rows } = parseCsv(text);
  const good = [], skipped = [];
  rows.forEach((r, i) => {
    const skip = (why) => skipped.push({ line: i + 2, why });
    if (map.status >= 0 && !OK.has((r[map.status] ?? '').toLowerCase()))
      return skip(`status "${r[map.status] ?? ''}" bukan transaksi berhasil`);
    const ref = r[map.ref], amount = parseAmount(r[map.amount] ?? ''), at = parseTime(r[map.time] ?? '', tz);
    if (!ref) return skip('nomor referensi kosong');
    if (!amount) return skip(`nominal "${r[map.amount] ?? ''}" tidak terbaca`);
    if (!at) return skip(`waktu "${r[map.time] ?? ''}" tidak terbaca (perlu tanggal dan jam)`);
    good.push({ ref, amount, at });
  });
  return { good, skipped };
}
