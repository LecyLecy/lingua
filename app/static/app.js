'use strict';

const source = document.querySelector('#source-language');
const sourceIcon = document.querySelector('#source-icon');
const sourceCaptionLabel = document.querySelector('#source-caption-label');
const sourceCaption = document.querySelector('#source-caption');
const translationLabel = document.querySelector('#translation-label');
const translationCaption = document.querySelector('#translation-caption');
const translationStatus = document.querySelector('#translation-status');
const detectingBanner = document.querySelector('#detecting-banner');
const detectingText = document.querySelector('#detecting-text');
const summaryPanel = document.querySelector('#summary-panel');
const summaryLabel = document.querySelector('#summary-label');
const summaryMeta = document.querySelector('#summary-meta');
const summaryLoading = document.querySelector('#summary-loading');
const summaryStatus = document.querySelector('#summary-status');
const summaryContent = document.querySelector('#summary-content');
const noiseEnabled = document.querySelector('#noise-enabled');
const record = document.querySelector('#record');
const recordLabel = document.querySelector('#record-label');
const sessionLabel = document.querySelector('#session-label');
const badge = document.querySelector('.session-badge');
const notice = document.querySelector('#notice');
const timer = document.querySelector('#timer');
const bars = [...document.querySelectorAll('#sound-bars i')];
const recordingPanel = document.querySelector('#recording-panel');
const recordingMeta = document.querySelector('#recording-meta');
const recordingPlayback = document.querySelector('#recording-playback');
const recordingDownload = document.querySelector('#recording-download');
const evalForm = document.querySelector('#eval-form');
const referenceInput = document.querySelector('#reference-input');
const evalClear = document.querySelector('#eval-clear');
const evalSaved = document.querySelector('#eval-saved');
const evalResults = document.querySelector('#eval-results');
const evalWerValue = document.querySelector('#eval-wer-value');
const evalWerDetail = document.querySelector('#eval-wer-detail');
const evalCerValue = document.querySelector('#eval-cer-value');
const evalCerDetail = document.querySelector('#eval-cer-detail');
const captionStage = document.querySelector('#caption-stage');
const evalDrawer = document.querySelector('#eval-drawer');
const evalJump = document.querySelector('#eval-jump');
const evalJumpDot = document.querySelector('#eval-jump-dot');
const copySourceBtn = document.querySelector('#copy-source');
const copyTranslationBtn = document.querySelector('#copy-translation');
const copySummaryBtn = document.querySelector('#copy-summary');
const themeToggle = document.querySelector('#theme-toggle');

const DETECT_CHUNK_SAMPLES = 40000; // 2.5 detik pada 16 kHz
const NORMAL_CHUNK_SAMPLES = 64000; // 4 detik pada 16 kHz

let stream = null;
let context = null;
let animation = null;
let clock = null;
let starting = false;
let requestId = 0;
let socket = null;
let audioProcessor = null;
let pendingSamples = [];
let recordedSamples = [];
let waitingForModel = false;
let translationSession = null;
let translationAvailable = false;
let summaryMinWords = 40;
let summaryController = null;
let detectingLanguage = false;
let activeLanguage = null;
let currentTranscript = '';
let finishing = false;
let recordingUrl = null;
let submittedReference = '';

function resetEvalResults() {
  evalResults.hidden = true;
}

function normalizeForMetrics(text) {
  return text
    .normalize('NFC')
    .toLowerCase()
    .replaceAll('’', "'")
    .replace(/[^\p{L}\p{N}']/gu, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

function editDistance(reference, prediction) {
  let row = Array.from({ length: prediction.length + 1 }, (_, i) => i);
  for (let i = 0; i < reference.length; i++) {
    const next = [i + 1];
    for (let j = 0; j < prediction.length; j++) {
      next.push(Math.min(
        row[j + 1] + 1,
        next[j] + 1,
        row[j] + Number(reference[i] !== prediction[j]),
      ));
    }
    row = next;
  }
  return row[prediction.length];
}

function formatPercent(errors, count) {
  return (100 * errors / count).toLocaleString('id-ID', { maximumFractionDigits: 2 }) + '%';
}

function calculateWerCerIfReady(referenceText) {
  const normRef = normalizeForMetrics(referenceText || '');
  const normHyp = normalizeForMetrics(currentTranscript || '');
  if (!normRef || !normHyp) {
    resetEvalResults();
    return false;
  }

  const refWords = normRef.split(' ');
  const hypWords = normHyp.split(' ');
  const wordErrors = editDistance(refWords, hypWords);

  const refChars = [...normRef];
  const hypChars = [...normHyp];
  const charErrors = editDistance(refChars, hypChars);

  evalWerValue.textContent = formatPercent(wordErrors, refWords.length);
  evalWerDetail.textContent = `${wordErrors} kesalahan dari ${refWords.length} kata acuan`;
  evalCerValue.textContent = formatPercent(charErrors, refChars.length);
  evalCerDetail.textContent = `${charErrors} kesalahan dari ${refChars.length} karakter acuan`;
  evalResults.hidden = false;
  if (evalDrawer) evalDrawer.open = true;
  return true;
}

function resetWorkspaceForNewInput() {
  if (stream || starting) stopSession();
  currentTranscript = '';
  recordedSamples = [];
  activeLanguage = null;
  source.value = 'auto';
  sourceCaption.textContent = 'Tekan Mulai mendengarkan lalu ucapkan kalimat dalam bahasa Indonesia atau Inggris. Potongan audio 4 detik diproses secara lokal.';
  sourceCaption.classList.add('caption-placeholder');
  if (copySourceBtn) copySourceBtn.disabled = true;
  translationSession?.controller.abort();
  translationSession = null;
  translationCaption.textContent = '';
  translationCaption.hidden = true;
  if (copyTranslationBtn) copyTranslationBtn.disabled = true;
  translationStatus.textContent = 'Terjemahan otomatis ke bahasa lawan akan muncul di sini saat transkrip berjalan.';
  translationStatus.hidden = false;
  timer.textContent = '00:00';
  resetSummary();
  resetRecordingPlayback();
  resetEvalResults();
  updateLanguages();
  setNotice(defaultNotice, false);
}

function handleReferenceSubmit() {
  const nextRef = referenceInput.value.trim();
  resetWorkspaceForNewInput();
  submittedReference = nextRef;
  evalSaved.hidden = !submittedReference;
  if (evalJumpDot) evalJumpDot.hidden = !submittedReference;
  calculateWerCerIfReady(submittedReference);
}

function buildWavBlob(samples, sampleRate = 16000) {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);
  const writeString = (offset, text) => {
    for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i));
  };
  writeString(0, 'RIFF');
  view.setUint32(4, 36 + samples.length * 2, true);
  writeString(8, 'WAVE');
  writeString(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeString(36, 'data');
  view.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(44 + i * 2, Math.round(clamped * 32767), true);
  }
  return new Blob([buffer], { type: 'audio/wav' });
}

function resetRecordingPlayback() {
  recordingPlayback.pause();
  recordingPlayback.removeAttribute('src');
  recordingPlayback.load();
  recordingPanel.hidden = true;
  if (recordingUrl) {
    URL.revokeObjectURL(recordingUrl);
    recordingUrl = null;
  }
}

function showRecordingPlayback() {
  if (!recordedSamples.length || recordingUrl) return;
  const blob = buildWavBlob(recordedSamples, 16000);
  const seconds = Math.max(1, Math.round(recordedSamples.length / 16000));
  const durationLabel = `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
  if (recordingUrl) URL.revokeObjectURL(recordingUrl);
  recordingUrl = URL.createObjectURL(blob);
  recordingPlayback.src = recordingUrl;
  recordingPlayback.load();
  recordingDownload.href = recordingUrl;
  recordingMeta.textContent = `Putar kembali suara yang direkam selama sesi ini (${durationLabel}).`;
  recordingPanel.hidden = false;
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
  showRecordingPlayback();
  record.disabled = true;
  recordLabel.textContent = 'Menyelesaikan transkripsi...';
  if (audioProcessor) { audioProcessor.onaudioprocess = null; audioProcessor.disconnect(); audioProcessor = null; }
  if (stream) stream.getTracks().forEach(track => { track.onended = null; track.stop(); });
  if (!waitingForModel) {
    if (pendingSamples.length >= 4800 && socket?.readyState === WebSocket.OPEN) {
      sendPending(Math.min(pendingSamples.length, NORMAL_CHUNK_SAMPLES));
    } else {
      completeSessionAndSummarize();
    }
  }
}

const languageName = { id: 'INDONESIA', en: 'INGGRIS' };
const flagByLanguage = {
  auto: '/static/flag-auto.svg',
  id: '/static/flag-indonesia.svg',
  en: '/static/flag-england.svg',
};
const defaultNotice = 'Transkripsi berjalan lokal. Mode otomatis mengirim cuplikan awal 2–3 detik sekali ke Gemini untuk deteksi bahasa; teks transkrip dikirim ke Gemini untuk terjemahan dan ringkasan.';

function setDetectingState(isDetecting, text = 'Mendeteksi bahasa pembicara...') {
  detectingLanguage = isDetecting;
  detectingText.textContent = text;
  detectingBanner.hidden = !isDetecting;
  badge.classList.toggle('detecting', isDetecting);
  captionStage?.classList.toggle('is-detecting', isDetecting);
  if (isDetecting) {
    sessionLabel.textContent = 'Mendeteksi bahasa...';
    sourceCaptionLabel.textContent = 'Transkrip · Mendeteksi bahasa...';
    translationLabel.textContent = 'Terjemahan · Menunggu deteksi bahasa';
  }
}

function setTranslationLanguage(language) {
  if (language !== 'id' && language !== 'en') {
    translationLabel.textContent = 'Terjemahan · Otomatis';
    translationCaption.removeAttribute('lang');
    return;
  }
  const target = language === 'id' ? 'en' : 'id';
  translationLabel.textContent = 'Terjemahan · ' + languageName[target];
  translationCaption.lang = target;
}

function resetTranslationDisplay(available, language) {
  translationSession?.controller.abort();
  translationSession = null;
  setTranslationLanguage(language);
  translationCaption.textContent = '';
  translationCaption.hidden = true;
  if (copyTranslationBtn) copyTranslationBtn.disabled = true;
  translationStatus.hidden = false;
  if (!available) {
    translationStatus.textContent = 'Atur GEMINI_API_KEY untuk mengaktifkan terjemahan.';
  } else if (language === 'auto') {
    translationStatus.textContent = 'Menunggu deteksi bahasa pembicara...';
  } else {
    translationStatus.textContent = 'Menunggu transkrip...';
  }
}

function startTranslation(available, language) {
  resetTranslationDisplay(available, language);
  if (available && (language === 'id' || language === 'en')) {
    translationSession = { language, controller: new AbortController(), pending: [], busy: false, error: '' };
  }
}

function resetSummary() {
  summaryController?.abort();
  summaryController = null;
  summaryPanel.hidden = true;
  summaryLoading.hidden = true;
  summaryStatus.hidden = true;
  summaryStatus.classList.remove('error');
  summaryStatus.textContent = '';
  summaryContent.hidden = true;
  summaryContent.textContent = '';
  summaryMeta.textContent = '';
  if (copySummaryBtn) copySummaryBtn.hidden = true;
}

async function runSummary(transcriptText, language, geminiAvailable, minWords) {
  const cleaned = transcriptText.trim();
  if (!cleaned || (language !== 'id' && language !== 'en')) return;

  const words = cleaned.split(/\s+/).filter(Boolean);
  const wordCount = words.length;
  const target = language === 'id' ? 'en' : 'id';

  summaryController?.abort();
  const controller = new AbortController();
  summaryController = controller;

  summaryLabel.textContent = 'Ringkasan · ' + languageName[target];
  summaryMeta.textContent = `${wordCount} kata`;
  summaryPanel.hidden = false;
  summaryContent.hidden = true;
  summaryContent.textContent = '';
  if (copySummaryBtn) copySummaryBtn.hidden = true;
  summaryStatus.classList.remove('error');

  if (wordCount < minWords) {
    summaryLoading.hidden = true;
    summaryStatus.hidden = false;
    summaryStatus.textContent = `Transkrip berisi ${wordCount} kata. Ringkasan otomatis hanya dibuat jika minimal ${minWords} kata.`;
    return;
  }

  if (!geminiAvailable) {
    summaryLoading.hidden = true;
    summaryStatus.hidden = false;
    summaryStatus.textContent = 'Atur GEMINI_API_KEY untuk mengaktifkan ringkasan otomatis.';
    return;
  }

  summaryStatus.hidden = true;
  summaryLoading.hidden = false;
  try {
    const response = await fetch('/api/summarize', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ language, text: cleaned }),
      signal: controller.signal,
    });
    const result = await response.json();
    if (!response.ok) {
      throw new Error(typeof result.detail === 'string' ? result.detail : 'Ringkasan gagal dibuat.');
    }
    if (controller.signal.aborted) return;
    summaryLoading.hidden = true;
    if (result.skipped) {
      summaryStatus.hidden = false;
      summaryStatus.textContent = `Transkrip berisi ${result.word_count} kata. Ringkasan otomatis hanya dibuat jika minimal ${result.min_words} kata.`;
      return;
    }
    summaryContent.lang = target;
    summaryContent.textContent = result.text;
    summaryContent.hidden = false;
    if (copySummaryBtn) copySummaryBtn.hidden = !result.text;
  } catch (error) {
    if (controller.signal.aborted) return;
    summaryLoading.hidden = true;
    summaryStatus.hidden = false;
    summaryStatus.classList.add('error');
    summaryStatus.textContent = 'Ringkasan tidak dapat dibuat. ' + (error instanceof TypeError
      ? 'Periksa koneksi ke server Lingua.'
      : error.message);
  }
}

async function translatePending(session) {
  if (session.busy) return;
  session.busy = true;
  const { signal } = session.controller;
  while (session.pending.length && !signal.aborted) {
    let text = session.pending.shift();
    while (session.pending.length && text.length + session.pending[0].length < 4000) {
      text += ' ' + session.pending.shift();
    }
    translationStatus.textContent = 'Menerjemahkan...';
    translationStatus.hidden = false;
    try {
      const response = await fetch('/api/translate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ language: session.language, text }),
        signal,
      });
      const result = await response.json();
      if (!response.ok) {
        throw new Error(typeof result.detail === 'string' ? result.detail : 'Terjemahan gagal.');
      }
      if (signal.aborted) return;
      translationCaption.textContent = [translationCaption.textContent, result.text].filter(Boolean).join(' ');
      translationCaption.hidden = false;
      if (copyTranslationBtn) copyTranslationBtn.disabled = !translationCaption.textContent.trim();
    } catch (error) {
      if (signal.aborted) return;
      session.error = 'Sebagian transkrip belum diterjemahkan. ' + (error instanceof TypeError
        ? 'Periksa koneksi ke server Lingua.'
        : error.message);
    }
  }
  session.busy = false;
  translationStatus.textContent = session.error;
  translationStatus.hidden = !session.error;
}

function setNotice(message, isError = false) {
  notice.classList.toggle('error', isError);
  notice.querySelector('span:last-child').textContent = message;
}

function applyDetectedLanguageUI(language, detector) {
  setDetectingState(false);
  activeLanguage = language;
  sourceIcon.src = flagByLanguage[language];
  const suffix = detector === 'whisper' ? ' (otomatis · lokal)' : ' (otomatis)';
  sourceCaptionLabel.textContent = `Transkrip · ${languageName[language]}${suffix}`;
  sessionLabel.textContent = 'Mikrofon aktif';
  startTranslation(translationAvailable, language);
}

function updateLanguages() {
  const value = source.value;
  sourceIcon.src = flagByLanguage[value] || flagByLanguage.auto;
  sourceCaptionLabel.textContent = value === 'auto'
    ? 'Transkrip · Otomatis (ID / EN)'
    : `Transkrip · ${languageName[value]}`;
  if (!translationSession) setTranslationLanguage(value);
}

source.addEventListener('change', updateLanguages);

function completeSessionAndSummarize() {
  const finalTranscript = currentTranscript;
  const finalLanguage = activeLanguage;
  const canUseGemini = translationAvailable;
  const minWords = summaryMinWords;
  stopSession();
  const referenceForEval = submittedReference || referenceInput.value.trim();
  if (referenceForEval && finalTranscript.trim()) {
    submittedReference = referenceForEval;
    evalSaved.hidden = false;
    if (evalJumpDot) evalJumpDot.hidden = false;
    calculateWerCerIfReady(referenceForEval);
  }
  if (finalTranscript.trim() && (finalLanguage === 'id' || finalLanguage === 'en')) {
    void runSummary(finalTranscript, finalLanguage, canUseGemini, minWords);
  }
}

function stopSession(message = defaultNotice, isError = false) {
  requestId += 1;
  starting = false;
  if (recordedSamples.length) showRecordingPlayback();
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
  setDetectingState(false);
  if (!activeLanguage) updateLanguages();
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
  badge.classList.remove('active', 'detecting');
  captionStage?.classList.remove('is-listening', 'is-detecting');
  document.querySelector('#sound-label').textContent = 'Mikrofon belum aktif';
  document.querySelector('#action-title').textContent = 'Siap mendengarkan?';
  document.querySelector('#action-description').textContent = 'Pastikan mikrofonmu sudah terhubung dan dekat dengan pembicara.';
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
  resetSummary();
  resetRecordingPlayback();
  resetEvalResults();
  recordedSamples = [];
  currentTranscript = '';
  if (copySourceBtn) copySourceBtn.disabled = true;
  if (copyTranslationBtn) copyTranslationBtn.disabled = true;
  record.disabled = true;
  recordLabel.textContent = 'Menunggu izin mikrofon...';
  setNotice('Izinkan akses mikrofon di browser untuk melanjutkan.');
  try {
    const status = await fetch('/api/status').then(response => response.json());
    if (!status.recognition_available) throw new Error('model');
    translationAvailable = Boolean(status.translation_available);
    summaryMinWords = Number(status.summary_min_words) || 40;
    const newStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
    if (thisRequest !== requestId) { newStream.getTracks().forEach(track => track.stop()); return; }
    stream = newStream;
    context = new (window.AudioContext || window.webkitAudioContext)();
    if (context.state === 'suspended') await context.resume();
    if (thisRequest !== requestId) return;
    const input = context.createMediaStreamSource(stream);
    const requestedLanguage = source.value;
    activeLanguage = requestedLanguage === 'auto' ? null : requestedLanguage;
    sourceIcon.src = flagByLanguage[requestedLanguage] || flagByLanguage.auto;
    if (requestedLanguage === 'auto') {
      resetTranslationDisplay(translationAvailable, 'auto');
    } else {
      sourceCaptionLabel.textContent = `Transkrip · ${languageName[requestedLanguage]}`;
      startTranslation(translationAvailable, requestedLanguage);
    }
    const sessionSocket = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws/transcribe`);
    socket = sessionSocket;
    await new Promise((resolve, reject) => {
      sessionSocket.onopen = () => sessionSocket.send(JSON.stringify({ language: requestedLanguage, noise: noiseEnabled.checked }));
      sessionSocket.onerror = () => reject(new Error('socket'));
      sessionSocket.onmessage = event => {
        const message = JSON.parse(event.data);
        if (message.error) { reject(new Error(message.error)); stopSession(message.error, true); return; }
        if (message.ready) {
          if (message.detecting) {
            setDetectingState(true, 'Mendeteksi bahasa pembicara (2–3 detik pertama)...');
          }
          resolve();
          return;
        }
        if (message.language_detected) {
          applyDetectedLanguageUI(message.language_detected, message.detector);
          return;
        }
        waitingForModel = false;
        if (message.text) {
          currentTranscript = message.text;
          sourceCaption.classList.remove('caption-placeholder');
          sourceCaption.textContent = message.text;
          if (copySourceBtn) copySourceBtn.disabled = false;
        }
        if (message.segment && translationSession) {
          translationSession.pending.push(message.segment);
          void translatePending(translationSession);
        }
        if (finishing) {
          if (pendingSamples.length >= 4800) sendPending(Math.min(pendingSamples.length, NORMAL_CHUNK_SAMPLES));
          else completeSessionAndSummarize();
        }
      };
      sessionSocket.onclose = () => { if (stream) stopSession('Koneksi transkripsi terputus.', true); };
    });
    if (thisRequest !== requestId) return;
    sourceCaption.textContent = requestedLanguage === 'auto'
      ? 'Mendengarkan untuk mendeteksi bahasa...'
      : 'Mendengarkan...';
    sourceCaption.classList.add('caption-placeholder');
    audioProcessor = context.createScriptProcessor(4096, 1, 1);
    const ratio = context.sampleRate / 16000;
    let position = 0;
    audioProcessor.onaudioprocess = event => {
      const inputSamples = event.inputBuffer.getChannelData(0);
      while (position < inputSamples.length) {
        const sample = inputSamples[Math.floor(position)];
        pendingSamples.push(sample);
        recordedSamples.push(sample);
        position += ratio;
      }
      position -= inputSamples.length;
      const targetSamples = detectingLanguage ? DETECT_CHUNK_SAMPLES : NORMAL_CHUNK_SAMPLES;
      if (pendingSamples.length >= targetSamples && !waitingForModel && socket?.readyState === WebSocket.OPEN) {
        sendPending(targetSamples);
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
    captionStage?.classList.add('is-listening');
    sessionLabel.textContent = detectingLanguage ? 'Mendeteksi bahasa...' : 'Mikrofon aktif';
    record.classList.add('stop');
    recordLabel.textContent = 'Berhenti mendengarkan';
    document.querySelector('#sound-label').textContent = 'Mikrofon aktif';
    document.querySelector('#action-title').textContent = 'Mikrofon sedang aktif';
    document.querySelector('#action-description').textContent = 'Tekan berhenti untuk mematikan mikrofon dan memproses potongan terakhir.';
    const recordingNotice = noiseEnabled.checked
      ? 'Mikrofon aktif. Noise sintetis diaktifkan untuk pengujian.'
      : 'Mikrofon aktif.';
    setNotice(recordingNotice + ' ' + defaultNotice, false);
  } catch (error) {
    if (thisRequest === requestId) stopSession(error.message === 'model' ? 'Model belum siap. Periksa server dan checkpoint.' : errorMessage(error), true);
  } finally {
    if (thisRequest === requestId) { starting = false; record.disabled = false; }
  }
}

function setupThemeToggle() {
  if (!themeToggle) return;
  const syncThemeMeta = () => {
    const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
    themeToggle.setAttribute('aria-pressed', String(isDark));
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', isDark ? '#07101b' : '#f3f6fa');
  };
  syncThemeMeta();
  themeToggle.addEventListener('click', () => {
    const nextDark = document.documentElement.getAttribute('data-theme') !== 'dark';
    document.documentElement.toggleAttribute('data-theme', false);
    if (nextDark) document.documentElement.setAttribute('data-theme', 'dark');
    else document.documentElement.removeAttribute('data-theme');
    try { localStorage.setItem('lingua-theme', nextDark ? 'dark' : 'light'); } catch (e) {}
    syncThemeMeta();
  });
}

function attachCopyHandler(button, getText) {
  if (!button) return;
  let resetTimer = null;
  button.addEventListener('click', async () => {
    const value = getText().trim();
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      const label = button.querySelector('span');
      if (label) {
        label.textContent = 'Tersalin';
        clearTimeout(resetTimer);
        resetTimer = setTimeout(() => { label.textContent = 'Salin'; }, 1800);
      }
    } catch (e) {}
  });
}

record.addEventListener('click', () => { if (stream) finishCapture(); else startSession(); });
evalForm.addEventListener('submit', event => {
  event.preventDefault();
  handleReferenceSubmit();
});
evalClear.addEventListener('click', () => {
  referenceInput.value = '';
  submittedReference = '';
  evalSaved.hidden = true;
  if (evalJumpDot) evalJumpDot.hidden = true;
  resetEvalResults();
  referenceInput.focus();
});
evalJump?.addEventListener('click', () => {
  if (evalDrawer) evalDrawer.open = true;
  document.querySelector('#eval-panel')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  setTimeout(() => referenceInput.focus(), 180);
});
attachCopyHandler(copySourceBtn, () => currentTranscript);
attachCopyHandler(copyTranslationBtn, () => translationCaption.textContent || '');
attachCopyHandler(copySummaryBtn, () => summaryContent.textContent || '');
setupThemeToggle();
window.addEventListener('pagehide', () => {
  translationSession?.controller.abort();
  summaryController?.abort();
  stopSession();
  resetRecordingPlayback();
});
updateLanguages();
