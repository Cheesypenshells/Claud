// #tugas mengikuti fase event:
//   sebelum hari pertama  = LOADING IN  (jobdesk loading in + centang siapa yang sudah mengumpulkan laporan)
//   hari event            = TUGAS HARIAN (pembagian bagian + status laporan tiap bagian)
//   setelah hari terakhir = LOADING OUT (jobdesk loading out + centang laporan)
// Di hari terakhir setelah closing (#bersih sudah masuk) loading out ikut ditampilkan.
// Centang (✅) = sudah dikirim lewat hashtag; ❌ = belum. Ringkasan di bawah menyebut siapa yang belum mengumpulkan.
// Boleh dipaksa: #tugas loadingin · #tugas harian · #tugas loadingout.

import { STATUS } from './schema.js';
import { tanggalLokal, waktuLokal } from './util.js';
import { teksStatus, BUTIR } from './laporanFoto.js';
import { perintahTugas, bagiTugas, dataTim, kasirEvent, tglPendek, BAGIAN, tugasHariIni } from './tugasHarian.js';

const balas = (text) => [{ text }];
const sama = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();

export function faseHari(event, tanggal) {
  if (event.mulai && tanggal < event.mulai) return 'loadingin';
  if (event.selesai && tanggal > event.selesai) return 'loadingout';
  return 'harian';
}

// Dari teks checklist (laporanFoto.teksStatus): hitung ✅/❌ dan siapa yang belum (👷 nama) -> ringkasan.
export function ringkasChecklist(teks) {
  const baris = String(teks).split('\n').filter((b) => /^(✅|❌)/.test(b));
  const sudah = baris.filter((b) => b.startsWith('✅')).length;
  const belumPer = new Map();
  for (const b of baris.filter((x) => x.startsWith('❌'))) {
    const tag = (b.match(/#(\w+)/) || [])[1] || '';
    const pj = (b.match(/👷\s*([^🤝\n]+)/) || [])[1];
    for (const n of (pj || 'PIC/owner').split(',').map((x) => x.trim()).filter(Boolean)) {
      belumPer.set(n, [...(belumPer.get(n) || []), tag ? `#${tag}` : b.replace(/^❌\s*/, '').split('→')[0].trim()]);
    }
  }
  const belum = [...belumPer].map(([n, t]) => `${n} (${[...new Set(t)].join(', ')})`);
  const jumlah = baris.length;
  return `\n📊 *Selesai ${sudah}/${jumlah}*${belum.length ? `\n⏳ *Belum mengumpulkan:* ${belum.join(' · ')}` : '\n🎉 Semua sudah mengumpulkan!'}`;
}

async function checklistFase(ctx, event, fase, tanggal) {
  const teks = await teksStatus(ctx, event, fase, tanggal);
  return `${teks}${ringkasChecklist(teks)}`;
}

// Hari event: laporan wajib tiap bagian + siapa yang sudah/belum mengirim.
async function statusBagian(ctx, event, tanggal, daftar) {
  const rows = (await ctx.store.all('Laporan Foto')).filter((r) => r.kode_event === event.kode && r.status === STATUS.OK && r.tanggal === tanggal);
  const belum = [];
  const baris = [];
  for (const [bagian, def] of Object.entries(BAGIAN)) {
    const orang = daftar.filter((d) => d.bagian === bagian).map((d) => d.nama);
    if (!orang.length) continue;
    const per = def.laporan.map((tag) => {
      const butir = BUTIR.find((b) => b.tag === tag);
      const milik = rows.filter((r) => r.tag === tag);
      const perlu = butir?.ulang || 1;
      if (milik.length >= perlu) return `✅ #${tag} ${milik.map((r) => r.jam).filter(Boolean).join('/')}`;
      belum.push(...orang.map((n) => `${n} (#${tag})`));
      return `❌ #${tag}${perlu > 1 ? ` (${milik.length}/${perlu})` : ''}`;
    });
    baris.push(`${def.ikon} ${bagian} – ${[...new Set(orang)].join(', ')}: ${per.join(' · ')}`);
  }
  if (!baris.length) return '';
  const ringkas = belum.length ? `\n⏳ *Belum mengumpulkan:* ${[...new Set(belum)].join(' · ')}` : '\n🎉 Semua bagian sudah mengumpulkan laporan!';
  return `\n\n✅ *STATUS LAPORAN HARI INI*\n${baris.join('\n')}${ringkas}`;
}

export async function perintahTugasFase(ctx, pesan, event, argumen = '') {
  if (!event) return balas('⚠️ Ketik di grup event.');
  const tanggal = tanggalLokal(pesan.waktu);
  const minta = String(argumen || '').toLowerCase().replace(/\s+/g, '');
  const paksa = /^(loadingin|loadin)$/.test(minta) ? 'loadingin' : /^(harian|hari)$/.test(minta) ? 'harian' : /^(loadingout|loadout)$/.test(minta) ? 'loadingout' : '';
  const fase = paksa || faseHari(event, tanggal);

  if (fase === 'loadingin') {
    const anggota = await dataTim(ctx, event);
    const bagi = bagiTugas(anggota, { kasir: kasirEvent(event), pemanggang: event.pemanggang });
    const per = (b) => bagi.filter((d) => d.bagian === b).map((d) => d.nama).join(', ') || '–';
    const pratinjau = anggota.length && event.mulai
      ? `\n\n📅 *Tugas harian* mulai ${tglPendek(event.mulai)} (tetap sampai event selesai):\n🧾 ${per('Kasir')} kasir · 🔥 ${per('Pemanggang')} pemanggang · 🍽️ ${per('Plating')} plating · 🦪 ${per('Getok')} getok`
      : '';
    return balas(`🚚 *TUGAS LOADING IN*\n${await checklistFase(ctx, event, 'loadingin', tanggal)}${pratinjau}\n\n_✅ = sudah dikirim lewat hashtag · ❌ = belum._`);
  }

  if (fase === 'loadingout') {
    return balas(`📦 *TUGAS LOADING OUT*\n${await checklistFase(ctx, event, 'loadingout', tanggal)}\n\n_✅ = sudah dikirim lewat hashtag · ❌ = belum._`);
  }

  // Hari event
  const hasil = await perintahTugas(ctx, pesan, event);
  const daftar = await tugasHariIni(ctx, event, tanggal);
  let teks = hasil[0].text + (await statusBagian(ctx, event, tanggal, daftar));
  const hariTerakhir = event.selesai && tanggal === event.selesai;
  if (hariTerakhir && !paksa) {
    const closing = (await ctx.store.all('Laporan Foto')).some((r) => r.kode_event === event.kode && r.status === STATUS.OK && r.tanggal === tanggal && r.tag === 'bersih');
    if (closing) teks += `\n\n📦 *TUGAS LOADING OUT*\n${await checklistFase(ctx, event, 'loadingout', tanggal)}`;
  }
  return balas(teks);
}
