export interface OcrFrameSample {
  timeSec: number;
  base64: string;
  mimeType: 'image/jpeg';
}

export interface OcrSubtitleCue {
  startSec: number;
  endSec: number;
  originalText: string;
  translatedText: string;
}

export interface OcrSubtitleResult {
  detectedLang: string;
  cues: OcrSubtitleCue[];
  summary: string;
  scannedFrames: number;
}

function lumaDiffScore(a: Uint8ClampedArray, b: Uint8ClampedArray): number {
  let diff = 0;
  let count = 0;
  for (let i = 0; i < a.length; i += 16) {
    const la = a[i] * 0.299 + a[i + 1] * 0.587 + a[i + 2] * 0.114;
    const lb = b[i] * 0.299 + b[i + 1] * 0.587 + b[i + 2] * 0.114;
    diff += Math.abs(la - lb);
    count++;
  }
  return count > 0 ? diff / count : 0;
}

/**
 * Extracts cropped subtitle-band JPEG frames locally in the browser.
 * Only sends the small bottom/custom subtitle strip so OCR is razor-sharp & fast.
 */
export async function extractSubtitleFrames(
  file: File,
  opts: {
    yPercent: number;
    heightPercent: number;
    intervalSec: number;
    maxFrames: number;
    startSec?: number;
    endSec?: number;
    onProgress?: (percent: number, message: string) => void;
    signal?: AbortSignal;
  }
): Promise<OcrFrameSample[]> {
  const objectUrl = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.src = objectUrl;
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';

  try {
    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => reject(new Error('VIDEO_LOAD_TIMEOUT')), 8000);
      video.onloadedmetadata = () => {
        window.clearTimeout(timer);
        resolve();
      };
      video.onerror = () => {
        window.clearTimeout(timer);
        reject(new Error('VIDEO_LOAD_ERROR'));
      };
    });

    const totalDur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 1;
    const start = Math.max(0, Math.min(totalDur - 0.2, opts.startSec ?? 0));
    const end = Math.max(start + 0.5, Math.min(totalDur, opts.endSec ?? totalDur));
    const step = Math.max(1, opts.intervalSec);
    const maxFrames = Math.max(3, Math.min(40, opts.maxFrames));

    const timestamps: number[] = [];
    for (let t = start + 0.2; t < end - 0.1; t += step) {
      timestamps.push(Number(t.toFixed(2)));
      if (timestamps.length >= maxFrames) break;
    }
    if (timestamps.length === 0) {
      timestamps.push(Math.min(totalDur * 0.5, Math.max(0.2, start)));
    }

    const vw = video.videoWidth || 1280;
    const vh = video.videoHeight || 720;
    const cropY = Math.max(0, Math.min(vh - 30, Math.round((opts.yPercent / 100) * vh)));
    const cropH = Math.max(30, Math.min(vh - cropY, Math.round((opts.heightPercent / 100) * vh)));

    const outW = Math.min(820, Math.max(420, vw));
    const outH = Math.max(64, Math.round((cropH / Math.max(1, vw)) * outW));

    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('CANVAS_UNAVAILABLE');

    const frames: OcrFrameSample[] = [];
    let prevPixels: Uint8ClampedArray | null = null;

    for (let i = 0; i < timestamps.length; i++) {
      if (opts.signal?.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }
      const t = timestamps[i];
      await new Promise<void>((resolve) => {
        const timer = window.setTimeout(resolve, 2500);
        video.onseeked = () => {
          window.clearTimeout(timer);
          resolve();
        };
        video.currentTime = t;
      });

      ctx.drawImage(video, 0, cropY, vw, cropH, 0, 0, outW, outH);
      const imgData = ctx.getImageData(0, 0, outW, outH).data;
      // Keep frame if first or visually changed enough from previous band
      const diff = prevPixels ? lumaDiffScore(prevPixels, imgData) : 999;
      if (diff >= 3.2 || i === timestamps.length - 1) {
        prevPixels = new Uint8ClampedArray(imgData);
        frames.push({
          timeSec: t,
          base64: canvas.toDataURL('image/jpeg', 0.78),
          mimeType: 'image/jpeg',
        });
      }

      opts.onProgress?.(
        Math.round(((i + 1) / timestamps.length) * 55),
        `စာတန်း frame ဖမ်းယူနေပါသည် (${i + 1}/${timestamps.length})...`
      );
    }

    return frames;
  } finally {
    video.pause();
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(objectUrl);
  }
}

export async function runSubtitleOcr(
  frames: OcrFrameSample[],
  targetLang: 'my' | 'en' | 'th',
  intervalSec: number,
  signal?: AbortSignal,
  glossary?: string
): Promise<OcrSubtitleResult> {
  const res = await fetch('/api/ocr/subtitles', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ frames, targetLang, intervalSec, glossary }),
    signal,
  });
  const data = (await res.json().catch(() => ({}))) as Partial<OcrSubtitleResult> & {
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || 'Subtitle OCR လုပ်ဆောင်၍မရပါ။');
  }
  return {
    detectedLang: data.detectedLang || 'Auto',
    cues: Array.isArray(data.cues) ? data.cues : [],
    summary: data.summary || '',
    scannedFrames: data.scannedFrames || frames.length,
  };
}
