# Notebook Lingua: versi lokal

Enam notebook berikut disalin dari notebook Colab. Isi sel dan output hasil run Colab dipertahankan; kode persiapan data, path, dan pemilihan perangkat disesuaikan untuk komputer lokal. Output yang sudah ada berasal dari Colab, bukan bukti notebook telah dijalankan ulang di komputer ini.

| Notebook | Isi |
| --- | --- |
| `01_verifikasi_data.ipynb` | Audit data FLEURS |
| `02_model_a.ipynb` | Training Model A |
| `03_model_b.ipynb` | Baseline Model B dan perbandingan Model A/B |
| `04_eksperimen.ipynb` | Baseline dan eksperimen Model B |
| `05_test.ipynb` | Evaluasi test model yang dipilih berdasarkan dev |
| `06_perbandingan_potongan.ipynb` | Perbandingan metode pemotongan audio |

## Persiapan

Gunakan Python 3.11 atau lebih baru. Dari root proyek:

```powershell
py -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r notebooks/requirements.txt
.\.venv\Scripts\python.exe -m jupyter lab
```

Jalankan notebook dari root proyek atau folder `notebooks/`. Jika ingin menggunakan GPU NVIDIA, instal build PyTorch yang sesuai dengan GPU dan driver; instalasi `torch` biasa tidak menjamin dukungan CUDA. CPU dapat digunakan, tetapi training dan evaluasi penuh dapat memakan waktu lama.

Siapkan dataset seperti dijelaskan di [data/README.md](../data/README.md). Data mentah tidak disertakan dalam Git. Notebook memeriksa data lokal dan tidak menyalin file dari Google Drive.

## Checkpoint dan hasil

Evaluasi notebook memakai FLEURS. Untuk pengujian mikrofon aplikasi di luar daftar transkrip FLEURS lokal, gunakan [kalimat uji Lingua](../docs/KALIMAT_UJI.md). Fitur terjemahan Gemini berjalan di aplikasi dan terpisah dari evaluasi notebook.

Salin checkpoint yang sesuai dari Drive jika ingin memuat kembali hasil training. File model besar diabaikan Git dan tidak disertakan dalam repositori.

```text
checkpoints/
  model_a_report_v2/best.pt
  model_b/notebook_05_v1/
    E1/latest.pt              # Baseline Model B
    E2/latest.pt              # E1: learning rate lebih rendah
    E3/latest.pt              # E2: noise sintetis
    E3_dropout_010/latest.pt  # E3: dropout
```

Notebook 03 memerlukan checkpoint Model A dan baseline Model B; notebook 04–06 memerlukan run Model B yang relevan. Notebook 05 dan 06 memeriksa semua empat run sebelum memilih model berdasarkan dev. Gunakan checkpoint dan split yang sama seperti run Colab agar pemeriksaan fingerprint cocok. Model Whisper Base juga harus tersedia di cache Hugging Face atau diunduh ketika pertama digunakan.

Cache fitur disimpan di `data/preprocessed/`; hasil baru ditulis ke `results/`. Keduanya diabaikan Git. Jangan unggah data pribadi, bobot model, checkpoint, atau hasil run besar ke Git tanpa meninjaunya terlebih dahulu.
