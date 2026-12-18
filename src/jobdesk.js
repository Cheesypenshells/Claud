// Jobdesk loading in (alur dari owner):
//   1. Truk datang: SEMUA turunkan barang (minimal 4 orang, cepat: truk gantian dengan tenant lain).
//   2. 1 orang hitung & cek koli (bahan baku + bahan kering) sesuai kiriman Jakarta -> foto #tiba.
//   3. Dibagi 2 tim: 60% TIM BOOTH (bagian bawah #booth, bagian atas #listrik, estetika #display) dan
//      40% TIM BARANG (#gudang: masukkan & data bahan baku, oyster yang datang, freezer).
//   Penghitung koli (pekerjaan ringan) membantu rakit booth setelah selesai.
// Senior disebar merata ke kedua tim dan ke tiap bagian booth. Dibagi H-2 (atau H-1) jam 10.00 di grup tim;
// PIC & owner tidak dibagi (PIC yang mengecek & #acc). Setiap penanggung jawab wajib foto dengan tag-nya.
// #jobdesk: lihat pembagian (kalau belum ada, dibuat sekarang). #jobdesk ulang (owner/PIC): bagi ulang.

import { STATUS } from './schema.js';
import { waktuLokal } from './util.js';
import { teksInfoLoading, mulaiTanyaLoading } from './loadingInfo.js';

export const TUGAS_LOADING_IN = [
  { tag: 'tiba', tim: 'awal', label: 'Hitung & cek koli barang tiba (bahan baku + bahan kering) sesuai kiriman Jakarta, foto & lapor', jam: '±30 menit', bantuKe: 'booth' },
  { tag: 'booth', tim: 'booth', label: 'Rakit booth bagian BAWAH: etalase, meja, kompor, banner', jam: '3–5 jam' },
  { tag: 'listrik', tim: 'booth', label: 'Rakit booth bagian ATAS: lampu gantung, LED 120×60, bendera, hexos, jalur kabel atas & bawah', jam: '2–3 jam' },
  { tag: 'display', tim: 'booth', label: 'ESTETIKA: dekorasi, peralatan masak, cuci semua alat, pastikan siap jualan besok', jam: '2–3 jam' },
  { tag: 'gudang', tim: 'barang', label: 'TIM BARANG: masukkan & data bahan baku, masukkan oyster yang datang, tata freezer', jam: '1–2 jam' },
];
export const PORSI_TIM_BOOTH = 0.6;

const balas = (text) => [{ text }];
const tambahHariStr = (tgl, n) => { const d = new Date(`${tgl}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

// Bagi adil. orang = nama (senior dulu, lalu DW/kasir). 60% tim booth, 40% tim barang; tiap orang masuk ke tim
// yang paling jauh dari targetnya, jadi senior tersebar di kedua tim. Tim booth dibagi bergiliran ke bagian
// bawah / atas / estetika. Penghitung koli = orang pertama tim barang (kalau tidak ada: orang pertama tim booth).
export function bagiJobdesk(orang, tugas = TUGAS_LOADING_IN) {
  const hasil = tugas.map((t) => ({ ...t, nama: [] }));
  const ke = (tag) => hasil.find((t) => t.tag === tag);
  const n = orang.length;
  if (!n) return hasil;
  const targetBooth = n === 1 ? 1 : Math.max(1, Math.round(n * PORSI_TIM_BOOTH));
  const targetBarang = n - targetBooth;
  const booth = [];
  const barang = [];
  for (const nama of orang) {
    const isiBooth = booth.length / targetBooth;
    const isiBarang = targetBarang ? barang.length / targetBarang : Infinity;
    (isiBooth <= isiBarang ? booth : barang).push(nama);
  }
  const bagianBooth = hasil.filter((t) => t.tim === 'booth');
  // Bergiliran ke bagian booth; kalau orangnya kurang dari 3 bagian, satu orang memegang beberapa bagian.
  const putaran = Math.max(booth.length, bagianBooth.length);
  for (let i = 0; i < putaran; i++) bagianBooth[i % bagianBooth.length].nama.push(booth[i % booth.length]);
  for (const t of bagianBooth) t.nama = [...new Set(t.nama)];
  const timBarang = barang.length ? barang : [booth[0]];
  for (const t of hasil.filter((x) => x.tim === 'barang')) t.nama.push(...timBarang);
  ke('tiba')?.nama.push(timBarang[0]);
  return hasil;
}

export async function anggotaKerja(ctx, event) {
  const tim = (await ctx.store.all('Tim Event')).filter((o) => o.kode_event === event.kode && o.status !== STATUS.BATAL && o.status !== 'BERHENTI');
  const kerja = tim.filter((o) => ['Tetap', 'DW', 'Kasir'].includes(o.peran));
  // Pemanggang tetap event (#pemanggang) paling depan = pegang tim booth; lalu senior (pegang pekerjaan utama), lalu DW/kasir.
  const urut = (o) => (event.pemanggang && String(o.nama).toLowerCase() === String(event.pemanggang).toLowerCase() ? -1 : o.peran === 'Tetap' ? 0 : 1);
  kerja.sort((a, b) => urut(a) - urut(b));
  return (kerja.length ? kerja : tim.filter((o) => o.peran === 'PIC')).map((o) => o.nama);
}

export async function jobdeskEvent(ctx, kode) {
  return (await ctx.store.all('Jobdesk')).filter((j) => j.kode_event === kode && j.status !== STATUS.BATAL);
}

// Pembantu per pekerjaan: penanggung jawab pekerjaan ringan (bantuKe) ikut membantu setelah tugasnya selesai.
export function pembantuDari(petaPj, tugas = TUGAS_LOADING_IN) {
  const bantu = {};
  for (const t of tugas.filter((x) => x.bantuKe)) {
    for (const n of petaPj[t.tag] || []) {
      if ((petaPj[t.bantuKe] || []).includes(n)) continue;
      (bantu[t.bantuKe] = bantu[t.bantuKe] || []).includes(n) || bantu[t.bantuKe].push(n);
    }
  }
  return bantu;
}

// Penanggung jawab per tag. denganBantu: ikut pembantu (untuk poin penilaian PIC).
export async function pjPerTag(ctx, kode, { denganBantu = false } = {}) {
  const peta = {};
  for (const j of await jobdeskEvent(ctx, kode)) (peta[j.tag] = peta[j.tag] || []).push(j.nama);
  if (!denganBantu) return peta;
  const bantu = pembantuDari(peta);
  return Object.fromEntries(Object.keys({ ...peta, ...bantu }).map((t) => [t, [...(peta[t] || []), ...(bantu[t] || [])]]));
}

export async function pembantuPerTag(ctx, kode) {
  return pembantuDari(await pjPerTag(ctx, kode));
}

function teksJobdesk(event, bagian, jumlahOrang) {
  const bantu = pembantuDari(Object.fromEntries(bagian.map((t) => [t.tag, t.nama])));
  const baris = (t) => [
    `• *${t.label}* _(${t.jam})_\n   👷 ${t.nama.join(', ') || '-'} → foto caption *#${t.tag}*`,
    bantu[t.tag]?.length ? `   🤝 Dibantu: ${bantu[t.tag].join(', ')} (setelah hitung koli selesai)` : '',
    t.bantuKe && t.nama.length ? '   ↪️ Setelah selesai, bantu rakit booth' : '',
  ].filter(Boolean).join('\n');
  const timBooth = [...new Set(bagian.filter((t) => t.tim === 'booth').flatMap((t) => t.nama))];
  const timBarang = [...new Set(bagian.filter((t) => t.tim === 'barang').flatMap((t) => t.nama))];
  return [
    `📋 *JOBDESK LOADING IN ${event.kode}* (${event.kota}, mulai ${event.mulai})`,
    '',
    `*1️⃣ Truk datang: SEMUA turunkan barang* (${jumlahOrang || 'semua'} orang, minimal 4). Cepat ya, truk gantian dengan tenant lain.`,
    '',
    '*2️⃣ Hitung & cek koli*',
    ...bagian.filter((t) => t.tim === 'awal').map(baris),
    '',
    `*3️⃣ Bagi 2 tim*`,
    `🏗️ *TIM BOOTH* (${timBooth.join(', ')})`,
    ...bagian.filter((t) => t.tim === 'booth').map(baris),
    `📦 *TIM BARANG* (${timBarang.join(', ')})`,
    ...bagian.filter((t) => t.tim === 'barang').map(baris),
    '',
    '_Setiap penanggung jawab wajib kirim *foto hasil kerjanya* di grup ini dengan tag di atas. PIC mengecek di lokasi & memberi poin. Cek yang belum: *#loadingin*._',
    '_Pembagian ini *tetap sampai event selesai* (tidak ditukar-tukar), kecuali PIC mengubahnya._',
  ].join('\n');
}

export async function buatJobdesk(ctx, event, { waktu = new Date(), ulang = false } = {}) {
  if (ulang) {
    // Hanya pembagian loading in; pembagian loading out (#jobdeskout) tidak ikut dibatalkan.
    // updateWhere mengubah satu baris per panggilan: ulangi sampai semua baris lama dibatalkan.
    const lama = (j) => j.kode_event === event.kode && !String(j.tahap).startsWith('Loading out') && j.status !== STATUS.BATAL;
    for (let i = 0; i < 60 && (await ctx.store.updateWhere('Jobdesk', lama, { status: STATUS.BATAL })); i++);
  }
  const orang = await anggotaKerja(ctx, event);
  const bagian = bagiJobdesk(orang);
  for (const t of bagian) {
    for (const nama of t.nama) {
      await ctx.store.append('Jobdesk', {
        kode_event: event.kode, tahap: 'Loading in', tag: t.tag, tugas: t.label, nama, status: STATUS.OK, dicatat: waktuLokal(waktu),
      });
    }
  }
  return teksJobdesk(event, bagian, orang.length);
}

export async function teksJobdeskAda(ctx, event) {
  const ada = await jobdeskEvent(ctx, event.kode);
  if (!ada.length) return null;
  const bagian = TUGAS_LOADING_IN.map((t) => ({ ...t, nama: ada.filter((j) => j.tag === t.tag).map((j) => j.nama) }));
  return teksJobdesk(event, bagian, new Set(ada.map((j) => j.nama)).size);
}

// ---------- Draf -> ubah -> kirim ----------
// Pembagian dibuat bot sebagai DRAF dan hanya dikirim ke PIC & owner (chat pribadi). PIC boleh mengubah, lalu
// *#jobdesk kirim* mengumumkan ke grup. Setelah dikirim pembagian bersifat TETAP untuk event itu (tidak diacak lagi).
// Kalau PIC belum mengirim sampai H-1 jam 10.00, bot mengumumkan sendiri supaya tugas tidak kosong.
const kunciFinal = (kode) => `jobdesk_final:${kode}`;

export async function sudahFinal(ctx, kode) {
  return (await ctx.store.all('Pengaturan')).some((r) => r.kunci === kunciFinal(kode) && r.nilai);
}

async function tandaiFinal(ctx, kode, waktu) {
  const ada = (await ctx.store.all('Pengaturan')).some((r) => r.kunci === kunciFinal(kode));
  const nilai = waktuLokal(waktu);
  if (ada) await ctx.store.update('Pengaturan', 'kunci', kunciFinal(kode), { nilai });
  else await ctx.store.append('Pengaturan', { kunci: kunciFinal(kode), nilai, keterangan: 'Pembagian jobdesk loading in sudah dikirim ke grup (tetap).' });
}

// "#jobdesk ganti display Imam, Veri" -> ganti penanggung jawab satu bagian.
export async function gantiJobdesk(ctx, event, argumen, waktu) {
  const [kata, tagMentah, ...sisa] = argumen;
  void kata;
  const tag = String(tagMentah || '').replace(/^#/, '').toLowerCase();
  const tugas = TUGAS_LOADING_IN.find((t) => t.tag === tag);
  const daftarTag = TUGAS_LOADING_IN.map((t) => t.tag).join(', ');
  if (!tugas) return `⚠️ Bagian tidak dikenal. Pilih salah satu: ${daftarTag}.\nContoh: *#jobdesk ganti display Imam, Veri*`;
  const kerja = await anggotaKerja(ctx, event);
  const diminta = sisa.join(' ').split(/[,&]|\bdan\b/i).map((x) => x.trim()).filter(Boolean);
  if (!diminta.length) return `⚠️ Tulis nama orangnya. Contoh: *#jobdesk ganti ${tag} Imam, Veri*`;
  const nama = []; const asing = [];
  for (const d of diminta) {
    const cocok = kerja.find((k) => k.toLowerCase() === d.toLowerCase()) || kerja.find((k) => k.toLowerCase().startsWith(d.toLowerCase()));
    if (cocok) { if (!nama.includes(cocok)) nama.push(cocok); } else asing.push(d);
  }
  if (asing.length) return `⚠️ Bukan tim kerja event ini: ${asing.join(', ')}.\nTim: ${kerja.join(', ')}`;
  const lama = (j) => j.kode_event === event.kode && j.tag === tag && !String(j.tahap).startsWith('Loading out') && j.status !== STATUS.BATAL;
  for (let i = 0; i < 30 && (await ctx.store.updateWhere('Jobdesk', lama, { status: STATUS.BATAL })); i++);
  const stempel = waktuLokal(waktu);
  for (const n of nama) await ctx.store.append('Jobdesk', { kode_event: event.kode, tahap: 'Loading in', tag, tugas: tugas.label, nama: n, status: STATUS.OK, dicatat: stempel });
  return null;
}

async function nomorPicOwner(ctx, event) {
  const [tim, kary] = await Promise.all([ctx.store.all('Tim Event'), ctx.store.all('Karyawan')]);
  const pic = tim.filter((o) => o.kode_event === event.kode && o.peran === 'PIC' && o.status !== STATUS.BATAL)
    .map((o) => kary.find((k) => k.nama === o.nama)?.nomor_wa).filter(Boolean)
    .map((n) => String(n).replace(/\D/g, '').replace(/^0/, '62'));
  return [...new Set([...pic, ...(ctx.ownerIds || [])])];
}

const PETUNJUK_DRAF = (kode) => [
  '',
  '✏️ *Ini DRAF, belum dikirim ke grup.* Balas dengan *angka*:',
  '*1* ✅ Kirim ke grup sekarang',
  '*2* ✏️ Ubah pembagian (saya tanya satu per satu)',
  '*3* 🔄 Bagi ulang acak',
  '*0* ⏳ Nanti dulu',
  '_Kalau belum dikirim sampai H-1 jam 10.00, bot mengumumkan sendiri. Setelah terkirim, pembagian tetap untuk event ini._',
  `_(Cara ketik: *#jobdesk ${kode} ganti display Imam* · *#jobdesk ${kode} kirim*)_`,
].join('\n');

// ---------- Tanya jawab dengan angka (PIC tidak perlu hafal perintah) ----------
const kunciPandu = (nomor) => `jobdesk-pandu:${nomor}`;

export function mulaiPandu(ctx, nomor, kode) {
  ctx.sesi?.set(kunciPandu(nomor), { kode, tahap: 'menu', waktu: Date.now() });
}

function menuBagian() {
  return ['Bagian mana yang mau diubah? Balas angka:',
    ...TUGAS_LOADING_IN.map((t, i) => `*${i + 1}* ${t.label.split(':')[0]} _(#${t.tag})_`),
    '*0* Batal'].join('\n');
}

export async function jawabPandu(ctx, pesan, { bolehUbah }) {
  if (!ctx.sesi || !pesan.pribadi) return null;
  const k = kunciPandu(pesan.senderId);
  const s = ctx.sesi.get(k);
  const teks = String(pesan.text || '').trim();
  if (!s || !teks || teks.startsWith('#')) return null;
  if (!/^[\d\s,.&]+$|^(batal|ya|tidak)$/i.test(teks)) return null;
  const event = (await ctx.store.all('Event')).find((e) => e.kode === s.kode);
  if (!event) { ctx.sesi.hapus(k); return null; }
  if (!bolehUbah) return null;
  const angka = teks.split(/[\s,.&]+/).filter(Boolean).map(Number);
  const tampil = async () => {
    const t = await teksJobdeskAda(ctx, event);
    return `${t}${PETUNJUK_DRAF(event.kode)}`;
  };
  const batal = /^(batal|0)$/i.test(teks);
  if (s.tahap === 'menu') {
    if (teks === '0') { ctx.sesi.hapus(k); return balas('👌 Oke, draf disimpan. Ketik *#jobdesk ' + event.kode + '* kapan saja untuk melanjutkan.'); }
    if (teks === '1') {
      ctx.sesi.hapus(k);
      return perintahJobdesk(ctx, pesan, event, ['kirim'], { bolehUbah });
    }
    if (teks === '2') { ctx.sesi.set(k, { ...s, tahap: 'bagian', waktu: Date.now() }); return balas(`${await teksJobdeskAda(ctx, event)}\n\n${menuBagian()}`); }
    if (teks === '3') { await buatJobdesk(ctx, event, { waktu: pesan.waktu, ulang: true }); return balas(`🔄 Sudah diacak ulang.\n\n${await tampil()}`); }
    return null;
  }
  if (s.tahap === 'bagian') {
    if (batal) { ctx.sesi.set(k, { ...s, tahap: 'menu', waktu: Date.now() }); return balas(await tampil()); }
    const t = TUGAS_LOADING_IN[angka[0] - 1];
    if (!t || angka.length !== 1) return balas(`⚠️ Balas satu angka 0–${TUGAS_LOADING_IN.length}.\n\n${menuBagian()}`);
    const kerja = await anggotaKerja(ctx, event);
    const sekarang = (await jobdeskEvent(ctx, event.kode)).filter((j) => j.tag === t.tag).map((j) => j.nama);
    ctx.sesi.set(k, { ...s, tahap: 'orang', tag: t.tag, waktu: Date.now() });
    return balas([`*${t.label.split(':')[0]}* sekarang: ${sekarang.join(', ') || '-'}`, 'Siapa penanggung jawabnya? Balas angka (boleh lebih dari satu, mis. *1,3*):',
      ...kerja.map((n, i) => `*${i + 1}* ${n}`), '*0* Batal'].join('\n'));
  }
  if (s.tahap === 'orang') {
    if (batal) { ctx.sesi.set(k, { ...s, tahap: 'menu', waktu: Date.now() }); return balas(await tampil()); }
    const kerja = await anggotaKerja(ctx, event);
    const nama = [...new Set(angka.map((n) => kerja[n - 1]).filter(Boolean))];
    if (!nama.length || angka.some((n) => !kerja[n - 1])) return balas(`⚠️ Balas angka 1–${kerja.length}, mis. *1,3*.`);
    const galat = await gantiJobdesk(ctx, event, ['ganti', s.tag, nama.join(', ')], pesan.waktu);
    if (galat) return balas(galat);
    ctx.sesi.hapus(`jobdesk_diumumkan:${event.kode}`);
    ctx.sesi.set(k, { ...s, tahap: 'menu', waktu: Date.now() });
    return balas(`✅ Diubah.\n\n${await tampil()}`);
  }
  return null;
}

// #jobdesk | #jobdesk ganti <bagian> <nama,..> | #jobdesk kirim | #jobdesk ulang (hanya sebelum dikirim, atau "ulang paksa")
export async function perintahJobdesk(ctx, pesan, event, argumen, { bolehUbah }) {
  if (!event) return balas('⚠️ Grup ini belum terhubung ke event. Lewat chat pribadi tulis kode event, mis. *#jobdesk TGL26-11*.');
  const kata = argumen.map((x) => String(x));
  const sub = (kata[0] || '').toLowerCase();
  const final = await sudahFinal(ctx, event.kode);
  const lewatGrup = Boolean(pesan.groupId);

  if (/^(ganti|ubah|pindah)$/.test(sub)) {
    if (!bolehUbah) return balas('⚠️ Mengubah jobdesk hanya oleh owner atau PIC.');
    if (!(await jobdeskEvent(ctx, event.kode)).length) await buatJobdesk(ctx, event, { waktu: pesan.waktu });
    const galat = await gantiJobdesk(ctx, event, kata, pesan.waktu);
    if (galat) return balas(galat);
    const teks = await teksJobdeskAda(ctx, event);
    ctx.sesi?.hapus?.(`jobdesk_diumumkan:${event.kode}`);
    if (final && lewatGrup) return balas(`🔄 *Jobdesk diperbarui oleh PIC*\n\n${teks}`);
    return balas(`${teks}${final ? '' : PETUNJUK_DRAF(event.kode)}`);
  }
  if (/^(kirim|umumkan|final|setuju)$/.test(sub)) {
    if (!bolehUbah) return balas('⚠️ Mengirim jobdesk hanya oleh owner atau PIC.');
    const ada = (await jobdeskEvent(ctx, event.kode)).length ? await teksJobdeskAda(ctx, event) : await buatJobdesk(ctx, event, { waktu: pesan.waktu });
    await tandaiFinal(ctx, event.kode, pesan.waktu || new Date());
    ctx.sesi?.set?.(`jobdesk_diumumkan:${event.kode}`, { versi: (await jobdeskEvent(ctx, event.kode))[0]?.dicatat || '' });
    const grup = (await ctx.store.all('Grup')).filter((g) => g.kode_event === event.kode && g.jenis === 'event').map((g) => g.group_id);
    const teksGrup = event.loading_in || event.lokasi_loading ? `${teksInfoLoading(event)}\n\n${ada}` : ada;
    const out = [];
    for (const g of grup) {
      out.push({ groupId: g, text: teksGrup });
      const tanya = mulaiTanyaLoading(ctx, g, event);
      if (tanya) out.push({ groupId: g, text: tanya });
    }
    if (!pesan.groupId) out.push({ text: `✅ Jobdesk ${event.kode} dikirim ke grup tim.` });
    return out;
  }
  if (/^(ulang|bagi ulang|acak|reset)$/.test(kata.join(' ').trim().toLowerCase().replace(/ paksa$/, ''))) {
    if (!bolehUbah) return balas('⚠️ Bagi ulang jobdesk hanya oleh owner atau PIC.');
    if (final && !/paksa/i.test(kata.join(' '))) return balas('🔒 Jobdesk event ini sudah dikirim ke grup dan bersifat tetap. Ubah satu bagian: *#jobdesk ganti display Imam*. Bagi ulang total: *#jobdesk ulang paksa*.');
    const teks = await buatJobdesk(ctx, event, { waktu: pesan.waktu, ulang: true });
    return balas(final ? teks : `${teks}${PETUNJUK_DRAF(event.kode)}`);
  }
  if (!final && !bolehUbah) return balas('⏳ Pembagian jobdesk masih disusun PIC. Akan diumumkan di grup ini.');
  if (!final && !lewatGrup) mulaiPandu(ctx, pesan.senderId, event.kode);
  const ada = await teksJobdeskAda(ctx, event);
  if (ada) return balas(final ? ada : `${ada}${PETUNJUK_DRAF(event.kode)}`);
  const teks = await buatJobdesk(ctx, event, { waktu: pesan.waktu });
  return balas(`${teks}${PETUNJUK_DRAF(event.kode)}`);
}

// Terjadwal: H-2 s/d H-1 sebelum event mulai, jam >= 10.00, sekali per event -> grup tim.
export async function tugasJobdesk(ctx, sekarang = new Date(), { tanggalLokal }) {
  const keluar = [];
  const jam = Number(String(sekarang.toLocaleString('en-GB', { timeZone: 'Asia/Jakarta', hour: '2-digit', hour12: false })).slice(0, 2));
  if (jam < 10) return keluar;
  const hariIni = tanggalLokal(sekarang);
  const [events, grup] = await Promise.all([ctx.store.all('Event'), ctx.store.all('Grup')]);
  for (const e of events.filter((x) => x.status !== 'BATAL' && x.status !== 'SELESAI' && x.mulai)) {
    if (!(hariIni >= tambahHariStr(e.mulai, -2) && hariIni < e.mulai)) continue;
    const grupTim = grup.filter((g) => g.kode_event === e.kode && g.jenis === 'event').map((g) => g.group_id);
    if (!grupTim.length) continue;
    const ada = await jobdeskEvent(ctx, e.kode);
    const final = await sudahFinal(ctx, e.kode);
    // Belum final: kirim DRAF ke PIC & owner (sekali). Otomatis diumumkan ke grup mulai H-1 jam 10.00.
    if (!final) {
      const tandaDraf = `jobdesk_draf:${e.kode}`;
      if (!ctx.sesi?.get(tandaDraf)) {
        ctx.sesi?.set(tandaDraf, { waktu: hariIni });
        const isi = ada.length ? await teksJobdeskAda(ctx, e) : await buatJobdesk(ctx, e, { waktu: sekarang });
        for (const n of await nomorPicOwner(ctx, e)) { mulaiPandu(ctx, n, e.kode); keluar.push({ nomor: n, text: `${isi}${PETUNJUK_DRAF(e.kode)}` }); }
      }
      if (hariIni < tambahHariStr(e.mulai, -1)) continue;
      await tandaiFinal(ctx, e.kode, sekarang);
    }
    // Sekali per pembagian: tanda "jobdesk_diumumkan" berisi waktu pembagian yang sudah diumumkan.
    const tanda = `jobdesk_diumumkan:${e.kode}`;
    const versi = (await jobdeskEvent(ctx, e.kode))[0]?.dicatat || '';
    if (versi && ctx.sesi?.get(tanda)?.versi === versi) continue;
    let teks = (await jobdeskEvent(ctx, e.kode)).length ? await teksJobdeskAda(ctx, e) : await buatJobdesk(ctx, e, { waktu: sekarang });
    const versiBaru = (await jobdeskEvent(ctx, e.kode))[0]?.dicatat || versi;
    ctx.sesi?.set(tanda, { versi: versiBaru });
    if (e.loading_in || e.lokasi_loading) teks = `${teksInfoLoading(e)}\n\n${teks}`;
    for (const g of grupTim) {
      keluar.push({ groupId: g, text: teks });
      const tanya = mulaiTanyaLoading(ctx, g, e);
      if (tanya) keluar.push({ groupId: g, text: tanya });
    }
  }
  return keluar;
}

// ---------- Pengingat laporan jobdesk ----------
// Hari loading in (H-1 sebelum event mulai, dan hari pertama sampai booth buka): jam 10, 12, 14, 16, 18, 20 WIB,
// bot menyebut penanggung jawab yang belum mengirim foto dengan kode laporannya. Berhenti kalau semua sudah lapor.
const JAM_INGAT = [10, 12, 14, 16, 18, 20];

export async function tugasIngatJobdesk(ctx, sekarang = new Date(), { tanggalLokal }) {
  const keluar = [];
  if (!ctx.sesi) return keluar;
  const jam = Number(String(sekarang.toLocaleString('en-GB', { timeZone: 'Asia/Jakarta', hour: '2-digit', hour12: false })).slice(0, 2));
  const slot = [...JAM_INGAT].reverse().find((j) => jam >= j);
  const hariIni = tanggalLokal(sekarang);
  const [events, grup, laporan] = await Promise.all([ctx.store.all('Event'), ctx.store.all('Grup'), ctx.store.all('Laporan Foto')]);
  for (const e of events.filter((x) => x.status !== 'BATAL' && x.status !== 'SELESAI' && x.mulai)) {
    // Batas: booth buka di hari pertama.
    const bukaJam = e.jam_buka ? Number(String(e.jam_buka).split(/[.:]/)[0]) : 24;
    const sesudahBuka = hariIni > e.mulai || (hariIni === e.mulai && jam >= bukaJam);
    if (sesudahBuka) continue;
    let kunci;
    if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(String(e.loading_in || ''))) {
      // Jadwal loading in diketahui: setiap 2 jam setelah loading in dimulai.
      const mulaiLoading = new Date(`${String(e.loading_in).replace(' ', 'T')}:00+07:00`);
      const ke = Math.floor((sekarang - mulaiLoading) / (2 * 3600000));
      if (ke < 1) continue;
      kunci = `ingatjob:${e.kode}:L${ke}`;
    } else {
      const hariLoading = hariIni === tambahHariStr(e.mulai, -1) || hariIni === e.mulai;
      if (!hariLoading || slot === undefined) continue;
      kunci = `ingatjob:${e.kode}:${hariIni}:${slot}`;
    }
    if (ctx.sesi.get(kunci)) continue;
    ctx.sesi.set(kunci, { kirim: true });
    const peta = await pjPerTag(ctx, e.kode);
    if (!Object.keys(peta).length) continue;
    const sudah = new Set(laporan.filter((r) => r.kode_event === e.kode && r.status !== STATUS.BATAL && r.tahap === 'Loading in').map((r) => r.tag));
    const belum = TUGAS_LOADING_IN.filter((t) => peta[t.tag]?.length && !sudah.has(t.tag));
    if (!belum.length) continue;
    const teks = [
      `⏰ *Update loading in ${e.kode}* (jam ${String(sekarang.toLocaleString('en-GB', { timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit', hour12: false }))})`,
      'Belum ada foto laporan:',
      ...belum.map((t) => `• *${peta[t.tag].join(', ')}* – ${t.label.split(':')[0]} → kirim foto caption *#${t.tag}*`),
      '',
      `_Sudah lapor: ${TUGAS_LOADING_IN.filter((t) => sudah.has(t.tag)).map((t) => `#${t.tag}`).join(', ') || '-'}. Foto progres juga boleh dikirim dengan kode yang sama._`,
    ].join('\n');
    for (const g of grup.filter((x) => x.kode_event === e.kode && x.jenis === 'event')) keluar.push({ groupId: g.group_id, text: teks });
  }
  return keluar;
}
