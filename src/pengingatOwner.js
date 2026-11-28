// Bot yang aktif menanyakan ke owner (chat pribadi) apa yang masih menunggu, bukan owner yang harus ingat.
//  - Pagi hari terakhir event (jam 08.00): tim/kasir, penilaian harian, nilai jobdesk yang belum.
//  - Malam hari terakhir (jam 22.30, setelah closing): sisa bahan, loading out, omzet IO, penilaian hari ini.
// Setiap hal dicek dari data, jadi yang sudah beres tampil ✅ dan yang belum ⏳. Sekali per hari per event.
import { tanggalLokal } from './util.js';
import { STATUS } from './schema.js';
import { jumlahMenunggu } from './tindakKomplain.js';
import { perintahGajiBulan } from './gajiBulanan.js';

const jamWib = (d) => Number(d.toLocaleString('en-GB', { timeZone: 'Asia/Jakarta', hour: '2-digit', hour12: false }).slice(0, 2));
const menitWib = (d) => Number(d.toLocaleString('en-GB', { timeZone: 'Asia/Jakarta', minute: '2-digit' }));
const baca = async (ctx, tab) => { try { return await ctx.store.all(tab); } catch { return []; } };
const aktif = (r) => r.status !== STATUS.BATAL;
const tgl = (t) => `${Number(String(t).slice(8, 10))}/${Number(String(t).slice(5, 7))}`;
const centang = (ok) => (ok ? '✅' : '⏳');

// Perubahan tim Tegal yang sudah disepakati owner (28 Nov): dicek dari data, ditampilkan sampai beres.
const PERUBAHAN_TIM = {
  'TGL26-11': { berhenti: ['Alam', 'Imam'], pemanggang: 'Adit', kasir: 'Veri' },
};

async function barisTim(ctx, e) {
  const rencana = PERUBAHAN_TIM[e.kode];
  if (!rencana) return [];
  const tim = (await baca(ctx, 'Tim Event')).filter((o) => o.kode_event === e.kode && aktif(o));
  const sudahBerhenti = rencana.berhenti.filter((n) => tim.some((o) => o.nama === n && o.status === 'BERHENTI'));
  const okBerhenti = sudahBerhenti.length === rencana.berhenti.length;
  const okPemanggang = String(e.pemanggang || '') === rencana.pemanggang;
  const okKasir = String(e.kasir_antrian || '').split(',').pop().replace(/\s*\(\d+\)\s*$/, '').trim() === rencana.kasir;
  if (okBerhenti && okPemanggang && okKasir) return [`1️⃣ Tim & tugas ${e.kode}: ✅ sudah diatur`];
  return [
    `1️⃣ *Tim & tugas ${e.kode}* (di grup pengeluaran, urut):`,
    `   ${centang(okBerhenti)} #berhenti ${rencana.berhenti.join(' ')}`,
    `   ${centang(okPemanggang)} #pemanggang ${rencana.pemanggang}`,
    `   ${centang(okKasir)} #kasirnya ${rencana.kasir}`,
  ];
}

async function barisPenilaian(ctx, e, hariIni) {
  const nilai = (await baca(ctx, 'Nilai Harian')).filter((n) => n.kode_event === e.kode && aktif(n));
  const tanggal = [];
  for (let t = e.mulai; t <= hariIni && t <= e.selesai; t = new Date(new Date(`${t}T00:00:00Z`).getTime() + 86400000).toISOString().slice(0, 10)) tanggal.push(t);
  const belum = tanggal.filter((t) => t < hariIni && !nilai.some((n) => String(n.tanggal) === t));
  const lap = (await baca(ctx, 'Laporan Foto')).filter((l) => l.kode_event === e.kode && l.tahap === 'Loading in' && aktif(l) && !l.penilaian && l.tag !== 'bantu');
  const out = [];
  out.push(`2️⃣ *Penilaian ${e.kode}*:`);
  out.push(`   ${centang(!belum.length)} Penilaian harian${belum.length ? `: belum tanggal ${belum.map(tgl).join(', ')} (ketik *#nilaiharian*)` : ': semua hari sudah'}`);
  const kom = await jumlahMenunggu(ctx);
  if (kom) out.push(`   ⏳ Komplain pelanggan menunggu tindakan Anda: ${kom} (reply pertanyaan "Tindakan komplain": denda / turun nilai / teguran)`);
  out.push(`   ${centang(!lap.length)} Nilai jobdesk loading in${lap.length ? `: ${lap.length} belum (balas pertanyaan "Cek jobdesk" di chat ini)` : ': semua sudah'}`);
  return out;
}

export function teksPagi(e, baris) {
  return [`🌅 *Selamat pagi!* Hari terakhir ${e.kode} (${e.kota}). Yang masih menunggu Anda:`, '', ...baris, '',
    '3️⃣ *Nanti malam setelah closing*: sisa bahan (#sisa), laporan loading out, omzet IO. Saya ingatkan lagi jam 22.30.'].join('\n');
}

async function barisMalam(ctx, e, hariIni) {
  const sisa = (await baca(ctx, 'Bahan Event')).filter((b) => b.kode_event === e.kode && b.gerak === 'Kembali' && aktif(b));
  const omzet = (await baca(ctx, 'Omzet')).filter((o) => o.kode_event === e.kode && aktif(o) && String(o.tanggal) === hariIni);
  const out = (await baca(ctx, 'Laporan Foto')).filter((l) => l.kode_event === e.kode && l.tahap === 'Loading out' && aktif(l));
  const nilai = (await baca(ctx, 'Nilai Harian')).filter((n) => n.kode_event === e.kode && aktif(n) && String(n.tanggal) === hariIni);
  return [
    `${centang(sisa.length)} *Sisa bahan* ${sisa.length ? '(sudah tercatat)' : '- tulis di grup pengeluaran, satu bahan per baris, contoh:\n   #sisa\n   mozzarella 12 pack\n   bumbu garlic 5 pack\n   saus keju 3 kg\n   topping cumi 2,5 kantong'}`,
    `${centang(out.length)} *Loading out* ${out.length ? `(${out.length} laporan masuk; cek *#loadingout*)` : '- tim melapor foto (#bongkaratas, #bongkarbawah, #cuci, #alat, #koli, #stokakhir). Cek: *#loadingout*'}`,
    `${centang(omzet.length)} *Omzet hari ini* ${omzet.length ? '(sudah tercatat)' : '- kirim rekap IO (cash, EDC, total, 70%) ke grup pengeluaran'}`,
    ...((await jumlahMenunggu(ctx)) ? [`⏳ *Komplain menunggu tindakan*: ${await jumlahMenunggu(ctx)} (reply pertanyaan "Tindakan komplain")`] : []),
    `${centang(nilai.length)} *Penilaian harian hari ini* ${nilai.length ? '(sudah)' : '- ketik *#nilaiharian*'}`,
  ];
}

export async function tugasPengingatOwner(ctx, sekarang = new Date()) {
  const keluar = [];
  if (!ctx.sesi || !ctx.ownerIds?.size) return keluar;
  const hariIni = tanggalLokal(sekarang);
  const jam = jamWib(sekarang);
  const mnt = menitWib(sekarang);
  // Gajian bulanan: tanggal 1 jam 09.00 rincian gaji bulan lalu; tanggal 3 jam 08.00 pengingat hari gajian.
  const tgl = Number(hariIni.slice(8));
  if ((tgl === 1 && jam >= 9) || (tgl === 3 && jam >= 8)) {
    const [th, bl] = hariIni.split('-').map(Number);
    const bulanLalu = bl === 1 ? `${th - 1}-12` : `${th}-${String(bl - 1).padStart(2, '0')}`;
    const kunci = `ingatowner:gaji:${hariIni}`;
    if (!ctx.sesi.get(kunci)) {
      ctx.sesi.set(kunci, { kirim: true });
      try {
        const [r] = await perintahGajiBulan(ctx, {}, [bulanLalu], { isOwner: true });
        if (r?.text && !/^Belum ada/.test(r.text)) {
          const kepala = tgl === 1 ? '📅 *Gaji bulan lalu sudah bisa dihitung.* Gajian tanggal 3. Rinciannya:' : '📅 *Hari ini gajian (tanggal 3).* Rincian gaji bulan lalu:';
          for (const o of ctx.ownerIds) keluar.push({ nomor: o, text: `${kepala}\n\n${r.text}\n\n_Pakai *#gajian KODE* untuk rincian transfer per event (rekening, denda), dan *#denda daftar* untuk alasan potongan._` });
        }
      } catch { /* dicoba lagi di putaran berikutnya hari itu */ ctx.sesi.hapus(kunci); }
    }
  }
  const events = (await baca(ctx, 'Event')).filter((e) => e.status !== STATUS.BATAL && e.status !== 'SELESAI' && e.mulai && e.selesai === hariIni);
  for (const e of events) {
    if (jam >= 8 && !ctx.sesi.get(`ingatowner:pagi:${e.kode}:${hariIni}`)) {
      ctx.sesi.set(`ingatowner:pagi:${e.kode}:${hariIni}`, { kirim: true });
      const baris = [...(await barisTim(ctx, e)), ...(await barisPenilaian(ctx, e, hariIni))];
      for (const o of ctx.ownerIds) keluar.push({ nomor: o, text: teksPagi(e, baris) });
    }
    if ((jam > 22 || (jam === 22 && mnt >= 30)) && !ctx.sesi.get(`ingatowner:malam:${e.kode}:${hariIni}`)) {
      ctx.sesi.set(`ingatowner:malam:${e.kode}:${hariIni}`, { kirim: true });
      const baris = await barisMalam(ctx, e, hariIni);
      for (const o of ctx.ownerIds) keluar.push({ nomor: o, text: `🌙 *Penutupan ${e.kode}* — setelah closing, cek yang belum:\n\n${baris.join('\n')}\n\n_Kalau semua ✅, tinggal #gajian dan #rapor. Ketik *#rekap* untuk laba sementara._` });
    }
  }
  return keluar;
}
