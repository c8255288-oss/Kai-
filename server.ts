import 'dotenv/config';
import express from 'express';
import type { Request, Response } from 'express';
import dns from 'node:dns/promises';
import net from 'node:net';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI } from '@google/genai';
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';
import { isFfmpegReady, registerFfmpegExportRoutes } from './server/ffmpegExport.ts';
import { isYtDlpReady, registerLinkExtractorRoutes } from './server/linkExtractor.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const MAX_DURATION_SEC = 4 * 60 * 60; // Up to 4 hours (14,400 seconds)
const MAX_MEDIA_BYTES = 18 * 1024 * 1024;
const MAX_URL_REDIRECTS = 3;
const URL_FETCH_TIMEOUT_MS = 25000;

// Shared client for text / multimodal recap generation (gemini-helium)
const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: { 'User-Agent': 'aistudio-build' },
  },
});

// Dedicated v1beta client for audio transcription (gemini-3.5-transcribe)
const audioAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: {
    headers: { 'User-Agent': 'aistudio-build' },
  },
});

interface SrtCue {
  index: number;
  startSec: number;
  endSec: number;
  text: string;
  originalText?: string;
}

type RecapStylePreset = 'conversational' | 'tiktok_hook' | 'dramatic' | 'comedy' | 'news';

interface RecapJsonPayload {
  title: string;
  detectedLanguage?: string;
  paragraphs: string[];
  srtCues: Array<{
    startSec: number;
    endSec: number;
    text: string;
  }>;
}

interface RecapRequestBody {
  mode?: 'audio' | 'video' | 'url' | 'manual';
  engine?: 'gemini' | 'assemblyai';
  targetLang?: 'my' | 'en' | 'th' | 'zh';
  stylePreset?: RecapStylePreset;
  glossary?: string;
  base64?: string;
  mimeType?: string;
  durationSec?: number;
  fileName?: string;
  url?: string;
  manualText?: string;
}

interface AssemblyAiTranscriptResponse {
  id?: string;
  status?: 'queued' | 'processing' | 'completed' | 'error';
  text?: string | null;
  error?: string | null;
  language_code?: string | null;
  audio_duration?: number | null;
  words?: Array<{
    start?: number;
    end?: number;
    text?: string;
  }> | null;
}

const SOCIAL_HOST_PATTERNS = [
  'youtube.com',
  'youtu.be',
  'tiktok.com',
  'facebook.com',
  'fb.watch',
  'instagram.com',
  'vimeo.com',
  'twitter.com',
  'x.com',
  'dailymotion.com',
];

const ALLOWED_MEDIA_EXTENSIONS = [
  '.mp4',
  '.mov',
  '.webm',
  '.m4v',
  '.mkv',
  '.mp3',
  '.wav',
  '.m4a',
  '.ogg',
  '.aac',
];

function sendEvent(res: Response, payload: Record<string, unknown>): void {
  if (!res.writableEnded) {
    res.write(`${JSON.stringify(payload)}\n`);
  }
}

function normalizeMimeType(raw: string, fallback: string): string {
  const clean = (raw || '').split(';')[0].trim().toLowerCase();
  if (!clean) return fallback;
  if (clean === 'audio/x-wav' || clean === 'audio/wave') return 'audio/wav';
  if (clean === 'audio/mpeg' || clean === 'audio/mpg') return 'audio/mp3';
  if (clean === 'audio/x-m4a' || clean === 'audio/m4a') return 'audio/mp4';
  if (clean === 'video/x-m4v') return 'video/mp4';
  if (clean === 'video/quicktime') return 'video/mov';
  return clean;
}

function isAllowedMediaMime(mime: string): boolean {
  return mime.startsWith('audio/') || mime.startsWith('video/');
}

function formatSrtTime(seconds: number): string {
  const safe = Number.isFinite(seconds) && seconds >= 0 ? seconds : 0;
  const totalMs = Math.round(safe * 1000);
  const hours = Math.floor(totalMs / 3600000);
  const minutes = Math.floor((totalMs % 3600000) / 60000);
  const secs = Math.floor((totalMs % 60000) / 1000);
  const ms = totalMs % 1000;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
}

function buildSrtContent(cues: SrtCue[]): string {
  return (
    cues
      .map((cue, idx) => {
        const start = formatSrtTime(cue.startSec);
        const end = formatSrtTime(Math.max(cue.startSec + 0.5, cue.endSec));
        return `${idx + 1}\n${start} --> ${end}\n${cue.text.trim()}`;
      })
      .join('\n\n') + '\n'
  );
}

function isPrivateOrBlockedIp(ip: string): boolean {
  const normalized = ip.toLowerCase();
  if (normalized.startsWith('::ffff:')) {
    return isPrivateOrBlockedIp(normalized.slice(7));
  }
  const version = net.isIP(normalized);
  if (version === 4) {
    const parts = normalized.split('.').map(Number);
    if (parts.length !== 4 || parts.some((p) => Number.isNaN(p) || p < 0 || p > 255)) {
      return true;
    }
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  if (version === 6) {
    if (normalized === '::1' || normalized === '::') return true;
    if (normalized.startsWith('fc') || normalized.startsWith('fd')) return true;
    if (normalized.startsWith('fe8') || normalized.startsWith('fe9') || normalized.startsWith('fea') || normalized.startsWith('feb')) {
      return true;
    }
    if (normalized.startsWith('ff')) return true;
    return false;
  }
  return true;
}

function isSocialPlatformHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return SOCIAL_HOST_PATTERNS.some(
    (domain) => lower === domain || lower.endsWith(`.${domain}`)
  );
}

async function assertSafeExternalUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new AppError('INVALID_URL', 'လင့်ခ်ပုံစံ မမှန်ကန်ပါ။ https:// ဖြင့်စသော ဗီဒီယိုလင့်ခ်အပြည့်အစုံကို ထည့်ပေးပါ။');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new AppError('INVALID_URL', 'http သို့မဟုတ် https လင့်ခ်များကိုသာ အသုံးပြုနိုင်ပါသည်။');
  }

  const host = parsed.hostname.toLowerCase();
  if (isSocialPlatformHost(host)) {
    throw new AppError(
      'UNSUPPORTED_PLATFORM',
      'YouTube၊ TikTok၊ Facebook၊ Instagram လင့်ခ်များကို တိုက်ရိုက် ဆွဲယူ၍ မရနိုင်သေးပါ။ ဗီဒီယိုဖိုင်ကို စက်ထဲသို့ သိမ်းပြီး "ဖိုင်တင်မယ်" မှတဆင့် တင်ပေးပါခင်ဗျာ။'
    );
  }

  if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new AppError('BLOCKED_URL', 'ဤလင့်ခ်ကို လုံခြုံရေးအရ ချိတ်ဆက်ခွင့်မပြုပါ။ အများသုံး ဗီဒီယိုလင့်ခ်ကို ထည့်ပေးပါ။');
  }

  if (net.isIP(host)) {
    if (isPrivateOrBlockedIp(host)) {
      throw new AppError('BLOCKED_URL', 'ဤ IP လင့်ခ်ကို အသုံးပြုခွင့်မပြုပါ။ အများသုံး ဗီဒီယိုလင့်ခ်ကို ထည့်ပေးပါ။');
    }
    return parsed;
  }

  let records: Array<{ address: string }>;
  try {
    records = await dns.lookup(host, { all: true });
  } catch {
    throw new AppError('URL_UNREACHABLE', 'လင့်ခ်၏ ဆာဗာကို ရှာမတွေ့ပါ။ အင်တာနက်လင့်ခ် မှန်ကန်မှုရှိမရှိ ပြန်စစ်ပေးပါ။');
  }

  if (!records.length || records.some((r) => isPrivateOrBlockedIp(r.address))) {
    throw new AppError('BLOCKED_URL', 'ဤလင့်ခ်ကို လုံခြုံရေးအရ ချိတ်ဆက်ခွင့်မပြုပါ။ အများသုံး ဗီဒီယိုလင့်ခ်ကို ထည့်ပေးပါ။');
  }

  return parsed;
}

class AppError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

async function fetchExternalMedia(rawUrl: string): Promise<{
  buffer: Buffer;
  mimeType: string;
  sourceName: string;
}> {
  let currentUrl = await assertSafeExternalUrl(rawUrl);

  for (let hop = 0; hop <= MAX_URL_REDIRECTS; hop++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), URL_FETCH_TIMEOUT_MS);

    let response: globalThis.Response;
    try {
      response = await fetch(currentUrl.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': 'MiniRecap/1.0',
          Accept: 'video/*, audio/*, application/octet-stream;q=0.5',
        },
      });
    } catch {
      clearTimeout(timer);
      throw new AppError(
        'URL_FETCH_FAILED',
        'ဗီဒီယိုလင့်ခ်ကို ဒေါင်းလုဒ်ဆွဲ၍ မရပါ။ လင့်ခ်ပွင့်နေမှုကို စစ်ဆေးပါ သို့မဟုတ် ဖိုင်အဖြစ် တိုက်ရိုက်တင်ပေးပါ။'
      );
    }

    if (response.status >= 300 && response.status < 400) {
      clearTimeout(timer);
      const location = response.headers.get('location');
      if (!location || hop === MAX_URL_REDIRECTS) {
        throw new AppError('URL_REDIRECT_ERROR', 'လင့်ခ်ပြန်ညွှန်းမှု အကြိမ်များလွန်းသဖြင့် ဖွင့်၍မရပါ။');
      }
      currentUrl = await assertSafeExternalUrl(new URL(location, currentUrl).toString());
      continue;
    }

    if (!response.ok) {
      clearTimeout(timer);
      throw new AppError(
        'URL_FETCH_FAILED',
        'လင့်ခ်မှ ဗီဒီယိုဖိုင်ကို ရယူ၍မရပါ။ အများသုံး တိုက်ရိုက်ဗီဒီယိုလင့်ခ် (.mp4, .webm, .mp3) ကို အသုံးပြုပေးပါ။'
      );
    }

    const rawContentType = (response.headers.get('content-type') || '').toLowerCase();
    const pathLower = currentUrl.pathname.toLowerCase();
    const hasMediaExtension = ALLOWED_MEDIA_EXTENSIONS.some((ext) => pathLower.endsWith(ext));

    if (
      !rawContentType.startsWith('video/') &&
      !rawContentType.startsWith('audio/') &&
      !(rawContentType.includes('octet-stream') && hasMediaExtension)
    ) {
      clearTimeout(timer);
      throw new AppError(
        'NOT_MEDIA_URL',
        'ဤလင့်ခ်သည် တိုက်ရိုက် ဗီဒီယို/အသံဖိုင် မဟုတ်ပါ။ (.mp4, .mov, .webm, .mp3) လင့်ခ် သို့မဟုတ် ဖိုင်တင်မယ် ကို အသုံးပြုပေးပါ။'
      );
    }

    const contentLength = Number(response.headers.get('content-length') || '0');
    if (contentLength > MAX_MEDIA_BYTES) {
      clearTimeout(timer);
      throw new AppError(
        'FILE_TOO_LARGE',
        'ဗီဒီယိုဖိုင် အရွယ်အစား ကြီးလွန်းပါသည် (၁၈ MB ထက် မကျော်ရပါ)။ စက်ထဲသို့ သိမ်းပြီး "ဖိုင်တင်မယ်" မှတဆင့် တင်ပါက အသံကိုသာ ခွဲထုတ်ပေးသဖြင့် ပိုကြီးသောဖိုင်များကိုလည်း ရနိုင်ပါသည်။'
      );
    }

    const reader = response.body?.getReader();
    if (!reader) {
      clearTimeout(timer);
      throw new AppError('URL_FETCH_FAILED', 'ဗီဒီယိုဖိုင် ဒေတာကို ဖတ်၍မရပါ။');
    }

    const chunks: Uint8Array[] = [];
    let totalBytes = 0;

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value) continue;
        totalBytes += value.byteLength;
        if (totalBytes > MAX_MEDIA_BYTES) {
          await reader.cancel();
          throw new AppError(
            'FILE_TOO_LARGE',
            'ဗီဒီယိုဖိုင် အရွယ်အစား ကြီးလွန်းပါသည် (၁၈ MB ထက် မကျော်ရပါ)။ ဖိုင်အဖြစ် တိုက်ရိုက်တင်ပေးပါက ပိုမိုမြန်ဆန်စွာ အလုပ်လုပ်ပါမည်။'
          );
        }
        chunks.push(value);
      }
    } finally {
      clearTimeout(timer);
    }

    const fallbackMime = hasMediaExtension
      ? pathLower.endsWith('.mp3')
        ? 'audio/mp3'
        : pathLower.endsWith('.wav')
          ? 'audio/wav'
          : pathLower.endsWith('.m4a')
            ? 'audio/mp4'
            : pathLower.endsWith('.webm')
              ? 'video/webm'
              : 'video/mp4'
      : 'video/mp4';

    const mimeType = normalizeMimeType(rawContentType, fallbackMime);
    const segment = path.basename(currentUrl.pathname) || currentUrl.hostname;
    return {
      buffer: Buffer.concat(chunks),
      mimeType,
      sourceName: segment.slice(0, 60),
    };
  }

  throw new AppError('URL_FETCH_FAILED', 'လင့်ခ်မှ ဗီဒီယိုဖိုင်ကို ရယူ၍မရပါ။');
}

async function withRetry<T>(fn: () => Promise<T>, retries = 1): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      const retryable =
        msg.includes('503') ||
        msg.includes('UNAVAILABLE') ||
        msg.includes('500') ||
        msg.includes('DEADLINE_EXCEEDED');
      if (!retryable || attempt === retries) {
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, 900 * (attempt + 1)));
    }
  }
  throw lastError;
}

function mapGeminiError(err: unknown): AppError {
  if (err instanceof AppError) return err;
  const raw = err instanceof Error ? err.message : String(err);
  const lower = raw.toLowerCase();

  if (
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid') ||
    lower.includes('permission_denied') ||
    lower.includes('403')
  ) {
    return new AppError(
      'API_KEY_ERROR',
      'Gemini API Key ချိတ်ဆက်မှု အဆင်မပြေပါ။ Settings > Secrets တွင် GEMINI_API_KEY ကို စစ်ဆေးပေးပါ။'
    );
  }

  if (lower.includes('resource_exhausted') || lower.includes('429') || lower.includes('quota')) {
    return new AppError(
      'RATE_LIMIT',
      'လောလောဆယ် အသုံးပြုမှု ပြည့်နေပါသည်။ ခဏစောင့်ပြီး ပြန်လည်ကြိုးစားပေးပါ။'
    );
  }

  if (lower.includes('invalid argument') || lower.includes('unsupported') || lower.includes('mime')) {
    return new AppError(
      'UNSUPPORTED_MEDIA',
      'ဤဗီဒီယို သို့မဟုတ် အသံဖိုင် အမျိုးအစားကို မဖတ်နိုင်ပါ။ MP4, MOV, WebM သို့မဟုတ် MP3 ဖိုင်ဖြင့် ပြန်စမ်းပေးပါ။'
    );
  }

  return new AppError(
    'TRANSCRIPTION_FAILED',
    'အသံဖတ်ရှုခြင်း မအောင်မြင်ပါ။ ဗီဒီယိုတွင် စကားပြောအသံ ရှင်းလင်းစွာ ပါဝင်မှုရှိမရှိ စစ်ဆေးပြီး ပြန်လည်ကြိုးစားပေးပါ။'
  );
}

function sanitizeCues(
  rawCues: Array<{ startSec?: number; endSec?: number; text?: string }>,
  paragraphs: string[],
  durationSec: number
): SrtCue[] {
  const cleaned = rawCues
    .map((c) => ({
      startSec: Number(c.startSec),
      endSec: Number(c.endSec),
      text: String(c.text ?? '').replace(/\s+/g, ' ').trim(),
    }))
    .filter((c) => c.text.length > 0);

  // Build fallback cues from paragraphs if model omitted valid cues
  const effectiveTexts =
    cleaned.length >= 3
      ? cleaned
      : paragraphs
          .flatMap((p) =>
            p
              .split(/(?<=[။?!])\s*/u)
              .map((s) => s.trim())
              .filter(Boolean)
          )
          .map((text) => ({ startSec: NaN, endSec: NaN, text }));

  const targetTotal =
    Number.isFinite(durationSec) && durationSec > 4
      ? durationSec
      : Math.max(20, effectiveTexts.length * 4.5);

  const hasValidTiming =
    cleaned.length >= 3 &&
    cleaned.every(
      (c) => Number.isFinite(c.startSec) && Number.isFinite(c.endSec) && c.startSec >= 0 && c.endSec > c.startSec
    );

  if (hasValidTiming) {
    const result: SrtCue[] = [];
    let cursor = 0;
    for (let i = 0; i < effectiveTexts.length; i++) {
      const cue = effectiveTexts[i];
      const start = Math.max(cursor, Math.min(targetTotal - 0.5, cue.startSec));
      const rawEnd = Math.max(start + 1.0, cue.endSec);
      const end = Math.min(targetTotal, rawEnd);
      if (end > start + 0.3) {
        result.push({
          index: result.length + 1,
          startSec: Number(start.toFixed(2)),
          endSec: Number(end.toFixed(2)),
          text: cue.text,
        });
        cursor = end;
      }
    }
    if (result.length > 0) return result;
  }

  // Proportional character-weighted distribution across video duration
  const totalChars = effectiveTexts.reduce((sum, c) => sum + Math.max(8, c.text.length), 0) || 1;
  let cursor = 0;
  return effectiveTexts.map((cue, idx) => {
    const weight = Math.max(8, cue.text.length) / totalChars;
    const slice = Math.max(1.2, targetTotal * weight);
    const startSec = Number(cursor.toFixed(2));
    const endSec =
      idx === effectiveTexts.length - 1
        ? Number(Math.max(startSec + 1.0, targetTotal).toFixed(2))
        : Number(Math.min(targetTotal, cursor + slice).toFixed(2));
    cursor = endSec;
    return {
      index: idx + 1,
      startSec,
      endSec: Math.max(startSec + 0.8, endSec),
      text: cue.text,
    };
  });
}

async function transcribeWithGemini(
  mediaBase64: string,
  mimeType: string,
  isAudio: boolean
): Promise<string> {
  if (isAudio) {
    try {
      const transcription = await withRetry(() =>
        audioAi.interactions.create({
          model: 'gemini-3.5-transcribe',
          input: [
            {
              type: 'audio',
              data: mediaBase64,
              mime_type: mimeType,
            },
            {
              type: 'text',
              text: 'Transcribe the spoken speech in this audio accurately in its original language. Preserve natural sentences. Do not invent dialogue if there is no speech.',
            },
          ],
          store: false,
        })
      );
      const text = transcription.output_text?.trim() || '';
      if (text) return text;
    } catch (err) {
      const raw = err instanceof Error ? err.message.toLowerCase() : '';
      // If it's a key/quota error, propagate immediately instead of retrying on another model
      if (
        raw.includes('api_key') ||
        raw.includes('permission_denied') ||
        raw.includes('403') ||
        raw.includes('429') ||
        raw.includes('resource_exhausted')
      ) {
        throw err;
      }
      // Otherwise fall back to gemini-helium multimodal transcription
    }
  }

  const blockType = isAudio ? 'audio' : 'video';
  const fallback = await withRetry(() =>
    ai.interactions.create({
      model: 'gemini-helium',
      input: [
        {
          type: blockType,
          data: mediaBase64,
          mime_type: mimeType,
        },
        {
          type: 'text',
          text: 'Transcribe all spoken speech from this media accurately in its original language. If there is no speech at all, briefly describe the main visible events instead. Output plain text only.',
        },
      ],
      generation_config: { thinking_level: 'low' },
      store: false,
    })
  );

  return fallback.output_text?.trim() || '';
}

async function transcribeWithAssemblyAI(
  mediaBuffer: Buffer,
  onProgress: (percent: number, message: string) => void
): Promise<{
  transcript: string;
  timestampedContext: string;
  detectedLanguage: string;
  durationSec: number;
}> {
  const apiKey = process.env.ASSEMBLYAI_API_KEY?.trim();
  if (!apiKey) {
    throw new AppError(
      'ASSEMBLYAI_KEY_MISSING',
      'ASSEMBLYAI_API_KEY မထည့်ရသေးပါ။ Settings > Secrets တွင် ASSEMBLYAI_API_KEY ထည့်သွင်းပါ သို့မဟုတ် Gemini AI ပြောင်းသုံးပေးပါ။'
    );
  }

  onProgress(32, 'AssemblyAI သို့ အသံဖိုင် ပို့ဆောင်နေပါသည်...');

  let uploadRes: globalThis.Response;
  try {
    uploadRes = await fetch('https://api.assemblyai.com/v2/upload', {
      method: 'POST',
      headers: {
        authorization: apiKey,
        'content-type': 'application/octet-stream',
      },
      body: new Uint8Array(mediaBuffer),
      signal: AbortSignal.timeout(45000),
    });
  } catch {
    throw new AppError(
      'ASSEMBLYAI_NETWORK',
      'AssemblyAI ဆာဗာသို့ ချိတ်ဆက်၍မရပါ။ အင်တာနက်လိုင်းကို စစ်ဆေးပြီး ပြန်ကြိုးစားပါ သို့မဟုတ် Gemini AI ပြောင်းသုံးပေးပါ။'
    );
  }

  if (uploadRes.status === 401 || uploadRes.status === 403) {
    throw new AppError(
      'ASSEMBLYAI_KEY_INVALID',
      'AssemblyAI API Key မှားယွင်းနေပါသည်။ Settings > Secrets တွင် ASSEMBLYAI_API_KEY ကို ပြန်စစ်ဆေးပေးပါ။'
    );
  }

  if (!uploadRes.ok) {
    throw new AppError(
      'ASSEMBLYAI_UPLOAD_FAILED',
      'AssemblyAI သို့ အသံဖိုင် ပေးပို့မှု မအောင်မြင်ပါ။ ပြန်လည်ကြိုးစားပေးပါ။'
    );
  }

  const uploadJson = (await uploadRes.json()) as { upload_url?: string };
  if (!uploadJson.upload_url) {
    throw new AppError(
      'ASSEMBLYAI_UPLOAD_FAILED',
      'AssemblyAI upload URL မရရှိပါ။ ပြန်လည်ကြိုးစားပေးပါ။'
    );
  }

  onProgress(42, 'AssemblyAI ဖြင့် အသံကို စာသားပြောင်းနေပါသည်...');

  const createRes = await fetch('https://api.assemblyai.com/v2/transcript', {
    method: 'POST',
    headers: {
      authorization: apiKey,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      audio_url: uploadJson.upload_url,
      language_detection: true,
    }),
    signal: AbortSignal.timeout(20000),
  });

  if (createRes.status === 401 || createRes.status === 403) {
    throw new AppError(
      'ASSEMBLYAI_KEY_INVALID',
      'AssemblyAI API Key မှားယွင်းနေပါသည်။ Settings > Secrets တွင် ASSEMBLYAI_API_KEY ကို ပြန်စစ်ဆေးပေးပါ။'
    );
  }

  if (createRes.status === 429) {
    throw new AppError(
      'RATE_LIMIT',
      'AssemblyAI အသုံးပြုမှု ပြည့်နေပါသည်။ ခဏစောင့်ပြီး ပြန်စမ်းပါ သို့မဟုတ် Gemini AI ပြောင်းသုံးပေးပါ။'
    );
  }

  if (!createRes.ok) {
    throw new AppError(
      'ASSEMBLYAI_FAILED',
      'AssemblyAI စာသားပြောင်းခြင်း စတင်၍မရပါ။ Gemini AI ပြောင်းသုံးပေးနိုင်ပါသည်။'
    );
  }

  const created = (await createRes.json()) as AssemblyAiTranscriptResponse;
  if (!created.id) {
    throw new AppError('ASSEMBLYAI_FAILED', 'AssemblyAI transcript ID မရရှိပါ။');
  }

  const pollingUrl = `https://api.assemblyai.com/v2/transcript/${encodeURIComponent(created.id)}`;
  const maxAttempts = 48; // ~120 seconds total

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 2500));

    const pollRes = await fetch(pollingUrl, {
      method: 'GET',
      headers: { authorization: apiKey },
      signal: AbortSignal.timeout(15000),
    });

    if (!pollRes.ok) {
      if (attempt === maxAttempts - 1) {
        throw new AppError(
          'ASSEMBLYAI_FAILED',
          'AssemblyAI ရလဒ်ကို စစ်ဆေး၍မရပါ။ ပြန်လည်ကြိုးစားပေးပါ။'
        );
      }
      continue;
    }

    const result = (await pollRes.json()) as AssemblyAiTranscriptResponse;

    if (result.status === 'completed') {
      const plainText = (result.text || '').trim();
      const durationSec =
        Number.isFinite(result.audio_duration) && (result.audio_duration ?? 0) > 0
          ? Math.round(result.audio_duration as number)
          : 0;
      const detectedLanguage = String(result.language_code || '').trim();

      // Build compact timestamped chunks from word timings for tighter SRT alignment
      const words = Array.isArray(result.words) ? result.words : [];
      const segments: string[] = [];
      let bucketText: string[] = [];
      let bucketStart = 0;
      let bucketEnd = 0;

      for (const w of words) {
        const token = String(w.text || '').trim();
        if (!token) continue;
        const startS = typeof w.start === 'number' ? w.start / 1000 : bucketEnd;
        const endS = typeof w.end === 'number' ? w.end / 1000 : startS;
        if (bucketText.length === 0) {
          bucketStart = startS;
        }
        bucketText.push(token);
        bucketEnd = endS;
        if (bucketText.length >= 14 || /[.!?။]$/.test(token)) {
          segments.push(
            `[${bucketStart.toFixed(1)}s - ${bucketEnd.toFixed(1)}s] ${bucketText.join(' ')}`
          );
          bucketText = [];
        }
      }
      if (bucketText.length > 0) {
        segments.push(
          `[${bucketStart.toFixed(1)}s - ${bucketEnd.toFixed(1)}s] ${bucketText.join(' ')}`
        );
      }

      return {
        transcript: plainText,
        timestampedContext: segments.length > 0 ? segments.join('\n') : plainText,
        detectedLanguage,
        durationSec,
      };
    }

    if (result.status === 'error') {
      throw new AppError(
        'ASSEMBLYAI_FAILED',
        'AssemblyAI ဖြင့် အသံကို စာသားပြောင်းရာတွင် မအောင်မြင်ပါ။ Gemini AI ပြောင်းသုံးပြီး ပြန်စမ်းပေးနိုင်ပါသည်။'
      );
    }

    const pollPercent = Math.min(64, 44 + Math.round((attempt / maxAttempts) * 20));
    onProgress(pollPercent, 'AssemblyAI ဖြင့် အသံကို စာသားပြောင်းနေပါသည်...');
  }

  throw new AppError(
    'ASSEMBLYAI_TIMEOUT',
    'AssemblyAI လုပ်ဆောင်ချိန် ကြာမြင့်နေပါသည်။ ခဏနေမှ ပြန်စမ်းပါ သို့မဟုတ် Gemini AI ပြောင်းသုံးပေးပါ။'
  );
}

const RECAP_STYLE_INSTRUCTIONS: Record<RecapStylePreset, string> = {
  conversational: 'Tone: Warm, relaxed, everyday conversational storytelling (ရင်းနှီးသော စကားပြောဟန်).',
  tiktok_hook: 'Tone: High-energy viral short-video recap. Start paragraph 1 with an irresistible curiosity hook (စိတ်ဝင်စားစရာ အဖွင့်Hook). Keep every sentence punchy and fast-paced.',
  dramatic: 'Tone: Suspenseful, cinematic movie-recap narration (စိတ်လှုပ်ရှားဖွယ် ဒရာမာဟန်). Build tension smoothly toward the climax without exaggerating false facts.',
  comedy: 'Tone: Lighthearted, witty, playful spoken humor (ပျော်စရာ ဟာသဟန်). Keep the vibe entertaining while staying faithful to the transcript.',
  news: 'Tone: Crisp, authoritative, trustworthy news-anchor briefing (သတင်းတင်ဆက်ဟန်). Lead immediately with the key fact, then concise supporting points.',
};

async function generateBurmeseRecap(
  transcript: string,
  durationSec: number,
  detectedLanguageHint = '',
  targetLang: 'my' | 'en' | 'th' | 'zh' = 'my',
  stylePreset: RecapStylePreset = 'conversational',
  glossary = ''
): Promise<RecapJsonPayload> {
  const durationHint =
    Number.isFinite(durationSec) && durationSec > 0
      ? `${Math.round(durationSec)} seconds`
      : 'unknown (estimate natural spoken pacing around 3-5 seconds per subtitle cue)';
  const langLine = detectedLanguageHint
    ? `Detected source language: ${detectedLanguageHint}\n`
    : '';
  const safeGlossary = glossary.trim().slice(0, 2400);
  const styleLine = RECAP_STYLE_INSTRUCTIONS[stylePreset] || RECAP_STYLE_INSTRUCTIONS.conversational;

  const langPromptMap: Record<'my' | 'en' | 'th' | 'zh', string[]> = {
    my: [
      'You are an experienced Burmese (Myanmar) video recap storyteller.',
      'Turn the provided video transcript into a crisp, natural spoken-style Burmese (စကားပြောဟန်) recap.',
      'Rules:',
      '- Write in clear, natural conversational Myanmar Unicode (never Zawgyi).',
      '- Avoid stiff literary phrasing (ရေးဟန်). Use friendly everyday spoken endings (တယ်၊ ပါတယ်၊ ဖြစ်သွားတယ်၊ ပြောပြထားပါတယ်).',
      '- Return 5 to 8 short paragraphs. Each paragraph should be 1 to 3 concise sentences easy to read aloud on a phone.',
      '- Stick faithfully to what is actually in the transcript. Do not fabricate facts.',
      '- Return a concise Burmese title (4 to 8 words).',
      '- Also return srtCues: break the Burmese recap script into short, readable subtitle cues (roughly 10-18 Burmese words or 1 short sentence).',
      '- Align srtCues sequentially from 0 seconds up to the video duration with non-overlapping ascending startSec and endSec timestamps.',
    ],
    en: [
      'You are an experienced video recap storyteller.',
      'Turn the provided video transcript into a crisp, natural spoken-style English recap.',
      'Rules:',
      '- Write in engaging, clear conversational English ready for voiceover.',
      '- Return 5 to 8 short paragraphs (1 to 3 concise sentences each).',
      '- Stick faithfully to what is actually in the transcript. Do not fabricate facts.',
      '- Return a concise English title (4 to 8 words).',
      '- Also return srtCues: short readable subtitle lines sequenced from 0s up to the video duration.',
    ],
    th: [
      'You are an experienced Thai video recap storyteller.',
      'Turn the provided video transcript into a crisp, natural spoken-style Thai recap.',
      'Rules:',
      '- Write in natural conversational Thai ready for voiceover.',
      '- Return 5 to 8 short paragraphs (1 to 3 concise sentences each).',
      '- Stick faithfully to what is actually in the transcript. Do not fabricate facts.',
      '- Return a concise Thai title (4 to 8 words).',
      '- Also return srtCues: short readable Thai subtitle lines sequenced from 0s up to the video duration.',
    ],
    zh: [
      'You are an experienced Chinese video recap storyteller.',
      'Turn the provided video transcript into a crisp, natural spoken-style Simplified Chinese recap.',
      'Rules:',
      '- Write in natural conversational Simplified Chinese ready for voiceover.',
      '- Return 5 to 8 short paragraphs (1 to 3 concise sentences each).',
      '- Stick faithfully to what is actually in the transcript. Do not fabricate facts.',
      '- Return a concise Chinese title (4 to 10 characters).',
      '- Also return srtCues: short readable Chinese subtitle lines sequenced from 0s up to the video duration.',
    ],
  };

  const extraInstructions: string[] = [styleLine];
  if (safeGlossary) {
    extraInstructions.push(
      `Character & Term Glossary (MUST apply consistently across title, paragraphs, and srtCues):\n${safeGlossary}`
    );
  }

  const interaction = await withRetry(() =>
    ai.interactions.create({
      model: 'gemini-helium',
      system_instruction: [...langPromptMap[targetLang], ...extraInstructions].join('\n'),
      input: `Video duration: ${durationHint}\n${langLine}\nTranscript:\n${transcript}`,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            title: {
              type: 'string',
              description: 'Short catchy Burmese title for the recap (4 to 8 words).',
            },
            detectedLanguage: {
              type: 'string',
              description: 'Original language of the transcript (e.g. English, Burmese, Korean, Chinese, Thai).',
            },
            paragraphs: {
              type: 'array',
              items: { type: 'string' },
              description: '5 to 8 short spoken-style Burmese recap paragraphs.',
            },
            srtCues: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  startSec: { type: 'number', description: 'Start time in seconds (>= 0).' },
                  endSec: { type: 'number', description: 'End time in seconds (> startSec).' },
                  text: { type: 'string', description: 'Short Burmese subtitle line.' },
                },
                required: ['startSec', 'endSec', 'text'],
              },
              description: 'Sequential timed subtitle cues covering the recap script.',
            },
          },
          required: ['title', 'paragraphs', 'srtCues'],
        },
      },
      generation_config: { thinking_level: 'low' },
      store: false,
    })
  );

  const jsonText = interaction.output_text?.trim() || '';
  if (!jsonText) {
    throw new AppError('SCRIPT_FAILED', 'မြန်မာ Recap ဇာတ်ညွှန်း ဖန်တီး၍မရပါ။ ပြန်လည်ကြိုးစားပေးပါ။');
  }

  let parsed: RecapJsonPayload;
  try {
    parsed = JSON.parse(jsonText) as RecapJsonPayload;
  } catch {
    throw new AppError('SCRIPT_FAILED', 'Recap ဇာတ်ညွှန်း ပုံစံပြောင်းရာတွင် အမှားဖြစ်သွားပါသည်။ ပြန်လည်ကြိုးစားပေးပါ။');
  }

  const cleanParagraphs = Array.isArray(parsed.paragraphs)
    ? parsed.paragraphs.map((p) => String(p).trim()).filter(Boolean)
    : [];

  if (cleanParagraphs.length === 0) {
    throw new AppError('SCRIPT_FAILED', 'Recap ဇာတ်ညွှန်း ထုတ်ယူ၍မရပါ။ ပြန်လည်ကြိုးစားပေးပါ။');
  }

  return {
    title: String(parsed.title || 'ဗီဒီယို အကျဉ်းချုပ်').trim(),
    detectedLanguage: String(parsed.detectedLanguage || '').trim(),
    paragraphs: cleanParagraphs,
    srtCues: Array.isArray(parsed.srtCues) ? parsed.srtCues : [],
  };
}

const app = express();
app.use(express.json({ limit: '30mb' }));
app.use((err: { status?: number; type?: string } | undefined, _req: Request, res: Response, next: () => void) => {
  if (err && (err.status === 413 || err.type === 'entity.too.large')) {
    res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
    res.status(200).end(
      `${JSON.stringify({
        type: 'error',
        code: 'FILE_TOO_LARGE',
        message: 'ဖိုင်အရွယ်အစား ကြီးလွန်းပါသည်။ ၃ မိနစ်အောက် ဗီဒီယိုတိုကို ရွေးချယ်ပေးပါ။',
      })}\n`
    );
    return;
  }
  next();
});

app.get('/api/health', (_req: Request, res: Response) => {
  res.json({ ok: true });
});

// Safe capability flags only — never exposes API key values
app.get('/api/config', (_req: Request, res: Response) => {
  res.json({
    geminiReady: Boolean(process.env.GEMINI_API_KEY?.trim()),
    assemblyAiReady: Boolean(process.env.ASSEMBLYAI_API_KEY?.trim()),
    ffmpegReady: isFfmpegReady(),
    ytDlpReady: isYtDlpReady(),
  });
});

// Multi-threaded Turbo FFmpeg H.264 MP4 export routes (chunked upload + auto cleanup)
registerFfmpegExportRoutes(app);

// Direct social & RedNote/Xiaohongshu video link extractor routes
registerLinkExtractorRoutes(app);

// Transcribe-only endpoint for Manual AI part-by-part prompt building
app.post('/api/transcribe', async (req: Request, res: Response) => {
  try {
    const body = (req.body ?? {}) as RecapRequestBody;
    const requestedEngine = body.engine === 'assemblyai' ? 'assemblyai' : 'gemini';
    const rawBase64 = typeof body.base64 === 'string' ? body.base64.trim() : '';
    if (!rawBase64) {
      res.status(400).json({ error: 'အသံဖိုင် ဒေတာ မတွေ့ပါ။' });
      return;
    }
    const estimatedBytes = Math.floor((rawBase64.length * 3) / 4);
    if (estimatedBytes > MAX_MEDIA_BYTES) {
      res.status(413).json({
        error: 'ဤအပိုင်း၏ ဖိုင်အရွယ်အစား ကြီးလွန်းပါသည် (၁၈ MB ထက် မကျော်ရပါ)။',
      });
      return;
    }
    const isAudio = body.mode !== 'video';
    const mimeType = normalizeMimeType(
      String(body.mimeType || ''),
      isAudio ? 'audio/wav' : 'video/mp4'
    );
    if (!isAllowedMediaMime(mimeType)) {
      res.status(400).json({ error: 'ဗီဒီယို သို့မဟုတ် အသံဖိုင်ကိုသာ လက်ခံပါသည်။' });
      return;
    }

    if (requestedEngine === 'assemblyai') {
      const buffer = Buffer.from(rawBase64, 'base64');
      const aai = await transcribeWithAssemblyAI(buffer, () => undefined);
      res.json({
        transcript: aai.timestampedContext || aai.transcript,
        plainTranscript: aai.transcript,
        detectedLanguage: aai.detectedLanguage,
        engineUsed: 'assemblyai',
      });
      return;
    }

    if (!process.env.GEMINI_API_KEY?.trim()) {
      res.status(500).json({
        error: 'GEMINI_API_KEY မချိတ်ဆက်ရသေးပါ။ Settings > Secrets တွင် ထည့်သွင်းပေးပါ။',
      });
      return;
    }

    const transcript = await transcribeWithGemini(rawBase64, mimeType, isAudio);
    if (!transcript) {
      res.status(422).json({
        error: 'ဤအပိုင်းတွင် စကားပြောအသံ ရှာမတွေ့ပါ။',
      });
      return;
    }

    res.json({
      transcript,
      plainTranscript: transcript,
      detectedLanguage: '',
      engineUsed: 'gemini',
    });
  } catch (err) {
    const mapped = mapGeminiError(err);
    res.status(400).json({ error: mapped.message });
  }
});

app.post('/api/recap', async (req: Request, res: Response) => {
  res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  try {
    if (!process.env.GEMINI_API_KEY?.trim()) {
      throw new AppError(
        'API_KEY_MISSING',
        'GEMINI_API_KEY မချိတ်ဆက်ရသေးပါ။ Settings > Secrets တွင် ထည့်သွင်းပေးပါ။'
      );
    }

    const body = (req.body ?? {}) as RecapRequestBody;
    const mode = body.mode;
    const requestedEngine = body.engine === 'assemblyai' ? 'assemblyai' : 'gemini';

    if (mode !== 'audio' && mode !== 'video' && mode !== 'url' && mode !== 'manual') {
      throw new AppError('INVALID_REQUEST', 'လုပ်ဆောင်မှု အချက်အလက် မမှန်ကန်ပါ။');
    }

    let durationSec = Number(body.durationSec) || 0;
    let sourceLabel = String(body.fileName || '').trim().slice(0, 80);

    if (durationSec > MAX_DURATION_SEC && mode !== 'manual') {
      throw new AppError(
        'VIDEO_TOO_LONG',
        'ဗီဒီယိုသည် ၃ မိနစ်ထက် ရှည်နေပါသည်။ ကျေးဇူးပြု၍ ၃ မိနစ်အောက် ဗီဒီယိုတိုကို ရွေးချယ်ပေးပါ။'
      );
    }

    let transcript = '';
    let transcriptForRecap = '';
    let detectedLanguageHint = '';
    let engineUsed: 'gemini' | 'assemblyai' | 'manual' = requestedEngine;

    if (mode === 'manual') {
      const manualText = String(body.manualText || '').trim();
      if (manualText.length < 10) {
        throw new AppError(
          'EMPTY_MANUAL_TEXT',
          'Recap ရေးသားရန် အနည်းဆုံး စာလုံးရေ ၁၀ လုံးခန့် ထည့်သွင်းပေးပါ။'
        );
      }
      if (manualText.length > 25000) {
        throw new AppError(
          'MANUAL_TEXT_TOO_LONG',
          'ထည့်သွင်းထားသော စာသား ရှည်လွန်းပါသည် (စာလုံး ၂၅,၀၀၀ ထက် မကျော်ရပါ)။'
        );
      }
      transcript = manualText;
      transcriptForRecap = manualText;
      engineUsed = 'manual';
      sourceLabel = sourceLabel || 'Manual text';
    } else {
      let mediaBase64 = '';
      let mimeType = '';
      let isAudio = mode === 'audio';

      if (mode === 'url') {
        const rawUrl = String(body.url || '').trim();
        if (!rawUrl) {
          throw new AppError('INVALID_URL', 'ဗီဒီယိုလင့်ခ်ကို အရင်ထည့်ပေးပါ။');
        }
        sendEvent(res, {
          type: 'progress',
          stage: 'downloading',
          percent: 16,
          message: 'ဗီဒီယိုလင့်ခ်ကို စစ်ဆေးပြီး ရယူနေပါသည်...',
        });
        const fetched = await fetchExternalMedia(rawUrl);
        mediaBase64 = fetched.buffer.toString('base64');
        mimeType = fetched.mimeType;
        isAudio = fetched.mimeType.startsWith('audio/');
        sourceLabel = fetched.sourceName;
      } else {
        const rawBase64 = typeof body.base64 === 'string' ? body.base64.trim() : '';
        if (!rawBase64) {
          throw new AppError('EMPTY_FILE', 'ဗီဒီယို သို့မဟုတ် အသံဖိုင်ကို ရွေးချယ်ပေးပါ။');
        }
        const estimatedBytes = Math.floor((rawBase64.length * 3) / 4);
        if (estimatedBytes > MAX_MEDIA_BYTES) {
          throw new AppError(
            'FILE_TOO_LARGE',
            'ဖိုင်အရွယ်အစား ကြီးလွန်းပါသည် (၁၈ MB ထက် မကျော်ရပါ)။ ၃ မိနစ်အောက် ဗီဒီယိုတိုကို ရွေးပေးပါ။'
          );
        }
        const normalized = normalizeMimeType(
          String(body.mimeType || ''),
          isAudio ? 'audio/wav' : 'video/mp4'
        );
        if (!isAllowedMediaMime(normalized)) {
          throw new AppError(
            'UNSUPPORTED_MEDIA',
            'ဗီဒီယို သို့မဟုတ် အသံဖိုင် အမျိုးအစားများကိုသာ လက်ခံပါသည်။'
          );
        }
        mediaBase64 = rawBase64;
        mimeType = normalized;
        if (!sourceLabel) {
          sourceLabel = isAudio ? 'Audio clip' : 'Video clip';
        }
      }

      if (requestedEngine === 'assemblyai') {
        const mediaBuffer = Buffer.from(mediaBase64, 'base64');
        mediaBase64 = '';
        const aaiResult = await transcribeWithAssemblyAI(mediaBuffer, (percent, message) => {
          sendEvent(res, {
            type: 'progress',
            stage: 'transcribing',
            percent,
            message,
          });
        });
        transcript = aaiResult.transcript;
        transcriptForRecap = aaiResult.timestampedContext || aaiResult.transcript;
        detectedLanguageHint = aaiResult.detectedLanguage;
        if (aaiResult.durationSec > 0) {
          durationSec = aaiResult.durationSec;
        }
        engineUsed = 'assemblyai';
      } else {
        sendEvent(res, {
          type: 'progress',
          stage: 'transcribing',
          percent: 42,
          message: 'Gemini ဖြင့် အသံကို စာသားပြောင်းနေပါသည်...',
        });
        transcript = await transcribeWithGemini(mediaBase64, mimeType, isAudio);
        transcriptForRecap = transcript;
        mediaBase64 = '';
        engineUsed = 'gemini';
      }

      if (!transcript || transcript.trim().length < 4) {
        throw new AppError(
          'EMPTY_TRANSCRIPT',
          'ဤဗီဒီယိုထဲတွင် စကားပြောအသံ ရှာမတွေ့ပါ။ အသံပါသော ဗီဒီယိုတိုကို ပြန်လည်ရွေးချယ်ပေးပါ။'
        );
      }
    }

    const rawTargetLang = body.targetLang;
    const targetLang: 'my' | 'en' | 'th' | 'zh' =
      rawTargetLang === 'en' || rawTargetLang === 'th' || rawTargetLang === 'zh'
        ? rawTargetLang
        : 'my';

    const langMessageMap: Record<'my' | 'en' | 'th' | 'zh', string> = {
      my: 'မြန်မာ Recap ဇာတ်ညွှန်း ရေးသားနေပါသည်...',
      en: 'English Recap ဇာတ်ညွှန်း ရေးသားနေပါသည်...',
      th: 'Thai Recap ဇာတ်ညွှန်း ရေးသားနေပါသည်...',
      zh: 'Chinese Recap ဇာတ်ညွှန်း ရေးသားနေပါသည်...',
    };

    sendEvent(res, {
      type: 'progress',
      stage: 'writing',
      percent: 72,
      message: langMessageMap[targetLang],
    });

    const rawStyle = body.stylePreset;
    const stylePreset: RecapStylePreset =
      rawStyle === 'tiktok_hook' ||
      rawStyle === 'dramatic' ||
      rawStyle === 'comedy' ||
      rawStyle === 'news'
        ? rawStyle
        : 'conversational';
    const glossary = typeof body.glossary === 'string' ? body.glossary.trim().slice(0, 2400) : '';

    const recap = await generateBurmeseRecap(
      transcriptForRecap,
      durationSec,
      detectedLanguageHint,
      targetLang,
      stylePreset,
      glossary
    );

    sendEvent(res, {
      type: 'progress',
      stage: 'subtitles',
      percent: 92,
      message: 'SRT စာတန်းထိုး ဖန်တီးနေပါသည်...',
    });

    const srtCues = sanitizeCues(recap.srtCues, recap.paragraphs, durationSec);
    const srtContent = buildSrtContent(srtCues);
    const finalDuration =
      durationSec > 0
        ? Math.round(durationSec)
        : Math.round(srtCues[srtCues.length - 1]?.endSec || 0);

    sendEvent(res, {
      type: 'result',
      data: {
        title: recap.title,
        paragraphs: recap.paragraphs,
        transcript,
        detectedLanguage: recap.detectedLanguage || detectedLanguageHint || '',
        durationSec: finalDuration,
        srtCues,
        srtContent,
        sourceLabel,
        engineUsed,
      },
    });
  } catch (err) {
    const mapped = mapGeminiError(err);
    sendEvent(res, {
      type: 'error',
      code: mapped.code,
      message: mapped.message,
    });
  } finally {
    if (!res.writableEnded) {
      res.end();
    }
  }
});

const ALLOWED_TTS_VOICES: Record<
  string,
  { label: string; lang: string; geminiFallbackVoice: string }
> = {
  'my-MM-ThihaNeural': {
    label: 'သီဟ (Thiha)',
    lang: 'my-MM',
    geminiFallbackVoice: 'Charon',
  },
  'my-MM-NilarNeural': {
    label: 'နီလာ (Nilar)',
    lang: 'my-MM',
    geminiFallbackVoice: 'Kore',
  },
  'en-US-AndrewNeural': {
    label: 'Andrew',
    lang: 'en-US',
    geminiFallbackVoice: 'Puck',
  },
  'en-US-AvaNeural': {
    label: 'Ava',
    lang: 'en-US',
    geminiFallbackVoice: 'Kore',
  },
  'th-TH-NiwatNeural': {
    label: 'Niwat',
    lang: 'th-TH',
    geminiFallbackVoice: 'Charon',
  },
  'zh-CN-YunxiNeural': {
    label: 'Yunxi',
    lang: 'zh-CN',
    geminiFallbackVoice: 'Fenrir',
  },
};

function sanitizeTtsText(raw: string): string {
  return raw
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, ' ')
    .replace(/&/g, ' ')
    .replace(/</g, ' ')
    .replace(/>/g, ' ')
    .replace(/"/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function splitTextForTts(text: string, maxChars = 420): string[] {
  const sentences = text
    .split(/(?<=[။.!?;\n])\s*/u)
    .map((s) => s.trim())
    .filter(Boolean);

  const chunks: string[] = [];
  let current = '';

  for (const s of sentences) {
    if (!current) {
      current = s;
    } else if (current.length + 1 + s.length <= maxChars) {
      current = `${current} ${s}`;
    } else {
      chunks.push(current);
      current = s;
    }
  }
  if (current) chunks.push(current);

  // Hard-split any single chunk exceeding maxChars
  const finalChunks: string[] = [];
  for (const c of chunks) {
    if (c.length <= maxChars) {
      finalChunks.push(c);
    } else {
      for (let i = 0; i < c.length; i += maxChars) {
        finalChunks.push(c.slice(i, i + maxChars));
      }
    }
  }
  return finalChunks;
}

async function synthesizeWithEdgeTts(
  text: string,
  voiceId: string,
  ratePercent: number,
  pitchHz: number
): Promise<Buffer> {
  const tts = new MsEdgeTTS();
  await tts.setMetadata(voiceId, OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3);

  const rateStr = `${ratePercent >= 0 ? '+' : ''}${Math.round(ratePercent)}%`;
  const pitchStr = `${pitchHz >= 0 ? '+' : ''}${Math.round(pitchHz)}Hz`;
  const chunks = splitTextForTts(text, 420);
  const audioBuffers: Buffer[] = [];

  for (const chunk of chunks) {
    const piece = await new Promise<Buffer>((resolve, reject) => {
      const partChunks: Buffer[] = [];
      const timer = setTimeout(() => reject(new Error('EDGE_TTS_TIMEOUT')), 25000);
      try {
        const { audioStream } = tts.toStream(chunk, {
          rate: rateStr,
          pitch: pitchStr,
        });
        audioStream.on('data', (data: Buffer | Uint8Array) => {
          partChunks.push(Buffer.from(data));
        });
        audioStream.on('end', () => {
          clearTimeout(timer);
          resolve(Buffer.concat(partChunks));
        });
        audioStream.on('error', (err: Error) => {
          clearTimeout(timer);
          reject(err);
        });
      } catch (err) {
        clearTimeout(timer);
        reject(err);
      }
    });
    if (piece.length > 0) {
      audioBuffers.push(piece);
    }
  }

  tts.close?.();

  const merged = Buffer.concat(audioBuffers);
  if (merged.length < 512) {
    throw new Error('EDGE_TTS_EMPTY');
  }
  return merged;
}

// High-clarity Edge TTS endpoint (Thiha / Nilar + bonus voices) with Gemini TTS fallback
app.post('/api/tts', async (req: Request, res: Response) => {
  try {
    const body = (req.body ?? {}) as {
      text?: string;
      voice?: string;
      voiceId?: string;
      ratePercent?: number;
      pitchHz?: number;
    };

    const rawText = sanitizeTtsText(String(body.text || ''));
    if (!rawText) {
      res.status(400).json({ error: 'အသံထုတ်ရန် စာသားကို အရင်ထည့်ပေးပါ။' });
      return;
    }
    if (rawText.length > 5000) {
      res.status(400).json({ error: 'စာသားသည် စာလုံးရေ ၅,၀၀၀ ထက် မကျော်ရပါ။' });
      return;
    }

    const requestedVoice = String(body.voice || body.voiceId || 'my-MM-ThihaNeural').trim();
    const voiceMeta = ALLOWED_TTS_VOICES[requestedVoice]
      ? ALLOWED_TTS_VOICES[requestedVoice]
      : ALLOWED_TTS_VOICES['my-MM-ThihaNeural'];
    const voiceId = ALLOWED_TTS_VOICES[requestedVoice]
      ? requestedVoice
      : 'my-MM-ThihaNeural';

    const ratePercent = Math.max(-30, Math.min(40, Number(body.ratePercent) || 0));
    const pitchHz = Math.max(-10, Math.min(10, Number(body.pitchHz) || 0));

    try {
      const mp3Buffer = await synthesizeWithEdgeTts(rawText, voiceId, ratePercent, pitchHz);
      res.setHeader('Content-Type', 'audio/mpeg');
      res.setHeader('X-TTS-Provider', 'edge');
      res.setHeader('X-TTS-Voice', voiceId);
      res.setHeader('Cache-Control', 'no-store');
      res.send(mp3Buffer);
      return;
    } catch {
      // Resilient fallback to Gemini 3.8 Flash Lite TTS if Edge TTS is unreachable
      if (!process.env.GEMINI_API_KEY?.trim()) {
        res.status(502).json({
          error: 'Edge TTS အသံထုတ်မှု မအောင်မြင်ပါ။ ခဏနေမှ ပြန်လည်ကြိုးစားပေးပါ။',
        });
        return;
      }

      const ttsInteraction = await audioAi.interactions.create({
        model: 'gemini-3.8-flash-lite-tts',
        input: [
          {
            type: 'text',
            text: rawText.slice(0, 2200),
            annotations: [
              {
                type: 'speech_metadata',
                style: 'Clear, crisp, natural studio narrator',
              },
            ],
          },
        ],
        response_format: { type: 'audio' },
        generation_config: {
          speech_config: [
            {
              language: voiceMeta.lang,
              voice: voiceMeta.geminiFallbackVoice,
            },
          ],
        },
        store: false,
      });

      const audio = ttsInteraction.output_audio;
      if (!audio?.data) {
        res.status(502).json({ error: 'အသံဖိုင် ထုတ်ယူ၍မရပါ။ ပြန်လည်ကြိုးစားပေးပါ။' });
        return;
      }

      const wavBuffer = Buffer.from(audio.data, 'base64');
      res.setHeader('Content-Type', 'audio/wav');
      res.setHeader('X-TTS-Provider', 'gemini');
      res.setHeader('X-TTS-Voice', voiceId);
      res.setHeader('Cache-Control', 'no-store');
      res.send(wavBuffer);
    }
  } catch {
    res.status(500).json({ error: 'အသံထုတ်ရာတွင် အမှားဖြစ်သွားပါသည်။ ပြန်လည်ကြိုးစားပေးပါ။' });
  }
});

// Multi-speaker Edge Neural TTS endpoint (concatenates uniform 24kHz 96kbps Mono CBR MP3 segments)
app.post('/api/tts/multi', async (req: Request, res: Response) => {
  try {
    const body = (req.body ?? {}) as {
      segments?: Array<{ text?: string; voice?: string }>;
      ratePercent?: number;
      pitchHz?: number;
    };

    const rawSegments = Array.isArray(body.segments) ? body.segments : [];
    const cleanSegments = rawSegments
      .slice(0, 30)
      .map((seg) => {
        const text = sanitizeTtsText(String(seg?.text || ''));
        const requested = String(seg?.voice || 'my-MM-ThihaNeural').trim();
        const voice = ALLOWED_TTS_VOICES[requested] ? requested : 'my-MM-ThihaNeural';
        return { text, voice };
      })
      .filter((seg) => seg.text.length > 0);

    if (cleanSegments.length === 0) {
      res.status(400).json({ error: 'အသံထုတ်ရန် စာသားအပိုင်းများကို ထည့်သွင်းပေးပါ။' });
      return;
    }

    const totalChars = cleanSegments.reduce((sum, s) => sum + s.text.length, 0);
    if (totalChars > 5500) {
      res.status(400).json({ error: 'စာသားစုစုပေါင်း စာလုံးရေ ၅,၅၀၀ ထက် မကျော်ရပါ။' });
      return;
    }

    const ratePercent = Math.max(-30, Math.min(40, Number(body.ratePercent) || 0));
    const pitchHz = Math.max(-10, Math.min(10, Number(body.pitchHz) || 0));
    const buffers: Buffer[] = [];

    for (const seg of cleanSegments) {
      try {
        const part = await synthesizeWithEdgeTts(seg.text, seg.voice, ratePercent, pitchHz);
        if (part.length > 0) {
          buffers.push(part);
        }
      } catch {
        // Skip only an individual failing chunk if other segments succeed
      }
    }

    if (buffers.length === 0) {
      res.status(502).json({
        error: 'သီဟ + နီလာ အသံတွဲဖက် ထုတ်ယူမှု မအောင်မြင်ပါ။ ခဏနေမှ ပြန်လည်ကြိုးစားပေးပါ။',
      });
      return;
    }

    const merged = Buffer.concat(buffers);
    res.setHeader('Content-Type', 'audio/mpeg');
    res.setHeader('X-TTS-Provider', 'edge-multi');
    res.setHeader('X-TTS-Segments', String(buffers.length));
    res.setHeader('Cache-Control', 'no-store');
    res.send(merged);
  } catch {
    res.status(500).json({ error: 'အသံတွဲဖက်ထုတ်ရာတွင် အမှားဖြစ်သွားပါသည်။ ပြန်လည်ကြိုးစားပေးပါ။' });
  }
});

function stripHtmlToPlainText(html: string): string {
  return html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

async function fetchNewsArticleText(rawUrl: string): Promise<{ text: string; host: string }> {
  let currentUrl = await assertSafeExternalUrl(rawUrl);

  for (let hop = 0; hop <= MAX_URL_REDIRECTS; hop++) {
    const response = await fetch(currentUrl.toString(), {
      method: 'GET',
      redirect: 'manual',
      signal: AbortSignal.timeout(15000),
      headers: {
        'User-Agent': 'MiniRecapNewsReader/1.0',
        Accept: 'text/html, text/plain;q=0.9',
      },
    });

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      if (!location || hop === MAX_URL_REDIRECTS) {
        throw new AppError('URL_REDIRECT_ERROR', 'သတင်းလင့်ခ် ပြန်ညွှန်းမှု အကြိမ်များလွန်းပါသည်။');
      }
      currentUrl = await assertSafeExternalUrl(new URL(location, currentUrl).toString());
      continue;
    }

    if (!response.ok) {
      throw new AppError('URL_FETCH_FAILED', 'သတင်းလင့်ခ်ကို ဖွင့်၍မရပါ။ အများသုံး သတင်းလင့်ခ်ကို ပြန်စစ်ပေးပါ။');
    }

    const contentType = (response.headers.get('content-type') || '').toLowerCase();
    if (!contentType.includes('text/html') && !contentType.includes('text/plain')) {
      throw new AppError('NOT_ARTICLE_URL', 'ဤလင့်ခ်သည် သတင်းစာမျက်နှာ မဟုတ်ပါ။');
    }

    const reader = response.body?.getReader();
    if (!reader) {
      throw new AppError('URL_FETCH_FAILED', 'သတင်းစာသား ဖတ်၍မရပါ။');
    }

    const chunks: Uint8Array[] = [];
    let bytes = 0;
    const cap = 2 * 1024 * 1024;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      bytes += value.byteLength;
      if (bytes > cap) {
        await reader.cancel();
        break;
      }
      chunks.push(value);
    }

    const rawHtml = Buffer.concat(chunks).toString('utf-8');
    const plain = stripHtmlToPlainText(rawHtml).slice(0, 14000);
    if (plain.length < 80) {
      throw new AppError(
        'EMPTY_ARTICLE',
        'ဤလင့်ခ်မှ သတင်းစာသား လုံလောက်စွာ မဖတ်နိုင်ပါ။ စာသားကို ကူးပြီး “ကိုယ်ပိုင် ဗီဒီယို” မှ ထည့်သုံးနိုင်ပါသည်။'
      );
    }

    return { text: plain, host: currentUrl.hostname };
  }

  throw new AppError('URL_FETCH_FAILED', 'သတင်းလင့်ခ်ကို ဖွင့်၍မရပါ။');
}

// Tool 1: News Article Link -> Burmese News Recap Script + SRT
app.post('/api/tools/news-script', async (req: Request, res: Response) => {
  try {
    if (!process.env.GEMINI_API_KEY?.trim()) {
      res.status(500).json({ error: 'GEMINI_API_KEY မချိတ်ဆက်ရသေးပါ။' });
      return;
    }
    const body = (req.body ?? {}) as { url?: string; durationSec?: number };
    const rawUrl = String(body.url || '').trim();
    if (!rawUrl) {
      res.status(400).json({ error: 'သတင်းလင့်ခ်ကို အရင်ထည့်ပေးပါ။' });
      return;
    }

    const article = await fetchNewsArticleText(rawUrl);
    const targetSec = Math.max(30, Math.min(240, Number(body.durationSec) || 90));
    const recap = await generateBurmeseRecap(article.text, targetSec);
    const srtCues = sanitizeCues(recap.srtCues, recap.paragraphs, targetSec);
    const srtContent = buildSrtContent(srtCues);

    res.json({
      title: recap.title,
      paragraphs: recap.paragraphs,
      transcript: article.text.slice(0, 3000),
      detectedLanguage: recap.detectedLanguage || '',
      durationSec: Math.round(srtCues[srtCues.length - 1]?.endSec || targetSec),
      srtCues,
      srtContent,
      sourceLabel: article.host,
      engineUsed: 'gemini',
    });
  } catch (err) {
    const mapped = mapGeminiError(err);
    res.status(400).json({ error: mapped.message });
  }
});

// Tool 2: Custom Topic / Own Script -> Burmese Recap Script + SRT
app.post('/api/tools/custom-script', async (req: Request, res: Response) => {
  try {
    if (!process.env.GEMINI_API_KEY?.trim()) {
      res.status(500).json({ error: 'GEMINI_API_KEY မချိတ်ဆက်ရသေးပါ။' });
      return;
    }
    const body = (req.body ?? {}) as {
      topic?: string;
      tone?: string;
      durationSec?: number;
    };
    const topic = String(body.topic || '').trim();
    if (topic.length < 5) {
      res.status(400).json({ error: 'ခေါင်းစဉ် သို့မဟုတ် အကြောင်းအရာကို အနည်းဆုံး ၅ လုံးခန့် ထည့်ပေးပါ။' });
      return;
    }
    if (topic.length > 8000) {
      res.status(400).json({ error: 'စာသား ရှည်လွန်းပါသည် (၈,၀၀၀ လုံးအောက် ထည့်ပေးပါ)။' });
      return;
    }

    const tone = String(body.tone || 'ရင်းနှီးသော စကားပြောဟန်').trim().slice(0, 80);
    const targetSec = Math.max(30, Math.min(240, Number(body.durationSec) || 90));
    const promptInput = `Topic / User notes (Style: ${tone}, Target length: ~${targetSec}s):\n${topic}`;

    const recap = await generateBurmeseRecap(promptInput, targetSec);
    const srtCues = sanitizeCues(recap.srtCues, recap.paragraphs, targetSec);
    const srtContent = buildSrtContent(srtCues);

    res.json({
      title: recap.title,
      paragraphs: recap.paragraphs,
      transcript: topic,
      detectedLanguage: recap.detectedLanguage || 'Burmese',
      durationSec: Math.round(srtCues[srtCues.length - 1]?.endSec || targetSec),
      srtCues,
      srtContent,
      sourceLabel: 'Custom Script',
      engineUsed: 'gemini',
    });
  } catch (err) {
    const mapped = mapGeminiError(err);
    res.status(400).json({ error: mapped.message });
  }
});

interface VideoSearchHit {
  url: string;
  title: string;
  platform: 'youtube' | 'bilibili' | 'web';
  videoId?: string;
  thumbnail?: string;
  duration?: string;
  author?: string;
  views?: string;
  embedUrl?: string;
}

function stripHtmlTags(raw: string): string {
  return raw
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .trim();
}

function formatCompactViews(n: number | string | undefined): string {
  const num = Number(n);
  if (!Number.isFinite(num) || num <= 0) return '';
  if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(1)}M views`;
  if (num >= 1_000) return `${(num / 1_000).toFixed(1)}K views`;
  return `${Math.round(num)} views`;
}

function extractYouTubeId(url: string): string | null {
  try {
    const u = new URL(url);
    const host = u.hostname.toLowerCase();
    if (host.includes('youtu.be')) {
      const id = u.pathname.replace(/^\/+/, '').split('/')[0];
      return /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
    }
    if (host.includes('youtube.com')) {
      const v = u.searchParams.get('v');
      if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) return v;
      const m = u.pathname.match(/\/(?:shorts|embed)\/([a-zA-Z0-9_-]{11})/);
      if (m) return m[1];
    }
  } catch {
    // ignore
  }
  return null;
}

function extractBilibiliId(url: string): string | null {
  const m = url.match(/\/video\/(BV[a-zA-Z0-9]+)/i);
  return m ? m[1] : null;
}

async function searchBilibiliVideos(query: string, limit = 8): Promise<VideoSearchHit[]> {
  try {
    const apiUrl = `https://api.bilibili.com/x/web-interface/search/type?search_type=video&keyword=${encodeURIComponent(query)}&page_size=${limit}`;
    const res = await fetch(apiUrl, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        Referer: 'https://www.bilibili.com/',
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(7000),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as {
      data?: {
        result?: Array<{
          bvid?: string;
          title?: string;
          pic?: string;
          author?: string;
          duration?: string;
          play?: number;
        }>;
      };
    };
    const items = data.data?.result ?? [];
    const hits: VideoSearchHit[] = [];
    for (const item of items) {
      const bvid = String(item.bvid || '').trim();
      if (!bvid) continue;
      let pic = String(item.pic || '').trim();
      if (pic.startsWith('//')) pic = `https:${pic}`;
      const proxiedThumb = pic ? `/api/tools/image-proxy?url=${encodeURIComponent(pic)}` : undefined;
      hits.push({
        url: `https://www.bilibili.com/video/${bvid}`,
        title: stripHtmlTags(String(item.title || bvid)),
        platform: 'bilibili',
        videoId: bvid,
        thumbnail: proxiedThumb,
        duration: String(item.duration || '').trim() || undefined,
        author: String(item.author || '').trim() || undefined,
        views: formatCompactViews(item.play),
        embedUrl: `https://player.bilibili.com/player.html?bvid=${encodeURIComponent(bvid)}&autoplay=0&high_quality=1`,
      });
      if (hits.length >= limit) break;
    }
    return hits;
  } catch {
    return [];
  }
}

async function searchYouTubeVideos(query: string, limit = 8): Promise<VideoSearchHit[]> {
  try {
    const searchUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}&hl=en`;
    const res = await fetch(searchUrl, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        'Accept-Language': 'en-US,en;q=0.9',
      },
      signal: AbortSignal.timeout(7000),
    });
    if (!res.ok) return [];
    const html = await res.text();
    const match = html.match(/var ytInitialData = (\{.+?\});<\/script>/s);
    if (!match) return [];
    const json = JSON.parse(match[1]) as {
      contents?: {
        twoColumnSearchResultsRenderer?: {
          primaryContents?: {
            sectionListRenderer?: {
              contents?: Array<{
                itemSectionRenderer?: {
                  contents?: Array<{
                    videoRenderer?: {
                      videoId?: string;
                      title?: { runs?: Array<{ text?: string }> };
                      longBylineText?: { runs?: Array<{ text?: string }> };
                      lengthText?: { simpleText?: string };
                      viewCountText?: { simpleText?: string };
                    };
                  }>;
                };
              }>;
            };
          };
        };
      };
    };

    const sections =
      json.contents?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer
        ?.contents ?? [];
    const hits: VideoSearchHit[] = [];
    const seen = new Set<string>();
    for (const sec of sections) {
      for (const item of sec.itemSectionRenderer?.contents ?? []) {
        const vr = item.videoRenderer;
        const vid = vr?.videoId;
        if (!vid || seen.has(vid)) continue;
        seen.add(vid);
        const title = vr.title?.runs?.map((r) => r.text || '').join('').trim() || vid;
        const author = vr.longBylineText?.runs?.map((r) => r.text || '').join('').trim();
        hits.push({
          url: `https://www.youtube.com/watch?v=${vid}`,
          title,
          platform: 'youtube',
          videoId: vid,
          thumbnail: `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`,
          duration: vr.lengthText?.simpleText || undefined,
          author: author || undefined,
          views: vr.viewCountText?.simpleText || undefined,
          embedUrl: `https://www.youtube.com/embed/${vid}?rel=0`,
        });
        if (hits.length >= limit) return hits;
      }
    }
    return hits;
  } catch {
    return [];
  }
}

// Safe thumbnail proxy for Bilibili / YouTube images to avoid hotlink Referer blocks
app.get('/api/tools/image-proxy', async (req: Request, res: Response) => {
  try {
    const raw = String(req.query.url || '').trim();
    if (!raw) {
      res.status(400).end();
      return;
    }
    const parsed = new URL(raw);
    const host = parsed.hostname.toLowerCase();
    const allowed =
      host === 'i.ytimg.com' ||
      host === 'img.youtube.com' ||
      host.endsWith('.hdslb.com') ||
      host.endsWith('.biliimg.com');
    if ((parsed.protocol !== 'https:' && parsed.protocol !== 'http:') || !allowed) {
      res.status(403).end();
      return;
    }
    const upstream = await fetch(parsed.toString(), {
      headers: {
        'User-Agent': 'Mozilla/5.0',
        Referer: host.includes('hdslb') || host.includes('biliimg') ? 'https://www.bilibili.com/' : '',
      },
      signal: AbortSignal.timeout(5000),
    });
    if (!upstream.ok) {
      res.status(upstream.status).end();
      return;
    }
    const contentType = upstream.headers.get('content-type') || 'image/jpeg';
    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'public, max-age=3600');
    const buf = Buffer.from(await upstream.arrayBuffer());
    res.send(buf);
  } catch {
    res.status(502).end();
  }
});

// Tool 3: Live Video Search (YouTube + Bilibili real results with embed previews + Gemini Grounding fallback)
app.post('/api/tools/video-search', async (req: Request, res: Response) => {
  try {
    const body = (req.body ?? {}) as { query?: string; platform?: string };
    const query = String(body.query || '').trim();
    if (query.length < 2) {
      res.status(400).json({ error: 'ရှာဖွေလိုသော ခေါင်းစဉ်ကို အရင်ထည့်ပေးပါ။' });
      return;
    }
    const platform = String(body.platform || 'all').toLowerCase();
    const wantYt = platform === 'all' || platform === 'youtube';
    const wantBili = platform === 'all' || platform === 'bilibili';

    const [ytHits, biliHits] = await Promise.all([
      wantYt ? searchYouTubeVideos(query, platform === 'all' ? 6 : 10) : Promise.resolve([]),
      wantBili ? searchBilibiliVideos(query, platform === 'all' ? 6 : 10) : Promise.resolve([]),
    ]);

    let results: VideoSearchHit[] = [];
    if (platform === 'all') {
      // Interleave YouTube & Bilibili cleanly
      const maxLen = Math.max(ytHits.length, biliHits.length);
      for (let i = 0; i < maxLen; i++) {
        if (ytHits[i]) results.push(ytHits[i]);
        if (biliHits[i]) results.push(biliHits[i]);
      }
    } else if (platform === 'youtube') {
      results = ytHits;
    } else {
      results = biliHits;
    }

    let summary = '';
    if (results.length === 0 && process.env.GEMINI_API_KEY?.trim()) {
      const platformHint =
        platform === 'youtube'
          ? 'site:youtube.com/watch '
          : platform === 'bilibili'
            ? 'site:bilibili.com/video '
            : '';
      const interaction = await withRetry(() =>
        ai.interactions.create({
          model: 'gemini-helium',
          input: `Find popular public videos about: ${platformHint}${query}. Provide a short helpful summary in clear Burmese Unicode.`,
          tools: [{ type: 'google_search' }],
          store: false,
        })
      );
      summary = interaction.output_text?.trim() || '';
      const seenUrl = new Set<string>();
      for (const step of interaction.steps ?? []) {
        if (step.type === 'model_output') {
          for (const block of step.content ?? []) {
            if (block.type === 'text') {
              for (const ann of block.annotations ?? []) {
                if (ann.type === 'url_citation' && ann.url && /^https?:\/\//i.test(ann.url)) {
                  if (seenUrl.has(ann.url)) continue;
                  seenUrl.add(ann.url);
                  const ytId = extractYouTubeId(ann.url);
                  const biliId = extractBilibiliId(ann.url);
                  results.push({
                    url: ann.url,
                    title: ann.title || ann.url,
                    platform: ytId ? 'youtube' : biliId ? 'bilibili' : 'web',
                    videoId: ytId || biliId || undefined,
                    thumbnail: ytId ? `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg` : undefined,
                    embedUrl: ytId
                      ? `https://www.youtube.com/embed/${ytId}?rel=0`
                      : biliId
                        ? `https://player.bilibili.com/player.html?bvid=${encodeURIComponent(biliId)}&autoplay=0`
                        : undefined,
                  });
                }
              }
            }
          }
        }
      }
    }

    if (!summary && results.length > 0) {
      summary = `“${query}” အတွက် တိုက်ရိုက်ကြည့်ရှုနိုင်သော ဗီဒီယို ${results.length} ခု ရှာတွေ့ပါသည်။ Preview နှိပ်၍ ကြည့်ရှုနိုင်ပြီး လင့်ခ်ကူး (သို့) Script/Title Tool သို့ တိုက်ရိုက်ပို့နိုင်ပါသည်။`;
    }

    res.json({
      summary,
      results: results.slice(0, 12),
    });
  } catch (err) {
    const mapped = mapGeminiError(err);
    res.status(400).json({ error: mapped.message });
  }
});

function parseRawSrtCues(srtText: string): SrtCue[] {
  const blocks = srtText.replace(/\r\n/g, '\n').trim().split(/\n{2,}/);
  const cues: SrtCue[] = [];
  const timeRegex = /(\d{2}):(\d{2}):(\d{2})[,.](\d{3})\s*-->\s*(\d{2}):(\d{2}):(\d{2})[,.](\d{3})/;

  for (const block of blocks) {
    const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
    const timeLineIdx = lines.findIndex((l) => timeRegex.test(l));
    if (timeLineIdx === -1) continue;
    const match = lines[timeLineIdx].match(timeRegex);
    if (!match) continue;
    const startSec =
      Number(match[1]) * 3600 +
      Number(match[2]) * 60 +
      Number(match[3]) +
      Number(match[4]) / 1000;
    const endSec =
      Number(match[5]) * 3600 +
      Number(match[6]) * 60 +
      Number(match[7]) +
      Number(match[8]) / 1000;
    const text = lines.slice(timeLineIdx + 1).join(' ').trim();
    if (!text) continue;
    cues.push({
      index: cues.length + 1,
      startSec: Number(startSec.toFixed(2)),
      endSec: Number(Math.max(startSec + 0.4, endSec).toFixed(2)),
      text,
    });
  }
  return cues;
}

// Tool 4: SRT Studio — Full 4-hour batch translation preserving exact timestamps
app.post('/api/tools/translate-srt', async (req: Request, res: Response) => {
  try {
    if (!process.env.GEMINI_API_KEY?.trim()) {
      res.status(500).json({ error: 'GEMINI_API_KEY မချိတ်ဆက်ရသေးပါ။' });
      return;
    }
    const body = (req.body ?? {}) as { srtText?: string; dual?: boolean };
    const rawSrt = String(body.srtText || '').trim();
    const isDual = Boolean(body.dual);
    if (!rawSrt) {
      res.status(400).json({ error: 'ဘာသာပြန်ရန် .srt စာသားကို ထည့်ပေးပါ။' });
      return;
    }

    const parsedCues = parseRawSrtCues(rawSrt);
    if (parsedCues.length === 0) {
      res.status(400).json({ error: '.srt ပုံစံ မမှန်ကန်ပါ။ (ဥပမာ 00:00:01,000 --> 00:00:04,000)' });
      return;
    }

    // Support up to ~4 hours of subtitles (2,400 cues), batched in chunks of 75 lines
    const maxCues = 2400;
    const targetCues = parsedCues.slice(0, maxCues);
    const BATCH_SIZE = 75;
    const translatedCues: SrtCue[] = [];

    for (let offset = 0; offset < targetCues.length; offset += BATCH_SIZE) {
      const batch = targetCues.slice(offset, offset + BATCH_SIZE);
      const interaction = await withRetry(() =>
        ai.interactions.create({
          model: 'gemini-helium',
          system_instruction: [
            'You are an expert subtitle translator converting subtitle cues into natural conversational Burmese (Myanmar Unicode, never Zawgyi).',
            'Translate each cue line accurately and concisely so it stays easy to read on a phone screen.',
            'Preserve the exact number of cues and exact order.',
          ].join('\n'),
          input: JSON.stringify(batch.map((c) => ({ index: c.index, text: c.text }))),
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: {
              type: 'object',
              properties: {
                lines: {
                  type: 'array',
                  items: { type: 'string' },
                  description: 'Translated Burmese subtitle lines in exact same order.',
                },
              },
              required: ['lines'],
            },
          },
          generation_config: { thinking_level: 'low' },
          store: false,
        })
      );

      const jsonText = interaction.output_text?.trim() || '{}';
      let translatedLines: string[] = [];
      try {
        const parsed = JSON.parse(jsonText) as { lines?: string[] };
        translatedLines = Array.isArray(parsed.lines) ? parsed.lines : [];
      } catch {
        translatedLines = [];
      }

      batch.forEach((cue, idx) => {
        const translatedText = String(translatedLines[idx] || cue.text).trim();
        translatedCues.push({
          ...cue,
          index: translatedCues.length + 1,
          text: translatedText,
          ...(isDual ? { originalText: cue.text } : {}),
        });
      });
    }

    const srtContent = isDual
      ? translatedCues
          .map((cue, idx) => {
            const start = formatSrtTime(cue.startSec);
            const end = formatSrtTime(Math.max(cue.startSec + 0.5, cue.endSec));
            const top = (cue.originalText || '').trim();
            const bottom = cue.text.trim();
            return `${idx + 1}\n${start} --> ${end}\n${top ? `${top}\n${bottom}` : bottom}`;
          })
          .join('\n\n')
          .concat('\n')
      : buildSrtContent(translatedCues);

    res.json({
      cues: translatedCues,
      srtContent,
      totalCount: translatedCues.length,
      truncated: parsedCues.length > maxCues,
      dual: isDual,
    });
  } catch (err) {
    const mapped = mapGeminiError(err);
    res.status(400).json({ error: mapped.message });
  }
});

// Tool 5: Catchy Title, Caption, Thumbnail Hook & Hashtag Generator
app.post('/api/tools/title-caption', async (req: Request, res: Response) => {
  try {
    if (!process.env.GEMINI_API_KEY?.trim()) {
      res.status(500).json({ error: 'GEMINI_API_KEY မချိတ်ဆက်ရသေးပါ။' });
      return;
    }

    const body = (req.body ?? {}) as {
      scriptText?: string;
      topic?: string;
      platform?: 'youtube' | 'facebook' | 'tiktok';
    };

    const rawScript = String(body.scriptText || '').trim().slice(0, 8000);
    const rawTopic = String(body.topic || '').trim().slice(0, 400);
    if (!rawScript && !rawTopic) {
      res.status(400).json({ error: 'Recap ဇာတ်ညွှန်း သို့မဟုတ် အကြောင်းအရာကို ထည့်သွင်းပေးပါ။' });
      return;
    }

    const platform =
      body.platform === 'facebook' || body.platform === 'tiktok' ? body.platform : 'youtube';
    const platformHint =
      platform === 'tiktok'
        ? 'TikTok (short viral hook, punchy opening, high engagement hashtags)'
        : platform === 'facebook'
          ? 'Facebook Reels / Video (scroll-stopping Myanmar caption, friendly CTA to watch/share)'
          : 'YouTube Video / Shorts (click-worthy curiosity title, clean description caption, SEO hashtags)';

    const interaction = await withRetry(() =>
      ai.interactions.create({
        model: 'gemini-helium',
        system_instruction: [
          'You are a Myanmar social media growth specialist creating metadata for Burmese video recaps.',
          `Target platform: ${platformHint}.`,
          'Write natural Myanmar Unicode (never Zawgyi). Avoid clickbait lies; match the provided content accurately.',
          'Return: 3 catchy titles, 1 concise engaging post caption (2-4 lines), 1 short thumbnail hook text (3-6 words), and 8-12 relevant Burmese/English hashtags.',
        ].join('\n'),
        input: `${rawTopic ? `Topic: ${rawTopic}\n\n` : ''}${rawScript ? `Recap Script:\n${rawScript}` : ''}`,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              titles: {
                type: 'array',
                items: { type: 'string' },
                description: '3 catchy Burmese titles.',
              },
              caption: {
                type: 'string',
                description: 'Opening social post caption in natural Burmese.',
              },
              thumbnailHook: {
                type: 'string',
                description: 'Very short punchy thumbnail hook text (3-6 Burmese words).',
              },
              hashtags: {
                type: 'array',
                items: { type: 'string' },
                description: '8-12 hashtags including # prefix.',
              },
            },
            required: ['titles', 'caption', 'thumbnailHook', 'hashtags'],
          },
        },
        generation_config: { thinking_level: 'low' },
        store: false,
      })
    );

    const jsonText = interaction.output_text?.trim() || '{}';
    const parsed = JSON.parse(jsonText) as {
      titles?: string[];
      caption?: string;
      thumbnailHook?: string;
      hashtags?: string[];
    };

    const titles = Array.isArray(parsed.titles)
      ? parsed.titles.map((t) => String(t).trim()).filter(Boolean).slice(0, 5)
      : [];
    const hashtags = Array.isArray(parsed.hashtags)
      ? parsed.hashtags
          .map((h) => String(h).trim().replace(/^([^#])/, '#$1'))
          .filter((h) => h.length > 1)
          .slice(0, 15)
      : [];

    res.json({
      titles,
      caption: String(parsed.caption || '').trim(),
      thumbnailHook: String(parsed.thumbnailHook || '').trim(),
      hashtags,
      platform,
    });
  } catch (err) {
    const mapped = mapGeminiError(err);
    res.status(400).json({ error: mapped.message });
  }
});

// Tool 6: Viral Opening AI Hook Generator for Video Editor
app.post('/api/tools/ai-hook', async (req: Request, res: Response) => {
  try {
    if (!process.env.GEMINI_API_KEY?.trim()) {
      res.status(500).json({ error: 'GEMINI_API_KEY မချိတ်ဆက်ရသေးပါ။' });
      return;
    }

    const body = (req.body ?? {}) as {
      scriptText?: string;
      style?: string;
    };

    const rawScript = String(body.scriptText || '').trim().slice(0, 6000);
    if (!rawScript) {
      res.status(400).json({ error: 'Hook ထုတ်ရန် ဇာတ်ညွှန်းစာသားကို အရင်ထည့်ပေးပါ။' });
      return;
    }

    const styleHint =
      body.style === 'dramatic'
        ? 'dramatic suspenseful movie recap hook'
        : body.style === 'comedy'
          ? 'funny lighthearted curiosity hook'
          : 'scroll-stopping viral spoken TikTok/Reels hook';

    const interaction = await withRetry(() =>
      ai.interactions.create({
        model: 'gemini-helium',
        system_instruction: [
          'You are a top Burmese short-video recap scriptwriter.',
          `Create opening hooks in the style of: ${styleHint}.`,
          'Rules:',
          '- Write strictly in natural conversational Myanmar Unicode (never Zawgyi).',
          '- Each hook must be 1 short punchy sentence (10-22 Burmese words) that grabs attention in the first 3 seconds.',
          '- Stay truthful to the provided recap script.',
        ].join('\n'),
        input: `Recap Script:\n${rawScript}`,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              hook: {
                type: 'string',
                description: 'Best 1-sentence Burmese opening hook.',
              },
              alternatives: {
                type: 'array',
                items: { type: 'string' },
                description: '3 alternative short Burmese opening hooks.',
              },
            },
            required: ['hook', 'alternatives'],
          },
        },
        generation_config: { thinking_level: 'low' },
        store: false,
      })
    );

    const parsed = JSON.parse(interaction.output_text?.trim() || '{}') as {
      hook?: string;
      alternatives?: string[];
    };

    const hook = String(parsed.hook || '').trim();
    const alternatives = Array.isArray(parsed.alternatives)
      ? parsed.alternatives.map((a) => String(a).trim()).filter(Boolean).slice(0, 4)
      : [];

    if (!hook && alternatives.length === 0) {
      res.status(502).json({ error: 'AI Hook ဖန်တီး၍မရပါ။ ပြန်လည်ကြိုးစားပေးပါ။' });
      return;
    }

    res.json({
      hook: hook || alternatives[0],
      alternatives,
    });
  } catch (err) {
    const mapped = mapGeminiError(err);
    res.status(400).json({ error: mapped.message });
  }
});

// Tool 7: Hardcoded Subtitle OCR & Burmese Translation (reads burned-in Chinese/English/Thai subs)
app.post('/api/ocr/subtitles', async (req: Request, res: Response) => {
  try {
    if (!process.env.GEMINI_API_KEY?.trim()) {
      res.status(500).json({ error: 'GEMINI_API_KEY မချိတ်ဆက်ရသေးပါ။' });
      return;
    }

    const body = (req.body || {}) as {
      frames?: Array<{ timeSec?: number; base64?: string; mimeType?: string }>;
      targetLang?: string;
      intervalSec?: number;
      glossary?: string;
    };

    const rawFrames = Array.isArray(body.frames) ? body.frames.slice(0, 40) : [];
    const validFrames = rawFrames
      .map((f) => {
        const cleanBase64 = String(f.base64 || '')
          .replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '')
          .trim();
        const timeSec = Math.max(0, Number(f.timeSec) || 0);
        const mimeType: 'image/jpeg' | 'image/png' | 'image/webp' =
          f.mimeType === 'image/png'
            ? 'image/png'
            : f.mimeType === 'image/webp'
              ? 'image/webp'
              : 'image/jpeg';
        return { timeSec, data: cleanBase64, mimeType };
      })
      .filter((f) => f.data.length > 100);

    if (validFrames.length === 0) {
      res.status(400).json({ error: 'Subtitle OCR လုပ်ရန် frame ပုံများ မတွေ့ပါ။' });
      return;
    }

    const targetLang =
      body.targetLang === 'en' || body.targetLang === 'th' ? body.targetLang : 'my';
    const targetLabel =
      targetLang === 'en'
        ? 'natural English'
        : targetLang === 'th'
          ? 'natural Thai'
          : 'natural, conversational Myanmar Unicode (never Zawgyi)';
    const fallbackStep = Math.max(1, Math.min(8, Number(body.intervalSec) || 2));
    const safeGlossary = typeof body.glossary === 'string' ? body.glossary.trim().slice(0, 2400) : '';

    const contentItems: Array<
      | { type: 'text'; text: string }
      | { type: 'image'; data: string; mime_type: 'image/jpeg' | 'image/png' | 'image/webp' }
    > = [
      {
        type: 'text',
        text: [
          `Below are ${validFrames.length} cropped subtitle-band frames extracted in chronological order from a video.`,
          'Read the exact hardcoded burned-in subtitle text visible inside each frame (especially Chinese/Simplified/Traditional, English, Thai, Korean, Japanese).',
          'Ignore watermarks, channel logos, and random background text.',
          'Merge consecutive frames showing the exact same subtitle into one cue with accurate startSec and endSec.',
          `Translate each subtitle line into ${targetLabel}.`,
          safeGlossary ? `Use these exact character/term translations consistently:\n${safeGlossary}` : '',
          'Skip frames with no readable subtitle.',
        ]
          .filter(Boolean)
          .join('\n'),
      },
    ];

    for (const f of validFrames) {
      contentItems.push({
        type: 'text',
        text: `[t=${f.timeSec.toFixed(1)}s]`,
      });
      contentItems.push({
        type: 'image',
        data: f.data,
        mime_type: f.mimeType,
      });
    }

    const interaction = await withRetry(() =>
      ai.interactions.create({
        model: 'gemini-helium',
        system_instruction:
          'You are a precision video subtitle OCR and localization engine. Return strict JSON matching the schema.',
        input: contentItems,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              detectedLang: {
                type: 'string',
                description: 'Detected source subtitle language (e.g. Chinese, English, Thai).',
              },
              cues: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    startSec: { type: 'number' },
                    endSec: { type: 'number' },
                    originalText: { type: 'string' },
                    translatedText: { type: 'string' },
                  },
                  required: ['startSec', 'endSec', 'originalText', 'translatedText'],
                },
              },
              summary: {
                type: 'string',
                description: 'Brief 1-2 sentence Burmese summary of the extracted dialogue.',
              },
            },
            required: ['detectedLang', 'cues', 'summary'],
          },
        },
        generation_config: { thinking_level: 'low' },
        store: false,
      })
    );

    const parsed = JSON.parse(interaction.output_text?.trim() || '{}') as {
      detectedLang?: string;
      cues?: Array<{
        startSec?: number;
        endSec?: number;
        originalText?: string;
        translatedText?: string;
      }>;
      summary?: string;
    };

    const rawCues = Array.isArray(parsed.cues) ? parsed.cues : [];
    const cleanedCues = rawCues
      .map((c) => {
        const startSec = Math.max(0, Number(c.startSec) || 0);
        const rawEnd = Number(c.endSec);
        const endSec =
          Number.isFinite(rawEnd) && rawEnd > startSec + 0.2
            ? rawEnd
            : startSec + fallbackStep;
        return {
          startSec: Number(startSec.toFixed(2)),
          endSec: Number(endSec.toFixed(2)),
          originalText: String(c.originalText || '').trim(),
          translatedText: String(c.translatedText || '').trim(),
        };
      })
      .filter((c) => c.originalText || c.translatedText);

    res.json({
      detectedLang: String(parsed.detectedLang || 'Auto').trim(),
      cues: cleanedCues,
      summary: String(parsed.summary || '').trim(),
      scannedFrames: validFrames.length,
    });
  } catch (err) {
    const mapped = mapGeminiError(err);
    res.status(400).json({ error: mapped.message });
  }
});

// Tool 8: AI Viral Thumbnail Hook Headlines (reads optional best video frame + script)
app.post('/api/thumbnail/titles', async (req: Request, res: Response) => {
  try {
    if (!process.env.GEMINI_API_KEY?.trim()) {
      res.status(500).json({ error: 'GEMINI_API_KEY မချိတ်ဆက်ရသေးပါ။' });
      return;
    }

    const body = (req.body || {}) as {
      title?: string;
      script?: string;
      frameBase64?: string;
    };
    const cleanTitle = String(body.title || '').trim().slice(0, 200);
    const cleanScript = String(body.script || '').trim().slice(0, 2500);
    const cleanFrame = String(body.frameBase64 || '')
      .replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '')
      .trim();

    if (!cleanTitle && !cleanScript && !cleanFrame) {
      res.status(400).json({ error: 'ခေါင်းစဉ်ထုတ်ရန် ဗီဒီယိုပုံ သို့မဟုတ် အကြောင်းအရာ လိုအပ်ပါသည်။' });
      return;
    }

    const inputs: Array<
      | { type: 'text'; text: string }
      | { type: 'image'; data: string; mime_type: 'image/jpeg' }
    > = [];

    if (cleanFrame.length > 200) {
      inputs.push({
        type: 'image',
        data: cleanFrame,
        mime_type: 'image/jpeg',
      });
    }

    inputs.push({
      type: 'text',
      text: [
        cleanTitle ? `Video Title: ${cleanTitle}` : '',
        cleanScript ? `Script excerpt:\n${cleanScript}` : '',
        'Write 3 ultra-punchy, high-CTR Burmese thumbnail hook headlines (each 3 to 6 Burmese words, never Zawgyi, easy to read big on mobile thumbnails).',
        'Make them vary in angle: (1) curiosity/mystery, (2) shock/emotion, (3) bold promise/highlight.',
      ]
        .filter(Boolean)
        .join('\n\n'),
    });

    const interaction = await withRetry(() =>
      ai.interactions.create({
        model: 'gemini-helium',
        system_instruction:
          'You create viral Myanmar Unicode video thumbnail headlines for Facebook Reels, TikTok, and YouTube Shorts.',
        input: inputs,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              hooks: {
                type: 'array',
                items: { type: 'string' },
                description: 'Exactly 3 short viral Burmese thumbnail hooks (3-6 words each).',
              },
              badge: {
                type: 'string',
                description: 'Short 1-2 word badge label (e.g. အမိုက်စား, မလွတ်တမ်း, သတိထား).',
              },
            },
            required: ['hooks', 'badge'],
          },
        },
        generation_config: { thinking_level: 'low' },
        store: false,
      })
    );

    const parsed = JSON.parse(interaction.output_text?.trim() || '{}') as {
      hooks?: string[];
      badge?: string;
    };
    const hooks = Array.isArray(parsed.hooks)
      ? parsed.hooks.map((h) => String(h).trim()).filter(Boolean).slice(0, 3)
      : [];

    if (hooks.length === 0) {
      res.status(502).json({ error: 'AI Thumbnail ခေါင်းစဉ် ဖန်တီး၍မရပါ။' });
      return;
    }

    res.json({
      hooks,
      badge: String(parsed.badge || 'အမိုက်စား').trim().slice(0, 20),
    });
  } catch (err) {
    const mapped = mapGeminiError(err);
    res.status(400).json({ error: mapped.message });
  }
});

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('App build not found.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Mini Recap server running at http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
