# Rencana dan status notebook eksperimen

Nama dokumen dipertahankan sebagai referensi lama. Notebook eksperimen sekarang bernomor **04**, sedangkan notebook **05** mengevaluasi model terpilih pada test. Notebook 03 membandingkan Model A dan baseline Model B pada dev; notebook 06 membandingkan metode pemotongan audio.

## Desain eksperimen

Baseline Model B adalah Whisper Base yang dilatih dengan LoRA: rank 8, alpha 16, dropout 0,05, learning rate 1e-4, tanpa noise. Setiap run dimulai dari Whisper Base pretrained yang sama dan mempertahankan pengaturan baseline kecuali satu variabel.

| Kondisi | Variabel yang berubah | Folder run lama | Status |
| --- | --- | --- | --- |
| Baseline Model B | Tidak ada | `E1` | Selesai |
| E1 | Learning rate menjadi 5e-5 | `E2` | Selesai |
| E2 | Noise Gaussian sintetis pada train, SNR 15 dB, peluang 50% | `E3` | Selesai |
| E3 | Dropout LoRA menjadi 0,10 | `E3_dropout_010` | Selesai |

E2 noise dipilih berdasarkan rata-rata WER dev kedua bahasa. Run lama E4 mengubah learning rate dan noise sekaligus dan tidak termasuk tiga eksperimen satu variabel dalam rancangan sekarang. Rincian hasil dan keterbatasan ada di [MODEL.md](MODEL.md).

## Pelaporan

- Tampilkan perubahan, alasan, split, konfigurasi, dan aturan pemilihan checkpoint untuk setiap kondisi.
- Tampilkan WER dan CER per bahasa, waktu training, serta parameter total dan yang dilatih. Untuk training, tampilkan loss dan metrik train/dev per epoch jika tersedia.
- Metrik train memakai subset tetap 100 audio per bahasa, sedangkan dev memakai seluruh sampel. Loss train dihitung saat update, sementara loss dev dihitung pada mode evaluasi dan mengecualikan audio lebih dari 30 detik.
- Tampilkan contoh prediksi dan teks acuan, serta grafik dan tabel yang mendukung pembahasan performa dan indikasi overfitting atau underfitting. Jangan membuat metrik yang tidak tercatat.
- Contoh noise sebelum/sesudah dan grafik learning rate tersedia pada notebook 04. Noise sintetis belum membuktikan ketahanan terhadap suasana kelas nyata.

## Hal yang masih perlu ditinjau

- Evaluasi ulang Notebook 06 selesai. Setelah ambang amplitudo 0,005 dihapus dari notebook, WER dan CER audio utuh sama dengan Notebook 05. Potongan 4 detik tanpa overlap dipertahankan. Evaluasi dampak ambang pada aplikasi masih terbuka. Lihat [hasil pengujian](MODEL.md).
- Data test sudah pernah digunakan dan ikut memengaruhi pilihan metode potongan. Gunakan data independen jika membutuhkan estimasi akhir yang belum dipakai dalam pemilihan.
- Untuk uji mikrofon berikutnya, gunakan [kalimat uji di luar FLEURS lokal](KALIMAT_UJI.md). Hasil uji model pada Notebook 05 dan 06 tetap dilaporkan terpisah.
- Pengujian langsung aplikasi pada CPU lokal (10 kalimat Indonesia + 10 kalimat Inggris, audio bersih vs dengung ventilasi sintetis SNR 10 dB) beserta pengukuran jeda pemrosesan sudah dilakukan di Ruang Uji (`/testing`); lihat [MODEL.md](MODEL.md). User testing minimal 5 target pengguna dan uji kondisi bising ruang nyata masih diperlukan.
