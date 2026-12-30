import type {
  BlurRegionConfig,
  CanvasSettings,
  CopyrightEffectConfig,
  EditorClipSegment,
  ExportResolution,
  SfxPresetId,
  SrtCue,
  SubtitleStyleConfig,
  VoiceTonePreset,
  WatermarkConfig,
} from '../types/recap';
import { splitBurmeseKaraokeTokens } from './srt';

export interface AmbientBgmController {
  start: () => void;
  stop: () => void;
  setVolume: (volumePercent: number) => void;
  setDucking: (ducked: boolean) => void;
}

/**
 * Pure Web Audio ambient chord pad loop so users can add copyright-free
 * background music immediately with zero external audio URLs or CORS errors.
 */
export function createAmbientBgmController(
  volumePercent: number,
  targetCtx?: AudioContext,
  destination?: AudioNode
): AmbientBgmController {
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ownsCtx = !targetCtx;
  const ctx = targetCtx || new AudioCtx();
  const masterGain = ctx.createGain();
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 620;

  let baseGain = Math.max(0, Math.min(1, volumePercent / 100)) * 0.16;
  let isDucked = false;
  let running = false;
  let chordTimer: number | null = null;
  let activeOscs: OscillatorNode[] = [];
  let chordIdx = 0;

  // Warm gentle cinematic progression (Am - F - C - G)
  const chords: number[][] = [
    [220.0, 261.63, 329.63],
    [174.61, 220.0, 261.63],
    [130.81, 196.0, 261.63],
    [196.0, 246.94, 293.66],
  ];

  masterGain.gain.value = 0;
  filter.connect(masterGain);
  masterGain.connect(destination || ctx.destination);

  const applyGain = () => {
    const now = ctx.currentTime;
    const target = isDucked ? baseGain * 0.24 : baseGain;
    masterGain.gain.cancelScheduledValues(now);
    masterGain.gain.setTargetAtTime(target, now, 0.22);
  };

  const stopOscs = () => {
    for (const osc of activeOscs) {
      try {
        osc.stop();
        osc.disconnect();
      } catch {
        // already stopped
      }
    }
    activeOscs = [];
  };

  const playChord = () => {
    if (!running) return;
    stopOscs();
    const notes = chords[chordIdx % chords.length];
    chordIdx++;
    const now = ctx.currentTime;
    for (let i = 0; i < notes.length; i++) {
      const osc = ctx.createOscillator();
      const voiceGain = ctx.createGain();
      osc.type = i === 0 ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(notes[i], now);
      voiceGain.gain.setValueAtTime(0.0001, now);
      voiceGain.gain.exponentialRampToValueAtTime(i === 0 ? 0.55 : 0.25, now + 0.8);
      voiceGain.gain.setTargetAtTime(0.001, now + 3.2, 0.45);
      osc.connect(voiceGain);
      voiceGain.connect(filter);
      osc.start(now);
      osc.stop(now + 4.4);
      activeOscs.push(osc);
    }
  };

  return {
    start() {
      if (running) return;
      running = true;
      void ctx.resume().catch(() => undefined);
      applyGain();
      playChord();
      chordTimer = window.setInterval(playChord, 4200);
    },
    stop() {
      running = false;
      if (chordTimer !== null) {
        window.clearInterval(chordTimer);
        chordTimer = null;
      }
      stopOscs();
      masterGain.disconnect();
      filter.disconnect();
      if (ownsCtx) {
        void ctx.close().catch(() => undefined);
      }
    },
    setVolume(nextVol: number) {
      baseGain = Math.max(0, Math.min(1, nextVol / 100)) * 0.16;
      if (running) applyGain();
    },
    setDucking(ducked: boolean) {
      isDucked = ducked;
      if (running) applyGain();
    },
  };
}

export interface ExportLineAudioTrack {
  startSec: number;
  endSec: number;
  audioUrl: string;
}

export interface ExportVideoOptions {
  videoFile: File;
  startSec: number;
  endSec: number;
  dubAudioUrl?: string;
  lineAudios?: ExportLineAudioTrack[];
  cues: SrtCue[];
  subtitleStyle: SubtitleStyleConfig;
  watermark: WatermarkConfig;
  watermarkLogoUrl?: string | null;
  blurRegion?: BlurRegionConfig;
  copyrightEffect?: CopyrightEffectConfig;
  clipSegments?: EditorClipSegment[];
  originalVolume?: number; // 0..100
  dubVolume?: number; // 0..100
  bgmFile?: File | null;
  bgmEnabled?: boolean;
  bgmUseBuiltIn?: boolean;
  bgmVolume?: number;
  bgmAutoDuck?: boolean;
  voiceTone?: VoiceTonePreset;
  sfxPreset?: SfxPresetId;
  sfxAtSec?: number;
  sfxVolume?: number; // 0..100
  /** Fine-tune dub audio alignment in milliseconds (-500ms earlier .. +500ms later). */
  audioOffsetMs?: number;
  /** Gently auto-fit single dub speed (0.85x..1.25x) to match exact video duration. */
  autoFitDub?: boolean;
  copyrightProtect?: boolean;
  canvasSettings?: CanvasSettings;
  resolution?: ExportResolution;
  speed?: number;
  onProgress?: (percent: number, message: string) => void;
  signal?: AbortSignal;
}

export interface ExportVideoResult {
  blob: Blob;
  mimeType: string;
  ext: string;
}

export const EXPORT_QUALITY_PRESETS: Record<
  ExportResolution,
  {
    label: string;
    longEdge: number;
    videoBps: number;
    audioBps: number;
    mbPerMin: number;
  }
> = {
  '720p': { label: '720p HD', longEdge: 1280, videoBps: 4_500_000, audioBps: 192_000, mbPerMin: 35 },
  '1080p': { label: '1080p Full HD', longEdge: 1920, videoBps: 9_000_000, audioBps: 192_000, mbPerMin: 69 },
  '2k': { label: '2K (1440p)', longEdge: 2560, videoBps: 16_000_000, audioBps: 256_000, mbPerMin: 122 },
  '4k': { label: '4K Ultra HD', longEdge: 3840, videoBps: 28_000_000, audioBps: 256_000, mbPerMin: 212 },
};

export function getExportEstimate(durationSec: number, resolution: ExportResolution) {
  const preset = EXPORT_QUALITY_PRESETS[resolution] || EXPORT_QUALITY_PRESETS['1080p'];
  const mins = Math.max(0.05, durationSec / 60);
  return {
    label: preset.label,
    longEdge: preset.longEdge,
    videoMbps: preset.videoBps / 1_000_000,
    audioKbps: preset.audioBps / 1000,
    estMb: Math.max(1, Math.round(mins * preset.mbPerMin)),
  };
}

function resolveExportCanvasSize(
  srcW: number,
  srcH: number,
  aspect?: CanvasSettings['aspect'],
  resolution: ExportResolution = '1080p'
): { width: number; height: number } {
  const longEdge = (EXPORT_QUALITY_PRESETS[resolution] || EXPORT_QUALITY_PRESETS['1080p']).longEdge;
  const shortEdge = Math.round((longEdge * 9) / 16 / 2) * 2;
  if (aspect === '9:16') return { width: shortEdge, height: longEdge };
  if (aspect === '3:4') {
    const w = Math.round((longEdge * 3) / 4 / 2) * 2;
    return { width: w, height: longEdge };
  }
  if (aspect === '16:9') return { width: longEdge, height: shortEdge };
  if (aspect === '1:1') {
    const sq = Math.round((shortEdge * 1.25) / 2) * 2;
    return { width: sq, height: sq };
  }
  const safeW = Math.max(320, srcW || 1280);
  const safeH = Math.max(240, srcH || 720);
  const scale = longEdge / Math.max(safeW, safeH);
  return {
    width: Math.max(320, Math.round((safeW * scale) / 2) * 2),
    height: Math.max(240, Math.round((safeH * scale) / 2) * 2),
  };
}

/** Computes animated watermark coordinates for static, 4-corner bounce, or full-frame wander */
export function computeWatermarkCoords(
  elapsedSec: number,
  canvasW: number,
  canvasH: number,
  boxW: number,
  boxH: number,
  watermark: WatermarkConfig,
  pad: number
): { x: number; y: number } {
  const mode = watermark.motionMode || 'static';
  const maxX = Math.max(pad, canvasW - pad - boxW);
  const maxY = Math.max(pad, canvasH - pad - boxH - Math.round(canvasH * 0.09));

  if (mode === 'bounce-corners') {
    const cornerIdx = Math.floor(elapsedSec / 3.5) % 4;
    if (cornerIdx === 0) return { x: pad, y: pad };
    if (cornerIdx === 1) return { x: maxX, y: pad };
    if (cornerIdx === 2) return { x: maxX, y: maxY };
    return { x: pad, y: maxY };
  }

  if (mode === 'wander') {
    const nx = 0.5 + 0.44 * Math.sin(elapsedSec * 0.45);
    const ny = 0.42 + 0.34 * Math.cos(elapsedSec * 0.31);
    return {
      x: Math.max(pad, Math.min(maxX, pad + (maxX - pad) * nx)),
      y: Math.max(pad, Math.min(maxY, pad + (maxY - pad) * ny)),
    };
  }

  const pos = watermark.position;
  return {
    x: pos.includes('right') ? maxX : pad,
    y: pos.includes('bottom') ? maxY : pad,
  };
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const clean = text.trim();
  if (!clean) return [];
  if (ctx.measureText(clean).width <= maxWidth) return [clean];

  const words = clean.split(/\s+/);
  if (words.length <= 1) {
    // Myanmar often lacks spaces: wrap cleanly by character clusters
    const chars = Array.from(clean);
    const lines: string[] = [];
    let current = '';
    for (const ch of chars) {
      if (ctx.measureText(current + ch).width > maxWidth && current) {
        lines.push(current);
        current = ch;
      } else {
        current += ch;
      }
    }
    if (current) lines.push(current);
    return lines.slice(0, 3);
  }

  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = word;
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);
  return lines.slice(0, 3);
}

function pickSupportedRecorderMime(): { mimeType: string; ext: string } {
  const candidates = [
    { mimeType: 'video/mp4;codecs=avc1.640028,mp4a.40.2', ext: 'mp4' },
    { mimeType: 'video/mp4;codecs=avc1.4D401F,mp4a.40.2', ext: 'mp4' },
    { mimeType: 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', ext: 'mp4' },
    { mimeType: 'video/mp4', ext: 'mp4' },
    { mimeType: 'video/webm;codecs=vp9,opus', ext: 'webm' },
    { mimeType: 'video/webm;codecs=vp8,opus', ext: 'webm' },
    { mimeType: 'video/webm', ext: 'webm' },
  ];
  for (const c of candidates) {
    if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(c.mimeType)) {
      return c;
    }
  }
  return { mimeType: 'video/webm', ext: 'webm' };
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

/**
 * Exports a real downloadable video (.mp4 when supported by browser, else .webm)
 * completely on-device by burning video frames + Canvas transform + colored Myanmar subtitles
 * + channel watermark + mixed Edge TTS voiceover & auto-ducked BGM via MediaRecorder.
 */
export async function exportBurnedVideo(
  opts: ExportVideoOptions
): Promise<ExportVideoResult> {
  if (typeof MediaRecorder === 'undefined') {
    throw new Error('ဤ Browser တွင် ဗီဒီယို Export စနစ် မပံ့ပိုးပါ။ Chrome ဖြင့် အသုံးပြုပေးပါ။');
  }

  const videoUrl = URL.createObjectURL(opts.videoFile);
  const video = document.createElement('video');
  video.src = videoUrl;
  video.playsInline = true;
  video.preload = 'auto';
  video.muted = Boolean(opts.dubAudioUrl); // mute original video track when Burmese dub is active

  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const audioCtx = new AudioCtx();
  const dest = audioCtx.createMediaStreamDestination();

  let dubAudio: HTMLAudioElement | null = null;
  let bgmAudio: HTMLAudioElement | null = null;
  let bgmObjUrl: string | null = null;
  let builtInBgm: AmbientBgmController | null = null;

  try {
    opts.onProgress?.(4, 'ဗီဒီယိုဖိုင် ပြင်ဆင်နေပါသည်...');
    await new Promise<void>((resolve, reject) => {
      const onLoaded = () => {
        video.removeEventListener('loadedmetadata', onLoaded);
        video.removeEventListener('error', onErr);
        resolve();
      };
      const onErr = () => {
        video.removeEventListener('loadedmetadata', onLoaded);
        video.removeEventListener('error', onErr);
        reject(new Error('ဗီဒီယိုဖိုင်ကို ဖတ်၍မရပါ။'));
      };
      video.addEventListener('loadedmetadata', onLoaded);
      video.addEventListener('error', onErr);
    });

    const safeSpeed = Math.max(0.5, Math.min(2, opts.speed || 1));
    video.playbackRate = safeSpeed;

    const resolution: ExportResolution = opts.resolution || '1080p';
    const qualityPreset = EXPORT_QUALITY_PRESETS[resolution] || EXPORT_QUALITY_PRESETS['1080p'];
    const { width, height } = resolveExportCanvasSize(
      video.videoWidth,
      video.videoHeight,
      opts.canvasSettings?.aspect,
      resolution
    );

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) {
      throw new Error('Canvas Export ပြင်ဆင်၍မရပါ။');
    }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    const logoImg =
      opts.watermark.enabled && opts.watermarkLogoUrl
        ? await loadImage(opts.watermarkLogoUrl)
        : null;

    // Seek to segment start
    const startSec = Math.max(0, Math.min(video.duration - 0.5, opts.startSec || 0));
    const endSec = Math.max(startSec + 0.5, Math.min(video.duration, opts.endSec || video.duration));
    const partSpanSec = endSec - startSec;

    await new Promise<void>((resolve) => {
      const onSeeked = () => {
        video.removeEventListener('seeked', onSeeked);
        resolve();
      };
      video.addEventListener('seeked', onSeeked);
      video.currentTime = startSec;
    });

    const hasLineAudios = Boolean(opts.lineAudios && opts.lineAudios.length > 0);
    const hasDub = Boolean(opts.dubAudioUrl) || hasLineAudios;
    const origVol = Math.max(0, Math.min(100, opts.originalVolume ?? (hasDub ? 0 : 100))) / 100;
    const dubVol = Math.max(0, Math.min(100, opts.dubVolume ?? 100)) / 100;

    // Allow original audio element when user raises original volume
    video.muted = origVol <= 0.01;

    await audioCtx.resume().catch(() => undefined);

    if (origVol > 0.01) {
      try {
        const videoSrc = audioCtx.createMediaElementSource(video);
        const origGain = audioCtx.createGain();
        origGain.gain.value = origVol;
        videoSrc.connect(origGain);
        origGain.connect(dest);
      } catch {
        // video may lack audio track
      }
    }

    if (opts.dubAudioUrl) {
      dubAudio = document.createElement('audio');
      dubAudio.src = opts.dubAudioUrl;
      dubAudio.crossOrigin = 'anonymous';
      dubAudio.playbackRate = safeSpeed;
      await new Promise<void>((resolve) => {
        if (!dubAudio) return resolve();
        dubAudio.addEventListener('canplaythrough', () => resolve(), { once: true });
        dubAudio.addEventListener('error', () => resolve(), { once: true });
        window.setTimeout(resolve, 3500);
      });
      const dubSrc = audioCtx.createMediaElementSource(dubAudio);
      const dubGain = audioCtx.createGain();
      dubGain.gain.value = dubVol;
      dubSrc.connect(dubGain);
      dubGain.connect(dest);
    }

    // Pre-decode per-line TTS buffers before recorder starts so start times lock tightly to video.play()
    const decodedLineTracks: Array<{ buffer: AudioBuffer; startOffset: number }> = [];
    const scheduledSources: AudioBufferSourceNode[] = [];
    const lineGain = hasLineAudios ? audioCtx.createGain() : null;
    if (hasLineAudios && opts.lineAudios && lineGain) {
      lineGain.gain.value = dubVol;
      lineGain.connect(dest);
      for (const track of opts.lineAudios.slice(0, 500)) {
        try {
          const resp = await fetch(track.audioUrl);
          if (!resp.ok) continue;
          const arrBuf = await resp.arrayBuffer();
          const decoded = await audioCtx.decodeAudioData(arrBuf);
          decodedLineTracks.push({
            buffer: decoded,
            startOffset: Math.max(0, track.startSec / safeSpeed),
          });
        } catch {
          // skip unreadable clip
        }
      }
    }

    // Connect optional BGM (local file or built-in ambient loop) with Auto Ducking
    let bgmGainNode: GainNode | null = null;
    if (opts.bgmEnabled) {
      const vol = Math.max(0, Math.min(100, opts.bgmVolume ?? 22));
      if (opts.bgmFile) {
        bgmObjUrl = URL.createObjectURL(opts.bgmFile);
        bgmAudio = document.createElement('audio');
        bgmAudio.src = bgmObjUrl;
        bgmAudio.loop = true;
        await new Promise<void>((resolve) => {
          if (!bgmAudio) return resolve();
          bgmAudio.addEventListener('canplaythrough', () => resolve(), { once: true });
          bgmAudio.addEventListener('error', () => resolve(), { once: true });
          window.setTimeout(resolve, 2000);
        });
        bgmGainNode = audioCtx.createGain();
        const duckFactor = opts.bgmAutoDuck && hasDub ? 0.3 : 1;
        bgmGainNode.gain.value = (vol / 100) * 0.55 * duckFactor;
        const bgmSrc = audioCtx.createMediaElementSource(bgmAudio);
        bgmSrc.connect(bgmGainNode);
        bgmGainNode.connect(dest);
      } else if (opts.bgmUseBuiltIn) {
        builtInBgm = createAmbientBgmController(vol, audioCtx, dest);
        builtInBgm.setDucking(Boolean(opts.bgmAutoDuck && hasDub));
      }
    }

    const canvasStream = canvas.captureStream(30);
    const mixedStream = new MediaStream([
      ...canvasStream.getVideoTracks(),
      ...dest.stream.getAudioTracks(),
    ]);

    const { mimeType, ext } = pickSupportedRecorderMime();
    const chunks: Blob[] = [];
    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(mixedStream, {
        mimeType,
        videoBitsPerSecond: qualityPreset.videoBps,
        audioBitsPerSecond: qualityPreset.audioBps,
      });
    } catch {
      recorder = new MediaRecorder(mixedStream, {
        mimeType,
        videoBitsPerSecond: qualityPreset.videoBps,
      });
    }

    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) chunks.push(ev.data);
    };

    const stopPromise = new Promise<void>((resolve) => {
      recorder.onstop = () => resolve();
    });

    recorder.start(250);
    opts.onProgress?.(10, `${resolution.toUpperCase()} Export စတင်နေပါသည်...`);

    await video.play();
    const audioStartAnchor = audioCtx.currentTime;
    if (dubAudio) {
      dubAudio.currentTime = 0;
      dubAudio.playbackRate = safeSpeed;
      await dubAudio.play().catch(() => undefined);
    }
    if (lineGain && decodedLineTracks.length > 0) {
      for (const item of decodedLineTracks) {
        const srcNode = audioCtx.createBufferSource();
        srcNode.buffer = item.buffer;
        srcNode.connect(lineGain);
        srcNode.start(audioStartAnchor + item.startOffset);
        scheduledSources.push(srcNode);
      }
    }
    if (bgmAudio) {
      await bgmAudio.play().catch(() => undefined);
    }
    if (builtInBgm) {
      builtInBgm.start();
    }

    const fit = opts.canvasSettings?.fit || 'fill';
    const scalePct = Math.max(50, Math.min(200, opts.canvasSettings?.scalePercent || 100));
    const fx = opts.copyrightEffect;
    const fxActive = Boolean(fx?.enabled);
    const mirror = Boolean(opts.canvasSettings?.mirror || (fxActive && fx?.mirror));
    const bg = opts.canvasSettings?.background || 'blur';
    const style = opts.subtitleStyle;
    const activeDeletedSegments = (opts.clipSegments || []).filter((s) => s.deleted);

    let lastFreezeStamp = -10;
    let rafId = 0;
    await new Promise<void>((resolve, reject) => {
      const renderFrame = () => {
        if (opts.signal?.aborted) {
          cancelAnimationFrame(rafId);
          for (const s of scheduledSources) {
            try {
              s.stop();
            } catch {
              // ignore
            }
          }
          reject(new Error('Export ကို ပယ်ဖျက်လိုက်ပါသည်။'));
          return;
        }

        const relSec = Math.max(0, video.currentTime - startSec);

        // Keep Burmese dubbing locked tightly to the video timeline (zero A/V drift on long exports)
        if (dubAudio && !dubAudio.ended && Number.isFinite(dubAudio.duration) && dubAudio.duration > 0) {
          const targetDub = Math.min(dubAudio.duration, relSec);
          if (!video.ended && Math.abs(dubAudio.currentTime - targetDub) > 0.14) {
            try {
              dubAudio.currentTime = targetDub;
            } catch {
              // ignore transient seek error
            }
          }
        }

        // Skip deleted segments cleanly during export
        if (activeDeletedSegments.length > 0) {
          const hit = activeDeletedSegments.find(
            (s) => relSec >= s.startSec && relSec < s.endSec - 0.08
          );
          if (hit) {
            video.currentTime = Math.min(endSec, startSec + hit.endSec + 0.05);
            rafId = requestAnimationFrame(renderFrame);
            return;
          }
        }

        const pct = Math.min(97, 10 + Math.round((relSec / Math.max(0.5, partSpanSec)) * 87));
        opts.onProgress?.(pct, `${resolution.toUpperCase()} Export · ${pct}%`);

        // Periodic subtle frame hold jitter for anti-reupload copyright protection
        const skipRedraw =
          fxActive &&
          fx?.freezeJitter &&
          Math.floor(relSec * 2) % 9 === 0 &&
          relSec - lastFreezeStamp < 0.14;
        if (!skipRedraw) {
          lastFreezeStamp = relSec;

          const isDualSplit = opts.canvasSettings?.splitLayout === 'dual-top-bottom';
          if (isDualSplit) {
            const ratio = Math.max(40, Math.min(70, opts.canvasSettings?.splitRatio ?? 54)) / 100;
            const topH = Math.round(height * ratio);
            const botH = height - topH;
            const vw = video.videoWidth || width;
            const vh = video.videoHeight || height;

            // Bottom darkened blurred ambient loop
            ctx.save();
            ctx.beginPath();
            ctx.rect(0, topH, width, botH);
            ctx.clip();
            ctx.filter = 'blur(18px) brightness(0.45) saturate(0.85)';
            const bgScale = Math.max(width / vw, botH / vh);
            const bw = vw * bgScale;
            const bh = vh * bgScale;
            ctx.drawImage(video, (width - bw) / 2, topH + (botH - bh) / 2, bw, bh);
            ctx.restore();

            // Top sharp movie scene
            ctx.save();
            ctx.beginPath();
            ctx.rect(0, 0, width, topH);
            ctx.clip();
            const topScale = Math.max(width / vw, topH / vh) * (scalePct / 100);
            const tw = vw * topScale;
            const th = vh * topScale;
            if (fxActive && fx) {
              ctx.filter = `contrast(${fx.contrast}%) saturate(${fx.saturate}%) brightness(${fx.brightness}%) hue-rotate(${fx.hueRotate}deg)`;
            } else if (opts.copyrightProtect) {
              ctx.filter = 'contrast(1.06) saturate(1.08) brightness(1.02)';
            }
            ctx.translate(width / 2, topH / 2);
            if (mirror) ctx.scale(-1, 1);
            ctx.drawImage(video, -tw / 2, -th / 2, tw, th);
            ctx.restore();

            // Gold accent divider bar
            ctx.fillStyle = 'rgba(230, 179, 72, 0.9)';
            ctx.fillRect(0, Math.max(0, topH - 2), width, 4);

            // Optional Burmese Split Title Card on bottom panel
            const sTitle = (opts.canvasSettings?.splitTitle || '').trim();
            if (sTitle) {
              ctx.save();
              ctx.font = `700 ${Math.max(20, Math.round(Math.min(width, height) * 0.05))}px "Noto Sans Myanmar", sans-serif`;
              ctx.textAlign = 'center';
              ctx.textBaseline = 'middle';
              ctx.fillStyle = 'rgba(0,0,0,0.75)';
              ctx.fillText(sTitle.slice(0, 60), width / 2 + 2, topH + botH / 2 + 2, width - 64);
              ctx.fillStyle = '#F4CA6E';
              ctx.fillText(sTitle.slice(0, 60), width / 2, topH + botH / 2, width - 64);
              ctx.restore();
            }
          } else {
            // 1. Background fill
            if (bg === 'blur') {
              ctx.save();
              ctx.filter = 'blur(18px) brightness(0.65)';
              const bgScale = Math.max(width / (video.videoWidth || 1), height / (video.videoHeight || 1));
              const bw = (video.videoWidth || width) * bgScale;
              const bh = (video.videoHeight || height) * bgScale;
              ctx.drawImage(video, (width - bw) / 2, (height - bh) / 2, bw, bh);
              ctx.restore();
            } else {
              ctx.fillStyle = bg.startsWith('#') ? bg : '#000000';
              ctx.fillRect(0, 0, width, height);
            }

            // 2. Main video frame with Canvas & Copyright filter
            ctx.save();
            const vw = video.videoWidth || width;
            const vh = video.videoHeight || height;
            const fitScale =
              fit === 'fit'
                ? Math.min(width / vw, height / vh)
                : Math.max(width / vw, height / vh);
            const cpZoom = fxActive
              ? (fx?.zoomPercent || 106) / 100
              : opts.copyrightProtect
                ? 1.04
                : 1;
            const drawScale = fitScale * (scalePct / 100) * cpZoom;
            const dw = vw * drawScale;
            const dh = vh * drawScale;

            if (fxActive && fx) {
              ctx.filter = `contrast(${fx.contrast}%) saturate(${fx.saturate}%) brightness(${fx.brightness}%) hue-rotate(${fx.hueRotate}deg)`;
            } else if (opts.copyrightProtect) {
              ctx.filter = 'contrast(1.06) saturate(1.08) brightness(1.02)';
            }
            ctx.translate(width / 2, height / 2);
            if (mirror) ctx.scale(-1, 1);
            ctx.drawImage(video, -dw / 2, -dh / 2, dw, dh);
            ctx.restore();
          }

          // Optional subtle copyright vignette
          if (fxActive && fx?.vignette) {
            const grad = ctx.createRadialGradient(
              width / 2,
              height / 2,
              Math.min(width, height) * 0.34,
              width / 2,
              height / 2,
              Math.max(width, height) * 0.72
            );
            grad.addColorStop(0, 'rgba(0,0,0,0)');
            grad.addColorStop(1, 'rgba(0,0,0,0.42)');
            ctx.fillStyle = grad;
            ctx.fillRect(0, 0, width, height);
          }

          // 2b. Optional Subtitle Cover Mask (blur / feather / gradient-bar / dark-bar)
          if (opts.blurRegion?.enabled) {
            const br = opts.blurRegion;
            const bx = (br.x / 100) * width;
            const by = (br.y / 100) * height;
            const bw = Math.max(24, (br.width / 100) * width);
            const bh = Math.max(18, (br.height / 100) * height);
            const coverStyle = br.coverStyle || 'feather';
            const op = Math.max(0.25, Math.min(0.96, (br.coverOpacity ?? 72) / 100));

            ctx.save();
            ctx.beginPath();
            ctx.roundRect(bx, by, bw, bh, coverStyle === 'dark-bar' ? 8 : 12);
            ctx.clip();

            if (coverStyle === 'dark-bar') {
              ctx.fillStyle = `rgba(8,9,13,${op})`;
              ctx.fillRect(bx, by, bw, bh);
            } else if (coverStyle === 'gradient-bar') {
              ctx.filter = `blur(${Math.max(8, br.intensity)}px)`;
              ctx.drawImage(canvas, 0, 0);
              ctx.filter = 'none';
              const g = ctx.createLinearGradient(0, by, 0, by + bh);
              g.addColorStop(0, `rgba(8,9,13,${(op * 0.2).toFixed(2)})`);
              g.addColorStop(0.22, `rgba(8,9,13,${op.toFixed(2)})`);
              g.addColorStop(0.78, `rgba(8,9,13,${op.toFixed(2)})`);
              g.addColorStop(1, `rgba(8,9,13,${(op * 0.2).toFixed(2)})`);
              ctx.fillStyle = g;
              ctx.fillRect(bx, by, bw, bh);
            } else if (coverStyle === 'feather') {
              ctx.filter = `blur(${Math.max(8, br.intensity + 2)}px)`;
              ctx.drawImage(canvas, 0, 0);
              ctx.filter = 'none';
              const g = ctx.createLinearGradient(0, by, 0, by + bh);
              g.addColorStop(0, 'rgba(0,0,0,0)');
              g.addColorStop(0.25, `rgba(0,0,0,${(op * 0.48).toFixed(2)})`);
              g.addColorStop(0.75, `rgba(0,0,0,${(op * 0.48).toFixed(2)})`);
              g.addColorStop(1, 'rgba(0,0,0,0)');
              ctx.fillStyle = g;
              ctx.fillRect(bx, by, bw, bh);
            } else {
              ctx.filter = `blur(${Math.max(6, br.intensity)}px)`;
              ctx.drawImage(canvas, 0, 0);
              ctx.filter = 'none';
              ctx.fillStyle = 'rgba(0,0,0,0.28)';
              ctx.fillRect(bx, by, bw, bh);
            }
            ctx.restore();
          }

          // 3. Burned-in Watermark (static / 4-corner bounce / full-frame wander)
          if (opts.watermark.enabled && (logoImg || opts.watermark.text.trim())) {
            ctx.save();
            ctx.globalAlpha = Math.max(0.2, Math.min(1, opts.watermark.opacity / 100));
            const pad = Math.round(Math.min(width, height) * 0.035);
            const wmFontPx = Math.max(16, Math.round(Math.min(width, height) * 0.032));
            ctx.font = `700 ${wmFontPx}px "Plus Jakarta Sans", "Noto Sans Myanmar", sans-serif`;

            const wmText = opts.watermark.text.trim();
            const textW = wmText ? ctx.measureText(wmText).width : 0;
            const logoH = logoImg ? Math.round(wmFontPx * (opts.watermark.circular ? 1.8 : 1.45)) : 0;
            const logoW = logoImg
              ? opts.watermark.circular
                ? logoH
                : Math.round((logoImg.width / Math.max(1, logoImg.height)) * logoH)
              : 0;
            const gap = logoImg && wmText ? 8 : 0;
            const totalW = logoW + gap + textW;
            const totalH = Math.max(logoH, wmFontPx + 4);

            const coords = computeWatermarkCoords(
              relSec,
              width,
              height,
              totalW,
              totalH,
              opts.watermark,
              pad
            );
            let x = coords.x;
            const y = coords.y;

            if (wmText || !opts.watermark.circular) {
              ctx.fillStyle = 'rgba(0,0,0,0.44)';
              ctx.beginPath();
              ctx.roundRect(x - 10, y - 6, totalW + 20, totalH + 12, 10);
              ctx.fill();
            }

            if (logoImg) {
              const ly = y + (totalH - logoH) / 2;
              if (opts.watermark.circular) {
                ctx.save();
                ctx.beginPath();
                ctx.arc(x + logoW / 2, ly + logoH / 2, logoW / 2, 0, Math.PI * 2);
                ctx.closePath();
                ctx.clip();
                ctx.drawImage(logoImg, x, ly, logoW, logoH);
                ctx.restore();
                ctx.strokeStyle = 'rgba(245, 197, 66, 0.85)';
                ctx.lineWidth = Math.max(2, Math.round(logoW * 0.05));
                ctx.beginPath();
                ctx.arc(x + logoW / 2, ly + logoH / 2, logoW / 2, 0, Math.PI * 2);
                ctx.stroke();
              } else {
                ctx.drawImage(logoImg, x, ly, logoW, logoH);
              }
              x += logoW + gap;
            }
            if (wmText) {
              ctx.fillStyle = '#F5C542';
              ctx.textBaseline = 'middle';
              ctx.fillText(wmText, x, y + totalH / 2);
            }
            ctx.restore();
          }

          // 4. Burned-in Burmese Subtitles (position + optional Karaoke active-word highlight)
          if (style.visible !== false) {
            const activeCueTime = dubAudio && !dubAudio.paused ? dubAudio.currentTime : relSec;
            const activeCue = opts.cues.find(
              (c) => activeCueTime >= c.startSec && activeCueTime <= c.endSec
            );
            if (activeCue && activeCue.text.trim()) {
              ctx.save();
              const subPx = Math.max(
                20,
                Math.round(style.fontSize * (Math.min(width, height) / 480))
              );
              const family =
                style.fontFamily === 'cinema'
                  ? '"Plus Jakarta Sans", "Noto Sans Myanmar", serif'
                  : '"Noto Sans Myanmar", "Plus Jakarta Sans", sans-serif';
              ctx.font = `${style.bold ? '700' : '500'} ${subPx}px ${family}`;
              ctx.textAlign = 'center';
              ctx.textBaseline = 'middle';
              const widthPct = Math.max(50, Math.min(100, style.widthPercent || 92));
              const maxLineW = width * (widthPct / 100) * 0.94;
              const lines = wrapCanvasText(ctx, activeCue.text, maxLineW);
              const lineHeight = subPx * 1.38;
              const blockH = lines.length * lineHeight;
              const pos = style.position || 'bottom';
              const customY = Math.max(10, Math.min(95, style.customYPercent ?? 72));
              const centerY =
                pos === 'top'
                  ? Math.round(height * 0.12) + blockH / 2
                  : pos === 'middle'
                    ? height / 2
                    : pos === 'custom'
                      ? Math.round((height * customY) / 100)
                      : height - Math.round(height * 0.08) - blockH / 2;

              if (style.bgMode !== 'none') {
                const maxMeasured = Math.max(...lines.map((l) => ctx.measureText(l).width), 40);
                ctx.fillStyle =
                  style.bgMode === 'solid'
                    ? '#000000'
                    : style.bgMode === 'gold'
                      ? 'rgba(61,42,8,0.88)'
                      : 'rgba(0,0,0,0.68)';
                ctx.beginPath();
                ctx.roundRect(
                  (width - maxMeasured) / 2 - 18,
                  centerY - blockH / 2 - 10,
                  maxMeasured + 36,
                  blockH + 20,
                  10
                );
                ctx.fill();
              }

              // Proportional token progress for Burmese-aware karaoke highlight mode
              const cueDur = Math.max(0.5, activeCue.endSec - activeCue.startSec);
              const cueProg = Math.max(0, Math.min(1, (activeCueTime - activeCue.startSec) / cueDur));
              const lineTokenSets = lines.map((l) =>
                style.karaoke ? splitBurmeseKaraokeTokens(l) : [l]
              );
              const totalWords = Math.max(
                1,
                lineTokenSets.reduce((sum, arr) => sum + arr.length, 0)
              );
              const activeGlobalWord = Math.min(
                totalWords - 1,
                Math.floor(cueProg * totalWords)
              );
              const karaokeColor = style.karaokeColor || '#FFEA00';
              const karaokePop = style.karaokePop !== false;
              let globalWordCursor = 0;

              lines.forEach((line, idx) => {
                const ly = centerY - blockH / 2 + lineHeight * (idx + 0.5);
                if (style.karaoke) {
                  const tokens = lineTokenSets[idx];
                  const hasSpaces = /\s+/.test(line.trim());
                  if (tokens.length > 1) {
                    const widths = tokens.map((t) =>
                      ctx.measureText(hasSpaces ? `${t} ` : t).width
                    );
                    const totalLineW = widths.reduce((a, b) => a + b, 0);
                    let cursorX = width / 2 - totalLineW / 2;
                    ctx.textAlign = 'left';
                    tokens.forEach((tok, ti) => {
                      const isActive = globalWordCursor === activeGlobalWord;
                      const isPast = globalWordCursor < activeGlobalWord;
                      const tokW = widths[ti];
                      ctx.save();
                      if (isActive && karaokePop) {
                        ctx.translate(cursorX + tokW / 2, ly);
                        ctx.scale(1.1, 1.1);
                        ctx.translate(-(cursorX + tokW / 2), -ly);
                      }
                      if (style.outlineWidth > 0 && style.outlineColor !== 'none') {
                        ctx.lineWidth = Math.max(2, style.outlineWidth * 2.2);
                        ctx.strokeStyle = style.outlineColor;
                        ctx.lineJoin = 'round';
                        ctx.strokeText(tok, cursorX, ly);
                      }
                      if (isActive) {
                        ctx.shadowColor = karaokeColor;
                        ctx.shadowBlur = Math.round(subPx * 0.45);
                      }
                      ctx.fillStyle = isActive || isPast ? karaokeColor : style.textColor || '#FFFFFF';
                      ctx.fillText(tok, cursorX, ly);
                      ctx.restore();
                      cursorX += tokW;
                      globalWordCursor++;
                    });
                    ctx.textAlign = 'center';
                    return;
                  }
                }
                if (style.outlineWidth > 0 && style.outlineColor !== 'none') {
                  ctx.lineWidth = Math.max(2, style.outlineWidth * 2.2);
                  ctx.strokeStyle = style.outlineColor;
                  ctx.lineJoin = 'round';
                  ctx.strokeText(line, width / 2, ly);
                }
                ctx.fillStyle = style.textColor || '#F5C542';
                ctx.fillText(line, width / 2, ly);
                globalWordCursor += lineTokenSets[idx].length;
              });
              ctx.restore();
            }
          }
        }

        // Stop condition: wait until video reaches end AND any slightly longer dubbing finishes cleanly
        const videoDone = video.currentTime >= endSec - 0.02 || video.ended;
        const dubStillSpeaking = Boolean(
          dubAudio && !dubAudio.paused && !dubAudio.ended && dubAudio.duration > 0 && dubAudio.currentTime < dubAudio.duration - 0.08
        );
        if (videoDone && !dubStillSpeaking) {
          cancelAnimationFrame(rafId);
          resolve();
          return;
        }
        rafId = requestAnimationFrame(renderFrame);
      };
      rafId = requestAnimationFrame(renderFrame);
    });

    video.pause();
    dubAudio?.pause();
    bgmAudio?.pause();
    builtInBgm?.stop();
    for (const s of scheduledSources) {
      try {
        s.stop();
      } catch {
        // ignore
      }
    }
    if (recorder.state !== 'inactive') {
      try {
        recorder.requestData();
      } catch {
        // ignore if unsupported mid-flush
      }
      await new Promise((r) => window.setTimeout(r, 120));
      recorder.stop();
    }
    await stopPromise;

    opts.onProgress?.(100, 'Export ပြီးပါပြီ။');
    const blob = new Blob(chunks, { type: mimeType });
    return { blob, mimeType, ext };
  } finally {
    builtInBgm?.stop();
    if (bgmAudio) {
      bgmAudio.pause();
      bgmAudio.removeAttribute('src');
    }
    if (bgmObjUrl) URL.revokeObjectURL(bgmObjUrl);
    if (dubAudio) {
      dubAudio.pause();
      dubAudio.removeAttribute('src');
    }
    video.pause();
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(videoUrl);
    await audioCtx.close().catch(() => undefined);
  }
}
