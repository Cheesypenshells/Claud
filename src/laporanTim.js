// Laporan tim lewat QR/link (halaman Apps Script ?p=lapor&e=KODE, satu QR untuk setiap grup tim event).
// Karyawan melapor masalah/temuan (oyster pecah, bahan basi, alat rusak, dll.) + foto, dengan DUA pilihan: PAKAI NAMA atau ANONIM.
// Anonim = kolom Pelapor kosong dan tidak ada identitas lain; bot meneruskan ke PIC & owner dengan menyebut nama hanya kalau pelapor memilihnya.
import QRCode from 'qrcode';
import { waktuLokal } from './util.js';

const balas = (text) => [{ text }];
const baca = async (ctx, tab) => { try { return await ctx.store.all(tab); } catch { return []; } };
const nomor62 = (n) => String(n || '').replace(/\D/g, '').replace(/^0/, '62');
const sama = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();

export async function linkLapor(ctx, kode) {
  const atur = Object.fromEntries((await baca(ctx, 'Pengaturan')).map((p) => [p.kunci, p.nilai]));
  if (!atur.url_antrian) return '';
  return `${atur.url_antrian}?p=lapor${kode ? `&e=${encodeURIComponent(kode)}` : ''}`;
}
export const linkFoto = (id) => (id ? `https://drive.google.com/file/d/${id}/view` : '');

// #lapor (di grup tim / pengeluaran): kirim QR + link supaya tim bisa melapor tanpa nama.
export async function perintahLapor(ctx, event) {
  if (!event) return balas('⚠️ Ketik di grup event.');
  const link = await linkLapor(ctx, event.kode);
  if (!link) return balas('⚠️ Halaman laporan belum dipasang (Pengaturan: url_antrian kosong).');
  const png = await QRCode.toBuffer(link, { width: 640, margin: 2, color: { dark: '#22348C', light: '#FFFFFF' } });
  const teks = [`📣 *Lapor masalah / temuan ${event.kode}*`,
    'Scan QR ini (atau buka link) untuk melaporkan masalah: oyster pecah, bahan basi, alat rusak, kebersihan, sikap tim, dll. Boleh lampirkan foto.',
    'Kamu bebas memilih: *pakai nama* (PIC & owner tahu siapa yang melapor) atau *tanpa nama* (anonim, PIC & owner tidak tahu). Justru kami butuh suara kalian. 🙏', '', link].join('\n');
  return [{ text: teks, gambar: { buffer: png, namaFile: `lapor-${event.kode}.png` } }];
}

async function tujuan(ctx, event) {
  const [tim, karyawan] = await Promise.all([baca(ctx, 'Tim Event'), baca(ctx, 'Karyawan')]);
  const namaPic = tim.find((o) => o.kode_event === event?.kode && o.peran === 'PIC' && o.status !== 'BATAL')?.nama || event?.pic;
  const nomor = new Set([...(ctx.ownerIds || [])].map(nomor62));
  const pic = karyawan.find((k) => sama(k.nama, namaPic) && k.nomor_wa);
  if (pic) nomor.add(nomor62(pic.nomor_wa));
  return [...nomor];
}

// Bot (tiap menit): laporan BARU -> PIC & owner (chat pribadi), lalu DITERUSKAN. Tanpa identitas pelapor.
export async function tugasLaporanTim(ctx, sekarang = new Date()) {
  const rows = (await baca(ctx, 'Laporan Tim')).filter((r) => String(r.status).toUpperCase() === 'BARU');
  if (!rows.length) return [];
  const events = await baca(ctx, 'Event');
  const keluar = [];
  for (const r of rows) {
    const event = events.find((e) => e.kode === r.kode_event);
    const pelapor = String(r.pelapor || '').trim();
    const teks = [`${pelapor ? '📣' : '🙈'} *Laporan${pelapor ? '' : ' anonim'}${r.kode_event ? ` ${r.kode_event}` : ''}*`, pelapor ? `🙋 Pelapor: *${pelapor}*` : '🙈 Pelapor: anonim (sengaja tidak diketahui)', `👥 Bagian: ${r.bagian || '-'}`, `🗂️ ${r.kategori || 'Lainnya'}`,
      r.detail ? `💬 ${r.detail}` : '', r.foto ? `📷 Foto: ${linkFoto(r.foto)}` : '', `🕒 ${r.waktu}`, '',
      pelapor ? '_Mohon ditindaklanjuti. Setelah beres, ubah Status jadi SELESAI di tab Laporan Tim._'
        : '_Pelapor memilih anonim supaya berani bersuara. Mohon ditindaklanjuti; jangan mencari tahu siapa pelapornya. Setelah beres, ubah Status jadi SELESAI di tab Laporan Tim._'].filter((x) => x !== '').join('\n');
    for (const n of await tujuan(ctx, event)) keluar.push({ nomor: n, text: teks });
    await ctx.store.updateWhere('Laporan Tim', (x) => x.id === r.id && String(x.status).toUpperCase() === 'BARU', { status: 'DITERUSKAN', diteruskan: waktuLokal(sekarang) });
  }
  return keluar;
}
