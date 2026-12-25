# Claud
Kantor cheesy pen shells

## Pantau Uang Masuk

Aplikasi web untuk event organizer (EO): kasir untuk tenant, pencocokan uang masuk, dan peringatan jika ada selisih.

### Coba demo

Perlu [Node.js](https://nodejs.org) 22.13 atau lebih baru. Tidak ada paket lain yang perlu dipasang.

```
npm run demo
```

Buka http://localhost:3000. Kata sandi semua akun: `demo12345`.

| Peran | Email |
|---|---|
| EO | eo@demo.id |
| Karyawan | kasir.oyster@demo.id (contoh dapur), kasir.pasta@demo.id, kasir.kopi@demo.id, kasir.sate@demo.id |
| Pemilik tenant | pemilik.pasta@demo.id |

### Cara uang dibuktikan

| Cara bayar | Bukti | Bisa dipalsukan kasir? |
|---|---|---|
| QRIS otomatis (Midtrans) | Status ditanyakan langsung ke Midtrans | Tidak |
| QR vendor | Laporan CSV vendor yang diimpor EO | Tidak, selama EO mengunduh sendiri laporannya |
| Tunai | Uang laci dihitung saat tutup shift | Selisih ketahuan jika pesanannya dicatat |

Pesanan QR vendor dicocokkan memakai nomor referensi, lalu nominal yang sama dengan selisih waktu maksimal 15 menit.
Jika beberapa pesanan bernominal sama terjadi berdekatan, jumlah uang yang hilang tetap benar, tetapi pesanan yang ditunjuk bisa tertukar.
Peringatan adalah tanda untuk diperiksa, bukan bukti kecurangan.

**Yang belum bisa ketahuan:** penjualan yang sama sekali tidak dicatat dan uangnya tidak lewat vendor, misalnya tunai langsung masuk kantong atau pelanggan diberi QR pribadi karyawan.

### Cek jumlah yang dimasak

1. Tambahkan bahan yang dihitung (misalnya Oyster) di tab Tenant dan menu, lalu isi per porsi pada produknya (misalnya 6).
2. Dapur menekan "Mulai masak" dan "Selesai" untuk setiap antrian. Masakan gagal atau tester dicatat di tab Dapur.
3. Stok dihitung saat buka dan tutup. Stok terpakai dibandingkan dengan pesanan ditambah catatan di luar pesanan.
4. Kamera (jika sudah ada) melaporkan jumlah yang terlihat dimasak. Peringatan muncul jika kelebihan terlihat minimal dua kali berturut-turut.

Program penghitung di lokasi **belum dibuat** karena memerlukan rekaman dari kamera yang sebenarnya. Ia akan mengirim hitungan ke:

```
POST /api/kamera/hitung
Authorization: Bearer <kunci dari tab Kamera>
Content-Type: application/json

{"bahan": "Oyster", "jumlah": 10}
```

### Pemakaian sungguhan

```
npm run buat-eo -- "Nama EO" email@contoh.com
npm start
```

- Port dan folder data diatur lewat `PORT` dan `DATA_DIR` (bawaan: 3000 dan `data`).
- Pasang di belakang HTTPS (misalnya Caddy atau nginx) yang mengirim `X-Forwarded-Proto: https`.
- Cadangkan seluruh folder `data`. `secret.key` diperlukan untuk membaca server key Midtrans yang tersimpan.
- Uji dengan akun Midtrans Sandbox sebelum memakai mode produksi.

### Tes

```
npm test
```
