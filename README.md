# Cipatu — Website Pemesanan Laundry Sepatu

Customer buka link dari bio Instagram → isi nama, nomor WhatsApp, 3 foto sepatu (atas, kiri, kanan),
pilih bahan & waktu pengerjaan → pesanan tercatat, lalu customer menekan tombol
"Kirim pesanan ke WhatsApp admin" sehingga rincian pesanan + link 3 foto masuk ke chat WA 085759728386. Admin cek foto, beri harga, lalu kirim harga &
estimasi selesai ke customer lewat WhatsApp dengan satu tombol.

## Halaman
| Alamat | Untuk | Isi |
|---|---|---|
| `/` | Customer | Form pesanan + daftar harga |
| `/pesanan/<kode>` | Customer | Status pesanan, harga final, estimasi selesai |
| `/admin` | Anda | Daftar pesanan (filter per status) |
| `/admin/pesanan/<id>` | Anda | Lihat 3 foto, isi kotoran/kerusakan/harga/status, kirim ke WhatsApp |

## Harga (ubah di `src/config.js`)
Harga langsung dihitung otomatis di form customer:

**Total = jenis cucian + tambahan bahan + tambahan tingkat kotor + tambahan kecepatan + tambahan di luar jam operasional**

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
| Antar/ambil di luar jam operasional 09.00–17.00 (maks. 10 km) | +Rp25.000 |

Foto contoh tingkat kotor ada di `public/contoh/` (saat ini masih ilustrasi). Ganti dengan foto asli,
lalu sesuaikan `image` di `dirtLevels` pada `src/config.js`.

Admin bisa mengubah pilihan jika kondisi sepatu berbeda dari foto, dan mengisi penyesuaian harga
(minus untuk diskon). Estimasi selesai terisi otomatis saat status diubah ke "Sedang dikerjakan".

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
