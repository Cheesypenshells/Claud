// Rincian potongan per orang di satu event: kapan, di mana, alasan, siapa yang memutuskan.
// Sumber: Absensi (denda telat, otomatis), tab Denda (diputuskan owner/PIC), Tindakan Komplain (penurunan nilai).
const sama = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
const aktif = (r) => String(r.status || 'OK').toUpperCase() !== 'BATAL';
const BULAN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
export const tglPendek = (t) => (/^\d{4}-\d{2}-\d{2}/.test(String(t)) ? `${Number(String(t).slice(8, 10))} ${BULAN[Number(String(t).slice(5, 7)) - 1]}` : String(t || ''));

export function daftarPotongan({ absensi = [], denda = [], tindakan = [] }, event, nama) {
  const kode = event.kode;
  const tempat = event.kota || kode;
  const hasil = [];
  for (const a of absensi.filter((x) => x.kode_event === kode && sama(x.nama, nama) && String(x.status || 'OK').toUpperCase() !== 'DITOLAK')) {
    const nominal = Number(a.denda) || 0;
    if (Number(a.telat_menit) > 0 && nominal > 0) hasil.push({ tanggal: String(a.tanggal || ''), jenis: 'Telat absen', nominal, poin: 0, alasan: `telat ${a.telat_menit} menit`, oleh: 'otomatis (absensi)', tempat, bagian: '' });
  }
  for (const d of denda.filter((x) => x.kode_event === kode && sama(x.nama, nama) && aktif(x))) {
    hasil.push({ tanggal: String(d.tanggal || ''), jenis: d.jenis || 'Denda', nominal: Number(d.jumlah) || 0, poin: 0, alasan: d.alasan || '', oleh: d.oleh || '', tempat: d.tempat || tempat, bagian: d.bagian || '' });
  }
  for (const t of tindakan.filter((x) => x.kode_event === kode && sama(x.nama, nama) && aktif(x) && String(x.tindakan).toUpperCase() === 'NILAI')) {
    hasil.push({ tanggal: String(t.tanggal || ''), jenis: 'Turun nilai', nominal: 0, poin: Number(t.poin) || 0, alasan: t.catatan || '', oleh: t.oleh || '', tempat, bagian: t.bagian || '' });
  }
  return hasil.sort((a, b) => a.tanggal.localeCompare(b.tanggal));
}

export function teksPotongan(p, { rupiah }) {
  const nilai = p.nominal ? `denda ${rupiah(p.nominal)}` : `nilai turun ${p.poin} poin`;
  return `${tglPendek(p.tanggal)}${p.tempat ? `, ${p.tempat}` : ''}${p.bagian ? ` (${p.bagian})` : ''} – ${p.jenis}: ${nilai}${p.alasan ? ` · ${p.alasan}` : ''}${p.oleh ? ` · oleh ${p.oleh}` : ''}`;
}
