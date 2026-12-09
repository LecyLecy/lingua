import * as React from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertCircle,
  AudioLines,
  Check,
  Copy,
  Download,
  FileAudio,
  FileText,
  Loader2,
  Mic,
  RotateCcw,
  Sparkles,
  Square,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Textarea } from '@/components/ui/textarea';
import { AnimatedCaption } from '@/components/animated-caption';
import {
  buildWavBlob16,
  cn,
  editDistance,
  formatClock,
  formatPercent,
  normalizeForMetrics,
} from '@/lib/utils';

type SourceLanguage = 'auto' | 'id' | 'en';
type DetectedLanguage = 'id' | 'en';
type SessionPhase = 'idle' | 'starting' | 'detecting' | 'listening' | 'finishing';

interface TranslationQueue {
  language: DetectedLanguage;
  controller: AbortController;
  pending: string[];
  busy: boolean;
  error: string;
}

interface SummaryState {
  visible: boolean;
  targetLang: DetectedLanguage | null;
  wordCount: number;
  loading: boolean;
  status: string;
  isError: boolean;
  text: string;
}

interface EvalMetrics {
  werPercent: string;
  werDetail: string;
  cerPercent: string;
  cerDetail: string;
}

const DETECT_CHUNK_SAMPLES = 40000; // 2.5 detik pada 16 kHz
const NORMAL_CHUNK_SAMPLES = 64000; // 4 detik pada 16 kHz
const WAVEFORM_BAR_COUNT = 40;
const IDLE_BAR_WEIGHTS = [
  0.18, 0.28, 0.4, 0.3, 0.5, 0.36, 0.26, 0.58, 0.44, 0.32, 0.66, 0.5, 0.38, 0.78, 0.58, 0.88, 0.68,
  0.96, 0.76, 0.56, 0.86, 0.94, 0.66, 0.8, 0.52, 0.68, 0.42, 0.58, 0.34, 0.48, 0.3, 0.42, 0.26,
  0.38, 0.28, 0.44, 0.32, 0.36, 0.24, 0.18,
];

const LANGUAGE_OPTIONS: { value: SourceLanguage; short: string; label: string; flag: string }[] = [
  { value: 'auto', short: 'Auto', label: 'Otomatis (ID / EN)', flag: '/static/flag-auto.svg' },
  { value: 'id', short: 'ID', label: 'Indonesia', flag: '/static/flag-indonesia.svg' },
  { value: 'en', short: 'EN', label: 'Inggris', flag: '/static/flag-england.svg' },
];

const LANGUAGE_NAME: Record<DetectedLanguage, string> = {
  id: 'INDONESIA',
  en: 'INGGRIS',
};

const SPRING_SOFT = { type: 'spring' as const, stiffness: 360, damping: 30 };
const SPRING_SNAPPY = { type: 'spring' as const, stiffness: 460, damping: 32 };

function getMicErrorMessage(error: unknown): string {
  const err = error as { name?: string; message?: string };
  if (err?.message === 'model') {
    return 'Model belum siap. Periksa server dan checkpoint.';
  }
  if (err?.name === 'NotAllowedError' || err?.name === 'SecurityError') {
    return 'Izin mikrofon ditolak. Izinkan mikrofon di pengaturan browser, lalu coba lagi.';
  }
  if (err?.name === 'NotFoundError' || err?.name === 'DevicesNotFoundError') {
    return 'Mikrofon tidak ditemukan. Hubungkan mikrofon lalu coba lagi.';
  }
  if (err?.name === 'NotReadableError') {
    return 'Mikrofon tidak dapat digunakan. Periksa perangkat atau tutup aplikasi lain yang memakainya.';
  }
  return 'Mikrofon tidak dapat dimulai. Periksa pengaturan perangkat dan coba lagi.';
}

function computeWerCer(referenceText: string, transcriptText: string): EvalMetrics | null {
  const normRef = normalizeForMetrics(referenceText);
  const normHyp = normalizeForMetrics(transcriptText);
  if (!normRef || !normHyp) return null;

  const refWords = normRef.split(' ');
  const hypWords = normHyp.split(' ');
  const wordErrors = editDistance(refWords, hypWords);

  const refChars = [...normRef];
  const hypChars = [...normHyp];
  const charErrors = editDistance(refChars, hypChars);

  return {
    werPercent: formatPercent(wordErrors, refWords.length),
    werDetail: `${wordErrors} kesalahan dari ${refWords.length} kata acuan`,
    cerPercent: formatPercent(charErrors, refChars.length),
    cerDetail: `${charErrors} kesalahan dari ${refChars.length} karakter acuan`,
  };
}

export function AiChat8VoiceComposer() {
  const [sourceLanguage, setSourceLanguage] = React.useState<SourceLanguage>('auto');
  const [activeLanguage, setActiveLanguage] = React.useState<DetectedLanguage | null>(null);
  const [detectorSource, setDetectorSource] = React.useState<string | null>(null);
  const [noiseEnabled, setNoiseEnabled] = React.useState(false);
  const [phase, setPhase] = React.useState<SessionPhase>('idle');
  const [elapsedSeconds, setElapsedSeconds] = React.useState(0);

  const [transcript, setTranscript] = React.useState('');
  const [translationText, setTranslationText] = React.useState('');
  const [translationStatus, setTranslationStatus] = React.useState('');

  const [alertMessage, setAlertMessage] = React.useState<{ text: string; isError: boolean } | null>(
    null,
  );

  const [recordingUrl, setRecordingUrl] = React.useState<string | null>(null);
  const [recordingDuration, setRecordingDuration] = React.useState('00:00');

  const [summary, setSummary] = React.useState<SummaryState>({
    visible: false,
    targetLang: null,
    wordCount: 0,
    loading: false,
    status: '',
    isError: false,
    text: '',
  });

  const [evalOpen, setEvalOpen] = React.useState(false);
  const [referenceDraft, setReferenceDraft] = React.useState('');
  const [submittedReference, setSubmittedReference] = React.useState('');
  const [evalMetrics, setEvalMetrics] = React.useState<EvalMetrics | null>(null);

  const [copiedTarget, setCopiedTarget] = React.useState<
    'transcript' | 'translation' | 'summary' | null
  >(null);

  const barRefs = React.useRef<(HTMLSpanElement | null)[]>([]);
  const barLevelsRef = React.useRef<number[]>(Array(WAVEFORM_BAR_COUNT).fill(0));
  const referenceInputRef = React.useRef<HTMLTextAreaElement | null>(null);
  const evalPanelRef = React.useRef<HTMLElement | null>(null);
  const recordingPanelRef = React.useRef<HTMLElement | null>(null);

  const streamRef = React.useRef<MediaStream | null>(null);
  const audioContextRef = React.useRef<AudioContext | null>(null);
  const audioProcessorRef = React.useRef<ScriptProcessorNode | null>(null);
  const socketRef = React.useRef<WebSocket | null>(null);
  const animFrameRef = React.useRef<number | null>(null);
  const clockIntervalRef = React.useRef<number | null>(null);

  const requestIdRef = React.useRef(0);
  const startingRef = React.useRef(false);
  const finishingRef = React.useRef(false);
  const waitingForModelRef = React.useRef(false);
  const detectingLanguageRef = React.useRef(false);

  const pendingSamplesRef = React.useRef<number[]>([]);
  const recordedSamplesRef = React.useRef<number[]>([]);
  const currentTranscriptRef = React.useRef('');
  const activeLanguageRef = React.useRef<DetectedLanguage | null>(null);
  const translationAvailableRef = React.useRef(false);
  const summaryMinWordsRef = React.useRef(40);
  const translationQueueRef = React.useRef<TranslationQueue | null>(null);
  const summaryControllerRef = React.useRef<AbortController | null>(null);
  const recordingUrlRef = React.useRef<string | null>(null);
  const submittedReferenceRef = React.useRef('');
  const referenceDraftRef = React.useRef('');
  const copyTimerRef = React.useRef<number | null>(null);

  React.useEffect(() => {
    referenceDraftRef.current = referenceDraft;
  }, [referenceDraft]);

  React.useEffect(() => {
    submittedReferenceRef.current = submittedReference;
  }, [submittedReference]);

  const resetWaveformBars = React.useCallback(() => {
    barLevelsRef.current.fill(0);
    barRefs.current.forEach((bar, index) => {
      if (!bar) return;
      const idlePx = Math.round(14 + IDLE_BAR_WEIGHTS[index % IDLE_BAR_WEIGHTS.length] * 40);
      bar.style.height = `${idlePx}px`;
    });
  }, []);

  const clearRecording = React.useCallback(() => {
    if (recordingUrlRef.current) {
      URL.revokeObjectURL(recordingUrlRef.current);
      recordingUrlRef.current = null;
    }
    setRecordingUrl(null);
    setRecordingDuration('00:00');
  }, []);

  const showRecordingPlayback = React.useCallback(() => {
    const samples = recordedSamplesRef.current;
    if (!samples.length || recordingUrlRef.current) return;
    const blob = buildWavBlob16(samples, 16000);
    const seconds = Math.max(1, Math.round(samples.length / 16000));
    const url = URL.createObjectURL(blob);
    recordingUrlRef.current = url;
    setRecordingDuration(formatClock(seconds));
    setRecordingUrl(url);
  }, []);

  const resetSummary = React.useCallback(() => {
    summaryControllerRef.current?.abort();
    summaryControllerRef.current = null;
    setSummary({
      visible: false,
      targetLang: null,
      wordCount: 0,
      loading: false,
      status: '',
      isError: false,
      text: '',
    });
  }, []);

  const resetTranslationDisplay = React.useCallback(
    (available: boolean, language: SourceLanguage) => {
      translationQueueRef.current?.controller.abort();
      translationQueueRef.current = null;
      setTranslationText('');
      if (!available) {
        setTranslationStatus('Atur GEMINI_API_KEY untuk mengaktifkan terjemahan.');
      } else if (language === 'auto') {
        setTranslationStatus('Menunggu deteksi bahasa pembicara...');
      } else {
        setTranslationStatus('Menunggu transkrip...');
      }
    },
    [],
  );

  const translatePending = React.useCallback(async (queue: TranslationQueue) => {
    if (queue.busy) return;
    queue.busy = true;
    const { signal } = queue.controller;
    while (queue.pending.length && !signal.aborted) {
      let text = queue.pending.shift()!;
      while (queue.pending.length && text.length + queue.pending[0].length < 4000) {
        text += ' ' + queue.pending.shift()!;
      }
      setTranslationStatus('Menerjemahkan...');
      try {
        const response = await fetch('/api/translate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ language: queue.language, text }),
          signal,
        });
        const result = await response.json();
        if (!response.ok) {
          throw new Error(typeof result.detail === 'string' ? result.detail : 'Terjemahan gagal.');
        }
        if (signal.aborted) return;
        setTranslationText((prev) => [prev, result.text].filter(Boolean).join(' '));
      } catch (error) {
        if (signal.aborted) return;
        const message =
          error instanceof TypeError
            ? 'Periksa koneksi ke server Lingua.'
            : (error as Error).message;
        queue.error = 'Sebagian transkrip belum diterjemahkan. ' + message;
      }
    }
    queue.busy = false;
    setTranslationStatus(queue.error);
  }, []);

  const startTranslation = React.useCallback(
    (available: boolean, language: SourceLanguage) => {
      resetTranslationDisplay(available, language);
      if (available && (language === 'id' || language === 'en')) {
        translationQueueRef.current = {
          language,
          controller: new AbortController(),
          pending: [],
          busy: false,
          error: '',
        };
      }
    },
    [resetTranslationDisplay],
  );

  const runSummary = React.useCallback(
    async (
      transcriptText: string,
      language: DetectedLanguage,
      geminiAvailable: boolean,
      minWords: number,
    ) => {
      const cleaned = transcriptText.trim();
      if (!cleaned) return;
      const words = cleaned.split(/\s+/).filter(Boolean);
      const wordCount = words.length;
      const targetLang: DetectedLanguage = language === 'id' ? 'en' : 'id';

      summaryControllerRef.current?.abort();
      const controller = new AbortController();
      summaryControllerRef.current = controller;

      if (wordCount < minWords) {
        setSummary({
          visible: true,
          targetLang,
          wordCount,
          loading: false,
          status: `Transkrip berisi ${wordCount} kata. Ringkasan otomatis dibuat jika minimal ${minWords} kata.`,
          isError: false,
          text: '',
        });
        return;
      }

      if (!geminiAvailable) {
        setSummary({
          visible: true,
          targetLang,
          wordCount,
          loading: false,
          status: 'Atur GEMINI_API_KEY untuk mengaktifkan ringkasan otomatis.',
          isError: false,
          text: '',
        });
        return;
      }

      setSummary({
        visible: true,
        targetLang,
        wordCount,
        loading: true,
        status: '',
        isError: false,
        text: '',
      });

      try {
        const response = await fetch('/api/summarize', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ language, text: cleaned }),
          signal: controller.signal,
        });
        const result = await response.json();
        if (!response.ok) {
          throw new Error(
            typeof result.detail === 'string' ? result.detail : 'Ringkasan gagal dibuat.',
          );
        }
        if (controller.signal.aborted) return;
        if (result.skipped) {
          setSummary({
            visible: true,
            targetLang,
            wordCount: result.word_count ?? wordCount,
            loading: false,
            status: `Transkrip berisi ${result.word_count} kata. Ringkasan otomatis dibuat jika minimal ${result.min_words} kata.`,
            isError: false,
            text: '',
          });
          return;
        }
        setSummary({
          visible: true,
          targetLang,
          wordCount,
          loading: false,
          status: '',
          isError: false,
          text: result.text || '',
        });
      } catch (error) {
        if (controller.signal.aborted) return;
        const message =
          error instanceof TypeError
            ? 'Periksa koneksi ke server Lingua.'
            : (error as Error).message;
        setSummary({
          visible: true,
          targetLang,
          wordCount,
          loading: false,
          status: 'Ringkasan tidak dapat dibuat. ' + message,
          isError: true,
          text: '',
        });
      }
    },
    [],
  );

  const sendPending = React.useCallback((count: number) => {
    const sock = socketRef.current;
    if (!sock || sock.readyState !== WebSocket.OPEN) return;
    const chunk = pendingSamplesRef.current.splice(0, count);
    const pcm = new Int16Array(chunk.length);
    for (let i = 0; i < chunk.length; i++) {
      pcm[i] = Math.max(-32768, Math.min(32767, Math.round(chunk[i] * 32767)));
    }
    waitingForModelRef.current = true;
    sock.send(pcm.buffer);
  }, []);

  const stopSession = React.useCallback(
    (errorText?: string) => {
      requestIdRef.current += 1;
      startingRef.current = false;
      if (recordedSamplesRef.current.length) showRecordingPlayback();

      if (animFrameRef.current !== null) {
        cancelAnimationFrame(animFrameRef.current);
        animFrameRef.current = null;
      }
      if (clockIntervalRef.current !== null) {
        window.clearInterval(clockIntervalRef.current);
        clockIntervalRef.current = null;
      }
      if (audioProcessorRef.current) {
        audioProcessorRef.current.onaudioprocess = null;
        audioProcessorRef.current.disconnect();
        audioProcessorRef.current = null;
      }
      if (socketRef.current) {
        socketRef.current.onclose = null;
        socketRef.current.close();
        socketRef.current = null;
      }
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => {
          track.onended = null;
          track.stop();
        });
        streamRef.current = null;
      }
      if (audioContextRef.current) {
        audioContextRef.current.close().catch(() => {});
        audioContextRef.current = null;
      }

      pendingSamplesRef.current = [];
      waitingForModelRef.current = false;
      finishingRef.current = false;
      detectingLanguageRef.current = false;

      resetWaveformBars();
      setPhase('idle');
      setAlertMessage(errorText ? { text: errorText, isError: true } : null);
    },
    [resetWaveformBars, showRecordingPlayback],
  );

  const completeSessionAndSummarize = React.useCallback(() => {
    const finalTranscript = currentTranscriptRef.current;
    const finalLanguage = activeLanguageRef.current;
    const canUseGemini = translationAvailableRef.current;
    const minWords = summaryMinWordsRef.current;

    stopSession();

    const referenceForEval = submittedReferenceRef.current || referenceDraftRef.current.trim();
    if (referenceForEval && finalTranscript.trim()) {
      setSubmittedReference(referenceForEval);
      const metrics = computeWerCer(referenceForEval, finalTranscript);
      setEvalMetrics(metrics);
      if (metrics) setEvalOpen(true);
    }

    if (finalTranscript.trim() && (finalLanguage === 'id' || finalLanguage === 'en')) {
      void runSummary(finalTranscript, finalLanguage, canUseGemini, minWords);
    }
  }, [runSummary, stopSession]);

  const finishCapture = React.useCallback(() => {
    finishingRef.current = true;
    showRecordingPlayback();
    setPhase('finishing');

    if (audioProcessorRef.current) {
      audioProcessorRef.current.onaudioprocess = null;
      audioProcessorRef.current.disconnect();
      audioProcessorRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => {
        track.onended = null;
        track.stop();
      });
    }

    if (!waitingForModelRef.current) {
      if (
        pendingSamplesRef.current.length >= 4800 &&
        socketRef.current?.readyState === WebSocket.OPEN
      ) {
        sendPending(Math.min(pendingSamplesRef.current.length, NORMAL_CHUNK_SAMPLES));
      } else {
        completeSessionAndSummarize();
      }
    }
  }, [completeSessionAndSummarize, sendPending, showRecordingPlayback]);

  const startSession = React.useCallback(async () => {
    if (startingRef.current || streamRef.current) return;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;

    if (!navigator.mediaDevices?.getUserMedia || !AudioCtx) {
      setAlertMessage({
        text: 'Browser tidak mendukung akses mikrofon. Buka aplikasi melalui localhost.',
        isError: true,
      });
      return;
    }

    startingRef.current = true;
    const thisRequest = ++requestIdRef.current;

    resetSummary();
    clearRecording();
    setEvalMetrics(null);
    recordedSamplesRef.current = [];
    currentTranscriptRef.current = '';
    setTranscript('');
    setElapsedSeconds(0);
    setPhase('starting');
    setAlertMessage(null);

    try {
      const statusResponse = await fetch('/api/status');
      const status = await statusResponse.json();
      if (!status.recognition_available) throw new Error('model');
      translationAvailableRef.current = Boolean(status.translation_available);
      summaryMinWordsRef.current = Number(status.summary_min_words) || 40;

      const newStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      if (thisRequest !== requestIdRef.current) {
        newStream.getTracks().forEach((track) => track.stop());
        return;
      }
      streamRef.current = newStream;

      const ctx = new AudioCtx();
      audioContextRef.current = ctx;
      if (ctx.state === 'suspended') await ctx.resume();
      if (thisRequest !== requestIdRef.current) return;

      const input = ctx.createMediaStreamSource(newStream);
      const requestedLanguage = sourceLanguage;
      activeLanguageRef.current = requestedLanguage === 'auto' ? null : requestedLanguage;
      setActiveLanguage(activeLanguageRef.current);
      setDetectorSource(null);

      if (requestedLanguage === 'auto') {
        resetTranslationDisplay(translationAvailableRef.current, 'auto');
      } else {
        startTranslation(translationAvailableRef.current, requestedLanguage);
      }

      const protocol = window.location.protocol === 'https:' ? 'wss' : 'ws';
      const sessionSocket = new WebSocket(`${protocol}://${window.location.host}/ws/transcribe`);
      socketRef.current = sessionSocket;

      await new Promise<void>((resolve, reject) => {
        sessionSocket.onopen = () => {
          sessionSocket.send(JSON.stringify({ language: requestedLanguage, noise: noiseEnabled }));
        };
        sessionSocket.onerror = () => reject(new Error('socket'));
        sessionSocket.onmessage = (event) => {
          const message = JSON.parse(event.data);
          if (message.error) {
            reject(new Error(message.error));
            stopSession(message.error);
            return;
          }
          if (message.ready) {
            if (message.detecting) {
              detectingLanguageRef.current = true;
              setPhase('detecting');
            }
            resolve();
            return;
          }
          if (message.language_detected) {
            detectingLanguageRef.current = false;
            const detected = message.language_detected as DetectedLanguage;
            activeLanguageRef.current = detected;
            setActiveLanguage(detected);
            setDetectorSource(message.detector || null);
            setPhase('listening');
            startTranslation(translationAvailableRef.current, detected);
            return;
          }
          waitingForModelRef.current = false;
          if (message.text) {
            currentTranscriptRef.current = message.text;
            setTranscript(message.text);
          }
          if (message.segment && translationQueueRef.current) {
            translationQueueRef.current.pending.push(message.segment);
            void translatePending(translationQueueRef.current);
          }
          if (finishingRef.current) {
            if (pendingSamplesRef.current.length >= 4800) {
              sendPending(Math.min(pendingSamplesRef.current.length, NORMAL_CHUNK_SAMPLES));
            } else {
              completeSessionAndSummarize();
            }
          }
        };
        sessionSocket.onclose = () => {
          if (streamRef.current) stopSession('Koneksi transkripsi terputus.');
        };
      });

      if (thisRequest !== requestIdRef.current) return;

      const processor = ctx.createScriptProcessor(4096, 1, 1);
      audioProcessorRef.current = processor;
      const ratio = ctx.sampleRate / 16000;
      let position = 0;

      processor.onaudioprocess = (event) => {
        const inputSamples = event.inputBuffer.getChannelData(0);
        while (position < inputSamples.length) {
          const sample = inputSamples[Math.floor(position)];
          pendingSamplesRef.current.push(sample);
          recordedSamplesRef.current.push(sample);
          position += ratio;
        }
        position -= inputSamples.length;
        const targetSamples = detectingLanguageRef.current
          ? DETECT_CHUNK_SAMPLES
          : NORMAL_CHUNK_SAMPLES;
        if (
          pendingSamplesRef.current.length >= targetSamples &&
          !waitingForModelRef.current &&
          socketRef.current?.readyState === WebSocket.OPEN
        ) {
          sendPending(targetSamples);
        }
        if (pendingSamplesRef.current.length > 160000) {
          pendingSamplesRef.current.splice(0, pendingSamplesRef.current.length - 160000);
          setAlertMessage({
            text: 'Pemrosesan lebih lambat dari suara; sebagian audio terlewat.',
            isError: true,
          });
        }
      };

      input.connect(processor);
      processor.connect(ctx.destination);

      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.78;
      input.connect(analyser);

      const timeDomain = new Uint8Array(analyser.fftSize);
      const freqDomain = new Uint8Array(analyser.frequencyBinCount);

      const paintWaveform = () => {
        analyser.getByteTimeDomainData(timeDomain);
        analyser.getByteFrequencyData(freqDomain);
        let energySum = 0;
        for (let i = 0; i < timeDomain.length; i++) {
          const v = (timeDomain[i] - 128) / 128;
          energySum += v * v;
        }
        const rms = Math.min(1, Math.sqrt(energySum / timeDomain.length) * 6.8);

        barRefs.current.forEach((bar, index) => {
          if (!bar) return;
          const binIndex = Math.min(
            freqDomain.length - 1,
            Math.floor(((index + 1) / (WAVEFORM_BAR_COUNT + 2)) * (freqDomain.length * 0.55)),
          );
          const band = freqDomain[binIndex] / 255;
          const centerBell =
            1 - Math.abs(index - (WAVEFORM_BAR_COUNT - 1) / 2) / (WAVEFORM_BAR_COUNT * 0.62);
          const target = Math.min(1, band * 0.65 + rms * (0.42 + centerBell * 0.58));
          const smoothed =
            barLevelsRef.current[index] + (target - barLevelsRef.current[index]) * 0.34;
          barLevelsRef.current[index] = smoothed;
          const px = Math.round(10 + smoothed * 52);
          bar.style.height = `${px}px`;
        });
        animFrameRef.current = requestAnimationFrame(paintWaveform);
      };
      paintWaveform();

      newStream.getAudioTracks().forEach((track) => {
        track.onended = () =>
          stopSession('Mikrofon terputus. Hubungkan kembali dan mulai lagi.');
      });

      const startedAt = Date.now();
      clockIntervalRef.current = window.setInterval(() => {
        setElapsedSeconds(Math.floor((Date.now() - startedAt) / 1000));
      }, 1000);

      setPhase(detectingLanguageRef.current ? 'detecting' : 'listening');
      if (noiseEnabled) {
        setAlertMessage({
          text: 'Noise sintetis 15 dB aktif pada sesi ini untuk pengujian ketahanan model.',
          isError: false,
        });
      }
    } catch (error) {
      if (thisRequest === requestIdRef.current) {
        stopSession(getMicErrorMessage(error));
      }
    } finally {
      if (thisRequest === requestIdRef.current) {
        startingRef.current = false;
      }
    }
  }, [
    clearRecording,
    completeSessionAndSummarize,
    noiseEnabled,
    resetSummary,
    resetTranslationDisplay,
    sendPending,
    sourceLanguage,
    startTranslation,
    stopSession,
    translatePending,
  ]);

  const toggleRecording = React.useCallback(() => {
    if (phase === 'starting' || phase === 'finishing') return;
    if (streamRef.current) finishCapture();
    else void startSession();
  }, [finishCapture, phase, startSession]);

  React.useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.code !== 'Space' || event.repeat) return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'TEXTAREA' ||
          target.tagName === 'INPUT' ||
          target.tagName === 'SELECT' ||
          target.tagName === 'BUTTON' ||
          target.tagName === 'A' ||
          target.isContentEditable)
      ) {
        return;
      }
      event.preventDefault();
      toggleRecording();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [toggleRecording]);

  const resetWorkspace = React.useCallback(() => {
    if (streamRef.current || startingRef.current) {
      stopSession();
    }
    currentTranscriptRef.current = '';
    recordedSamplesRef.current = [];
    activeLanguageRef.current = null;
    setActiveLanguage(null);
    setDetectorSource(null);
    setSourceLanguage('auto');
    setTranscript('');
    translationQueueRef.current?.controller.abort();
    translationQueueRef.current = null;
    setTranslationText('');
    setTranslationStatus('');
    setElapsedSeconds(0);
    resetSummary();
    clearRecording();
    setEvalMetrics(null);
    setAlertMessage(null);
  }, [clearRecording, resetSummary, stopSession]);

  const handleReferenceSubmit = React.useCallback(
    (event: React.FormEvent) => {
      event.preventDefault();
      const nextRef = referenceDraft.trim();
      resetWorkspace();
      setSubmittedReference(nextRef);
      setEvalMetrics(computeWerCer(nextRef, ''));
    },
    [referenceDraft, resetWorkspace],
  );

  const handleClearReference = React.useCallback(() => {
    setReferenceDraft('');
    setSubmittedReference('');
    setEvalMetrics(null);
    referenceInputRef.current?.focus();
  }, []);

  const handleCopy = React.useCallback(
    async (target: 'transcript' | 'translation' | 'summary', text: string) => {
      const value = text.trim();
      if (!value) return;
      try {
        await navigator.clipboard.writeText(value);
        setCopiedTarget(target);
        if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
        copyTimerRef.current = window.setTimeout(() => setCopiedTarget(null), 1800);
      } catch {
        // Ignore clipboard errors.
      }
    },
    [],
  );

  React.useEffect(() => {
    resetWaveformBars();
    const onPageHide = () => {
      translationQueueRef.current?.controller.abort();
      summaryControllerRef.current?.abort();
      stopSession();
      clearRecording();
    };
    window.addEventListener('pagehide', onPageHide);
    return () => {
      window.removeEventListener('pagehide', onPageHide);
      onPageHide();
    };
  }, [clearRecording, resetWaveformBars, stopSession]);

  const isBusy = phase !== 'idle';
  const isLive = phase === 'listening' || phase === 'detecting';
  const showTranslationLane = Boolean(isLive || isBusy || translationText || translationStatus);

  const statusText = React.useMemo(() => {
    if (phase === 'starting') return 'Menyiapkan';
    if (phase === 'detecting') return 'Mendeteksi';
    if (phase === 'listening') return 'Mendengarkan';
    if (phase === 'finishing') return 'Menyelesaikan';
    return 'Siap';
  }, [phase]);

  const translationHeading = React.useMemo(() => {
    if (phase === 'detecting') return 'Terjemahan · Menunggu deteksi bahasa';
    const lang = activeLanguage ?? (sourceLanguage === 'auto' ? null : sourceLanguage);
    if (!lang) return 'Terjemahan · Otomatis';
    const target: DetectedLanguage = lang === 'id' ? 'en' : 'id';
    return `Terjemahan · ${LANGUAGE_NAME[target]}`;
  }, [activeLanguage, phase, sourceLanguage]);

  const languageBadgeText = React.useMemo(() => {
    if (phase === 'detecting') return 'Deteksi 2 sampai 3 dtk';
    if (activeLanguage) {
      const suffix = detectorSource === 'whisper' ? 'otomatis · lokal' : 'otomatis';
      return sourceLanguage === 'auto'
        ? `${LANGUAGE_NAME[activeLanguage]} (${suffix})`
        : LANGUAGE_NAME[activeLanguage];
    }
    return sourceLanguage === 'auto' ? 'Otomatis · ID / EN' : LANGUAGE_NAME[sourceLanguage];
  }, [activeLanguage, detectorSource, phase, sourceLanguage]);

  const transportPrompt = React.useMemo(() => {
    if (phase === 'starting') return 'Menunggu izin mikrofon...';
    if (phase === 'finishing') return 'Menyelesaikan transkripsi...';
    if (isLive) return 'Ketuk untuk berhenti';
    return 'Ketuk untuk mulai';
  }, [isLive, phase]);

  const canReset = Boolean(
    transcript || translationText || recordingUrl || summary.visible || elapsedSeconds > 0,
  );

  return (
    <motion.section
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
      aria-label="Konsol transkripsi suara langsung"
      className="mx-auto flex w-full max-w-[760px] flex-1 flex-col justify-between gap-6"
    >
      {/* Top status strip directly on fullscreen canvas */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <div className="flex items-center gap-2.5">
          <h1 className="text-[15px] font-semibold tracking-[-0.015em] text-foreground">
            Transkripsi langsung
          </h1>
          <AnimatePresence mode="wait">
            <motion.div
              key={languageBadgeText}
              initial={{ opacity: 0, y: -4, scale: 0.95 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 4, scale: 0.95 }}
              transition={{ duration: 0.2 }}
            >
              <Badge variant={isLive ? 'signal' : 'outline'} className="text-[11px]">
                {languageBadgeText}
              </Badge>
            </motion.div>
          </AnimatePresence>
        </div>

        <div
          className="flex items-center gap-2 text-xs font-medium"
          role="status"
          aria-live="polite"
        >
          {isBusy ? (
            <Loader2
              className={cn(
                'h-3.5 w-3.5 animate-spin',
                phase === 'detecting' ? 'text-warning' : 'text-signal',
              )}
              aria-hidden="true"
            />
          ) : (
            <span className="h-2 w-2 rounded-full bg-signal/80" aria-hidden="true" />
          )}
          <span className={cn(isLive ? 'text-foreground' : 'text-muted-foreground')}>
            {statusText}
          </span>
          <span className="font-mono text-xs tabular-nums text-muted-foreground">
            {formatClock(elapsedSeconds)}
          </span>
        </div>
      </div>

      {/* Fullscreen open-air centerpiece: Live transcript + 40-bar fluid waveform */}
      <div className="relative flex flex-1 flex-col justify-center gap-10 py-6 sm:py-10">
        {/* Soft acoustic bloom behind waveform */}
        <motion.div
          aria-hidden="true"
          animate={{
            opacity: isLive ? 0.9 : 0.28,
            scale: isLive ? 1.08 : 0.95,
          }}
          transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
          className={cn(
            'pointer-events-none absolute top-1/2 left-1/2 -z-10 h-56 w-4/5 -translate-x-1/2 -translate-y-1/2 rounded-full blur-3xl transition-colors duration-700',
            phase === 'detecting'
              ? 'bg-warning/20'
              : isLive
                ? 'bg-signal/22'
                : 'bg-signal/10',
          )}
        />

        <AnimatePresence mode="wait">
          {transcript ? (
            <motion.div
              key="transcript"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
            >
              <AnimatedCaption
                text={transcript}
                lang={activeLanguage ?? undefined}
                showCaret={isLive}
                className="max-h-[38vh] font-[var(--font-caption)] text-[1.45rem] leading-[1.44] tracking-[-0.015em] text-foreground sm:text-[1.9rem]"
              />
            </motion.div>
          ) : isLive ? (
            <motion.div
              key="listening-prompt"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.26 }}
              aria-live="polite"
              className="space-y-2"
            >
              <p className="text-[1.75rem] font-semibold leading-[1.24] tracking-[-0.03em] text-foreground sm:text-[2.25rem]">
                {phase === 'detecting'
                  ? 'Mendeteksi bahasa pembicara...'
                  : 'Mendengarkan suara Anda...'}
              </p>
              <p className="max-w-[52ch] text-[15px] leading-relaxed text-muted-foreground sm:text-base">
                Ucapkan kalimat dengan tempo natural. Potongan 4 detik diproses otomatis secara
                lokal.
              </p>
            </motion.div>
          ) : (
            <motion.div
              key="idle-prompt"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.34, ease: [0.22, 1, 0.36, 1] }}
              className="space-y-2.5"
            >
              <p className="text-[1.9rem] font-semibold leading-[1.18] tracking-[-0.03em] text-foreground sm:text-[2.5rem]">
                Siap mendengarkan.
              </p>
              <p className="max-w-[52ch] text-[15px] leading-relaxed text-muted-foreground sm:text-[17px]">
                Ucapkan kalimat dalam bahasa Indonesia atau Inggris untuk transkrip lokal dan
                terjemahan seketika.
              </p>
            </motion.div>
          )}
        </AnimatePresence>

        {/* 40-bar full-measure fluid waveform */}
        <div
          role="img"
          aria-label={
            isLive
              ? 'Visualisasi gelombang suara mikrofon aktif'
              : 'Visualisasi gelombang suara siaga'
          }
          className="flex h-16 w-full items-center justify-between gap-[3px] sm:gap-1.5"
        >
          {Array.from({ length: WAVEFORM_BAR_COUNT }, (_, idx) => (
            <span
              key={idx}
              ref={(el) => {
                barRefs.current[idx] = el;
              }}
              style={{
                height: `${Math.round(14 + IDLE_BAR_WEIGHTS[idx % IDLE_BAR_WEIGHTS.length] * 40)}px`,
                animationDelay: isLive ? undefined : `${idx * 55}ms`,
              }}
              className={cn(
                'block w-[3px] rounded-full transition-colors duration-300',
                isLive ? 'wave-bar-live' : 'wave-bar-idle bg-[var(--waveform-idle)]',
              )}
            />
          ))}
        </div>

        {/* Seamless progressive live translation lane */}
        <AnimatePresence initial={false}>
          {showTranslationLane ? (
            <motion.div
              key="translation-lane"
              initial={{ opacity: 0, height: 0, y: 8 }}
              animate={{ opacity: 1, height: 'auto', y: 0 }}
              exit={{ opacity: 0, height: 0, y: -4 }}
              transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
              className="overflow-hidden"
            >
              <div className="border-t border-border/75 pt-5">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                    {translationHeading}
                  </span>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={!translationText.trim()}
                    onClick={() => handleCopy('translation', translationText)}
                    className="h-7 gap-1.5 px-2 text-xs"
                  >
                    {copiedTarget === 'translation' ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-signal" aria-hidden="true" />
                        Tersalin
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                        Salin
                      </>
                    )}
                  </Button>
                </div>
                {translationText ? (
                  <AnimatedCaption
                    text={translationText}
                    lang={activeLanguage ? (activeLanguage === 'id' ? 'en' : 'id') : undefined}
                    className="max-h-[24vh] font-[var(--font-caption)] text-lg leading-relaxed text-foreground/95"
                  />
                ) : null}
                {translationStatus ? (
                  <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                    {translationStatus}
                  </p>
                ) : null}
              </div>
            </motion.div>
          ) : null}
        </AnimatePresence>
      </div>

      {/* Bottom anchored stack: contextual drawers + floating Composer Dock */}
      <div className="flex flex-col gap-3">
        {/* Alert banner (shown only on error or active test-noise warning) */}
        <AnimatePresence>
          {alertMessage ? (
            <motion.div
              key="alert-banner"
              initial={{ opacity: 0, y: 8, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.98 }}
              transition={SPRING_SOFT}
              role={alertMessage.isError ? 'alert' : 'status'}
              className={cn(
                'flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs leading-relaxed',
                alertMessage.isError
                  ? 'border-destructive/45 bg-destructive/10 text-destructive'
                  : 'border-signal/35 bg-signal-soft text-signal',
              )}
            >
              <div className="flex items-start gap-2.5">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{alertMessage.text}</span>
              </div>
              <button
                type="button"
                onClick={() => setAlertMessage(null)}
                aria-label="Tutup pemberitahuan"
                className="rounded-md p-1 opacity-75 transition-opacity hover:opacity-100"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </motion.div>
          ) : null}
        </AnimatePresence>

        {/* Post-session WAV recording playback */}
        <AnimatePresence>
          {recordingUrl ? (
            <motion.section
              key="recording-panel"
              ref={recordingPanelRef}
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 8 }}
              transition={SPRING_SOFT}
              aria-label="Rekaman sesi"
              className="dock-surface scroll-mt-20 rounded-2xl border border-border bg-card/90 p-4 backdrop-blur-xl sm:p-5"
            >
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-foreground">Rekaman sesi</h2>
                  <p className="text-xs text-muted-foreground">
                    Putar kembali suara yang direkam selama sesi ini ({recordingDuration}).
                  </p>
                </div>
                <a
                  href={recordingUrl}
                  download="lingua-rekaman.wav"
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-control-border bg-surface-elevated px-3 text-xs font-medium text-foreground no-underline transition-colors hover:bg-muted"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  Unduh WAV
                </a>
              </div>
              <audio controls src={recordingUrl} className="w-full" />
            </motion.section>
          ) : null}
        </AnimatePresence>

        {/* Post-session Gemini summary */}
        <AnimatePresence>
          {summary.visible ? (
            <motion.section
              key="summary-panel"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 8 }}
              transition={SPRING_SOFT}
              aria-label="Ringkasan sesi"
              className="dock-surface rounded-2xl border border-border bg-card/90 p-4 backdrop-blur-xl sm:p-5"
            >
              <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-signal" aria-hidden="true" />
                  <h2 className="text-sm font-semibold text-foreground">
                    Ringkasan · {summary.targetLang ? LANGUAGE_NAME[summary.targetLang] : 'Otomatis'}
                  </h2>
                  <Badge variant="outline">{summary.wordCount} kata</Badge>
                </div>
                {summary.text ? (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => handleCopy('summary', summary.text)}
                  >
                    {copiedTarget === 'summary' ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-signal" aria-hidden="true" />
                        Tersalin
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                        Salin
                      </>
                    )}
                  </Button>
                ) : null}
              </div>

              {summary.loading ? (
                <div className="space-y-2 py-2" aria-label="Menyusun ringkasan sesi">
                  <div className="shimmer-line h-3.5 w-11/12 rounded-md" />
                  <div className="shimmer-line h-3.5 w-4/5 rounded-md" />
                  <div className="shimmer-line h-3.5 w-3/5 rounded-md" />
                </div>
              ) : null}

              {summary.status ? (
                <p
                  className={cn(
                    'text-xs leading-relaxed',
                    summary.isError ? 'text-destructive' : 'text-muted-foreground',
                  )}
                >
                  {summary.status}
                </p>
              ) : null}

              {summary.text ? (
                <p
                  lang={summary.targetLang ?? undefined}
                  className="font-[var(--font-caption)] text-sm leading-relaxed text-foreground"
                >
                  {summary.text}
                </p>
              ) : null}
            </motion.section>
          ) : null}
        </AnimatePresence>

        {/* Collapsible WER & CER reference transcript drawer above dock */}
        <AnimatePresence>
          {evalOpen ? (
            <motion.section
              key="eval-panel"
              id="eval-panel"
              ref={evalPanelRef}
              initial={{ opacity: 0, y: 12, scale: 0.99 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 10, scale: 0.99 }}
              transition={SPRING_SOFT}
              aria-label="Evaluasi WER dan CER"
              className="dock-surface scroll-mt-20 rounded-2xl border border-border bg-card/90 p-4 backdrop-blur-xl sm:p-5"
            >
              <div className="mb-3 flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-foreground">
                    Evaluasi akurasi · WER &amp; CER
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    Tempel teks acuan lalu rekam ulang untuk menghitung kesalahan kata dan karakter.
                  </p>
                </div>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  onClick={() => setEvalOpen(false)}
                  aria-label="Tutup panel evaluasi"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </Button>
              </div>

              <form onSubmit={handleReferenceSubmit} className="flex flex-col gap-3">
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="reference-input" className="text-xs font-medium text-foreground">
                    Transkrip acuan (teks referensi)
                  </label>
                  <Textarea
                    id="reference-input"
                    ref={referenceInputRef}
                    value={referenceDraft}
                    onChange={(event) => setReferenceDraft(event.target.value)}
                    placeholder="Ketik atau tempel kalimat acuan yang akan diucapkan..."
                    rows={2}
                  />
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <Button type="submit" size="sm">
                    Simpan acuan &amp; mulai sesi baru
                  </Button>
                  {transcript.trim() && referenceDraft.trim() ? (
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        const trimmed = referenceDraft.trim();
                        setSubmittedReference(trimmed);
                        setEvalMetrics(computeWerCer(trimmed, transcript));
                      }}
                    >
                      Hitung pada transkrip saat ini
                    </Button>
                  ) : null}
                  <Button type="button" variant="outline" size="sm" onClick={handleClearReference}>
                    Hapus acuan
                  </Button>
                  {submittedReference ? <Badge variant="signal">Acuan tersimpan</Badge> : null}
                </div>
              </form>

              <AnimatePresence>
                {evalMetrics ? (
                  <motion.div
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                    transition={SPRING_SOFT}
                    className="mt-4 grid grid-cols-1 gap-3 border-t border-border pt-4 sm:grid-cols-2"
                  >
                    <div className="rounded-xl border border-border bg-surface-elevated p-3.5">
                      <p className="text-xs font-medium text-muted-foreground">
                        Word Error Rate (WER)
                      </p>
                      <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-foreground">
                        {evalMetrics.werPercent}
                      </p>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {evalMetrics.werDetail}
                      </p>
                    </div>
                    <div className="rounded-xl border border-border bg-surface-elevated p-3.5">
                      <p className="text-xs font-medium text-muted-foreground">
                        Character Error Rate (CER)
                      </p>
                      <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-foreground">
                        {evalMetrics.cerPercent}
                      </p>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {evalMetrics.cerDetail}
                      </p>
                    </div>
                  </motion.div>
                ) : null}
              </AnimatePresence>
            </motion.section>
          ) : null}
        </AnimatePresence>

        {/* Floating Composer Dock — the single elevated control bar on the fullscreen canvas */}
        <motion.div
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.42, delay: 0.08, ease: [0.22, 1, 0.36, 1] }}
          className={cn(
            'dock-surface rounded-[22px] border bg-card/90 p-3.5 backdrop-blur-xl transition-colors duration-300 sm:p-4',
            phase === 'detecting'
              ? 'border-warning/60'
              : isLive
                ? 'border-signal/65'
                : 'border-border',
          )}
        >
          {/* Context & control chips rail */}
          <div className="flex flex-wrap items-center gap-2">
            {/* Sliding segmented language switcher */}
            <div
              role="radiogroup"
              aria-label="Pilih bahasa sumber"
              className={cn(
                'inline-flex h-8 items-center rounded-lg border border-control-border/75 bg-surface-elevated p-0.5',
                isBusy && 'opacity-55',
              )}
            >
              {LANGUAGE_OPTIONS.map((option) => {
                const selected = sourceLanguage === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    aria-label={`Bahasa ${option.label}`}
                    disabled={isBusy}
                    onClick={() => {
                      setSourceLanguage(option.value);
                      setActiveLanguage(null);
                      setDetectorSource(null);
                    }}
                    className={cn(
                      'relative inline-flex h-full items-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition-colors',
                      selected ? 'text-foreground' : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {selected ? (
                      <motion.span
                        layoutId="composer-lang-pill"
                        transition={SPRING_SNAPPY}
                        className="absolute inset-0 rounded-md bg-card shadow-[inset_0_1px_0_var(--surface-sheen),0_1px_2px_rgba(0,0,0,0.08)]"
                      />
                    ) : null}
                    <img
                      src={option.flag}
                      alt=""
                      width={14}
                      height={14}
                      className="relative z-10 h-3.5 w-3.5 shrink-0 rounded-full object-cover"
                    />
                    <span className="relative z-10">{option.short}</span>
                  </button>
                );
              })}
            </div>

            {/* Noise test toggle chip */}
            <motion.button
              type="button"
              role="switch"
              aria-checked={noiseEnabled}
              disabled={isBusy}
              whileTap={{ scale: 0.96 }}
              onClick={() => setNoiseEnabled((prev) => !prev)}
              className={cn(
                'inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors disabled:opacity-55',
                noiseEnabled
                  ? 'border-signal bg-signal-soft text-signal'
                  : 'border-control-border/75 bg-surface-elevated text-foreground hover:bg-muted',
              )}
            >
              <AudioLines className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Noise uji 15 dB</span>
              <span
                className={cn(
                  'ml-0.5 inline-block h-1.5 w-1.5 rounded-full transition-colors',
                  noiseEnabled
                    ? 'bg-signal shadow-[0_0_6px_var(--accent-signal)]'
                    : 'bg-muted-foreground/45',
                )}
                aria-hidden="true"
              />
            </motion.button>

            {/* WER & CER reference transcript chip */}
            <div
              className={cn(
                'inline-flex h-8 items-center rounded-lg border text-xs font-medium transition-colors',
                submittedReference || evalOpen
                  ? 'border-signal bg-signal-soft text-signal'
                  : 'border-control-border/75 bg-surface-elevated text-foreground hover:bg-muted',
              )}
            >
              <button
                type="button"
                onClick={() => setEvalOpen((prev) => !prev)}
                aria-expanded={evalOpen}
                aria-controls="eval-panel"
                className="inline-flex h-full items-center gap-1.5 px-2.5"
              >
                <FileText className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{submittedReference ? 'Acuan · WER & CER' : 'Transkrip acuan'}</span>
              </button>
              {submittedReference ? (
                <button
                  type="button"
                  onClick={handleClearReference}
                  aria-label="Hapus transkrip acuan"
                  className="inline-flex h-full items-center border-l border-signal/30 px-1.5 text-signal hover:bg-signal/15"
                >
                  <X className="h-3 w-3" aria-hidden="true" />
                </button>
              ) : null}
            </div>

            {/* Recorded WAV artifact chip */}
            <AnimatePresence>
              {recordingUrl ? (
                <motion.button
                  key="recording-chip"
                  type="button"
                  initial={{ opacity: 0, scale: 0.88, x: -6 }}
                  animate={{ opacity: 1, scale: 1, x: 0 }}
                  exit={{ opacity: 0, scale: 0.88 }}
                  transition={SPRING_SNAPPY}
                  onClick={() => {
                    recordingPanelRef.current?.scrollIntoView({
                      behavior: 'smooth',
                      block: 'nearest',
                    });
                  }}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-control-border/75 bg-surface-elevated px-2.5 text-xs font-medium text-foreground hover:bg-muted"
                >
                  <FileAudio className="h-3.5 w-3.5 shrink-0 text-signal" aria-hidden="true" />
                  <span>lingua-rekaman.wav</span>
                  <span className="font-mono text-[11px] text-muted-foreground">
                    {recordingDuration}
                  </span>
                </motion.button>
              ) : null}
            </AnimatePresence>
          </div>

          {/* Bottom transport row matching AI Chat 8 */}
          <div className="mt-3 flex items-center justify-between gap-3 border-t border-border/70 pt-3">
            <motion.button
              type="button"
              disabled={phase === 'starting' || phase === 'finishing'}
              whileHover={{ scale: 1.015 }}
              whileTap={{ scale: 0.97 }}
              onClick={toggleRecording}
              className="group inline-flex items-center gap-3 rounded-xl pr-2 text-left disabled:opacity-55"
            >
              <span className="relative inline-flex h-10 w-10 shrink-0 items-center justify-center">
                {isLive ? (
                  <>
                    <span
                      aria-hidden="true"
                      className="acoustic-ring absolute inset-0 rounded-[12px] border border-signal/60"
                    />
                    <span
                      aria-hidden="true"
                      className="acoustic-ring-delayed absolute inset-0 rounded-[12px] border border-signal/40"
                    />
                  </>
                ) : null}
                <span
                  className={cn(
                    'relative z-10 inline-flex h-10 w-10 items-center justify-center rounded-[11px] shadow-sm transition-colors duration-200',
                    isLive
                      ? 'bg-foreground text-background'
                      : 'bg-primary text-primary-foreground',
                  )}
                >
                  <AnimatePresence mode="wait" initial={false}>
                    {phase === 'starting' || phase === 'finishing' ? (
                      <motion.span
                        key="loader"
                        initial={{ opacity: 0, scale: 0.7 }}
                        animate={{ opacity: 1, scale: 1 }}
                        exit={{ opacity: 0, scale: 0.7 }}
                        transition={{ duration: 0.15 }}
                        className="inline-flex"
                      >
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      </motion.span>
                    ) : isLive ? (
                      <motion.span
                        key="stop"
                        initial={{ opacity: 0, scale: 0.6, rotate: -20 }}
                        animate={{ opacity: 1, scale: 1, rotate: 0 }}
                        exit={{ opacity: 0, scale: 0.6, rotate: 20 }}
                        transition={{ duration: 0.18 }}
                        className="inline-flex"
                      >
                        <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                      </motion.span>
                    ) : (
                      <motion.span
                        key="mic"
                        initial={{ opacity: 0, scale: 0.6 }}
                        animate={{ opacity: 1, scale: 1 }}
                        exit={{ opacity: 0, scale: 0.6 }}
                        transition={{ duration: 0.18 }}
                        className="inline-flex"
                      >
                        <Mic className="h-4 w-4" aria-hidden="true" />
                      </motion.span>
                    )}
                  </AnimatePresence>
                </span>
              </span>

              <span className="flex items-center gap-2.5">
                <span className="text-sm font-medium text-muted-foreground transition-colors group-hover:text-foreground">
                  {transportPrompt}
                </span>
                <kbd className="hidden rounded-md border border-border bg-surface-elevated px-1.5 py-0.5 font-mono text-[10px] font-medium text-muted-foreground sm:inline-block">
                  Spasi
                </kbd>
              </span>
            </motion.button>

            <div className="flex items-center gap-2">
              <motion.button
                type="button"
                whileHover={transcript.trim() ? { scale: 1.06 } : undefined}
                whileTap={transcript.trim() ? { scale: 0.93 } : undefined}
                disabled={!transcript.trim()}
                onClick={() => handleCopy('transcript', transcript)}
                aria-label="Salin transkrip"
                title={copiedTarget === 'transcript' ? 'Transkrip tersalin' : 'Salin transkrip'}
                className="inline-flex h-9 w-9 items-center justify-center rounded-[10px] border border-control-border/75 bg-surface-elevated text-foreground transition-colors hover:bg-muted disabled:opacity-40"
              >
                <AnimatePresence mode="wait" initial={false}>
                  {copiedTarget === 'transcript' ? (
                    <motion.span
                      key="copied"
                      initial={{ scale: 0.6, opacity: 0 }}
                      animate={{ scale: 1, opacity: 1 }}
                      exit={{ scale: 0.6, opacity: 0 }}
                      transition={{ duration: 0.15 }}
                      className="inline-flex"
                    >
                      <Check className="h-4 w-4 text-signal" aria-hidden="true" />
                    </motion.span>
                  ) : (
                    <motion.span
                      key="copy"
                      initial={{ scale: 0.6, opacity: 0 }}
                      animate={{ scale: 1, opacity: 1 }}
                      exit={{ scale: 0.6, opacity: 0 }}
                      transition={{ duration: 0.15 }}
                      className="inline-flex"
                    >
                      <Copy className="h-4 w-4" aria-hidden="true" />
                    </motion.span>
                  )}
                </AnimatePresence>
              </motion.button>

              <motion.button
                type="button"
                whileHover={canReset && !isBusy ? { scale: 1.06 } : undefined}
                whileTap={canReset && !isBusy ? { scale: 0.93, rotate: -45 } : undefined}
                disabled={!canReset || isBusy}
                onClick={resetWorkspace}
                aria-label="Bersihkan sesi"
                title="Bersihkan sesi"
                className="inline-flex h-9 w-9 items-center justify-center rounded-[10px] border border-control-border/75 bg-surface-elevated text-foreground transition-colors hover:bg-muted disabled:opacity-40"
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
              </motion.button>
            </div>
          </div>
        </motion.div>

        {/* Whisper-quiet footer caption */}
        <p className="px-2 text-center text-xs leading-relaxed text-muted-foreground">
          Transkripsi berjalan lokal dengan Whisper · Deteksi bahasa otomatis, terjemahan, dan
          ringkasan memakai Gemini.
        </p>
      </div>
    </motion.section>
  );
}
