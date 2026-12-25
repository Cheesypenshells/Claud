# Profil Cheesy Pen Shells

Disusun 2026-12-25 dari dokumen di branch lain repo ini; belum dikonfirmasi ulang oleh
Komisaris. Staff tidak boleh menebak bagian yang masih BELUM DIISI.

## Bisnis
- Usaha utama: booth oyster bakar keju yang keliling event dan bazar di kota-kota Indonesia.
- "IO" berarti event organizer (EO).
- Harga per pcs (rancangan sistem; konfirmasi dulu sebelum dipakai untuk promosi):

| Menu | Jawa | Sumatra | Kalimantan | Min. order |
|---|---|---|---|---|
| Garlic | 15.000 | 20.000 | 25.000 | 5 pcs |
| Mozzarella | 20.000 | 25.000 | 30.000 | 5 pcs |
| Seafood Mozzarella | 25.000 | 30.000 | 35.000 | 5 pcs |
| Fresh oyster | 30.000 | 35.000 | 40.000 | 2 pcs |

- Produk lain yang sedang dibuat: sistem pantau uang masuk dan kasir tenant untuk EO.
- Target tahun ini: BELUM DIISI
- Event berikutnya: BELUM DIISI

## Robot
- Robot yang dipantau: bot WhatsApp "kantor AI"
  (pembukuan event, stok, absensi, KPI; data di Google Sheets).
  Ini kesimpulan dari arahan fokus ke Cheesy Pen Shells, belum dikonfirmasi Komisaris.
- Robot trading (branch `ccr-4b336a49-aauhtn`) di luar fokus sekarang.
- Akses ke data atau log yang sedang berjalan: BELUM DIISI
- Tanda robot normal: BELUM DIISI

## Merek
- Warna: navy `#22348C`, kuning `#F6B800`, latar kertas.
- Huruf: Barlow Condensed (judul), Nunito (isi), Caveat (aksen).
- Logo dan foto menu: `docs/img/` di branch manajemen.
- Instagram: @cheesypenshells (visual makanan), @geov10 (cerita pendiri).

## Pemasaran
- Audit Instagram, ide konten, dan SOP kolaborasi influencer: folder `konten/` di branch konten.
- Temuan audit 8 Nov 2026: tarikan keju, close-up oyster bakar, dan api besar ramai
  ditonton; poster statis sepi.
- Target customer: BELUM DIISI
- Anggaran: BELUM DIISI

## Di mana pekerjaan lama

Semuanya di branch lain, belum digabung ke `main`.

| Isi | Branch |
|---|---|
| Bot WhatsApp, kasir, SOP, gambar merek (manajemen) | `claude/cheesy-pen-shells-management-nq92xx` |
| Konten Instagram dan produksi video | `claude/talent-content-creation-a74joh` |
| Sistem pantau uang masuk untuk EO | `ccr-5fd6511e-wwsj6e` |
| Dashboard pembuat video | `claude/video-creator-agentic-dashboard-f0k4nt` |

Cara membaca tanpa pindah branch:

    git fetch origin <branch>
    git ls-tree -r --name-only FETCH_HEAD
    git show FETCH_HEAD:<file>
