import * as React from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Info,
  Mic,
  RotateCcw,
  Save,
  Square,
  Volume2,
} from 'lucide-react';
import { AmbientBackground } from '@/components/ambient-background';
import { TopNav } from '@/components/top-nav';
import { AnimatedCaption } from '@/components/animated-caption';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Textarea } from '@/components/ui/textarea';
import { buildWavBlobFloat32, cn, editDistance, formatPercent } from '@/lib/utils';

type TestLanguage = 'id' | 'en';
type ConditionKey = 'clean' | 'noisy';

interface WerScore {
  count: number;
  errors: number;
}

interface ActiveRun {
  language: TestLanguage;
  count: number;
  offset: number;
  sent: number;
  sampleRate: number;
  started: number;
  chunkReady: number;
  ready: boolean;
  capturing: boolean;
  pending: boolean;
  finishing: boolean;
  snr: number;
  text: Record<ConditionKey, string>;
  delay: Record<ConditionKey, number[]>;
  audio: Float32Array;
  stream?: MediaStream;
  context?: AudioContext;
  source?: MediaStreamAudioSourceNode;
  node?: ScriptProcessorNode;
  mute?: GainNode;
  socket?: WebSocket;
}

interface SavedRecord {
  reference: string;
  language: TestLanguage;
  text: Record<ConditionKey, string>;
  delay: Record<ConditionKey, number[]>;
  snr: number;
  clean: WerScore;
  noisy: WerScore;
}

const RATE = 16000;
const MAX_SECONDS = 30;
const TOTAL_SENTENCES = 20;
const CONDITIONS: ConditionKey[] = ['clean', 'noisy'];
const LANGUAGE_NAMES: Record<TestLanguage, string> = { id: 'Indonesia', en: 'Inggris' };
const LANGUAGE_OPTIONS: { value: TestLanguage; label: string; flag: string }[] = [
  { value: 'id', label: 'Indonesia', flag: '/static/flag-indonesia.svg' },
  { value: 'en', label: 'Inggris', flag: '/static/flag-england.svg' },
];
const SPRING_SOFT = { type: 'spring' as const, stiffness: 340, damping: 30 };
const SPRING_SNAPPY = { type: 'spring' as const, stiffness: 460, damping: 32 };

function tokenizeWords(text: string): string[] {
  return text
    .normalize('NFC')
    .toLowerCase()
    .replaceAll('’', "'")
    .replace(/[^\p{L}\p{N}']/gu, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

function scoreWer(reference: string, hypothesis: string): WerScore | null {
  const target = tokenizeWords(reference);
  if (!target.length) return null;
  return { count: target.length, errors: editDistance(target, tokenizeWords(hypothesis)) };
}

async function resampleTo16k(
  samples: Float32Array<ArrayBufferLike>,
  originalRate: number,
): Promise<Float32Array<ArrayBuffer>> {
  if (originalRate === RATE) return new Float32Array(samples);
  const offline = new OfflineAudioContext(
    1,
    Math.round((samples.length * RATE) / originalRate),
    RATE,
  );
  const buffer = offline.createBuffer(1, samples.length, originalRate);
  buffer.copyToChannel(new Float32Array(samples), 0);
  const src = offline.createBufferSource();
  src.buffer = buffer;
  src.connect(offline.destination);
  src.start();
  return (await offline.startRendering()).getChannelData(0);
}

export function TestingPage() {
  const [language, setLanguage] = React.useState<TestLanguage>('id');
  const [isRecording, setIsRecording] = React.useState(false);
  const [isCapturing, setIsCapturing] = React.useState(false);
  const [timerLabel, setTimerLabel] = React.useState('00:00 / 00:30');
  const [status, setStatus] = React.useState({
    text: 'Pilih bahasa, lalu tekan Mulai merekam untuk menguji kalimat pertama.',
    isError: false,
  });

  const [cleanText, setCleanText] = React.useState('');
  const [noisyText, setNoisyText] = React.useState('');
  const [hasAttempt, setHasAttempt] = React.useState(false);
  const [audioUrl, setAudioUrl] = React.useState<string | null>(null);
  const [reference, setReference] = React.useState('');
  const [records, setRecords] = React.useState<SavedRecord[]>([]);

  const sessionRef = React.useRef<ActiveRun | null>(null);
  const attemptRef = React.useRef<ActiveRun | null>(null);
  const audioUrlRef = React.useRef<string | null>(null);
  const referenceRef = React.useRef('');
  const bgAudioRef = React.useRef<HTMLAudioElement | null>(null);
  const attemptAudioRef = React.useRef<HTMLAudioElement | null>(null);

  React.useEffect(() => {
    referenceRef.current = reference;
  }, [reference]);

  const releaseMic = React.useCallback((run: ActiveRun) => {
    if (run.node) {
      run.node.onaudioprocess = null;
      run.node.disconnect();
      run.source?.disconnect();
      run.mute?.disconnect();
      run.node = undefined;
    }
    run.stream?.getTracks().forEach((track) => {
      track.onended = null;
      track.stop();
    });
    if (run.context && run.context.state !== 'closed') {
      run.context.close().catch(() => {});
    }
  }, []);

  const clearAttempt = React.useCallback(() => {
    attemptRef.current = null;
    setHasAttempt(false);
    if (audioUrlRef.current) {
      attemptAudioRef.current?.pause();
      URL.revokeObjectURL(audioUrlRef.current);
      audioUrlRef.current = null;
    }
    setAudioUrl(null);
    setTimerLabel('00:00 / 00:30');
    setCleanText('');
    setNoisyText('');
  }, []);

  const closeSession = React.useCallback(
    (run: ActiveRun, messageText: string, isError = false) => {
      if (sessionRef.current !== run) return;
      sessionRef.current = null;
      releaseMic(run);
      if (run.socket) {
        run.socket.onclose = null;
        run.socket.onerror = null;
        run.socket.close();
      }
      setIsRecording(false);
      setIsCapturing(false);
      if (messageText) {
        setStatus({ text: messageText, isError });
      }
    },
    [releaseMic],
  );

  const finishResult = React.useCallback(
    async (run: ActiveRun) => {
      if (run.finishing) return;
      run.finishing = true;
      if (!run.sent) {
        closeSession(run, 'Rekaman terlalu singkat. Coba rekam lagi.', true);
        return;
      }
      const original = await resampleTo16k(run.audio.subarray(0, run.count), run.sampleRate);
      if (sessionRef.current !== run) return;
      const url = URL.createObjectURL(buildWavBlobFloat32(original, RATE));
      audioUrlRef.current = url;
      setAudioUrl(url);
      attemptRef.current = run;
      setHasAttempt(true);
      const hasRef = tokenizeWords(referenceRef.current).length > 0;
      closeSession(
        run,
        hasRef
          ? 'Selesai. WER kedua kondisi sudah dihitung.'
          : 'Selesai. Isi transkrip acuan untuk menghitung WER.',
      );
    },
    [closeSession],
  );

  const pump = React.useCallback(
    async (run: ActiveRun) => {
      if (sessionRef.current !== run || run.pending || !run.ready) return;
      const available = run.count - run.offset;
      const chunkLength = Math.min(available, run.sampleRate * 4);
      if (chunkLength < run.sampleRate * 4) {
        if (run.capturing) return;
        if (chunkLength < run.sampleRate * 0.3) {
          await finishResult(run);
          return;
        }
      }
      const startOffset = run.offset;
      run.offset += chunkLength;
      run.pending = true;
      run.chunkReady = run.started + (1000 * run.offset) / run.sampleRate;
      const audio = await resampleTo16k(
        run.audio.subarray(startOffset, run.offset),
        run.sampleRate,
      );
      if (sessionRef.current !== run) return;
      const pcm = new Int16Array(audio.length);
      for (let i = 0; i < audio.length; i++) {
        pcm[i] = Math.max(-32768, Math.min(32767, Math.round(audio[i] * 32768)));
      }
      run.sent += 1;
      run.socket?.send(pcm.buffer);
    },
    [finishResult],
  );

  const processAvailable = React.useCallback(
    (run: ActiveRun) => {
      pump(run).catch(() => closeSession(run, 'Audio gagal diproses. Coba rekam lagi.', true));
    },
    [closeSession, pump],
  );

  const stopCapture = React.useCallback(
    (run: ActiveRun) => {
      if (!run.capturing) return;
      run.capturing = false;
      setIsCapturing(false);
      releaseMic(run);
      setStatus({ text: 'Menyelesaikan transkrip kedua kondisi...', isError: false });
      processAvailable(run);
    },
    [processAvailable, releaseMic],
  );

  const activateCapture = React.useCallback(
    (run: ActiveRun) => {
      const ctx = run.context!;
      run.source = ctx.createMediaStreamSource(run.stream!);
      run.node = ctx.createScriptProcessor(4096, 1, 1);
      run.mute = ctx.createGain();
      run.mute.gain.value = 0;
      run.source.connect(run.node);
      run.node.connect(run.mute);
      run.mute.connect(ctx.destination);
      run.started = performance.now();
      run.capturing = true;
      setIsCapturing(true);

      run.node.onaudioprocess = (event) => {
        const part = event.inputBuffer
          .getChannelData(0)
          .subarray(0, run.audio.length - run.count);
        run.audio.set(part, run.count);
        run.count += part.length;
        const secs = Math.floor(run.count / run.sampleRate);
        setTimerLabel(`00:${String(secs).padStart(2, '0')} / 00:30`);
        processAvailable(run);
        if (run.count === run.audio.length) stopCapture(run);
      };

      run.stream?.getTracks().forEach((track) => {
        track.onended = () => stopCapture(run);
      });
      setStatus({ text: 'Merekam. Bicara, lalu tekan Berhenti.', isError: false });
    },
    [processAvailable, stopCapture],
  );

  const startRecording = React.useCallback(async () => {
    if (sessionRef.current || records.length >= TOTAL_SENTENCES) return;
    clearAttempt();
    bgAudioRef.current?.pause();

    const run: ActiveRun = {
      language,
      count: 0,
      offset: 0,
      sent: 0,
      sampleRate: RATE,
      started: 0,
      chunkReady: 0,
      ready: false,
      capturing: false,
      pending: false,
      finishing: false,
      snr: 10,
      text: { clean: '', noisy: '' },
      delay: { clean: [], noisy: [] },
      audio: new Float32Array(0),
    };
    sessionRef.current = run;
    setIsRecording(true);
    setIsCapturing(false);
    setStatus({ text: 'Menyiapkan mikrofon dan model...', isError: false });

    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('Buka halaman di localhost untuk memakai mikrofon.');
      }
      run.stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1 },
        video: false,
      });
      if (sessionRef.current !== run) {
        releaseMic(run);
        return;
      }
      run.context = new AudioContext();
      if (run.context.state === 'suspended') await run.context.resume();
      if (sessionRef.current !== run) return;

      run.sampleRate = run.context.sampleRate;
      run.audio = new Float32Array(run.sampleRate * MAX_SECONDS);

      const protocol = window.location.protocol === 'https:' ? 'wss' : 'ws';
      run.socket = new WebSocket(`${protocol}://${window.location.host}/ws/testing`);
      run.socket.onopen = () => run.socket?.send(JSON.stringify({ language: run.language }));
      run.socket.onerror = () =>
        closeSession(run, 'Koneksi model terputus. Coba rekam lagi.', true);
      run.socket.onclose = () =>
        closeSession(run, 'Koneksi model terputus. Coba rekam lagi.', true);
      run.socket.onmessage = (event) => {
        if (sessionRef.current !== run) return;
        const reply = JSON.parse(event.data);
        if (reply.error) {
          closeSession(run, reply.error, true);
          return;
        }
        if (reply.ready) {
          run.ready = true;
          run.snr = Number(reply.snr_db ?? 10);
          activateCapture(run);
          return;
        }
        const key = reply.condition as ConditionKey;
        if (!CONDITIONS.includes(key)) return;
        run.text[key] = [run.text[key], reply.text].filter(Boolean).join(' ');
        if (key === 'clean') setCleanText(run.text.clean);
        else setNoisyText(run.text.noisy);
        run.delay[key].push(Math.max(0, performance.now() - run.chunkReady));
        if (key === 'noisy') {
          run.pending = false;
          processAvailable(run);
        }
      };
    } catch (error) {
      const err = error as { name?: string; message?: string };
      closeSession(
        run,
        err?.name === 'NotAllowedError'
          ? 'Izin mikrofon ditolak.'
          : err?.message || 'Mikrofon gagal dimulai.',
        true,
      );
    }
  }, [
    activateCapture,
    clearAttempt,
    closeSession,
    language,
    processAvailable,
    records.length,
    releaseMic,
  ]);

  const handleSave = React.useCallback(() => {
    const attempt = attemptRef.current;
    const trimmed = reference.trim();
    if (!attempt || !tokenizeWords(trimmed).length) return;
    const cleanScore = scoreWer(trimmed, attempt.text.clean);
    const noisyScore = scoreWer(trimmed, attempt.text.noisy);
    if (!cleanScore || !noisyScore) return;

    const nextRecord: SavedRecord = {
      reference: trimmed,
      language: attempt.language,
      text: { ...attempt.text },
      delay: { clean: [...attempt.delay.clean], noisy: [...attempt.delay.noisy] },
      snr: attempt.snr,
      clean: cleanScore,
      noisy: noisyScore,
    };

    const nextCount = records.length + 1;
    setRecords((prev) => [...prev, nextRecord]);
    clearAttempt();
    setReference('');
    setStatus({
      text:
        nextCount >= TOTAL_SENTENCES
          ? 'Semua kalimat selesai. Unduh CSV untuk menyimpan hasil.'
          : 'Kalimat tersimpan. Siap merekam kalimat berikutnya.',
      isError: false,
    });
  }, [clearAttempt, records.length, reference]);

  const handleExportCsv = React.useCallback(() => {
    if (!records.length) return;
    const mean = (values: number[]) =>
      values.length ? (values.reduce((a, b) => a + b, 0) / values.length).toFixed(1) : '';
    const escapeCell = (value: string | number) => {
      const str = String(value);
      const safe = typeof value === 'string' && /^[\s]*[=+\-@]/.test(str) ? "'" + str : str;
      return '"' + safe.replaceAll('"', '""') + '"';
    };
    const rows: (string | number)[][] = [
      [
        'Nomor',
        'Bahasa',
        'Acuan',
        'Transkrip bersih',
        'Transkrip bising',
        'Kata acuan',
        'Kesalahan bersih',
        'Kesalahan bising',
        'WER bersih (%)',
        'WER bising (%)',
        'Rata-rata jeda bersih setelah potongan (ms)',
        'Rata-rata jeda bising setelah potongan (ms)',
        'Target SNR (dB)',
      ],
      ...records.map((r, i) => [
        i + 1,
        LANGUAGE_NAMES[r.language],
        r.reference,
        r.text.clean,
        r.text.noisy,
        r.clean.count,
        r.clean.errors,
        r.noisy.errors,
        (100 * r.clean.errors) / r.clean.count,
        (100 * r.noisy.errors) / r.noisy.count,
        mean(r.delay.clean),
        mean(r.delay.noisy),
        r.snr,
      ]),
    ];
    const blob = new Blob(
      ['\uFEFF' + rows.map((row) => row.map(escapeCell).join(',')).join('\r\n')],
      { type: 'text/csv;charset=utf-8' },
    );
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'lingua-hasil-uji.csv';
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, [records]);

  React.useEffect(() => {
    const onPageHide = () => {
      if (sessionRef.current) closeSession(sessionRef.current, '');
      if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current);
    };
    window.addEventListener('pagehide', onPageHide);
    return () => {
      window.removeEventListener('pagehide', onPageHide);
      onPageHide();
    };
  }, [closeSession]);

  const finished = records.length >= TOTAL_SENTENCES;
  const currentNumber = Math.min(records.length + 1, TOTAL_SENTENCES);
  const progressPercent = Math.round((records.length / TOTAL_SENTENCES) * 100);

  const cleanLiveScore = hasAttempt ? scoreWer(reference, cleanText) : null;
  const noisyLiveScore = hasAttempt ? scoreWer(reference, noisyText) : null;
  const canSave = hasAttempt && tokenizeWords(reference).length > 0 && !finished;

  const aggregateSummary = React.useMemo(() => {
    if (!records.length) return null;
    const totalWords = records.reduce((sum, r) => sum + r.clean.count, 0);
    const cleanErr = records.reduce((sum, r) => sum + r.clean.errors, 0);
    const noisyErr = records.reduce((sum, r) => sum + r.noisy.errors, 0);
    return `${records.length} dari ${TOTAL_SENTENCES} kalimat · WER gabungan: bersih ${formatPercent(cleanErr, totalWords, 1)}, bising ${formatPercent(noisyErr, totalWords, 1)}.`;
  }, [records]);

  return (
    <div className="relative isolate flex min-h-dvh flex-col bg-background text-foreground">
      <AmbientBackground />
      <TopNav activePage="testing" />
      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 pt-7 pb-14 sm:px-8 sm:pt-9">
        {/* Header & 20-sentence progress directly on fullscreen canvas */}
        <motion.section
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
          className="flex flex-col"
        >
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-lg font-semibold tracking-[-0.02em] text-foreground">
                  Ruang uji kondisi bersih vs. bising
                </h1>
                <Badge variant="outline">SNR 10 dB</Badge>
              </div>
              <p className="mt-1 text-sm text-muted-foreground">
                Rekam hingga 20 kalimat (maksimal 30 detik per kalimat) untuk membandingkan WER
                kondisi bersih dan bising secara simultan.
              </p>
            </div>
            <div className="shrink-0 sm:text-right">
              <p className="text-xs font-medium text-muted-foreground">Progres kalimat</p>
              <p className="font-mono text-lg font-semibold tabular-nums text-foreground">
                {records.length} / {TOTAL_SENTENCES}
              </p>
            </div>
          </div>

          <div
            role="progressbar"
            aria-label="Progres pengujian kalimat"
            aria-valuemin={0}
            aria-valuemax={TOTAL_SENTENCES}
            aria-valuenow={records.length}
            className="mt-4 h-2 w-full overflow-hidden rounded-full bg-muted"
          >
            <motion.div
              initial={false}
              animate={{ width: `${progressPercent}%` }}
              transition={SPRING_SOFT}
              className="h-full rounded-full bg-signal shadow-[0_0_12px_var(--accent-signal)]"
            />
          </div>

          {/* Control dock */}
          <div className="dock-surface mt-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-surface-elevated p-3.5">
            <div className="flex flex-wrap items-center gap-2.5">
              {/* Sliding segmented language switcher */}
              <div
                role="radiogroup"
                aria-label="Pilih bahasa uji"
                className={cn(
                  'inline-flex h-9 items-center rounded-lg border border-control-border/75 bg-card p-0.5',
                  (isRecording || finished) && 'opacity-55',
                )}
              >
                {LANGUAGE_OPTIONS.map((option) => {
                  const selected = language === option.value;
                  return (
                    <button
                      key={option.value}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      disabled={isRecording || finished}
                      onClick={() => setLanguage(option.value)}
                      className={cn(
                        'relative inline-flex h-full items-center gap-1.5 rounded-md px-3 text-xs font-medium transition-colors',
                        selected ? 'text-foreground' : 'text-muted-foreground hover:text-foreground',
                      )}
                    >
                      {selected ? (
                        <motion.span
                          layoutId="testing-lang-pill"
                          transition={SPRING_SNAPPY}
                          className="absolute inset-0 rounded-md bg-muted shadow-[inset_0_1px_0_var(--surface-sheen)]"
                        />
                      ) : null}
                      <img
                        src={option.flag}
                        alt=""
                        width={14}
                        height={14}
                        className="relative z-10 h-3.5 w-3.5 shrink-0 rounded-full object-cover"
                      />
                      <span className="relative z-10">{option.label}</span>
                    </button>
                  );
                })}
              </div>

              <motion.div whileTap={{ scale: 0.96 }}>
                <Button
                  variant="default"
                  disabled={isRecording || finished}
                  onClick={() => void startRecording()}
                >
                  {hasAttempt ? (
                    <>
                      <RotateCcw className="h-4 w-4" aria-hidden="true" />
                      Rekam ulang
                    </>
                  ) : (
                    <>
                      <Mic className="h-4 w-4" aria-hidden="true" />
                      Mulai merekam
                    </>
                  )}
                </Button>
              </motion.div>

              <motion.div whileTap={{ scale: 0.96 }}>
                <Button
                  variant="destructive"
                  disabled={!isCapturing}
                  onClick={() => {
                    if (sessionRef.current) stopCapture(sessionRef.current);
                  }}
                >
                  <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                  Berhenti
                </Button>
              </motion.div>
            </div>

            <div className="flex items-center gap-2.5">
              <Badge variant={isCapturing ? 'signal' : 'outline'}>Kalimat #{currentNumber}</Badge>
              <span className="font-mono text-xs font-medium tabular-nums text-muted-foreground">
                {timerLabel}
              </span>
            </div>
          </div>

          {/* Status strip */}
          <div
            role={status.isError ? 'alert' : 'status'}
            className={cn(
              'mt-3 flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs transition-colors',
              status.isError
                ? 'border-destructive/45 bg-destructive/10 text-destructive'
                : 'border-border bg-card text-muted-foreground',
            )}
          >
            {status.isError ? (
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            ) : (
              <Info className="h-4 w-4 shrink-0 text-signal" aria-hidden="true" />
            )}
            <span>{status.text}</span>
          </div>
        </motion.section>

        {/* Side-by-side clean vs. noisy comparison */}
        <motion.section
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.44, delay: 0.06, ease: [0.22, 1, 0.36, 1] }}
          aria-label="Perbandingan transkrip bersih dan bising"
          className="grid grid-cols-1 gap-4 md:grid-cols-2"
        >
          <article
            className={cn(
              'studio-card flex flex-col rounded-[22px] border bg-card p-5 transition-colors duration-300',
              isCapturing ? 'border-signal/60' : 'border-border',
            )}
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-foreground">Kondisi bersih</h2>
              <Badge variant="signal">Tanpa noise</Badge>
            </div>
            {cleanText ? (
              <AnimatedCaption
                text={cleanText}
                lang={language}
                showCaret={isCapturing}
                className="mt-3 min-h-[84px] flex-1 font-[var(--font-caption)] text-base leading-relaxed text-foreground"
              />
            ) : (
              <p className="mt-3 min-h-[84px] flex-1 font-[var(--font-caption)] text-base leading-relaxed text-muted-foreground">
                Transkrip akan muncul di sini.
              </p>
            )}
            <p className="mt-3 border-t border-border pt-2.5 font-mono text-xs tabular-nums text-muted-foreground">
              {cleanLiveScore
                ? `WER ${formatPercent(cleanLiveScore.errors, cleanLiveScore.count, 1)} · ${cleanLiveScore.errors} kesalahan kata`
                : 'WER belum tersedia'}
            </p>
          </article>

          <article
            className={cn(
              'studio-card flex flex-col rounded-[22px] border bg-card p-5 transition-colors duration-300',
              isCapturing ? 'border-warning/60' : 'border-border',
            )}
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-foreground">Kondisi bising</h2>
              <Badge variant="warning">SNR 10 dB</Badge>
            </div>
            {noisyText ? (
              <AnimatedCaption
                text={noisyText}
                lang={language}
                showCaret={isCapturing}
                className="mt-3 min-h-[84px] flex-1 font-[var(--font-caption)] text-base leading-relaxed text-foreground"
              />
            ) : (
              <p className="mt-3 min-h-[84px] flex-1 font-[var(--font-caption)] text-base leading-relaxed text-muted-foreground">
                Transkrip akan muncul di sini.
              </p>
            )}
            <p className="mt-3 border-t border-border pt-2.5 font-mono text-xs tabular-nums text-muted-foreground">
              {noisyLiveScore
                ? `WER ${formatPercent(noisyLiveScore.errors, noisyLiveScore.count, 1)} · ${noisyLiveScore.errors} kesalahan kata`
                : 'WER belum tersedia'}
            </p>
          </article>
        </motion.section>

        {/* Reference input & recording playback */}
        <motion.section
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.44, delay: 0.12, ease: [0.22, 1, 0.36, 1] }}
          className="studio-card rounded-[22px] border border-border bg-card p-5"
        >
          <div className="flex flex-col gap-3">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="test-reference" className="text-xs font-medium text-foreground">
                Transkrip acuan kalimat #{currentNumber}
              </label>
              <Textarea
                id="test-reference"
                value={reference}
                disabled={finished}
                onChange={(event) => setReference(event.target.value)}
                placeholder="Ketik kalimat acuan persis seperti yang diucapkan untuk menghitung WER bersih dan bising..."
                rows={2}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <motion.div whileTap={canSave ? { scale: 0.96 } : undefined}>
                <Button disabled={!canSave} onClick={handleSave}>
                  <Save className="h-4 w-4" aria-hidden="true" />
                  Simpan kalimat #{currentNumber}
                </Button>
              </motion.div>

              {audioUrl ? (
                <a
                  href={audioUrl}
                  download={`lingua-kalimat-${currentNumber}.wav`}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-control-border bg-surface-elevated px-3 text-xs font-medium text-foreground no-underline transition-colors hover:bg-muted"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  Unduh WAV kalimat #{currentNumber}
                </a>
              ) : null}
            </div>

            <AnimatePresence>
              {audioUrl ? (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  className="overflow-hidden pt-2"
                >
                  <audio
                    ref={attemptAudioRef}
                    controls
                    src={audioUrl}
                    onPlay={() => {
                      if (sessionRef.current) attemptAudioRef.current?.pause();
                    }}
                    className="w-full"
                  />
                </motion.div>
              ) : null}
            </AnimatePresence>
          </div>
        </motion.section>

        {/* Reference background noise preview */}
        <motion.section
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.44, delay: 0.16, ease: [0.22, 1, 0.36, 1] }}
          className="studio-card rounded-[22px] border border-border bg-card p-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Volume2 className="h-4 w-4 text-signal" aria-hidden="true" />
              <h2 className="text-sm font-semibold text-foreground">
                Contoh audio bising latar (ventilasi SNR 10 dB)
              </h2>
            </div>
            <span className="text-xs text-muted-foreground">
              Dipadukan otomatis di server pada kondisi bising
            </span>
          </div>
          <audio
            ref={bgAudioRef}
            controls
            loop
            src="/api/testing/background"
            onPlay={() => {
              if (sessionRef.current) bgAudioRef.current?.pause();
            }}
            className="mt-3 w-full"
          />
        </motion.section>

        {/* Saved results table & CSV export */}
        <motion.section
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.44, delay: 0.2, ease: [0.22, 1, 0.36, 1] }}
          className="studio-card rounded-[22px] border border-border bg-card p-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-foreground">Hasil pengujian tersimpan</h2>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {aggregateSummary ||
                  'Belum ada kalimat tersimpan. Selesaikan rekaman lalu klik Simpan.'}
              </p>
            </div>
            <Button
              variant="outline"
              size="sm"
              disabled={!records.length}
              onClick={handleExportCsv}
            >
              <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
              Unduh CSV
            </Button>
          </div>

          {records.length ? (
            <div className="mt-4 overflow-x-auto rounded-xl border border-border">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-border bg-surface-elevated text-muted-foreground">
                    <th className="px-3 py-2.5 font-medium">#</th>
                    <th className="px-3 py-2.5 font-medium">Bahasa</th>
                    <th className="px-3 py-2.5 font-medium">Transkrip acuan</th>
                    <th className="px-3 py-2.5 font-medium">WER bersih</th>
                    <th className="px-3 py-2.5 font-medium">WER bising</th>
                  </tr>
                </thead>
                <tbody>
                  {records.map((record, idx) => (
                    <motion.tr
                      key={idx}
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.25 }}
                      className="border-b border-border/70 last:border-b-0 hover:bg-muted/40"
                    >
                      <td className="px-3 py-2.5 font-mono tabular-nums text-muted-foreground">
                        {idx + 1}
                      </td>
                      <td className="px-3 py-2.5 font-medium text-foreground">
                        {LANGUAGE_NAMES[record.language]}
                      </td>
                      <td className="max-w-xs truncate px-3 py-2.5 text-foreground">
                        {record.reference}
                      </td>
                      <td className="px-3 py-2.5 font-mono tabular-nums text-signal">
                        {formatPercent(record.clean.errors, record.clean.count, 1)}
                      </td>
                      <td className="px-3 py-2.5 font-mono tabular-nums text-warning">
                        {formatPercent(record.noisy.errors, record.noisy.count, 1)}
                      </td>
                    </motion.tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="mt-4 flex items-center gap-2 rounded-xl border border-dashed border-border px-4 py-5 text-xs text-muted-foreground">
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Tabel hasil dan ekspor CSV akan aktif setelah kalimat pertama disimpan.</span>
            </div>
          )}
        </motion.section>
      </main>
    </div>
  );
}
