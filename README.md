<p align="left">
  <img src="assets/lingua-icon.svg" alt="Lingua icon" width="72" />
</p>

# Lingua

Proyek Deep Learning dan Speech Recognition untuk membantu mahasiswa mengikuti pembicara bahasa Indonesia atau Inggris melalui transkripsi langsung yang diproses secara lokal.

Tujuan aplikasi: menampilkan transkrip bahasa Indonesia atau Inggris saat pembicara masih berbicara. Pengenalan suara dijalankan secara lokal. Ukur akurasi, kecepatan, dan tanggapan pengguna nyata; jangan membuat hasil pengujian.

## Mulai

1. Unduh Google FLEURS Indonesia dan Inggris: lihat [panduan data](data/README.md).
2. Periksa data dan kembangkan model di [notebooks/](notebooks/).
3. Jalankan aplikasi melalui [panduan app](app/README.md). Transkripsi lokal memakai model E2 noise, yang tersimpan di folder run lama `E3`.

Data tidak disimpan di Git; setiap anggota perlu mengunduhnya sendiri.

Kriteria tugas dan hal yang belum terpenuhi ada di [kriteria final project](docs/KRITERIA_FINAL_PROJECT.md).

## Status eksperimen

Notebook 03 membandingkan Model A dengan baseline Model B pada dev. Notebook 04 membandingkan baseline Model B dengan E1–E3; E2 dengan noise, epoch 6, memiliki rata-rata WER dev terendah (22,09%). Notebook 05 mengevaluasi model terpilih pada test dan notebook 06 membandingkan pemotongan audio. Lihat [rincian model dan keterbatasan hasil](docs/MODEL.md).

## Notebook lokal

Notebook di `notebooks/` memakai data dari `data/`, checkpoint dari `checkpoints/`, dan menyimpan hasil di `results/`. Panduan dependensi dan lokasi tiap checkpoint ada di [panduan notebook](notebooks/README.md). Training penuh ditujukan untuk Colab T4; GPU lokal 4 GB mungkin tidak cukup untuk batch yang sama.

Untuk menyiapkan Whisper Base dan checkpoint E2 noise di laptop, ikuti [panduan aplikasi](app/README.md).
