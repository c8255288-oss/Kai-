import { spawn, spawnSync } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import type { Express, Request, Response } from 'express';

const EXPORT_ROOT = path.join(os.tmpdir(), 'mini-recap-exports');
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PART_KIND_RE = /^part_(\d{1,2})$/;
const MAX_UPLOAD_BYTES = 2_500 * 1024 * 1024; // 2.5 GB safety cap per job
const MAX_MERGE_PARTS = 30;
const JOB_TTL_MS = 45 * 60 * 1000;

export type ExportResolution = '720p' | '1080p' | '2k' | '4k';

interface ExportPreset {
  longEdge: number;
  videoBps: number;
  audioBps: number;
}

const PRESETS: Record<ExportResolution, ExportPreset> = {
  '720p': { longEdge: 1280, videoBps: 4_500_000, audioBps: 192_000 },
  '1080p': { longEdge: 1920, videoBps: 9_000_000, audioBps: 192_000 },
  '2k': { longEdge: 2560, videoBps: 16_000_000, audioBps: 256_000 },
  '4k': { longEdge: 3840, videoBps: 28_000_000, audioBps: 256_000 },
};

interface SubtitleCueInput {
  startSec: number;
  endSec: number;
  text: string;
}

interface KeepSegmentInput {
  startSec: number;
  endSec: number;
}

interface StartJobBody {
  videoExt?: string;
  dubExt?: string;
  bgmExt?: string;
  logoExt?: string;
  sfxExt?: string;
  startSec?: number;
  endSec?: number;
  keepSegments?: KeepSegmentInput[];
  resolution?: ExportResolution;
  aspect?: 'original' | '9:16' | '3:4' | '16:9' | '1:1';
  fit?: 'fit' | 'fill';
  scalePercent?: number;
  background?: string;
  mirror?: boolean;
  splitLayout?: 'none' | 'dual-top-bottom';
  splitTitle?: string;
  splitRatio?: number;
  speed?: number;
  originalVolume?: number;
  dubVolume?: number;
  voiceTone?: 'natural' | 'cinema-deep' | 'warm-radio' | 'crisp-studio';
  sfxAtSec?: number;
  sfxVolume?: number;
  audioOffsetMs?: number;
  autoFitDub?: boolean;
  isMultiLineDub?: boolean;
  bgmEnabled?: boolean;
  bgmVolume?: number;
  bgmAutoDuck?: boolean;
  copyrightProtect?: boolean;
  copyrightEffect?: {
    enabled?: boolean;
    zoomPercent?: number;
    contrast?: number;
    saturate?: number;
    brightness?: number;
    hueRotate?: number;
    mirror?: boolean;
    vignette?: boolean;
    audioPitchShift?: number;
    audioEqShield?: boolean;
    autoDuckOriginal?: boolean;
    filmGrain?: number;
    microTiltDeg?: number;
    cinemaBorder?: boolean;
    dynamicZoom?: boolean;
    stripMetadata?: boolean;
    ambientLayer?: boolean;
    ambientLevel?: number;
    microDrift?: boolean;
  };
  blurRegion?: {
    enabled?: boolean;
    x?: number;
    y?: number;
    width?: number;
    height?: number;
    intensity?: number;
    coverStyle?: 'blur' | 'feather' | 'gradient-bar' | 'dark-bar';
    coverOpacity?: number;
  };
  subtitleStyle?: {
    visible?: boolean;
    textColor?: string;
    outlineColor?: string;
    outlineWidth?: number;
    bgMode?: 'none' | 'semi' | 'solid' | 'gold';
    fontSize?: number;
    bold?: boolean;
    position?: 'top' | 'middle' | 'bottom' | 'custom';
    customYPercent?: number;
    karaoke?: boolean;
    karaokeColor?: string;
    karaokePop?: boolean;
  };
  watermark?: {
    enabled?: boolean;
    text?: string;
    position?: 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';
    opacity?: number;
    motionMode?: 'static' | 'bounce-corners' | 'wander';
  };
  cues?: SubtitleCueInput[];
}

interface ExportJob {
  id: string;
  dir: string;
  createdAt: number;
  state: 'uploading' | 'processing' | 'done' | 'error' | 'cancelled';
  percent: number;
  speedText: string;
  etaSec: number | null;
  error: string;
  fileSizes: Record<string, number>;
  totalBytes: number;
  outputPath: string;
  outSizeBytes: number;
  proc: ChildProcess | null;
  cleanupTimer: NodeJS.Timeout | null;
}

const jobs = new Map<string, ExportJob>();

let cachedFfmpegReady: boolean | null = null;
let cachedHasFfprobe: boolean | null = null;

export function isFfmpegReady(): boolean {
  if (cachedFfmpegReady !== null) return cachedFfmpegReady;
  try {
    const res = spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' });
    cachedFfmpegReady = res.status === 0;
  } catch {
    cachedFfmpegReady = false;
  }
  return cachedFfmpegReady;
}

function hasFfprobe(): boolean {
  if (cachedHasFfprobe !== null) return cachedHasFfprobe;
  try {
    const res = spawnSync('ffprobe', ['-version'], { stdio: 'ignore' });
    cachedHasFfprobe = res.status === 0;
  } catch {
    cachedHasFfprobe = false;
  }
  return cachedHasFfprobe;
}

function ensureRoot(): void {
  if (!fs.existsSync(EXPORT_ROOT)) {
    fs.mkdirSync(EXPORT_ROOT, { recursive: true });
  }
}

function safeRm(dir: string): void {
  try {
    if (dir && dir.startsWith(EXPORT_ROOT) && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  } catch {
    // ignore cleanup error
  }
}

function deleteJob(jobId: string): void {
  const job = jobs.get(jobId);
  if (!job) return;
  if (job.cleanupTimer) {
    clearTimeout(job.cleanupTimer);
    job.cleanupTimer = null;
  }
  if (job.proc && !job.proc.killed) {
    try {
      job.proc.kill('SIGKILL');
    } catch {
      // ignore
    }
  }
  safeRm(job.dir);
  jobs.delete(jobId);
}

function cleanupOldJobs(): void {
  const now = Date.now();
  for (const [id, job] of jobs.entries()) {
    if (now - job.createdAt > JOB_TTL_MS) {
      deleteJob(id);
    }
  }
}

// Clear any stale temp directories left from previous restarts
try {
  ensureRoot();
  for (const name of fs.readdirSync(EXPORT_ROOT)) {
    safeRm(path.join(EXPORT_ROOT, name));
  }
} catch {
  // ignore
}

setInterval(cleanupOldJobs, 10 * 60 * 1000).unref();

function safeExt(raw: string | undefined, allowed: string[], fallback: string): string {
  const clean = (raw || '').toLowerCase().replace(/[^a-z0-9.]/g, '');
  const withDot = clean.startsWith('.') ? clean : `.${clean}`;
  return allowed.includes(withDot) ? withDot : fallback;
}

function hexToAssColor(hex: string | undefined, alphaHex = '00'): string {
  const clean = (hex || '#FFFFFF').replace('#', '').trim();
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return `&H${alphaHex}FFFFFF`;
  const r = clean.slice(0, 2).toUpperCase();
  const g = clean.slice(2, 4).toUpperCase();
  const b = clean.slice(4, 6).toUpperCase();
  return `&H${alphaHex}${b}${g}${r}`;
}

function formatAssTime(sec: number): string {
  const safe = Math.max(0, Number.isFinite(sec) ? sec : 0);
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = Math.floor(safe % 60);
  const cs = Math.floor((safe - Math.floor(safe)) * 100);
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

function escapeAssText(text: string): string {
  return text
    .replace(/\\/g, '\\\\')
    .replace(/\{/g, '\\{')
    .replace(/\}/g, '\\}')
    .replace(/\r?\n/g, '\\N');
}

function escapeFilterPath(p: string): string {
  return p.replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "\\'");
}

function wrapBurmeseTwoLines(raw: string, maxCharsPerLine = 26): string {
  const clean = raw.replace(/\r?\n/g, ' ').replace(/\s+/g, ' ').trim();
  if (!clean || clean.length <= maxCharsPerLine) return clean;

  const mid = Math.floor(clean.length / 2);
  let bestIdx = -1;
  let bestDist = Infinity;

  const isSafeBreak = (idx: number): boolean => {
    if (idx <= 0 || idx >= clean.length) return false;
    const ch = clean.charCodeAt(idx);
    const prev = clean.charCodeAt(idx - 1);
    if (ch >= 0x102b && ch <= 0x103e) return false;
    if (prev === 0x1039) return false;
    return true;
  };

  for (let i = Math.max(6, mid - 12); i <= Math.min(clean.length - 6, mid + 12); i++) {
    const prev = clean[i - 1];
    if (prev === ' ' || prev === '၊' || prev === '။') {
      const dist = Math.abs(i - mid);
      if (dist < bestDist && isSafeBreak(i)) {
        bestDist = dist;
        bestIdx = i;
      }
    }
  }

  if (bestIdx === -1) {
    let idx = mid;
    while (idx < clean.length - 2 && !isSafeBreak(idx)) idx++;
    bestIdx = isSafeBreak(idx) ? idx : mid;
  }

  const line1 = clean.slice(0, bestIdx).trim();
  const line2 = clean.slice(bestIdx).trim();
  return line2 ? `${line1}\n${line2}` : line1;
}

function splitBurmeseKaraokeTokensServer(raw: string): string[] {
  const clean = raw.replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  const spaceWords = clean.split(' ').filter(Boolean);
  if (spaceWords.length >= 2) return spaceWords;

  const clusters: string[] = [];
  let buf = '';
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    const code = clean.charCodeAt(i);
    const prevCode = i > 0 ? clean.charCodeAt(i - 1) : 0;
    const isCombining =
      (code >= 0x102b && code <= 0x103e) ||
      code === 0x103a ||
      code === 0x1037 ||
      code === 0x1036 ||
      code === 0x1039 ||
      prevCode === 0x1039;

    if (!isCombining && buf.length > 0) {
      if (code >= 0x1000 && code <= 0x1021 && i + 1 < clean.length && clean.charCodeAt(i + 1) === 0x103a) {
        buf += ch;
        continue;
      }
      clusters.push(buf);
      buf = ch;
    } else {
      buf += ch;
    }
  }
  if (buf) clusters.push(buf);
  if (clusters.length <= 3) return clusters;

  const groupSize = clusters.length > 16 ? 3 : 2;
  const beats: string[] = [];
  for (let i = 0; i < clusters.length; i += groupSize) {
    beats.push(clusters.slice(i, i + groupSize).join(''));
  }
  return beats.length > 0 ? beats : [clean];
}

function buildAssSubtitles(
  width: number,
  height: number,
  cues: SubtitleCueInput[],
  style: StartJobBody['subtitleStyle'],
  watermark: StartJobBody['watermark'],
  totalDurationSec: number,
  skipTextWatermark: boolean,
  splitCard?: { title: string; ratio: number }
): string {
  const minEdge = Math.min(width, height);
  const fontSize = Math.max(20, Math.round((style?.fontSize || 20) * (minEdge / 460)));
  const bold = style?.bold === false ? 0 : -1;
  const karaokeOn = Boolean(style?.karaoke);
  const primary = karaokeOn
    ? hexToAssColor(style?.karaokeColor || '#FFEA00', '00')
    : hexToAssColor(style?.textColor || '#FFFFFF', '00');
  const secondary = karaokeOn
    ? hexToAssColor(style?.textColor || '#FFFFFF', '00')
    : '&H000000FF';
  const outlineOff = style?.outlineColor === 'none' || (style?.outlineWidth ?? 2) <= 0;
  const outlineCol =
    style?.bgMode === 'gold'
      ? hexToAssColor('#3D2A08', '20')
      : style?.bgMode === 'solid'
        ? hexToAssColor('#000000', '00')
        : style?.bgMode === 'semi'
          ? hexToAssColor('#000000', '55')
          : hexToAssColor(style?.outlineColor || '#000000', '00');
  const borderStyle = style?.bgMode === 'none' ? 1 : 3;
  const outlineWidth =
    borderStyle === 3
      ? Math.max(6, Math.round(fontSize * 0.28))
      : outlineOff
        ? 0
        : Math.max(2, Math.round((style?.outlineWidth || 2) * 1.4));
  const shadow = borderStyle === 3 ? 0 : 1;

  const pos = style?.position || 'bottom';
  const alignment = pos === 'top' ? 8 : pos === 'middle' ? 5 : 2;
  const marginV =
    pos === 'top'
      ? Math.round(height * 0.08)
      : pos === 'middle'
        ? 0
        : Math.round(height * 0.07);
  const customY = Math.max(10, Math.min(92, style?.customYPercent ?? 75));

  const wmSize = Math.max(16, Math.round(minEdge * 0.032));
  const wmAlpha = Math.max(
    0,
    Math.min(220, Math.round((1 - Math.max(0.2, Math.min(1, (watermark?.opacity ?? 80) / 100))) * 255))
  )
    .toString(16)
    .toUpperCase()
    .padStart(2, '0');
  const wmPos = watermark?.position || 'top-right';
  const wmAlign =
    wmPos === 'top-left' ? 7 : wmPos === 'top-right' ? 9 : wmPos === 'bottom-left' ? 1 : 3;

  const lines: string[] = [
    '[Script Info]',
    'ScriptType: v4.00+',
    `PlayResX: ${width}`,
    `PlayResY: ${height}`,
    'ScaledBorderAndShadow: yes',
    'WrapStyle: 0',
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    `Style: Main,Noto Sans Myanmar,${fontSize},${primary},${secondary},${outlineCol},&H64000000,${bold},0,0,0,100,100,0,0,${borderStyle},${outlineWidth},${shadow},${alignment},40,40,${marginV},1`,
    `Style: Watermark,Noto Sans Myanmar,${wmSize},${hexToAssColor('#F5C542', wmAlpha)},&H000000FF,&H80000000,&H80000000,-1,0,0,0,100,100,0,0,1,2,0,${wmAlign},28,28,28,1`,
    `Style: SplitTitle,Noto Sans Myanmar,${Math.max(26, Math.round(minEdge * 0.052))},${hexToAssColor('#F4CA6E', '00')},&H000000FF,&H00000000,&H90000000,-1,0,0,0,100,100,0,0,1,3,2,5,48,48,20,1`,
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ];

  if (splitCard && splitCard.title.trim()) {
    const centerY = Math.round(height * ((splitCard.ratio + 100) / 200));
    lines.push(
      `Dialogue: 2,0:00:00.00,${formatAssTime(Math.max(1, totalDurationSec))},SplitTitle,,0,0,0,,{\\an5\\pos(${Math.round(width / 2)},${centerY})}${escapeAssText(splitCard.title.trim().slice(0, 80))}`
    );
  }

  if (style?.visible !== false) {
    for (const cue of cues) {
      const text = (cue.text || '').trim();
      if (!text) continue;
      const st = Math.max(0, Number(cue.startSec) || 0);
      const en = Math.max(st + 0.2, Number(cue.endSec) || st + 2);
      const prefix =
        pos === 'custom'
          ? `{\\an5\\pos(${Math.round(width / 2)},${Math.round((height * customY) / 100)})}`
          : '';

      if (karaokeOn) {
        const hasSpaces = /\s+/.test(text);
        const tokens = splitBurmeseKaraokeTokensServer(text);
        if (tokens.length > 1) {
          const totalCs = Math.max(10, Math.round((en - st) * 100));
          const perCs = Math.max(5, Math.floor(totalCs / tokens.length));
          const remCs = Math.max(0, totalCs - perCs * tokens.length);
          const kText = tokens
            .map((tok, idx) => {
              const cs = perCs + (idx === tokens.length - 1 ? remCs : 0);
              return `{\\kf${cs}}${escapeAssText(tok)}`;
            })
            .join(hasSpaces ? ' ' : '');
          const popTag =
            style?.karaokePop !== false ? '{\\fscx92\\fscy92\\t(0,130,\\fscx100\\fscy100)}' : '';
          lines.push(
            `Dialogue: 0,${formatAssTime(st)},${formatAssTime(en)},Main,,0,0,0,,${prefix}${popTag}${kText}`
          );
          continue;
        }
      }

      const wrappedText = text.includes('\n') ? text : wrapBurmeseTwoLines(text, width < height ? 22 : 30);
      lines.push(
        `Dialogue: 0,${formatAssTime(st)},${formatAssTime(en)},Main,,0,0,0,,${prefix}${escapeAssText(wrappedText)}`
      );
    }
  }

  // Burmese-safe text watermark supporting static / bounce-corners / wander animations
  if (!skipTextWatermark && watermark?.enabled && watermark.text?.trim()) {
    const safeWmText = escapeAssText(watermark.text.trim().slice(0, 60));
    const dur = Math.max(1, totalDurationSec);
    const motion = watermark.motionMode || 'static';
    const padX = Math.max(24, Math.round(width * 0.04));
    const padY = Math.max(24, Math.round(height * 0.04));

    if (motion === 'bounce-corners') {
      const step = 3.5;
      const corners = [
        { an: 7, x: padX, y: padY },
        { an: 9, x: width - padX, y: padY },
        { an: 3, x: width - padX, y: height - padY },
        { an: 1, x: padX, y: height - padY },
      ];
      let cur = 0;
      let idx = 0;
      while (cur < dur) {
        const end = Math.min(dur, cur + step);
        const c = corners[idx % corners.length];
        lines.push(
          `Dialogue: 1,${formatAssTime(cur)},${formatAssTime(end)},Watermark,,0,0,0,,{\\an${c.an}\\pos(${c.x},${c.y})}${safeWmText}`
        );
        cur = end;
        idx++;
      }
    } else if (motion === 'wander') {
      const step = 5.0;
      const pts = [
        [Math.round(width * 0.2), Math.round(height * 0.14)],
        [Math.round(width * 0.8), Math.round(height * 0.22)],
        [Math.round(width * 0.72), Math.round(height * 0.78)],
        [Math.round(width * 0.22), Math.round(height * 0.68)],
      ];
      let cur = 0;
      let idx = 0;
      while (cur < dur) {
        const end = Math.min(dur, cur + step);
        const a = pts[idx % pts.length];
        const b = pts[(idx + 1) % pts.length];
        lines.push(
          `Dialogue: 1,${formatAssTime(cur)},${formatAssTime(end)},Watermark,,0,0,0,,{\\an5\\move(${a[0]},${a[1]},${b[0]},${b[1]})}${safeWmText}`
        );
        cur = end;
        idx++;
      }
    } else {
      lines.push(
        `Dialogue: 1,0:00:00.00,${formatAssTime(dur)},Watermark,,0,0,0,,${safeWmText}`
      );
    }
  }

  return `${lines.join('\n')}\n`;
}

interface MediaProbe {
  width: number;
  height: number;
  durationSec: number;
  hasAudio: boolean;
  fps: number;
}

function parseFps(raw?: string): number {
  if (!raw || !raw.includes('/')) {
    const n = Number(raw);
    return Number.isFinite(n) && n > 0 && n <= 240 ? n : 30;
  }
  const [a, b] = raw.split('/').map(Number);
  if (!Number.isFinite(a) || !Number.isFinite(b) || b <= 0) return 30;
  const val = a / b;
  return val > 0 && val <= 240 ? val : 30;
}

function probeMedia(filePath: string): Promise<MediaProbe> {
  return new Promise((resolve) => {
    if (!hasFfprobe()) {
      resolve({ width: 1280, height: 720, durationSec: 0, hasAudio: true, fps: 30 });
      return;
    }
    const args = [
      '-v',
      'error',
      '-show_entries',
      'stream=codec_type,width,height,r_frame_rate:format=duration',
      '-of',
      'json',
      filePath,
    ];
    const p = spawn('ffprobe', args, { shell: false });
    let out = '';
    p.stdout.on('data', (chunk) => {
      out += chunk.toString();
    });
    p.on('close', () => {
      try {
        const parsed = JSON.parse(out) as {
          streams?: Array<{
            codec_type?: string;
            width?: number;
            height?: number;
            r_frame_rate?: string;
          }>;
          format?: { duration?: string };
        };
        const vStream = (parsed.streams || []).find((s) => s.codec_type === 'video');
        const hasAudio = (parsed.streams || []).some((s) => s.codec_type === 'audio');
        const dur = Number(parsed.format?.duration || 0);
        resolve({
          width: vStream?.width || 1280,
          height: vStream?.height || 720,
          durationSec: Number.isFinite(dur) ? dur : 0,
          hasAudio,
          fps: parseFps(vStream?.r_frame_rate),
        });
      } catch {
        resolve({ width: 1280, height: 720, durationSec: 0, hasAudio: true, fps: 30 });
      }
    });
    p.on('error', () => {
      resolve({ width: 1280, height: 720, durationSec: 0, hasAudio: true, fps: 30 });
    });
  });
}

function resolveCanvasDims(
  srcW: number,
  srcH: number,
  aspect: StartJobBody['aspect'],
  resolution: ExportResolution
): { width: number; height: number } {
  const longEdge = (PRESETS[resolution] || PRESETS['1080p']).longEdge;
  const shortEdge = Math.round((longEdge * 9) / 16 / 2) * 2;
  if (aspect === '9:16') return { width: shortEdge, height: longEdge };
  if (aspect === '3:4') return { width: Math.round((longEdge * 3) / 4 / 2) * 2, height: longEdge };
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

function buildAtempoChain(speed: number): string {
  const safe = Math.max(0.5, Math.min(2, speed || 1));
  if (Math.abs(safe - 1) < 0.01) return '';
  return `atempo=${safe.toFixed(3)}`;
}

function buildPitchShiftChain(semitones: number): string {
  const safe = Math.max(-6, Math.min(6, Number(semitones) || 0));
  if (Math.abs(safe) < 0.25) return '';
  const ratio = Math.pow(2, safe / 12);
  const inv = 1 / ratio;
  // asetrate shifts pitch; inverse atempo preserves exact duration & A/V sync
  return `aresample=48000,asetrate=${Math.round(48000 * ratio)},aresample=48000,atempo=${inv.toFixed(5)}`;
}

function parseClockToSec(raw: string): number {
  const match = raw.match(/(\d+):(\d{2}):(\d{2}(?:\.\d+)?)/);
  if (!match) return 0;
  return Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]);
}

function buildVoiceToneChain(tone?: StartJobBody['voiceTone']): string {
  if (tone === 'cinema-deep') {
    // Deeper movie-trailer narrator tone with exact duration preserved via inverse atempo
    return 'aresample=48000,asetrate=45120,aresample=48000,atempo=1.06383,equalizer=f=130:t=q:w=1.2:g=4,equalizer=f=3200:t=q:w=1.4:g=2.5,acompressor=threshold=-18dB:ratio=3:attack=10:release=160';
  }
  if (tone === 'warm-radio') {
    return 'highpass=f=70,equalizer=f=180:t=q:w=1.1:g=3.5,equalizer=f=3600:t=q:w=1.5:g=-1.5,acompressor=threshold=-16dB:ratio=3.5:attack=12:release=180';
  }
  if (tone === 'crisp-studio') {
    return 'highpass=f=85,equalizer=f=240:t=q:w=1.4:g=-1.5,equalizer=f=4200:t=q:w=1.2:g=3.5,treble=g=2,acompressor=threshold=-18dB:ratio=3:attack=8:release=140';
  }
  return '';
}

function isAllowedUploadKind(kind: string): boolean {
  if (kind === 'video' || kind === 'dub' || kind === 'bgm' || kind === 'logo' || kind === 'sfx') return true;
  const m = kind.match(PART_KIND_RE);
  if (m) {
    const idx = Number(m[1]);
    return idx >= 0 && idx < MAX_MERGE_PARTS;
  }
  return false;
}

export function registerFfmpegExportRoutes(app: Express): void {
  const rawParser = express.raw({ type: 'application/octet-stream', limit: '12mb' });

  app.post('/api/export/init', (_req: Request, res: Response) => {
    if (!isFfmpegReady()) {
      res.status(503).json({ error: 'ဆာဗာတွင် FFmpeg မတွေ့ပါ။ Browser Export ကို အသုံးပြုပေးပါ။' });
      return;
    }
    ensureRoot();
    const id = crypto.randomUUID();
    const dir = path.join(EXPORT_ROOT, id);
    fs.mkdirSync(dir, { recursive: true });
    jobs.set(id, {
      id,
      dir,
      createdAt: Date.now(),
      state: 'uploading',
      percent: 0,
      speedText: '',
      etaSec: null,
      error: '',
      fileSizes: {},
      totalBytes: 0,
      outputPath: path.join(dir, 'output.mp4'),
      outSizeBytes: 0,
      proc: null,
      cleanupTimer: null,
    });
    res.json({ jobId: id });
  });

  app.post('/api/export/chunk/:jobId/:kind', rawParser, (req: Request, res: Response) => {
    const { jobId, kind } = req.params;
    if (!UUID_RE.test(jobId) || !isAllowedUploadKind(kind)) {
      res.status(400).json({ error: 'Invalid upload request.' });
      return;
    }
    const job = jobs.get(jobId);
    if (!job || job.state !== 'uploading') {
      res.status(404).json({ error: 'Export job not found.' });
      return;
    }
    const buf = req.body;
    if (!Buffer.isBuffer(buf) || buf.length === 0) {
      res.status(400).json({ error: 'Empty chunk.' });
      return;
    }

    const prevKindSize = job.fileSizes[kind] || 0;
    const shouldAppend = req.headers['x-append'] === '1';
    const nextTotal = job.totalBytes - (shouldAppend ? 0 : prevKindSize) + buf.length;
    if (nextTotal > MAX_UPLOAD_BYTES) {
      deleteJob(jobId);
      res.status(413).json({ error: 'ဖိုင်အရွယ်အစား အလွန်ကြီးလွန်းပါသည်။ (အများဆုံး 2.5 GB)' });
      return;
    }

    const filePath = path.join(job.dir, `input_${kind}.bin`);
    if (shouldAppend) {
      fs.appendFileSync(filePath, buf);
      job.fileSizes[kind] = prevKindSize + buf.length;
    } else {
      fs.writeFileSync(filePath, buf);
      job.fileSizes[kind] = buf.length;
    }
    job.totalBytes = nextTotal;
    res.json({ ok: true, received: job.fileSizes[kind] });
  });

  app.post('/api/export/start/:jobId', async (req: Request, res: Response) => {
    const { jobId } = req.params;
    if (!UUID_RE.test(jobId)) {
      res.status(400).json({ error: 'Invalid jobId.' });
      return;
    }
    const job = jobs.get(jobId);
    if (!job || job.state !== 'uploading') {
      res.status(404).json({ error: 'Export job not ready.' });
      return;
    }
    const videoBin = path.join(job.dir, 'input_video.bin');
    if (!fs.existsSync(videoBin) || (job.fileSizes.video || 0) <= 0) {
      res.status(400).json({ error: 'ဗီဒီယိုဖိုင် မရောက်ရှိသေးပါ။' });
      return;
    }

    const body = (req.body ?? {}) as StartJobBody;
    const resolution: ExportResolution =
      body.resolution === '720p' ||
      body.resolution === '1080p' ||
      body.resolution === '2k' ||
      body.resolution === '4k'
        ? body.resolution
        : '1080p';
    const preset = PRESETS[resolution];

    // Rename raw files with clean safe extensions for FFmpeg demuxing
    const videoPath = path.join(
      job.dir,
      `source${safeExt(body.videoExt, ['.mp4', '.mov', '.webm', '.mkv', '.m4v', '.avi'], '.mp4')}`
    );
    fs.renameSync(videoBin, videoPath);

    let dubPath = '';
    const dubBin = path.join(job.dir, 'input_dub.bin');
    if (fs.existsSync(dubBin) && (job.fileSizes.dub || 0) > 0) {
      dubPath = path.join(
        job.dir,
        `dub${safeExt(body.dubExt, ['.mp3', '.wav', '.m4a', '.ogg', '.webm'], '.mp3')}`
      );
      fs.renameSync(dubBin, dubPath);
    }

    let bgmPath = '';
    const bgmBin = path.join(job.dir, 'input_bgm.bin');
    if (body.bgmEnabled && fs.existsSync(bgmBin) && (job.fileSizes.bgm || 0) > 0) {
      bgmPath = path.join(
        job.dir,
        `bgm${safeExt(body.bgmExt, ['.mp3', '.wav', '.m4a', '.ogg', '.aac'], '.mp3')}`
      );
      fs.renameSync(bgmBin, bgmPath);
    }

    let logoPath = '';
    const logoBin = path.join(job.dir, 'input_logo.bin');
    if (body.watermark?.enabled && fs.existsSync(logoBin) && (job.fileSizes.logo || 0) > 0) {
      logoPath = path.join(
        job.dir,
        `logo${safeExt(body.logoExt, ['.png', '.jpg', '.jpeg', '.webp'], '.png')}`
      );
      fs.renameSync(logoBin, logoPath);
    }

    let sfxPath = '';
    const sfxBin = path.join(job.dir, 'input_sfx.bin');
    if (fs.existsSync(sfxBin) && (job.fileSizes.sfx || 0) > 0) {
      sfxPath = path.join(
        job.dir,
        `sfx${safeExt(body.sfxExt, ['.wav', '.mp3', '.ogg', '.m4a'], '.wav')}`
      );
      fs.renameSync(sfxBin, sfxPath);
    }

    job.state = 'processing';
    job.percent = 2;
    res.json({ ok: true, jobId });

    try {
      const probe = await probeMedia(videoPath);
      const startSec = Math.max(
        0,
        Math.min(Math.max(0, (probe.durationSec || 86400) - 0.5), Number(body.startSec) || 0)
      );
      const rawEnd = Number(body.endSec) || probe.durationSec || 60;
      const endSec =
        probe.durationSec > 0
          ? Math.max(startSec + 0.5, Math.min(probe.durationSec, rawEnd))
          : Math.max(startSec + 0.5, rawEnd);
      const rawSpanSec = Math.max(0.5, endSec - startSec);

      // Clean optional keepSegments (relative to startSec)
      const validSegs: KeepSegmentInput[] = Array.isArray(body.keepSegments)
        ? body.keepSegments
            .map((s) => ({
              startSec: Math.max(0, Math.min(rawSpanSec, Number(s.startSec) || 0)),
              endSec: Math.max(0, Math.min(rawSpanSec, Number(s.endSec) || 0)),
            }))
            .filter((s) => s.endSec - s.startSec >= 0.25)
            .slice(0, 24)
        : [];
      const useSegments =
        validSegs.length > 0 &&
        !(
          validSegs.length === 1 &&
          validSegs[0].startSec <= 0.1 &&
          validSegs[0].endSec >= rawSpanSec - 0.1
        );

      const effectiveSourceSpanSec = useSegments
        ? Math.max(
            0.5,
            validSegs.reduce((acc, s) => acc + (s.endSec - s.startSec), 0)
          )
        : rawSpanSec;
      const safeSpeed = Math.max(0.5, Math.min(2, Number(body.speed) || 1));
      const expectedOutSec = effectiveSourceSpanSec / safeSpeed;

      const { width, height } = resolveCanvasDims(
        probe.width,
        probe.height,
        body.aspect || 'original',
        resolution
      );

      // Build ASS subtitle file (Burmese Noto Sans Myanmar + optional Karaoke + Animated text watermark)
      const cues = Array.isArray(body.cues) ? body.cues : [];
      const skipTextWm = Boolean(logoPath);
      const isDualSplit = body.splitLayout === 'dual-top-bottom';
      const splitRatio = Math.max(40, Math.min(70, Number(body.splitRatio) || 54));
      const splitTitle = isDualSplit ? (body.splitTitle || '').trim() : '';

      const hasAssContent =
        (body.subtitleStyle?.visible !== false && cues.length > 0) ||
        (!skipTextWm && Boolean(body.watermark?.enabled && body.watermark.text?.trim())) ||
        Boolean(splitTitle);

      let assPath = '';
      if (hasAssContent) {
        assPath = path.join(job.dir, 'subtitles.ass');
        fs.writeFileSync(
          assPath,
          buildAssSubtitles(
            width,
            height,
            cues,
            body.subtitleStyle,
            body.watermark,
            expectedOutSec,
            skipTextWm,
            splitTitle ? { title: splitTitle, ratio: splitRatio } : undefined
          ),
          'utf8'
        );
      }

      const args: string[] = ['-y', '-hide_banner'];
      if (startSec > 0.05) {
        args.push('-ss', startSec.toFixed(3));
      }
      args.push('-t', rawSpanSec.toFixed(3), '-i', videoPath);

      let inputIdx = 1;
      let dubIdx = -1;
      let bgmIdx = -1;
      let logoIdx = -1;
      let sfxIdx = -1;
      if (dubPath) {
        args.push('-i', dubPath);
        dubIdx = inputIdx++;
      }
      if (bgmPath) {
        args.push('-stream_loop', '-1', '-i', bgmPath);
        bgmIdx = inputIdx++;
      }
      if (logoPath) {
        // Single-frame input decoded & scaled once, repeated across overlay (much faster than -loop 1)
        args.push('-i', logoPath);
        logoIdx = inputIdx++;
      }
      if (sfxPath) {
        args.push('-i', sfxPath);
        sfxIdx = inputIdx++;
      }

      // Build video filter graph
      const filterParts: string[] = [];
      let baseLabel = '0:v';
      let origAudioLabel = '0:a';

      // Optional trim & concat for edited/deleted clip segments
      if (useSegments) {
        const n = validSegs.length;
        filterParts.push(
          `[0:v]split=${n}${validSegs.map((_, i) => `[vseg_in_${i}]`).join('')}`
        );
        const vSegOuts: string[] = [];
        for (let i = 0; i < n; i++) {
          const s = validSegs[i];
          filterParts.push(
            `[vseg_in_${i}]trim=start=${s.startSec.toFixed(3)}:end=${s.endSec.toFixed(3)},setpts=PTS-STARTPTS[vseg_${i}]`
          );
          vSegOuts.push(`[vseg_${i}]`);
        }
        filterParts.push(`${vSegOuts.join('')}concat=n=${n}:v=1:a=0[v_concat]`);
        baseLabel = 'v_concat';

        if (probe.hasAudio) {
          filterParts.push(
            `[0:a]asplit=${n}${validSegs.map((_, i) => `[aseg_in_${i}]`).join('')}`
          );
          const aSegOuts: string[] = [];
          for (let i = 0; i < n; i++) {
            const s = validSegs[i];
            filterParts.push(
              `[aseg_in_${i}]atrim=start=${s.startSec.toFixed(3)}:end=${s.endSec.toFixed(3)},asetpts=PTS-STARTPTS[aseg_${i}]`
            );
            aSegOuts.push(`[aseg_${i}]`);
          }
          filterParts.push(`${aSegOuts.join('')}concat=n=${n}:v=0:a=1[a_concat]`);
          origAudioLabel = 'a_concat';
        }
      }

      const fx = body.copyrightEffect;
      const fxActive = Boolean(fx?.enabled);
      const mirror = Boolean(body.mirror || (fxActive && fx?.mirror));
      const zoom = fxActive
        ? Math.max(1, Math.min(1.3, (fx?.zoomPercent || 105) / 100))
        : body.copyrightProtect
          ? 1.04
          : 1;
      const userScale = Math.max(0.5, Math.min(2, (body.scalePercent || 100) / 100));
      const fit = body.fit === 'fit' ? 'fit' : 'fill';
      const bg = (body.background || 'blur').trim();

      if (isDualSplit) {
        const topH = Math.max(120, Math.round((height * (splitRatio / 100)) / 2) * 2);
        const botH = Math.max(120, height - topH);
        const blurSmallW = 240;
        const blurSmallH = Math.max(120, Math.round((blurSmallW * (botH / width)) / 2) * 2);
        filterParts.push(
          `[${baseLabel}]split=2[v_ds_top_in][v_ds_bot_in];` +
            `[v_ds_top_in]scale=${width}:${topH}:force_original_aspect_ratio=increase:flags=bicubic,crop=${width}:${topH}[v_ds_top];` +
            `[v_ds_bot_in]scale=${blurSmallW}:${blurSmallH}:force_original_aspect_ratio=increase:flags=fast_bilinear,crop=${blurSmallW}:${blurSmallH},boxblur=10:2,scale=${width}:${botH}:flags=fast_bilinear,eq=brightness=-0.28:saturation=0.85[v_ds_bot];` +
            `[v_ds_top][v_ds_bot]vstack=inputs=2,drawbox=x=0:y=${Math.max(0, topH - 2)}:w=${width}:h=4:color=0xe6b348@0.9:t=fill[v_base]`
        );
        baseLabel = 'v_base';
      } else if (fit === 'fill' && Math.abs(zoom * userScale - 1) <= 0.02) {
        filterParts.push(
          `[${baseLabel}]scale=${width}:${height}:force_original_aspect_ratio=increase:flags=bicubic,crop=${width}:${height}[v_base]`
        );
        baseLabel = 'v_base';
      } else if (bg === 'blur') {
        const fgW = Math.max(2, Math.round((width * zoom * userScale) / 2) * 2);
        const fgH = Math.max(2, Math.round((height * zoom * userScale) / 2) * 2);
        const fgFilter =
          fit === 'fit'
            ? `scale=${fgW}:${fgH}:force_original_aspect_ratio=decrease:flags=bicubic`
            : `scale=${fgW}:${fgH}:force_original_aspect_ratio=increase:flags=bicubic,crop=${width}:${height}`;
        // Fast blur path: downscale background to ~270px wide before blurring (4-6x faster!)
        const blurSmallW = 270;
        const blurSmallH = Math.max(180, Math.round((blurSmallW * (height / width)) / 2) * 2);
        filterParts.push(
          `[${baseLabel}]split=2[v_bg_in][v_fg_in];` +
            `[v_bg_in]scale=${blurSmallW}:${blurSmallH}:force_original_aspect_ratio=increase:flags=fast_bilinear,crop=${blurSmallW}:${blurSmallH},boxblur=8:2,scale=${width}:${height}:flags=fast_bilinear,eq=brightness=-0.12[v_bg];` +
            `[v_fg_in]${fgFilter}[v_fg];` +
            `[v_bg][v_fg]overlay=(W-w)/2:(H-h)/2[v_base]`
        );
        baseLabel = 'v_base';
      } else {
        const padHex = /^#[0-9a-fA-F]{6}$/.test(bg) ? bg.replace('#', '0x') : 'black';
        filterParts.push(
          `[${baseLabel}]scale=${width}:${height}:force_original_aspect_ratio=decrease:flags=bicubic,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:color=${padHex}[v_base]`
        );
        baseLabel = 'v_base';
      }

      // Copyright Shield Visual FX chain
      const postFilters: string[] = [];
      if (mirror) postFilters.push('hflip');

      // Subtle dynamic Ken Burns breathing zoom (breaks static continuous frame fingerprint)
      if (fxActive && fx?.dynamicZoom) {
        const overW = Math.round((width * 1.08) / 2) * 2;
        const overH = Math.round((height * 1.08) / 2) * 2;
        postFilters.push(
          `scale=${overW}:${overH}:flags=bilinear,crop=${width}:${height}:x='(iw-ow)/2+((iw-ow)/2)*sin(t*0.65)':y='(ih-oh)/2+((ih-oh)/2)*cos(t*0.48)'`
        );
      }

      // Micro tilt rotation with overscan crop so zero black corners show
      if (fxActive && fx?.microTiltDeg && Math.abs(fx.microTiltDeg) >= 0.3) {
        const safeDeg = Math.max(-2.5, Math.min(2.5, fx.microTiltDeg));
        const rad = (safeDeg * Math.PI) / 180;
        const overW = Math.round((width * 1.08) / 2) * 2;
        const overH = Math.round((height * 1.08) / 2) * 2;
        postFilters.push(
          `scale=${overW}:${overH}:flags=bilinear,rotate=${rad.toFixed(4)}:ow=${width}:oh=${height}:fillcolor=black`
        );
      }

      if (fxActive && fx) {
        const c = ((fx.contrast ?? 104) / 100).toFixed(3);
        const s = ((fx.saturate ?? 106) / 100).toFixed(3);
        const b = (((fx.brightness ?? 100) - 100) / 100).toFixed(3);
        postFilters.push(`eq=contrast=${c}:saturation=${s}:brightness=${b}`);
        if (fx.hueRotate && Math.abs(fx.hueRotate) > 0.5) {
          postFilters.push(`hue=h=${fx.hueRotate.toFixed(1)}`);
        }
        const grain = Math.max(0, Math.min(12, Math.round(fx.filmGrain || 0)));
        if (grain >= 1) {
          postFilters.push(`noise=alls=${grain}:allf=t+u`);
        }
        if (fx.vignette) {
          postFilters.push('vignette=PI/5');
        }
        if (fx.cinemaBorder) {
          postFilters.push('drawbox=x=0:y=0:w=iw:h=ih:color=black@0.92:t=12');
        }
      } else if (body.copyrightProtect) {
        postFilters.push('eq=contrast=1.05:saturation=1.06:brightness=0.01');
      }

      // Always normalize video PTS to 0.000 before scaling speed so audio & video stay frame-locked
      if (Math.abs(safeSpeed - 1) >= 0.01) {
        postFilters.push(`setpts=(PTS-STARTPTS)/${safeSpeed.toFixed(5)}`);
      } else {
        postFilters.push('setpts=PTS-STARTPTS');
      }
      filterParts.push(`[${baseLabel}]${postFilters.join(',')}[v_fx]`);
      baseLabel = 'v_fx';

      // Optional subtitle cover mask (blur / feather / gradient-bar / dark-bar)
      if (body.blurRegion?.enabled) {
        const br = body.blurRegion;
        const bx = Math.max(0, Math.min(width - 24, Math.round(((br.x ?? 8) / 100) * width)));
        const by = Math.max(0, Math.min(height - 24, Math.round(((br.y ?? 76) / 100) * height)));
        const bw = Math.max(24, Math.min(width - bx, Math.round(((br.width ?? 84) / 100) * width)));
        const bh = Math.max(18, Math.min(height - by, Math.round(((br.height ?? 14) / 100) * height)));
        const blurRad = Math.max(4, Math.min(20, Math.round((br.intensity ?? 14) * 0.85)));
        const coverStyle = br.coverStyle || 'feather';
        const op = Math.max(0.25, Math.min(0.96, (br.coverOpacity ?? 72) / 100));

        if (coverStyle === 'dark-bar') {
          filterParts.push(
            `[${baseLabel}]drawbox=x=${bx}:y=${by}:w=${bw}:h=${bh}:color=black@${op.toFixed(2)}:t=fill[v_masked]`
          );
        } else if (coverStyle === 'gradient-bar') {
          const edgeH = Math.max(4, Math.min(28, Math.round(bh * 0.22)));
          const softOp = (op * 0.48).toFixed(2);
          filterParts.push(
            `[${baseLabel}]split=2[v_m_main][v_m_src];` +
              `[v_m_src]crop=${bw}:${bh}:${bx}:${by},scale=max(24\\,iw/4):max(12\\,ih/4),boxblur=${Math.max(4, Math.round(blurRad / 2))}:2,scale=${bw}:${bh}:flags=bilinear[v_m_blur];` +
              `[v_m_main][v_m_blur]overlay=${bx}:${by},` +
              `drawbox=x=${bx}:y=${by}:w=${bw}:h=${edgeH}:color=black@${softOp}:t=fill,` +
              `drawbox=x=${bx}:y=${by + edgeH}:w=${bw}:h=${Math.max(2, bh - edgeH * 2)}:color=black@${op.toFixed(2)}:t=fill,` +
              `drawbox=x=${bx}:y=${by + bh - edgeH}:w=${bw}:h=${edgeH}:color=black@${softOp}:t=fill[v_masked]`
          );
        } else if (coverStyle === 'feather') {
          const bandH = Math.max(4, Math.min(22, Math.round(bh * 0.16)));
          filterParts.push(
            `[${baseLabel}]split=2[v_m_main][v_m_src];` +
              `[v_m_src]crop=${bw}:${bh}:${bx}:${by},scale=max(24\\,iw/4):max(12\\,ih/4),boxblur=${Math.max(5, Math.round(blurRad * 0.6))}:2,scale=${bw}:${bh}:flags=bilinear,` +
              `drawbox=x=0:y=${bandH}:w=${bw}:h=${Math.max(2, bh - bandH * 2)}:color=black@${(op * 0.42).toFixed(2)}:t=fill,` +
              `drawbox=x=0:y=0:w=${bw}:h=${bandH}:color=black@${(op * 0.18).toFixed(2)}:t=fill,` +
              `drawbox=x=0:y=${bh - bandH}:w=${bw}:h=${bandH}:color=black@${(op * 0.18).toFixed(2)}:t=fill[v_m_blur];` +
              `[v_m_main][v_m_blur]overlay=${bx}:${by}[v_masked]`
          );
        } else {
          filterParts.push(
            `[${baseLabel}]split=2[v_m_main][v_m_src];` +
              `[v_m_src]crop=${bw}:${bh}:${bx}:${by},scale=max(24\\,iw/4):max(12\\,ih/4),boxblur=${Math.max(4, Math.round(blurRad * 0.55))}:2,scale=${bw}:${bh}:flags=bilinear[v_m_blur];` +
              `[v_m_main][v_m_blur]overlay=${bx}:${by}[v_masked]`
          );
        }
        baseLabel = 'v_masked';
      }

      // Optional animated PNG/JPG/WebP logo watermark directly in FFmpeg
      if (logoIdx >= 0 && body.watermark?.enabled) {
        const minEdge = Math.min(width, height);
        const logoW = Math.max(48, Math.round(minEdge * 0.14));
        const op = Math.max(0.15, Math.min(1, (body.watermark.opacity ?? 80) / 100));
        const pad = Math.max(16, Math.round(minEdge * 0.035));
        const wmPos = body.watermark.position || 'top-right';
        const motion = body.watermark.motionMode || 'static';

        let ovX = `${pad}`;
        let ovY = `${pad}`;
        if (motion === 'bounce-corners') {
          ovX = `if(lt(mod(floor(t/3.5),4),2),if(eq(mod(floor(t/3.5),4),0),${pad},W-w-${pad}),if(eq(mod(floor(t/3.5),4),2),W-w-${pad},${pad}))`;
          ovY = `if(lt(mod(floor(t/3.5),4),2),${pad},H-h-${pad})`;
        } else if (motion === 'wander') {
          ovX = `(W-w)*(0.5+0.38*sin(t*0.45))`;
          ovY = `(H-h)*(0.5+0.34*cos(t*0.33))`;
        } else {
          ovX = wmPos === 'top-left' || wmPos === 'bottom-left' ? `${pad}` : `W-w-${pad}`;
          ovY = wmPos === 'top-left' || wmPos === 'top-right' ? `${pad}` : `H-h-${pad}`;
        }

        filterParts.push(
          `[${logoIdx}:v]scale=${logoW}:-1:flags=bicubic,format=rgba,colorchannelmixer=aa=${op.toFixed(2)}[v_logo];` +
            `[${baseLabel}][v_logo]overlay=x='${ovX}':y='${ovY}':eof_action=repeat:repeatlast=1[v_logoed]`
        );
        baseLabel = 'v_logoed';
      }

      if (assPath) {
        filterParts.push(
          `[${baseLabel}]ass='${escapeFilterPath(assPath)}':fontsdir='/usr/share/fonts/truetype/noto'[v_out]`
        );
        baseLabel = 'v_out';
      } else {
        filterParts.push(`[${baseLabel}]null[v_out]`);
        baseLabel = 'v_out';
      }

      // Build locked audio mixing graph with optional Pitch Shift, EQ Shield & Sidechain Auto-Duck
      const hasDub = dubIdx >= 0;
      const origVol =
        Math.max(0, Math.min(100, body.originalVolume ?? (hasDub ? 0 : 100))) / 100;
      const dubVol = Math.max(0, Math.min(100, body.dubVolume ?? 100)) / 100;
      const bgmVolBase = Math.max(0, Math.min(100, body.bgmVolume ?? 20)) / 100;
      const duckFactor = body.bgmAutoDuck && hasDub ? 0.3 : 1;
      const bgmGain = bgmVolBase * 0.5 * duckFactor;
      const atempo = buildAtempoChain(safeSpeed);
      const pitchChain = fxActive && fx?.audioPitchShift ? buildPitchShiftChain(fx.audioPitchShift) : '';
      const eqChain =
        fxActive && fx?.audioEqShield
          ? 'highpass=f=80,lowpass=f=15500,equalizer=f=1200:t=q:w=1.5:g=-2.5,treble=g=2'
          : '';
      const microDriftChain =
        fxActive && fx?.microDrift
          ? 'aphaser=in_gain=0.92:out_gain=0.92:delay=1.6:decay=0.3:speed=0.25,extrastereo=m=1.12,tremolo=f=0.35:d=0.06'
          : '';
      const voiceToneChain = buildVoiceToneChain(body.voiceTone);
      const wantOrigDuck = Boolean(
        probe.hasAudio && origVol > 0.01 && hasDub && dubVol > 0.01 && fxActive && fx?.autoDuckOriginal
      );

      // Probe dub duration once when autoFitDub is enabled (single continuous narration track)
      let dubAutoFitTempo = '';
      if (dubIdx >= 0 && body.autoFitDub && !body.isMultiLineDub) {
        const dubProbe = await probeMedia(dubPath);
        if (dubProbe.durationSec > 1 && expectedOutSec > 1) {
          const postSpeedDubDur = dubProbe.durationSec / safeSpeed;
          const ratio = postSpeedDubDur / expectedOutSec;
          if (Math.abs(ratio - 1) >= 0.03 && ratio >= 0.72 && ratio <= 1.45) {
            const clamped = Math.max(0.85, Math.min(1.25, ratio));
            dubAutoFitTempo = buildAtempoChain(clamped);
          }
        }
      }

      // Sample-accurate manual A/V sync offset for dubbing (-500ms earlier .. +500ms later)
      const safeOffsetMs = Math.max(-500, Math.min(500, Math.round(Number(body.audioOffsetMs) || 0)));
      const offsetFilter =
        safeOffsetMs > 0
          ? `adelay=${safeOffsetMs}|${safeOffsetMs}`
          : safeOffsetMs < 0
            ? `atrim=start=${(Math.abs(safeOffsetMs) / 1000).toFixed(4)},asetpts=PTS-STARTPTS`
            : '';

      const audioNorm = 'aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo';
      const exactDurLock = `apad=whole_dur=${expectedOutSec.toFixed(3)},atrim=0:${expectedOutSec.toFixed(3)},asetpts=PTS-STARTPTS`;
      const audioLabels: string[] = [];
      if (probe.hasAudio && origVol > 0.01) {
        const origChain = [
          pitchChain,
          eqChain,
          microDriftChain,
          atempo,
          `volume=${origVol.toFixed(3)}`,
          'aresample=async=1:first_pts=0',
          exactDurLock,
          audioNorm,
        ]
          .filter(Boolean)
          .join(',');
        filterParts.push(`[${origAudioLabel}]${origChain}[a_orig_raw]`);
        if (!wantOrigDuck) {
          audioLabels.push('[a_orig_raw]');
        }
      }

      if (dubIdx >= 0 && dubVol > 0.01) {
        const dubChain = [
          voiceToneChain,
          atempo,
          dubAutoFitTempo,
          offsetFilter,
          `volume=${dubVol.toFixed(3)}`,
          'aresample=async=1:first_pts=0',
          exactDurLock,
          audioNorm,
        ]
          .filter(Boolean)
          .join(',');
        if (wantOrigDuck) {
          filterParts.push(
            `[${dubIdx}:a]${dubChain},asplit=2[a_dub_out][a_dub_sc]`
          );
          filterParts.push(
            `[a_orig_raw][a_dub_sc]sidechaincompress=threshold=0.04:ratio=8:attack=25:release=350[a_orig_duck]`
          );
          audioLabels.push('[a_orig_duck]', '[a_dub_out]');
        } else {
          filterParts.push(`[${dubIdx}:a]${dubChain}[a_dub]`);
          audioLabels.push('[a_dub]');
        }
      }

      if (bgmIdx >= 0 && bgmGain > 0.005) {
        filterParts.push(
          `[${bgmIdx}:a]volume=${bgmGain.toFixed(3)},atrim=0:${expectedOutSec.toFixed(3)},asetpts=PTS-STARTPTS,${audioNorm}[a_bgm]`
        );
        audioLabels.push('[a_bgm]');
      }

      if (fxActive && fx?.ambientLayer) {
        const level = Math.max(1, Math.min(10, Number(fx.ambientLevel) || 3));
        const amp = (0.002 + level * 0.0018).toFixed(4);
        filterParts.push(
          `anoisesrc=color=pink:amplitude=${amp}:sample_rate=48000:duration=${expectedOutSec.toFixed(3)},lowpass=f=420,highpass=f=90,${audioNorm}[a_amb]`
        );
        audioLabels.push('[a_amb]');
      }

      if (sfxIdx >= 0) {
        const sfxVol = Math.max(0, Math.min(100, Number(body.sfxVolume) || 80)) / 100;
        if (sfxVol > 0.01) {
          const delayMs = Math.max(0, Math.min(Math.round(expectedOutSec * 1000), Math.round((Number(body.sfxAtSec) || 0) * 1000)));
          const delayPart = delayMs > 0 ? `adelay=${delayMs}|${delayMs},` : '';
          filterParts.push(
            `[${sfxIdx}:a]${delayPart}volume=${sfxVol.toFixed(3)},apad=whole_dur=${expectedOutSec.toFixed(3)},atrim=0:${expectedOutSec.toFixed(3)},${audioNorm}[a_sfx]`
          );
          audioLabels.push('[a_sfx]');
        }
      }

      let hasFinalAudio = false;
      if (audioLabels.length === 1) {
        filterParts.push(`${audioLabels[0]}anull[a_out]`);
        hasFinalAudio = true;
      } else if (audioLabels.length > 1) {
        filterParts.push(
          `${audioLabels.join('')}amix=inputs=${audioLabels.length}:duration=first:dropout_transition=2:normalize=0,alimiter=limit=0.95,aresample=async=1[a_out]`
        );
        hasFinalAudio = true;
      }

      args.push('-filter_complex', filterParts.join(';'));
      args.push('-map', '[v_out]');
      if (hasFinalAudio) {
        args.push('-map', '[a_out]', '-c:a', 'aac', '-b:a', `${preset.audioBps}`, '-ar', '48000');
      } else {
        args.push('-an');
      }

      // Strip source container metadata/chapters when copyright shield enabled
      if (fx?.stripMetadata !== false && (fxActive || body.copyrightProtect)) {
        args.push('-map_metadata', '-1', '-map_chapters', '-1');
      }

      const maxrate = Math.round(preset.videoBps * 1.35);
      const bufsize = Math.round(preset.videoBps * 2);
      const targetFps =
        probe.fps > 32
          ? 30
          : Math.max(20, Math.min(30, Math.round(probe.fps) || 30));
      args.push('-vsync', 'cfr', '-r', `${targetFps}`, '-max_interleave_delta', '0');
      args.push(
        '-c:v',
        'libx264',
        '-preset',
        'superfast',
        '-threads',
        '0',
        '-pix_fmt',
        'yuv420p',
        '-b:v',
        `${preset.videoBps}`,
        '-maxrate',
        `${maxrate}`,
        '-bufsize',
        `${bufsize}`,
        '-movflags',
        '+faststart',
        '-t',
        expectedOutSec.toFixed(3),
        job.outputPath
      );

      runFfmpegTracked(job, args, expectedOutSec);
    } catch (err) {
      job.state = 'error';
      job.error = err instanceof Error ? err.message : 'FFmpeg ပြင်ဆင်ရာတွင် အမှားဖြစ်သွားပါသည်။';
    }
  });

  // 1-Click Lossless Auto-Merge Parts (`-c copy`)
  app.post('/api/export/merge/start/:jobId', async (req: Request, res: Response) => {
    const { jobId } = req.params;
    if (!UUID_RE.test(jobId)) {
      res.status(400).json({ error: 'Invalid jobId.' });
      return;
    }
    const job = jobs.get(jobId);
    if (!job || job.state !== 'uploading') {
      res.status(404).json({ error: 'Merge job not ready.' });
      return;
    }

    const body = (req.body ?? {}) as { partCount?: number };
    const count = Math.max(0, Math.min(MAX_MERGE_PARTS, Math.round(Number(body.partCount) || 0)));
    if (count < 2) {
      res.status(400).json({ error: 'ပြန်ဆက်ရန် MP4 အပိုင်း အနည်းဆုံး ၂ ဖိုင် ရွေးပေးပါ။' });
      return;
    }

    const partPaths: string[] = [];
    for (let i = 0; i < count; i++) {
      const bin = path.join(job.dir, `input_part_${i}.bin`);
      if (!fs.existsSync(bin) || (job.fileSizes[`part_${i}`] || 0) <= 0) {
        res.status(400).json({ error: `အပိုင်း ${i + 1} ဖိုင် မပြည့်စုံပါ။` });
        return;
      }
      const mp4 = path.join(job.dir, `part_${i}.mp4`);
      fs.renameSync(bin, mp4);
      partPaths.push(mp4);
    }

    job.state = 'processing';
    job.percent = 5;
    res.json({ ok: true, jobId });

    try {
      let totalDur = 0;
      for (const p of partPaths) {
        const pr = await probeMedia(p);
        totalDur += pr.durationSec || 1;
      }

      const listPath = path.join(job.dir, 'concat_list.txt');
      const listBody = partPaths
        .map((p) => `file '${p.replace(/'/g, "'\\''")}'`)
        .join('\n');
      fs.writeFileSync(listPath, `${listBody}\n`, 'utf8');

      const args = [
        '-y',
        '-hide_banner',
        '-f',
        'concat',
        '-safe',
        '0',
        '-i',
        listPath,
        '-c',
        'copy',
        '-movflags',
        '+faststart',
        job.outputPath,
      ];
      runFfmpegTracked(job, args, Math.max(1, totalDur));
    } catch (err) {
      job.state = 'error';
      job.error = err instanceof Error ? err.message : 'အပိုင်းများ ပြန်ဆက်ရာတွင် အမှားဖြစ်သွားပါသည်။';
    }
  });

  app.get('/api/export/status/:jobId', (req: Request, res: Response) => {
    const { jobId } = req.params;
    if (!UUID_RE.test(jobId)) {
      res.status(400).json({ error: 'Invalid jobId.' });
      return;
    }
    const job = jobs.get(jobId);
    if (!job) {
      res.status(404).json({ error: 'Export job not found.' });
      return;
    }
    res.json({
      state: job.state,
      percent: job.percent,
      speedText: job.speedText,
      etaSec: job.etaSec,
      outSizeBytes: job.outSizeBytes,
      ready: job.state === 'done',
      error: job.error,
    });
  });

  app.get('/api/export/download/:jobId', (req: Request, res: Response) => {
    const { jobId } = req.params;
    if (!UUID_RE.test(jobId)) {
      res.status(400).json({ error: 'Invalid jobId.' });
      return;
    }
    const job = jobs.get(jobId);
    if (!job || job.state !== 'done' || !fs.existsSync(job.outputPath)) {
      res.status(404).json({ error: 'Export file not ready.' });
      return;
    }
    const rawName = String(req.query.name || 'mini-recap').replace(/[^\w\u1000-\u109F.-]+/g, '-');
    res.setHeader('Content-Type', 'video/mp4');
    res.setHeader('Content-Length', String(job.outSizeBytes));
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${rawName.slice(0, 80) || 'mini-recap'}.mp4"`
    );
    const stream = fs.createReadStream(job.outputPath);
    stream.on('close', () => {
      if (job.cleanupTimer) clearTimeout(job.cleanupTimer);
      job.cleanupTimer = setTimeout(() => deleteJob(job.id), 30_000);
    });
    stream.pipe(res);
  });

  app.post('/api/export/cancel/:jobId', (req: Request, res: Response) => {
    const { jobId } = req.params;
    if (!UUID_RE.test(jobId)) {
      res.status(400).json({ error: 'Invalid jobId.' });
      return;
    }
    const job = jobs.get(jobId);
    if (job) {
      job.state = 'cancelled';
      deleteJob(jobId);
    }
    res.json({ ok: true });
  });
}

function runFfmpegTracked(job: ExportJob, args: string[], expectedOutSec: number): void {
  const proc = spawn('ffmpeg', args, { shell: false });
  job.proc = proc;
  let tailErr = '';

  proc.stderr.on('data', (chunk: Buffer) => {
    const text = chunk.toString();
    tailErr = (tailErr + text).slice(-2400);

    const timeMatch = text.match(/time=(\d+:\d{2}:\d{2}(?:\.\d+)?)/);
    if (timeMatch) {
      const curSec = parseClockToSec(timeMatch[1]);
      job.percent = Math.max(
        2,
        Math.min(98, Math.round((curSec / Math.max(0.5, expectedOutSec)) * 98))
      );
      const speedMatch = text.match(/speed=\s*([\d.]+)x/);
      if (speedMatch) {
        const spd = Number(speedMatch[1]);
        if (Number.isFinite(spd) && spd > 0.01) {
          job.speedText = `${spd.toFixed(1)}×`;
          const remSec = Math.max(0, expectedOutSec - curSec);
          job.etaSec = Math.max(1, Math.round(remSec / spd));
        }
      }
    }
  });

  proc.on('close', (code) => {
    job.proc = null;
    if (job.state === 'cancelled') return;
    if (code === 0 && fs.existsSync(job.outputPath)) {
      const st = fs.statSync(job.outputPath);
      job.outSizeBytes = st.size;
      job.percent = 100;
      job.etaSec = 0;
      job.state = 'done';
      job.cleanupTimer = setTimeout(() => deleteJob(job.id), 15 * 60 * 1000);
    } else {
      job.state = 'error';
      job.error =
        tailErr.split('\n').filter(Boolean).slice(-2).join(' ') ||
        'FFmpeg ဗီဒီယိုထုတ်လုပ်မှု မအောင်မြင်ပါ။';
      job.cleanupTimer = setTimeout(() => deleteJob(job.id), 5 * 60 * 1000);
    }
  });

  proc.on('error', (err) => {
    job.proc = null;
    if (job.state === 'cancelled') return;
    job.state = 'error';
    job.error = err.message || 'FFmpeg စတင်၍မရပါ။';
  });
}
