'use strict';

const ui = Object.fromEntries([
  'record', 'stop', 'language', 'status', 'timer', 'player', 'audio', 'download', 'background',
  'clean', 'noisy', 'clean-wer', 'noisy-wer', 'reference', 'save', 'number', 'summary', 'table',
  'table-wrap', 'export',
].map(name => [name, document.getElementById('test-' + name)]));
const rate = 16000;
const maxSeconds = 30;
const total = 20;
const conditions = ['clean', 'noisy'];
const languageNames = {id: 'Indonesia', en: 'Inggris'};
const records = [];
let session = null;
let attempt = null;
let audioUrl = null;

function message(text, error = false) {
  ui.status.textContent = text;
  ui.status.classList.toggle('error', error);
}

function words(text) {
  return text.normalize('NFC').toLowerCase().replaceAll('’', "'")
    .replace(/[^\p{L}\p{N}']/gu, ' ').trim().split(/\s+/).filter(Boolean);
}

function wordErrors(reference, prediction) {
  let row = Array.from({length: prediction.length + 1}, (_, i) => i);
  reference.forEach((word, i) => {
    const next = [i + 1];
    prediction.forEach((other, j) => {
      next.push(Math.min(row[j + 1] + 1, next[j] + 1, row[j] + Number(word !== other)));
    });
    row = next;
  });
  return row[prediction.length];
}

function score(reference, text) {
  const target = words(reference);
  return target.length ? {count: target.length, errors: wordErrors(target, words(text))} : null;
}

function percent(errors, count) {
  return (100 * errors / count).toLocaleString('id-ID', {maximumFractionDigits: 1}) + '%';
}

function updateScores() {
  for (const key of conditions) {
    const result = attempt && score(ui.reference.value, attempt.text[key]);
    ui[key + '-wer'].textContent = result
      ? 'WER ' + percent(result.errors, result.count) + ' · ' + result.errors + ' kesalahan kata'
      : 'WER belum tersedia';
  }
  ui.save.disabled = !attempt || !words(ui.reference.value).length;
}

function updateControls() {
  const finished = records.length >= total;
  ui.record.disabled = Boolean(session) || finished;
  ui.language.disabled = Boolean(session) || finished;
  ui.reference.disabled = finished;
  ui.stop.disabled = !session?.capturing;
  ui.number.textContent = Math.min(records.length + 1, total);
  ui.record.textContent = attempt ? 'Rekam ulang' : 'Mulai merekam';
  const progressCount = document.getElementById('test-progress-count');
  const progressFill = document.getElementById('test-progress-fill');
  const progressBar = document.getElementById('test-progress-bar');
  if (progressCount) progressCount.textContent = `${records.length} / ${total}`;
  if (progressFill) progressFill.style.width = `${Math.round((records.length / total) * 100)}%`;
  if (progressBar) progressBar.setAttribute('aria-valuenow', String(records.length));
  updateScores();
}

function clearAttempt() {
  attempt = null;
  if (audioUrl) {
    ui.audio.pause();
    ui.audio.removeAttribute('src');
    URL.revokeObjectURL(audioUrl);
  }
  audioUrl = null;
  ui.player.hidden = true;
  ui.timer.textContent = '00:00 / 00:30';
  for (const key of conditions) ui[key].textContent = 'Transkrip akan muncul di sini.';
}

async function resample(samples, originalRate) {
  if (originalRate === rate) return samples;
  const context = new OfflineAudioContext(1, Math.round(samples.length * rate / originalRate), rate);
  const buffer = context.createBuffer(1, samples.length, originalRate);
  buffer.copyToChannel(samples, 0);
  const source = context.createBufferSource();
  source.buffer = buffer;
  source.connect(context.destination);
  source.start();
  return (await context.startRendering()).getChannelData(0);
}

function wav(samples) {
  const data = new DataView(new ArrayBuffer(44 + samples.length * 4));
  const write = (offset, text) => [...text].forEach((c, i) => data.setUint8(offset + i, c.charCodeAt(0)));
  write(0, 'RIFF');
  data.setUint32(4, 36 + samples.length * 4, true);
  write(8, 'WAVEfmt ');
  data.setUint32(16, 16, true);
  data.setUint16(20, 3, true);
  data.setUint16(22, 1, true);
  data.setUint32(24, rate, true);
  data.setUint32(28, rate * 4, true);
  data.setUint16(32, 4, true);
  data.setUint16(34, 32, true);
  write(36, 'data');
  data.setUint32(40, samples.length * 4, true);
  samples.forEach((v, i) => data.setFloat32(44 + i * 4, Math.max(-1, Math.min(1, v)), true));
  return new Blob([data], {type: 'audio/wav'});
}

function releaseMic(run) {
  if (run.node) {
    run.node.onaudioprocess = null;
    run.node.disconnect();
    run.source.disconnect();
    run.mute.disconnect();
    run.node = null;
  }
  run.stream?.getTracks().forEach(track => { track.onended = null; track.stop(); });
  if (run.context?.state !== 'closed') run.context?.close().catch(() => {});
}

function closeSession(run, status, error = false) {
  if (session !== run) return;
  session = null;
  releaseMic(run);
  run.socket?.close();
  message(status, error);
  updateControls();
}

async function finishResult(run) {
  if (run.finishing) return;
  run.finishing = true;
  if (!run.sent) {
    closeSession(run, 'Rekaman terlalu singkat. Coba rekam lagi.', true);
    return;
  }
  const original = await resample(run.audio.subarray(0, run.count), run.sampleRate);
  if (session !== run) return;
  audioUrl = URL.createObjectURL(wav(original));
  ui.audio.src = audioUrl;
  ui.download.href = audioUrl;
  ui.download.download = 'lingua-kalimat-' + (records.length + 1) + '.wav';
  ui.player.hidden = false;
  attempt = run;
  closeSession(run, words(ui.reference.value).length ? 'Selesai. WER kedua kondisi sudah dihitung.' : 'Selesai. Isi transkrip acuan untuk menghitung WER.');
}

async function pump(run) {
  if (session !== run || run.pending || !run.ready) return;
  const available = run.count - run.offset;
  const chunkLength = Math.min(available, run.sampleRate * 4);
  if (chunkLength < run.sampleRate * 4) {
    if (run.capturing) return;
    if (chunkLength < run.sampleRate * 0.3) {
      await finishResult(run);
      return;
    }
  }
  const start = run.offset;
  run.offset += chunkLength;
  run.pending = true;
  run.chunkReady = run.started + 1000 * run.offset / run.sampleRate;
  const audio = await resample(run.audio.subarray(start, run.offset), run.sampleRate);
  if (session !== run) return;
  const pcm = new Int16Array(audio.length);
  audio.forEach((v, i) => { pcm[i] = Math.max(-32768, Math.min(32767, Math.round(v * 32768))); });
  run.sent += 1;
  run.socket.send(pcm.buffer);
}

function processAvailable(run) {
  pump(run).catch(() => closeSession(run, 'Audio gagal diproses. Coba rekam lagi.', true));
}

function stopCapture(run) {
  if (!run.capturing) return;
  run.capturing = false;
  releaseMic(run);
  message('Menyelesaikan transkrip kedua kondisi…');
  updateControls();
  processAvailable(run);
}

function activateCapture(run) {
  const context = run.context;
  run.source = context.createMediaStreamSource(run.stream);
  run.node = context.createScriptProcessor(4096, 1, 1);
  run.mute = context.createGain();
  run.mute.gain.value = 0;
  run.source.connect(run.node);
  run.node.connect(run.mute);
  run.mute.connect(context.destination);
  run.started = performance.now();
  run.capturing = true;
  run.node.onaudioprocess = event => {
    const part = event.inputBuffer.getChannelData(0).subarray(0, run.audio.length - run.count);
    run.audio.set(part, run.count);
    run.count += part.length;
    ui.timer.textContent = '00:' + String(Math.floor(run.count / run.sampleRate)).padStart(2, '0') + ' / 00:30';
    processAvailable(run);
    if (run.count === run.audio.length) stopCapture(run);
  };
  run.stream.getTracks().forEach(track => { track.onended = () => stopCapture(run); });
  message('Merekam. Bicara, lalu tekan Berhenti.');
  updateControls();
}

async function start() {
  if (session || records.length >= total) return;
  clearAttempt();
  ui.background.pause();
  const run = {language: ui.language.value, count: 0, offset: 0, sent: 0,
    text: {clean: '', noisy: ''}, delay: {clean: [], noisy: []}};
  session = run;
  updateControls();
  message('Menyiapkan mikrofon dan model…');
  try {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('Buka halaman di localhost untuk memakai mikrofon.');
    run.stream = await navigator.mediaDevices.getUserMedia({audio: {channelCount: 1}, video: false});
    if (session !== run) { releaseMic(run); return; }
    run.context = new AudioContext();
    if (run.context.state === 'suspended') await run.context.resume();
    if (session !== run) return;
    run.sampleRate = run.context.sampleRate;
    run.audio = new Float32Array(run.sampleRate * maxSeconds);
    run.socket = new WebSocket((location.protocol === 'https:' ? 'wss' : 'ws') + '://' + location.host + '/ws/testing');
    run.socket.onopen = () => run.socket.send(JSON.stringify({language: run.language}));
    run.socket.onerror = run.socket.onclose = () => closeSession(run, 'Koneksi model terputus. Coba rekam lagi.', true);
    run.socket.onmessage = event => {
      if (session !== run) return;
      const reply = JSON.parse(event.data);
      if (reply.error) { closeSession(run, reply.error, true); return; }
      if (reply.ready) {
        run.ready = true;
        run.snr = reply.snr_db;
        activateCapture(run);
        return;
      }
      const key = reply.condition;
      if (!conditions.includes(key)) return;
      run.text[key] = [run.text[key], reply.text].filter(Boolean).join(' ');
      ui[key].textContent = run.text[key] || 'Belum ada ucapan yang dikenali.';
      run.delay[key].push(Math.max(0, performance.now() - run.chunkReady));
      if (key === 'noisy') {
        run.pending = false;
        processAvailable(run);
      }
    };
  } catch (error) {
    closeSession(run, error.name === 'NotAllowedError' ? 'Izin mikrofon ditolak.' : error.message, true);
  }
}

function save() {
  if (!attempt || !words(ui.reference.value).length) return;
  const reference = ui.reference.value.trim();
  const result = {reference, language: attempt.language, text: attempt.text, delay: attempt.delay,
    snr: attempt.snr, clean: score(reference, attempt.text.clean), noisy: score(reference, attempt.text.noisy)};
  records.push(result);
  const row = document.createElement('tr');
  for (const value of [records.length, languageNames[result.language], reference,
    percent(result.clean.errors, result.clean.count), percent(result.noisy.errors, result.noisy.count)]) {
    row.insertCell().textContent = value;
  }
  ui['table-wrap'].hidden = false;
  ui.export.disabled = false;
  const totalWords = records.reduce((n, record) => n + record.clean.count, 0);
  const aggregate = key => percent(records.reduce((n, record) => n + record[key].errors, 0), totalWords);
  ui.summary.textContent = records.length + ' dari 20 kalimat · WER gabungan: bersih ' +
    aggregate('clean') + ', bising ' + aggregate('noisy') + '.';
  clearAttempt();
  ui.reference.value = '';
  message(records.length === total ? 'Semua kalimat selesai. Unduh CSV untuk menyimpan hasil.' : 'Kalimat tersimpan. Siap merekam kalimat berikutnya.');
  updateControls();
}

function exportCsv() {
  const mean = values => values.length ? (values.reduce((a, b) => a + b, 0) / values.length).toFixed(1) : '';
  const escape = value => {
    const safe = typeof value === 'string' && /^[\s]*[=+\-@]/.test(value) ? "'" + value : String(value);
    return '"' + safe.replaceAll('"', '""') + '"';
  };
  const rows = [
    ['Nomor', 'Bahasa', 'Acuan', 'Transkrip bersih', 'Transkrip bising', 'Kata acuan',
      'Kesalahan bersih', 'Kesalahan bising', 'WER bersih (%)', 'WER bising (%)',
      'Rata-rata jeda bersih setelah potongan (ms)', 'Rata-rata jeda bising setelah potongan (ms)', 'Target SNR (dB)'],
    ...records.map((r, i) => [i + 1, languageNames[r.language], r.reference, r.text.clean, r.text.noisy, r.clean.count,
      r.clean.errors, r.noisy.errors, 100 * r.clean.errors / r.clean.count, 100 * r.noisy.errors / r.noisy.count,
      mean(r.delay.clean), mean(r.delay.noisy), r.snr]),
  ];
  const url = URL.createObjectURL(new Blob(['\uFEFF' + rows.map(row => row.map(escape).join(',')).join('\r\n')], {type: 'text/csv;charset=utf-8'}));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'lingua-hasil-uji.csv';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

ui.record.addEventListener('click', start);
ui.stop.addEventListener('click', () => { if (session) stopCapture(session); });
ui.reference.addEventListener('input', updateScores);
ui.save.addEventListener('click', save);
ui.export.addEventListener('click', exportCsv);
ui.background.addEventListener('play', () => { if (session) ui.background.pause(); });
ui.audio.addEventListener('play', () => { if (session) ui.audio.pause(); });
window.addEventListener('pagehide', () => {
  if (session) closeSession(session, '');
  if (audioUrl) URL.revokeObjectURL(audioUrl);
});

const themeToggle = document.getElementById('theme-toggle');
if (themeToggle) {
  const syncThemeMeta = () => {
    const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
    themeToggle.setAttribute('aria-pressed', String(isDark));
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', isDark ? '#07101b' : '#f3f6fa');
  };
  syncThemeMeta();
  themeToggle.addEventListener('click', () => {
    const nextDark = document.documentElement.getAttribute('data-theme') !== 'dark';
    if (nextDark) document.documentElement.setAttribute('data-theme', 'dark');
    else document.documentElement.removeAttribute('data-theme');
    try { localStorage.setItem('lingua-theme', nextDark ? 'dark' : 'light'); } catch (e) {}
    syncThemeMeta();
  });
}
