import { spawn, spawnSync } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import type { Express, Request, Response } from 'express';

const LINK_ROOT = path.join(os.tmpdir(), 'mini-recap-links');
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_DOWNLOAD_BYTES = 600 * 1024 * 1024; // 600 MB per link fetch
const JOB_TTL_MS = 30 * 60 * 1000;

const DESKTOP_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const MOBILE_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';

export type LinkPlatform =
  | 'rednote'
  | 'facebook'
  | 'youtube'
  | 'tiktok'
  | 'instagram'
  | 'bilibili'
  | 'douyin'
  | 'twitter'
  | 'vimeo'
  | 'direct'
  | 'web';

interface LinkJob {
  id: string;
  dir: string;
  createdAt: number;
  platform: LinkPlatform;
  state: 'running' | 'done' | 'error' | 'cancelled';
  percent: number;
  message: string;
  speedText: string;
  etaSec: number | null;
  title: string;
  fileName: string;
  mimeType: string;
  outputPath: string;
  sizeBytes: number;
  error: string;
  proc: ChildProcess | null;
  abortCtrl: AbortController | null;
  cleanupTimer: NodeJS.Timeout | null;
}

const linkJobs = new Map<string, LinkJob>();
let cachedYtDlpBin: string | null = null;

function resolveYtDlpBin(): string {
  if (cachedYtDlpBin !== null) return cachedYtDlpBin;
  const localBin = path.join(process.cwd(), 'bin', 'yt-dlp');
  if (fs.existsSync(localBin)) {
    try {
      fs.chmodSync(localBin, 0o755);
    } catch {
      // ignore if filesystem is read-only
    }
    const check = spawnSync(localBin, ['--version'], { stdio: 'ignore' });
    if (check.status === 0) {
      cachedYtDlpBin = localBin;
      return localBin;
    }
  }
  const sysCheck = spawnSync('yt-dlp', ['--version'], { stdio: 'ignore' });
  if (sysCheck.status === 0) {
    cachedYtDlpBin = 'yt-dlp';
    return 'yt-dlp';
  }
  cachedYtDlpBin = '';
  return '';
}

export function isYtDlpReady(): boolean {
  return Boolean(resolveYtDlpBin());
}

function ensureRoot(): void {
  if (!fs.existsSync(LINK_ROOT)) {
    fs.mkdirSync(LINK_ROOT, { recursive: true });
  }
}

function safeRm(dir: string): void {
  try {
    if (dir && dir.startsWith(LINK_ROOT) && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  } catch {
    // ignore cleanup error
  }
}

function deleteLinkJob(jobId: string): void {
  const job = linkJobs.get(jobId);
  if (!job) return;
  if (job.cleanupTimer) {
    clearTimeout(job.cleanupTimer);
    job.cleanupTimer = null;
  }
  if (job.abortCtrl) {
    try {
      job.abortCtrl.abort();
    } catch {
      // ignore
    }
  }
  if (job.proc && !job.proc.killed) {
    try {
      job.proc.kill('SIGKILL');
    } catch {
      // ignore
    }
  }
  safeRm(job.dir);
  linkJobs.delete(jobId);
}

try {
  ensureRoot();
  for (const entry of fs.readdirSync(LINK_ROOT)) {
    safeRm(path.join(LINK_ROOT, entry));
  }
} catch {
  // ignore
}

setInterval(() => {
  const now = Date.now();
  for (const [id, job] of linkJobs.entries()) {
    if (now - job.createdAt > JOB_TTL_MS) {
      deleteLinkJob(id);
    }
  }
}, 10 * 60 * 1000).unref();

export function extractFirstHttpUrl(raw: string): string {
  const trimmed = (raw || '').trim();
  // Match first http/https URL even inside RedNote/TikTok/Facebook pasted share copy
  const match = trimmed.match(/https?:\/\/[^\s<>"'，。；！？、（）【】]+/i);
  if (!match) return '';
  return match[0].replace(/[),.;!?]+$/, '');
}

function isPrivateOrBlockedIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  if (net.isIPv6(ip)) {
    const norm = ip.toLowerCase();
    if (norm === '::1' || norm === '::') return true;
    if (norm.startsWith('fc') || norm.startsWith('fd')) return true;
    if (norm.startsWith('fe80')) return true;
    if (norm.startsWith('::ffff:')) {
      return isPrivateOrBlockedIp(norm.slice(7));
    }
    return false;
  }
  return true;
}

async function assertSafePublicUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('လင့်ခ်ပုံစံ မမှန်ကန်ပါ။ https:// ဖြင့်စသော လင့်ခ်အပြည့်အစုံ ထည့်ပေးပါ။');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('http သို့မဟုတ် https လင့်ခ်များကိုသာ အသုံးပြုနိုင်ပါသည်။');
  }
  const host = parsed.hostname.toLowerCase();
  if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new Error('ဤလင့်ခ်ကို လုံခြုံရေးအရ ချိတ်ဆက်ခွင့်မပြုပါ။');
  }
  if (net.isIP(host)) {
    if (isPrivateOrBlockedIp(host)) {
      throw new Error('ဤ IP လင့်ခ်ကို အသုံးပြုခွင့်မပြုပါ။');
    }
    return parsed;
  }
  let records: Array<{ address: string }>;
  try {
    records = await dns.lookup(host, { all: true });
  } catch {
    throw new Error('လင့်ခ်ဆာဗာကို ချိတ်ဆက်၍မရပါ။ အင်တာနက်လင့်ခ် ပြန်စစ်ပေးပါ။');
  }
  if (!records.length || records.some((r) => isPrivateOrBlockedIp(r.address))) {
    throw new Error('ဤလင့်ခ်ကို လုံခြုံရေးအရ ချိတ်ဆက်ခွင့်မပြုပါ။');
  }
  return parsed;
}

export function detectPlatform(urlStr: string): LinkPlatform {
  let parsed: URL;
  try {
    parsed = new URL(urlStr);
  } catch {
    return 'web';
  }
  const host = parsed.hostname.toLowerCase();
  const pathLower = parsed.pathname.toLowerCase();
  const matches = (domains: string[]) =>
    domains.some((d) => host === d || host.endsWith(`.${d}`));

  if (matches(['xiaohongshu.com', 'xhslink.com', 'rednote.com', 'xhscdn.com'])) return 'rednote';
  if (matches(['facebook.com', 'fb.watch', 'fb.com'])) return 'facebook';
  if (matches(['youtube.com', 'youtu.be'])) return 'youtube';
  if (matches(['tiktok.com'])) return 'tiktok';
  if (matches(['instagram.com'])) return 'instagram';
  if (matches(['bilibili.com', 'b23.tv'])) return 'bilibili';
  if (matches(['douyin.com', 'iesdouyin.com'])) return 'douyin';
  if (matches(['x.com', 'twitter.com'])) return 'twitter';
  if (matches(['vimeo.com'])) return 'vimeo';
  if (/\.(mp4|mov|webm|mkv|m4v|mp3|wav|m4a|ogg|aac)$/i.test(pathLower)) return 'direct';
  return 'web';
}

const PLATFORM_NAMES: Record<LinkPlatform, string> = {
  rednote: 'RedNote',
  facebook: 'Facebook',
  youtube: 'YouTube',
  tiktok: 'TikTok',
  instagram: 'Instagram',
  bilibili: 'Bilibili',
  douyin: 'Douyin',
  twitter: 'X / Twitter',
  vimeo: 'Vimeo',
  direct: 'Direct Link',
  web: 'Video Link',
};

async function resolveSafeRedirects(
  initialUrl: string,
  userAgent: string,
  signal: AbortSignal,
  maxHops = 6
): Promise<string> {
  let current = initialUrl;
  for (let i = 0; i < maxHops; i++) {
    await assertSafePublicUrl(current);
    try {
      const res = await fetch(current, {
        method: 'GET',
        redirect: 'manual',
        headers: {
          'User-Agent': userAgent,
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'en-US,en;q=0.9,zh-CN;q=0.8',
        },
        signal,
      });
      const loc = res.headers.get('location');
      // Drain body gently
      void res.body?.cancel().catch(() => undefined);
      if (loc && res.status >= 300 && res.status < 400) {
        current = new URL(loc, current).toString();
        continue;
      }
      break;
    } catch {
      break;
    }
  }
  await assertSafePublicUrl(current);
  return current;
}

function unescapeJsonUrl(raw: string): string {
  return raw
    .replace(/\\u002F/gi, '/')
    .replace(/\\u0026/gi, '&')
    .replace(/\\\//g, '/')
    .replace(/&amp;/g, '&')
    .trim();
}

function decodeHtmlEntity(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .trim();
}

async function streamUrlToFile(
  url: string,
  destPath: string,
  headers: Record<string, string>,
  job: LinkJob,
  signal: AbortSignal
): Promise<number> {
  await assertSafePublicUrl(url);
  const res = await fetch(url, {
    method: 'GET',
    redirect: 'follow',
    headers,
    signal,
  });
  if (!res.ok) {
    throw new Error(`ဗီဒီယိုဖိုင် ဆွဲယူ၍မရပါ (HTTP ${res.status})`);
  }
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  if (contentType.includes('text/html')) {
    throw new Error('ဤလင့်ခ်သည် တိုက်ရိုက် ဗီဒီယိုဖိုင်မဟုတ်ဘဲ ဝဘ်စာမျက်နှာ ဖြစ်နေပါသည်။');
  }
  const totalBytes = Number(res.headers.get('content-length') || 0);
  if (totalBytes > MAX_DOWNLOAD_BYTES) {
    throw new Error('ဖိုင်အရွယ်အစား 600 MB ကျော်နေပါသည်။');
  }

  const reader = res.body?.getReader();
  if (!reader) {
    throw new Error('ဗီဒီယို Stream ဖတ်၍မရပါ။');
  }

  const out = fs.createWriteStream(destPath);
  let received = 0;
  const startedAt = Date.now();
  try {
    while (true) {
      if (signal.aborted) {
        throw new Error('Aborted');
      }
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        received += value.length;
        if (received > MAX_DOWNLOAD_BYTES) {
          throw new Error('ဖိုင်အရွယ်အစား 600 MB ကျော်နေပါသည်။');
        }
        out.write(Buffer.from(value));
        const elapsed = Math.max(0.25, (Date.now() - startedAt) / 1000);
        const mbps = received / (1024 * 1024) / elapsed;
        job.speedText = `${mbps.toFixed(1)} MB/s`;
        if (totalBytes > 0) {
          job.percent = Math.max(10, Math.min(96, Math.round((received / totalBytes) * 96)));
          const remBytes = Math.max(0, totalBytes - received);
          job.etaSec = mbps > 0.05 ? Math.max(1, Math.round(remBytes / (1024 * 1024) / mbps)) : null;
          job.message = `${PLATFORM_NAMES[job.platform]} ဆွဲယူနေသည်... ${job.percent}%`;
        } else {
          job.percent = Math.min(90, 15 + Math.round((received / (1024 * 1024)) * 2));
          job.message = `${PLATFORM_NAMES[job.platform]} ဆွဲယူနေသည်... ${(received / (1024 * 1024)).toFixed(1)} MB`;
        }
      }
    }
  } finally {
    await new Promise<void>((resolve) => out.end(resolve));
  }

  if (received <= 1024) {
    throw new Error('ဒေါင်းလုဒ်ရလာသော ဖိုင်သည် ဗလာဖြစ်နေပါသည်။');
  }
  return received;
}

async function tryRedNoteDirectExtract(
  url: string,
  job: LinkJob,
  signal: AbortSignal
): Promise<{ path: string; sizeBytes: number; title: string } | null> {
  job.message = 'RedNote / Xiaohongshu စာမျက်နှာမှ ဗီဒီယို ရှာဖွေနေပါသည်...';
  job.percent = 14;

  const userAgents = [MOBILE_UA, DESKTOP_UA];
  for (const ua of userAgents) {
    let pageUrl = url;
    try {
      pageUrl = await resolveSafeRedirects(url, ua, signal, 6);
      const htmlRes = await fetch(pageUrl, {
        headers: {
          'User-Agent': ua,
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'zh-CN,zh;q=0.9,en-US;q=0.8,en;q=0.7',
          Referer: 'https://www.xiaohongshu.com/',
        },
        signal,
      });
      if (!htmlRes.ok) continue;
      const html = await htmlRes.text();

      const ogTitleMatch = html.match(
        /<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i
      );
      const htmlTitleMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i);
      const title = decodeHtmlEntity(
        (ogTitleMatch?.[1] || htmlTitleMatch?.[1] || 'RedNote Video').replace(/\s*-\s*小红书.*$/, '')
      ).slice(0, 90);

      const candidates: string[] = [];

      // 1. og:video meta tags
      for (const m of html.matchAll(
        /<meta[^>]+(?:property|name)=["']og:video(?::secure_url|:url)?["'][^>]+content=["']([^"']+)["']/gi
      )) {
        candidates.push(decodeHtmlEntity(m[1]));
      }

      // 2. masterUrl / backupUrls from __INITIAL_STATE__
      for (const m of html.matchAll(/"masterUrl"\s*:\s*"([^"]+)"/gi)) {
        candidates.push(unescapeJsonUrl(m[1]));
      }
      for (const m of html.matchAll(/"url"\s*:\s*"(https?:[^"]*xhscdn\.com[^"]*\.mp4[^"]*)"/gi)) {
        candidates.push(unescapeJsonUrl(m[1]));
      }

      // 3. Direct sns-video-*.xhscdn.com mp4 links anywhere in inline scripts
      for (const m of html.matchAll(/(https?:(?:\\\/|\/){2}sns-video[^"'<>\s\\]+\.mp4[^"'<>\s\\]*)/gi)) {
        candidates.push(unescapeJsonUrl(m[1]));
      }

      const unique = Array.from(
        new Set(
          candidates
            .map((u) => unescapeJsonUrl(u))
            .filter((u) => /^https?:\/\//i.test(u) && !u.includes('.m3u8'))
        )
      );

      for (const vidUrl of unique) {
        try {
          const outPath = path.join(job.dir, 'rednote_direct.mp4');
          const sizeBytes = await streamUrlToFile(
            vidUrl,
            outPath,
            {
              'User-Agent': ua,
              Referer: 'https://www.xiaohongshu.com/',
              Origin: 'https://www.xiaohongshu.com',
            },
            job,
            signal
          );
          return { path: outPath, sizeBytes, title };
        } catch {
          // try next candidate
        }
      }
    } catch {
      // try next UA
    }
  }
  return null;
}

function runYtDlp(
  url: string,
  job: LinkJob,
  platform: LinkPlatform
): Promise<{ path: string; sizeBytes: number; title: string }> {
  return new Promise((resolve, reject) => {
    const bin = resolveYtDlpBin();
    if (!bin) {
      reject(new Error('YTDLP_MISSING'));
      return;
    }

    const outTemplate = path.join(job.dir, 'video.%(ext)s');
    const args: string[] = [
      '--no-playlist',
      '--no-warnings',
      '--newline',
      '--socket-timeout',
      '25',
      '--retries',
      '2',
      '--max-filesize',
      '600M',
      '--user-agent',
      DESKTOP_UA,
      '-f',
      'bv*[ext=mp4][vcodec^=avc1]+ba[ext=m4a]/b[ext=mp4]/bv*+ba/b',
      '--merge-output-format',
      'mp4',
      '--print',
      'after_move:filepath',
      '--print',
      'title',
      '-o',
      outTemplate,
    ];

    if (fs.existsSync('/usr/bin/ffmpeg')) {
      args.push('--ffmpeg-location', '/usr/bin');
    }

    if (platform === 'rednote') {
      args.push('--referer', 'https://www.xiaohongshu.com/');
    } else if (platform === 'bilibili') {
      args.push('--referer', 'https://www.bilibili.com/');
    } else if (platform === 'douyin') {
      args.push('--referer', 'https://www.douyin.com/');
    }

    args.push('--', url);

    const proc = spawn(bin, args, { shell: false });
    job.proc = proc;
    let stdoutLines: string[] = [];
    let tailErr = '';

    proc.stdout.on('data', (chunk: Buffer) => {
      const text = chunk.toString();
      const lines = text.split(/\r?\n/);
      for (const line of lines) {
        const t = line.trim();
        if (!t) continue;

        const dlMatch = t.match(/\[download\]\s+([\d.]+)%/);
        if (dlMatch) {
          const pct = Math.max(5, Math.min(95, Math.round(Number(dlMatch[1]))));
          job.percent = pct;
          const spdMatch = t.match(/at\s+([^\s]+(?:\/s))/i);
          if (spdMatch) job.speedText = spdMatch[1];
          const etaMatch = t.match(/ETA\s+(\d+):(\d{2})/i);
          if (etaMatch) job.etaSec = Number(etaMatch[1]) * 60 + Number(etaMatch[2]);
          job.message = `${PLATFORM_NAMES[platform]} ဆွဲယူနေသည်... ${pct}%`;
        } else if (t.includes('[Merger]') || t.includes('Merging formats')) {
          job.percent = 96;
          job.message = 'Video + Audio MP4 ပေါင်းစပ်နေပါသည်...';
        } else if (!t.startsWith('[')) {
          stdoutLines.push(t);
        }
      }
    });

    proc.stderr.on('data', (chunk: Buffer) => {
      tailErr = (tailErr + chunk.toString()).slice(-1800);
    });

    proc.on('close', (code) => {
      job.proc = null;
      if (job.state === 'cancelled') {
        reject(new Error('Aborted'));
        return;
      }

      // Find downloaded mp4/media file inside job.dir
      let foundFile = '';
      for (const cand of stdoutLines) {
        if (cand.startsWith(job.dir) && fs.existsSync(cand)) {
          foundFile = cand;
        }
      }
      if (!foundFile) {
        try {
          const files = fs
            .readdirSync(job.dir)
            .filter((n) => /\.(mp4|mkv|webm|mov|m4a|mp3)$/i.test(n) && !n.endsWith('.part'));
          if (files.length > 0) {
            files.sort(
              (a, b) =>
                fs.statSync(path.join(job.dir, b)).size - fs.statSync(path.join(job.dir, a)).size
            );
            foundFile = path.join(job.dir, files[0]);
          }
        } catch {
          // ignore
        }
      }

      if (code === 0 && foundFile && fs.existsSync(foundFile)) {
        const st = fs.statSync(foundFile);
        if (st.size > 1024) {
          const titleLine =
            stdoutLines.find((l) => !l.startsWith(job.dir) && l.length > 0) ||
            `${PLATFORM_NAMES[platform]} Video`;
          resolve({ path: foundFile, sizeBytes: st.size, title: titleLine.slice(0, 90) });
          return;
        }
      }

      reject(new Error(tailErr.trim() || 'yt-dlp failed to download video'));
    });

    proc.on('error', (err) => {
      job.proc = null;
      reject(err);
    });
  });
}

function formatFriendlyLinkError(platform: LinkPlatform, rawErr: string): string {
  const lower = (rawErr || '').toLowerCase();
  if (lower.includes('private') || lower.includes('login') || lower.includes('sign in') || lower.includes('cookies')) {
    return `${PLATFORM_NAMES[platform]} ဗီဒီယိုသည် Private သို့မဟုတ် Login လိုအပ်နေပါသည်။ Public Link ဖြစ်ကြောင်း စစ်ဆေးပါ (သို့မဟုတ်) ဖုန်းထဲဒေါင်းပြီး “ဖိုင်တင်မယ်” မှ တင်ပေးပါ။`;
  }
  if (lower.includes('geo') || lower.includes('not available in your country')) {
    return `ဤ ${PLATFORM_NAMES[platform]} ဗီဒီယိုကို ဒေသကန့်သတ်ထားပါသည်။ စက်ထဲသိမ်းပြီး “ဖိုင်တင်မယ်” မှ တင်ပေးပါ။`;
  }
  if (lower.includes('unsupported url') || lower.includes('no video formats')) {
    return `${PLATFORM_NAMES[platform]} လင့်ခ်မှ ဗီဒီယိုဖိုင် ရှာမတွေ့ပါ။ ဓာတ်ပုံPost မဟုတ်ဘဲ ဗီဒီယို Post လင့်ခ်မှန်ကန်ကြောင်း ပြန်စစ်ပေးပါ။`;
  }
  if (lower.includes('600 mb') || lower.includes('larger than max-filesize')) {
    return 'ဗီဒီယိုဖိုင်အရွယ်အစား 600 MB ကျော်နေသဖြင့် ဆာဗာမှ ဆွဲယူ၍မရပါ။ ဖုန်းထဲသိမ်းပြီး “ဖိုင်တင်မယ်” မှ တင်ပေးပါ။';
  }
  if (lower.includes('not found') || lower.includes('404') || lower.includes('removed')) {
    return `${PLATFORM_NAMES[platform]} ဗီဒီယိုကို ဖျက်ထားပြီး သို့မဟုတ် ရှာမတွေ့တော့ပါ။`;
  }
  if (platform === 'rednote') {
    return 'RedNote / Xiaohongshu လင့်ခ်မှ ဗီဒီယိုကို အလိုအလျောက် ဆွဲယူ၍မရပါ (Login/Watermark ကာကွယ်ထားနိုင်ပါသည်)။ RedNote Share Link အပြည့်အစုံ ပြန်စမ်းကြည့်ပါ (သို့မဟုတ်) စက်ထဲသိမ်းပြီး တင်ပေးပါ။';
  }
  if (platform === 'facebook') {
    return 'Facebook လင့်ခ်မှ ဗီဒီယိုကို တိုက်ရိုက်ဆွဲယူ၍မရပါ (Private / Login ကာကွယ်ထားနိုင်ပါသည်)။ Public Reel/Watch လင့်ခ်သုံးပါ (သို့မဟုတ်) ဖုန်းထဲသိမ်းပြီး “ဖိုင်တင်မယ်” မှ တင်ပေးပါ။';
  }
  return rawErr && rawErr.length < 220 && /[\u1000-\u109F]/.test(rawErr)
    ? rawErr
    : `${PLATFORM_NAMES[platform]} လင့်ခ်မှ ဗီဒီယို ဆွဲယူ၍မရပါ။ အများသုံး Public Link ဖြစ်ကြောင်း စစ်ဆေးပါ (သို့မဟုတ်) ဖုန်းထဲသိမ်းပြီး တင်ပေးပါ။`;
}

function guessMimeFromPath(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.mp4' || ext === '.m4v') return 'video/mp4';
  if (ext === '.webm') return 'video/webm';
  if (ext === '.mov') return 'video/quicktime';
  if (ext === '.mkv') return 'video/x-matroska';
  if (ext === '.mp3') return 'audio/mpeg';
  if (ext === '.m4a') return 'audio/mp4';
  if (ext === '.wav') return 'audio/wav';
  if (ext === '.ogg') return 'audio/ogg';
  return 'video/mp4';
}

export function registerLinkExtractorRoutes(app: Express): void {
  app.post('/api/link/start', async (req: Request, res: Response) => {
    const rawInput = String((req.body as { url?: string } | undefined)?.url || '');
    const extracted = extractFirstHttpUrl(rawInput);
    if (!extracted) {
      res.status(400).json({
        error: 'ဗီဒီယိုလင့်ခ် မတွေ့ပါ။ https:// ဖြင့်စသော RedNote / Facebook / TikTok / YouTube / MP4 လင့်ခ်ကို ထည့်ပေးပါ။',
      });
      return;
    }

    try {
      await assertSafePublicUrl(extracted);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'လင့်ခ် မမှန်ကန်ပါ။',
      });
      return;
    }

    ensureRoot();
    const id = crypto.randomUUID();
    const dir = path.join(LINK_ROOT, id);
    fs.mkdirSync(dir, { recursive: true });

    const platform = detectPlatform(extracted);
    const job: LinkJob = {
      id,
      dir,
      createdAt: Date.now(),
      platform,
      state: 'running',
      percent: 4,
      message: `${PLATFORM_NAMES[platform]} လင့်ခ်ကို ဖတ်နေပါသည်...`,
      speedText: '',
      etaSec: null,
      title: `${PLATFORM_NAMES[platform]} Video`,
      fileName: 'linked-video.mp4',
      mimeType: 'video/mp4',
      outputPath: '',
      sizeBytes: 0,
      error: '',
      proc: null,
      abortCtrl: new AbortController(),
      cleanupTimer: null,
    };
    linkJobs.set(id, job);

    res.json({
      jobId: id,
      platform,
      platformLabel: PLATFORM_NAMES[platform],
      resolvedUrl: extracted,
    });

    // Run extraction asynchronously so reverse proxies never time out
    void (async () => {
      const signal = job.abortCtrl!.signal;
      try {
        let targetUrl = extracted;

        // Expand short links (xhslink.com, fb.watch, facebook /share/v/, vt.tiktok.com, b23.tv)
        if (
          platform === 'rednote' ||
          platform === 'facebook' ||
          platform === 'tiktok' ||
          platform === 'bilibili'
        ) {
          job.message = `${PLATFORM_NAMES[platform]} Share Link ကို ဖြေထုတ်နေပါသည်...`;
          job.percent = 8;
          const expanded = await resolveSafeRedirects(
            extracted,
            platform === 'rednote' ? MOBILE_UA : DESKTOP_UA,
            signal,
            6
          );
          if (expanded && /^https?:\/\//i.test(expanded)) {
            targetUrl = expanded;
          }
        }

        let result: { path: string; sizeBytes: number; title: string } | null = null;
        let lastErr = '';

        // 1. Direct media file link
        if (platform === 'direct') {
          const parsedDirect = new URL(targetUrl);
          const rawFileName = path.basename(parsedDirect.pathname) || 'direct-video.mp4';
          const safeExt = path.extname(rawFileName).toLowerCase() || '.mp4';
          const outPath = path.join(job.dir, `direct${safeExt}`);
          const sizeBytes = await streamUrlToFile(
            targetUrl,
            outPath,
            { 'User-Agent': DESKTOP_UA },
            job,
            signal
          );
          result = { path: outPath, sizeBytes, title: rawFileName.replace(/\.[^.]+$/, '') };
        } else if (platform === 'rednote') {
          // 2. RedNote / Xiaohongshu: try direct HTML/INITIAL_STATE extractor + yt-dlp fallback
          result = await tryRedNoteDirectExtract(targetUrl, job, signal);
          if (!result && extracted !== targetUrl) {
            result = await tryRedNoteDirectExtract(extracted, job, signal);
          }
          if (!result) {
            job.message = 'RedNote အား yt-dlp ဖြင့် ထပ်မံ ဆွဲယူနေပါသည်...';
            job.percent = 20;
            try {
              result = await runYtDlp(targetUrl, job, 'rednote');
            } catch (e) {
              lastErr = e instanceof Error ? e.message : String(e);
            }
          }
        } else {
          // 3. YouTube, Facebook, TikTok, Instagram, Bilibili, Douyin, Twitter, Vimeo, Web
          try {
            result = await runYtDlp(targetUrl, job, platform);
          } catch (e) {
            lastErr = e instanceof Error ? e.message : String(e);
            // Retry with original URL if expanded URL differed (e.g. Facebook share -> login redirect)
            if (targetUrl !== extracted && job.state !== 'cancelled') {
              try {
                result = await runYtDlp(extracted, job, platform);
              } catch (e2) {
                lastErr = e2 instanceof Error ? e2.message : lastErr;
              }
            }
          }
        }

        if (job.state === 'cancelled') return;

        if (!result || !fs.existsSync(result.path) || result.sizeBytes <= 1024) {
          throw new Error(formatFriendlyLinkError(platform, lastErr));
        }

        const safeBase = (result.title || `${PLATFORM_NAMES[platform]}-video`)
          .replace(/[^\w\u1000-\u109F\u4e00-\u9fff-]+/g, '-')
          .replace(/-+/g, '-')
          .slice(0, 60) || 'linked-video';
        const ext = path.extname(result.path).toLowerCase() || '.mp4';

        job.outputPath = result.path;
        job.sizeBytes = result.sizeBytes;
        job.title = result.title || `${PLATFORM_NAMES[platform]} Video`;
        job.fileName = `${safeBase}${ext}`;
        job.mimeType = guessMimeFromPath(result.path);
        job.percent = 100;
        job.etaSec = 0;
        job.message = 'ဗီဒီယို ဆွဲယူပြီးပါပြီ ✓';
        job.state = 'done';
        job.cleanupTimer = setTimeout(() => deleteLinkJob(job.id), 15 * 60 * 1000);
      } catch (err) {
        if (job.state === 'cancelled' || signal.aborted) return;
        job.state = 'error';
        job.error = formatFriendlyLinkError(
          platform,
          err instanceof Error ? err.message : String(err)
        );
        job.cleanupTimer = setTimeout(() => deleteLinkJob(job.id), 5 * 60 * 1000);
      }
    })();
  });

  app.get('/api/link/status/:jobId', (req: Request, res: Response) => {
    const { jobId } = req.params;
    if (!UUID_RE.test(jobId)) {
      res.status(400).json({ error: 'Invalid jobId.' });
      return;
    }
    const job = linkJobs.get(jobId);
    if (!job) {
      res.status(404).json({ error: 'Link job not found.' });
      return;
    }
    res.json({
      state: job.state,
      platform: job.platform,
      platformLabel: PLATFORM_NAMES[job.platform],
      percent: job.percent,
      message: job.message,
      speedText: job.speedText,
      etaSec: job.etaSec,
      title: job.title,
      fileName: job.fileName,
      mimeType: job.mimeType,
      sizeBytes: job.sizeBytes,
      error: job.error,
    });
  });

  app.get('/api/link/download/:jobId', (req: Request, res: Response) => {
    const { jobId } = req.params;
    if (!UUID_RE.test(jobId)) {
      res.status(400).json({ error: 'Invalid jobId.' });
      return;
    }
    const job = linkJobs.get(jobId);
    if (!job || job.state !== 'done' || !job.outputPath || !fs.existsSync(job.outputPath)) {
      res.status(404).json({ error: 'Video file not ready.' });
      return;
    }
    res.setHeader('Content-Type', job.mimeType || 'video/mp4');
    res.setHeader('Content-Length', String(job.sizeBytes));
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${encodeURIComponent(job.fileName)}"`
    );
    const stream = fs.createReadStream(job.outputPath);
    stream.on('close', () => {
      if (job.cleanupTimer) clearTimeout(job.cleanupTimer);
      job.cleanupTimer = setTimeout(() => deleteLinkJob(job.id), 30_000);
    });
    stream.pipe(res);
  });

  app.post('/api/link/cancel/:jobId', (req: Request, res: Response) => {
    const { jobId } = req.params;
    if (!UUID_RE.test(jobId)) {
      res.status(400).json({ error: 'Invalid jobId.' });
      return;
    }
    const job = linkJobs.get(jobId);
    if (job) {
      job.state = 'cancelled';
      deleteLinkJob(jobId);
    }
    res.json({ ok: true });
  });
}
