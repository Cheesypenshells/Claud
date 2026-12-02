// Menjalankan perintah owner untuk satu event langsung dari terminal (tanpa mengetik di WhatsApp).
// Dipakai scripts/atur-event.mjs. Perintah diproses oleh handler yang SAMA dengan WhatsApp, atas nama owner,
// di grup pengeluaran event itu. Balasan dicetak (tidak dikirim ke WhatsApp).
import { handlePesan } from './handlers.js';

export async function jalankanPerintahOwner(ctx, kodeEvent, perintah, { waktu = new Date() } = {}) {
  const owner = [...ctx.ownerIds][0];
  if (!owner) throw new Error('OWNER_IDS kosong di file .env.');
  const grup = (await ctx.store.all('Grup')).find((g) => g.kode_event === kodeEvent && g.jenis === 'pengeluaran');
  if (!grup) throw new Error(`Grup pengeluaran untuk ${kodeEvent} belum terdaftar.`);
  const hasil = [];
  let n = 0;
  for (const text of perintah) {
    const res = await handlePesan(ctx, {
      id: `cli-${Date.now()}-${++n}`, groupId: grup.group_id, groupName: grup.nama_grup || '', senderId: owner, senderName: 'George',
      text, adaFoto: false, waktu,
    });
    hasil.push({ perintah: text, balasan: res.map((r) => r.text).filter(Boolean).join('\n') });
  }
  return hasil;
}
