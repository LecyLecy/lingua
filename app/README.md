# App Lingua

Aplikasi menerima mikrofon melalui browser dan menjalankan Whisper Base + adapter E3 secara lokal. Audio dikirim ke server di komputer yang sama dan tidak disimpan. Transkrip diperbarui per potongan audio.

## Jalankan

Dari folder proyek:

```powershell
.\.venv\Scripts\python.exe -m pip install -r app/requirements.txt
.\.venv\Scripts\python.exe -m uvicorn app.server:app --host 127.0.0.1 --port 8000
```

Buka http://127.0.0.1:8000, gunakan mode **Otomatis (ID / EN)** (bawaan) atau pilih bahasa pembicara secara manual, lalu mulai dan izinkan mikrofon. Tekan berhenti setelah berbicara; audio terakhir diproses sebelum sesi berakhir.

Jika server diberi `GEMINI_API_KEY`, tersedia tiga fitur Gemini tanpa menghambat transkripsi lokal:
- **Deteksi bahasa awal (mode Otomatis):** cuplikan 2,5 detik pertama yang bersuara dikirim sekali ke Gemini untuk mengunci bahasa sesi (`id` atau `en`), lalu sisa sesi ditranskrip lokal oleh Whisper Base + LoRA. Tanpa key atau jika Gemini gagal, deteksi otomatis jatuh balik ke Whisper lokal. Pada mode manual, audio 100% tetap lokal.
- **Terjemahan otomatis Indonesia ↔ Inggris:** setiap potongan transkrip baru diterjemahkan secara paralel ke bahasa satunya.
- **Ringkasan pasca-rekaman:** setelah sesi berhenti, transkrip dengan minimal 40 kata (dapat diubah lewat `SUMMARY_MIN_WORDS`) diringkas otomatis menjadi 2–4 poin singkat.

Lihat [cara memakai API key sendiri](../README.md#terjemahan-otomatis-dengan-api-key-gemini-sendiri).

Setelah sesi berhenti, pemutar **Rekaman sesi** (WAV 16 kHz mono) muncul bersama tombol **Unduh WAV**. Rekaman disusun langsung di memori browser dari suara mikrofon asli tanpa noise sintetis yang ditambahkan di server, dan dibersihkan saat sesi baru dimulai. Audio tidak disimpan sebagai file otomatis.

Di bagian atas ruang transkripsi tersedia panel **Transkrip acuan · WER & CER (opsional)**. Pengguna dapat menempelkan transkrip acuan dan menekan **Submit transkrip** (yang sekaligus mereset hasil transkripsi, terjemahan, pilihan bahasa ke `Otomatis (ID / EN)`, timer, pemutar rekaman, ringkasan, dan skor sebelumnya). **WER** dan **CER** otomatis dihitung saat pengguna menekan **Submit transkrip** atau **Berhenti mendengarkan** apabila transkrip acuan dan hasil transkripsi model keduanya tersedia; jika salah satunya kosong, tidak ada perhitungan yang dijalankan.

Model dasar harus tersedia di `models/whisper-base/`. Checkpoint E3 lama (E2: noise pada notebook 04) harus tersedia di `checkpoints/model_b/notebook_05_v1/E3/latest.pt`; aplikasi memakai `best_adapter` dari checkpoint dan memeriksa bahwa epoch terbaik adalah 6. Model dan checkpoint tidak disimpan di Git.

## Ruang uji

Gunakan [40 kalimat uji baru](../docs/KALIMAT_UJI.md) dalam dua sesi terpisah, satu sesi untuk setiap bahasa. Ruang Uji hanya mengukur ASR lokal, sehingga hasilnya tidak bergantung pada konfigurasi Gemini.

Buka [Ruang uji](http://127.0.0.1:8000/testing). Rekam satu kalimat, lalu isi transkrip acuan. Model yang sama memproses audio asli dan audio dengan dengung ventilasi sintetis pada potongan 4 detik yang sama. Loop 8 detik disambung sepanjang rekaman dan ditargetkan pada SNR 10 dB di tiap potongan bersuara. Suara latar dicampur secara digital dan hanya tersedia di speaker sebagai pratinjau terpisah.

WER kedua kondisi dihitung saat rekaman selesai dan acuan tersedia. Simpan hingga 20 kalimat, lalu unduh CSV berisi acuan, transkrip, WER, dan jeda sejak akhir potongan. Jeda kondisi bising mencakup antrean inferensi pembanding di CPU. Unduhan WAV per kalimat berisi rekaman asli.

## Batasan

- Inferensi saat ini memakai CPU. Kecepatan bergantung perangkat; pesan akan muncul jika pemrosesan tertinggal dan audio terlewat.
- Audio real-time diproses per empat detik tanpa overlap; sisa audio minimal 0,3 detik diproses saat berhenti. Kata yang terpotong di batas potongan masih dapat salah dikenali. Uji awal 20 kalimat (10 ID, 10 EN) di Ruang Uji pada CPU lokal mencatat WER gabungan 21,34% (bersih) → 24,39% (suara latar sintetis 10 dB) dengan jeda pemrosesan rata-rata 341,9 ms (bersih) / 647,3 ms (bising) setelah potongan 4 detik; rincian ada di `docs/MODEL.md`.
- Noise input nonaktif secara default, sesuai pengujian pemotongan. Bila dipilih, noise Gaussian SNR 15 dB diterapkan secara acak pada sekitar 50% potongan yang bersuara. Training model dengan noise sudah dilakukan secara terpisah.
- Pengujian pengguna dengan minimal 5 target pengguna belum tersedia. Penggunaan model ASR lokal tidak memerlukan API speech recognition eksternal.
