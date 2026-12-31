// Penanda "bot mentok / perlu admin" untuk chatbot pelanggan.
//  - serahKeAdmin: tandai chat pelanggan (bot diam sampai dibuka lagi) dan kirim pesan 🆘 ke owner berisi nomor, alasan, dan pesan terakhir.
//  - #cs (owner): daftar chat yang menunggu admin · #cs buka NOMOR: bot menjawab lagi di chat itu (setelah admin selesai membalas).
import { nomor62 } from './toko.js';

const KUNCI = 'cs:menunggu';
const JAM = 3600 * 1000;
export const BISU_JAM = 12;

export function daftarMenunggu(ctx) { return ctx.sesi?.get?.(KUNCI) || {}; }
function simpanDaftar(ctx, d) { ctx.sesi?.set?.(KUNCI, d); }

// Mengembalikan pesan untuk owner. Pemanggil bertugas membuat bot diam di chat pelanggan (isi sesi: bisu).
export function serahKeAdmin(ctx, nomor, { alasan, pesan, sekarang = Date.now() }) {
  const d = daftarMenunggu(ctx);
  d[nomor62(nomor)] = { sejak: d[nomor62(nomor)]?.sejak || sekarang, alasan, pesan: String(pesan || '').slice(0, 200) };
  simpanDaftar(ctx, d);
  return [...(ctx.ownerIds || [])].map((o) => ({
    nomor: o,
    text: [`🆘 *BOT MENTOK / PERLU ADMIN*`, `👤 Pelanggan: ${nomor62(nomor)} (wa.me/${nomor62(nomor)})`, `❓ ${alasan}`, pesan ? `💬 "${String(pesan).slice(0, 300)}"` : '',
      '', `Balas langsung ke pelanggan itu. Bot diam di chat tersebut selama ${BISU_JAM} jam. Kalau sudah selesai: *#cs buka ${nomor62(nomor)}* (bot menjawab lagi). Daftar yang menunggu: *#cs*`].filter(Boolean).join('\n'),
  }));
}

export function bukaCs(ctx, nomor) {
  const n = nomor62(nomor);
  const d = daftarMenunggu(ctx); const ada = Boolean(d[n]); delete d[n]; simpanDaftar(ctx, d);
  const s = ctx.sesi?.get?.(`cs:${n}`);
  if (s) ctx.sesi.set(`cs:${n}`, { ...s, bisu: 0 });
  return ada || Boolean(s?.bisu);
}

export function perintahCs(ctx, argumen, { isOwner }) {
  if (!isOwner) return [{ text: '⚠️ Perintah ini khusus owner.' }];
  const sub = String(argumen[0] || '').toLowerCase();
  if (/^(buka|lanjut|nyala|aktifkan)$/.test(sub)) {
    const n = nomor62(argumen[1] || '');
    if (!n) return [{ text: 'Format: *#cs buka 628123456789* (nomor pelanggan)' }];
    return [{ text: bukaCs(ctx, n) ? `✅ Bot menjawab lagi di chat ${n}.` : `ℹ️ Chat ${n} tidak sedang menunggu admin, bot sudah aktif di sana.` }];
  }
  const d = Object.entries(daftarMenunggu(ctx));
  if (!d.length) return [{ text: '✅ Tidak ada chat pelanggan yang menunggu admin.' }];
  const lama = (t) => { const j = Math.floor((Date.now() - t) / JAM); return j < 1 ? '<1 jam' : `${j} jam`; };
  return [{ text: ['🆘 *Chat pelanggan menunggu admin*', ...d.map(([n, x]) => `• ${n} · ${lama(x.sejak)} lalu\n   ${x.alasan}${x.pesan ? `\n   💬 "${x.pesan}"` : ''}\n   wa.me/${n}`), '', 'Selesai membalas? *#cs buka NOMOR* supaya bot menjawab lagi.'].join('\n') }];
}
