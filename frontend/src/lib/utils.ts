import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function normalizeForMetrics(text: string): string {
  return text
    .normalize('NFC')
    .toLowerCase()
    .replaceAll('’', "'")
    .replace(/[^\p{L}\p{N}']/gu, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

export function editDistance<T>(reference: T[], prediction: T[]): number {
  let row = Array.from({ length: prediction.length + 1 }, (_, i) => i);
  for (let i = 0; i < reference.length; i++) {
    const next = [i + 1];
    for (let j = 0; j < prediction.length; j++) {
      next.push(
        Math.min(
          row[j + 1] + 1,
          next[j] + 1,
          row[j] + Number(reference[i] !== prediction[j]),
        ),
      );
    }
    row = next;
  }
  return row[prediction.length];
}

export function formatPercent(errors: number, count: number, maxFractionDigits = 2): string {
  if (!count) return '0%';
  return (
    ((100 * errors) / count).toLocaleString('id-ID', {
      maximumFractionDigits: maxFractionDigits,
    }) + '%'
  );
}

export function formatClock(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function buildWavBlob16(samples: number[], sampleRate = 16000): Blob {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);
  const writeString = (offset: number, text: string) => {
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

export function buildWavBlobFloat32(samples: Float32Array, sampleRate = 16000): Blob {
  const data = new DataView(new ArrayBuffer(44 + samples.length * 4));
  const write = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) data.setUint8(offset + i, text.charCodeAt(i));
  };
  write(0, 'RIFF');
  data.setUint32(4, 36 + samples.length * 4, true);
  write(8, 'WAVEfmt ');
  data.setUint32(16, 16, true);
  data.setUint16(20, 3, true);
  data.setUint16(22, 1, true);
  data.setUint32(24, sampleRate, true);
  data.setUint32(28, sampleRate * 4, true);
  data.setUint16(32, 4, true);
  data.setUint16(34, 32, true);
  write(36, 'data');
  data.setUint32(40, samples.length * 4, true);
  samples.forEach((v, i) =>
    data.setFloat32(44 + i * 4, Math.max(-1, Math.min(1, v)), true),
  );
  return new Blob([data], { type: 'audio/wav' });
}
