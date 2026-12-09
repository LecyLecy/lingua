# Model dan hasil Lingua

Model A adalah CNN + BiGRU + CTC yang dilatih dari awal. Model B adalah Whisper Base multilingual dengan adapter LoRA. Notebook 03 membandingkan keduanya pada dev; Model B dipilih untuk eksperimen di notebook 04.

| Model | Checkpoint terbaik | Parameter | WER dev Indonesia | WER dev Inggris |
| --- | --- | ---: | ---: | ---: |
| Model A | Epoch 24 | 1.854.199 | 87,02% | 94,70% |
| Baseline Model B | Epoch 3 | 72.888.832 | 32,71% | 12,23% |

Model A memakai AdamW, learning rate 1e-3, batch 32, dan maksimal 35 epoch. Baseline Model B memakai AdamW, learning rate 1e-4, batch 1 dengan akumulasi 8, maksimal 6 epoch, dan LoRA rank 8, alpha 16, dropout 0,05 pada `q_proj` dan `v_proj`. Adapter memiliki 294.912 parameter yang dilatih. Whisper Base asli merupakan referensi pretrained, sedangkan baseline eksperimen adalah Model B yang sudah menggunakan LoRA.

## Eksperimen Model B

Setiap run dimulai dari bobot Whisper Base pretrained yang sama, dengan satu pengaturan berbeda dari baseline. Folder checkpoint mempertahankan nama run lama.

| Kondisi | Perubahan dari baseline | Folder run lama | Epoch terbaik | WER dev ID | WER dev EN | Rata-rata WER dev | Waktu training |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: |
| Baseline | Tidak ada noise | `E1` | 3 | 32,71% | 12,23% | 22,47% | 63,57 menit |
| E1 | Learning rate 5e-5 | `E2` | 4 | 39,12% | 11,89% | 25,51% | 63,27 menit |
| E2 | Noise Gaussian sintetis, SNR 15 dB, peluang 50% pada train | `E3` | 6 | 31,77% | 12,41% | 22,09% | 69,85 menit |
| E3 | Dropout LoRA 0,10 | `E3_dropout_010` | 5 | 32,80% | 12,74% | 22,77% | 63,07 menit |

E2 noise dipilih berdasarkan rata-rata WER dev kedua bahasa. Noise sintetis saat training belum membuktikan ketahanan terhadap kebisingan kelas sebenarnya. WER train dihitung pada subset tetap 100 audio per bahasa, sedangkan WER dev menggunakan seluruh dev; loss train dan dev juga dihitung dalam kondisi berbeda.

## Evaluasi test dan pemotongan

Notebook 05 melaporkan hasil test E2 noise, epoch 6, pada 687 audio Indonesia dan 647 audio Inggris: WER/CER Indonesia 35,73%/12,92% dan Inggris 14,66%/6,59%.

Notebook 06 menguji ulang checkpoint yang sama pada 687 rekaman Indonesia dan 647 rekaman Inggris, tanpa menambahkan noise pada input. Keempat metode mencakup semua rekaman dan menghasilkan 5.336 prediksi.

| Metode | WER Indonesia | WER Inggris | Rata-rata WER |
|---|---:|---:|---:|
| Audio utuh | 35,73% | 14,66% | 25,20% |
| 3 detik | 59,21% | 52,47% | 55,84% |
| 4 detik | 47,44% | 42,17% | 44,80% |
| 4 detik + overlap 1 detik | 57,53% | 34,41% | 45,97% |

Pada evaluasi lama, ambang amplitudo 0,005 membuat transkrip audio utuh kosong untuk 120 dari 647 rekaman Inggris. Setelah ambang tersebut dihapus dari notebook, WER dan CER audio utuh untuk kedua bahasa sama dengan Notebook 05. Potongan 4 detik tanpa overlap dipertahankan di aplikasi karena WER Indonesia dan rata-rata WER keduanya paling rendah di antara metode potongan. Data test FLEURS ikut memengaruhi pilihan metode, sehingga estimasi akhir yang independen memerlukan data lain. [Hasil Colab Notebook 06](https://colab.research.google.com/drive/1yQl22FW6yGGwCUGfbkV0Nl7LMzmH54YE#scrollTo=TZ-L-1XZkL9c)

## Evaluasi langsung aplikasi (Ruang uji)

Aplikasi (`/testing`) telah diuji secara langsung melalui mikrofon pada CPU lokal menggunakan 10 kalimat Bahasa Indonesia (75 kata acuan) dan 10 kalimat Bahasa Inggris (89 kata acuan), dengan membandingkan audio asli terhadap audio yang dicampur dengung ventilasi sintetis (loop 8 detik, target SNR 10 dB) pada potongan 4 detik tanpa overlap.

| Bahasa | Kalimat | Kata acuan | WER bersih | WER suara latar (10 dB) | Jeda proses bersih (rata-rata / median) | Jeda proses bising (rata-rata / median) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Indonesia | 10 | 75 | 30,67% | 36,00% | 390,3 ms / 325,4 ms | 737,2 ms / 632,7 ms |
| Inggris | 10 | 89 | 13,48% | 14,61% | 293,4 ms / 286,9 ms | 557,3 ms / 541,7 ms |
| **Gabungan** | **20** | **164** | **21,34%** | **24,39%** | **341,9 ms** | **647,3 ms** |

WER tabel dihitung sebagai total kesalahan dibagi total kata acuan (rata-rata per kalimat: 22,00% bersih dan 25,47% suara latar). Jeda proses diukur setelah potongan 4 detik selesai direkam; jeda kondisi bising mencakup antrean inferensi pembanding pada CPU yang sama. Pengujian ini baru dilakukan oleh pengembang (1 pembicara) dengan noise sintetis, sehingga belum menggantikan user testing dengan minimal 5 target pengguna maupun pengujian kebisingan kelas nyata.

## Aplikasi

[Empat puluh kalimat baru](KALIMAT_UJI.md) tersedia untuk pengujian berikutnya. Kalimat tersebut telah diperiksa untuk kecocokan persis terhadap FLEURS lokal. Belum ada skor baru dari daftar ini.

Aplikasi menggunakan checkpoint E2 noise (folder lama `E3`), epoch 6. Transkripsi berjalan lokal pada CPU dengan potongan 4 detik tanpa overlap. Aplikasi masih menggunakan ambang amplitudo 0,005. Noise input opsional dan nonaktif secara default. Halaman utama menyediakan panel **Transkrip acuan · WER & CER (opsional)** untuk evaluasi langsung, serta pemutar **Rekaman sesi** (WAV lokal di memori browser dengan tombol **Unduh WAV**). Pengujian pengguna dengan minimal 5 target pengguna masih diperlukan sebelum menarik kesimpulan penuh mengenai penggunaan nyata.

Jika `GEMINI_API_KEY` dikonfigurasi, Gemini menyediakan tiga fitur tambahan tanpa menggantikan ASR lokal: deteksi bahasa awal (cuplikan 2,5 detik pertama pada mode **Otomatis (ID / EN)**, dengan fallback lokal Whisper; mode manual menjaga audio 100% lokal), terjemahan paralel Indonesia ↔ Inggris, dan ringkasan pasca-rekaman otomatis untuk transkrip minimal 40 kata (`SUMMARY_MIN_WORDS`). Inferensi Whisper serta perhitungan WER/CER tetap berjalan lokal. Panggilan langsung ke Gemini berhasil pada uji fungsi lokal, tetapi kualitas dan jeda fitur Gemini belum dievaluasi secara sistematis.

Lihat [panduan notebook](../notebooks/README.md) untuk path data dan checkpoint, serta [panduan aplikasi](../app/README.md) untuk menjalankannya.
