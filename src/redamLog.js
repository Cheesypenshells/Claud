// Pustaka enkripsi WhatsApp mencetak puluhan baris untuk SETIAP pesan yang gagal dibaca ("Failed to decrypt ... Bad MAC",
// "Over 2000 messages into the future"). Pesan seperti ini lazim terjadi dan tidak merusak bot, tapi membanjiri layar Termux
// dan memperlambat HP. Di sini keluarannya diringkas: satu baris per menit berisi jumlahnya. Log lain tidak disentuh.

const POLA = /^(Failed to decrypt message with any known session|Session error:|Closing open session in favor of incoming prekey bundle|Closing session:|Removing old closed session|Migrating session to:)/;

export function pasangRedamanDekripsi(konsol = console, { jeda = 60000, sekarang = () => Date.now() } = {}) {
  let jumlah = 0;
  let terakhirCetak = 0;
  const asli = { log: konsol.log, error: konsol.error, warn: konsol.warn, info: konsol.info };
  const ringkas = (nama) => (...args) => {
    const awal = typeof args[0] === 'string' ? args[0] : '';
    if (!POLA.test(awal)) return asli[nama].apply(konsol, args);
    if (/^Failed to decrypt|^Session error:/.test(awal)) jumlah++;
    const t = sekarang();
    if (jumlah && t - terakhirCetak >= jeda) {
      asli.warn.call(konsol, `[WA] ${jumlah} pesan gagal dibaca (kunci pengirim belum sinkron; dilewati). Abaikan kalau bot tetap membalas.`);
      jumlah = 0;
      terakhirCetak = t;
    }
  };
  for (const n of Object.keys(asli)) konsol[n] = ringkas(n);
  return () => { Object.assign(konsol, asli); };
}
