import { ArrayBufferTarget, Muxer } from 'mp4-muxer';
import type { ExportVideoOptions, ExportVideoResult } from './exportVideo';
import { synthesizeSfxWavBlob } from './sfxPack';
import { splitBurmeseKaraokeTokens, wrapBurmeseTwoLines } from './srt';
import type { ExportResolution } from '../types/recap';

export function isWebCodecsSupported(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    typeof (window as unknown as { VideoEncoder?: unknown }).VideoEncoder !== 'undefined' &&
    typeof (window as unknown as { AudioEncoder?: unknown }).AudioEncoder !== 'undefined' &&
    typeof (window as unknown as { VideoFrame?: unknown }).VideoFrame !== 'undefined' &&
    typeof (window as unknown as { AudioData?: unknown }).AudioData !== 'undefined'
  );
}

const HW_PRESETS: Record<ExportResolution, { longEdge: number; videoBps: number; audioBps: number }> = {
  '720p': { longEdge: 1280, videoBps: 4_000_000, audioBps: 128_000 },
  '1080p': { longEdge: 1920, videoBps: 7_500_000, audioBps: 160_000 },
  '2k': { longEdge: 2560, videoBps: 13_000_000, audioBps: 192_000 },
  '4k': { longEdge: 3840, videoBps: 22_000_000, audioBps: 192_000 },
};

function resolveDims(
  srcW: number,
  srcH: number,
  aspect: string,
  resolution: ExportResolution
): { width: number; height: number } {
  const longEdge = (HW_PRESETS[resolution] || HW_PRESETS['720p']).longEdge;
  const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);
  if (aspect === '9:16') return { width: even((longEdge * 9) / 16), height: even(longEdge) };
  if (aspect === '3:4') return { width: even((longEdge * 3) / 4), height: even(longEdge) };
  if (aspect === '16:9') return { width: even(longEdge), height: even((longEdge * 9) / 16) };
  if (aspect === '1:1') return { width: even(longEdge * 0.72), height: even(longEdge * 0.72) };
  const safeW = Math.max(320, srcW || 1280);
  const safeH = Math.max(240, srcH || 720);
  const scale = longEdge / Math.max(safeW, safeH);
  return { width: even(safeW * scale), height: even(safeH * scale) };
}

async function pickVideoCodec(
  width: number,
  height: number,
  bitrate: number,
  fps: number
): Promise<string> {
  const candidates = ['avc1.640028', 'avc1.4d002a', 'avc1.420028', 'avc1.42001f'];
  for (const codec of candidates) {
    try {
      const check = await VideoEncoder.isConfigSupported({
        codec,
        width,
        height,
        bitrate,
        framerate: fps,
        hardwareAcceleration: 'prefer-hardware',
      });
      if (check.supported) return codec;
    } catch {
      // try next profile
    }
  }
  throw new Error('ဒီ Browser/ဖုန်းမှာ Hardware H.264 VideoEncoder မထောက်ပံ့ပါ။ Turbo FFmpeg ကို ပြောင်းသုံးပါ။');
}

async function pickAudioCodec(
  sampleRate: number,
  channels: number,
  bitrate: number
): Promise<{ muxCodec: 'aac' | 'opus'; encoderCodec: string }> {
  try {
    const aacCheck = await AudioEncoder.isConfigSupported({
      codec: 'mp4a.40.2',
      sampleRate,
      numberOfChannels: channels,
      bitrate,
    });
    if (aacCheck.supported) return { muxCodec: 'aac', encoderCodec: 'mp4a.40.2' };
  } catch {
    // try opus fallback
  }
  try {
    const opusCheck = await AudioEncoder.isConfigSupported({
      codec: 'opus',
      sampleRate,
      numberOfChannels: channels,
      bitrate,
    });
    if (opusCheck.supported) return { muxCodec: 'opus', encoderCodec: 'opus' };
  } catch {
    // unsupported
  }
  throw new Error('ဒီ Browser မှာ AudioEncoder မထောက်ပံ့ပါ။ Turbo FFmpeg ကို ပြောင်းသုံးပါ။');
}

async function buildMixedAudioBuffer(
  opts: ExportVideoOptions,
  outDurationSec: number,
  sampleRate: number,
  signal?: AbortSignal
): Promise<AudioBuffer> {
  const totalFrames = Math.max(1, Math.ceil(outDurationSec * sampleRate));
  const offline = new OfflineAudioContext(2, totalFrames, sampleRate);
  const speed = Math.max(0.5, Math.min(2, opts.speed || 1));

  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const decoder = new AudioCtx();

  const tryDecodeUrl = async (url: string): Promise<AudioBuffer | null> => {
    try {
      const res = await fetch(url, { signal });
      if (!res.ok) return null;
      const buf = await res.arrayBuffer();
      return await decoder.decodeAudioData(buf.slice(0));
    } catch {
      return null;
    }
  };

  try {
    // 1. Original video audio
    const origVol =
      Math.max(0, Math.min(100, opts.originalVolume ?? (opts.dubAudioUrl ? 0 : 100))) / 100;
    if (origVol > 0.01) {
      try {
        const arr = await opts.videoFile.arrayBuffer();
        const origBuf = await decoder.decodeAudioData(arr.slice(0));
        const src = offline.createBufferSource();
        src.buffer = origBuf;
        src.playbackRate.value = speed;
        const g = offline.createGain();
        g.gain.value = origVol;
        src.connect(g);
        g.connect(offline.destination);
        src.start(0, Math.max(0, opts.startSec || 0));
      } catch {
        // video might have no audio track or unsupported codec for WebAudio decode
      }
    }

    // 2. Burmese dubbing track (with optional autoFitDub + sample-accurate audioOffsetMs)
    const dubVol = Math.max(0, Math.min(100, opts.dubVolume ?? 100)) / 100;
    const offsetSec = Math.max(-0.5, Math.min(0.5, (opts.audioOffsetMs || 0) / 1000));
    if (opts.dubAudioUrl && dubVol > 0.01) {
      const dubBuf = await tryDecodeUrl(opts.dubAudioUrl);
      if (dubBuf) {
        let rate = speed;
        if (opts.autoFitDub && dubBuf.duration > 1 && outDurationSec > 1) {
          const post = dubBuf.duration / speed;
          const ratio = post / outDurationSec;
          if (Math.abs(ratio - 1) >= 0.03 && ratio >= 0.72 && ratio <= 1.45) {
            rate = speed * Math.max(0.85, Math.min(1.25, ratio));
          }
        }
        const src = offline.createBufferSource();
        src.buffer = dubBuf;
        src.playbackRate.value = rate;
        const g = offline.createGain();
        g.gain.value = dubVol;
        src.connect(g);
        g.connect(offline.destination);
        if (offsetSec >= 0) {
          src.start(offsetSec, 0);
        } else {
          src.start(0, Math.min(dubBuf.duration - 0.05, Math.abs(offsetSec)));
        }
      }
    }

    // 3. Optional local BGM
    const bgmVolBase = Math.max(0, Math.min(100, opts.bgmVolume ?? 20)) / 100;
    if (opts.bgmEnabled && opts.bgmFile && bgmVolBase > 0.01) {
      const bgmUrl = URL.createObjectURL(opts.bgmFile);
      try {
        const bgmBuf = await tryDecodeUrl(bgmUrl);
        if (bgmBuf) {
          const src = offline.createBufferSource();
          src.buffer = bgmBuf;
          src.loop = true;
          const g = offline.createGain();
          g.gain.value = bgmVolBase * 0.5 * (opts.bgmAutoDuck && opts.dubAudioUrl ? 0.3 : 1);
          src.connect(g);
          g.connect(offline.destination);
          src.start(0);
        }
      } finally {
        URL.revokeObjectURL(bgmUrl);
      }
    }

    // 4. Optional Cinema SFX
    if (opts.sfxPreset && opts.sfxPreset !== 'none') {
      const sfxVol = Math.max(0, Math.min(100, opts.sfxVolume ?? 80)) / 100;
      if (sfxVol > 0.01) {
        const sfxBlob = synthesizeSfxWavBlob(opts.sfxPreset);
        const sfxBuf = await decoder.decodeAudioData(await sfxBlob.arrayBuffer());
        const src = offline.createBufferSource();
        src.buffer = sfxBuf;
        const g = offline.createGain();
        g.gain.value = sfxVol;
        src.connect(g);
        g.connect(offline.destination);
        src.start(Math.max(0, Math.min(outDurationSec - 0.1, opts.sfxAtSec ?? 0)));
      }
    }
  } finally {
    await decoder.close().catch(() => undefined);
  }

  return offline.startRendering();
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

/**
 * On-device hardware-accelerated MP4 render via WebCodecs + mp4-muxer.
 * Zero server upload — renders frames and mixes audio directly on the user's device.
 */
export async function exportWithWebCodecsHardware(
  opts: ExportVideoOptions
): Promise<ExportVideoResult> {
  if (!isWebCodecsSupported()) {
    throw new Error('ဒီ Browser မှာ Hardware Render (WebCodecs) မထောက်ပံ့ပါ။ Turbo FFmpeg ကို သုံးပါ။');
  }

  const signal = opts.signal;
  const resolution: ExportResolution = opts.resolution || '720p';
  const preset = HW_PRESETS[resolution] || HW_PRESETS['720p'];
  const fps = 30;
  const speed = Math.max(0.5, Math.min(2, opts.speed || 1));

  opts.onProgress?.(3, 'Hardware Encoder စစ်ဆေးနေပါသည်...');

  const videoUrl = URL.createObjectURL(opts.videoFile);
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.src = videoUrl;

  let logoImg: HTMLImageElement | null = null;
  if (opts.watermark.enabled && opts.watermarkLogoUrl) {
    logoImg = await new Promise<HTMLImageElement | null>((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = opts.watermarkLogoUrl || '';
    });
  }

  try {
    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => reject(new Error('ဗီဒီယို metadata ဖတ်ချိန် ကျော်သွားပါသည်။')), 10000);
      video.onloadedmetadata = () => {
        window.clearTimeout(timer);
        resolve();
      };
      video.onerror = () => {
        window.clearTimeout(timer);
        reject(new Error('ဗီဒီယို ဖွင့်၍မရပါ။'));
      };
    });

    const srcDur = Math.max(0.5, video.duration || opts.endSec || 10);
    const startSec = Math.max(0, Math.min(srcDur - 0.5, opts.startSec || 0));
    const endSec = opts.endSec > startSec + 0.5 ? Math.min(srcDur, opts.endSec) : srcDur;
    const rawSpanSec = Math.max(0.5, endSec - startSec);
    const outDurationSec = rawSpanSec / speed;

    const { width, height } = resolveDims(
      video.videoWidth || 1280,
      video.videoHeight || 720,
      opts.canvasSettings?.aspect || 'original',
      resolution
    );

    const sampleRate = 48000;
    const videoCodec = await pickVideoCodec(width, height, preset.videoBps, fps);
    const audioCodecInfo = await pickAudioCodec(sampleRate, 2, preset.audioBps);

    opts.onProgress?.(8, 'အသံလိုင်းများ စက်ထဲတွင် ပေါင်းစပ်နေပါသည်...');
    const mixedAudio = await buildMixedAudioBuffer(opts, outDurationSec, sampleRate, signal);

    const target = new ArrayBufferTarget();
    const muxer = new Muxer({
      target,
      video: {
        codec: 'avc',
        width,
        height,
        frameRate: fps,
      },
      audio: {
        codec: audioCodecInfo.muxCodec,
        numberOfChannels: 2,
        sampleRate,
      },
      fastStart: 'in-memory',
      firstTimestampBehavior: 'offset',
    });

    let fatalError: Error | null = null;

    const videoEncoder = new VideoEncoder({
      output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
      error: (err) => {
        fatalError = err instanceof Error ? err : new Error(String(err));
      },
    });
    videoEncoder.configure({
      codec: videoCodec,
      width,
      height,
      bitrate: preset.videoBps,
      framerate: fps,
      hardwareAcceleration: 'prefer-hardware',
    });

    const audioEncoder = new AudioEncoder({
      output: (chunk, meta) => muxer.addAudioChunk(chunk, meta),
      error: (err) => {
        fatalError = err instanceof Error ? err : new Error(String(err));
      },
    });
    audioEncoder.configure({
      codec: audioCodecInfo.encoderCodec,
      sampleRate,
      numberOfChannels: 2,
      bitrate: preset.audioBps,
    });

    // Encode mixed stereo audio buffer in clean 1024-sample chunks
    const ch0 = mixedAudio.getChannelData(0);
    const ch1 = mixedAudio.numberOfChannels > 1 ? mixedAudio.getChannelData(1) : ch0;
    const chunkFrames = 1024;
    for (let offset = 0; offset < mixedAudio.length; offset += chunkFrames) {
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      if (fatalError) throw fatalError;
      const len = Math.min(chunkFrames, mixedAudio.length - offset);
      const planar = new Float32Array(len * 2);
      planar.set(ch0.subarray(offset, offset + len), 0);
      planar.set(ch1.subarray(offset, offset + len), len);
      const timestampUs = Math.round((offset / sampleRate) * 1_000_000);
      const audioData = new AudioData({
        format: 'f32-planar',
        sampleRate,
        numberOfFrames: len,
        numberOfChannels: 2,
        timestamp: timestampUs,
        data: planar,
      });
      audioEncoder.encode(audioData);
      audioData.close();
      if (audioEncoder.encodeQueueSize > 32) {
        await audioEncoder.flush();
      }
    }

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas ဖန်တီး၍မရပါ။');

    const totalFrames = Math.max(1, Math.round(outDurationSec * fps));
    const minEdge = Math.min(width, height);
    const fx = opts.copyrightEffect;
    const fxActive = Boolean(fx?.enabled);
    const mirrored = Boolean(opts.canvasSettings?.mirror || (fxActive && fx?.mirror));
    const fit = opts.canvasSettings?.fit || 'fill';
    const userScale = Math.max(0.5, Math.min(1.8, (opts.canvasSettings?.scalePercent || 100) / 100));
    const zoom = fxActive ? Math.max(1, (fx?.zoomPercent || 100) / 100) : 1;

    const filterCss = fxActive
      ? `contrast(${fx?.contrast ?? 104}%) saturate(${fx?.saturate ?? 106}%) brightness(${fx?.brightness ?? 100}%) hue-rotate(${fx?.hueRotate ?? 0}deg)`
      : opts.copyrightProtect
        ? 'contrast(105%) saturate(106%) brightness(101%)'
        : 'none';

    const cues = opts.cues || [];
    const subStyle = opts.subtitleStyle;

    for (let i = 0; i < totalFrames; i++) {
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      if (fatalError) throw fatalError;

      const outTimeSec = i / fps;
      const srcTimeSec = Math.min(endSec, startSec + outTimeSec * speed);

      await new Promise<void>((resolve) => {
        const timer = window.setTimeout(resolve, 600);
        video.onseeked = () => {
          window.clearTimeout(timer);
          resolve();
        };
        try {
          video.currentTime = srcTimeSec;
        } catch {
          window.clearTimeout(timer);
          resolve();
        }
      });

      // Draw background
      ctx.save();
      ctx.filter = 'none';
      if (opts.canvasSettings?.background === 'blur' && fit === 'fit') {
        ctx.filter = 'blur(22px) brightness(0.72)';
        const bgScale = Math.max(width / (video.videoWidth || width), height / (video.videoHeight || height)) * 1.12;
        const bw = (video.videoWidth || width) * bgScale;
        const bh = (video.videoHeight || height) * bgScale;
        ctx.drawImage(video, (width - bw) / 2, (height - bh) / 2, bw, bh);
        ctx.filter = 'none';
      } else {
        ctx.fillStyle = '#08090d';
        ctx.fillRect(0, 0, width, height);
      }

      // Draw foreground video with transforms & color FX
      const vw = video.videoWidth || width;
      const vh = video.videoHeight || height;
      const baseScale =
        fit === 'fit' ? Math.min(width / vw, height / vh) : Math.max(width / vw, height / vh);
      const dw = vw * baseScale * zoom * userScale;
      const dh = vh * baseScale * zoom * userScale;

      ctx.translate(width / 2, height / 2);
      if (mirrored) ctx.scale(-1, 1);
      if (fxActive && fx?.microTiltDeg) {
        ctx.rotate((Math.max(-2.5, Math.min(2.5, fx.microTiltDeg)) * Math.PI) / 180);
      }
      ctx.filter = filterCss;
      ctx.drawImage(video, -dw / 2, -dh / 2, dw, dh);
      ctx.restore();

      // Blur / subtitle cover mask
      if (opts.blurRegion?.enabled) {
        const br = opts.blurRegion;
        const bx = (Math.max(0, Math.min(95, br.x)) / 100) * width;
        const by = (Math.max(0, Math.min(95, br.y)) / 100) * height;
        const bw = (Math.max(4, Math.min(100, br.width)) / 100) * width;
        const bh = (Math.max(4, Math.min(45, br.height)) / 100) * height;
        const op = Math.max(0.25, Math.min(0.95, (br.coverOpacity ?? 72) / 100));
        const style = br.coverStyle || 'feather';
        ctx.save();
        if (style === 'dark-bar') {
          ctx.fillStyle = `rgba(8,9,13,${op})`;
          ctx.fillRect(bx, by, bw, bh);
        } else if (style === 'gradient-bar') {
          const grad = ctx.createLinearGradient(0, by, 0, by + bh);
          grad.addColorStop(0, `rgba(8,9,13,${(op * 0.15).toFixed(2)})`);
          grad.addColorStop(0.25, `rgba(8,9,13,${op.toFixed(2)})`);
          grad.addColorStop(0.75, `rgba(8,9,13,${op.toFixed(2)})`);
          grad.addColorStop(1, `rgba(8,9,13,${(op * 0.15).toFixed(2)})`);
          ctx.fillStyle = grad;
          ctx.fillRect(bx, by, bw, bh);
        } else {
          ctx.beginPath();
          ctx.rect(bx, by, bw, bh);
          ctx.clip();
          ctx.filter = `blur(${Math.max(8, br.intensity || 14)}px)`;
          ctx.drawImage(canvas, 0, 0);
          ctx.filter = 'none';
          ctx.fillStyle = `rgba(0,0,0,${style === 'feather' ? (op * 0.35).toFixed(2) : '0.28'})`;
          ctx.fillRect(bx, by, bw, bh);
        }
        ctx.restore();
      }

      // Watermark / logo
      if (opts.watermark.enabled && (logoImg || opts.watermark.text.trim())) {
        ctx.save();
        ctx.globalAlpha = Math.max(0.2, (opts.watermark.opacity ?? 80) / 100);
        const pad = Math.round(minEdge * 0.035);
        const logoSz = Math.max(36, Math.round(minEdge * 0.095));
        const pos = opts.watermark.position || 'top-right';
        const isLeft = pos === 'top-left' || pos === 'bottom-left';
        const isTop = pos === 'top-left' || pos === 'top-right';
        const tx = isLeft ? pad : width - pad;
        const ty = isTop ? pad : height - pad - logoSz;

        if (logoImg) {
          const lx = isLeft ? tx : tx - logoSz;
          if (opts.watermark.circular !== false) {
            ctx.beginPath();
            ctx.arc(lx + logoSz / 2, ty + logoSz / 2, logoSz / 2, 0, Math.PI * 2);
            ctx.closePath();
            ctx.clip();
          }
          ctx.drawImage(logoImg, lx, ty, logoSz, logoSz);
        } else if (opts.watermark.text.trim()) {
          ctx.font = `700 ${Math.round(minEdge * 0.04)}px "Noto Sans Myanmar", sans-serif`;
          ctx.textAlign = isLeft ? 'left' : 'right';
          ctx.textBaseline = isTop ? 'top' : 'bottom';
          ctx.fillStyle = 'rgba(0,0,0,0.45)';
          ctx.fillText(opts.watermark.text.trim(), tx + 2, (isTop ? pad : height - pad) + 2);
          ctx.fillStyle = '#f4ca6e';
          ctx.fillText(opts.watermark.text.trim(), tx, isTop ? pad : height - pad);
        }
        ctx.restore();
      }

      // Burmese wrapped subtitle rendering (with optional animated karaoke highlight + pop-in)
      if (subStyle.visible !== false && cues.length > 0) {
        const active = cues.find((c) => outTimeSec >= c.startSec && outTimeSec <= c.endSec);
        if (active?.text?.trim()) {
          const wrapped = active.text.includes('\n')
            ? active.text
            : wrapBurmeseTwoLines(active.text, width < height ? 22 : 30);
          const lines = wrapped.split('\n').slice(0, 2);
          const fontSize = Math.max(18, Math.round((subStyle.fontSize || 20) * (minEdge / 460)));
          const lineH = Math.round(fontSize * 1.42);
          const pos = subStyle.position || 'bottom';
          const centerY =
            pos === 'top'
              ? height * 0.14
              : pos === 'middle'
                ? height * 0.5
                : pos === 'custom'
                  ? (height * (subStyle.customYPercent ?? 72)) / 100
                  : height * 0.84;

          ctx.save();
          ctx.font = `${subStyle.bold !== false ? 700 : 500} ${fontSize}px "Noto Sans Myanmar", sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';

          const maxW = Math.max(...lines.map((l) => ctx.measureText(l).width));
          const boxPadX = Math.round(fontSize * 0.6);
          const boxPadY = Math.round(fontSize * 0.3);
          const boxH = lines.length * lineH + boxPadY * 2;
          const boxY = centerY - boxH / 2;

          if (subStyle.bgMode && subStyle.bgMode !== 'none') {
            ctx.fillStyle =
              subStyle.bgMode === 'solid'
                ? 'rgba(0,0,0,0.92)'
                : subStyle.bgMode === 'gold'
                  ? 'rgba(97,59,16,0.72)'
                  : 'rgba(0,0,0,0.58)';
            drawRoundedRect(ctx, width / 2 - maxW / 2 - boxPadX, boxY, maxW + boxPadX * 2, boxH, 10);
            ctx.fill();
          }

          const karaokeOn = Boolean(subStyle.karaoke);
          const karaokePop = subStyle.karaokePop !== false;
          const karaokeColor = subStyle.karaokeColor || '#FFEA00';
          const cueDur = Math.max(0.4, active.endSec - active.startSec);
          const cueProg = Math.max(0, Math.min(1, (outTimeSec - active.startSec) / cueDur));
          const lineTokenSets = lines.map((l) =>
            karaokeOn ? splitBurmeseKaraokeTokens(l) : [l]
          );
          const totalToks = Math.max(
            1,
            lineTokenSets.reduce((sum, arr) => sum + arr.length, 0)
          );
          const activeTokIdx = Math.min(totalToks - 1, Math.floor(cueProg * totalToks));
          let tokCursor = 0;

          lines.forEach((line, li) => {
            const ly = boxY + boxPadY + lineH * li + lineH / 2;
            const tokens = lineTokenSets[li];
            const hasSpaces = /\s+/.test(line.trim());

            if (karaokeOn && tokens.length > 1) {
              const widths = tokens.map((t) => ctx.measureText(hasSpaces ? `${t} ` : t).width);
              const totalLineW = widths.reduce((a, b) => a + b, 0);
              let cursorX = width / 2 - totalLineW / 2;
              ctx.textAlign = 'left';
              tokens.forEach((tok, ti) => {
                const isActive = tokCursor === activeTokIdx;
                const isPast = tokCursor < activeTokIdx;
                const tokW = widths[ti];
                ctx.save();
                if (isActive && karaokePop) {
                  ctx.translate(cursorX + tokW / 2, ly);
                  ctx.scale(1.1, 1.1);
                  ctx.translate(-(cursorX + tokW / 2), -ly);
                }
                if (subStyle.outlineWidth > 0 && subStyle.outlineColor !== 'none') {
                  ctx.lineWidth = Math.max(2, (subStyle.outlineWidth || 2) * (minEdge / 480));
                  ctx.strokeStyle = subStyle.outlineColor || '#000000';
                  ctx.lineJoin = 'round';
                  ctx.strokeText(tok, cursorX, ly);
                }
                if (isActive) {
                  ctx.shadowColor = karaokeColor;
                  ctx.shadowBlur = Math.round(fontSize * 0.45);
                }
                ctx.fillStyle = isActive
                  ? karaokeColor
                  : isPast
                    ? karaokeColor
                    : subStyle.textColor || '#FFFFFF';
                ctx.fillText(tok, cursorX, ly);
                ctx.restore();
                cursorX += tokW;
                tokCursor++;
              });
              ctx.textAlign = 'center';
              return;
            }

            ctx.lineWidth = Math.max(2, (subStyle.outlineWidth || 2) * (minEdge / 480));
            ctx.strokeStyle = subStyle.outlineColor || '#000000';
            ctx.lineJoin = 'round';
            ctx.strokeText(line, width / 2, ly);
            ctx.fillStyle = subStyle.textColor || '#FFFFFF';
            ctx.fillText(line, width / 2, ly);
            tokCursor += tokens.length;
          });
          ctx.restore();
        }
      }

      const timestampUs = Math.round(outTimeSec * 1_000_000);
      const frame = new VideoFrame(canvas, { timestamp: timestampUs, duration: Math.round(1_000_000 / fps) });
      videoEncoder.encode(frame, { keyFrame: i % (fps * 2) === 0 });
      frame.close();

      if (videoEncoder.encodeQueueSize > 8) {
        await new Promise<void>((resolve) => {
          const check = () => {
            if (videoEncoder.encodeQueueSize <= 4 || signal?.aborted) resolve();
            else window.setTimeout(check, 12);
          };
          check();
        });
      }

      if (i % 4 === 0 || i === totalFrames - 1) {
        const pct = Math.min(96, Math.round(14 + ((i + 1) / totalFrames) * 82));
        opts.onProgress?.(pct, `Hardware Render (ဖုန်း/PC) · ${i + 1}/${totalFrames} frames`);
      }
    }

    opts.onProgress?.(97, 'MP4 ဖိုင် အပြီးသတ်နေပါသည်...');
    await videoEncoder.flush();
    await audioEncoder.flush();
    videoEncoder.close();
    audioEncoder.close();
    muxer.finalize();

    const blob = new Blob([target.buffer], { type: 'video/mp4' });
    opts.onProgress?.(100, 'Hardware MP4 Render ပြီးပါပြီ ✓');
    return {
      blob,
      mimeType: 'video/mp4',
      ext: 'mp4',
    };
  } finally {
    video.src = '';
    URL.revokeObjectURL(videoUrl);
  }
}
