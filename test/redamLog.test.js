import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pasangRedamanDekripsi } from '../src/redamLog.js';

test('log kegagalan dekripsi diringkas satu baris per menit, log lain tetap utuh', () => {
  const keluar = [];
  const konsol = { log: (...a) => keluar.push(['log', ...a]), error: (...a) => keluar.push(['error', ...a]), warn: (...a) => keluar.push(['warn', ...a]), info: () => {} };
  let t = 1_000_000;
  const pulihkan = pasangRedamanDekripsi(konsol, { jeda: 60000, sekarang: () => t });
  konsol.log('[WA] Koneksi terputus');                       // log biasa lewat
  for (let i = 0; i < 5; i++) { konsol.error('Failed to decrypt message with any known session...', 'x'); konsol.error('Session error:Error: Bad MAC', 'stack'); }
  assert.equal(keluar.filter((x) => x[1]?.startsWith?.('Failed')).length, 0);
  assert.match(keluar.map((x) => x[1]).join('\n'), /^\[WA\] Koneksi terputus$/m);
  assert.equal(keluar.filter((x) => String(x[1]).includes('pesan gagal dibaca')).length, 1); // ringkasan pertama
  t += 61000;
  konsol.error('Session error:Error: Bad MAC');
  const ringkasan = keluar.filter((x) => String(x[1]).includes('pesan gagal dibaca'));
  assert.equal(ringkasan.length, 2);
  assert.match(ringkasan[1][1], /^\[WA\] 10 pesan gagal dibaca/);
  pulihkan();
  konsol.error('Failed to decrypt message with any known session...');
  assert.equal(keluar.at(-1)[1], 'Failed to decrypt message with any known session...'); // sudah dipulihkan
});
