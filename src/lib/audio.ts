import type { VideoPart } from '../types/recap';
import { formatDisplayDuration } from './srt';

export const MAX_VIDEO_DURATION_SEC = 180;
export const MAX_TOTAL_DURATION_SEC = 4 * 60 * 60; // 4 hours (14,400 seconds)
export const MAX_DIRECT_UPLOAD_BYTES = 18 * 1024 * 1024;
const MAX_PEAK_DECODE_BYTES = 180 * 1024 * 1024;
const TARGET_SAMPLE_RATE = 16000;

export interface ExtractedPayload {
  mode: 'audio' | 'video';
  base64: string;
  mimeType: string;
  durationSec: number;
  extractedOnDevice: boolean;
  bytes: number;
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function readMediaDuration(file: File): Promise<number> {
  return new Promise((resolve, reject) => {
    const isAudio =
      file.type.startsWith('audio/') ||
      /\.(mp3|wav|m4a|ogg|aac|flac)$/i.test(file.name);
    const el = document.createElement(isAudio ? 'audio' : 'video');
    const url = URL.createObjectURL(file);
    let settled = false;

    const cleanup = () => {
      el.removeAttribute('src');
      el.load();
      URL.revokeObjectURL(url);
    };

    const timer = window.setTimeout(() => {
      if (!settled) {
        settled = true;
        cleanup();
        reject(new Error('DURATION_TIMEOUT'));
      }
    }, 10000);

    el.preload = 'metadata';
    el.onloadedmetadata = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      const duration = el.duration;
      cleanup();
      if (!Number.isFinite(duration) || duration <= 0) {
        reject(new Error('INVALID_DURATION'));
      } else {
        resolve(duration);
      }
    };
    el.onerror = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      cleanup();
      reject(new Error('METADATA_ERROR'));
    };

    el.src = url;
  });
}

function encodeWavFromFloat32(samples: Float32Array, sampleRate: number): ArrayBuffer {
  const numChannels = 1;
  const bytesPerSample = 2;
  const dataSize = samples.length * bytesPerSample;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeString = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeString(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeString(8, 'WAVE');
  writeString(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * numChannels * bytesPerSample, true);
  view.setUint16(32, numChannels * bytesPerSample, true);
  view.setUint16(34, 16, true);
  writeString(36, 'data');
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    offset += 2;
  }

  return buffer;
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const sub = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode(...sub);
  }
  return btoa(binary);
}

export function isSilentSamples(samples: Float32Array): boolean {
  if (samples.length === 0) return true;
  const stride = Math.max(1, Math.floor(samples.length / 20000));
  let sumSq = 0;
  let count = 0;
  for (let i = 0; i < samples.length; i += stride) {
    const v = samples[i];
    sumSq += v * v;
    count++;
  }
  const rms = Math.sqrt(sumSq / Math.max(1, count));
  return rms < 0.0005;
}

async function decodeAndResampleAudioSegment(
  file: File,
  startSec?: number,
  endSec?: number,
  enforceMaxDuration = true
): Promise<{
  wavBuffer: ArrayBuffer;
  durationSec: number;
  silent: boolean;
}> {
  const rawBuffer = await file.arrayBuffer();
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) {
    throw new Error('NO_WEB_AUDIO');
  }

  const audioCtx = new AudioCtx();
  try {
    const decoded = await audioCtx.decodeAudioData(rawBuffer.slice(0));
    const totalDuration = decoded.duration;
    const safeStart = Math.max(0, Math.min(totalDuration - 0.5, startSec ?? 0));
    const safeEnd = Math.max(
      safeStart + 0.5,
      Math.min(totalDuration, endSec ?? totalDuration)
    );
    const segmentDuration = safeEnd - safeStart;

    if (enforceMaxDuration && segmentDuration > MAX_VIDEO_DURATION_SEC + 0.5) {
      throw new Error('VIDEO_TOO_LONG');
    }

    const frameCount = Math.max(1, Math.ceil(segmentDuration * TARGET_SAMPLE_RATE));
    const offline = new OfflineAudioContext(1, frameCount, TARGET_SAMPLE_RATE);
    const source = offline.createBufferSource();
    source.buffer = decoded;
    source.connect(offline.destination);
    source.start(0, safeStart, segmentDuration);
    const rendered = await offline.startRendering();
    const mono = rendered.getChannelData(0);
    const silent = isSilentSamples(mono);
    const wavBuffer = encodeWavFromFloat32(mono, TARGET_SAMPLE_RATE);

    return { wavBuffer, durationSec: segmentDuration, silent };
  } finally {
    await audioCtx.close().catch(() => undefined);
  }
}

export async function prepareMediaPayload(
  file: File,
  knownDurationSec: number,
  range?: { startSec: number; endSec: number }
): Promise<ExtractedPayload> {
  // Primary path: keep video strictly on the device and extract 16kHz mono WAV audio (full or selected part).
  try {
    const { wavBuffer, durationSec, silent } = await decodeAndResampleAudioSegment(
      file,
      range?.startSec,
      range?.endSec,
      true
    );
    if (silent) {
      throw new Error('NO_AUDIO_TRACK');
    }
    const base64 = arrayBufferToBase64(wavBuffer);
    return {
      mode: 'audio',
      base64,
      mimeType: 'audio/wav',
      durationSec: durationSec || knownDurationSec,
      extractedOnDevice: true,
      bytes: wavBuffer.byteLength,
    };
  } catch (err) {
    const code = err instanceof Error ? err.message : '';
    if (code === 'VIDEO_TOO_LONG' || code === 'NO_AUDIO_TRACK') {
      throw err;
    }
    if (range) {
      throw new Error('SEGMENT_EXTRACT_FAILED');
    }
    if (file.size > MAX_DIRECT_UPLOAD_BYTES) {
      throw new Error('AUDIO_EXTRACT_TOO_LARGE');
    }
    const buffer = await file.arrayBuffer();
    const lowerName = file.name.toLowerCase();
    const isAudio =
      file.type.startsWith('audio/') ||
      /\.(mp3|wav|m4a|ogg|aac|flac)$/.test(lowerName);
    const inferredMime = file.type
      ? file.type
      : lowerName.endsWith('.mov')
        ? 'video/quicktime'
        : lowerName.endsWith('.webm')
          ? 'video/webm'
          : lowerName.endsWith('.mkv')
            ? 'video/x-matroska'
            : lowerName.endsWith('.wav')
              ? 'audio/wav'
              : lowerName.endsWith('.m4a')
                ? 'audio/mp4'
                : lowerName.endsWith('.ogg')
                  ? 'audio/ogg'
                  : isAudio
                    ? 'audio/mp3'
                    : 'video/mp4';
    return {
      mode: isAudio ? 'audio' : 'video',
      base64: arrayBufferToBase64(buffer),
      mimeType: inferredMime,
      durationSec: knownDurationSec,
      extractedOnDevice: false,
      bytes: buffer.byteLength,
    };
  }
}

/**
 * Extracts a playable mono WAV audio clip for a single video part directly on-device
 * so users can download any split segment without uploading the full video to a server.
 */
export async function extractPartWavBlob(
  file: File,
  startSec: number,
  endSec: number
): Promise<Blob> {
  const { wavBuffer } = await decodeAndResampleAudioSegment(file, startSec, endSec, false);
  return new Blob([wavBuffer], { type: 'audio/wav' });
}

export function buildSplitParts(durationSec: number, chunkMinutes: number): VideoPart[] {
  if (!Number.isFinite(durationSec) || durationSec <= 0 || chunkMinutes <= 0) {
    return [];
  }
  const cappedDuration = Math.min(durationSec, MAX_TOTAL_DURATION_SEC);
  const chunkSec = chunkMinutes * 60;
  const count = Math.max(1, Math.ceil(cappedDuration / chunkSec));
  const parts: VideoPart[] = [];

  for (let i = 0; i < count; i++) {
    const startSec = i * chunkSec;
    const endSec = Math.min(cappedDuration, (i + 1) * chunkSec);
    if (endSec - startSec < 1 && parts.length > 0) {
      parts[parts.length - 1].endSec = cappedDuration;
      continue;
    }
    parts.push({
      id: `split-${chunkMinutes}m-${i + 1}`,
      index: i + 1,
      label: `အပိုင်း ${i + 1}`,
      startSec: Number(startSec.toFixed(1)),
      endSec: Number(endSec.toFixed(1)),
      kind: 'split',
    });
  }
  return parts;
}

/**
 * Real on-device AI PeakCut clip finder using Web Audio RMS loudness & dynamic burst scoring.
 * Never uploads the full video to a server.
 */
export async function detectPeakClips(
  file: File,
  durationSec: number,
  clipLengthSec = 60,
  maxClips = 5
): Promise<{ clips: VideoPart[]; analyzedAudio: boolean }> {
  const safeClipLen = Math.max(20, Math.min(durationSec, clipLengthSec));

  if (durationSec <= safeClipLen + 10) {
    return {
      clips: [
        {
          id: 'peak-1',
          index: 1,
          label: 'အကောင်းဆုံးအပိုင်း 1',
          startSec: 0,
          endSec: Number(durationSec.toFixed(1)),
          kind: 'peak',
          peakScore: 100,
        },
      ],
      analyzedAudio: false,
    };
  }

  if (file.size <= MAX_PEAK_DECODE_BYTES) {
    try {
      const rawBuffer = await file.arrayBuffer();
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        const ctx = new AudioCtx();
        try {
          const decoded = await ctx.decodeAudioData(rawBuffer.slice(0));
          const channel = decoded.getChannelData(0);
          const sampleRate = decoded.sampleRate;
          const totalSec = decoded.duration;
          const binCount = Math.max(1, Math.floor(totalSec));
          const energyBins = new Float32Array(binCount);

          for (let sec = 0; sec < binCount; sec++) {
            const startSample = sec * sampleRate;
            const endSample = Math.min(channel.length, startSample + sampleRate);
            const stride = Math.max(1, Math.floor((endSample - startSample) / 800));
            let sumSq = 0;
            let n = 0;
            for (let s = startSample; s < endSample; s += stride) {
              const v = channel[s];
              sumSq += v * v;
              n++;
            }
            energyBins[sec] = Math.sqrt(sumSq / Math.max(1, n));
          }

          // Sliding window scoring (loudness + variance for exciting speech/action moments)
          const windowLen = Math.max(15, Math.round(Math.min(safeClipLen, totalSec)));
          const candidates: Array<{ start: number; end: number; score: number }> = [];
          const step = Math.max(5, Math.round(windowLen / 4));

          for (let start = 0; start <= binCount - windowLen; start += step) {
            let sum = 0;
            let peak = 0;
            for (let k = start; k < start + windowLen; k++) {
              const e = energyBins[k];
              sum += e;
              if (e > peak) peak = e;
            }
            const avg = sum / windowLen;
            const score = avg * 0.72 + peak * 0.28;
            candidates.push({
              start,
              end: Math.min(totalSec, start + windowLen),
              score,
            });
          }

          candidates.sort((a, b) => b.score - a.score);
          const picked: Array<{ start: number; end: number; score: number }> = [];
          for (const c of candidates) {
            const overlaps = picked.some(
              (p) => Math.min(p.end, c.end) - Math.max(p.start, c.start) > windowLen * 0.25
            );
            if (!overlaps) {
              picked.push(c);
            }
            if (picked.length >= maxClips) break;
          }

          if (picked.length > 0) {
            const topScore = Math.max(...picked.map((p) => p.score), 0.0001);
            picked.sort((a, b) => a.start - b.start);
            return {
              clips: picked.map((p, idx) => ({
                id: `peak-${idx + 1}`,
                index: idx + 1,
                label: `အကောင်းဆုံးအပိုင်း ${idx + 1} (${formatDisplayDuration(p.start)})`,
                startSec: Number(p.start.toFixed(1)),
                endSec: Number(p.end.toFixed(1)),
                kind: 'peak',
                peakScore: Math.min(99, Math.max(55, Math.round((p.score / topScore) * 98))),
              })),
              analyzedAudio: true,
            };
          }
        } finally {
          await ctx.close().catch(() => undefined);
        }
      }
    } catch {
      // Fallback cleanly to evenly spaced highlights if container audio cannot decode locally
    }
  }

  // Fallback evenly distributed highlights
  const clipCount = Math.min(maxClips, Math.max(2, Math.floor(durationSec / safeClipLen)));
  const span = Math.max(1, durationSec - safeClipLen);
  const fallbackClips: VideoPart[] = [];
  for (let i = 0; i < clipCount; i++) {
    const startSec =
      clipCount === 1 ? 0 : Math.round((span / Math.max(1, clipCount - 1)) * i);
    const endSec = Math.min(durationSec, startSec + safeClipLen);
    fallbackClips.push({
      id: `peak-fb-${i + 1}`,
      index: i + 1,
      label: `အပိုင်း ${i + 1} (${formatDisplayDuration(startSec)})`,
      startSec,
      endSec: Number(endSec.toFixed(1)),
      kind: 'peak',
    });
  }
  return { clips: fallbackClips, analyzedAudio: false };
}

export interface SilenceRemoveResult {
  wavBlob: Blob;
  originalSec: number;
  trimmedSec: number;
  removedSec: number;
  keptSegments: number;
}

/**
 * Pure on-device Web Audio silence remover.
 * Analyses RMS energy windows, keeps active speech with tiny smooth fades & padding,
 * and exports a crisp mono WAV file without uploading audio to any server.
 */
export async function removeSilenceFromAudioBlob(
  inputBlob: Blob,
  thresholdDb = -38,
  minSilenceMs = 400
): Promise<SilenceRemoveResult> {
  const rawBuffer = await inputBlob.arrayBuffer();
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) {
    throw new Error('NO_WEB_AUDIO');
  }

  const ctx = new AudioCtx();
  try {
    const decoded = await ctx.decodeAudioData(rawBuffer.slice(0));
    const sampleRate = decoded.sampleRate;
    const totalSamples = decoded.length;
    const channels = decoded.numberOfChannels;

    // Mix down to mono float32
    const mono = new Float32Array(totalSamples);
    for (let ch = 0; ch < channels; ch++) {
      const data = decoded.getChannelData(ch);
      for (let i = 0; i < totalSamples; i++) {
        mono[i] += data[i] / channels;
      }
    }

    const thresholdAmp = Math.pow(10, Math.max(-60, Math.min(-15, thresholdDb)) / 20);
    const windowSamples = Math.max(256, Math.floor(sampleRate * 0.02)); // 20ms analysis window
    const minSilenceWindows = Math.max(3, Math.round(minSilenceMs / 20));
    const padSamples = Math.floor(sampleRate * 0.06); // 60ms breathing room

    const windowCount = Math.ceil(totalSamples / windowSamples);
    const isActive = new Uint8Array(windowCount);

    for (let w = 0; w < windowCount; w++) {
      const start = w * windowSamples;
      const end = Math.min(totalSamples, start + windowSamples);
      let sumSq = 0;
      for (let i = start; i < end; i++) {
        const v = mono[i];
        sumSq += v * v;
      }
      const rms = Math.sqrt(sumSq / Math.max(1, end - start));
      isActive[w] = rms >= thresholdAmp ? 1 : 0;
    }

    // Bridge short pauses smaller than minSilenceMs so natural speech cadence stays intact
    let runStart = -1;
    for (let w = 0; w < windowCount; w++) {
      if (isActive[w] === 0) {
        if (runStart === -1) runStart = w;
      } else if (runStart !== -1) {
        if (w - runStart < minSilenceWindows) {
          for (let k = runStart; k < w; k++) isActive[k] = 1;
        }
        runStart = -1;
      }
    }

    // Collect sample ranges with padding
    const ranges: Array<{ start: number; end: number }> = [];
    let segStart = -1;
    for (let w = 0; w < windowCount; w++) {
      if (isActive[w] === 1 && segStart === -1) {
        segStart = w * windowSamples;
      } else if (isActive[w] === 0 && segStart !== -1) {
        ranges.push({
          start: Math.max(0, segStart - padSamples),
          end: Math.min(totalSamples, w * windowSamples + padSamples),
        });
        segStart = -1;
      }
    }
    if (segStart !== -1) {
      ranges.push({
        start: Math.max(0, segStart - padSamples),
        end: totalSamples,
      });
    }

    // Merge overlapping padded ranges
    const merged: Array<{ start: number; end: number }> = [];
    for (const r of ranges) {
      const prev = merged[merged.length - 1];
      if (prev && r.start <= prev.end) {
        prev.end = Math.max(prev.end, r.end);
      } else {
        merged.push({ ...r });
      }
    }

    if (merged.length === 0) {
      const fallbackBuf = encodeWavFromFloat32(mono, sampleRate);
      return {
        wavBlob: new Blob([fallbackBuf], { type: 'audio/wav' }),
        originalSec: Number(decoded.duration.toFixed(2)),
        trimmedSec: Number(decoded.duration.toFixed(2)),
        removedSec: 0,
        keptSegments: 1,
      };
    }

    const totalOutSamples = merged.reduce((sum, r) => sum + (r.end - r.start), 0);
    const out = new Float32Array(totalOutSamples);
    const fadeSamples = Math.min(Math.floor(sampleRate * 0.012), 512);
    let cursor = 0;

    for (const r of merged) {
      const len = r.end - r.start;
      for (let i = 0; i < len; i++) {
        let sample = mono[r.start + i];
        if (i < fadeSamples) {
          sample *= i / fadeSamples;
        } else if (i >= len - fadeSamples) {
          sample *= (len - 1 - i) / fadeSamples;
        }
        out[cursor + i] = sample;
      }
      cursor += len;
    }

    const outRate = sampleRate > 24000 ? 24000 : sampleRate;
    let finalSamples = out;
    if (sampleRate > 24000) {
      const ratio = sampleRate / 24000;
      const newLen = Math.max(1, Math.floor(out.length / ratio));
      finalSamples = new Float32Array(newLen);
      for (let i = 0; i < newLen; i++) {
        finalSamples[i] = out[Math.min(out.length - 1, Math.floor(i * ratio))];
      }
    }

    const wavBuffer = encodeWavFromFloat32(finalSamples, outRate);
    const originalSec = Number(decoded.duration.toFixed(2));
    const trimmedSec = Number((finalSamples.length / outRate).toFixed(2));

    return {
      wavBlob: new Blob([wavBuffer], { type: 'audio/wav' }),
      originalSec,
      trimmedSec,
      removedSec: Math.max(0, Number((originalSec - trimmedSec).toFixed(2))),
      keptSegments: merged.length,
    };
  } finally {
    await ctx.close().catch(() => undefined);
  }
}

