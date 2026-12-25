import crypto from 'node:crypto';
import { parseAmount, parseTime } from './csv.js';

export function midtrans(key, prod, baseUrl) {
  const base = baseUrl ?? (prod ? 'https://api.midtrans.com' : 'https://api.sandbox.midtrans.com');
  const call = async (method, path, body) => {
    const res = await fetch(base + path, {
      method, signal: AbortSignal.timeout(15000),
      headers: { Accept: 'application/json', 'Content-Type': 'application/json',
        Authorization: 'Basic ' + Buffer.from(key + ':').toString('base64') },
      body: body && JSON.stringify(body),
    });
    const data = await res.json();
    const code = Number(data.status_code ?? res.status);
    // 407 = transaksi kedaluwarsa, tetap jawaban status yang sah
    if (code >= 400 && code !== 407) throw new Error(`Midtrans ${code}: ${data.status_message ?? 'gagal'}`);
    return data;
  };
  return {
    async charge(code, total) {
      const r = await call('POST', '/v2/charge', {
        payment_type: 'qris', transaction_details: { order_id: code, gross_amount: total } });
      const url = r.actions?.find((a) => a.name.startsWith('generate-qr-code'))?.url;
      if (!url) throw new Error('Midtrans tidak mengirim gambar QR');
      return url;
    },
    status: async (code) => normalize(await call('GET', `/v2/${encodeURIComponent(code)}/status`)),
    validSignature(n) {
      const want = crypto.createHash('sha512')
        .update(`${n.order_id}${n.status_code}${n.gross_amount}${key}`).digest();
      const got = Buffer.from(String(n.signature_key ?? ''), 'hex');
      return got.length === want.length && crypto.timingSafeEqual(got, want);
    },
  };
}

function normalize(r) {
  const state = { settlement: 'masuk', capture: 'masuk', refund: 'refund', partial_refund: 'refund',
    expire: 'gagal', cancel: 'gagal', deny: 'gagal', failure: 'gagal' }[r.transaction_status] ?? 'menunggu';
  // Jam Midtrans selalu WIB
  return { state, ref: r.transaction_id, amount: parseAmount(r.gross_amount),
    at: parseTime(r.settlement_time ?? r.transaction_time ?? '', 7) ?? Date.now() };
}

export function applyGateway(db, order, r) {
  db.tx(() => {
    if (r.state === 'masuk' || r.state === 'refund') {
      if (!r.ref || !r.amount) throw new Error('Data pembayaran gateway tidak lengkap');
      // Notifikasi bisa datang dua kali atau tidak berurutan: refund tidak boleh kembali jadi "masuk".
      db.run(`INSERT INTO payments (org_id, tenant_id, order_id, source, ref, amount, paid_at, status)
              VALUES (?,?,?,'gateway',?,?,?,?)
              ON CONFLICT DO UPDATE SET status = CASE WHEN excluded.status = 'refund' THEN 'refund' ELSE status END`,
      order.org_id, order.tenant_id, order.id, r.ref, r.amount, r.at, r.state);
      if (r.amount === order.total)
        db.run(`UPDATE orders SET status = 'lunas', paid_at = ? WHERE id = ? AND status = 'menunggu'`, r.at, order.id);
    } else if (r.state === 'gagal') {
      db.run(`UPDATE orders SET status = 'batal', void_at = ?, void_reason = 'QR kedaluwarsa atau ditolak'
              WHERE id = ? AND status = 'menunggu'`, Date.now(), order.id);
    }
  });
}
