import { mixLineAudiosToWavBlob } from './audioMix';
import type { ExportVideoOptions, ExportVideoResult } from './exportVideo';
import { synthesizeSfxWavBlob } from './sfxPack';

const CHUNK_BYTES = 4 * 1024 * 1024; // 4 MB chunks stay safely under proxy limits

function extFromName(name: string, fallback: string): string {
  const m = (name || '').toLowerCase().match(/(\.[a-z0-9]{2,5})$/);
  return m ? m[1] : fallback;
}

function extFromMime(mime: string, fallback: string): string {
  const clean = (mime || '').toLowerCase();
  if (clean.includes('png')) return '.png';
  if (clean.includes('jpeg') || clean.includes('jpg')) return '.jpg';
  if (clean.includes('webp')) return '.webp';
  if (clean.includes('wav')) return '.wav';
  if (clean.includes('mpeg') || clean.includes('mp3')) return '.mp3';
  if (clean.includes('mp4') || clean.includes('m4a')) return '.m4a';
  if (clean.includes('ogg')) return '.ogg';
  if (clean.includes('webm')) return '.webm';
  return fallback;
}

async function uploadBlobInChunks(
  jobId: string,
  kind: string,
  blob: Blob,
  signal: AbortSignal | undefined,
  onChunkProgress?: (ratio: number) => void
): Promise<void> {
  const total = blob.size;
  let offset = 0;
  let idx = 0;
  while (offset < total) {
    if (signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    const end = Math.min(total, offset + CHUNK_BYTES);
    const slice = blob.slice(offset, end);
    const res = await fetch(`/api/export/chunk/${jobId}/${kind}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/octet-stream',
        'x-append': idx === 0 ? '0' : '1',
      },
      body: slice,
      signal,
    });
    if (!res.ok) {
      const errJson = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(errJson.error || 'ဖိုင် ပေးပို့၍မရပါ။');
    }
    offset = end;
    idx++;
    onChunkProgress?.(offset / Math.max(1, total));
  }
}

export interface FastExportProgressMeta {
  percent: number;
  message: string;
  speedText?: string;
  etaSec?: number | null;
}

function formatEta(etaSec: number | null | undefined): string {
  if (!etaSec || !Number.isFinite(etaSec) || etaSec <= 0) return '';
  if (etaSec < 60) return ` · ကျန် ~${Math.round(etaSec)}s`;
  const m = Math.floor(etaSec / 60);
  const s = Math.round(etaSec % 60);
  return ` · ကျန် ~${m}m ${s}s`;
}

async function pollJobUntilDone(
  jobId: string,
  labelPrefix: string,
  signal: AbortSignal | undefined,
  emit: (meta: FastExportProgressMeta) => void
): Promise<void> {
  while (true) {
    if (signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    await new Promise((r) => window.setTimeout(r, 600));

    const stRes = await fetch(`/api/export/status/${jobId}`, { signal });
    if (!stRes.ok) {
      throw new Error('Export အခြေအနေ စစ်ဆေး၍မရပါ။');
    }
    const st = (await stRes.json()) as {
      state: string;
      percent: number;
      speedText?: string;
      etaSec?: number | null;
      error?: string;
    };

    if (st.state === 'error') {
      throw new Error(st.error || 'FFmpeg Export မအောင်မြင်ပါ။');
    }
    if (st.state === 'cancelled') {
      throw new DOMException('Aborted', 'AbortError');
    }
    if (st.state === 'done') {
      return;
    }

    const mappedPct = Math.min(96, Math.round(28 + (st.percent / 100) * 68));
    const spdLabel = st.speedText ? ` · ${st.speedText} Fast` : '';
    emit({
      percent: mappedPct,
      speedText: st.speedText,
      etaSec: st.etaSec,
      message: `${labelPrefix}${spdLabel} · ${st.percent}%${formatEta(st.etaSec)}`,
    });
  }
}

/**
 * Exports crisp H.264 MP4 faster than real-time using server-side multi-threaded FFmpeg:
 * - Fast downscaled blur background
 * - Full Audio/Visual Copyright Shield (pitch, EQ, sidechain duck, grain, tilt, border, dynamic zoom, metadata strip)
 * - Burmese-safe Noto Sans Myanmar subtitles + optional Karaoke highlight
 * - Animated text & PNG/JPG/WebP logo watermarks
 * - Edited clip segments (`keepSegments`) & multi-track `lineAudios` (mixed offline to WAV)
 */
export async function exportWithTurboFfmpeg(
  opts: ExportVideoOptions,
  onMeta?: (meta: FastExportProgressMeta) => void
): Promise<ExportVideoResult> {
  const signal = opts.signal;
  const emit = (meta: FastExportProgressMeta) => {
    opts.onProgress?.(meta.percent, meta.message);
    onMeta?.(meta);
  };

  emit({ percent: 2, message: 'Turbo FFmpeg ပြင်ဆင်နေပါသည်...' });

  const initRes = await fetch('/api/export/init', { method: 'POST', signal });
  if (!initRes.ok) {
    const json = (await initRes.json().catch(() => ({}))) as { error?: string };
    throw new Error(json.error || 'Turbo FFmpeg စတင်၍မရပါ။');
  }
  const { jobId } = (await initRes.json()) as { jobId: string };

  const cancelJob = () => {
    void fetch(`/api/export/cancel/${jobId}`, { method: 'POST' }).catch(() => undefined);
  };

  if (signal) {
    signal.addEventListener('abort', cancelJob, { once: true });
  }

  try {
    // 1. Chunk-upload source video
    await uploadBlobInChunks(jobId, 'video', opts.videoFile, signal, (ratio) => {
      const pct = Math.round(3 + ratio * 18);
      emit({
        percent: pct,
        message: `ဗီဒီယို Upload လုပ်နေပါသည်... ${Math.round(ratio * 100)}%`,
      });
    });

    // 2. Upload single Burmese dub OR mix multi-track lineAudios offline into one WAV
    let dubExt = '.mp3';
    if (opts.dubAudioUrl) {
      const dubRes = await fetch(opts.dubAudioUrl, { signal });
      if (dubRes.ok) {
        const dubBlob = await dubRes.blob();
        dubExt = extFromMime(dubBlob.type, '.mp3');
        if (dubBlob.size > 0) {
          await uploadBlobInChunks(jobId, 'dub', dubBlob, signal);
        }
      }
    } else if (opts.lineAudios && opts.lineAudios.length > 0) {
      emit({ percent: 22, message: 'AI အသံလိုင်းများ စုစည်းပေါင်းစပ်နေပါသည်...' });
      const mixedWav = await mixLineAudiosToWavBlob(
        opts.lineAudios,
        Math.max(1, opts.endSec - opts.startSec),
        signal
      );
      if (mixedWav && mixedWav.size > 0) {
        dubExt = '.wav';
        await uploadBlobInChunks(jobId, 'dub', mixedWav, signal);
      }
    }

    // 3. Upload optional local BGM audio
    let bgmExt = '.mp3';
    if (opts.bgmEnabled && opts.bgmFile) {
      bgmExt = extFromName(opts.bgmFile.name, '.mp3');
      await uploadBlobInChunks(jobId, 'bgm', opts.bgmFile, signal);
    }

    // 4. Upload optional image watermark logo
    let logoExt = '.png';
    if (opts.watermark.enabled && opts.watermarkLogoUrl) {
      const logoRes = await fetch(opts.watermarkLogoUrl, { signal });
      if (logoRes.ok) {
        const logoBlob = await logoRes.blob();
        if (logoBlob.size > 0) {
          logoExt = extFromMime(logoBlob.type, '.png');
          await uploadBlobInChunks(jobId, 'logo', logoBlob, signal);
        }
      }
    }

    // 5. Synthesize & upload optional royalty-free cinema SFX WAV
    let sfxExt = '.wav';
    const hasSfx = Boolean(opts.sfxPreset && opts.sfxPreset !== 'none');
    if (hasSfx && opts.sfxPreset && opts.sfxPreset !== 'none') {
      emit({ percent: 25, message: 'Cinema SFX ပြင်ဆင်နေပါသည်...' });
      const sfxBlob = await synthesizeSfxWavBlob(opts.sfxPreset);
      if (sfxBlob.size > 0) {
        sfxExt = '.wav';
        await uploadBlobInChunks(jobId, 'sfx', sfxBlob, signal);
      }
    }

    emit({ percent: 27, message: 'FFmpeg Encode စတင်နေပါသည်...' });

    const keepSegments =
      opts.clipSegments && opts.clipSegments.some((s) => s.deleted)
        ? opts.clipSegments
            .filter((s) => !s.deleted && s.endSec - s.startSec >= 0.25)
            .map((s) => ({ startSec: s.startSec, endSec: s.endSec }))
        : undefined;

    const startRes = await fetch(`/api/export/start/${jobId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal,
      body: JSON.stringify({
        videoExt: extFromName(opts.videoFile.name, '.mp4'),
        dubExt,
        bgmExt,
        logoExt,
        sfxExt,
        startSec: opts.startSec,
        endSec: opts.endSec,
        keepSegments,
        resolution: opts.resolution || '1080p',
        aspect: opts.canvasSettings?.aspect || 'original',
        fit: opts.canvasSettings?.fit || 'fill',
        scalePercent: opts.canvasSettings?.scalePercent || 100,
        background: opts.canvasSettings?.background || 'blur',
        mirror: Boolean(opts.canvasSettings?.mirror),
        splitLayout: opts.canvasSettings?.splitLayout || 'none',
        splitTitle: opts.canvasSettings?.splitTitle || '',
        splitRatio: opts.canvasSettings?.splitRatio ?? 54,
        speed: opts.speed || 1,
        originalVolume: opts.originalVolume,
        dubVolume: opts.dubVolume,
        voiceTone: opts.voiceTone || 'natural',
        sfxAtSec: opts.sfxAtSec ?? 0,
        sfxVolume: opts.sfxVolume ?? 80,
        audioOffsetMs: opts.audioOffsetMs ?? 0,
        autoFitDub: Boolean(opts.autoFitDub),
        isMultiLineDub: Boolean(!opts.dubAudioUrl && opts.lineAudios && opts.lineAudios.length > 0),
        bgmEnabled: Boolean(opts.bgmEnabled && opts.bgmFile),
        bgmVolume: opts.bgmVolume ?? 20,
        bgmAutoDuck: Boolean(opts.bgmAutoDuck),
        copyrightProtect: Boolean(opts.copyrightProtect),
        copyrightEffect: opts.copyrightEffect,
        blurRegion: opts.blurRegion,
        subtitleStyle: opts.subtitleStyle,
        watermark: {
          enabled: opts.watermark.enabled,
          text: opts.watermark.text,
          position: opts.watermark.position,
          opacity: opts.watermark.opacity,
          motionMode: opts.watermark.motionMode || 'static',
        },
        cues: (opts.cues || []).map((c) => ({
          startSec: c.startSec,
          endSec: c.endSec,
          text: c.text,
        })),
      }),
    });

    if (!startRes.ok) {
      const json = (await startRes.json().catch(() => ({}))) as { error?: string };
      throw new Error(json.error || 'FFmpeg Export စတင်၍မရပါ။');
    }

    const resLabel = `${(opts.resolution || '1080p').toUpperCase()} FFmpeg`;
    await pollJobUntilDone(jobId, resLabel, signal, emit);

    emit({ percent: 97, message: 'MP4 ဖိုင် ဒေါင်းလုဒ်ဆွဲပြင်ဆင်နေပါသည်...' });

    const dlRes = await fetch(`/api/export/download/${jobId}`, { signal });
    if (!dlRes.ok) {
      throw new Error('Export MP4 ဖိုင်ကို ရယူ၍မရပါ။');
    }
    const blob = await dlRes.blob();
    emit({ percent: 100, message: 'Turbo MP4 Export ပြီးပါပြီ ✓' });
    return {
      blob,
      mimeType: 'video/mp4',
      ext: 'mp4',
    };
  } catch (err) {
    cancelJob();
    throw err;
  } finally {
    if (signal) {
      signal.removeEventListener('abort', cancelJob);
    }
  }
}

/**
 * Losslessly concatenates 2..30 exported MP4 parts in seconds via FFmpeg `-c copy`.
 */
export async function mergeExportedPartsWithFfmpeg(
  files: File[],
  onMeta?: (meta: FastExportProgressMeta) => void,
  signal?: AbortSignal
): Promise<ExportVideoResult> {
  if (files.length < 2) {
    throw new Error('ပြန်ဆက်ရန် MP4 အပိုင်း အနည်းဆုံး ၂ ဖိုင် ရွေးပေးပါ။');
  }

  const emit = (meta: FastExportProgressMeta) => onMeta?.(meta);
  emit({ percent: 2, message: 'Merge ပြင်ဆင်နေပါသည်...' });

  const initRes = await fetch('/api/export/init', { method: 'POST', signal });
  if (!initRes.ok) {
    const json = (await initRes.json().catch(() => ({}))) as { error?: string };
    throw new Error(json.error || 'Merge စတင်၍မရပါ။');
  }
  const { jobId } = (await initRes.json()) as { jobId: string };

  const cancelJob = () => {
    void fetch(`/api/export/cancel/${jobId}`, { method: 'POST' }).catch(() => undefined);
  };
  if (signal) {
    signal.addEventListener('abort', cancelJob, { once: true });
  }

  try {
    for (let i = 0; i < files.length; i++) {
      await uploadBlobInChunks(jobId, `part_${i}`, files[i], signal, (ratio) => {
        const base = (i + ratio) / files.length;
        emit({
          percent: Math.round(4 + base * 56),
          message: `အပိုင်း ${i + 1}/${files.length} Upload လုပ်နေပါသည်...`,
        });
      });
    }

    emit({ percent: 62, message: 'FFmpeg (-c copy) ဖြင့် အပိုင်းများ ပြန်ဆက်နေပါသည်...' });

    const startRes = await fetch(`/api/export/merge/start/${jobId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal,
      body: JSON.stringify({ partCount: files.length }),
    });
    if (!startRes.ok) {
      const json = (await startRes.json().catch(() => ({}))) as { error?: string };
      throw new Error(json.error || 'Merge စတင်၍မရပါ။');
    }

    await pollJobUntilDone(jobId, 'Auto-Merge MP4', signal, emit);

    emit({ percent: 97, message: 'MP4 အပြည့်ဖိုင် ဒေါင်းလုဒ်ဆွဲပြင်ဆင်နေပါသည်...' });
    const dlRes = await fetch(`/api/export/download/${jobId}`, { signal });
    if (!dlRes.ok) {
      throw new Error('Merge MP4 ဖိုင်ကို ရယူ၍မရပါ။');
    }
    const blob = await dlRes.blob();
    emit({ percent: 100, message: `အပိုင်း ${files.length} ပိုင်း ပြန်ဆက်ပြီးပါပြီ ✓` });
    return { blob, mimeType: 'video/mp4', ext: 'mp4' };
  } catch (err) {
    cancelJob();
    throw err;
  } finally {
    if (signal) {
      signal.removeEventListener('abort', cancelJob);
    }
  }
}
