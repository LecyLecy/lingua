<p align="left">
  <img src="assets/lingua-icon.svg" alt="Ikon Lingua" width="72" />
</p>

# Lingua

Lingua adalah aplikasi transkripsi langsung untuk membantu mahasiswa mengikuti pembicara berbahasa Indonesia atau Inggris. Pilih bahasa, izinkan mikrofon, lalu mulai mendengarkan. Aplikasi memproses suara di komputer sendiri dalam potongan 4 detik dan menampilkan hasilnya di browser. Setelah sesi berhenti, rekaman bisa diputar ulang.

![Tampilan aplikasi Lingua saat menampilkan transkripsi langsung dan pemutar rekaman sesi](assets/lingua-app-preview.png)

## Jalankan di komputer sendiri

Butuh Git dan Python 3.11 atau lebih baru. Contoh perintah berikut untuk PowerShell di Windows. Aplikasi berjalan di CPU. Dataset FLEURS hanya diperlukan jika kamu ingin menjalankan notebook.

**1. Siapkan proyek dan dependensi**

```powershell
git clone -b dev https://github.com/LecyLecy/lingua.git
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

Selama server berjalan, buka [Lingua di http://127.0.0.1:8000](http://127.0.0.1:8000). Pilih **Bahasa Indonesia** atau **Bahasa Inggris**, tekan **Mulai mendengarkan**, lalu izinkan akses mikrofon.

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
