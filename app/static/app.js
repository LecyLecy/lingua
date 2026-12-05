'use strict';

const source = document.querySelector('#source-language');
const noiseEnabled = document.querySelector('#noise-enabled');
const record = document.querySelector('#record');
const recordLabel = document.querySelector('#record-label');
const sessionLabel = document.querySelector('#session-label');
const badge = document.querySelector('.session-badge');
const notice = document.querySelector('#notice');
const timer = document.querySelector('#timer');
const bars = [...document.querySelectorAll('#sound-bars i')];
const recordingPanel = document.querySelector('#recording-panel');
const recordingPlayback = document.querySelector('#recording-playback');
let stream = null;
let context = null;
let animation = null;
let clock = null;
let starting = false;
let requestId = 0;
let socket = null;
let audioProcessor = null;
let pendingSamples = [];
let waitingForModel = false;
let runningText = '';
let finishing = false;
let recorder = null;
let recordingUrl = null;
let recordingGeneration = 0;

function finishRecording() {
  if (recorder && recorder.state !== 'inactive') recorder.stop();
  recorder = null;
}

function startRecording(activeStream) {
  if (!window.MediaRecorder) return false;
  const currentGeneration = ++recordingGeneration;
  const parts = [];
  const currentRecorder = new MediaRecorder(activeStream);
  currentRecorder.ondataavailable = event => { if (event.data.size) parts.push(event.data); };
  currentRecorder.onstop = () => {
    if (currentGeneration !== recordingGeneration || !parts.length) return;
    const blob = new Blob(parts, { type: currentRecorder.mimeType || parts[0].type });
    if (recordingUrl) URL.revokeObjectURL(recordingUrl);
    recordingUrl = URL.createObjectURL(blob);
    recordingPlayback.src = recordingUrl;
    recordingPanel.hidden = false;
  };
  currentRecorder.onerror = () => setNotice('Rekaman tidak dapat disimpan di browser; transkripsi tetap berjalan.', true);
  currentRecorder.start();
  recorder = currentRecorder;
  recordingPlayback.pause();
  recordingPanel.hidden = true;
  return true;
}

function sendPending(count) {
  const chunk = pendingSamples.splice(0, count);
  const pcm = new Int16Array(chunk.length);
  for (let i = 0; i < chunk.length; i++) pcm[i] = Math.max(-32768, Math.min(32767, Math.round(chunk[i] * 32767)));
  waitingForModel = true;
  socket.send(pcm.buffer);
}

function finishCapture() {
  finishing = true;
  finishRecording();
  record.disabled = true;
  recordLabel.textContent = 'Menyelesaikan transkripsi...';
  if (audioProcessor) { audioProcessor.onaudioprocess = null; audioProcessor.disconnect(); audioProcessor = null; }
  if (stream) stream.getTracks().forEach(track => { track.onended = null; track.stop(); });
  if (!waitingForModel) {
    if (pendingSamples.length >= 4800 && socket?.readyState === WebSocket.OPEN) sendPending(Math.min(pendingSamples.length, 64000));
    else stopSession();
  }
}

const languageName = { id: 'INDONESIA', en: 'INGGRIS' };
const defaultNotice = 'Transkripsi diproses secara lokal di perangkat ini.';

function setNotice(message, isError = false) {
  notice.classList.toggle('error', isError);
  notice.querySelector('span:last-child').textContent = message;
}

function updateLanguages() {
  document.querySelector('#source-icon').src = source.value === 'id' ? '/static/flag-indonesia.svg' : '/static/flag-england.svg';
  document.querySelector('#source-caption-label').textContent = `Transkrip · ${languageName[source.value]}`;
}

source.addEventListener('change', updateLanguages);

function stopSession(message = defaultNotice, isError = false) {
  requestId += 1;
  starting = false;
  finishRecording();
  if (animation !== null) cancelAnimationFrame(animation);
  if (clock !== null) clearInterval(clock);
  animation = null;
  clock = null;
  if (audioProcessor) { audioProcessor.onaudioprocess = null; audioProcessor.disconnect(); }
  audioProcessor = null;
  if (socket) { socket.onclose = null; socket.close(); }
  socket = null;
  pendingSamples = [];
  waitingForModel = false;
  finishing = false;
  if (stream) stream.getTracks().forEach(track => { track.onended = null; track.stop(); });
  stream = null;
  if (context) context.close().catch(() => {});
  context = null;
  bars.forEach(bar => { bar.style.height = '3px'; });
  record.disabled = false;
  source.disabled = noiseEnabled.disabled = false;
  record.classList.remove('stop');
  recordLabel.textContent = 'Mulai mendengarkan';
  sessionLabel.textContent = 'Siap dimulai';
  badge.classList.remove('active');
  document.querySelector('#sound-label').textContent = 'Mikrofon belum aktif';
  document.querySelector('#action-title').textContent = 'Siap mendengarkan?';
  document.querySelector('#action-description').textContent = 'Pastikan mikrofonmu sudah terhubung.';
  setNotice(message, isError);
}

function errorMessage(error) {
  if (error.name === 'NotAllowedError' || error.name === 'SecurityError') return 'Izin mikrofon ditolak. Izinkan mikrofon di pengaturan browser, lalu coba lagi.';
  if (error.name === 'NotFoundError' || error.name === 'DevicesNotFoundError') return 'Mikrofon tidak ditemukan. Hubungkan mikrofon lalu coba lagi.';
  if (error.name === 'NotReadableError') return 'Mikrofon tidak dapat digunakan. Periksa perangkat atau tutup aplikasi lain yang memakainya.';
  return 'Mikrofon tidak dapat dimulai. Periksa pengaturan perangkat dan coba lagi.';
}

async function startSession() {
  if (starting || stream) return;
  if (!navigator.mediaDevices?.getUserMedia || !(window.AudioContext || window.webkitAudioContext)) {
    setNotice('Browser tidak mendukung akses mikrofon. Buka aplikasi melalui localhost di browser yang mendukungnya.', true);
    return;
  }
  starting = true;
  const thisRequest = ++requestId;
  record.disabled = true;
  recordLabel.textContent = 'Menunggu izin mikrofon...';
  setNotice('Izinkan akses mikrofon di browser untuk melanjutkan.');
  try {
    const status = await fetch('/api/status').then(response => response.json());
    if (!status.recognition_available) throw new Error('model');
    const newStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
    if (thisRequest !== requestId) { newStream.getTracks().forEach(track => track.stop()); return; }
    stream = newStream;
    context = new (window.AudioContext || window.webkitAudioContext)();
    if (context.state === 'suspended') await context.resume();
    if (thisRequest !== requestId) return;
    const input = context.createMediaStreamSource(stream);
    const sessionSocket = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws/transcribe`);
    socket = sessionSocket;
    await new Promise((resolve, reject) => {
      sessionSocket.onopen = () => sessionSocket.send(JSON.stringify({language: source.value, noise: noiseEnabled.checked}));
      sessionSocket.onerror = () => reject(new Error('socket'));
      sessionSocket.onmessage = event => {
        const message = JSON.parse(event.data);
        if (message.error) { reject(new Error(message.error)); stopSession(message.error, true); return; }
        if (message.ready) { resolve(); return; }
        waitingForModel = false;
        if (message.text) {
          runningText = message.text;
          const caption = document.querySelector('#source-caption');
          caption.classList.remove('caption-placeholder');
          caption.textContent = runningText;
        }
        if (finishing) {
          if (pendingSamples.length >= 4800) sendPending(Math.min(pendingSamples.length, 64000));
          else stopSession();
        }
      };
      sessionSocket.onclose = () => { if (stream) stopSession('Koneksi transkripsi terputus.', true); };
    });
    if (thisRequest !== requestId) return;
    let recordingStarted = false;
    try { recordingStarted = startRecording(stream); }
    catch (error) { console.error('Rekaman tidak tersedia:', error); }
    runningText = '';
    document.querySelector('#source-caption').textContent = 'Mendengarkan...';
    document.querySelector('#source-caption').classList.add('caption-placeholder');
    audioProcessor = context.createScriptProcessor(4096, 1, 1);
    const ratio = context.sampleRate / 16000;
    let position = 0;
    audioProcessor.onaudioprocess = event => {
      const inputSamples = event.inputBuffer.getChannelData(0);
      while (position < inputSamples.length) {
        pendingSamples.push(inputSamples[Math.floor(position)]);
        position += ratio;
      }
      position -= inputSamples.length;
      if (pendingSamples.length >= 64000 && !waitingForModel && socket?.readyState === WebSocket.OPEN) {
        sendPending(64000);
      }
      if (pendingSamples.length > 160000) {
        pendingSamples.splice(0, pendingSamples.length - 160000);
        setNotice('Pemrosesan lebih lambat dari suara; sebagian audio terlewat.', true);
      }
    };
    input.connect(audioProcessor);
    audioProcessor.connect(context.destination);
    const analyser = context.createAnalyser();
    analyser.fftSize = 256;
    input.connect(analyser);
    const samples = new Uint8Array(analyser.fftSize);
    const paint = () => {
      analyser.getByteTimeDomainData(samples);
      let total = 0;
      for (const value of samples) total += ((value - 128) / 128) ** 2;
      const level = Math.min(1, Math.sqrt(total / samples.length) * 8);
      bars.forEach((bar, index) => { bar.style.height = `${Math.round(3 + level * (6 + (3 - Math.abs(3 - index)) * 3))}px`; });
      animation = requestAnimationFrame(paint);
    };
    paint();
    stream.getAudioTracks().forEach(track => { track.onended = () => stopSession('Mikrofon terputus. Hubungkan kembali dan mulai lagi.', true); });
    const started = Date.now();
    timer.textContent = '00:00';
    clock = setInterval(() => {
      const seconds = Math.floor((Date.now() - started) / 1000);
      timer.textContent = `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
    }, 1000);
    source.disabled = noiseEnabled.disabled = true;
    badge.classList.add('active');
    sessionLabel.textContent = 'Mikrofon aktif';
    record.classList.add('stop');
    recordLabel.textContent = 'Berhenti mendengarkan';
    document.querySelector('#sound-label').textContent = 'Mikrofon aktif';
    document.querySelector('#action-title').textContent = 'Mikrofon sedang aktif';
    document.querySelector('#action-description').textContent = 'Tekan berhenti untuk mematikan mikrofon.';
    setNotice(!recordingStarted ? 'Browser tidak dapat merekam sesi; transkripsi tetap berjalan.' : noiseEnabled.checked ? 'Mikrofon aktif. Noise sintetis diaktifkan untuk pengujian.' : 'Mikrofon aktif. Transkripsi diproses di perangkat ini.', !recordingStarted);
  } catch (error) {
    if (thisRequest === requestId) stopSession(error.message === 'model' ? 'Model belum siap. Periksa server dan checkpoint.' : errorMessage(error), true);
  } finally {
    if (thisRequest === requestId) { starting = false; record.disabled = false; }
  }
}

record.addEventListener('click', () => { if (stream) finishCapture(); else startSession(); });
window.addEventListener('pagehide', () => {
  recordingGeneration += 1;
  stopSession();
  if (recordingUrl) URL.revokeObjectURL(recordingUrl);
});
updateLanguages();
