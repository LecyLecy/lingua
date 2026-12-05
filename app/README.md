# App Lingua

Aplikasi menerima mikrofon melalui browser dan menjalankan Whisper Base + adapter E3 secara lokal. Audio dikirim ke server di komputer yang sama dan tidak disimpan. Transkrip diperbarui per potongan audio.

## Jalankan

Dari folder proyek:

```powershell
.\.venv\Scripts\python.exe -m pip install -r app/requirements.txt
.\.venv\Scripts\python.exe -m uvicorn app.server:app --host 127.0.0.1 --port 8000
```

Buka http://127.0.0.1:8000, pilih bahasa pembicara, lalu mulai dan izinkan mikrofon. Tekan berhenti setelah berbicara; audio terakhir diproses sebelum sesi berakhir.

Setelah sesi berhenti, pemutar rekaman muncul di halaman. Rekaman tersimpan sementara di memori browser, berisi suara mikrofon asli tanpa noise sintetis yang ditambahkan di server, dan diganti ketika sesi berikutnya selesai. Audio tidak disimpan sebagai file otomatis.

Model dasar harus tersedia di `models/whisper-base/`. Checkpoint E3 lama (E2: noise pada notebook 04) harus tersedia di `checkpoints/model_b/notebook_05_v1/E3/latest.pt`; aplikasi memakai `best_adapter` dari checkpoint dan memeriksa bahwa epoch terbaik adalah 6. Model dan checkpoint tidak disimpan di Git.

## Batasan

- Inferensi saat ini memakai CPU. Kecepatan bergantung perangkat; pesan akan muncul jika pemrosesan tertinggal dan audio terlewat.
- Audio real-time diproses per empat detik tanpa overlap; sisa audio minimal 0,3 detik diproses saat berhenti. Kata yang terpotong di batas potongan masih dapat salah dikenali. Akurasi dan latency aplikasi belum dievaluasi secara sistematis.
- Noise input nonaktif secara default, sesuai pengujian pemotongan. Bila dipilih, noise Gaussian SNR 15 dB diterapkan secara acak pada sekitar 50% potongan yang bersuara. Training model dengan noise sudah dilakukan secara terpisah.
- Pengujian pengguna belum tersedia. Penggunaan model ASR lokal tidak memerlukan API speech recognition eksternal.
