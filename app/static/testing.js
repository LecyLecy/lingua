'use strict';

const recordButton = document.querySelector('#test-record');
const stopButton = document.querySelector('#test-stop');
const language = document.querySelector('#test-language');
const languageFlag = document.querySelector('#test-flag');
const noiseOption = document.querySelector('#test-noise');
const status = document.querySelector('#test-status');
const timer = document.querySelector('#test-timer');
const player = document.querySelector('#test-player');
const audioPlayer = document.querySelector('#test-audio');
const download = document.querySelector('#test-download');
const strategies = ['full', 'chunks', 'overlap'];
const MAX_SECONDS = 30;
const TARGET_RATE = 16000;
let stream = null;
let context = null;
let source = null;
let recorder = null;
let silence = null;
let samples = [];
let sampleCount = 0;
let audioBlob = null;
let audioUrl = null;
let working = false;
let predicting = false;
let predictionPromise = Promise.resolve();
let requestedSamples = 0;
let sessionLanguage = 'id';
let sessionNoise = false;
let sessionId = 0;

language.addEventListener('change', () => {
  languageFlag.src = language.value === 'id' ? '/static/flag-indonesia.svg' : '/static/flag-england.svg';
});

function message(text, error = false) {
  status.textContent = text;
  status.classList.toggle('error', error);
}

function makeWav(samples16k) {
  const data = new ArrayBuffer(44 + samples16k.length * 4);
  const view = new DataView(data);
  const write = (offset, text) => { for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i)); };
  write(0, 'RIFF');
  view.setUint32(4, 36 + samples16k.length * 4, true);
  write(8, 'WAVE');
  write(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 3, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, TARGET_RATE, true);
  view.setUint32(28, TARGET_RATE * 4, true);
  view.setUint16(32, 4, true);
  view.setUint16(34, 32, true);
  write(36, 'data');
  view.setUint32(40, samples16k.length * 4, true);
  for (let i = 0; i < samples16k.length; i++) view.setFloat32(44 + i * 4, Math.max(-1, Math.min(1, samples16k[i])), true);
  return new Blob([data], {type: 'audio/wav'});
}

function releaseMic() {
  if (recorder) { recorder.onaudioprocess = null; recorder.disconnect(); }
  if (source) source.disconnect();
  if (silence) silence.disconnect();
  if (stream) stream.getTracks().forEach(track => { track.onended = null; track.stop(); });
  recorder = source = silence = stream = null;
}

async function audioToWav(parts, count, rate) {
  const joined = new Float32Array(count);
  let offset = 0;
  for (const part of parts) {
    const copy = part.subarray(0, Math.min(part.length, count - offset));
    joined.set(copy, offset);
    offset += copy.length;
    if (offset >= count) break;
  }
  const length = Math.min(TARGET_RATE * MAX_SECONDS, Math.round(joined.length * TARGET_RATE / rate));
  const offline = new OfflineAudioContext(1, length, TARGET_RATE);
  const buffer = offline.createBuffer(1, joined.length, rate);
  buffer.copyToChannel(joined, 0);
  const input = offline.createBufferSource();
  input.buffer = buffer;
  input.connect(offline.destination);
  input.start();
  const rendered = await offline.startRendering();
  return makeWav(rendered.getChannelData(0));
}

async function predictSnapshot(blob, id, isFinal = false) {
  const response = await fetch(`/api/testing/transcribe?language=${encodeURIComponent(sessionLanguage)}&noise=${sessionNoise}`, {
    method: 'POST', headers: {'Content-Type': 'audio/wav'}, body: blob,
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.detail || 'Prediksi gagal.');
  if (id !== sessionId) return;
  for (const key of strategies) {
    document.querySelector(`#test-result-${key}`).textContent = data.results[key].text || 'Tidak ada ucapan yang terdeteksi.';
    document.querySelector(`#test-time-${key}`).textContent = `Waktu proses: ${data.results[key].seconds.toFixed(1)} detik`;
  }
  const noiseInfo = data.noise ? ` Noise ditambahkan pada ${data.noise_chunks} potongan.` : ' Tanpa noise.';
  message((isFinal ? 'Prediksi akhir selesai.' : 'Transkrip diperbarui saat mendengarkan.') + noiseInfo);
}

function requestLivePrediction() {
  if (!context || predicting || working) return;
  const rate = context.sampleRate;
  const interval = Math.floor(rate * 4);
  const snapshotCount = Math.floor(sampleCount / interval) * interval;
  if (!snapshotCount || snapshotCount <= requestedSamples) return;
  requestedSamples = snapshotCount;
  const snapshot = samples.slice();
  const id = sessionId;
  predicting = true;
  predictionPromise = (async () => {
    const blob = await audioToWav(snapshot, snapshotCount, rate);
    await predictSnapshot(blob, id);
  })().catch(error => {
    if (id === sessionId) message(error.message || 'Prediksi gagal.', true);
  }).finally(() => {
    predicting = false;
    if (context && !working && id === sessionId) requestLivePrediction();
  });
}

async function finishRecording(reason = '') {
  if (!context || working) return;
  working = true;
  recordButton.disabled = stopButton.disabled = true;
  const originalRate = context.sampleRate;
  releaseMic();
  await context.close();
  context = null;
  try {
    if (!sampleCount) throw new Error('Tidak ada audio yang direkam. Coba lagi.');
    audioBlob = await audioToWav(samples, sampleCount, originalRate);
    if (audioUrl) URL.revokeObjectURL(audioUrl);
    audioUrl = URL.createObjectURL(audioBlob);
    audioPlayer.src = audioUrl;
    download.href = audioUrl;
    player.hidden = false;
    message('Menyelesaikan prediksi akhir…');
    await predictionPromise;
    await predictSnapshot(audioBlob, sessionId, true);
    if (reason) message(reason + ' Prediksi akhir selesai.');
  } catch (error) {
    message(error.message || 'Rekaman tidak dapat disiapkan.', true);
  } finally {
    samples = [];
    sampleCount = 0;
    working = false;
    recordButton.disabled = false;
    language.disabled = noiseOption.disabled = false;
    recordButton.textContent = 'Mulai lagi';
  }
}

recordButton.addEventListener('click', async () => {
  if (working || stream) return;
  working = true;
  recordButton.disabled = true;
  try {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('Browser tidak mendukung mikrofon.');
    stream = await navigator.mediaDevices.getUserMedia({audio: {channelCount: 1}, video: false});
    context = new (window.AudioContext || window.webkitAudioContext)();
    if (context.state === 'suspended') await context.resume();
    samples = [];
    sampleCount = 0;
    requestedSamples = 0;
    sessionId += 1;
    sessionLanguage = language.value;
    sessionNoise = noiseOption.checked;
    language.disabled = noiseOption.disabled = true;
    source = context.createMediaStreamSource(stream);
    recorder = context.createScriptProcessor(4096, 1, 1);
    silence = context.createGain();
    silence.gain.value = 0;
    source.connect(recorder);
    recorder.connect(silence);
    silence.connect(context.destination);
    stream.getAudioTracks().forEach(track => { track.onended = () => finishRecording('Mikrofon terputus. Rekaman yang tersedia siap diperiksa.'); });
    recorder.onaudioprocess = event => {
      const input = event.inputBuffer.getChannelData(0);
      const remaining = Math.max(0, Math.floor(context.sampleRate * MAX_SECONDS) - sampleCount);
      const part = input.slice(0, remaining);
      samples.push(part);
      sampleCount += part.length;
      const seconds = Math.min(MAX_SECONDS, Math.floor(sampleCount / context.sampleRate));
      timer.textContent = `00:${String(seconds).padStart(2, '0')} / 00:30`;
      requestLivePrediction();
      if (!remaining || sampleCount >= context.sampleRate * MAX_SECONDS) finishRecording('Batas 30 detik tercapai. Rekaman siap.');
    };
    audioBlob = null;
    player.hidden = true;
    for (const key of strategies) {
      document.querySelector(`#test-result-${key}`).textContent = 'Hasil akan muncul di sini.';
      document.querySelector(`#test-time-${key}`).textContent = '';
    }
    timer.textContent = '00:00 / 00:30';
    stopButton.disabled = false;
    message('Merekam… Tekan stop setelah selesai berbicara.');
  } catch (error) {
    releaseMic();
    if (context) await context.close();
    context = null;
    recordButton.disabled = false;
    language.disabled = noiseOption.disabled = false;
    message(error.name === 'NotAllowedError' ? 'Izin mikrofon ditolak. Izinkan mikrofon di browser.' : error.message || 'Mikrofon tidak dapat dibuka.', true);
  } finally {
    working = false;
  }
});

stopButton.addEventListener('click', () => finishRecording());

window.addEventListener('pagehide', () => {
  sessionId += 1;
  releaseMic();
  if (context) context.close().catch(() => {});
  if (audioUrl) URL.revokeObjectURL(audioUrl);
});
