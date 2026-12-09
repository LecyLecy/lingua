<p align="left">
  <img src="assets/lingua-icon.svg" alt="Ikon Lingua" width="72" />
</p>

# Lingua

Lingua adalah aplikasi transkripsi langsung untuk membantu mahasiswa mengikuti pembicara berbahasa Indonesia atau Inggris. Gunakan mode **Otomatis (ID / EN)** atau pilih bahasa pembicara secara manual, izinkan mikrofon, lalu mulai mendengarkan. Aplikasi memproses suara di komputer sendiri dalam potongan 4 detik dan menampilkan hasilnya di browser. Di bagian atas ruang transkripsi tersedia panel opsional **Transkrip acuan (WER & CER)** untuk mengevaluasi hasil transkrip langsung, dan setelah sesi berhenti rekaman dapat diputar ulang atau diunduh sebagai WAV.

Jika Gemini dikonfigurasi, Lingua juga mendukung deteksi bahasa otomatis pada 2,5 detik awal (dengan fallback lokal Whisper), terjemahan otomatis ke bahasa lainnya sambil transkrip diperbarui, serta ringkasan sesi otomatis untuk transkrip minimal 40 kata.

![Tampilan aplikasi Lingua untuk transkripsi langsung Indonesia dan Inggris](assets/lingua-app-preview.png)

## Jalankan di komputer sendiri

Butuh Git dan Python 3.11 atau lebih baru. Contoh perintah berikut untuk PowerShell di Windows. Aplikasi berjalan di CPU. Dataset FLEURS hanya diperlukan jika kamu ingin menjalankan notebook.

**1. Siapkan proyek dan dependensi**

```powershell
git clone -b main https://github.com/LecyLecy/lingua.git
cd lingua
py -3.11 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r app/requirements.txt
```

Jika memakai versi Python yang lebih baru, sesuaikan `-3.11` dengan versi yang terpasang.

**2. Unduh Whisper Base dan checkpoint Lingua**

Jalankan perintah ini dari folder proyek untuk mengunduh [Whisper Base](https://huggingface.co/openai/whisper-base/tree/e37978b90ca9030d5170a5c07aadb050351a65bb) beserta konfigurasi dan tokenizer.

```powershell
.\.venv\Scripts\hf.exe download openai/whisper-base --revision e37978b90ca9030d5170a5c07aadb050351a65bb --include "*.json" "merges.txt" "model.safetensors" --local-dir models/whisper-base
New-Item -ItemType Directory -Force checkpoints/model_b/notebook_05_v1/E3
```

Unduh [checkpoint `latest.pt`](https://drive.google.com/file/d/1HD9Uhxll52GuqTPoNGecWa7biqChIsCC/view) dan simpan di `checkpoints/model_b/notebook_05_v1/E3/latest.pt`. Checkpoint ini berisi adapter **E2 noise, epoch 6**. Nama folder `E3` berasal dari penamaan run lama.

**3. Mulai server dan buka aplikasi**

```powershell
.\.venv\Scripts\python.exe -m uvicorn app.server:app --host 127.0.0.1 --port 8000
```

Selama server berjalan, buka [Lingua di http://127.0.0.1:8000](http://127.0.0.1:8000). Gunakan mode **Otomatis (ID / EN)** atau pilih **Bahasa Indonesia** / **Bahasa Inggris**, tekan **Mulai mendengarkan**, lalu izinkan akses mikrofon. Jika ingin mengecek akurasi langsung, tempel teks acuan di panel opsional **Transkrip acuan · WER & CER** lalu klik **Submit transkrip** sebelum merekam; WER dan CER otomatis tampil saat rekaman dihentikan.

## Terjemahan otomatis dengan API key Gemini sendiri

1. Buat API key untuk proyekmu di [Google AI Studio](https://aistudio.google.com/api-keys).
2. Jika server Lingua sudah berjalan, hentikan dengan **Ctrl+C**. Dari folder proyek, jalankan perintah berikut di PowerShell dengan mengganti `API_KEY_KAMU` dengan key milikmu:

   ```powershell
   $env:GEMINI_API_KEY = 'API_KEY_KAMU'
   .\.venv\Scripts\python.exe -m uvicorn app.server:app --host 127.0.0.1 --port 8000
   ```

3. Buka [Lingua](http://127.0.0.1:8000), gunakan mode **Otomatis (ID / EN)** atau pilih bahasa pembicara, lalu mulai mendengarkan. Pada mode otomatis, cuplikan awal 2,5 detik dikirim sekali ke Gemini untuk mendeteksi bahasa (jatuh balik ke Whisper lokal bila tidak tersedia). Transkrip Indonesia otomatis diterjemahkan ke Inggris, dan transkrip Inggris ke Indonesia. Setelah sesi berhenti, transkrip dengan minimal 40 kata (`SUMMARY_MIN_WORDS`) otomatis diringkas ke bahasa lawan.

Supaya key tetap tersimpan saat terminal ditutup, buat file `.env` di folder utama Lingua dan isi dengan `GEMINI_API_KEY=API_KEY_KAMU`. Jalankan ulang server setelah mengubah file. Jika key juga diatur di terminal, server memakai nilai dari terminal.

Model bawaan adalah `gemini-3.5-flash-lite`. Untuk memakai model Gemini lain yang mendukung keluaran teks, atur `$env:GEMINI_MODEL = 'nama-model'` sebelum menjalankan server.

Simpan API key di server dan jangan masukkan ke file Git atau kode browser. Transkripsi ASR tetap dijalankan oleh Whisper di komputermu (pada mode manual, audio 100% lokal). Gemini membutuhkan internet dan kuota mengikuti proyek Google milikmu. Tanpa key atau jika Gemini gagal, transkripsi lokal tetap berjalan.

## Hasil model dan eksperimen

Angka di bawah memakai split validasi FLEURS (`dev`). WER adalah persentase kesalahan kata. Semakin rendah, semakin baik. Rata-rata memberi bobot yang sama untuk kedua bahasa.

| Model | Konfigurasi | Epoch terbaik | WER Indonesia | WER Inggris | Rata-rata WER |
| --- | --- | ---: | ---: | ---: | ---: |
| Model A | CNN + BiGRU + CTC, dilatih dari awal | 24 | 87,02% | 94,70% | 90,86% |
| Model B | Baseline Whisper Base + LoRA | 3 | 32,71% | 12,23% | 22,47% |
| E1 | Learning rate lebih rendah, `5e-5` | 4 | 39,12% | **11,89%** | 25,51% |
| E2 | Noise Gaussian sintetis pada data latih | 6 | **31,77%** | 12,41% | **22,09%** |
| E3 | Dropout LoRA naik ke `0,10` | 5 | 32,80% | 12,74% | 22,77% |

**E2 dipakai di aplikasi** karena WER rata-rata dan WER Indonesia paling rendah. **E1** mencatat WER Inggris terendah pada dev. [Perbandingan model](notebooks/03_model_b.ipynb) · [Eksperimen E1, E2, dan E3](notebooks/04_eksperimen.ipynb)

![Grafik WER dev E1 dan E2 untuk Indonesia, Inggris, dan rata-rata kedua bahasa](assets/lingua-e1-e2-dev.png)

### Kurva training E2

WER train diukur pada 100 rekaman per bahasa. WER dev dihitung pada seluruh split dev. Epoch 6 dipilih karena rata-rata WER dev paling rendah. [Notebook eksperimen](notebooks/04_eksperimen.ipynb)

![Grafik loss dan WER train serta dev E2 sepanjang enam epoch](assets/lingua-e2-training.png)

### Hasil test E2

| Bahasa | Rekaman test | WER audio utuh | CER audio utuh | WER potongan 4 detik |
| --- | ---: | ---: | ---: | ---: |
| Indonesia | 687 | 35,73% | 12,92% | 47,44% |
| Inggris | 647 | 14,66% | 6,59% | 42,17% |

CER mengukur kesalahan karakter. Potongan 4 detik tanpa overlap dipilih untuk transkripsi langsung karena memberi WER Indonesia dan rata-rata dua bahasa terendah di antara metode potongan yang diuji. Angka ini diukur pada rekaman FLEURS. [Evaluasi audio utuh](notebooks/05_test.ipynb) · [Perbandingan empat metode](https://colab.research.google.com/drive/1yQl22FW6yGGwCUGfbkV0Nl7LMzmH54YE#scrollTo=TZ-L-1XZkL9c)

### Evaluasi langsung aplikasi (Ruang uji)

![Tampilan halaman Ruang uji Lingua untuk perbandingan kondisi bersih dan bising](assets/lingua-testing-preview.png)

Untuk pengujian berikutnya, tersedia [20 kalimat Indonesia dan 20 kalimat Inggris](docs/KALIMAT_UJI.md) yang sudah diperiksa terhadap transkrip FLEURS lokal. Daftar baru ini belum dipakai untuk menghasilkan angka di bawah.

Pengujian langsung melalui mikrofon di `/testing` pada CPU lokal (10 kalimat Indonesia, 75 kata acuan; 10 kalimat Inggris, 89 kata acuan) membandingkan audio asli terhadap audio yang dicampur dengung ventilasi sintetis (target SNR 10 dB) pada potongan 4 detik:

| Bahasa | WER bersih | WER suara latar (10 dB) | Jeda proses bersih (rata-rata) | Jeda proses bising (rata-rata) |
| --- | ---: | ---: | ---: | ---: |
| Indonesia | 30,67% | 36,00% | 390,3 ms | 737,2 ms |
| Inggris | 13,48% | 14,61% | 293,4 ms | 557,3 ms |
| **Gabungan** | **21,34%** | **24,39%** | **341,9 ms** | **647,3 ms** |

Jeda proses diukur setelah tiap potongan 4 detik selesai direkam (jeda bising mencakup antrean inferensi pembanding pada CPU). Rincian lengkap ada di [docs/MODEL.md](docs/MODEL.md).

## Folder penting

| Folder | Isi |
| --- | --- |
| [`app/`](app/) | Server transkripsi dan antarmuka browser. |
| [`notebooks/`](notebooks/) | Enam notebook lokal untuk audit data, training, eksperimen, evaluasi test, dan perbandingan potongan. |
| [`data/`](data/README.md) | Panduan menyiapkan dataset Google FLEURS Indonesia dan Inggris. |
| [`docs/`](docs/) | Dokumentasi model, hasil eksperimen, dan kriteria proyek. |
| [`assets/`](assets/) | Ikon dan grafik yang dipakai README. |
| `models/` dan `checkpoints/` | Bobot Whisper dan checkpoint. Folder lokal yang disiapkan saat instalasi. |
| `results/` | File hasil yang ditulis notebook ketika evaluasi dijalankan. |
