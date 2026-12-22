import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aturBonus, bonusKerajinanAbsen, upahSeniorHarian } from '../src/bonusKerajinan.js';

const event = { kode: 'TGL26-11', mulai: '2026-11-24', selesai: '2026-11-26' };
const tim = ['Veri', 'Adit', 'Bima', 'Alam'].map((nama) => ({ kode_event: 'TGL26-11', nama, peran: 'Tetap', status: 'AKTIF' })).concat([{ kode_event: 'TGL26-11', nama: 'George', peran: 'PIC', status: 'AKTIF' }]);
const ab = (tanggal, nama, telat = 0, denda = '') => ({ kode_event: 'TGL26-11', tanggal, nama, telat_menit: telat, denda, status: 'OK' });

test('bonus kerajinan absensi: tidak pernah telat & tidak bolos; PIC tidak dihitung; bebas denda = tidak telat', () => {
  const absensi = [
    ab('2026-11-24', 'Veri'), ab('2026-11-25', 'Veri'), ab('2026-11-26', 'Veri'),
    ab('2026-11-24', 'Adit'), ab('2026-11-25', 'Adit', 10, 20000), ab('2026-11-26', 'Adit'), // telat
    ab('2026-11-24', 'Bima'), ab('2026-11-26', 'Bima'),                                       // bolos tgl 25 tanpa izin
    ab('2026-11-24', 'Alam', 5, 0), ab('2026-11-25', 'Alam'), ab('2026-11-26', 'Alam'),         // telat tapi bebas denda (denda 0)
    ab('2026-11-24', 'George'),
  ];
  const r = bonusKerajinanAbsen({ event, tim, absensi, hariIni: '2026-11-27' });
  assert.deepEqual(r.orang.sort(), ['Alam', 'Veri']);
  assert.equal(r.total, 400000);
  // izin tanggal 25 menyelamatkan Bima
  const izin = [{ kode_event: 'TGL26-11', tanggal: '2026-11-25', nama: 'Bima', status: 'OK' }];
  assert.ok(bonusKerajinanAbsen({ event, tim, absensi, izin, hariIni: '2026-11-27' }).orang.includes('Bima'));
  // yang pulang lebih awal (selesai kerja 25) tidak dianggap bolos tgl 26
  const timPulang = tim.map((o) => (o.nama === 'Bima' ? { ...o, selesai: '2026-11-24' } : o));
  assert.ok(bonusKerajinanAbsen({ event, tim: timPulang, absensi, hariIni: '2026-11-27' }).orang.includes('Bima'));
});

test('bonus kerajinan: nominal dari Pengaturan; event yang absensinya diarsipkan memakai KPI beku', () => {
  const d = aturBonus({});
  assert.deepEqual([d.absenEvent, d.nilaiBatas, d.nilaiNominal, d.gajiPokok, d.upahTetapHarian], [200000, 90, 500000, 2500000, null]);
  assert.deepEqual(d.upahSenior, { satu: 250000, dua: 200000, tigaEmpat: 150000, limaLebih: 100000 });
  const x = aturBonus({ bonus_absen_event: '150.000', bonus_nilai_batas: '95', bonus_nilai_nominal: '600000', upah_senior_5: '120000' });
  assert.deepEqual([x.absenEvent, x.nilaiBatas, x.nilaiNominal, x.upahSenior.limaLebih], [150000, 95, 600000, 120000]);
  assert.equal(upahSeniorHarian(1, d), 250000);
  assert.equal(upahSeniorHarian(2, d), 200000);
  assert.equal(upahSeniorHarian(3, d), 150000);
  assert.equal(upahSeniorHarian(4, d), 150000);
  assert.equal(upahSeniorHarian(5, d), 100000);
  assert.equal(upahSeniorHarian(7, d), 100000);
  assert.equal(upahSeniorHarian(5, aturBonus({ upah_harian_tetap: '175000' })), 175000); // upah datar menggantikan tingkat
  const arsipKpi = [
    { kode_event: 'TGL26-11', nama: 'Veri', data_json: JSON.stringify({ otomatis: { absen: { telat: 0, tidakHadir: 0, hadir: 3 } } }) },
    { kode_event: 'TGL26-11', nama: 'Adit', data_json: JSON.stringify({ otomatis: { absen: { telat: 2, tidakHadir: 0, hadir: 3 } } }) },
  ];
  const r = bonusKerajinanAbsen({ event, tim, absensi: [], arsipKpi, atur: { bonus_absen_event: '300000' }, hariIni: '2026-12-10' });
  assert.deepEqual(r.orang, ['Veri']);
  assert.equal(r.total, 300000);
});
