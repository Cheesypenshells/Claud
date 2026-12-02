# Cipatu — Website Pemesanan Laundry Sepatu

Customer buka link dari bio Instagram → isi nama, nomor WhatsApp, 3 foto sepatu (atas, kiri, kanan),
pilih bahan & waktu pengerjaan → pesanan tercatat, lalu customer menekan tombol
"Kirim pesanan ke WhatsApp admin" sehingga rincian pesanan + link 3 foto masuk ke chat WA 085759728386. Admin cek foto, beri harga, lalu kirim harga &
estimasi selesai ke customer lewat WhatsApp dengan satu tombol.

## Halaman
| Alamat | Untuk | Isi |
|---|---|---|
| `/` | Customer | Form pesanan (bisa banyak sepatu sekaligus, maks. 10) + daftar harga |
| `/pesanan/<kode>` | Customer | Status pesanan, rincian per sepatu, jadwal, estimasi selesai |
| `/admin` | Admin | **Jadwal**: pengingat, jadwal jemput/terima, antrian cuci (tenggat terdekat dulu), siap diambil |
| `/admin/pesanan` | Admin | Semua pesanan (filter per status) |
| `/admin/pesanan/<id>` | Admin | Detail: foto tiap sepatu, ubah pilihan/harga/jadwal/status, kirim ke WhatsApp |

### Alur kerja admin
1. Pesanan masuk → muncul di **Jadwal jemput & terima** sesuai tanggal/jam pilihan customer.
2. Sepatu sudah di tangan → tekan **Sudah diterima**. Tenggat tiap sepatu dihitung otomatis
   (Reguler +3 hari, Instan +1 hari) dan sepatu masuk **Antrian cuci**.
3. Antrian cuci diurutkan dari tenggat terdekat (instan didahulukan). Tekan **Selesai + foto hasil** per sepatu,
   unggah foto hasil sisi kiri, kanan, dan depan. Customer bisa melihat foto sebelum & sesudah di link pesanannya.
4. Semua sepatu di satu pesanan selesai → pesanan pindah ke **Siap diambil**. Tekan **Kabari via WA**,
   lalu **Sudah diambil** saat diserahkan.
5. **Pengingat** di atas menandai yang terlambat dan yang harus selesai/dijemput hari ini.

## Harga (ubah di `src/config.js`)
Harga langsung dihitung otomatis di form customer:

**Per sepatu = jenis cucian + tambahan bahan + tambahan tingkat kotor + tambahan kecepatan**

**Total pesanan = jumlah semua sepatu + Rp25.000 jika jam antar/jemput di luar 09.00–17.00 (sekali per pesanan)**

| Jenis cucian (kotor standar) | Harga |
|---|---|
| Crocs / Sandal | Rp25.000 |
| Sepatu – Cuci Luar | Rp35.000 |
| Sepatu – Cuci Luar Dalam | Rp45.000 |

| Bahan (hanya yang bisa ditangani) | Tambahan |
|---|---|
| Mesh, Knit, Canvas | – |
| Suede | +Rp25.000 |
| Leather (Kulit) | +Rp30.000 |
| Nubuck | +Rp50.000 |

Crocs/Sandal tidak perlu memilih bahan.

| Tingkat kotor | Tambahan |
|---|---|
| Level 1 – kotor standar | – |
| Level 2 – kotor cukup parah | +Rp10.000 |
| Level 3 – kotor sangat parah | +Rp20.000 |

| Lainnya | Tambahan |
|---|---|
| Reguler (2–3 hari) | – |
| Instan (1 hari) | +Rp75.000 |
| Jam antar/jemput di luar 09.00–17.00 (jemput maks. 10 km), sekali per pesanan | +Rp25.000 |

Foto contoh tingkat kotor ada di `public/contoh/` (saat ini masih ilustrasi). Ganti dengan foto asli,
lalu sesuaikan `image` di `dirtLevels` pada `src/config.js`.

Admin bisa mengubah pilihan tiap sepatu jika kondisinya berbeda dari foto, dan mengisi penyesuaian harga
(minus untuk diskon).

## Menjalankan
Butuh Node.js 22.13 atau lebih baru.

```bash
npm install
ADMIN_PASSWORD=ganti-password-ini npm start
```
Buka http://localhost:3000 (customer) dan http://localhost:3000/admin (login: `admin` / password di atas).

## Pengaturan (environment variable)
| Nama | Wajib | Keterangan |
|---|---|---|
| `ADMIN_PASSWORD` | Ya | Password halaman admin. Tanpa ini `/admin` nonaktif. |
| `ADMIN_USER` | | Username admin (default `admin`) |
| `BUSINESS_NAME` | | Nama usaha (default `Cipatu`) |
| `BUSINESS_TAGLINE` | | Kalimat di bawah judul |
| `WHATSAPP_NUMBER` | | Nomor WA admin yang menerima pesanan (default `085759728386`) |
| `INSTAGRAM_HANDLE` | | Akun IG ditampilkan di header |
| `PUBLIC_URL` | | Alamat website, mis. `https://pesan.tokoanda.com` (untuk link di pesan WA) |
| `DATA_DIR` / `UPLOAD_DIR` | | Lokasi database & foto (default `./data`, `./uploads`) |
| `PORT` | | Default 3000 |

## Online-kan (deploy)
Website ini butuh server yang **menyimpan file secara permanen** (database + foto).
Pilihan mudah: Railway / Render / Fly.io dengan *persistent volume/disk*, atau VPS biasa.
Arahkan `DATA_DIR` dan `UPLOAD_DIR` ke volume tersebut, set `ADMIN_PASSWORD`, lalu taruh
alamat websitenya di bio Instagram.

> Backup folder `data/` dan `uploads/` secara berkala.
