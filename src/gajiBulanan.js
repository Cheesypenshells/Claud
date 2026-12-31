// Gaji bulanan karyawan tetap (per bulan kalender dari tanggal mulai event):
//   Gaji pokok Rp 2,5 jt PASTI diterima; denda/potongan dikurangkan dari gaji pokok.
//   Penghasilan event = total hari kerja x upah harian tetap (bawaan Rp 150.000, Pengaturan upah_harian_tetap).
//   Kalau penghasilan event > gaji pokok -> SURPLUS (tanda hijau) -> "bonus bulanan" (dibayar sebagai tambahan, dengan catatan).
//   Bonus lain: bonus event (omzet), bonus kerajinan absensi, bonus kinerja bagus (reward bulanan KPI). Semua diberi catatan.
import { PERAN } from './parsers.js';
import { daftarPotongan } from './potongan.js';
import { rekapBulanKPI } from './kpi.js';
import { aturBonus, upahSeniorHarian } from './bonusKerajinan.js';
import { namaBulan, rupiah, bulanDominan } from './util.js';

const sama = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();

export function gajiBulanan(hasil, bahan = {}, atur = {}) {
  const a = bahan.aturBonus || aturBonus(atur);
  const peta = new Map();
  for (const r of hasil) {
    const bulan = bulanDominan(r.event.mulai, r.event.selesai);
    if (!/^\d{4}-\d{2}$/.test(bulan)) continue;
    const senior = r.barisTim.filter((x) => x.peran === PERAN.TETAP && !x.owner && !x.catatanGaji);
    const upahHari = upahSeniorHarian(senior.length, a);
    for (const o of senior) {
      const kunci = `${bulan}|${String(o.nama).trim().toLowerCase()}`;
      const d = peta.get(kunci) || { bulan, nama: o.nama, events: [], hari: 0, penghasilan: 0, potongan: 0, kerajinan: 0, catatanKerajinan: [] };
      d.events.push({ kode: r.event.kode, hari: o.hari, senior: senior.length, upahHari, mulai: r.event.mulai, selesai: r.event.selesai, kota: r.event.kota });
      d.hari += o.hari || 0;
      d.penghasilan += (o.hari || 0) * upahHari;
      d.potongan += daftarPotongan({ absensi: bahan.absensi || [], denda: bahan.denda || [], tindakan: bahan.tindakan || [] }, r.event, o.nama).reduce((t, p) => t + p.nominal, 0);
      if ((r.bonusKerajinan?.orang || []).some((n) => sama(n, o.nama))) { d.kerajinan += r.bonusKerajinan.nominal; d.catatanKerajinan.push(r.event.kode); }
      peta.set(kunci, d);
    }
  }
  const kpi = rekapBulanKPI(hasil, bahan);
  const baris = [...peta.values()].map((d) => {
    const k = kpi.find((x) => x.bulan === d.bulan && sama(x.nama, d.nama));
    const penghasilan = d.penghasilan;
    const rincianHari = d.events.map((e) => `${e.kode} ${e.hari} hari × ${rupiah(e.upahHari)} (${e.senior} senior)`).join(' + ');
    const pokok = a.gajiPokok;
    const pokokDibayar = Math.max(0, pokok - d.potongan);
    const surplus = Math.max(0, penghasilan - pokok);
    // Kalau eventnya sedikit/jarang: gaji pokok tetap penuh; kekurangannya ditanggung perusahaan (tidak mengurangi gaji siapa pun).
    const defisit = Math.max(0, pokok - penghasilan);
    const bonusEvent = k?.bonusDiterima || 0;
    const reward = k?.reward || 0;
    const catatan = [];
    if (surplus) catatan.push(`Bonus bulanan ${rupiah(surplus)}: ${rincianHari} = ${rupiah(penghasilan)}, melebihi gaji pokok ${rupiah(pokok)}`);
    else catatan.push(`Event sedikit: ${rincianHari} = ${rupiah(penghasilan)}, di bawah gaji pokok ${rupiah(pokok)}. Gaji pokok tetap dibayar penuh; kekurangan ${rupiah(defisit)} ditanggung perusahaan`);
    if (d.potongan) catatan.push(`Potongan ${rupiah(d.potongan)} dari gaji pokok (rincian: #denda daftar)`);
    if (bonusEvent) catatan.push(`Bonus event (omzet) ${rupiah(bonusEvent)}`);
    if (d.kerajinan) catatan.push(`Bonus kerajinan absensi ${rupiah(d.kerajinan)} (${d.catatanKerajinan.join(', ')})`);
    if (reward) catatan.push(`Bonus kinerja bagus ${rupiah(reward)} (skor ${k.skor} ≥ ${k.rewardBatas})`);
    return {
      bulan: d.bulan, nama: d.nama, events: d.events, hari: d.hari, upahHarian: d.hari ? Math.round(penghasilan / d.hari) : 0, penghasilan, pokok, potongan: d.potongan, pokokDibayar,
      surplus, defisit, bonusEvent, kerajinan: d.kerajinan, reward, total: pokokDibayar + surplus + bonusEvent + d.kerajinan + reward, catatan,
    };
  });
  return baris.sort((x, y) => x.bulan.localeCompare(y.bulan) || String(x.nama).localeCompare(String(y.nama)));
}

// Total biaya bulanan di luar biaya event: surplus (bonus bulanan) + reward kinerja, per bulan.
export function bonusBulananPerBulan(baris) {
  const hasil = {};
  for (const b of baris) hasil[b.bulan] = (hasil[b.bulan] || 0) + b.surplus + b.reward;
  return hasil;
}

export function teksGajiBulan(baris, bulan, { omzet = null } = {}) {
  const daftar = baris.filter((b) => b.bulan === bulan);
  if (!daftar.length) return `Belum ada data gaji bulan ${namaBulan(bulan)}.`;
  const [th, bl] = bulan.split('-').map(Number);
  const berikut = bl === 12 ? `${th + 1}-01` : `${th}-${String(bl + 1).padStart(2, '0')}`;
  const unik = new Map();
  for (const b of daftar) for (const e of b.events) if (!unik.has(e.kode)) unik.set(e.kode, e);
  const lamaHari = (e) => (e.mulai && e.selesai ? Math.round((new Date(`${e.selesai}T00:00:00Z`) - new Date(`${e.mulai}T00:00:00Z`)) / 86400000) + 1 : 0);
  const garis = [`💰 *Gaji bulanan ${namaBulan(bulan)}* (karyawan tetap) — dibayar tanggal 3 ${namaBulan(berikut)}`,
    `Event yang masuk bulan ini (menurut bulan dengan hari terbanyak): ${[...unik.values()].map((e) => `${e.kota || e.kode} ${e.mulai ? `${Number(e.mulai.slice(8))}–${Number(String(e.selesai).slice(8))}/${Number(String(e.selesai).slice(5, 7))}` : ''} (${lamaHari(e)} hari)`).join(' + ')}`, ''];
  for (const b of daftar) {
    garis.push(`*${b.nama}*: ${b.events.map((e) => `${e.kode} ${e.hari} hari × ${rupiah(e.upahHari)}`).join(' + ')} = ${rupiah(b.penghasilan)}`,
      `   Gaji pokok ${rupiah(b.pokok)}${b.potongan ? ` − potongan ${rupiah(b.potongan)} = ${rupiah(b.pokokDibayar)}` : ''}`,
      b.surplus ? `   🟢 *Surplus ${rupiah(b.surplus)}* → bonus bulanan` : b.defisit ? `   🔴 *Minus ${rupiah(b.defisit)}* ditanggung perusahaan (gaji pokok tetap penuh)` : '   ⚪ pas dengan gaji pokok',
      ...(b.bonusEvent ? [`   + bonus event ${rupiah(b.bonusEvent)}`] : []), ...(b.kerajinan ? [`   + 🎁 bonus kerajinan ${rupiah(b.kerajinan)}`] : []), ...(b.reward ? [`   + 🏅 bonus kinerja ${rupiah(b.reward)}`] : []),
      `   *Total diterima: ${rupiah(b.total)}*`, '');
  }
  garis.push(`*Total semua: ${rupiah(daftar.reduce((t, b) => t + b.total, 0))}*`);
  const minus = daftar.reduce((t, b) => t + b.defisit, 0);
  if (minus) garis.push(`🔴 Ditanggung perusahaan (event sedikit): ${rupiah(minus)}`);
  // Ringkasan untuk owner: seberapa besar gaji bulan ini memakan uang ("worth it").
  const jml = (f) => daftar.reduce((t, b) => t + f(b), 0);
  garis.push('', '*Ringkasan bulan ini (patokan owner)*',
    `• Gaji pokok dibayar: ${rupiah(jml((b) => b.pokokDibayar))} · surplus (bonus bulanan): ${rupiah(jml((b) => b.surplus))}`,
    `• Bonus event: ${rupiah(jml((b) => b.bonusEvent))} · kerajinan: ${rupiah(jml((b) => b.kerajinan))} · kinerja bagus: ${rupiah(jml((b) => b.reward))}`,
    `• *Total gaji karyawan tetap: ${rupiah(jml((b) => b.total))}* (${daftar.length} orang)`);
  if (omzet) garis.push(`• Omzet event bulan ini: ${rupiah(omzet)} → gaji tetap = ${(Math.round((jml((b) => b.total) / omzet) * 1000) / 10).toString().replace('.', ',')}% dari omzet`);
  return garis.join('\n');
}

// #gajibulan [2026-11]  (owner): gaji bulanan karyawan tetap = pokok + potongan + surplus + semua bonus, dengan catatan.
export async function perintahGajiBulan(ctx, pesan, argumen, { isOwner }) {
  if (!isOwner) return [{ text: '🔒 Gaji bulanan hanya untuk owner.' }];
  const { bacaData } = await import('./main.js');
  const { hitungEvent } = await import('./laporan.js');
  const { bahanKpi } = await import('./kpi.js');
  const { ikutGajian } = await import('./gajian.js');
  const data = await bacaData(ctx.store);
  const hasil = data.events.filter((e) => ikutGajian(e, data.atur)).map((e) => hitungEvent(e, data));
  const baris = gajiBulanan(hasil, await bahanKpi(ctx.store), data.atur);
  if (!baris.length) return [{ text: 'Belum ada data gaji bulanan.' }];
  const bulan = argumen.find((a) => /^\d{4}-\d{2}$/.test(a)) || [...new Set(baris.map((b) => b.bulan))].sort().pop();
  const omzet = hasil.filter((r) => bulanDominan(r.event.mulai, r.event.selesai) === bulan).reduce((t, r) => t + (r.omzetBersih || 0), 0);
  return [{ text: `${teksGajiBulan(baris, bulan, { omzet })}\n\n${baris.filter((b) => b.bulan === bulan).map((b) => `• ${b.nama}: ${b.catatan.join(' | ')}`).join('\n')}` }];
}
