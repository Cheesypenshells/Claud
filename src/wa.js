// Koneksi WhatsApp (Baileys). Bot login sebagai "perangkat tertaut" di nomor khusus bot.
// Hanya pesan dari grup yang diteruskan ke handler; chat pribadi diabaikan.
// Foto tidak diunduh; bot hanya mencatat bahwa pesan berisi foto.

import {
  makeWASocket, useMultiFileAuthState, DisconnectReason, fetchLatestBaileysVersion, Browsers, downloadMediaMessage,
} from 'baileys';
import { rmSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import pino from 'pino';
import qrcode from 'qrcode-terminal';
import { angkaId } from './util.js';

const logger = pino({ level: 'silent' });

// Pesan yang masuk saat bot mati dikirim ulang WhatsApp ketika bot menyala (jenis 'append').
// Yang lebih lama dari batas ini diabaikan supaya riwayat chat lama tidak ikut tercatat.
const BATAS_TERTUNDA_MS = 3 * 24 * 60 * 60 * 1000;
const SIMPAN_ID_TERAKHIR = 3000;

// Daftar ID pesan yang sudah diproses, disimpan di disk supaya tidak tercatat dua kali setelah restart.
export function buatPencatatId(file) {
  let ids = [];
  try {
    if (existsSync(file)) ids = JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    ids = [];
  }
  const set = new Set(ids);
  return {
    sudah: (id) => set.has(id),
    tandai(id) {
      set.add(id);
      ids.push(id);
      if (ids.length > SIMPAN_ID_TERAKHIR) set.delete(ids.shift());
      writeFileSync(file, JSON.stringify(ids));
    },
  };
}

function isiPesan(m) {
  const msg = m.message || {};
  const inti = msg.ephemeralMessage?.message || msg.viewOnceMessage?.message || msg.documentWithCaptionMessage?.message || msg;
  const teks = inti.conversation
    || inti.extendedTextMessage?.text
    || inti.imageMessage?.caption
    || inti.documentMessage?.caption
    || '';
  const adaFoto = Boolean(inti.imageMessage || inti.documentMessage?.mimetype?.startsWith('image/'));
  // Pesan yang di-reply (dikutip): teksnya dipakai untuk koreksi catatan, contoh reply "uang valen".
  const info = inti.extendedTextMessage?.contextInfo || inti.imageMessage?.contextInfo || inti.documentMessage?.contextInfo;
  const q = info?.quotedMessage;
  const teksKutipan = q ? (q.conversation || q.extendedTextMessage?.text || q.imageMessage?.caption || '') : '';
  const kutipan = q ? { teks: teksKutipan, pengirim: angkaId(info.participant), id: info.stanzaId || '', foto: Boolean(q.imageMessage) } : null;
  const diteruskan = Boolean(info?.isForwarded || Number(info?.forwardingScore) > 0);
  return { teks, adaFoto, kutipan, diteruskan };
}

export async function mulaiWhatsApp({ folderLogin, folderData = folderLogin, nomorBot, kodePairing, onPesan, onGrupBaru }) {
  const { state, saveCreds } = await useMultiFileAuthState(folderLogin);
  const { version } = await fetchLatestBaileysVersion().catch(() => ({ version: undefined }));
  const namaGrup = new Map();
  const pencatat = buatPencatatId(path.join(folderData, 'terproses.json'));
  let sock;
  let tersambungWA = false; // dipakai denyut: bot dianggap hidup hanya kalau WhatsApp tersambung
  let sudahMintaKode = false;

  // Pesan terkirim disimpan sementara (500 terakhir). Saat HP penerima gagal membuka pesan, WhatsApp meminta bot mengirim ULANG
  // lewat getMessage; tanpa ini tulisan "Menunggu pesan ini" di HP penerima tidak pernah hilang.
  const terkirim = new Map();
  const ingatTerkirim = (hasil) => {
    if (hasil?.key?.id && hasil.message) {
      terkirim.set(hasil.key.id, hasil.message);
      if (terkirim.size > 500) terkirim.delete(terkirim.keys().next().value);
    }
    return hasil;
  };

  const kirim = async (groupId, text, quoted) => {
    try {
      ingatTerkirim(await sock.sendMessage(groupId, { text }, quoted ? { quoted } : {}));
    } catch (err) {
      console.error(`[WA] Gagal kirim ke ${groupId}:`, err.message);
    }
  };

  // Kirim file (mis. slip gaji .xlsx) ke nomor/JID.
  const kirimDokumen = async (tujuan, buffer, namaFile, caption = '') => {
    const jid = String(tujuan).includes('@') ? tujuan : `${String(tujuan).replace(/\D/g, '').replace(/^0/, '62')}@s.whatsapp.net`;
    try {
      ingatTerkirim(await sock.sendMessage(jid, { document: buffer, fileName: namaFile, mimetype: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', caption }));
    } catch (err) {
      console.error(`[WA] Gagal kirim file ke ${jid}:`, err.message);
    }
  };

  // Kirim gambar (mis. QR laporan anonim) ke grup/nomor, lengkap dengan teks sebagai keterangan.
  const kirimGambar = async (tujuan, buffer, caption = '') => {
    const jid = String(tujuan).includes('@') ? tujuan : `${String(tujuan).replace(/\D/g, '').replace(/^0/, '62')}@s.whatsapp.net`;
    try {
      ingatTerkirim(await sock.sendMessage(jid, { image: buffer, caption }));
    } catch (err) {
      console.error(`[WA] Gagal kirim gambar ke ${jid}:`, err.message);
    }
  };

  const sambung = () => {
    // Kode pairing kedaluwarsa dalam beberapa menit; minta kode baru setiap kali menyambung ulang.
    sudahMintaKode = false;
    sock = makeWASocket({
      version,
      auth: state,
      logger,
      browser: Browsers.ubuntu('Chrome'),
      markOnlineOnConnect: false,
      syncFullHistory: false,
      getMessage: async (key) => terkirim.get(key?.id),
    });

    sock.ev.on('creds.update', saveCreds);

    sock.ev.on('connection.update', async (u) => {
      if (u.qr && !nomorBot) {
        console.log('\nScan QR ini dari WhatsApp nomor bot: Setelan > Perangkat tertaut > Tautkan perangkat\n');
        qrcode.generate(u.qr, { small: true });
      }
      if (u.qr && nomorBot && !sudahMintaKode && !sock.authState.creds.registered) {
        sudahMintaKode = true;
        const kode = await sock.requestPairingCode(nomorBot, kodePairing || undefined);
        console.log(`\nKode pairing: ${kode}`);
        console.log('Di HP nomor bot, ketuk notifikasi WhatsApp "masukkan kode", atau buka');
        console.log('WhatsApp > Perangkat tertaut > Tautkan perangkat > Tautkan dengan nomor telepon saja,');
        console.log(`lalu ketik ${kode}. Kode tetap sama walau bot menyambung ulang.\n`);
      }
      if (u.connection === 'open') { tersambungWA = true; console.log('[WA] Tersambung. Bot siap.'); }
      if (u.connection === 'close') {
        tersambungWA = false;
        const kodeStatus = u.lastDisconnect?.error?.output?.statusCode;
        if (kodeStatus === DisconnectReason.loggedOut) {
          // Login lama tidak berlaku lagi: hapus, lalu keluar. Saat dijalankan ulang, bot meminta pairing baru.
          console.error('[WA] Bot keluar dari WhatsApp. Data login dihapus; jalankan ulang bot untuk pairing lagi.');
          rmSync(folderLogin, { recursive: true, force: true });
          process.exit(1);
        }
        // Alasan putus ikut dicatat supaya bisa dibaca di layar. 440 = login ini dipakai bot/perangkat lain
        // (dua bot berebut login yang sama akan saling memutus tanpa henti), jadi jeda dibuat lebih lama.
        const alasan = u.lastDisconnect?.error?.message || 'tidak diketahui';
        const diganti = kodeStatus === DisconnectReason.connectionReplaced;
        const jeda = diganti ? 30000 : 5000;
        console.log(`[WA] Koneksi terputus (kode ${kodeStatus ?? '?'}: ${alasan}), menyambung ulang dalam ${jeda / 1000} detik...`);
        if (diganti) console.log('[WA] ⚠️ Login WhatsApp bot ini sedang dipakai di tempat lain (bot kedua / jendela Termux lain / WhatsApp Web). Matikan yang lain: ketik pkill -f node, lalu jalankan bot sekali saja.');
        setTimeout(sambung, jeda);
      }
    });

    // Bot dimasukkan ke grup baru.
    sock.ev.on('groups.upsert', (grupBaru) => {
      for (const g of grupBaru) onGrupBaru?.(g.id);
    });
    sock.ev.on('group-participants.update', ({ id, participants, action }) => {
      const saya = angkaId(sock.user?.id);
      const sayaLid = angkaId(sock.user?.lid);
      const ditambah = action === 'add' && participants.some((p) => {
        const n = angkaId(typeof p === 'string' ? p : p?.id);
        return n && (n === saya || n === sayaLid);
      });
      if (ditambah) onGrupBaru?.(id);
    });

    sock.ev.on('messages.upsert', async ({ messages, type }) => {
      if (type !== 'notify' && type !== 'append') return;
      for (const m of messages) {
        const groupId = m.key.remoteJid;
        // Grup, atau chat pribadi (untuk penilaian KPI / perintah owner). Status & siaran diabaikan.
        const pribadi = /@(s\.whatsapp\.net|lid)$/.test(groupId || '');
        if ((!groupId?.endsWith('@g.us') && !pribadi) || m.key.fromMe || !m.message) continue;
        if (pencatat.sudah(m.key.id)) continue;
        const waktu = new Date(Number(m.messageTimestamp) * 1000);
        if (type === 'append' && Date.now() - waktu.getTime() > BATAS_TERTUNDA_MS) continue;
        const { teks, adaFoto, kutipan, diteruskan } = isiPesan(m);
        // Orang yang di-tag (@) di pesan: dipakai untuk denda ("denda 100rb @Imam ...").
        const mentions = [...new Set(Object.values(m.message || {}).flatMap((v) => (v && typeof v === 'object' && v.contextInfo?.mentionedJid) || []).map((j) => angkaId(j)).filter(Boolean))];
        if (!teks && !adaFoto) continue;

        if (!pribadi && !namaGrup.has(groupId)) {
          const meta = await sock.groupMetadata(groupId).catch(() => null);
          namaGrup.set(groupId, meta?.subject || groupId);
        }

        const pesan = {
          id: m.key.id,
          groupId,
          groupName: pribadi ? 'chat pribadi' : namaGrup.get(groupId),
          senderId: pribadi ? angkaId(m.key.senderPn || m.key.remoteJidAlt || (String(groupId).endsWith('@lid') ? await sock.signalRepository?.lidMapping?.getPNForLID?.(groupId).catch(() => null) : null) || groupId) : angkaId(m.key.participantPn || m.key.participant),
          pribadi,
          senderName: m.pushName || '',
          text: teks,
          adaFoto,
          diteruskan,
          mentions,
          waktu,
          kutipan,
          // Foto diunduh hanya kalau dibutuhkan (memeriksa bukti trf untuk catatan yang nominalnya sama).
          ambilFoto: adaFoto ? () => downloadMediaMessage(m, 'buffer', {}, { logger, reuploadRequest: sock.updateMediaMessage }) : null,
        };
        pencatat.tandai(m.key.id);
        if (pribadi) console.log(`[WA] chat pribadi dari ${pesan.senderId} (${m.pushName || '-'}): ${String(teks).slice(0, 60)}`);
        await onPesan(pesan, (text) => kirim(groupId, text, m));
      }
    });
  };

  sambung();
  // kirimPribadi: chat langsung ke nomor (contoh meminta penilaian KPI ke PIC).
  // Daftar anggota grup: [{ nomor, admin }]. Nomor diambil dari phoneNumber/jid; kalau WhatsApp hanya
  // memberi ID tersembunyi (LID), nomor berisi ID itu dan tersembunyi = true. Nomor bot sendiri tidak ikut.
  const anggotaGrup = async (groupId) => {
    const meta = await sock.groupMetadata(groupId).catch(() => null);
    if (!meta) return [];
    const saya = new Set([angkaId(sock.user?.id), angkaId(sock.user?.lid)].filter(Boolean));
    return meta.participants.map((p) => {
      const jid = [p.phoneNumber, p.jid, p.id].find((x) => String(x || '').endsWith('@s.whatsapp.net')) || p.id;
      return { nomor: angkaId(jid), tersembunyi: !String(jid).endsWith('@s.whatsapp.net'), lid: angkaId(p.lid || (String(p.id).endsWith('@lid') ? p.id : '')), admin: Boolean(p.admin) };
    }).filter((a) => a.nomor && !saya.has(a.nomor) && !saya.has(a.lid));
  };
  return { kirimDokumen, kirimGambar, tersambung: () => tersambungWA, anggotaGrup, kirim: (groupId, text) => kirim(groupId, text), kirimPribadi: (nomor, text) => kirim(`${String(nomor).replace(/\D/g, '').replace(/^0/, '62')}@s.whatsapp.net`, text) };
}
