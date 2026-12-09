<div align="center">
  <img src="assets/lingua-logo.svg" alt="Ikon Lingua" width="76" />
  <h1>Lingua</h1>
  <p>
    Aplikasi transkripsi langsung lokal untuk Bahasa Indonesia dan Bahasa Inggris berbasis <strong>Whisper Base + LoRA</strong>.
  </p>
  <p>
    <img src="https://img.shields.io/badge/Python-3.11%2B-3776AB?style=flat-square&logo=python&logoColor=white" alt="Python 3.11+" />
    <img src="https://img.shields.io/badge/ASR-Whisper%20Base%20%2B%20LoRA-0F766E?style=flat-square" alt="Whisper Base + LoRA" />
    <img src="https://img.shields.io/badge/Backend-FastAPI-009688?style=flat-square&logo=fastapi&logoColor=white" alt="FastAPI" />
    <img src="https://img.shields.io/badge/Frontend-React%20%2B%20Vite-1E293B?style=flat-square&logo=react&logoColor=61DAFB" alt="React + Vite" />
    <img src="https://img.shields.io/badge/Dataset-Google%20FLEURS%20(ID%20%2F%20EN)-4285F4?style=flat-square" alt="Google FLEURS ID/EN" />
  </p>
  <p>
    <a href="#fitur-utama">Fitur</a> ·
    <a href="#menjalankan-di-komputer-sendiri">Instalasi</a> ·
    <a href="#terjemahan-dan-ringkasan-dengan-gemini-opsional">Gemini Opsional</a> ·
    <a href="#model-dan-hasil-eksperimen">Model &amp; Eksperimen</a> ·
    <a href="#ruang-uji-dan-evaluasi-langsung">Ruang Uji</a> ·
    <a href="#struktur-proyek">Struktur Proyek</a>
  </p>
</div>

<br />

Lingua membantu mahasiswa mengikuti pembicara berbahasa Indonesia atau Inggris melalui transkripsi langsung di browser. Seluruh proses pengenalan suara berjalan lokal di komputer pengguna menggunakan potongan audio 4 detik tanpa API ASR eksternal.

![Tampilan aplikasi Lingua untuk transkripsi langsung Indonesia dan Inggris](assets/lingua-app-preview.png)

---

## Fitur Utama

- **Transkripsi Lokal Real-Time:** Menjalankan `openai/whisper-base` dengan adapter LoRA (E2 noise, epoch 6) secara lokal di CPU menggunakan potongan 4 detik tanpa overlap.
- **Mode Bahasa Otomatis dan Manual:** Mendukung deteksi bahasa otomatis pada 2,5 detik awal (lewat Gemini dengan fallback lokal Whisper) atau pilihan manual Bahasa Indonesia dan Bahasa Inggris yang menjaga audio 100% lokal.
- **Evaluasi Akurasi Langsung (WER & CER):** Panel opsional **Transkrip acuan** di halaman utama menghitung WER dan CER secara otomatis begitu sesi selesai.
- **Pemutar dan Unduhan Rekaman Sesi:** Setelah sesi berhenti, audio mikrofon asli (WAV 16 kHz mono) dapat diputar ulang langsung di browser atau diunduh sebagai file WAV.
- **Ruang Uji Bersih vs. Bising (`/testing`):** Membandingkan hasil transkripsi audio asli melawan audio yang dicampur dengung ventilasi sintetis (SNR 10 dB) secara simultan hingga 20 kalimat, lengkap dengan ekspor CSV dan WAV.
- **Terjemahan dan Ringkasan Opsional (Gemini):** Jika `GEMINI_API_KEY` dipasang, transkrip diterjemahkan paralel ke bahasa lawan (Indonesia ↔ Inggris) dan diringkas otomatis setelah sesi berhenti untuk transkrip minimal 40 kata.

---

## Menjalankan di Komputer Sendiri

Prasyarat: **Git** dan **Python 3.11 atau lebih baru**. Aplikasi berjalan di CPU. Dataset Google FLEURS hanya diperlukan jika ingin menjalankan ulang notebook pelatihan atau evaluasi.

### 1. Siapkan repositori dan virtual environment

**Windows (PowerShell):**
```powershell
git clone -b main https://github.com/LecyLecy/lingua.git
cd lingua
py -3.11 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r app/requirements.txt
```

<details>
<summary>macOS / Linux (Bash / Zsh)</summary>

```bash
git clone -b main https://github.com/LecyLecy/lingua.git
cd lingua
python3.11 -m venv .venv
.venv/bin/python -m pip install -r app/requirements.txt
```

</details>

> Jika memakai versi Python lain (3.11+), sesuaikan perintah `py -3.11` atau `python3.11` dengan versi yang terpasang.

### 2. Unduh Whisper Base dan checkpoint Lingua

Unduh bobot dasar [Whisper Base](https://huggingface.co/openai/whisper-base/tree/e37978b90ca9030d5170a5c07aadb050351a65bb) beserta konfigurasi dan tokenizernya dari folder utama proyek:

**Windows (PowerShell):**
```powershell
.\.venv\Scripts\hf.exe download openai/whisper-base --revision e37978b90ca9030d5170a5c07aadb050351a65bb --include "*.json" "merges.txt" "model.safetensors" --local-dir models/whisper-base
New-Item -ItemType Directory -Force checkpoints/model_b/notebook_05_v1/E3
```

<details>
<summary>macOS / Linux (Bash / Zsh)</summary>

```bash
.venv/bin/hf download openai/whisper-base --revision e37978b90ca9030d5170a5c07aadb050351a65bb --include "*.json" "merges.txt" "model.safetensors" --local-dir models/whisper-base
mkdir -p checkpoints/model_b/notebook_05_v1/E3
```

</details>

Selanjutnya, unduh [checkpoint `latest.pt`](https://drive.google.com/file/d/1HD9Uhxll52GuqTPoNGecWa7biqChIsCC/view) dan simpan di `checkpoints/model_b/notebook_05_v1/E3/latest.pt`. File ini berisi adapter terbaik **E2 noise (epoch 6)**; nama folder `E3` dipertahankan dari penamaan run lama.

### 3. Jalankan server dan buka aplikasi

**Windows (PowerShell):**
```powershell
.\.venv\Scripts\python.exe -m uvicorn app.server:app --host 127.0.0.1 --port 8000
```

<details>
<summary>macOS / Linux (Bash / Zsh)</summary>

```bash
.venv/bin/python -m uvicorn app.server:app --host 127.0.0.1 --port 8000
```

</details>

Buka **[http://127.0.0.1:8000](http://127.0.0.1:8000)** di browser. Pilih mode **Auto**, **ID**, atau **EN**, klik tombol mikrofon (atau tekan `Spasi`), lalu izinkan akses mikrofon. Untuk mengukur akurasi langsung, buka panel **Transkrip acuan**, tempel teks acuan, lalu tekan **Simpan acuan & mulai sesi baru** sebelum merekam.

---

## Terjemahan dan Ringkasan dengan Gemini (Opsional)

Tanpa API key, seluruh transkripsi lokal tetap berjalan normal. Jika ingin mengaktifkan deteksi bahasa awal berbasis Gemini, terjemahan paralel Indonesia ↔ Inggris, dan ringkasan sesi otomatis:

1. Buat API key di [Google AI Studio](https://aistudio.google.com/api-keys).
2. Buat file `.env` di folder utama proyek:

   ```env
   GEMINI_API_KEY=API_KEY_KAMU
   ```

   Atau atur langsung di terminal sebelum menjalankan server:

   ```powershell
   $env:GEMINI_API_KEY = 'API_KEY_KAMU'
   .\.venv\Scripts\python.exe -m uvicorn app.server:app --host 127.0.0.1 --port 8000
   ```

3. Jalankan ulang server. Nilai variabel di terminal mengesampingkan isi `.env`.

**Pengaturan opsional lain:**
- `GEMINI_MODEL`: model bawaan adalah `gemini-3.5-flash-lite` dan dapat diganti dengan model Gemini lain yang mendukung keluaran teks.
- `SUMMARY_MIN_WORDS`: jumlah kata minimum transkrip untuk memicu ringkasan otomatis setelah sesi berhenti (bawaan `40`).

> Jangan menyimpan API key di Git atau kode browser. Pengenalan suara (ASR) tetap dijalankan lokal oleh Whisper; jika koneksi internet putus atau kuota Gemini habis, transkripsi lokal tetap berlanjut.

---

## Model dan Hasil Eksperimen

Proyek membandingkan dua pendekatan pada dataset [Google FLEURS](https://huggingface.co/datasets/google/fleurs) Indonesia (`id_id`) dan Inggris (`en_us`):

- **Model A (From Scratch):** 2 layer `Conv1d` + 2 layer `BiGRU` (256 unit per arah) + `Linear` dengan CTC Loss (1.854.199 parameter, `AdamW`, learning rate `1e-3`, batch `32`, maksimal `35` epoch).
- **Model B (Transfer Learning + LoRA):** `openai/whisper-base` multilingual (72.888.832 parameter total) dengan adapter LoRA (`rank=8`, `alpha=16`, `dropout=0,05` pada `q_proj` dan `v_proj`; 294.912 parameter yang dilatih, `AdamW`, learning rate `1e-4`, batch `1` dengan akumulasi `8`, maksimal `6` epoch).

### Perbandingan pada Split Validasi (`dev`)

WER (Word Error Rate) menyatakan persentase kesalahan kata; semakin rendah, semakin baik. Rata-rata memberi bobot sama untuk kedua bahasa.

| Model | Konfigurasi | Epoch terbaik | WER Indonesia | WER Inggris | Rata-rata WER |
| --- | --- | ---: | ---: | ---: | ---: |
| Model A | CNN + BiGRU + CTC, dilatih dari awal | 24 | 87,02% | 94,70% | 90,86% |
| Model B | Baseline Whisper Base + LoRA | 3 | 32,71% | 12,23% | 22,47% |
| E1 | Learning rate diturunkan ke `5e-5` | 4 | 39,12% | **11,89%** | 25,51% |
| **E2 (dipakai)** | **Noise Gaussian sintetis (SNR 15 dB, 50% train)** | **6** | **31,77%** | 12,41% | **22,09%** |
| E3 | Dropout LoRA dinaikkan ke `0,10` | 5 | 32,80% | 12,74% | 22,77% |

**E2** dipilih untuk aplikasi karena mencatat rata-rata WER dan WER Indonesia paling rendah pada `dev`, sementara **E1** mencatat WER Inggris terendah. Lihat rincian di [Notebook 03 (Perbandingan Model)](notebooks/03_model_b.ipynb), [Notebook 04 (Eksperimen E1–E3)](notebooks/04_eksperimen.ipynb), dan [docs/MODEL.md](docs/MODEL.md).

![Grafik WER dev E1 dan E2 untuk Indonesia, Inggris, dan rata-rata kedua bahasa](assets/lingua-e1-e2-dev.png)

### Kurva Training E2

WER train dihitung pada subset tetap 100 rekaman per bahasa, sedangkan WER dev dihitung pada seluruh split `dev`. Epoch 6 dipilih berdasarkan rata-rata WER dev terendah.

![Grafik loss dan WER train serta dev E2 sepanjang enam epoch](assets/lingua-e2-training.png)

### Hasil Evaluasi Test FLEURS (E2, Epoch 6)

| Bahasa | Rekaman test | WER audio utuh | CER audio utuh | WER potongan 4 detik |
| --- | ---: | ---: | ---: | ---: |
| Indonesia | 687 | 35,73% | 12,92% | 47,44% |
| Inggris | 647 | 14,66% | 6,59% | 42,17% |

Potongan 4 detik tanpa overlap dipilih untuk transkripsi langsung karena memberi WER Indonesia dan rata-rata dua bahasa paling rendah di antara metode pemotongan yang diuji (3 detik, 4 detik, dan 4 detik + overlap 1 detik). Lihat [Notebook 05 (Evaluasi Test)](notebooks/05_test.ipynb) dan [hasil perbandingan empat metode di Colab](https://colab.research.google.com/drive/1yQl22FW6yGGwCUGfbkV0Nl7LMzmH54YE#scrollTo=TZ-L-1XZkL9c).

---

## Ruang Uji dan Evaluasi Langsung

Halaman **[Ruang uji (`http://127.0.0.1:8000/testing`)](http://127.0.0.1:8000/testing)** digunakan untuk menguji performa ASR lokal melalui mikrofon secara langsung dengan membandingkan audio bersih dan audio berbising sintetis (dengung ventilasi SNR 10 dB).

![Tampilan halaman Ruang uji Lingua untuk perbandingan kondisi bersih dan bising](assets/lingua-testing-preview.png)

Pengujian awal melalui mikrofon pada CPU lokal (10 kalimat Indonesia dengan 75 kata acuan dan 10 kalimat Inggris dengan 89 kata acuan) mencatat hasil berikut pada potongan 4 detik:

| Bahasa | WER bersih | WER suara latar (10 dB) | Jeda proses bersih (rata-rata) | Jeda proses bising (rata-rata) |
| --- | ---: | ---: | ---: | ---: |
| Indonesia | 30,67% | 36,00% | 390,3 ms | 737,2 ms |
| Inggris | 13,48% | 14,61% | 293,4 ms | 557,3 ms |
| **Gabungan** | **21,34%** | **24,39%** | **341,9 ms** | **647,3 ms** |

Jeda proses diukur setelah tiap potongan 4 detik selesai direkam; jeda pada kondisi bising mencakup antrean inferensi pembanding pada CPU yang sama. Pengujian ini masih dilakukan oleh satu pembicara dengan suara latar sintetis, dan untuk pengujian berikutnya tersedia daftar [40 kalimat uji baru (20 ID, 20 EN)](docs/KALIMAT_UJI.md) yang sudah diperiksa terhadap FLEURS lokal. Rincian lengkap tersedia di [docs/MODEL.md](docs/MODEL.md).

---

## Struktur Proyek

| Folder | Isi |
| --- | --- |
| [`app/`](app/) | Server FastAPI (`server.py`), dependensi aplikasi, dan berkas statis hasil build antarmuka. Lihat [app/README.md](app/README.md). |
| [`frontend/`](frontend/) | Kode sumber antarmuka React + TypeScript + Vite + Tailwind CSS. |
| [`notebooks/`](notebooks/) | Enam notebook lokal untuk audit data, pelatihan Model A dan Model B, eksperimen E1–E3, evaluasi test, serta perbandingan pemotongan audio. Lihat [notebooks/README.md](notebooks/README.md). |
| [`data/`](data/README.md) | Panduan mengunduh dan memeriksa dataset Google FLEURS Indonesia dan Inggris. |
| [`docs/`](docs/) | Dokumentasi [model dan hasil](docs/MODEL.md), [kriteria final project](docs/KRITERIA_FINAL_PROJECT.md), [rencana eksperimen](docs/RENCANA_NOTEBOOK_05.md), dan [daftar kalimat uji](docs/KALIMAT_UJI.md). |
| [`assets/`](assets/) | Ikon Lingua, pratinjau aplikasi, dan grafik eksperimen untuk README. |
| `models/` dan `checkpoints/` | Bobot Whisper Base dan checkpoint LoRA lokal (diabaikan Git, disiapkan saat instalasi). |
| `results/` | File output evaluasi yang dihasilkan saat notebook dijalankan (diabaikan Git). |
